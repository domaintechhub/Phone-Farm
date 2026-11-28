import express from 'express';
import { createServer as createViteServer } from 'vite';
import * as cheerio from 'cheerio';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import type {
  ActiveBrowserSummary,
  AnalyticsHitEvent,
  BrowserStatus,
  DetectedTracker,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  LinkPresenceSummary,
  LoadMode,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapeSpec,
} from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

const DEVICE_MODELS: DeviceModel[] = [
  // Android (Android 10 through Android 16)
  {
    platform: 'android',
    model: 'Pixel 9 Pro',
    osVersion: 'Android 16',
    screen: { width: 1280, height: 2856, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 16; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 9',
    osVersion: 'Android 15',
    screen: { width: 1080, height: 2424, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S25 Ultra',
    osVersion: 'Android 15',
    screen: { width: 1440, height: 3120, scale: 3.5 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; SM-S938B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/132.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'OnePlus 13',
    osVersion: 'Android 15',
    screen: { width: 1440, height: 3168, scale: 3.5 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 15; CPH2653) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 8',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2400, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S24',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy A55',
    osVersion: 'Android 14',
    screen: { width: 1080, height: 2340, scale: 2.8125 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; SM-A556B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Xiaomi 14',
    osVersion: 'Android 14',
    screen: { width: 1200, height: 2670, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; 23127PN0CG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Pixel 7a',
    osVersion: 'Android 13',
    screen: { width: 1080, height: 2400, scale: 2.625 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; Pixel 7a) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy A54',
    osVersion: 'Android 13',
    screen: { width: 1080, height: 2340, scale: 2.8125 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'OnePlus 11',
    osVersion: 'Android 13',
    screen: { width: 1440, height: 3216, scale: 3.5 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 13; CPH2449) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/118.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Redmi Note 11',
    osVersion: 'Android 12',
    screen: { width: 1080, height: 2400, scale: 2.75 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 12; 2201117TG) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Moto G Power',
    osVersion: 'Android 11',
    screen: { width: 720, height: 1600, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 11; moto g power (2021)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/108.0.0.0 Mobile Safari/537.36',
  },
  {
    platform: 'android',
    model: 'Galaxy S10',
    osVersion: 'Android 10',
    screen: { width: 1440, height: 3040, scale: 4.0 },
    userAgent:
      'Mozilla/5.0 (Linux; Android 10; SM-G973F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/102.0.0.0 Mobile Safari/537.36',
  },

  // iOS (iOS 14 through iOS 18)
  {
    platform: 'ios',
    model: 'iPhone 16 Pro Max',
    osVersion: 'iOS 18.2',
    screen: { width: 1320, height: 2868, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16 Pro',
    osVersion: 'iOS 18.1',
    screen: { width: 1206, height: 2622, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 16',
    osVersion: 'iOS 18.0',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 15 Pro Max',
    osVersion: 'iOS 17.6',
    screen: { width: 1290, height: 2796, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 15',
    osVersion: 'iOS 17.5',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 14 Pro',
    osVersion: 'iOS 17.2',
    screen: { width: 1179, height: 2556, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 14',
    osVersion: 'iOS 16.6',
    screen: { width: 1170, height: 2532, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 13',
    osVersion: 'iOS 16.5',
    screen: { width: 1170, height: 2532, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 16_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone SE (3rd gen)',
    osVersion: 'iOS 17.5',
    screen: { width: 750, height: 1334, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 12 mini',
    osVersion: 'iOS 15.8',
    screen: { width: 1080, height: 2340, scale: 3.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone 11',
    osVersion: 'iOS 15.7',
    screen: { width: 828, height: 1792, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 15_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/15.6 Mobile/15E148 Safari/604.1',
  },
  {
    platform: 'ios',
    model: 'iPhone XR',
    osVersion: 'iOS 14.8',
    screen: { width: 828, height: 1792, scale: 2.0 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 14_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.1.2 Mobile/15E148 Safari/604.1',
  },
];

const BROWSER_TIMEOUT_MS = 6500;

// Strictly real, unseeded server state
const sessions = new Map<string, DeviceSession>();
const linkHits = new Map<
  string,
  { totalHits: number; totalBrowseMs: number; lastActiveAt: number; trackers: DetectedTracker[] }
>();
const recentHits: AnalyticsHitEvent[] = [];
const sseClients = new Map<string, express.Response>();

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

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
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

function getEffectiveStatusAndPendingMs(
  session: DeviceSession,
  now: number
): { status: BrowserStatus; pendingMs: number } {
  if (session.browserStatus === 'browsing') {
    if (session.lastHeartbeatAt > 0 && now - session.lastHeartbeatAt <= BROWSER_TIMEOUT_MS) {
      const pendingMs = Math.min(Math.max(0, now - session.lastHeartbeatAt), 2500);
      return { status: 'browsing', pendingMs };
    }
    session.browserStatus = 'idle';
    return { status: 'idle', pendingMs: 0 };
  }
  return { status: session.browserStatus, pendingMs: 0 };
}

function buildRealtimeSnapshot(): RealtimeSnapshot {
  const now = Date.now();
  const urlMap = new Map<string, LinkPresenceSummary>();
  const ensureUrl = (url: string): LinkPresenceSummary => {
    let item = urlMap.get(url);
    if (!item) {
      const hitMeta = linkHits.get(url);
      item = {
        url,
        activeDevices: 0,
        activeBrowsers: 0,
        totalHits: hitMeta?.totalHits || 0,
        totalBrowseMs: hitMeta?.totalBrowseMs || 0,
        detectedTrackers: hitMeta?.trackers || [],
        lastActiveAt: hitMeta?.lastActiveAt || now,
      };
      urlMap.set(url, item);
    }
    return item;
  };

  let activeBrowsers = 0;
  let totalPendingBrowseMs = 0;
  const activeSessions: ActiveBrowserSummary[] = [];

  for (const session of sessions.values()) {
    const { status, pendingMs } = getEffectiveStatusAndPendingMs(session, now);
    if (status === 'browsing') {
      activeBrowsers += 1;
    }
    totalPendingBrowseMs += pendingMs;

    const entry = ensureUrl(session.current_url);
    entry.activeDevices += 1;
    if (status === 'browsing') {
      entry.activeBrowsers += 1;
      entry.totalBrowseMs += pendingMs;
    }
    if (session.detectedTrackers && session.detectedTrackers.length > 0) {
      entry.detectedTrackers = session.detectedTrackers;
    }
    const latestTouch = Math.max(session.lastHeartbeatAt || 0, session.lastLoadedAt || 0);
    if (latestTouch > entry.lastActiveAt) {
      entry.lastActiveAt = latestTouch;
    }

    activeSessions.push({
      id: session.id,
      name: session.name,
      platform: session.platform,
      model: session.model,
      url: session.current_url,
      pageTitle: session.pageTitle,
      loadMode: session.loadMode === 'direct' ? 'direct' : 'proxy',
      status,
      activeBrowseMs: session.activeBrowseMs + pendingMs,
      pageStartedAt: session.pageStartedAt,
      lastHeartbeatAt: session.lastHeartbeatAt,
      scrollPercent: session.scrollPercent,
      interactions: session.interactions,
    });
  }

  activeSessions.sort((a, b) => {
    if (a.status === 'browsing' && b.status !== 'browsing') return -1;
    if (a.status !== 'browsing' && b.status === 'browsing') return 1;
    return b.activeBrowseMs - a.activeBrowseMs || a.pageStartedAt - b.pageStartedAt;
  });

  const byUrl = Array.from(urlMap.values()).sort(
    (a, b) =>
      b.activeBrowsers - a.activeBrowsers ||
      b.activeDevices - a.activeDevices ||
      b.lastActiveAt - a.lastActiveAt
  );

  let totalOpens = 0;
  let totalBrowseMs = totalPendingBrowseMs;
  for (const item of linkHits.values()) {
    totalOpens += item.totalHits;
    totalBrowseMs += item.totalBrowseMs;
  }

  return {
    serverNow: now,
    connectedClients: sseClients.size,
    activeDevices: sessions.size,
    activeBrowsers,
    totalOpens,
    totalBrowseMs,
    byUrl,
    activeSessions,
    recentHits: recentHits.slice(0, 20),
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

function recordLinkVisit(
  session: DeviceSession,
  targetUrl: string,
  trackers: DetectedTracker[],
  eventType: 'open' | 'loaded' = 'open'
) {
  const now = Date.now();
  const prev = linkHits.get(targetUrl);
  linkHits.set(targetUrl, {
    totalHits: (prev?.totalHits || 0) + (eventType === 'open' ? 1 : 0),
    totalBrowseMs: prev?.totalBrowseMs || 0,
    lastActiveAt: now,
    trackers: trackers.length > 0 ? trackers : prev?.trackers || [],
  });

  recentHits.unshift({
    id: `hit-${now}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now,
    deviceId: session.id,
    deviceName: session.name,
    platform: session.platform,
    url: targetUrl,
    eventType,
    detectedTrackers: trackers.map((t) => (t.id ? `${t.provider} (${t.id})` : t.provider)),
  });
  if (recentHits.length > 30) recentHits.length = 30;

  session.detectedTrackers = trackers;
  session.lastLoadedAt = now;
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

  let targetPathSearchHash = '/';
  let targetHost = 'site';
  try {
    const parsed = new URL(baseUrl);
    targetPathSearchHash = `${parsed.pathname || '/'}${parsed.search || ''}${parsed.hash || ''}`;
    targetHost = parsed.hostname || 'site';
  } catch {
    // keep defaults
  }

  const headIsolationScript = `
<script data-phonefarm="isolation">
(function() {
  var SID = ${safeInlineJson(sessionId)};
  var HOST = ${safeInlineJson(targetHost)};
  var TARGET_PATH = ${safeInlineJson(targetPathSearchHash)};

  // Align SPA pathname without reloading so client routers render the target route
  try {
    if (window.location && window.location.pathname && window.location.pathname.indexOf('/api/proxy') === 0) {
      window.history.replaceState(window.history.state, '', TARGET_PATH);
    }
  } catch (e) {}

  // Per-phone isolated Storage adapter backed by native localStorage or memory
  function createIsolatedStorage(prefix, backing) {
    var mem = Object.create(null);
    function keys() {
      var list = [];
      try {
        for (var i = 0; i < backing.length; i++) {
          var k = backing.key(i);
          if (k && k.indexOf(prefix) === 0) list.push(k.slice(prefix.length));
        }
        return list;
      } catch (e) {
        return Object.keys(mem);
      }
    }
    return {
      get length() { return keys().length; },
      key: function(idx) { var list = keys(); return idx >= 0 && idx < list.length ? list[idx] : null; },
      getItem: function(k) {
        try { return backing.getItem(prefix + String(k)); } catch (e) {
          var key = String(k);
          return Object.prototype.hasOwnProperty.call(mem, key) ? mem[key] : null;
        }
      },
      setItem: function(k, v) {
        try { backing.setItem(prefix + String(k), String(v)); } catch (e) { mem[String(k)] = String(v); }
      },
      removeItem: function(k) {
        try { backing.removeItem(prefix + String(k)); } catch (e) { delete mem[String(k)]; }
      },
      clear: function() {
        var list = keys();
        for (var i = 0; i < list.length; i++) {
          try { backing.removeItem(prefix + list[i]); } catch (e) {}
        }
        mem = Object.create(null);
      }
    };
  }

  try {
    var lsIso = createIsolatedStorage('__pf_' + SID + '_' + HOST + '_ls:', window.localStorage);
    var ssIso = createIsolatedStorage('__pf_' + SID + '_' + HOST + '_ss:', window.sessionStorage);
    Object.defineProperty(window, 'localStorage', { configurable: true, get: function() { return lsIso; } });
    Object.defineProperty(window, 'sessionStorage', { configurable: true, get: function() { return ssIso; } });
  } catch (e) {}

  // Per-phone isolated cookie jar so analytics SDKs assign distinct client IDs per phone
  try {
    var jarKey = '__pf_jar_' + SID + '_' + HOST;
    var jar = {};
    try {
      var rawJar = window.sessionStorage && window.localStorage ? lsIso.getItem(jarKey) : null;
      if (rawJar) jar = JSON.parse(rawJar) || {};
    } catch (e) { jar = {}; }

    function saveJar() {
      try { lsIso && lsIso.setItem(jarKey, JSON.stringify(jar)); } catch (e) {}
    }

    function pruneExpired() {
      var now = Date.now();
      var changed = false;
      for (var k in jar) {
        if (Object.prototype.hasOwnProperty.call(jar, k) && jar[k].exp && jar[k].exp <= now) {
          delete jar[k];
          changed = true;
        }
      }
      if (changed) saveJar();
    }

    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: function() {
        pruneExpired();
        var pairs = [];
        for (var k in jar) {
          if (Object.prototype.hasOwnProperty.call(jar, k)) {
            pairs.push(k + '=' + jar[k].val);
          }
        }
        return pairs.join('; ');
      },
      set: function(cookieStr) {
        if (typeof cookieStr !== 'string') return;
        var parts = cookieStr.split(';');
        var nv = parts[0] || '';
        var eq = nv.indexOf('=');
        if (eq <= 0) return;
        var name = nv.slice(0, eq).trim();
        var val = nv.slice(eq + 1).trim();
        var exp = 0;
        for (var i = 1; i < parts.length; i++) {
          var attr = parts[i].trim();
          var low = attr.toLowerCase();
          if (low.indexOf('max-age=') === 0) {
            var secs = parseInt(attr.slice(8), 10);
            if (!isNaN(secs)) exp = secs <= 0 ? 1 : Date.now() + secs * 1000;
          } else if (low.indexOf('expires=') === 0) {
            var ts = Date.parse(attr.slice(8));
            if (!isNaN(ts)) exp = ts;
          }
        }
        if (exp > 0 && exp <= Date.now()) {
          delete jar[name];
        } else {
          jar[name] = { val: val, exp: exp };
        }
        saveJar();
      }
    });
  } catch (e) {}
})();
</script>`;

  if ($('head').length > 0) {
    if ($('base').length === 0) {
      $('head').prepend(`<base href="${baseUrl.replace(/"/g, '&quot;')}" />`);
    }
    $('head').prepend(headIsolationScript);
  } else {
    $.root().prepend(`<head>${headIsolationScript}<base href="${baseUrl.replace(/"/g, '&quot;')}" /></head>`);
  }

  const bridgeScript = `
<script data-phonefarm="bridge">
(function() {
  var SESSION_ID = ${safeInlineJson(sessionId)};
  var BASE_URL = ${safeInlineJson(baseUrl)};
  var pendingInteractions = 0;
  var lastScrollMark = 0;
  var sentLoaded = false;

  function getScrollPercent() {
    try {
      var doc = document.documentElement;
      var body = document.body;
      var scrollTop = window.pageYOffset || (doc && doc.scrollTop) || (body && body.scrollTop) || 0;
      var scrollHeight = Math.max(
        doc ? doc.scrollHeight : 0,
        body ? body.scrollHeight : 0
      );
      var clientHeight = window.innerHeight || (doc ? doc.clientHeight : 0) || 1;
      var maxScroll = scrollHeight - clientHeight;
      if (maxScroll <= 0) return 0;
      return Math.max(0, Math.min(100, Math.round((scrollTop / maxScroll) * 100)));
    } catch (e) {
      return 0;
    }
  }

  function notifyParent(type, payload) {
    try {
      window.parent.postMessage({ source: 'phonefarm-frame', sessionId: SESSION_ID, type: type, payload: payload }, '*');
    } catch (e) {}
  }

  function sendLoaded() {
    if (sentLoaded) return;
    sentLoaded = true;
    notifyParent('loaded', {
      url: BASE_URL,
      title: document.title || '',
      visible: document.visibilityState === 'visible',
      scrollPercent: getScrollPercent()
    });
  }

  function sendHeartbeat() {
    var visible = document.visibilityState === 'visible';
    var delta = pendingInteractions;
    pendingInteractions = 0;
    notifyParent('heartbeat', {
      url: BASE_URL,
      title: document.title || '',
      visible: visible,
      scrollPercent: getScrollPercent(),
      interactionsDelta: delta
    });
  }

  document.addEventListener('click', function(e) {
    pendingInteractions += 1;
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

  window.addEventListener('scroll', function() {
    var now = Date.now();
    if (now - lastScrollMark > 600) {
      lastScrollMark = now;
      pendingInteractions += 1;
    }
  }, { passive: true });

  window.addEventListener('keydown', function() {
    pendingInteractions += 1;
  }, { passive: true });

  window.addEventListener('touchstart', function() {
    pendingInteractions += 1;
  }, { passive: true });

  document.addEventListener('visibilitychange', function() {
    notifyParent('visibility', {
      visible: document.visibilityState === 'visible',
      scrollPercent: getScrollPercent(),
      interactionsDelta: pendingInteractions,
      title: document.title || ''
    });
    pendingInteractions = 0;
  });

  window.addEventListener('message', function(ev) {
    var d = ev.data;
    if (!d || d.target !== 'phonefarm-frame') return;
    if (d.type === 'scroll') {
      window.scrollBy({ left: d.dx || 0, top: d.dy || 0, behavior: 'smooth' });
      pendingInteractions += 1;
    } else if (d.type === 'tap') {
      var el = document.elementFromPoint(d.x, d.y);
      if (el) {
        el.focus && el.focus();
        el.click && el.click();
      }
      pendingInteractions += 1;
    }
  });

  if (document.readyState === 'complete' || document.readyState === 'interactive') {
    sendLoaded();
  } else {
    document.addEventListener('DOMContentLoaded', sendLoaded, { once: true });
    window.addEventListener('load', sendLoaded, { once: true });
  }

  setInterval(function() {
    if (document.visibilityState === 'visible') {
      sendHeartbeat();
    }
  }, 2000);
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
    const clientId =
      rawId && rawId.length <= 64
        ? rawId
        : `sse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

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

  app.post('/api/devices/emulated', (req, res) => {
    const now = Date.now();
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
      osVersion: spec.osVersion,
      kind: 'emulated',
      screen: spec.screen,
      current_url: url,
      history: [url],
      historyIndex: 0,
      loadMode,
      createdAt: now,
      lastLoadedAt: now,
      browserStatus: 'loading',
      pageStartedAt: now,
      lastHeartbeatAt: 0,
      activeBrowseMs: 0,
      totalBrowseMs: 0,
      scrollPercent: 0,
      interactions: 0,
    };
    sessions.set(session.id, session);
    recordLinkVisit(session, url, [], 'open');
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/android', (req, res) => {
    const now = Date.now();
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
      osVersion: spec.osVersion,
      kind: 'real',
      screen: spec.screen,
      current_url: url,
      history: [url],
      historyIndex: 0,
      loadMode: 'proxy',
      wda_base: adbBridge,
      createdAt: now,
      lastLoadedAt: now,
      browserStatus: 'loading',
      pageStartedAt: now,
      lastHeartbeatAt: 0,
      activeBrowseMs: 0,
      totalBrowseMs: 0,
      scrollPercent: 0,
      interactions: 0,
    };
    sessions.set(session.id, session);
    recordLinkVisit(session, url, [], 'open');
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/ios', (req, res) => {
    const now = Date.now();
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
      osVersion: spec.osVersion,
      kind: 'real',
      screen: spec.screen,
      current_url: url,
      history: [url],
      historyIndex: 0,
      loadMode: 'proxy',
      wda_base: wdaBase,
      createdAt: now,
      lastLoadedAt: now,
      browserStatus: 'loading',
      pageStartedAt: now,
      lastHeartbeatAt: 0,
      activeBrowseMs: 0,
      totalBrowseMs: 0,
      scrollPercent: 0,
      interactions: 0,
    };
    sessions.set(session.id, session);
    recordLinkVisit(session, url, [], 'open');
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
    session.browserStatus = 'loading';
    session.lastHeartbeatAt = 0;
    broadcastRealtime();
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/:id/navigate', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const now = Date.now();
    const url = normalizeUrl(req.body?.url);
    session.history = session.history.slice(0, session.historyIndex + 1);
    if (session.history[session.history.length - 1] !== url) {
      session.history.push(url);
      session.historyIndex = session.history.length - 1;
    }
    session.current_url = url;
    session.lastLoadedAt = now;
    session.pageStartedAt = now;
    session.activeBrowseMs = 0;
    session.lastHeartbeatAt = 0;
    session.scrollPercent = 0;
    session.browserStatus = 'loading';
    session.pageTitle = undefined;

    recordLinkVisit(session, url, session.detectedTrackers || [], 'open');
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/:id/input', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const type = req.body?.type;
    session.interactions += 1;
    if (type === 'back') {
      if (session.historyIndex > 0) {
        const now = Date.now();
        session.historyIndex -= 1;
        session.current_url = session.history[session.historyIndex];
        session.lastLoadedAt = now;
        session.pageStartedAt = now;
        session.activeBrowseMs = 0;
        session.lastHeartbeatAt = 0;
        session.scrollPercent = 0;
        session.browserStatus = 'loading';
        recordLinkVisit(session, session.current_url, session.detectedTrackers || [], 'open');
      }
      res.json({ ok: true, device: session });
      return;
    }
    broadcastRealtime();
    res.json({ ok: true, device: session });
  });

  app.post('/api/sessions/:id/heartbeat', (req, res) => {
    const session = sessions.get(req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }

    const now = Date.now();
    const visible = Boolean(req.body?.visible);
    const pageLoaded = Boolean(req.body?.pageLoaded);

    if (typeof req.body?.scrollPercent === 'number' && Number.isFinite(req.body.scrollPercent)) {
      session.scrollPercent = Math.max(0, Math.min(100, Math.round(req.body.scrollPercent)));
    }

    if (typeof req.body?.interactionsDelta === 'number' && Number.isFinite(req.body.interactionsDelta)) {
      const deltaInteractions = Math.max(0, Math.min(50, Math.round(req.body.interactionsDelta)));
      session.interactions += deltaInteractions;
    }

    if (typeof req.body?.title === 'string') {
      const cleanTitle = req.body.title.trim().slice(0, 160);
      if (cleanTitle) session.pageTitle = cleanTitle;
    }

    const wasLoading = session.browserStatus === 'loading';

    if (visible) {
      let deltaMs = 0;
      if (session.browserStatus === 'browsing' && session.lastHeartbeatAt > 0) {
        deltaMs = Math.max(0, Math.min(now - session.lastHeartbeatAt, 5000));
      }
      session.activeBrowseMs += deltaMs;
      session.totalBrowseMs += deltaMs;

      const hit = linkHits.get(session.current_url);
      if (hit) {
        hit.totalBrowseMs += deltaMs;
        hit.lastActiveAt = now;
      } else {
        linkHits.set(session.current_url, {
          totalHits: 1,
          totalBrowseMs: deltaMs,
          lastActiveAt: now,
          trackers: session.detectedTrackers || [],
        });
      }

      session.browserStatus = 'browsing';
      session.lastHeartbeatAt = now;
    } else {
      session.browserStatus = 'idle';
      session.lastHeartbeatAt = now;
    }

    if (pageLoaded && wasLoading) {
      recordLinkVisit(session, session.current_url, session.detectedTrackers || [], 'loaded');
    } else {
      broadcastRealtime();
    }

    res.json({ ok: true });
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
      const $title = cheerio.load(fetched.html)('title').first().text().trim();
      if (session) {
        session.detectedTrackers = trackers;
        if ($title) session.pageTitle = $title;
        session.lastLoadedAt = Date.now();
        const existingHit = linkHits.get(targetUrl);
        linkHits.set(targetUrl, {
          totalHits: existingHit?.totalHits || 1,
          totalBrowseMs: existingHit?.totalBrowseMs || 0,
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

  // 1-second real-time presence ticker: checks active heartbeat timeouts and streams live browse timers
  setInterval(() => {
    if (sessions.size === 0 || sseClients.size === 0) return;
    const now = Date.now();
    let hasLiveOrTransition = false;
    for (const session of sessions.values()) {
      if (session.browserStatus === 'browsing') {
        if (now - session.lastHeartbeatAt > BROWSER_TIMEOUT_MS) {
          session.browserStatus = 'idle';
        }
        hasLiveOrTransition = true;
      }
    }
    if (hasLiveOrTransition) {
      broadcastRealtime();
    }
  }, 1000);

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
