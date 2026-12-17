import type {
  AiBrowsePlanResponse,
  AiBrowseStepRequest,
  AiStartRequest,
  AiStartResponse,
  AiStatusResponse,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  HeartbeatBatchItem,
  HeartbeatLeadEventInput,
  HeartbeatPayload,
  LeadEventRecord,
  LoadMode,
  MemoryMitigationType,
  ProxyStorageSyncPayload,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapeSpec,
  SearchEngineOption,
  SearchRankCheckItem,
  SearchSeoAuditItem,
  TrafficAttributionInput,
  WebsiteResolveResponse,
} from '../types.ts';

import { localBackend } from './localBackend.ts';

const CUSTOM_BASE_KEY = 'phonefarm_api_base';

const DEFAULT_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || '')
  .trim()
  .replace(/\/+$/, '');

export function getApiBase(): string {
  try {
    return localStorage.getItem(CUSTOM_BASE_KEY) || DEFAULT_BASE;
  } catch {
    return DEFAULT_BASE;
  }
}

export function setApiBase(url: string): void {
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (cleaned) {
      localStorage.setItem(CUSTOM_BASE_KEY, cleaned);
    } else {
      localStorage.removeItem(CUSTOM_BASE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function apiPrefix(): string {
  const base = getApiBase();
  return base ? `${base}/api` : '/api';
}

async function request<T>(path: string, opts: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = opts;
  const res = await fetch(`${apiPrefix()}${path}`, {
    ...rest,
    headers: {
      'Content-Type': 'application/json',
      ...(headers || {}),
    },
    body: json !== undefined ? JSON.stringify(json) : opts.body,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    if (res.ok) {
      throw new Error('The server returned an invalid API response.');
    }
  }

  if (!res.ok) {
    const errMsg =
      (typeof data.error === 'string' && data.error) || res.statusText || `HTTP ${res.status}`;
    throw new Error(errMsg);
  }

  return data as T;
}

// Static hosting (GitHub Pages) with no configured server runs fully in the browser.
export function isStaticMode(): boolean {
  if (getApiBase()) return false;
  try {
    return window.location.hostname.endsWith('github.io');
  } catch {
    return false;
  }
}

const remoteApi = {
  getModels: () => request<{ models: DeviceModel[] }>('/models'),
  getSessions: (opts?: { offset?: number; limit?: number; platform?: 'all' | DevicePlatform }) => {
    const params = new URLSearchParams();
    if (typeof opts?.offset === 'number') params.set('offset', String(Math.max(0, Math.floor(opts.offset))));
    if (typeof opts?.limit === 'number') params.set('limit', String(Math.max(1, Math.floor(opts.limit))));
    if (opts?.platform && opts.platform !== 'all') params.set('platform', opts.platform);
    const qs = params.toString();
    return request<{
      devices: DeviceSession[];
      total?: number;
      totalAll?: number;
      iosCount?: number;
      androidCount?: number;
      offset?: number;
      limit?: number;
    }>(qs ? `/sessions?${qs}` : '/sessions');
  },
  addEmulated: (body: {
    platform: DevicePlatform;
    model?: string;
    url?: string;
    loadMode?: LoadMode;
    attribution?: TrafficAttributionInput;
  }) => request<{ device: DeviceSession }>('/devices/emulated', { method: 'POST', json: body }),
  addEmulatedBatch: (body: {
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
    }>;
  }) => request<{ devices: DeviceSession[]; totalDevices?: number }>('/devices/batch', { method: 'POST', json: body }),
  addAndroidReal: (body: { url?: string; adb_bridge?: string; model?: string; attribution?: TrafficAttributionInput }) =>
    request<{ device: DeviceSession }>('/devices/android', { method: 'POST', json: body }),
  addIosReal: (body: { wda_base: string; model?: string; url?: string; attribution?: TrafficAttributionInput }) =>
    request<{ device: DeviceSession }>('/devices/ios', { method: 'POST', json: body }),
  clearSessions: () =>
    request<{ ok: boolean; removed: number }>('/sessions', { method: 'DELETE' }),
  removeSession: (id: string) =>
    request<{ ok: boolean }>(`/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setLoadMode: (id: string, loadMode: LoadMode) =>
    request<{ ok: boolean; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/mode`,
      { method: 'POST', json: { loadMode } }
    ),
  navigateAll: (url: string, attribution?: TrafficAttributionInput) =>
    request<{ ok: boolean; devices: DeviceSession[]; totalDevices?: number }>('/sessions/navigate-all', {
      method: 'POST',
      json: attribution ? { url, attribution } : { url },
    }),
  navigate: (
    id: string,
    url: string,
    attribution?: TrafficAttributionInput,
    storageState?: ProxyStorageSyncPayload
  ) =>
    request<{ ok: boolean; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/navigate`,
      {
        method: 'POST',
        json: {
          url,
          ...(attribution ? { attribution } : {}),
          ...(storageState ? { storageState } : {}),
        },
      }
    ),
  syncSessionStorage: (id: string, payload: ProxyStorageSyncPayload) =>
    request<{ ok: boolean }>(`/sessions/${encodeURIComponent(id)}/storage-sync`, {
      method: 'POST',
      json: payload,
      keepalive: true,
    }),
  sendInput: (
    id: string,
    payload: {
      type: 'scroll' | 'back';
      dx?: number;
      dy?: number;
      standby?: boolean;
      storageState?: ProxyStorageSyncPayload;
    }
  ) =>
    request<{ ok: boolean; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/input`,
      { method: 'POST', json: payload }
    ),
  heartbeat: (id: string, payload: HeartbeatPayload) =>
    request<{
      ok: boolean;
      mitigation?: { action: MemoryMitigationType; reason: string; nonce: number } | null;
    }>(`/sessions/${encodeURIComponent(id)}/heartbeat`, {
      method: 'POST',
      json: payload,
    }),
  heartbeatBatch: (items: HeartbeatBatchItem[]) =>
    request<{
      ok: boolean;
      updated: number;
      mitigations?: Array<{ id: string; action: MemoryMitigationType; reason: string; nonce: number }>;
    }>('/sessions/heartbeat-batch', {
      method: 'POST',
      json: { items },
    }),
  clearDeviceCache: (id: string) =>
    request<{ ok: boolean; trimmed: number; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/clear-cache`,
      { method: 'POST', json: {} }
    ),
  softRefreshDevice: (id: string) =>
    request<{ ok: boolean; trimmed: number; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/soft-refresh`,
      { method: 'POST', json: {} }
    ),
  sweepMemory: () =>
    request<{
      ok: boolean;
      clearedCaches: number;
      softRefreshed: number;
      trimmedItems: number;
    }>('/memory/sweep', { method: 'POST', json: {} }),
  recordLeadEvent: (id: string, payload: HeartbeatLeadEventInput) =>
    request<{ ok: boolean; event: LeadEventRecord; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/lead-event`,
      { method: 'POST', json: payload }
    ),
  autoQualifyLeads: (opts?: {
    minBrowseMs?: number;
    minScrollPercent?: number;
    minInteractions?: number;
  }) =>
    request<{ ok: boolean; qualifiedCount: number; sessionIds: string[] }>(
      '/leads/auto-qualify',
      { method: 'POST', json: opts || {} }
    ),
  aiStatus: (): Promise<AiStatusResponse> => request<AiStatusResponse>('/ai/status'),
  aiStart: (payload: AiStartRequest): Promise<AiStartResponse> =>
    request<AiStartResponse>('/ai/start', {
      method: 'POST',
      json: payload,
      keepalive: true,
    }),
  aiStop: (payload?: { sessionIds?: string[] }): Promise<{ ok: boolean; active: boolean }> =>
    request<{ ok: boolean; active: boolean }>('/ai/stop', {
      method: 'POST',
      json: payload || {},
      keepalive: true,
    }),
  aiBrowseStep: async (payload: AiBrowseStepRequest): Promise<AiBrowsePlanResponse> => {
    const normalizePlan = (res: unknown): AiBrowsePlanResponse | null => {
      if (!res || typeof res !== 'object') return null;
      const obj = res as Record<string, unknown>;
      if (Array.isArray(obj.actions) && obj.actions.length > 0) {
        return obj as unknown as AiBrowsePlanResponse;
      }
      if (Array.isArray(obj.variations) && obj.variations.length > 0) {
        const first = obj.variations[0] as Record<string, unknown> | undefined;
        if (first && Array.isArray(first.actions) && first.actions.length > 0) {
          return first as unknown as AiBrowsePlanResponse;
        }
      }
      return null;
    };

    const describeInvalid = (res: unknown): string => {
      if (!res || typeof res !== 'object') return `Unexpected response: ${String(res)}`;
      const obj = res as Record<string, unknown>;
      if (typeof obj.error === 'string' && obj.error) return obj.error;
      if (typeof obj.raw === 'string') {
        const snippet = obj.raw.replace(/\s+/g, ' ').trim().slice(0, 120);
        return `Server returned non-JSON response: ${snippet || '(empty)'}`;
      }
      const keys = Object.keys(obj);
      return `Invalid AI browse plan returned by server (keys: ${keys.join(', ') || 'none'}).`;
    };

    let primary: unknown = null;
    let primaryError: Error | null = null;
    try {
      primary = await request<AiBrowsePlanResponse | { error?: string; raw?: string }>(
        '/ai/browse-step',
        {
          method: 'POST',
          json: payload,
        }
      );
      const validPrimary = normalizePlan(primary);
      if (validPrimary) return validPrimary;
    } catch (err) {
      primaryError = err instanceof Error ? err : new Error('AI browse request failed');
      if (!getApiBase()) {
        throw primaryError;
      }
    }

    // If a custom bridge endpoint was configured and failed or returned non-plan data, try built-in endpoint
    if (getApiBase()) {
      const localRes = await fetch('/api/ai/browse-step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const localText = await localRes.text();
      let localData: Record<string, unknown> = {};
      try {
        localData = localText ? (JSON.parse(localText) as Record<string, unknown>) : {};
      } catch {
        localData = { raw: localText };
      }
      if (!localRes.ok) {
        const msg =
          (typeof localData.error === 'string' && localData.error) ||
          localRes.statusText ||
          `HTTP ${localRes.status}`;
        throw new Error(msg);
      }
      const validLocal = normalizePlan(localData);
      if (validLocal) return validLocal;
      throw new Error(describeInvalid(localData));
    }

    if (primaryError) throw primaryError;
    throw new Error(describeInvalid(primary));
  },
  scrapeAll: (spec: ScrapeSpec) =>
    request<{ results: ScrapeDeviceResult[] }>('/scrape-all', { method: 'POST', json: spec }),
  resolveWebsite: (query: string, engine: SearchEngineOption = 'all') =>
    request<WebsiteResolveResponse>('/search/resolve', {
      method: 'POST',
      json: { query, engine },
    }),
  recordSearchClick: (payload: {
    query?: string;
    url: string;
    position?: number;
    deviceCount?: number;
  }) =>
    request<{ ok: boolean }>('/search/click', {
      method: 'POST',
      json: payload,
    }),
  auditPageSeo: (url: string, fresh = true) =>
    request<{ ok: boolean; audit: SearchSeoAuditItem }>('/search/audit', {
      method: 'POST',
      json: { url, fresh },
    }),
  checkSearchRank: (payload: {
    url: string;
    queries: string[];
    engine?: SearchEngineOption;
  }) =>
    request<{ results: SearchRankCheckItem[] }>('/search/check-rank', {
      method: 'POST',
      json: payload,
    }),
  resetSearchPerformance: () =>
    request<{ ok: boolean }>('/search/reset', {
      method: 'POST',
      json: {},
    }),
  getRealtimeSnapshot: () => request<RealtimeSnapshot>('/realtime/snapshot'),
  proxyUrl: (sessionId: string, targetUrl: string, nonce?: number) => {
    const params = new URLSearchParams({
      sessionId,
      url: targetUrl,
    });
    if (nonce) params.set('_', String(nonce));
    return `${apiPrefix()}/proxy?${params.toString()}`;
  },
};

const unavailable = (what: string) => async (): Promise<never> => {
  throw new Error(`${what} needs the PhoneFarm server and is not available in the static site.`);
};

const staticApi: typeof remoteApi = {
  ...remoteApi,
  getModels: localBackend.getModels,
  getSessions: localBackend.getSessions,
  addEmulated: localBackend.addEmulated,
  addEmulatedBatch: localBackend.addEmulatedBatch,
  addAndroidReal: localBackend.addAndroidReal,
  addIosReal: localBackend.addIosReal,
  clearSessions: localBackend.clearSessions,
  removeSession: localBackend.removeSession,
  setLoadMode: localBackend.setLoadMode,
  navigateAll: localBackend.navigateAll,
  navigate: localBackend.navigate,
  syncSessionStorage: async (_id: string, _payload: ProxyStorageSyncPayload) => ({ ok: true }),
  sendInput: localBackend.sendInput,
  heartbeat: localBackend.heartbeat,
  heartbeatBatch: localBackend.heartbeatBatch,
  clearDeviceCache: localBackend.clearDeviceCache,
  softRefreshDevice: localBackend.softRefreshDevice,
  sweepMemory: localBackend.sweepMemory,
  recordLeadEvent: localBackend.recordLeadEvent,
  autoQualifyLeads: localBackend.autoQualifyLeads,
  scrapeAll: localBackend.scrapeAll,
  resolveWebsite: localBackend.resolveWebsite,
  recordSearchClick: localBackend.recordSearchClick,
  auditPageSeo: localBackend.auditPageSeo,
  checkSearchRank: localBackend.checkSearchRank,
  resetSearchPerformance: localBackend.resetSearchPerformance,
  getRealtimeSnapshot: localBackend.getRealtimeSnapshot,
  aiStatus: async () => ({ active: false, instruction: '', startedAt: 0, activeDeviceIds: [] }),
  aiStart: unavailable('Auto Browse'),
  aiStop: async (_payload?: { sessionIds?: string[] }) => ({ ok: true, active: false }),
  aiBrowseStep: unavailable('Auto Browse'),
  proxyUrl: (_sessionId: string, targetUrl: string) => targetUrl,
};

export const api: typeof remoteApi = new Proxy({} as typeof remoteApi, {
  get: (_t, key: string) => (isStaticMode() ? staticApi : remoteApi)[key as keyof typeof remoteApi],
});

export { localBackend };
