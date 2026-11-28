import express from 'express';
import { createServer as createViteServer } from 'vite';
import * as cheerio from 'cheerio';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  ActiveBrowserSummary,
  AiBrowseAction,
  AiBrowsePlanResponse,
  AnalyticsHitEvent,
  BrowserStatus,
  DetectedTracker,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  LinkPresenceSummary,
  LoadMode,
  PageLinkOption,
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

  function extractPageContext() {
    var textSnippet = '';
    var links = [];
    var seenHref = Object.create(null);
    try {
      var rawText = (document.body && document.body.innerText) ? document.body.innerText : '';
      textSnippet = rawText.replace(/\\s+/g, ' ').trim().slice(0, 1000);
    } catch (e) {}
    try {
      var anchors = document.querySelectorAll('a[href]');
      for (var i = 0; i < anchors.length && links.length < 15; i++) {
        var a = anchors[i];
        var rawHref = a.getAttribute('href');
        if (!rawHref || rawHref.charAt(0) === '#' || rawHref.indexOf('javascript:') === 0 || rawHref.indexOf('mailto:') === 0 || rawHref.indexOf('tel:') === 0) {
          continue;
        }
        var label = (a.innerText || a.textContent || a.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim();
        if (!label) continue;
        try {
          var abs = new URL(rawHref, BASE_URL).href;
          if ((abs.indexOf('http://') === 0 || abs.indexOf('https://') === 0) && !seenHref[abs]) {
            seenHref[abs] = true;
            links.push({ text: label.slice(0, 80), href: abs });
          }
        } catch (err) {}
      }
    } catch (e) {}
    return {
      url: BASE_URL,
      title: document.title || '',
      scrollPercent: getScrollPercent(),
      textSnippet: textSnippet,
      links: links
    };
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
    setTimeout(function() {
      notifyParent('context', extractPageContext());
    }, 500);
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

  function dispatchHumanSignal() {
    try {
      window.dispatchEvent(new Event('pointerdown'));
      window.dispatchEvent(new Event('touchstart'));
    } catch (e) {}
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
    if (d.type === 'scroll' || d.type === 'ai_scroll') {
      dispatchHumanSignal();
      window.scrollBy({ left: d.dx || 0, top: d.dy || 0, behavior: 'smooth' });
      pendingInteractions += 1;
      setTimeout(function() {
        sendHeartbeat();
        notifyParent('context', extractPageContext());
      }, 450);
    } else if (d.type === 'request_context') {
      notifyParent('context', extractPageContext());
    } else if (d.type === 'ai_click_url' && d.url) {
      dispatchHumanSignal();
      pendingInteractions += 1;
      var matched = null;
      try {
        var anchors = document.querySelectorAll('a[href]');
        for (var i = 0; i < anchors.length; i++) {
          var raw = anchors[i].getAttribute('href');
          if (!raw) continue;
          try {
            if (new URL(raw, BASE_URL).href === d.url) {
              matched = anchors[i];
              break;
            }
          } catch (err) {}
        }
      } catch (e) {}
      if (matched) {
        matched.scrollIntoView && matched.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(function() {
          matched.click();
        }, 250);
      } else {
        notifyParent('navigate', { url: d.url });
      }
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

  function createDeviceSession(opts: {
    name: string;
    platform: DevicePlatform;
    spec: DeviceModel;
    kind: 'emulated' | 'real';
    url: string;
    loadMode?: LoadMode;
    wdaBase?: string;
  }): DeviceSession {
    const now = Date.now();
    const session: DeviceSession = {
      id: createSessionId(),
      name: opts.name,
      platform: opts.platform,
      model: opts.spec.model,
      osVersion: opts.spec.osVersion,
      kind: opts.kind,
      screen: opts.spec.screen,
      current_url: opts.url,
      history: [opts.url],
      historyIndex: 0,
      loadMode: opts.loadMode === 'direct' ? 'direct' : 'proxy',
      ...(opts.wdaBase ? { wda_base: opts.wdaBase } : {}),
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
    recordLinkVisit(session, opts.url, [], 'open');
    return session;
  }

  app.post('/api/devices/emulated', (req, res) => {
    const platform: DevicePlatform = req.body?.platform === 'ios' ? 'ios' : 'android';
    const spec = getModelSpec(platform, req.body?.model);
    const url = normalizeUrl(req.body?.url);
    const loadMode: LoadMode = req.body?.loadMode === 'direct' ? 'direct' : 'proxy';
    const session = createDeviceSession({
      name: `${spec.model} #${sessions.size + 1}`,
      platform,
      spec,
      kind: 'emulated',
      url,
      loadMode,
    });
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/android', (req, res) => {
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
    const session = createDeviceSession({
      name: `${spec.model} (USB)`,
      platform: 'android',
      spec,
      kind: 'real',
      url,
      wdaBase: adbBridge,
    });
    res.status(201).json({ device: session });
  });

  app.post('/api/devices/ios', (req, res) => {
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
    const session = createDeviceSession({
      name: `${spec.model} (WDA)`,
      platform: 'ios',
      spec,
      kind: 'real',
      url,
      wdaBase,
    });
    res.status(201).json({ device: session });
  });

  app.delete('/api/sessions/:id', (req, res) => {
    const existed = sessions.delete(req.params.id);
    if (!existed) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    aiClaimedUrls.delete(req.params.id);
    sessionRecentUrls.delete(req.params.id);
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

    const canon = canonicalUrl(url);
    const existingClaim = aiClaimedUrls.get(session.id);
    if (existingClaim && canonicalUrl(existingClaim.url) === canon) {
      aiClaimedUrls.delete(session.id);
    }
    const recent = sessionRecentUrls.get(session.id) || [];
    if (recent[recent.length - 1] !== canon) {
      sessionRecentUrls.set(session.id, [...recent.slice(-7), canon]);
    }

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
      recordSiteLinks(
        fetched.finalUrl,
        extractInternalLinksFromHtml(fetched.html, fetched.finalUrl)
      );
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

  interface CachedFleetPlan {
    createdAt: number;
    variations: AiBrowsePlanResponse[];
    nextIndex: number;
  }

  const aiFleetCache = new Map<string, CachedFleetPlan>();
  const aiInFlight = new Map<string, Promise<CachedFleetPlan>>();
  const siteKnownLinks = new Map<string, Map<string, string>>();
  const aiClaimedUrls = new Map<string, { url: string; claimedAt: number }>();
  const sessionRecentUrls = new Map<string, string[]>();
  const AI_CACHE_TTL_MS = 120_000;
  const AI_CLAIM_TTL_MS = 20_000;

  let geminiQueue: Promise<unknown> = Promise.resolve();
  let lastGeminiCallAt = 0;

  function scheduleGeminiCall<T>(task: () => Promise<T>): Promise<T> {
    const run = geminiQueue.then(async () => {
      const waitMs = Math.max(0, 260 - (Date.now() - lastGeminiCallAt));
      if (waitMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
      lastGeminiCallAt = Date.now();
      return task();
    });
    geminiQueue = run.catch(() => undefined);
    return run;
  }

  function canonicalUrl(raw: string): string {
    try {
      const parsed = new URL(raw);
      parsed.hash = '';
      if (!parsed.pathname) parsed.pathname = '/';
      return parsed.href;
    } catch {
      return raw.trim();
    }
  }

  function extractInternalLinksFromHtml(html: string, baseUrl: string): PageLinkOption[] {
    const out: PageLinkOption[] = [];
    const seen = new Set<string>();
    try {
      const baseHost = new URL(baseUrl).hostname.toLowerCase();
      const $ = cheerio.load(html);
      $('a[href]').each((_, el) => {
        if (out.length >= 25) return false;
        const rawHref = ($(el).attr('href') || '').trim();
        if (
          !rawHref ||
          rawHref.startsWith('#') ||
          rawHref.startsWith('javascript:') ||
          rawHref.startsWith('mailto:') ||
          rawHref.startsWith('tel:')
        ) {
          return;
        }
        try {
          const resolved = new URL(rawHref, baseUrl);
          resolved.hash = '';
          if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
          if (resolved.hostname.toLowerCase() !== baseHost) return;
          if (/\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|css|js|xml|json)$/i.test(resolved.pathname)) {
            return;
          }
          const href = resolved.href;
          if (!isSafeExternalHttpUrl(href) || seen.has(href)) return;
          seen.add(href);
          const text =
            $(el).text().replace(/\s+/g, ' ').trim().slice(0, 80) || resolved.pathname || href;
          out.push({ text, href });
        } catch {
          // ignore malformed href
        }
      });
    } catch {
      // ignore html parse errors
    }
    return out;
  }

  function recordSiteLinks(baseUrl: string, candidateLinks: PageLinkOption[]) {
    try {
      const host = new URL(baseUrl).hostname.toLowerCase();
      let hostMap = siteKnownLinks.get(host);
      if (!hostMap) {
        if (siteKnownLinks.size >= 30) {
          const oldestHost = siteKnownLinks.keys().next().value;
          if (oldestHost) siteKnownLinks.delete(oldestHost);
        }
        hostMap = new Map<string, string>();
        siteKnownLinks.set(host, hostMap);
      }
      for (const item of candidateLinks) {
        if (!item?.href || !isSafeExternalHttpUrl(item.href)) continue;
        try {
          const parsed = new URL(item.href);
          parsed.hash = '';
          if (parsed.hostname.toLowerCase() !== host) continue;
          if (/\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|css|js|xml|json)$/i.test(parsed.pathname)) {
            continue;
          }
          const cleanHref = parsed.href;
          if (!hostMap.has(cleanHref) && hostMap.size < 40) {
            hostMap.set(cleanHref, (item.text || parsed.pathname).trim().slice(0, 80));
          }
        } catch {
          // ignore invalid URL
        }
      }
    } catch {
      // ignore invalid baseUrl
    }
  }

  function formatGeminiError(err: unknown): { status: number; message: string } {
    const raw = err instanceof Error ? err.message : 'Gemini request failed';
    let code = 502;
    let parsedMsg = raw;

    try {
      const jsonStart = raw.indexOf('{');
      if (jsonStart !== -1) {
        const obj = JSON.parse(raw.slice(jsonStart)) as {
          error?: { code?: number; message?: string; status?: string };
        };
        if (obj?.error?.code) code = obj.error.code;
        if (obj?.error?.message) parsedMsg = obj.error.message;
      }
    } catch {
      // keep raw message
    }

    if (code === 429 || /RESOURCE_EXHAUSTED|quota/i.test(raw)) {
      const retryMatch = parsedMsg.match(/Please retry in ([^\.\n]+)/i);
      const retryNote = retryMatch ? ` Retry in ${retryMatch[1].trim()}.` : '';
      return {
        status: 429,
        message: `Gemini API quota limit reached.${retryNote} You can select a billing-enabled API key in Settings > Secrets to increase your quota.`,
      };
    }
    if (code === 403 || /PERMISSION_DENIED/i.test(raw)) {
      return {
        status: 403,
        message: 'Gemini API permission denied. Please check your API key in Settings > Secrets.',
      };
    }
    if (code === 400 || /API_KEY_INVALID/i.test(raw)) {
      return {
        status: 400,
        message: 'Invalid Gemini API key. Please check your API key in Settings > Secrets.',
      };
    }
    if (code === 404 || /NOT_FOUND/i.test(raw)) {
      return {
        status: 404,
        message: 'Requested Gemini model was not found.',
      };
    }

    const firstSentence = parsedMsg.split(/\n/)[0].trim().slice(0, 180);
    return { status: code >= 400 && code < 600 ? code : 502, message: firstSentence || 'Gemini request failed' };
  }

  function sanitizePlanVariation(
    raw: Partial<AiBrowsePlanResponse> | undefined,
    allowedLinkSet: Set<string>,
    historyDepth: number,
    scrollPercent: number,
    allowClickLink: boolean
  ): AiBrowsePlanResponse {
    const rawActions = Array.isArray(raw?.actions) ? raw.actions : [];
    const sanitizedActions: AiBrowseAction[] = [];

    for (const act of rawActions.slice(0, 7)) {
      const type = act?.type;
      const note =
        typeof act?.note === 'string' && act.note.trim()
          ? act.note.trim().slice(0, 80)
          : 'Browsing page';
      const pauseMs =
        typeof act?.pauseMs === 'number' && Number.isFinite(act.pauseMs)
          ? Math.max(1200, Math.min(5000, Math.round(act.pauseMs)))
          : 2200;

      if (type === 'scroll') {
        const dy =
          typeof act.dy === 'number' && Number.isFinite(act.dy)
            ? Math.max(-450, Math.min(600, Math.round(act.dy)))
            : 320;
        sanitizedActions.push({ type: 'scroll', dy, pauseMs, note });
      } else if (type === 'click_link' && allowClickLink && typeof act.targetUrl === 'string') {
        const candidate = canonicalUrl(act.targetUrl.trim());
        if (allowedLinkSet.has(candidate) && isSafeExternalHttpUrl(candidate)) {
          sanitizedActions.push({ type: 'click_link', targetUrl: candidate, pauseMs, note });
          break;
        }
      } else if (type === 'back' && historyDepth > 0) {
        sanitizedActions.push({ type: 'back', pauseMs, note });
        break;
      } else if (type === 'pause') {
        sanitizedActions.push({ type: 'pause', pauseMs, note });
      }
    }

    if (sanitizedActions.length === 0) {
      sanitizedActions.push({
        type: 'scroll',
        dy: scrollPercent > 75 ? -240 : 300,
        pauseMs: 2400,
        note: 'Reading page sections',
      });
    }

    return {
      personaLabel:
        typeof raw?.personaLabel === 'string' && raw.personaLabel.trim()
          ? raw.personaLabel.trim().slice(0, 40)
          : 'Mobile visitor',
      thought:
        typeof raw?.thought === 'string' && raw.thought.trim()
          ? raw.thought.trim().slice(0, 80)
          : sanitizedActions[0].note,
      actions: sanitizedActions,
    };
  }

  function assignSeparatePageForPhone(
    sessionId: string,
    normUrl: string,
    normGivenUrl: string,
    siteLinks: PageLinkOption[],
    basePlan: AiBrowsePlanResponse
  ): AiBrowsePlanResponse {
    const now = Date.now();
    for (const [sid, claim] of aiClaimedUrls.entries()) {
      if (now - claim.claimedAt > AI_CLAIM_TTL_MS || !sessions.has(sid)) {
        aiClaimedUrls.delete(sid);
      }
    }

    const mySession = sessions.get(sessionId);
    const myCreatedAt = mySession?.createdAt ?? now;

    // Count occupied pages across all OTHER open emulated phones
    const occupiedCounts = new Map<string, number>();
    let claimedByOtherOnCurrent = 0;
    let olderUnclaimedOnCurrent = 0;

    for (const other of sessions.values()) {
      if (other.id === sessionId || other.kind !== 'emulated') continue;
      const claim = aiClaimedUrls.get(other.id);
      const otherCurrent = canonicalUrl(other.current_url);
      const effective = claim ? canonicalUrl(claim.url) : otherCurrent;
      occupiedCounts.set(effective, (occupiedCounts.get(effective) || 0) + 1);

      if (claim && canonicalUrl(claim.url) === normUrl) {
        claimedByOtherOnCurrent += 1;
      } else if (!claim && otherCurrent === normUrl && other.createdAt < myCreatedAt) {
        olderUnclaimedOnCurrent += 1;
      }
    }

    const currentConflict = claimedByOtherOnCurrent + olderUnclaimedOnCurrent;
    const otherOnGivenUrl = occupiedCounts.get(normGivenUrl) || 0;

    // Build full list of same-site pages (excluding current URL)
    const candidateMap = new Map<string, PageLinkOption>();
    if (normGivenUrl !== normUrl) {
      candidateMap.set(normGivenUrl, { text: 'Main page', href: normGivenUrl });
    }
    for (const item of siteLinks) {
      const href = canonicalUrl(item.href);
      if (href !== normUrl && !candidateMap.has(href)) {
        candidateMap.set(href, { text: item.text, href });
      }
    }
    const candidates = Array.from(candidateMap.values());

    // Keep one phone on the main URL if nobody else is covering it
    if (normUrl !== normGivenUrl && otherOnGivenUrl === 0) {
      aiClaimedUrls.set(sessionId, { url: normGivenUrl, claimedAt: now });
      return {
        personaLabel: basePlan.personaLabel,
        thought: 'Returning to cover main page',
        actions: [
          { type: 'scroll', dy: 220, pauseMs: 1100, note: 'Quick glance here' },
          { type: 'click_link', targetUrl: normGivenUrl, pauseMs: 900, note: 'Opening main URL' },
        ],
      };
    }

    const recent = new Set(sessionRecentUrls.get(sessionId) || []);
    const ranked = candidates
      .map((c) => {
        const occ = occupiedCounts.get(c.href) || 0;
        const wasRecent = recent.has(c.href) ? 1 : 0;
        return { ...c, occ, wasRecent };
      })
      .sort((a, b) => a.occ - b.occ || a.wasRecent - b.wasRecent);

    const bestTarget = ranked[0];

    // If another phone already owns or shares this exact page and a less-occupied page exists, move immediately
    if (
      currentConflict > 0 &&
      bestTarget &&
      bestTarget.occ <= currentConflict &&
      bestTarget.occ === 0
    ) {
      aiClaimedUrls.set(sessionId, { url: bestTarget.href, claimedAt: now });
      const prevScroll = basePlan.actions.find((a) => a.type === 'scroll');
      const shortIntro: AiBrowseAction = prevScroll
        ? { ...prevScroll, pauseMs: Math.min(prevScroll.pauseMs ?? 1200, 1200) }
        : { type: 'scroll', dy: 260, pauseMs: 1100, note: 'Scanning links' };

      return {
        personaLabel: basePlan.personaLabel,
        thought: `Switching to ${bestTarget.text}`,
        actions: [
          shortIntro,
          {
            type: 'click_link',
            targetUrl: bestTarget.href,
            pauseMs: 900,
            note: `Opening ${bestTarget.text}`.slice(0, 80),
          },
        ],
      };
    }

    // If this phone owns the current page, claim it and filter any Gemini click_link so it never collides
    aiClaimedUrls.set(sessionId, { url: normUrl, claimedAt: now });

    const filteredActions: AiBrowseAction[] = [];
    for (const act of basePlan.actions) {
      if (act.type === 'click_link') {
        const unoccupied = ranked.find((c) => c.occ === 0);
        if (unoccupied) {
          aiClaimedUrls.set(sessionId, { url: unoccupied.href, claimedAt: now });
          filteredActions.push({
            ...act,
            targetUrl: unoccupied.href,
            note: `Exploring ${unoccupied.text}`.slice(0, 80),
          });
          break;
        }
        continue;
      }
      filteredActions.push(act);
    }

    if (filteredActions.length === 0) {
      filteredActions.push({
        type: 'scroll',
        dy: 300,
        pauseMs: 2200,
        note: 'Reading page content',
      });
    }

    return {
      personaLabel: basePlan.personaLabel,
      thought: basePlan.thought,
      actions: filteredActions,
    };
  }

  app.post('/api/ai/browse-step', async (req, res) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error: 'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const sessionId =
      typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim().slice(0, 80) : '';
    const instruction =
      typeof req.body?.instruction === 'string' && req.body.instruction.trim()
        ? req.body.instruction.trim().slice(0, 500)
        : 'Browse naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.';
    const deviceName =
      typeof req.body?.deviceName === 'string' ? req.body.deviceName.trim().slice(0, 80) : 'Mobile Device';
    const osVersion =
      typeof req.body?.osVersion === 'string' ? req.body.osVersion.trim().slice(0, 40) : '';
    const rawUrl = normalizeUrl(typeof req.body?.url === 'string' ? req.body.url : 'https://example.com');
    if (!isSafeExternalHttpUrl(rawUrl)) {
      res.status(400).json({ error: 'Only public http:// or https:// URLs are supported.' });
      return;
    }
    const url = canonicalUrl(rawUrl);

    const rawGivenUrl =
      typeof req.body?.givenUrl === 'string' && req.body.givenUrl.trim()
        ? normalizeUrl(req.body.givenUrl)
        : url;
    const givenUrl = isSafeExternalHttpUrl(rawGivenUrl) ? canonicalUrl(rawGivenUrl) : url;

    let givenHost = '';
    try {
      givenHost = new URL(givenUrl).hostname.toLowerCase();
    } catch {
      givenHost = '';
    }

    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 160) : '';
    const scrollPercent =
      typeof req.body?.scrollPercent === 'number' && Number.isFinite(req.body.scrollPercent)
        ? Math.max(0, Math.min(100, Math.round(req.body.scrollPercent)))
        : 0;
    const textSnippet =
      typeof req.body?.textSnippet === 'string' ? req.body.textSnippet.trim().slice(0, 1200) : '';
    const historyDepth =
      typeof req.body?.historyDepth === 'number' && Number.isFinite(req.body.historyDepth)
        ? Math.max(0, Math.min(50, Math.round(req.body.historyDepth)))
        : 0;

    const rawLinks = Array.isArray(req.body?.links) ? req.body.links : [];
    const incomingLinks: PageLinkOption[] = [];
    for (const item of rawLinks.slice(0, 25)) {
      if (!item || typeof item.href !== 'string' || typeof item.text !== 'string') continue;
      const href = canonicalUrl(item.href.trim());
      const text = item.text.trim().slice(0, 80);
      if (!text || !isSafeExternalHttpUrl(href)) continue;
      try {
        if (givenHost && new URL(href).hostname.toLowerCase() !== givenHost) continue;
      } catch {
        continue;
      }
      incomingLinks.push({ text, href });
    }
    if (incomingLinks.length > 0) {
      recordSiteLinks(givenUrl, incomingLinks);
    }

    // Ensure site-wide links are populated even in Direct mode or first hydration tick
    if (givenHost && (!siteKnownLinks.get(givenHost) || siteKnownLinks.get(givenHost)!.size === 0)) {
      try {
        const fetched = await fetchTargetHtml(givenUrl, 'android', 'Pixel 8');
        recordSiteLinks(
          fetched.finalUrl,
          extractInternalLinksFromHtml(fetched.html, fetched.finalUrl)
        );
      } catch {
        // continue gracefully even if server pre-fetch fails
      }
    }

    const siteMap = givenHost ? siteKnownLinks.get(givenHost) : undefined;
    const links: PageLinkOption[] = [];
    const allowedLinkSet = new Set<string>();
    if (siteMap) {
      for (const [href, text] of siteMap.entries()) {
        if (href === url || allowedLinkSet.has(href)) continue;
        allowedLinkSet.add(href);
        links.push({ text, href });
        if (links.length >= 25) break;
      }
    }

    const recentActions: string[] = Array.isArray(req.body?.recentActions)
      ? (req.body.recentActions as unknown[])
          .filter((s): s is string => typeof s === 'string')
          .slice(-5)
          .map((s) => s.slice(0, 100))
      : [];

    const cacheKey = `${instruction.toLowerCase()}::${givenUrl}::${url}`;
    const now = Date.now();
    const cached = aiFleetCache.get(cacheKey);
    if (cached && now - cached.createdAt < AI_CACHE_TTL_MS && cached.variations.length > 0) {
      const idx = cached.nextIndex % cached.variations.length;
      cached.nextIndex = (idx + 1) % cached.variations.length;
      const coordinated = sessionId
        ? assignSeparatePageForPhone(sessionId, url, givenUrl, links, cached.variations[idx])
        : cached.variations[idx];
      res.json(coordinated);
      return;
    }

    try {
      let pending = aiInFlight.get(cacheKey);
      if (!pending) {
        pending = (async (): Promise<CachedFleetPlan> => {
          const ai = new GoogleGenAI({
            apiKey,
            httpOptions: {
              headers: {
                'User-Agent': 'aistudio-build',
              },
            },
          });

          const prompt = [
            `User instruction: ${instruction}`,
            `Sample device: ${deviceName}${osVersion ? ` (${osVersion})` : ''}`,
            `Target site base URL: ${givenUrl}`,
            `Current page URL: ${url}`,
            title ? `Page title: ${title}` : '',
            `Current scroll position: ${scrollPercent}%`,
            `Browser history depth: ${historyDepth}`,
            recentActions.length > 0 ? `Recent actions: ${recentActions.join(' -> ')}` : '',
            textSnippet
              ? `Visible page text excerpt:\n${textSnippet}`
              : 'Visible page text excerpt: (unavailable)',
            links.length > 0
              ? `Other same-site pages discovered:\n${links.slice(0, 15).map((l, i) => `${i + 1}. "${l.text}" -> ${l.href}`).join('\n')}`
              : 'Other same-site pages: none detected',
          ]
            .filter(Boolean)
            .join('\n\n');

          const systemInstruction =
            'You coordinate realistic mobile human visitors browsing separate pages across the same website. ' +
            'Generate 4 distinct visitor variations for this page. Each variation should contain 4 to 6 natural browsing actions: smooth scrolls (dy 180-500 down, occasional -140 to -260 re-reading) and realistic reading pauses (1400-4000 ms). ' +
            'At most 1 variation may optionally end with click_link to one of Other same-site pages discovered (copy exact href into targetUrl) so visitors occasionally move to fresh pages. Keep notes concise (under 6 words).';

          const response = await scheduleGeminiCall(async () => {
            for (let attempt = 0; attempt < 3; attempt++) {
              try {
                return await ai.models.generateContent({
                  model: 'gemini-3.1-flash-lite',
                  contents: prompt,
                  config: {
                    systemInstruction,
                    responseMimeType: 'application/json',
                    responseSchema: {
                      type: Type.OBJECT,
                      properties: {
                        variations: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.OBJECT,
                            properties: {
                              personaLabel: {
                                type: Type.STRING,
                                description: 'Short label for this mobile visitor persona.',
                              },
                              thought: {
                                type: Type.STRING,
                                description: 'Brief 3-6 word summary of what the visitor is doing.',
                              },
                              actions: {
                                type: Type.ARRAY,
                                items: {
                                  type: Type.OBJECT,
                                  properties: {
                                    type: {
                                      type: Type.STRING,
                                      description: 'One of: scroll, pause, click_link, back',
                                    },
                                    dy: {
                                      type: Type.INTEGER,
                                      description: 'Vertical scroll delta in pixels when type is scroll.',
                                    },
                                    pauseMs: {
                                      type: Type.INTEGER,
                                      description: 'Pause duration in milliseconds.',
                                    },
                                    targetUrl: {
                                      type: Type.STRING,
                                      description: 'Exact href from the same-site pages list when type is click_link.',
                                    },
                                    note: {
                                      type: Type.STRING,
                                      description: 'Short human-readable status note for this step.',
                                    },
                                  },
                                  required: ['type', 'note'],
                                },
                              },
                            },
                            required: ['personaLabel', 'thought', 'actions'],
                          },
                        },
                      },
                      required: ['variations'],
                    },
                  },
                });
              } catch (callErr) {
                const formattedErr = formatGeminiError(callErr);
                const isTransient = formattedErr.status === 503 || formattedErr.status === 500;
                if (!isTransient || attempt === 2) {
                  throw callErr;
                }
                await new Promise((resolve) => setTimeout(resolve, 650 * (attempt + 1)));
              }
            }
            return undefined;
          });

          const rawText = (response?.text ?? '{}').trim();
          const parsed = JSON.parse(rawText) as { variations?: Array<Partial<AiBrowsePlanResponse>> };
          const rawVariations = Array.isArray(parsed.variations) ? parsed.variations : [];
          let clickLinkBudget = 1;
          const variations = rawVariations.slice(0, 6).map((v) => {
            const sanitized = sanitizePlanVariation(
              v,
              allowedLinkSet,
              historyDepth,
              scrollPercent,
              clickLinkBudget > 0
            );
            if (sanitized.actions.some((a) => a.type === 'click_link')) {
              clickLinkBudget -= 1;
            }
            return sanitized;
          });

          if (variations.length === 0) {
            variations.push(
              sanitizePlanVariation(undefined, allowedLinkSet, historyDepth, scrollPercent, false)
            );
          }

          const nowTs = Date.now();
          for (const [k, v] of aiFleetCache.entries()) {
            if (nowTs - v.createdAt >= AI_CACHE_TTL_MS) {
              aiFleetCache.delete(k);
            }
          }
          if (aiFleetCache.size >= 50) {
            const oldestKey = aiFleetCache.keys().next().value;
            if (oldestKey) aiFleetCache.delete(oldestKey);
          }

          const entry: CachedFleetPlan = {
            createdAt: nowTs,
            variations,
            nextIndex: 0,
          };
          aiFleetCache.set(cacheKey, entry);
          return entry;
        })().finally(() => {
          if (aiInFlight.get(cacheKey) === pending) {
            aiInFlight.delete(cacheKey);
          }
        });

        aiInFlight.set(cacheKey, pending);
      }

      const entry = await pending;
      const idx = entry.nextIndex % entry.variations.length;
      entry.nextIndex = (idx + 1) % entry.variations.length;
      const coordinated = sessionId
        ? assignSeparatePageForPhone(sessionId, url, givenUrl, links, entry.variations[idx])
        : entry.variations[idx];
      res.json(coordinated);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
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
