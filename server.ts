import express from 'express';
import { createServer as createViteServer } from 'vite';
import * as cheerio from 'cheerio';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import type {
  AnalyticsConfigSummary,
  AnalyticsHitEvent,
  DetectedTracker,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  LinkPresenceSummary,
  LoadMode,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapeSpec,
  ThirdPartyProviderStatus,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

const DEVICE_MODELS: DeviceModel[] = [
  {
    platform: 'android',
    model: 'Pixel 8',
    screen: { width: 1080, height: 2400, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 9 Pro',
    screen: { width: 1280, height: 2856, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S24',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy A54',
    screen: { width: 1080, height: 2340, scale: 2.8125 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'ios',
    model: 'iPhone 15',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 15 Pro Max',
    screen: { width: 1290, height: 2796, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone SE (3rd gen)',
    screen: { width: 750, height: 1334, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
];

// Strictly real, unseeded server state
const sessions = new Map<string, DeviceSession>();
const linkHits = new Map<string, { totalHits: number; lastActiveAt: number; trackers: DetectedTracker[] }>();
const recentHits: AnalyticsHitEvent[] = [];
const sseClients = new Map<string, express.Response>();

// Server-side-only third-party analytics credentials (never returned in plaintext)
const analyticsConfig = {
  ga4: {
    measurementId: (process.env.GA4_MEASUREMENT_ID || '').trim(),
    apiSecret: (process.env.GA4_API_SECRET || '').trim(),
    propertyId: (process.env.GA4_PROPERTY_ID || '').trim(),
    accessToken: (process.env.GA4_ACCESS_TOKEN || '').trim(),
  },
  plausible: {
    siteId: (process.env.PLAUSIBLE_SITE_ID || '').trim(),
    apiKey: (process.env.PLAUSIBLE_API_KEY || '').trim(),
  },
  umami: {
    baseUrl: '',
    websiteId: '',
    apiToken: '',
  },
};

let cachedProviderStatuses: ThirdPartyProviderStatus[] = [
  {
    provider: 'ga4',
    label: 'Google Analytics 4',
    configured: Boolean(analyticsConfig.ga4.propertyId && analyticsConfig.ga4.accessToken),
    activeUsers: null,
    pageViews: null,
    updatedAt: null,
  },
  {
    provider: 'plausible',
    label: 'Plausible Analytics',
    configured: Boolean(analyticsConfig.plausible.siteId && analyticsConfig.plausible.apiKey),
    activeUsers: null,
    pageViews: null,
    updatedAt: null,
  },
  {
    provider: 'umami',
    label: 'Umami Analytics',
    configured: Boolean(
      analyticsConfig.umami.baseUrl &&
        analyticsConfig.umami.websiteId &&
        analyticsConfig.umami.apiToken
    ),
    activeUsers: null,
    pageViews: null,
    updatedAt: null,
  },
];

let nextId = 1;

function createSessionId(): string {
  return `dev-${nextId++}-${Math.random().toString(36).slice(2, 6)}`;
}

function normalizeUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'https://example.com';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function getModelSpec(platform: DevicePlatform, modelName?: string): DeviceModel {
  const byPlatform = DEVICE_MODELS.filter((m) => m.platform === platform);
  if (modelName) {
    const match = byPlatform.find((m) => m.model.toLowerCase() === modelName.toLowerCase());
    if (match) return match;
  }
  return byPlatform[0];
}

function detectThirdPartyTrackers(html: string): DetectedTracker[] {
  const found: DetectedTracker[] = [];
  const seen = new Set<string>();
  const add = (provider: string, id?: string, scriptUrl?: string) => {
    const key = `${provider}:${id || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ provider, id, scriptUrl });
  };

  const ga4Matches = html.match(/G-[A-Z0-9]{6,12}/g) || [];
  for (const id of ga4Matches) add('Google Analytics 4', id);
  if (ga4Matches.length === 0 && /googletagmanager\.com\/gtag\/js|google-analytics\.com\/analytics\.js/i.test(html)) {
    add('Google Analytics');
  }

  const gtmMatches = html.match(/GTM-[A-Z0-9]{5,10}/g) || [];
  for (const id of gtmMatches) add('Google Tag Manager', id);

  const uaMatches = html.match(/UA-\d{4,10}-\d{1,4}/g) || [];
  for (const id of uaMatches) add('Google Analytics (UA)', id);

  if (/plausible\.io\/js\//i.test(html)) {
    const domMatch = html.match(/data-domain=["']([^"']+)["']/i);
    add('Plausible', domMatch?.[1]);
  }

  if (/umami/i.test(html) && /data-website-id=["']([^"']+)["']/i.test(html)) {
    const idMatch = html.match(/data-website-id=["']([^"']+)["']/i);
    add('Umami', idMatch?.[1]);
  }

  if (/posthog\.com|phc_[A-Za-z0-9]{10,}/i.test(html)) {
    const phMatch = html.match(/phc_[A-Za-z0-9]{10,}/);
    add('PostHog', phMatch?.[0]);
  }

  if (/cdn\.mxpnl\.com|mixpanel\.init/i.test(html)) add('Mixpanel');
  if (/cdn\.amplitude\.com|amplitude\.init/i.test(html)) add('Amplitude');
  if (/static\.cloudflareinsights\.com\/beacon/i.test(html)) add('Cloudflare Analytics');
  if (/clarity\.ms\/tag\//i.test(html)) add('Microsoft Clarity');
  if (/static\.hotjar\.com/i.test(html)) add('Hotjar');
  if (/matomo\.js|piwik\.js/i.test(html)) add('Matomo');
  if (/cdn\.usefathom\.com/i.test(html)) add('Fathom');

  return found;
}

function buildRealtimeSnapshot(): RealtimeSnapshot {
  const urlMap = new Map<string, LinkPresenceSummary>();
  const ensureUrl = (url: string): LinkPresenceSummary => {
    let item = urlMap.get(url);
    if (!item) {
      const hitMeta = linkHits.get(url);
      item = {
        url,
        activeDevices: 0,
        totalHits: hitMeta?.totalHits || 0,
        detectedTrackers: hitMeta?.trackers || [],
        lastActiveAt: hitMeta?.lastActiveAt || Date.now(),
      };
      urlMap.set(url, item);
    }
    return item;
  };

  for (const session of sessions.values()) {
    const entry = ensureUrl(session.current_url);
    entry.activeDevices += 1;
    if (session.detectedTrackers && session.detectedTrackers.length > 0) {
      entry.detectedTrackers = session.detectedTrackers;
    }
    if (session.lastLoadedAt && session.lastLoadedAt > entry.lastActiveAt) {
      entry.lastActiveAt = session.lastLoadedAt;
    }
  }

  const byUrl = Array.from(urlMap.values()).sort(
    (a, b) => b.activeDevices - a.activeDevices || b.lastActiveAt - a.lastActiveAt
  );

  return {
    connectedClients: sseClients.size,
    activeDevices: sessions.size,
    byUrl,
    recentHits: recentHits.slice(0, 20),
    providers: cachedProviderStatuses,
  };
}

function broadcastRealtime() {
  if (sseClients.size === 0) return;
  const payload = `data: ${JSON.stringify(buildRealtimeSnapshot())}\n\n`;
  for (const [clientId, client] of sseClients.entries()) {
    if (client.writableEnded || client.destroyed) {
      sseClients.delete(clientId);
      continue;
    }
    try {
      client.write(payload);
    } catch {
      sseClients.delete(clientId);
    }
  }
}

function maskSecretValue(val: string): string {
  if (!val) return '';
  if (val.length <= 4) return '****';
  return `${val.slice(0, 3)}***${val.slice(-2)}`;
}

function getConfigSummary(): AnalyticsConfigSummary {
  return {
    ga4: {
      hasMeasurementId: Boolean(analyticsConfig.ga4.measurementId),
      hasApiSecret: Boolean(analyticsConfig.ga4.apiSecret),
      hasPropertyId: Boolean(analyticsConfig.ga4.propertyId),
      hasAccessToken: Boolean(analyticsConfig.ga4.accessToken),
      measurementIdMasked: maskSecretValue(analyticsConfig.ga4.measurementId),
      propertyId: analyticsConfig.ga4.propertyId,
    },
    plausible: {
      hasSiteId: Boolean(analyticsConfig.plausible.siteId),
      hasApiKey: Boolean(analyticsConfig.plausible.apiKey),
      siteId: analyticsConfig.plausible.siteId,
    },
    umami: {
      hasBaseUrl: Boolean(analyticsConfig.umami.baseUrl),
      hasWebsiteId: Boolean(analyticsConfig.umami.websiteId),
      hasApiToken: Boolean(analyticsConfig.umami.apiToken),
      baseUrl: analyticsConfig.umami.baseUrl,
      websiteId: analyticsConfig.umami.websiteId,
    },
  };
}

async function dispatchToThirdPartyAnalytics(
  session: DeviceSession,
  targetUrl: string,
  pageTitle?: string
): Promise<string[]> {
  const dispatched: string[] = [];

  if (
    analyticsConfig.ga4.measurementId &&
    analyticsConfig.ga4.apiSecret &&
    /^G-[A-Z0-9]+$/i.test(analyticsConfig.ga4.measurementId)
  ) {
    try {
      const mpUrl = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(
        analyticsConfig.ga4.measurementId
      )}&api_secret=${encodeURIComponent(analyticsConfig.ga4.apiSecret)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(mpUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: `${session.id}.${session.createdAt}`,
          events: [
            {
              name: 'page_view',
              params: {
                page_location: targetUrl,
                page_title: pageTitle || session.model,
                engagement_time_msec: 250,
                session_id: String(session.createdAt),
                device_model: session.model,
                device_platform: session.platform,
              },
            },
          ],
        }),
      }).finally(() => clearTimeout(timeout));
      if (res.ok) dispatched.push('GA4 Measurement Protocol');
    } catch {
      // ignore network failures on outbound analytics ping
    }
  }

  if (analyticsConfig.plausible.siteId) {
    try {
      const spec = getModelSpec(session.platform, session.model);
      const res = await fetch('https://plausible.io/api/event', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': spec.userAgent,
        },
        body: JSON.stringify({
          name: 'pageview',
          domain: analyticsConfig.plausible.siteId,
          url: targetUrl,
        }),
      });
      if (res.ok) dispatched.push('Plausible Events');
    } catch {
      // ignore
    }
  }

  return dispatched;
}

async function refreshThirdPartyProviders(): Promise<ThirdPartyProviderStatus[]> {
  const now = Date.now();

  const ga4Configured = Boolean(analyticsConfig.ga4.propertyId && analyticsConfig.ga4.accessToken);
  const ga4Status: ThirdPartyProviderStatus = {
    provider: 'ga4',
    label: 'Google Analytics 4',
    configured: ga4Configured,
    activeUsers: null,
    pageViews: null,
    updatedAt: now,
  };
  if (ga4Configured) {
    if (!/^\d+$/.test(analyticsConfig.ga4.propertyId)) {
      ga4Status.error = 'GA4 Property ID must be numeric.';
    } else {
      try {
        const res = await fetch(
          `https://analyticsdata.googleapis.com/v1beta/properties/${analyticsConfig.ga4.propertyId}:runRealtimeReport`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${analyticsConfig.ga4.accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
            }),
          }
        );
        const body = (await res.json()) as {
          rows?: Array<{ metricValues?: Array<{ value?: string }> }>;
          error?: { message?: string };
        };
        if (!res.ok) {
          ga4Status.error = body?.error?.message || `GA4 API HTTP ${res.status}`;
        } else {
          const row = body.rows?.[0];
          ga4Status.activeUsers = Number(row?.metricValues?.[0]?.value || 0);
          ga4Status.pageViews = Number(row?.metricValues?.[1]?.value || 0);
          ga4Status.detail = `Property ${analyticsConfig.ga4.propertyId}`;
        }
      } catch (err) {
        ga4Status.error = err instanceof Error ? err.message : 'Failed to reach GA4 API';
      }
    }
  }

  const plausibleConfigured = Boolean(
    analyticsConfig.plausible.siteId && analyticsConfig.plausible.apiKey
  );
  const plausibleStatus: ThirdPartyProviderStatus = {
    provider: 'plausible',
    label: 'Plausible Analytics',
    configured: plausibleConfigured,
    activeUsers: null,
    pageViews: null,
    updatedAt: now,
  };
  if (plausibleConfigured) {
    try {
      const res = await fetch(
        `https://plausible.io/api/v1/stats/realtime/visitors?site_id=${encodeURIComponent(
          analyticsConfig.plausible.siteId
        )}`,
        {
          headers: { Authorization: `Bearer ${analyticsConfig.plausible.apiKey}` },
        }
      );
      if (!res.ok) {
        const errBody = await res.text();
        plausibleStatus.error = errBody || `Plausible API HTTP ${res.status}`;
      } else {
        const count = Number(await res.text());
        plausibleStatus.activeUsers = Number.isFinite(count) ? count : 0;
        plausibleStatus.detail = analyticsConfig.plausible.siteId;
      }
    } catch (err) {
      plausibleStatus.error = err instanceof Error ? err.message : 'Failed to reach Plausible';
    }
  }

  const umamiConfigured = Boolean(
    analyticsConfig.umami.baseUrl &&
      analyticsConfig.umami.websiteId &&
      analyticsConfig.umami.apiToken
  );
  const umamiStatus: ThirdPartyProviderStatus = {
    provider: 'umami',
    label: 'Umami Analytics',
    configured: umamiConfigured,
    activeUsers: null,
    pageViews: null,
    updatedAt: now,
  };
  if (umamiConfigured) {
    if (!isSafeExternalHttpUrl(analyticsConfig.umami.baseUrl)) {
      umamiStatus.error = 'Umami Base URL must be a public http(s) URL.';
    } else if (!/^[a-zA-Z0-9_-]+$/.test(analyticsConfig.umami.websiteId)) {
      umamiStatus.error = 'Invalid Umami Website ID format.';
    } else {
      try {
        const cleanBase = analyticsConfig.umami.baseUrl.replace(/\/+$/, '');
        const res = await fetch(
          `${cleanBase}/api/websites/${encodeURIComponent(analyticsConfig.umami.websiteId)}/active`,
          {
            headers: {
              Authorization: `Bearer ${analyticsConfig.umami.apiToken}`,
              Accept: 'application/json',
            },
          }
        );
        const body = (await res.json()) as { x?: number; visitors?: number; message?: string };
        if (!res.ok) {
          umamiStatus.error = body?.message || `Umami API HTTP ${res.status}`;
        } else {
          umamiStatus.activeUsers = Number(body.x ?? body.visitors ?? 0);
          umamiStatus.detail = cleanBase;
        }
      } catch (err) {
        umamiStatus.error = err instanceof Error ? err.message : 'Failed to reach Umami';
      }
    }
  }

  cachedProviderStatuses = [ga4Status, plausibleStatus, umamiStatus];
  broadcastRealtime();
  return cachedProviderStatuses;
}

function recordLinkVisit(
  session: DeviceSession,
  targetUrl: string,
  trackers: DetectedTracker[],
  dispatchedTo: string[]
) {
  const prev = linkHits.get(targetUrl);
  linkHits.set(targetUrl, {
    totalHits: (prev?.totalHits || 0) + 1,
    lastActiveAt: Date.now(),
    trackers: trackers.length > 0 ? trackers : prev?.trackers || [],
  });

  recentHits.unshift({
    id: `hit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: Date.now(),
    deviceId: session.id,
    deviceName: session.name,
    platform: session.platform,
    url: targetUrl,
    detectedTrackers: trackers.map((t) => (t.id ? `${t.provider} (${t.id})` : t.provider)),
    dispatchedTo,
  });
  if (recentHits.length > 30) recentHits.length = 30;

  session.detectedTrackers = trackers;
  session.lastLoadedAt = Date.now();
  broadcastRealtime();
}

async function fetchTargetHtml(
  targetUrl: string,
  platform: DevicePlatform,
  model: string
): Promise<{ html: string; finalUrl: string; status: number }> {
  if (!isSafeExternalHttpUrl(targetUrl)) {
    throw new Error('Only public http:// or https:// URLs are permitted.');
  }

  const spec = getModelSpec(platform, model);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': spec.userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      const text = await res.text();
      return {
        html: `<!doctype html><html><body style="font-family:monospace;padding:16px;white-space:pre-wrap;word-break:break-word;font-size:12px;">${text
          .slice(0, 8000)
          .replace(/</g, '&lt;')}</body></html>`,
        finalUrl: res.url || targetUrl,
        status: res.status,
      };
    }
    const html = await res.text();
    return {
      html,
      finalUrl: res.url || targetUrl,
      status: res.status,
    };
  } finally {
    clearTimeout(timeout);
  }
}

function injectBridgeIntoHtml(html: string, baseUrl: string, sessionId: string): string {
  const $ = cheerio.load(html);
  $('meta[http-equiv="Content-Security-Policy"]').remove();

  if ($('base').length === 0 && $('head').length > 0) {
    $('head').prepend(`<base href="${baseUrl.replace(/"/g, '&quot;')}" />`);
  }

  const bridgeScript = `
<script>
(function() {
  var SESSION_ID = ${JSON.stringify(sessionId)};
  var BASE_URL = ${JSON.stringify(baseUrl)};

  function notifyParent(type, payload) {
    try {
      window.parent.postMessage({ source: 'phonefarm-frame', sessionId: SESSION_ID, type: type, payload: payload }, '*');
    } catch (e) {}
  }

  document.addEventListener('click', function(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a) {
      var href = a.getAttribute('href');
      if (href && !href.startsWith('#') && !href.startsWith('javascript:')) {
        e.preventDefault();
        try {
          var resolved = new URL(href, BASE_URL).href;
          notifyParent('navigate', { url: resolved });
        } catch (err) {}
      }
    }
  }, true);

  window.addEventListener('message', function(ev) {
    var d = ev.data;
    if (!d || d.target !== 'phonefarm-frame') return;
    if (d.type === 'scroll') {
      window.scrollBy({ left: d.dx || 0, top: d.dy || 0, behavior: 'smooth' });
    } else if (d.type === 'tap') {
      var el = document.elementFromPoint(d.x, d.y);
      if (el) {
        el.focus && el.focus();
        el.click && el.click();
      }
    }
  });

  notifyParent('loaded', { url: BASE_URL, title: document.title });
})();
</script>`;

  if ($('body').length > 0) {
    $('body').append(bridgeScript);
  } else {
    $.root().append(bridgeScript);
  }

  return $.html();
}

function extractScrapeData(html: string, spec: ScrapeSpec): unknown {
  const $ = cheerio.load(html);
  const kind = spec.kind || 'selector';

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
        const href = $(el).attr('href') || '';
        const text = $(el).text().trim();
        links.push({ text: text.slice(0, 120), href });
      });
      return spec.limit ? links.slice(0, spec.limit) : links.slice(0, 100);
    }
    case 'text': {
      $('script, style, noscript').remove();
      return $('body').text().replace(/\s+/g, ' ').trim().slice(0, 12000);
    }
    case 'html':
      return $.html().slice(0, 20000);
    case 'selector':
    default: {
      const sel = (spec.selector || 'body').trim() || 'body';
      const nodes = $(sel);
      const out: string[] = [];
      nodes.each((_, el) => {
        if (spec.attr) {
          const v = $(el).attr(spec.attr);
          if (v !== undefined) out.push(v);
        } else {
          out.push($(el).text().replace(/\s+/g, ' ').trim());
        }
      });
      return spec.limit ? out.slice(0, spec.limit) : out.slice(0, 100);
    }
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, sessions: sessions.size });
  });

  app.get('/api/models', (_req, res) => {
    res.json({ models: DEVICE_MODELS });
  });

  app.get('/api/sessions', (_req, res) => {
    const list = Array.from(sessions.values()).sort((a, b) => a.createdAt - b.createdAt);
    res.json({ devices: list });
  });

  app.get('/api/realtime/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const rawId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : '';
    const clientId = rawId && rawId.length <= 64 ? rawId : `sse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    const prev = sseClients.get(clientId);
    if (prev && prev !== res) {
      try {
        prev.end();
      } catch {
        // ignore
      }
    }

    sseClients.set(clientId, res);
    res.write(`data: ${JSON.stringify(buildRealtimeSnapshot())}\n\n`);
    broadcastRealtime();

    const keepAlive = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        clearInterval(keepAlive);
        if (sseClients.get(clientId) === res) {
          sseClients.delete(clientId);
          broadcastRealtime();
        }
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        if (sseClients.get(clientId) === res) {
          sseClients.delete(clientId);
          broadcastRealtime();
        }
      }
    }, 15_000);

    const cleanup = () => {
      clearInterval(keepAlive);
      if (sseClients.get(clientId) === res) {
        sseClients.delete(clientId);
        broadcastRealtime();
      }
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
  });

  app.get('/api/realtime/snapshot', (_req, res) => {
    res.json(buildRealtimeSnapshot());
  });

  app.get('/api/analytics/config', (_req, res) => {
    res.json(getConfigSummary());
  });

  app.post('/api/analytics/config', async (req, res) => {
    const body = req.body || {};

    if (body.ga4 && typeof body.ga4 === 'object') {
      if (typeof body.ga4.measurementId === 'string') {
        analyticsConfig.ga4.measurementId = body.ga4.measurementId.trim();
      }
      if (typeof body.ga4.apiSecret === 'string' && body.ga4.apiSecret !== '__KEEP__') {
        analyticsConfig.ga4.apiSecret = body.ga4.apiSecret.trim();
      }
      if (typeof body.ga4.propertyId === 'string') {
        analyticsConfig.ga4.propertyId = body.ga4.propertyId.trim();
      }
      if (typeof body.ga4.accessToken === 'string' && body.ga4.accessToken !== '__KEEP__') {
        analyticsConfig.ga4.accessToken = body.ga4.accessToken.trim();
      }
    }

    if (body.plausible && typeof body.plausible === 'object') {
      if (typeof body.plausible.siteId === 'string') {
        analyticsConfig.plausible.siteId = body.plausible.siteId.trim();
      }
      if (typeof body.plausible.apiKey === 'string' && body.plausible.apiKey !== '__KEEP__') {
        analyticsConfig.plausible.apiKey = body.plausible.apiKey.trim();
      }
    }

    if (body.umami && typeof body.umami === 'object') {
      if (typeof body.umami.baseUrl === 'string') {
        const candidate = body.umami.baseUrl.trim();
        if (candidate && !isSafeExternalHttpUrl(candidate)) {
          res.status(400).json({ error: 'Umami base URL must be a public http(s) URL.' });
          return;
        }
        analyticsConfig.umami.baseUrl = candidate;
      }
      if (typeof body.umami.websiteId === 'string') {
        analyticsConfig.umami.websiteId = body.umami.websiteId.trim();
      }
      if (typeof body.umami.apiToken === 'string' && body.umami.apiToken !== '__KEEP__') {
        analyticsConfig.umami.apiToken = body.umami.apiToken.trim();
      }
    }

    const providers = await refreshThirdPartyProviders();
    res.json({ config: getConfigSummary(), providers });
  });

  app.post('/api/analytics/refresh', async (_req, res) => {
    const providers = await refreshThirdPartyProviders();
    res.json({ providers, snapshot: buildRealtimeSnapshot() });
  });

  app.post('/api/devices/emulated', async (req, res) => {
    const platform: DevicePlatform = req.body?.platform === 'ios' ? 'ios' : 'android';
    const spec = getModelSpec(platform, req.body?.model);
    const url = normalizeUrl(req.body?.url);
    const loadMode: LoadMode = req.body?.loadMode === 'direct' ? 'direct' : 'proxy';
    const count = sessions.size + 1;
    const session: DeviceSession = {
      id: createSessionId(),
      name: `${spec.model} #${count}`,
      platform,
      model: spec.model,
      kind: 'emulated',
      screen: spec.screen,
      current_url: url,
      history: [url],
      historyIndex: 0,
      loadMode,
      createdAt: Date.now(),
      lastLoadedAt: Date.now(),
    };
    sessions.set(session.id, session);
    recordLinkVisit(session, url, [], []);
    void dispatchToThirdPartyAnalytics(session, url).then((dispatched) => {
      if (dispatched.length > 0) {
        recordLinkVisit(session, url, session.detectedTrackers || [], dispatched);
      }
    });
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/android', async (req, res) => {
    const url = normalizeUrl(req.body?.url);
    const adbBridge = typeof req.body?.adb_bridge === 'string' ? req.body.adb_bridge.trim() : '';
    if (!adbBridge) {
      res.status(400).json({
        error:
          'No local ADB USB daemon detected in cloud sandbox. Connect an external PhoneFarm bridge URL or launch an Emulated Android device instead.',
      });
      return;
    }
    const spec = getModelSpec('android', req.body?.model || 'Pixel 8');
    const session: DeviceSession = {
      id: createSessionId(),
      name: `${spec.model} (USB)`,
      platform: 'android',
      model: spec.model,
      kind: 'real',
      screen: spec.screen,
      current_url: url,
      history: [url],
      historyIndex: 0,
      loadMode: 'proxy',
      wda_base: adbBridge,
      createdAt: Date.now(),
      lastLoadedAt: Date.now(),
    };
    sessions.set(session.id, session);
    const dispatched = await dispatchToThirdPartyAnalytics(session, url);
    recordLinkVisit(session, url, [], dispatched);
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/ios', async (req, res) => {
    const wdaBase = typeof req.body?.wda_base === 'string' ? req.body.wda_base.trim() : '';
    if (!wdaBase) {
      res.status(400).json({ error: 'WebDriverAgent / Appium base URL is required.' });
      return;
    }
    try {
      const parsed = new URL(wdaBase);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'WebDriverAgent URL must start with http:// or https://' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Invalid WebDriverAgent / Appium URL.' });
      return;
    }

    const spec = getModelSpec('ios', req.body?.model || 'iPhone 15');
    const url = normalizeUrl(req.body?.url);
    const session: DeviceSession = {
      id: createSessionId(),
      name: `${spec.model} (WDA)`,
      platform: 'ios',
      model: spec.model,
      kind: 'real',
      screen: spec.screen,
      current_url: url,
      history: [url],
      historyIndex: 0,
      loadMode: 'proxy',
      wda_base: wdaBase,
      createdAt: Date.now(),
      lastLoadedAt: Date.now(),
    };
    sessions.set(session.id, session);
    const dispatched = await dispatchToThirdPartyAnalytics(session, url);
    recordLinkVisit(session, url, [], dispatched);
    res.status(201).json({ device: session });
  });

  app.delete('/api/sessions/:id', (req, res) => {
    const existed = sessions.delete(req.params.id);
    if (!existed) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    broadcastRealtime();
    res.json({ ok: true });
  });

  app.post('/api/sessions/:id/mode', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    session.loadMode = req.body?.loadMode === 'direct' ? 'direct' : 'proxy';
    broadcastRealtime();
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/:id/navigate', async (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const url = normalizeUrl(req.body?.url);
    session.history = session.history.slice(0, session.historyIndex + 1);
    if (session.history[session.history.length - 1] !== url) {
      session.history.push(url);
      session.historyIndex = session.history.length - 1;
    }
    session.current_url = url;
    session.lastLoadedAt = Date.now();

    recordLinkVisit(session, url, session.detectedTrackers || [], []);
    void dispatchToThirdPartyAnalytics(session, url).then((dispatched) => {
      if (dispatched.length > 0) {
        recordLinkVisit(session, url, session.detectedTrackers || [], dispatched);
      }
    });
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/:id/input', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const type = req.body?.type;
    if (type === 'back') {
      if (session.historyIndex > 0) {
        session.historyIndex -= 1;
        session.current_url = session.history[session.historyIndex];
        session.lastLoadedAt = Date.now();
        broadcastRealtime();
      }
      res.json({ ok: true, device: session });
      return;
    }
    res.json({ ok: true, device: session });
  });

  app.get('/api/proxy', async (req, res) => {
    const sessionId = String(req.query.sessionId || '');
    const rawUrl = String(req.query.url || 'https://example.com');
    const session = sessions.get(sessionId);
    const platform: DevicePlatform = session?.platform || 'android';
    const model = session?.model || 'Pixel 8';
    const targetUrl = normalizeUrl(rawUrl);

    try {
      const fetched = await fetchTargetHtml(targetUrl, platform, model);
      const trackers = detectThirdPartyTrackers(fetched.html);
      if (session) {
        session.detectedTrackers = trackers;
        session.lastLoadedAt = Date.now();
        const existingHit = linkHits.get(targetUrl);
        linkHits.set(targetUrl, {
          totalHits: existingHit?.totalHits || 1,
          lastActiveAt: Date.now(),
          trackers,
        });
        broadcastRealtime();
      }
      const modified = injectBridgeIntoHtml(fetched.html, fetched.finalUrl, sessionId);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.send(modified);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to fetch page';
      res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html>
<head><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;font-family:-apple-system,system-ui,sans-serif;background:#fafafa;color:#111827;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;">
  <div style="max-width:300px;text-align:center;">
    <div style="font-size:15px;font-weight:600;margin-bottom:6px;">Preview unavailable</div>
    <div style="font-size:13px;color:#6b7280;line-height:1.5;margin-bottom:14px;">${msg.replace(/</g, '&lt;')}</div>
    <div style="font-size:12px;color:#9ca3af;word-break:break-all;">${targetUrl.replace(/</g, '&lt;')}</div>
  </div>
</body>
</html>`);
    }
  });

  app.post('/api/scrape-all', async (req, res) => {
    const spec: ScrapeSpec = {
      kind: req.body?.kind || 'selector',
      selector: req.body?.selector,
      attr: req.body?.attr ?? null,
      limit: req.body?.limit ?? null,
    };

    const targets = Array.from(sessions.values());
    const results: ScrapeDeviceResult[] = await Promise.all(
      targets.map(async (session) => {
        const start = Date.now();
        try {
          const fetched = await fetchTargetHtml(
            session.current_url,
            session.platform,
            session.model
          );
          const data = extractScrapeData(fetched.html, spec);
          return {
            id: session.id,
            name: session.name,
            platform: session.platform,
            model: session.model,
            url: fetched.finalUrl,
            ok: true,
            data,
            durationMs: Date.now() - start,
          };
        } catch (err) {
          return {
            id: session.id,
            name: session.name,
            platform: session.platform,
            model: session.model,
            url: session.current_url,
            ok: false,
            error: err instanceof Error ? err.message : 'Scrape failed',
            durationMs: Date.now() - start,
          };
        }
      })
    );

    res.json({ results });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PhoneFarm server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
