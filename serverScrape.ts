import * as cheerio from 'cheerio';
import type { ScrapePreviewResult, ScrapeSpec } from './src/types.ts';
import { assertSafePublicUrl } from './serverSecurity.ts';

interface RobotsCacheEntry {
  fetchedAt: number;
  disallowPaths: string[];
  allowPaths: string[];
  rawSnippet: string;
}

const robotsCache = new Map<string, RobotsCacheEntry>();
const ROBOTS_TTL_MS = 180_000;

export async function checkRobotsTxt(
  targetUrl: string,
  userAgent = 'PhoneFarmBot'
): Promise<{ allowed: boolean; rule?: string }> {
  try {
    const parsed = await assertSafePublicUrl(targetUrl);
    const origin = parsed.origin;
    const now = Date.now();
    let cached = robotsCache.get(origin);
    if (!cached || now - cached.fetchedAt > ROBOTS_TTL_MS) {
      const robotsUrl = `${origin}/robots.txt`;
      let text = '';
      try {
        const res = await fetch(robotsUrl, {
          headers: { 'User-Agent': userAgent },
          signal: AbortSignal.timeout(3500),
        });
        if (res.ok) {
          text = await res.text();
        }
      } catch {
        text = '';
      }

      const disallowPaths: string[] = [];
      const allowPaths: string[] = [];
      let inWildcardSection = false;
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.split('#')[0].trim();
        if (!line) continue;
        const [rawKey, ...rest] = line.split(':');
        if (!rawKey || rest.length === 0) continue;
        const key = rawKey.trim().toLowerCase();
        const val = rest.join(':').trim();
        if (key === 'user-agent') {
          const ua = val.toLowerCase();
          inWildcardSection = ua === '*' || ua.includes('phonefarm');
        } else if (inWildcardSection && key === 'disallow' && val) {
          disallowPaths.push(val);
        } else if (inWildcardSection && key === 'allow' && val) {
          allowPaths.push(val);
        }
      }
      cached = {
        fetchedAt: now,
        disallowPaths,
        allowPaths,
        rawSnippet: text.slice(0, 300),
      };
      if (robotsCache.size > 100) {
        const oldest = robotsCache.keys().next().value;
        if (oldest) robotsCache.delete(oldest);
      }
      robotsCache.set(origin, cached);
    }

    const reqPath = `${parsed.pathname || '/'}${parsed.search || ''}`;
    let longestAllow = '';
    for (const a of cached.allowPaths) {
      if (reqPath.startsWith(a) && a.length > longestAllow.length) longestAllow = a;
    }
    let longestDisallow = '';
    for (const d of cached.disallowPaths) {
      if (d === '/' || (reqPath.startsWith(d) && d.length > longestDisallow.length)) {
        longestDisallow = d;
      }
    }
    if (longestDisallow && longestDisallow.length > longestAllow.length) {
      return { allowed: false, rule: `Disallow: ${longestDisallow}` };
    }
    return { allowed: true };
  } catch {
    return { allowed: true };
  }
}

// Lightweight XPath evaluator over Cheerio AST covering standard expressions like //h1, //a/@href, //div[@class="price"]
function evaluateSimpleXPath(html: string, rawExpr: string, limit: number): string[] {
  const expr = (rawExpr || '//body').trim();
  const $ = cheerio.load(html);

  const attrMatch = /\/@([a-zA-Z0-9_-]+)$/.exec(expr);
  const attrName = attrMatch ? attrMatch[1] : null;
  const pathPart = attrName ? expr.slice(0, -attrName.length - 2) : expr;

  const segments = pathPart
    .replace(/^\/+/, '')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) return [];

  const cssChain = segments
    .map((seg) => {
      const predMatch = /^([a-zA-Z0-9_*]+)(?:\[@([a-zA-Z0-9_-]+)=["']([^"']+)["']\])?$/.exec(seg);
      if (!predMatch) return seg;
      const tag = predMatch[1] === '*' ? '*' : predMatch[1];
      const attr = predMatch[2];
      const val = predMatch[3];
      if (attr && val !== undefined) return `${tag}[${attr}="${val}"]`;
      return tag;
    })
    .join(' ');

  const out: string[] = [];
  try {
    $(cssChain || 'body').each((_, el) => {
      if (out.length >= limit) return false;
      if (attrName) {
        const v = $(el).attr(attrName);
        if (v !== undefined) out.push(v);
      } else {
        const t = $(el).text().replace(/\s+/g, ' ').trim();
        if (t) out.push(t);
      }
    });
  } catch {
    return [];
  }
  return out;
}

// Safe JSONPath evaluator supporting $.a.b[*].c over <script type="application/ld+json"> or raw JSON body
function evaluateJsonPath(rawContent: string, rawExpr: string, limit: number): unknown[] {
  const docs: unknown[] = [];
  const trimmed = rawContent.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      docs.push(JSON.parse(trimmed));
    } catch {
      // fall through to script tag scan
    }
  }
  if (docs.length === 0) {
    const $ = cheerio.load(rawContent);
    $('script[type="application/ld+json"], script[type="application/json"]').each((_, el) => {
      const txt = $(el).text().trim();
      if (!txt) return;
      try {
        docs.push(JSON.parse(txt));
      } catch {
        // skip invalid JSON block
      }
    });
  }

  const expr = (rawExpr || '$').trim().replace(/^\$\.?/, '');
  const tokens = expr ? expr.split('.').filter(Boolean) : [];
  const results: unknown[] = [];

  function walk(node: unknown, idx: number) {
    if (results.length >= limit) return;
    if (idx >= tokens.length) {
      results.push(node);
      return;
    }
    const token = tokens[idx];
    const bracketMatch = /^([^[\]]*)\[(\*|\d+)\]$/.exec(token);
    if (bracketMatch) {
      const key = bracketMatch[1];
      const sub = key && node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : node;
      if (Array.isArray(sub)) {
        if (bracketMatch[2] === '*') {
          for (const item of sub) walk(item, idx + 1);
        } else {
          const i = Number(bracketMatch[2]);
          if (i < sub.length) walk(sub[i], idx + 1);
        }
      }
      return;
    }
    if (node && typeof node === 'object' && !Array.isArray(node)) {
      const next = (node as Record<string, unknown>)[token];
      if (next !== undefined) walk(next, idx + 1);
    }
  }

  for (const doc of docs) {
    walk(doc, 0);
  }
  return results.slice(0, limit);
}

export function extractScrapeData(html: string, spec: ScrapeSpec): unknown {
  const $ = cheerio.load(html);
  const kind = spec.kind || 'selector';
  const limit = spec.limit && spec.limit > 0 ? Math.min(spec.limit, 500) : 100;

  switch (kind) {
    case 'title':
      return $('title').first().text().trim();
    case 'meta': {
      const metas: Record<string, string> = {};
      $('meta').each((_, el) => {
        const key = $(el).attr('name') || $(el).attr('property') || $(el).attr('http-equiv');
        const val = $(el).attr('content');
        if (key && val) metas[key] = val;
      });
      return metas;
    }
    case 'links': {
      const links: Array<{ text: string; href: string }> = [];
      $('a[href]').each((_, el) => {
        if (links.length >= limit) return false;
        const href = $(el).attr('href') || '';
        const text = $(el).text().replace(/\s+/g, ' ').trim();
        links.push({ text: text.slice(0, 120), href });
      });
      return links;
    }
    case 'text': {
      $('script, style, noscript').remove();
      return $('body').text().replace(/\s+/g, ' ').trim().slice(0, 12000);
    }
    case 'html':
      return $.html().slice(0, 20000);
    case 'xpath':
      return evaluateSimpleXPath(html, spec.selector || '//h1', limit);
    case 'regex': {
      const rawPattern = (spec.selector || '[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}').trim().slice(0, 240);
      try {
        const re = new RegExp(rawPattern, 'gi');
        const matches: string[] = [];
        const sourceText = $('body').text() || html;
        let m: RegExpExecArray | null;
        let guard = 0;
        while ((m = re.exec(sourceText)) !== null && matches.length < limit && guard < 1000) {
          guard += 1;
          if (m[0]) matches.push(m[0].trim().slice(0, 240));
          if (m[0].length === 0) re.lastIndex += 1;
        }
        return matches;
      } catch {
        return [];
      }
    }
    case 'jsonpath':
      return evaluateJsonPath(html, spec.selector || '$.name', limit);
    case 'selector':
    default: {
      const sel = (spec.selector || 'body').trim() || 'body';
      const nodes = $(sel);
      const out: string[] = [];
      nodes.each((_, el) => {
        if (out.length >= limit) return false;
        if (spec.attr) {
          const v = $(el).attr(spec.attr);
          if (v !== undefined) out.push(v);
        } else {
          out.push($(el).text().replace(/\s+/g, ' ').trim());
        }
      });
      return out;
    }
  }
}

export function validateScrapeOutput(
  data: unknown,
  spec: ScrapeSpec
): { valid: boolean; issues: string[] } {
  const issues: string[] = [];
  const rule = spec.validation;
  if (!rule) return { valid: true, issues: [] };

  const items = Array.isArray(data)
    ? data
    : data && typeof data === 'object'
      ? Object.values(data as Record<string, unknown>)
      : typeof data === 'string' && data.trim()
        ? [data]
        : [];

  if (rule.required && items.length === 0) {
    issues.push('Required extraction returned zero values.');
  }
  if (typeof rule.minItems === 'number' && rule.minItems > 0 && items.length < rule.minItems) {
    issues.push(`Expected at least ${rule.minItems} items, got ${items.length}.`);
  }
  if (rule.pattern && items.length > 0) {
    try {
      const re = new RegExp(rule.pattern);
      const failing = items.filter((v) => !re.test(typeof v === 'string' ? v : JSON.stringify(v)));
      if (failing.length > 0) {
        issues.push(`${failing.length} item(s) failed pattern /${rule.pattern}/`);
      }
    } catch {
      issues.push('Invalid validation regex pattern.');
    }
  }
  return { valid: issues.length === 0, issues };
}

export function findNextPaginationUrl(html: string, baseUrl: string, paginationSelector?: string): string | null {
  if (!paginationSelector || !paginationSelector.trim()) return null;
  try {
    const $ = cheerio.load(html);
    const nextEl = $(paginationSelector.trim()).first();
    const href = nextEl.attr('href');
    if (!href || href.startsWith('#') || href.startsWith('javascript:')) return null;
    const resolved = new URL(href, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return resolved.href;
  } catch {
    return null;
  }
}

export function buildScrapePreview(html: string, url: string, finalUrl: string, spec: ScrapeSpec, durationMs: number, robots: { allowed: boolean; rule?: string }): ScrapePreviewResult {
  const extracted = extractScrapeData(html, spec);
  const samples = Array.isArray(extracted)
    ? extracted.slice(0, 12)
    : extracted && typeof extracted === 'object'
      ? Object.entries(extracted as Record<string, unknown>).slice(0, 12).map(([k, v]) => `${k}: ${String(v)}`)
      : extracted
        ? [extracted]
        : [];

  const $ = cheerio.load(html);
  const candidateSelectors = ['h1', 'h2', 'title', 'a[href]', 'p', 'meta[name="description"]', 'article', '[class*="price" i]', 'button'];
  const suggestedSelectors: Array<{ selector: string; count: number; sample: string }> = [];
  for (const sel of candidateSelectors) {
    try {
      const matched = $(sel);
      if (matched.length === 0) continue;
      const firstText = (matched.first().text() || matched.first().attr('content') || matched.first().attr('href') || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 72);
      suggestedSelectors.push({ selector: sel, count: matched.length, sample: firstText });
    } catch {
      // ignore selector error
    }
  }

  return {
    url,
    finalUrl,
    ok: true,
    matchCount: Array.isArray(extracted)
      ? extracted.length
      : extracted && typeof extracted === 'object'
        ? Object.keys(extracted as Record<string, unknown>).length
        : extracted
          ? 1
          : 0,
    samples,
    robotsAllowed: robots.allowed,
    ...(robots.rule ? { robotsRule: robots.rule } : {}),
    suggestedSelectors,
    durationMs,
  };
}
