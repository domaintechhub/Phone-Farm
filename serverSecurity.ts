import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type express from 'express';
import type { AuthRole } from './src/types.ts';

const SENSITIVE_KEY_RE = /^(authorization|cookie|set-cookie|proxy-authorization|x-api-key|token|password|secret)$/i;

export function createRequestId(): string {
  return crypto.randomUUID().slice(0, 12);
}

export function redactProxyUrl(raw: string): string {
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.username || parsed.password) {
      parsed.username = 'REDACTED';
      parsed.password = 'REDACTED';
    }
    return parsed.href;
  } catch {
    return raw.replace(/\/\/[^/@]+@/g, '//REDACTED@');
  }
}

export function redactSensitiveObject(input: unknown): unknown {
  if (!input || typeof input !== 'object') return input;
  if (Array.isArray(input)) return input.slice(0, 20).map(redactSensitiveObject);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      out[k] = v.includes('@') && /^https?:\/\//i.test(v) ? redactProxyUrl(v) : v.slice(0, 240);
    } else if (typeof v === 'object' && v !== null) {
      out[k] = redactSensitiveObject(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function logStructured(
  level: 'info' | 'warn' | 'error',
  event: string,
  meta: Record<string, unknown> = {}
): void {
  const safeMeta = redactSensitiveObject(meta) as Record<string, unknown>;
  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    ...safeMeta,
  };
  if (level === 'error') {
    console.error(JSON.stringify(record));
  } else {
    console.log(JSON.stringify(record));
  }
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!clean) return true;

  // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }

  const ver = net.isIP(clean);
  if (ver === 4) {
    const parts = clean.split('.').map((p) => Number(p));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (ver === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // unique local
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

export function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) return false;
    if (
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.home.arpa') ||
      host === 'metadata.google.internal' ||
      host === 'metadata'
    ) {
      return false;
    }
    if (net.isIP(host)) {
      return !isPrivateOrReservedIp(host);
    }
    // Reject single-word integer/hex host bypasses (e.g., 2130706433 or 0x7f000001)
    if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(host)) {
      return false;
    }
    return host.includes('.');
  } catch {
    return false;
  }
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  if (!isSafeExternalHttpUrl(rawUrl)) {
    throw new Error('Blocked unsafe or private network URL.');
  }
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Blocked private or loopback IP address.');
    }
    return parsed;
  }

  try {
    const records = await Promise.race([
      dns.lookup(host, { all: true }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('DNS timeout')), 2500)),
    ]);
    if (!records || records.length === 0) {
      throw new Error('Host could not be resolved.');
    }
    for (const r of records) {
      if (isPrivateOrReservedIp(r.address)) {
        throw new Error('Resolved destination points to a private or restricted network address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Resolved destination')) {
      throw err;
    }
    // Allow if transient offline DNS only when hostname already passed syntactic check
  }
  return parsed;
}

function timingSafeMatch(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function resolveAuthRole(req: express.Request): {
  authRequired: boolean;
  authenticated: boolean;
  role: AuthRole;
} {
  const adminToken = (process.env.PHONEFARM_ADMIN_TOKEN || '').trim();
  const operatorToken = (process.env.PHONEFARM_OPERATOR_TOKEN || '').trim();
  const authHeader = (req.get('authorization') || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  if (adminToken || operatorToken) {
    if (bearer && adminToken && timingSafeMatch(bearer, adminToken)) {
      return { authRequired: true, authenticated: true, role: 'admin' };
    }
    if (bearer && operatorToken && timingSafeMatch(bearer, operatorToken)) {
      return { authRequired: true, authenticated: true, role: 'operator' };
    }
    return { authRequired: true, authenticated: false, role: 'viewer' };
  }

  // Local workspace without configured server tokens: optional role header allows testing RBAC locally
  const demoRole = (req.get('x-phonefarm-role') || '').trim().toLowerCase();
  const role: AuthRole =
    demoRole === 'viewer' ? 'viewer' : demoRole === 'operator' ? 'operator' : 'admin';
  return { authRequired: false, authenticated: true, role };
}

export function requireRole(minRole: AuthRole): express.RequestHandler {
  const rank: Record<AuthRole, number> = { viewer: 1, operator: 2, admin: 3 };
  return (req, res, next) => {
    const auth = resolveAuthRole(req);
    if (auth.authRequired && !auth.authenticated) {
      res.status(401).json({ error: 'Authentication required. Provide a valid Bearer token.' });
      return;
    }
    if (rank[auth.role] < rank[minRole]) {
      res.status(403).json({
        error: `Forbidden: "${auth.role}" role cannot perform this action (${minRole} required).`,
      });
      return;
    }
    (req as express.Request & { phonefarmRole?: AuthRole }).phonefarmRole = auth.role;
    next();
  };
}

export function parseAllowedOrigins(raw?: string): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      const origin = new URL(trimmed).origin.toLowerCase();
      if (!out.includes(origin)) out.push(origin);
    } catch {
      // ignore invalid origin entry
    }
  }
  return out;
}

export function csrfProtectionMiddleware(allowedOrigin?: string): express.RequestHandler {
  const configuredOrigins = new Set<string>(parseAllowedOrigins(allowedOrigin));
  for (const raw of [process.env.APP_URL, process.env.SHARED_APP_URL]) {
    for (const origin of parseAllowedOrigins(raw)) {
      configuredOrigins.add(origin);
    }
  }

  return (req, res, next) => {
    const method = req.method.toUpperCase();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
      next();
      return;
    }
    const origin = req.get('origin');
    if (origin) {
      let originUrl: URL | null = null;
      try {
        originUrl = new URL(origin);
      } catch {
        originUrl = null;
      }
      const originHost = originUrl ? originUrl.host.toLowerCase() : '';
      const originCanonical = originUrl ? originUrl.origin.toLowerCase() : '';

      const rawHost = (req.get('host') || '').trim().toLowerCase();
      const rawFwdHost = (req.get('x-forwarded-host') || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const expressHost = (req.hostname || '').trim().toLowerCase();
      const originHostname = originUrl ? originUrl.hostname.toLowerCase() : '';

      const sameHost = Boolean(
        originHost &&
          ((rawHost && originHost === rawHost) ||
            (rawFwdHost && originHost === rawFwdHost) ||
            (expressHost && originHostname === expressHost))
      );
      const secFetchSite = (req.get('sec-fetch-site') || '').trim().toLowerCase();
      const browserSameOrigin = secFetchSite === 'same-origin';
      const exactAllowed = Boolean(originCanonical && configuredOrigins.has(originCanonical));
      const bearer = (req.get('authorization') || '').toLowerCase().startsWith('bearer ');

      if (!sameHost && !browserSameOrigin && !exactAllowed && !bearer) {
        res.status(403).json({ error: 'CSRF check failed: cross-origin state mutation rejected.' });
        return;
      }
    }
    next();
  };
}

export function createRateLimiter(opts: { windowMs: number; max: number }): express.RequestHandler {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of buckets.entries()) {
      if (now >= v.resetAt) buckets.delete(k);
    }
  }, Math.max(10_000, opts.windowMs));
  timer.unref?.();

  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl}${req.path.split('/').slice(0, 3).join('/')}`;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(opts.max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, opts.max - bucket.count)));
    if (bucket.count > opts.max) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Rate limit exceeded. Try again in ${retrySec}s.`,
      });
      return;
    }
    next();
  };
}
