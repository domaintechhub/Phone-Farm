import type {
  ActiveBrowserSummary,
  AnalyticsHitEvent,
  AnalyticsSavedView,
  AnalyticsScheduledReport,
  AuditLogEntry,
  AuthRole,
  BridgeTestResult,
  BrowserStatus,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  DiscoveredBridgeDevice,
  HeartbeatBatchItem,
  HeartbeatLeadEventInput,
  HeartbeatPayload,
  LinkPresenceSummary,
  LoadMode,
  MemoryMitigationType,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapePreviewResult,
  ScrapeSpec,
  SearchEngineOption,
  SearchPagePerformanceRow,
  SearchPerformanceSnapshot,
  SearchQueryPerformanceRow,
  SearchRankCheckItem,
  SearchSeoAuditItem,
  SessionPreset,
  TrafficAttributionInput,
  WebsiteResolveResponse,
  WebsiteSearchCandidate,
} from '../types.ts';
import { DEVICE_MODELS } from './deviceModels.ts';
import {
  appendDeviceActivity,
  buildDeterministicIdentity,
  deriveConnectionState,
  tickDeviceBatteryAndNetwork,
} from './deviceIdentity.ts';
import { looksLikeUrlOrDomain, normalizeDirectUrl } from './urlInput.ts';
import {
  appendAttributionToUrl,
  applyLeadEventToSession,
  autoQualifyEngagedLeads,
  computeLeadAnalytics,
  maybeAutoQualifySession,
  resolveTrafficAttribution,
} from './leadAnalytics.ts';
import {
  classifyMemoryPressure,
  evaluateDeviceMemory,
  trimNonEssentialDeviceState,
} from './memoryMonitor.ts';
import {
  appendResourceSample,
  extractResourceSample,
  pruneResourceHistory,
} from './resourceMetrics.ts';
import {
  buildSearchPeriods,
  pushSearchMetricEvent,
  type SearchMetricEvent,
} from './searchMetrics.ts';

// Browser-only replacement for server.ts, used when the app is hosted as a static site.
// Pages load directly in iframes (no proxy), so sites that forbid framing will not render.

const STORAGE_KEY = 'phonefarm_local_sessions';
const BROWSER_TIMEOUT_MS = 12_000;
const BACKEND_ONLY = 'This feature needs the PhoneFarm server and is not available in the static site.';

interface LinkHit {
  totalHits: number;
  totalBrowseMs: number;
  lastActiveAt: number;
}

interface LocalQueryStat {
  query: string;
  engine: string;
  impressions: number;
  clicks: number;
  positionSum: number;
  topUrl: string;
  lastSearchedAt: number;
}

interface LocalPageStat {
  url: string;
  domain: string;
  impressions: number;
  clicks: number;
  positionSum: number;
}

const sessions = new Map<string, DeviceSession>();
const linkHits = new Map<string, LinkHit>();
const recentHits: AnalyticsHitEvent[] = [];
const localSearchQueries = new Map<string, LocalQueryStat>();
const localSearchPages = new Map<string, LocalPageStat>();
const localSeoAudits = new Map<string, SearchSeoAuditItem>();
const localSearchEvents: SearchMetricEvent[] = [];
let nextId = 1;

function recordLocalSearchImpressions(resolved: WebsiteResolveResponse, weight = 1): void {
  if (resolved.isDirectUrl || resolved.results.length === 0) return;
  const now = Date.now();
  const key = resolved.query.trim().toLowerCase();
  const topPos = resolved.results[0]?.position || 1;
  const prevQ = localSearchQueries.get(key);
  if (prevQ) {
    prevQ.impressions += weight;
    prevQ.positionSum += topPos * weight;
    prevQ.engine = resolved.matchedEngine || prevQ.engine;
    prevQ.topUrl = resolved.resolvedUrl;
    prevQ.lastSearchedAt = now;
  } else {
    localSearchQueries.set(key, {
      query: resolved.query,
      engine: resolved.matchedEngine || 'Brand Index',
      impressions: weight,
      clicks: 0,
      positionSum: topPos * weight,
      topUrl: resolved.resolvedUrl,
      lastSearchedAt: now,
    });
  }

  let batchPosSum = 0;
  for (const item of resolved.results) {
    const pos = item.position || 1;
    batchPosSum += pos * weight;
    const prevP = localSearchPages.get(item.url);
    if (prevP) {
      prevP.impressions += weight;
      prevP.positionSum += pos * weight;
    } else {
      localSearchPages.set(item.url, {
        url: item.url,
        domain: item.domain,
        impressions: weight,
        clicks: 0,
        positionSum: pos * weight,
      });
    }
  }

  pushSearchMetricEvent(localSearchEvents, {
    timestamp: now,
    type: 'impression',
    count: resolved.results.length * weight,
    positionSum: batchPosSum,
  });
}

function recordLocalSearchClick(opts: {
  query?: string;
  url: string;
  position?: number;
  deviceCount?: number;
}): void {
  const now = Date.now();
  const clicks = Math.max(1, Math.min(1500, Math.round(opts.deviceCount || 1)));
  const pos = Math.max(1, Math.round(opts.position || 1));
  const cleanQuery = (opts.query || '').trim();
  const qKey = cleanQuery.toLowerCase();

  if (qKey) {
    const prevQ = localSearchQueries.get(qKey);
    if (prevQ) {
      prevQ.clicks += clicks;
      if (prevQ.impressions < prevQ.clicks) {
        const delta = prevQ.clicks - prevQ.impressions;
        prevQ.impressions += delta;
        prevQ.positionSum += pos * delta;
      }
      prevQ.topUrl = opts.url;
      prevQ.lastSearchedAt = now;
    } else {
      localSearchQueries.set(qKey, {
        query: cleanQuery,
        engine: 'Search',
        impressions: clicks,
        clicks,
        positionSum: pos * clicks,
        topUrl: opts.url,
        lastSearchedAt: now,
      });
    }
  }

  let domain = opts.url;
  try {
    domain = new URL(opts.url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    domain = opts.url;
  }

  let backfilledImpressions = 0;
  const prevP = localSearchPages.get(opts.url);
  if (prevP) {
    prevP.clicks += clicks;
    if (prevP.impressions < prevP.clicks) {
      const delta = prevP.clicks - prevP.impressions;
      prevP.impressions += delta;
      prevP.positionSum += pos * delta;
      backfilledImpressions = delta;
    }
  } else {
    localSearchPages.set(opts.url, {
      url: opts.url,
      domain,
      impressions: clicks,
      clicks,
      positionSum: pos * clicks,
    });
    backfilledImpressions = clicks;
  }

  if (backfilledImpressions > 0) {
    pushSearchMetricEvent(localSearchEvents, {
      timestamp: now,
      type: 'impression',
      count: backfilledImpressions,
      positionSum: pos * backfilledImpressions,
    });
  }
  pushSearchMetricEvent(localSearchEvents, {
    timestamp: now,
    type: 'click',
    count: clicks,
    positionSum: pos * clicks,
  });
}

function buildLocalSearchPerformanceSnapshot(
  activeSessions: ActiveBrowserSummary[]
): SearchPerformanceSnapshot {
  let totalClicks = 0;
  let totalImpressions = 0;
  let totalPosWeighted = 0;

  const queries: SearchQueryPerformanceRow[] = Array.from(localSearchQueries.values())
    .map((q) => ({
      query: q.query,
      engine: q.engine,
      impressions: q.impressions,
      clicks: q.clicks,
      ctr: q.impressions > 0 ? Number(((q.clicks / q.impressions) * 100).toFixed(1)) : 0,
      avgPosition: q.impressions > 0 ? Number((q.positionSum / q.impressions).toFixed(1)) : 0,
      topUrl: q.topUrl,
      lastSearchedAt: q.lastSearchedAt,
    }))
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || b.lastSearchedAt - a.lastSearchedAt);

  const pages: SearchPagePerformanceRow[] = Array.from(localSearchPages.values())
    .map((p) => {
      totalClicks += p.clicks;
      totalImpressions += p.impressions;
      totalPosWeighted += p.positionSum;
      const matching = activeSessions.filter((s) => s.url === p.url);
      const activeBrowsers = matching.filter((s) => s.status === 'browsing').length;
      const avgBrowseMs =
        matching.length > 0
          ? Math.round(matching.reduce((acc, s) => acc + s.activeBrowseMs, 0) / matching.length)
          : 0;
      return {
        url: p.url,
        domain: p.domain,
        impressions: p.impressions,
        clicks: p.clicks,
        ctr: p.impressions > 0 ? Number(((p.clicks / p.impressions) * 100).toFixed(1)) : 0,
        avgPosition: p.impressions > 0 ? Number((p.positionSum / p.impressions).toFixed(1)) : 0,
        activeBrowsers,
        avgBrowseMs,
      };
    })
    .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);

  return {
    totalClicks,
    totalImpressions,
    averageCtr: totalImpressions > 0 ? Number(((totalClicks / totalImpressions) * 100).toFixed(1)) : 0,
    averagePosition:
      totalImpressions > 0 ? Number((totalPosWeighted / totalImpressions).toFixed(1)) : 0,
    periods: buildSearchPeriods(localSearchEvents, Date.now()),
    queries,
    pages,
    seoAudits: Array.from(localSeoAudits.values()).sort((a, b) => b.auditedAt - a.auditedAt),
  };
}

function load(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const list = JSON.parse(raw) as DeviceSession[];
    const now = Date.now();
    for (const s of list) {
      const isEmulated = s.kind === 'emulated';
      sessions.set(s.id, {
        ...s,
        loadMode: 'direct',
        browserStatus: isEmulated ? 'browsing' : 'loading',
        inFocus: isEmulated,
        lastHeartbeatAt: isEmulated ? now : 0,
      });
      const n = Number(/^dev-(\d+)-/.exec(s.id)?.[1] || 0);
      if (n >= nextId) nextId = n + 1;
    }
  } catch {
    // ignore corrupt storage
  }
}

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(sessions.values())));
  } catch {
    // ignore storage errors
  }
}

load();

function normalizeUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return 'https://example.com';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function getModelSpec(platform: DevicePlatform, modelName?: string): DeviceModel {
  const byPlatform = DEVICE_MODELS.filter((m) => m.platform === platform);
  const match = modelName
    ? byPlatform.find((m) => m.model.toLowerCase() === modelName.toLowerCase())
    : undefined;
  return match || byPlatform[0];
}

function recordVisit(session: DeviceSession, url: string, eventType: 'open' | 'loaded'): void {
  const now = Date.now();
  const prev = linkHits.get(url);
  linkHits.set(url, {
    totalHits: (prev?.totalHits || 0) + (eventType === 'open' ? 1 : 0),
    totalBrowseMs: prev?.totalBrowseMs || 0,
    lastActiveAt: now,
  });
  recentHits.unshift({
    id: `hit-${now}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: now,
    deviceId: session.id,
    deviceName: session.name,
    platform: session.platform,
    url,
    eventType,
    detectedTrackers: [],
  });
  if (recentHits.length > 30) recentHits.length = 30;
  session.lastLoadedAt = now;
}

function resetPage(session: DeviceSession, now: number): void {
  session.lastLoadedAt = now;
  session.pageStartedAt = now;
  session.activeBrowseMs = 0;
  session.lastHeartbeatAt = session.kind === 'emulated' ? now : 0;
  session.scrollPercent = 0;
  session.interactions = 0;
  session.browserStatus = session.kind === 'emulated' ? 'browsing' : 'loading';
  session.inFocus = session.kind === 'emulated';
}

function getSession(id: string): DeviceSession {
  const session = sessions.get(id);
  if (!session) throw new Error('Session not found');
  return session;
}

function effectiveStatus(session: DeviceSession, now: number): { status: BrowserStatus; pendingMs: number } {
  if (session.browserStatus === 'browsing') {
    if (session.lastHeartbeatAt > 0 && now - session.lastHeartbeatAt <= BROWSER_TIMEOUT_MS) {
      return { status: 'browsing', pendingMs: Math.min(Math.max(0, now - session.lastHeartbeatAt), 5000) };
    }
    session.browserStatus = 'idle';
    return { status: 'idle', pendingMs: 0 };
  }
  return { status: session.browserStatus, pendingMs: 0 };
}

export function buildSnapshot(): RealtimeSnapshot {
  const now = Date.now();
  const urlMap = new Map<string, LinkPresenceSummary>();
  const ensureUrl = (url: string): LinkPresenceSummary => {
    let item = urlMap.get(url);
    if (!item) {
      const meta = linkHits.get(url);
      item = {
        url,
        activeDevices: 0,
        activeBrowsers: 0,
        totalHits: meta?.totalHits || 0,
        totalBrowseMs: meta?.totalBrowseMs || 0,
        detectedTrackers: [],
        lastActiveAt: meta?.lastActiveAt || now,
      };
      urlMap.set(url, item);
    }
    return item;
  };

  let activeBrowsers = 0;
  let onlineActiveBrowseMsSum = 0;
  let allSessionsBrowseMsSum = 0;
  let googleTagActiveCount = 0;
  let pendingTotal = 0;
  const activeSessions: ActiveBrowserSummary[] = [];

  for (const session of sessions.values()) {
    const { status, pendingMs } = effectiveStatus(session, now);
    const sessionBrowseMs = session.totalBrowseMs + pendingMs;
    allSessionsBrowseMsSum += sessionBrowseMs;
    if (status === 'browsing') {
      activeBrowsers += 1;
      onlineActiveBrowseMsSum += sessionBrowseMs;
      if (session.hasGoogleTag) googleTagActiveCount += 1;
    }
    pendingTotal += pendingMs;

    const entry = ensureUrl(session.current_url);
    entry.activeDevices += 1;
    if (status === 'browsing') {
      entry.activeBrowsers += 1;
      entry.totalBrowseMs += pendingMs;
    }
    entry.lastActiveAt = Math.max(entry.lastActiveAt, session.lastHeartbeatAt || 0, session.lastLoadedAt || 0);

    const resourceHistory = pruneResourceHistory(session.resourceHistory, now);
    if (resourceHistory.length > 0) {
      session.resourceHistory = resourceHistory;
      session.latestResource = resourceHistory[resourceHistory.length - 1];
    } else if (session.resourceHistory && session.resourceHistory.length > 0) {
      session.resourceHistory = [];
      session.latestResource = undefined;
    }

    tickDeviceBatteryAndNetwork(session, now);
    activeSessions.push({
      id: session.id,
      name: session.name,
      platform: session.platform,
      model: session.model,
      url: session.current_url,
      pageTitle: session.pageTitle,
      loadMode: 'direct',
      status,
      activeBrowseMs: session.activeBrowseMs + pendingMs,
      totalBrowseMs: sessionBrowseMs,
      pageStartedAt: session.pageStartedAt,
      lastHeartbeatAt: session.lastHeartbeatAt,
      scrollPercent: session.scrollPercent,
      interactions: session.interactions,
      ...(resourceHistory.length > 0
        ? {
            resourceHistory,
            latestResource: resourceHistory[resourceHistory.length - 1],
          }
        : {}),
      ...(session.memoryGuard &&
      (session.memoryGuard.level !== 'normal' ||
        session.memoryGuard.cleanupCount > 0 ||
        session.memoryGuard.pendingAction)
        ? { memoryGuard: session.memoryGuard }
        : {}),
      channel: session.sessionAttribution?.channel || session.firstAttribution?.channel || 'Direct',
      leadStage: session.leadStage || 'visitor',
      inFocus: status === 'browsing' ? session.inFocus !== false : false,
      hasGoogleTag: Boolean(session.hasGoogleTag),
      connectionState: deriveConnectionState(session),
      batteryPercent: session.batteryPercent,
      networkType: session.networkType,
      lastAction: session.lastAction,
      isSimulated: Boolean(session.isSimulated),
      group: session.group,
      tags: session.tags,
      pinned: Boolean(session.pinned),
    });
  }

  for (const url of linkHits.keys()) {
    ensureUrl(url);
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
      b.totalBrowseMs - a.totalBrowseMs ||
      b.lastActiveAt - a.lastActiveAt
  );

  let totalOpens = 0;
  let totalBrowseMs = 0;
  for (const item of byUrl) {
    totalOpens += item.totalHits;
    totalBrowseMs += item.totalBrowseMs;
  }

  const avgOnlineEngagementMs =
    activeBrowsers > 0
      ? Math.round(onlineActiveBrowseMsSum / activeBrowsers)
      : sessions.size > 0
        ? Math.round(allSessionsBrowseMsSum / sessions.size)
        : 0;

  return {
    serverNow: now,
    connectedClients: 1,
    activeDevices: sessions.size,
    activeBrowsers,
    totalOpens,
    totalBrowseMs,
    avgOnlineEngagementMs,
    googleTagActiveCount,
    byUrl,
    activeSessions,
    recentHits: recentHits.slice(0, 20),
    leadAnalytics: computeLeadAnalytics(sessions.values(), now, effectiveStatus),
    searchPerformance: buildLocalSearchPerformanceSnapshot(activeSessions),
  };
}

function extractScrapeData(html: string, spec: ScrapeSpec): unknown {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const kind = spec.kind || 'selector';
  const limit = (fallback: number) => (spec.limit ? spec.limit : fallback);

  switch (kind) {
    case 'title':
      return (doc.querySelector('title')?.textContent || '').trim();
    case 'meta': {
      const metas: Record<string, string> = {};
      doc.querySelectorAll('meta').forEach((el) => {
        const key = el.getAttribute('name') || el.getAttribute('property') || el.getAttribute('http-equiv');
        const val = el.getAttribute('content');
        if (key && val) metas[key] = val;
      });
      return metas;
    }
    case 'links':
      return Array.from(doc.querySelectorAll('a[href]'))
        .map((el) => ({
          text: (el.textContent || '').trim().slice(0, 120),
          href: el.getAttribute('href') || '',
        }))
        .slice(0, limit(100));
    case 'text':
      doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
      return (doc.body?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 12000);
    case 'html':
      return doc.documentElement.outerHTML.slice(0, 20000);
    case 'regex': {
      try {
        const re = new RegExp((spec.selector || '[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}').slice(0, 200), 'gi');
        return ((doc.body?.textContent || html).match(re) || []).slice(0, limit(100));
      } catch {
        return [];
      }
    }
    case 'xpath': {
      const out: string[] = [];
      try {
        const res = doc.evaluate(spec.selector || '//h1', doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
        for (let i = 0; i < Math.min(res.snapshotLength, limit(100)); i++) {
          const item = res.snapshotItem(i);
          if (item?.textContent) out.push(item.textContent.trim());
        }
      } catch {
        // ignore invalid xpath
      }
      return out;
    }
    case 'jsonpath': {
      const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
      const out: unknown[] = [];
      for (const s of scripts) {
        try {
          out.push(JSON.parse(s.textContent || '{}'));
        } catch {
          // skip
        }
      }
      return out.slice(0, limit(20));
    }
    case 'selector':
    default: {
      const sel = (spec.selector || 'body').trim() || 'body';
      const out: string[] = [];
      doc.querySelectorAll(sel).forEach((el) => {
        if (spec.attr) {
          const v = el.getAttribute(spec.attr);
          if (v !== null) out.push(v);
        } else {
          out.push((el.textContent || '').replace(/\s+/g, ' ').trim());
        }
      });
      return out.slice(0, limit(100));
    }
  }
}

export const localBackend = {
  getModels: async () => ({ models: DEVICE_MODELS }),

  getSessions: async (opts?: { offset?: number; limit?: number; platform?: 'all' | DevicePlatform }) => {
    const all = Array.from(sessions.values()).sort((a, b) => a.createdAt - b.createdAt);
    let iosCount = 0;
    let androidCount = 0;
    for (const s of all) {
      if (s.platform === 'ios') iosCount += 1;
      else androidCount += 1;
    }
    const platformFilter = opts?.platform || 'all';
    const filtered =
      platformFilter === 'all' ? all : all.filter((s) => s.platform === platformFilter);
    const offset = typeof opts?.offset === 'number' ? Math.max(0, Math.floor(opts.offset)) : 0;
    const limit =
      typeof opts?.limit === 'number'
        ? Math.max(1, Math.min(2000, Math.floor(opts.limit)))
        : filtered.length;
    return {
      devices: filtered.slice(offset, offset + limit),
      total: filtered.length,
      totalAll: all.length,
      iosCount,
      androidCount,
      offset,
      limit,
    };
  },

  getRealtimeSnapshot: async () => buildSnapshot(),

  subscribe(onSnapshot: (s: RealtimeSnapshot) => void, onOpen: () => void): () => void {
    onOpen();
    onSnapshot(buildSnapshot());
    const timer = window.setInterval(() => onSnapshot(buildSnapshot()), 1000);
    return () => window.clearInterval(timer);
  },

  addEmulated: async (body: {
    platform: DevicePlatform;
    model?: string;
    url?: string;
    loadMode?: LoadMode;
    attribution?: TrafficAttributionInput;
    group?: string;
    tags?: string[];
    isSimulated?: boolean;
  }) => {
    const platform: DevicePlatform = body.platform === 'ios' ? 'ios' : 'android';
    const spec = getModelSpec(platform, body.model);
    const url = appendAttributionToUrl(normalizeUrl(body.url), body.attribution);
    const attribution = resolveTrafficAttribution(url, body.attribution);
    const now = Date.now();
    const id = `dev-${nextId++}-${Math.random().toString(36).slice(2, 6)}`;
    const identity = buildDeterministicIdentity(id, spec.userAgent, 'emulated');
    const device: DeviceSession = {
      id,
      name: `${spec.model} #${sessions.size + 1}`,
      platform,
      model: spec.model,
      osVersion: spec.osVersion,
      kind: 'emulated',
      screen: spec.screen,
      current_url: url,
      landingUrl: url,
      firstAttribution: attribution,
      sessionAttribution: attribution,
      leadStage: 'visitor',
      history: [url],
      historyIndex: 0,
      loadMode: 'direct',
      createdAt: now,
      lastLoadedAt: now,
      browserStatus: 'browsing',
      inFocus: true,
      pageStartedAt: now,
      lastHeartbeatAt: now,
      activeBrowseMs: 0,
      totalBrowseMs: 0,
      scrollPercent: 0,
      interactions: 0,
      locale: identity.locale,
      timezone: identity.timezone,
      carrier: identity.carrier,
      userAgent: identity.userAgent,
      proxyRegion: identity.proxyRegion,
      batteryPercent: identity.batteryPercent,
      networkType: identity.networkType,
      connectionState: 'online',
      isSimulated: Boolean(body.isSimulated),
      ...(body.group ? { group: body.group } : {}),
      ...(body.tags ? { tags: body.tags } : {}),
      activityLog: [],
      errorLog: [],
    };
    appendDeviceActivity(device, {
      type: 'session_open',
      source: body.isSimulated ? 'demo' : 'system',
      message: `Session opened on ${url}`,
      url,
      timestamp: now,
    });
    sessions.set(device.id, device);
    recordVisit(device, url, 'open');
    if (sessions.size <= 1500) persist();
    return { device };
  },

  addEmulatedBatch: async (body: {
    count?: number;
    platform?: DevicePlatform;
    model?: string;
    mixModels?: boolean;
    url?: string;
    loadMode?: LoadMode;
    attribution?: TrafficAttributionInput;
    devices?: Array<{
      platform: DevicePlatform;
      model?: string;
      url?: string;
      loadMode?: LoadMode;
      attribution?: TrafficAttributionInput;
      group?: string;
      tags?: string[];
    }>;
  }): Promise<{ devices: DeviceSession[]; totalDevices?: number }> => {
    const created: DeviceSession[] = [];
    const now = Date.now();
    const pushDevice = (
      platform: DevicePlatform,
      spec: DeviceModel,
      rawUrl: string,
      attrInput?: TrafficAttributionInput,
      group?: string,
      tags?: string[]
    ) => {
      const url = appendAttributionToUrl(rawUrl, attrInput);
      const attribution = resolveTrafficAttribution(url, attrInput);
      const id = `dev-${nextId++}-${Math.random().toString(36).slice(2, 6)}`;
      const identity = buildDeterministicIdentity(id, spec.userAgent, 'emulated');
      const device: DeviceSession = {
        id,
        name: `${spec.model} #${sessions.size + 1}`,
        platform,
        model: spec.model,
        osVersion: spec.osVersion,
        kind: 'emulated',
        screen: spec.screen,
        current_url: url,
        landingUrl: url,
        firstAttribution: attribution,
        sessionAttribution: attribution,
        leadStage: 'visitor',
        history: [url],
        historyIndex: 0,
        loadMode: 'direct',
        createdAt: now,
        lastLoadedAt: now,
        browserStatus: 'browsing',
        inFocus: true,
        pageStartedAt: now,
        lastHeartbeatAt: now,
        activeBrowseMs: 0,
        totalBrowseMs: 0,
        scrollPercent: 0,
        interactions: 0,
        locale: identity.locale,
        timezone: identity.timezone,
        carrier: identity.carrier,
        userAgent: identity.userAgent,
        proxyRegion: identity.proxyRegion,
        batteryPercent: identity.batteryPercent,
        networkType: identity.networkType,
        connectionState: 'online',
        ...(group ? { group } : {}),
        ...(tags ? { tags } : {}),
      };
      sessions.set(device.id, device);
      recordVisit(device, url, 'open');
      if (created.length < 200) created.push(device);
    };

    if (Array.isArray(body.devices)) {
      for (const item of body.devices.slice(0, 100_000)) {
        const platform: DevicePlatform = item.platform === 'ios' ? 'ios' : 'android';
        const spec = getModelSpec(platform, item.model);
        pushDevice(platform, spec, normalizeUrl(item.url), item.attribution || body.attribution);
      }
    } else {
      const count = Math.max(1, Math.min(100_000, Math.round(body.count ?? 1)));
      const platform: DevicePlatform = body.platform === 'ios' ? 'ios' : 'android';
      const pool = DEVICE_MODELS.filter((m) => m.platform === platform);
      const baseSpec = getModelSpec(platform, body.model);
      const url = normalizeUrl(body.url);
      for (let i = 0; i < count; i++) {
        const spec = body.mixModels ? pool[i % pool.length] || baseSpec : baseSpec;
        pushDevice(platform, spec, url, body.attribution);
      }
    }
    if (sessions.size <= 1500) persist();
    return { devices: created, totalDevices: sessions.size };
  },

  addAndroidReal: async (): Promise<{ device: DeviceSession }> => {
    throw new Error(BACKEND_ONLY);
  },

  addIosReal: async (): Promise<{ device: DeviceSession }> => {
    throw new Error(BACKEND_ONLY);
  },

  clearSessions: async () => {
    const removed = sessions.size;
    sessions.clear();
    linkHits.clear();
    recentHits.length = 0;
    persist();
    return { ok: true, removed };
  },

  removeSession: async (id: string) => {
    if (!sessions.delete(id)) throw new Error('Session not found');
    if (sessions.size === 0) {
      linkHits.clear();
      recentHits.length = 0;
    }
    if (sessions.size <= 1500) persist();
    return { ok: true };
  },

  setLoadMode: async (id: string, _loadMode: LoadMode) => {
    const device = getSession(id);
    device.loadMode = 'direct';
    return { ok: true, device };
  },

  navigateAll: async (rawUrl: string, attribution?: TrafficAttributionInput) => {
    const url = appendAttributionToUrl(normalizeUrl(rawUrl), attribution);
    const resolvedAttr = attribution ? resolveTrafficAttribution(url, attribution) : null;
    const now = Date.now();
    const updated: DeviceSession[] = [];
    for (const device of sessions.values()) {
      device.history = device.history.slice(0, device.historyIndex + 1);
      if (device.history[device.history.length - 1] !== url) {
        device.history.push(url);
        device.historyIndex = device.history.length - 1;
      }
      device.current_url = url;
      if (resolvedAttr) device.sessionAttribution = resolvedAttr;
      device.pageTitle = undefined;
      resetPage(device, now);
      recordVisit(device, url, 'open');
      if (updated.length < 200) updated.push(device);
    }
    updated.sort((a, b) => a.createdAt - b.createdAt);
    if (sessions.size <= 1500) persist();
    return { ok: true, devices: updated, totalDevices: sessions.size };
  },

  navigate: async (
    id: string,
    rawUrl: string,
    attribution?: TrafficAttributionInput,
    _storageState?: unknown
  ) => {
    const device = getSession(id);
    const url = appendAttributionToUrl(normalizeUrl(rawUrl), attribution);
    if (attribution) {
      device.sessionAttribution = resolveTrafficAttribution(url, attribution);
    }
    device.history = device.history.slice(0, device.historyIndex + 1);
    if (device.history[device.history.length - 1] !== url) {
      device.history.push(url);
      device.historyIndex = device.history.length - 1;
    }
    device.current_url = url;
    device.pageTitle = undefined;
    resetPage(device, Date.now());
    recordVisit(device, url, 'open');
    persist();
    return { ok: true, device };
  },

  sendInput: async (
    id: string,
    payload: { type: 'scroll' | 'back'; dx?: number; dy?: number; standby?: boolean; storageState?: unknown }
  ) => {
    const device = getSession(id);
    device.interactions += 1;
    if (payload.type === 'scroll' && payload.standby && typeof payload.dy === 'number' && Number.isFinite(payload.dy)) {
      const deltaPct = Math.round((payload.dy / 1600) * 100);
      device.scrollPercent = Math.max(0, Math.min(100, device.scrollPercent + deltaPct));
    }
    if (payload.type === 'back' && device.historyIndex > 0) {
      device.historyIndex -= 1;
      device.current_url = device.history[device.historyIndex];
      resetPage(device, Date.now());
      recordVisit(device, device.current_url, 'open');
      persist();
    }
    return { ok: true, device };
  },

  heartbeat: async (id: string, payload: HeartbeatPayload) => {
    const device = getSession(id);
    const now = Date.now();

    if (typeof payload.scrollPercent === 'number' && Number.isFinite(payload.scrollPercent)) {
      device.scrollPercent = Math.max(0, Math.min(100, Math.round(payload.scrollPercent)));
    }
    if (typeof payload.interactionsDelta === 'number' && Number.isFinite(payload.interactionsDelta)) {
      device.interactions += Math.max(0, Math.min(50, Math.round(payload.interactionsDelta)));
    }
    if (typeof payload.title === 'string') {
      const title = payload.title.trim().slice(0, 160);
      if (title) device.pageTitle = title;
    }
    if (Array.isArray(payload.leadEvents)) {
      for (const ev of payload.leadEvents.slice(0, 8)) {
        if (ev && typeof ev.type === 'string') {
          applyLeadEventToSession(device, ev, now);
        }
      }
    }

    const resourceSample = extractResourceSample(payload, now);
    let mitigation: { action: MemoryMitigationType; reason: string; nonce: number } | null = null;
    if (resourceSample) {
      device.resourceHistory = appendResourceSample(device.resourceHistory, resourceSample, now);
      device.latestResource = resourceSample;

      const evalRes = evaluateDeviceMemory({
        sample: resourceSample,
        lastCacheClearAt: device.memoryGuard?.lastCacheClearAt,
        lastSoftRefreshAt: device.memoryGuard?.lastSoftRefreshAt,
        now,
      });

      if (evalRes.action) {
        trimNonEssentialDeviceState(device);
        const prevCount = device.memoryGuard?.cleanupCount ?? 0;
        const nonce = (device.memoryGuard?.pendingAction?.nonce ?? 0) + 1;
        device.memoryGuard = {
          level: evalRes.level,
          lastCacheClearAt: now,
          lastSoftRefreshAt:
            evalRes.action === 'soft_refresh'
              ? now
              : device.memoryGuard?.lastSoftRefreshAt,
          cleanupCount: prevCount + 1,
          pendingAction: {
            type: evalRes.action,
            nonce,
            reason: evalRes.reason,
            triggeredAt: now,
          },
        };
        mitigation = { action: evalRes.action, reason: evalRes.reason, nonce };
      } else if (device.memoryGuard) {
        device.memoryGuard.level = evalRes.level;
      } else if (evalRes.level !== 'normal') {
        device.memoryGuard = { level: evalRes.level, cleanupCount: 0 };
      }
    } else if (device.resourceHistory && device.resourceHistory.length > 0) {
      const pruned = pruneResourceHistory(device.resourceHistory, now);
      device.resourceHistory = pruned;
      device.latestResource = pruned.length > 0 ? pruned[pruned.length - 1] : undefined;
      if (device.memoryGuard) {
        device.memoryGuard.level = classifyMemoryPressure(device.latestResource);
      }
    }

    const wasLoading = device.browserStatus === 'loading';
    const inFocus = payload.inFocus !== false;
    if (typeof payload.hasGoogleTag === 'boolean') {
      device.hasGoogleTag = payload.hasGoogleTag;
    }
    device.inFocus = Boolean(payload.visible && inFocus);

    if (payload.visible && inFocus) {
      let deltaMs = 0;
      if (device.browserStatus === 'browsing' && device.lastHeartbeatAt > 0) {
        deltaMs = Math.max(0, Math.min(now - device.lastHeartbeatAt, 8000));
      }
      device.activeBrowseMs += deltaMs;
      device.totalBrowseMs += deltaMs;
      const hit = linkHits.get(device.current_url);
      if (hit) {
        hit.totalBrowseMs += deltaMs;
        hit.lastActiveAt = now;
      } else {
        linkHits.set(device.current_url, { totalHits: 1, totalBrowseMs: deltaMs, lastActiveAt: now });
      }
      device.browserStatus = 'browsing';
    } else {
      device.browserStatus = 'idle';
    }
    device.lastHeartbeatAt = now;
    maybeAutoQualifySession(device, now);

    if (payload.pageLoaded && wasLoading) recordVisit(device, device.current_url, 'loaded');
    return { ok: true, mitigation };
  },

  heartbeatBatch: async (items: HeartbeatBatchItem[]) => {
    let updated = 0;
    const mitigations: Array<{ id: string; action: MemoryMitigationType; reason: string; nonce: number }> = [];
    for (const item of items) {
      if (!item?.id || !sessions.has(item.id)) continue;
      const res = await localBackend.heartbeat(item.id, item);
      if (res.mitigation) {
        mitigations.push({ id: item.id, ...res.mitigation });
      }
      updated += 1;
    }
    return { ok: true, updated, mitigations };
  },

  clearDeviceCache: async (id: string) => {
    const device = getSession(id);
    const now = Date.now();
    const trimmed = trimNonEssentialDeviceState(device);
    const nonce = (device.memoryGuard?.pendingAction?.nonce ?? 0) + 1;
    device.memoryGuard = {
      level: classifyMemoryPressure(device.latestResource),
      lastCacheClearAt: now,
      lastSoftRefreshAt: device.memoryGuard?.lastSoftRefreshAt,
      cleanupCount: (device.memoryGuard?.cleanupCount ?? 0) + 1,
      pendingAction: {
        type: 'clear_cache',
        nonce,
        reason: 'Manual or sweep cache clear',
        triggeredAt: now,
      },
    };
    return { ok: true, trimmed, device };
  },

  softRefreshDevice: async (id: string) => {
    const device = getSession(id);
    const now = Date.now();
    const trimmed = trimNonEssentialDeviceState(device);
    const nonce = (device.memoryGuard?.pendingAction?.nonce ?? 0) + 1;
    device.memoryGuard = {
      level: classifyMemoryPressure(device.latestResource),
      lastCacheClearAt: now,
      lastSoftRefreshAt: now,
      cleanupCount: (device.memoryGuard?.cleanupCount ?? 0) + 1,
      pendingAction: {
        type: 'soft_refresh',
        nonce,
        reason: 'Memory pressure soft refresh',
        triggeredAt: now,
      },
    };
    return { ok: true, trimmed, device };
  },

  sweepMemory: async () => {
    let clearedCaches = 0;
    let softRefreshed = 0;
    let trimmedItems = 0;
    const now = Date.now();
    for (const device of sessions.values()) {
      const evalRes = evaluateDeviceMemory({
        sample: device.latestResource,
        lastCacheClearAt: device.memoryGuard?.lastCacheClearAt,
        lastSoftRefreshAt: device.memoryGuard?.lastSoftRefreshAt,
        now,
      });
      if (evalRes.action === 'soft_refresh') {
        const res = await localBackend.softRefreshDevice(device.id);
        softRefreshed += 1;
        trimmedItems += res.trimmed;
      } else if (evalRes.action === 'clear_cache' || sessions.size >= 500) {
        const trimmed = trimNonEssentialDeviceState(device);
        if (evalRes.action === 'clear_cache') {
          await localBackend.clearDeviceCache(device.id);
          clearedCaches += 1;
        }
        trimmedItems += trimmed;
      }
    }
    return { ok: true, clearedCaches, softRefreshed, trimmedItems };
  },

  recordLeadEvent: async (id: string, payload: HeartbeatLeadEventInput) => {
    const device = getSession(id);
    const event = applyLeadEventToSession(device, payload, Date.now());
    persist();
    return { ok: true, event, device };
  },

  autoQualifyLeads: async (opts?: {
    minBrowseMs?: number;
    minScrollPercent?: number;
    minInteractions?: number;
  }) => {
    const result = autoQualifyEngagedLeads(sessions.values(), {
      ...(opts || {}),
      now: Date.now(),
    });
    if (result.qualifiedCount > 0) persist();
    return { ok: true, ...result };
  },

  // Browsers block cross-origin reads unless the target site sends CORS headers.
  scrapeAll: async (spec: ScrapeSpec): Promise<{ results: ScrapeDeviceResult[] }> => {
    const results = await Promise.all(
      Array.from(sessions.values()).map(async (device): Promise<ScrapeDeviceResult> => {
        const start = Date.now();
        const base = {
          id: device.id,
          name: device.name,
          platform: device.platform,
          model: device.model,
          url: device.current_url,
        };
        try {
          const res = await fetch(device.current_url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = extractScrapeData(await res.text(), spec);
          return { ...base, ok: true, data, durationMs: Date.now() - start };
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'Scrape failed';
          return {
            ...base,
            ok: false,
            error: `${reason}. Browsers can only scrape sites that allow cross-origin requests (CORS).`,
            durationMs: Date.now() - start,
          };
        }
      })
    );
    return { results };
  },

  resolveWebsite: async (
    rawQuery: string,
    _engine: SearchEngineOption = 'all'
  ): Promise<WebsiteResolveResponse> => {
    const query = rawQuery.trim();
    if (!query) throw new Error('Enter a URL or website name to search.');
    if (looksLikeUrlOrDomain(query)) {
      return {
        query,
        isDirectUrl: true,
        resolvedUrl: normalizeDirectUrl(query),
        matchedEngine: 'Direct URL',
        enginesSearched: [],
        results: [],
      };
    }

    const candidates: WebsiteSearchCandidate[] = [];
    try {
      const res = await fetch(
        `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(query)}`
      );
      if (res.ok) {
        const list = (await res.json()) as Array<{ name?: string; domain?: string }>;
        for (const item of list.slice(0, 5)) {
          if (!item?.domain) continue;
          candidates.push({
            url: `https://${item.domain}/`,
            title: item.name || item.domain,
            description: `Brand domain (${item.domain})`,
            engine: 'Brand Index',
            domain: item.domain,
            position: candidates.length + 1,
          });
        }
      }
    } catch {
      // ignore network error
    }

    if (candidates.length === 0) {
      const slug = query.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (!slug) throw new Error(`No matching website found for "${query}".`);
      const fallbackUrl = `https://${slug}.com/`;
      candidates.push({
        url: fallbackUrl,
        title: query,
        engine: 'Direct Guess',
        domain: `${slug}.com`,
        position: 1,
      });
    }

    const resolved: WebsiteResolveResponse = {
      query,
      isDirectUrl: false,
      resolvedUrl: candidates[0].url,
      title: candidates[0].title,
      description: candidates[0].description,
      matchedEngine: candidates[0].engine,
      enginesSearched: ['Brand Index'],
      results: candidates,
    };
    recordLocalSearchImpressions(resolved, 1);
    return resolved;
  },

  recordSearchClick: async (payload: {
    query?: string;
    url: string;
    position?: number;
    deviceCount?: number;
  }) => {
    recordLocalSearchClick(payload);
    return { ok: true };
  },

  auditPageSeo: async (_url: string, _fresh?: boolean): Promise<{ ok: boolean; audit: SearchSeoAuditItem }> => {
    throw new Error(BACKEND_ONLY);
  },

  checkSearchRank: async (payload: {
    url: string;
    queries: string[];
    engine?: SearchEngineOption;
  }): Promise<{ results: SearchRankCheckItem[] }> => {
    const targetUrl = normalizeDirectUrl(payload.url);
    const targetHost = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, '');
    const results: SearchRankCheckItem[] = [];
    for (const q of payload.queries.slice(0, 8)) {
      const trimmed = q.trim();
      if (!trimmed) continue;
      try {
        const resolved = await localBackend.resolveWebsite(trimmed, payload.engine || 'all');
        const matched = resolved.results.find((cand) => {
          try {
            const h = new URL(cand.url).hostname.toLowerCase().replace(/^www\./, '');
            return h === targetHost || h.endsWith(`.${targetHost}`) || targetHost.endsWith(`.${h}`);
          } catch {
            return false;
          }
        });
        const topCompetitor = resolved.results.find((cand) => cand.url !== matched?.url);
        results.push({
          query: trimmed,
          targetUrl,
          found: Boolean(matched),
          position: matched?.position ?? null,
          ...(matched ? { matchedUrl: matched.url } : {}),
          matchedEngine: matched?.engine || resolved.matchedEngine,
          ...(topCompetitor ? { topCompetitorUrl: topCompetitor.url } : {}),
          checkedAt: Date.now(),
        });
      } catch {
        results.push({
          query: trimmed,
          targetUrl,
          found: false,
          position: null,
          matchedEngine: payload.engine || 'all',
          checkedAt: Date.now(),
        });
      }
    }
    return { results };
  },

  resetSearchPerformance: async () => {
    localSearchQueries.clear();
    localSearchPages.clear();
    localSeoAudits.clear();
    localSearchEvents.length = 0;
    return { ok: true };
  },

  aiUnavailable: (): never => {
    throw new Error('Auto Browse needs the PhoneFarm server and is not available in the static site.');
  },

  launchDemoDevices: async () => {
    const now = Date.now();
    const specs = [
      { platform: 'ios' as DevicePlatform, model: 'iPhone 16 Pro', name: 'Demo iPhone 16 Pro', url: 'https://news.ycombinator.com', tags: ['demo', 'ios'], scroll: 42 },
      { platform: 'android' as DevicePlatform, model: 'Pixel 9 Pro', name: 'Demo Pixel 9 Pro', url: 'https://en.wikipedia.org/wiki/Mobile_web', tags: ['demo', 'android'], scroll: 64 },
      { platform: 'android' as DevicePlatform, model: 'Galaxy S25', name: 'Demo Galaxy S25', url: 'https://developer.mozilla.org', tags: ['demo', 'android'], scroll: 28 },
    ];
    const created: DeviceSession[] = [];
    for (const item of specs) {
      const spec = getModelSpec(item.platform, item.model);
      const id = `dev-${nextId++}-${Math.random().toString(36).slice(2, 6)}`;
      const identity = buildDeterministicIdentity(item.name, spec.userAgent, 'emulated');
      const attribution = resolveTrafficAttribution(item.url);
      const d: DeviceSession = {
        id,
        name: item.name,
        platform: item.platform,
        model: spec.model,
        osVersion: spec.osVersion,
        kind: 'emulated',
        screen: spec.screen,
        current_url: item.url,
        landingUrl: item.url,
        firstAttribution: attribution,
        sessionAttribution: attribution,
        leadStage: 'engaged',
        history: [item.url],
        historyIndex: 0,
        loadMode: 'direct',
        createdAt: now - 35_000,
        lastLoadedAt: now,
        browserStatus: 'browsing',
        inFocus: true,
        pageStartedAt: now - 35_000,
        lastHeartbeatAt: now,
        activeBrowseMs: 35_000,
        totalBrowseMs: 35_000,
        scrollPercent: item.scroll,
        interactions: 5,
        locale: identity.locale,
        timezone: identity.timezone,
        carrier: identity.carrier,
        userAgent: identity.userAgent,
        proxyRegion: identity.proxyRegion,
        batteryPercent: identity.batteryPercent,
        networkType: identity.networkType,
        connectionState: 'online',
        isSimulated: true,
        group: 'Demo Fleet',
        tags: item.tags,
        pinned: item.platform === 'ios',
        activityLog: [],
        errorLog: [],
      };
      appendDeviceActivity(d, {
        type: 'demo_boot',
        source: 'demo',
        message: `[Simulated] Demo device started on ${item.url}`,
        url: item.url,
      });
      sessions.set(d.id, d);
      recordVisit(d, item.url, 'open');
      created.push(d);
    }
    persist();
    return { devices: created, totalDevices: sessions.size };
  },

  patchSession: async (id: string, patch: Partial<DeviceSession>) => {
    const d = getSession(id);
    if (patch.group !== undefined) d.group = patch.group || undefined;
    if (patch.tags !== undefined) d.tags = patch.tags;
    if (patch.pinned !== undefined) d.pinned = patch.pinned;
    if (patch.connectionState !== undefined) d.connectionState = patch.connectionState;
    if (patch.networkType !== undefined) d.networkType = patch.networkType;
    persist();
    return { ok: true, device: d };
  },

  bulkSessions: async (payload: { action: string; ids?: string[]; value?: string; sessions?: DeviceSession[] }) => {
    if (payload.action === 'restore' && Array.isArray(payload.sessions)) {
      for (const s of payload.sessions) sessions.set(s.id, { ...s, lastHeartbeatAt: Date.now() });
      persist();
      return { ok: true, affected: payload.sessions.length, devices: Array.from(sessions.values()) };
    }
    let affected = 0;
    for (const id of payload.ids || []) {
      const s = sessions.get(id);
      if (!s) continue;
      if (payload.action === 'remove') { sessions.delete(id); affected += 1; }
      else if (payload.action === 'pin') { s.pinned = true; affected += 1; }
      else if (payload.action === 'unpin') { s.pinned = false; affected += 1; }
      else if (payload.action === 'group') { s.group = payload.value || undefined; affected += 1; }
      else if (payload.action === 'tag' && payload.value) {
        s.tags = Array.from(new Set([...(s.tags || []), payload.value]));
        affected += 1;
      }
    }
    persist();
    return { ok: true, affected };
  },

  getAuthSession: async () => ({ authRequired: false, authenticated: true, role: 'admin' as AuthRole }),
  getAuditLogs: async (): Promise<{ logs: AuditLogEntry[] }> => ({ logs: [] }),
  testBridge: async (): Promise<BridgeTestResult> => ({
    ok: true,
    latencyMs: 1,
    serverVersion: 'static-browser',
    compatible: true,
    activeSessions: sessions.size,
    dbEngine: 'localStorage',
    timestamp: Date.now(),
    authRequired: false,
    role: 'admin',
  }),
  discoverBridgeDevices: async (): Promise<{ devices: DiscoveredBridgeDevice[]; note?: string }> => ({
    devices: [],
    note: BACKEND_ONLY,
  }),
  scrapePreview: async (payload: { url: string; spec: ScrapeSpec }): Promise<ScrapePreviewResult> => ({
    url: payload.url,
    finalUrl: payload.url,
    ok: true,
    matchCount: 0,
    samples: [],
    robotsAllowed: true,
    suggestedSelectors: [
      { selector: 'h1', count: 1, sample: 'Heading' },
      { selector: 'a[href]', count: 8, sample: 'Link' },
    ],
    durationMs: 2,
  }),
  verifySearchProperty: async (url: string) => ({
    ok: true,
    url,
    finalUrl: url,
    httpStatus: 200,
    verified: false,
    verificationMethod: 'Static browser preview',
    verificationToken: null,
    isHttps: url.startsWith('https://'),
    robotsAllowed: true,
    canonicalUrl: null,
    hasNoindex: false,
    checkedAt: Date.now(),
  }),
  getPresets: async (): Promise<{ presets: SessionPreset[] }> => ({ presets: [] }),
  savePreset: async (preset: SessionPreset) => ({ ok: true, preset }),
  deletePreset: async () => ({ ok: true }),
  getSavedViews: async (): Promise<{ views: AnalyticsSavedView[] }> => ({ views: [] }),
  saveSavedView: async (view: AnalyticsSavedView) => ({ ok: true, view }),
  deleteSavedView: async () => ({ ok: true }),
  getScheduledReports: async (): Promise<{ reports: AnalyticsScheduledReport[] }> => ({ reports: [] }),
  saveScheduledReport: async (report: AnalyticsScheduledReport) => ({ ok: true, report }),
  deleteScheduledReport: async () => ({ ok: true }),
};
