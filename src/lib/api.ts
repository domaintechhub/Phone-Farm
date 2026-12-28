import type {
  AiBrowsePlanResponse,
  AiBrowseStepRequest,
  AiStartRequest,
  AiStartResponse,
  AiStatusResponse,
  AnalyticsSavedView,
  AnalyticsScheduledReport,
  AuditLogEntry,
  AuthRole,
  BridgeTestResult,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  DiscoveredBridgeDevice,
  Ga4RealtimeResponse,
  Ga4ReportResponse,
  GoogleApiErrorResponse,
  GoogleStatusResponse,
  GscPerformanceResponse,
  HeartbeatBatchItem,
  HeartbeatLeadEventInput,
  HeartbeatPayload,
  LeadEventRecord,
  LoadMode,
  MemoryMitigationType,
  ProxyStorageSyncPayload,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapePreviewResult,
  ScrapeSpec,
  SearchEngineOption,
  SearchRankCheckItem,
  SearchSeoAuditItem,
  SessionPreset,
  TrafficAttributionInput,
  WebsiteResolveResponse,
} from '../types.ts';


const CUSTOM_BASE_KEY = 'phonefarm_api_base';
const AUTH_TOKEN_KEY = 'phonefarm_auth_token';
const DEMO_ROLE_KEY = 'phonefarm_demo_role';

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

export function getAuthToken(): string {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token: string): void {
  try {
    const clean = token.trim();
    if (clean) localStorage.setItem(AUTH_TOKEN_KEY, clean);
    else localStorage.removeItem(AUTH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export function getDemoRole(): AuthRole {
  try {
    const raw = localStorage.getItem(DEMO_ROLE_KEY);
    return raw === 'viewer' || raw === 'operator' ? raw : 'admin';
  } catch {
    return 'admin';
  }
}

export function setDemoRole(role: AuthRole): void {
  try {
    localStorage.setItem(DEMO_ROLE_KEY, role);
  } catch {
    // ignore
  }
}

export function apiPrefix(): string {
  const base = getApiBase();
  return base ? `${base}/api` : '/api';
}

async function request<T>(
  path: string,
  opts: RequestInit & { json?: unknown; noRetry?: boolean } = {}
): Promise<T> {
  const { json, headers, noRetry, ...rest } = opts;
  const token = getAuthToken();
  const demoRole = getDemoRole();
  const maxAttempts = noRetry ? 1 : 4;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${apiPrefix()}${path}`, {
        ...rest,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : { 'X-PhoneFarm-Role': demoRole }),
          ...(headers || {}),
        },
        body: json !== undefined ? JSON.stringify(json) : opts.body,
      });
    } catch (networkErr) {
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
        continue;
      }
      const target = apiPrefix();
      const baseMsg =
        networkErr instanceof Error && networkErr.message && networkErr.message !== 'Failed to fetch'
          ? networkErr.message
          : `Unable to reach backend (${target}). Check that the Render server is running and PHONEFARM_ALLOWED_ORIGIN allows ${typeof window !== 'undefined' ? window.location.origin : 'this origin'}.`;
      throw new Error(baseMsg);
    }

    if (
      !noRetry &&
      (res.status === 502 || res.status === 503 || res.status === 504) &&
      attempt < maxAttempts - 1
    ) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      continue;
    }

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
      const fallbackMsg =
        res.status === 502 || res.status === 503 || res.status === 504
          ? 'Server is starting up or temporarily busy — please try again.'
          : res.statusText || `Request failed (${res.status})`;
      const errMsg = (typeof data.error === 'string' && data.error) || fallbackMsg;
      const err = new Error(errMsg) as Error & {
        status?: number;
        payload?: Partial<GoogleApiErrorResponse>;
      };
      err.status = res.status;
      err.payload = data as Partial<GoogleApiErrorResponse>;
      throw err;
    }

    return data as T;
  }

  throw new Error('Server is temporarily unavailable — please try again.');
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
  launchDemoDevices: () =>
    request<{ devices: DeviceSession[]; totalDevices?: number }>('/demo/launch', {
      method: 'POST',
      json: {},
    }),
  patchSession: (id: string, patch: Partial<DeviceSession>) =>
    request<{ ok: boolean; device: DeviceSession }>(`/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      json: patch,
    }),
  bulkSessions: (payload: {
    action: 'pin' | 'unpin' | 'group' | 'tag' | 'remove' | 'restore';
    ids?: string[];
    value?: string;
    sessions?: DeviceSession[];
  }) =>
    request<{ ok: boolean; affected: number; devices?: DeviceSession[] }>('/sessions/bulk', {
      method: 'POST',
      json: payload,
    }),
  scrapePreview: (payload: { url: string; spec: ScrapeSpec }) =>
    request<ScrapePreviewResult>('/scrape/preview', { method: 'POST', json: payload }),
  verifySearchProperty: (url: string) =>
    request<{
      ok: boolean;
      url: string;
      finalUrl: string;
      httpStatus?: number;
      verified: boolean;
      verificationMethod: string;
      verificationToken: string | null;
      isHttps: boolean;
      robotsAllowed: boolean;
      robotsRule?: string;
      canonicalUrl: string | null;
      hasNoindex: boolean;
      checkedAt: number;
      error?: string;
    }>('/search/verify-property', { method: 'POST', json: { url } }),
  getAuthSession: () =>
    request<{ authRequired: boolean; authenticated: boolean; role: AuthRole }>('/auth/session'),
  getAuditLogs: (limit = 80) =>
    request<{ logs: AuditLogEntry[] }>(`/audit-logs?limit=${encodeURIComponent(String(limit))}`),
  testBridge: () => request<BridgeTestResult>('/bridge/test'),
  discoverBridgeDevices: () =>
    request<{ devices: DiscoveredBridgeDevice[]; note?: string }>('/bridge/discover'),
  getPresets: () => request<{ presets: SessionPreset[] }>('/presets'),
  savePreset: (preset: SessionPreset) =>
    request<{ ok: boolean; preset: SessionPreset }>('/presets', { method: 'POST', json: preset }),
  deletePreset: (id: string) =>
    request<{ ok: boolean }>(`/presets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getSavedViews: () => request<{ views: AnalyticsSavedView[] }>('/analytics/views'),
  saveSavedView: (view: AnalyticsSavedView) =>
    request<{ ok: boolean; view: AnalyticsSavedView }>('/analytics/views', {
      method: 'POST',
      json: view,
    }),
  deleteSavedView: (id: string) =>
    request<{ ok: boolean }>(`/analytics/views/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getScheduledReports: () =>
    request<{ reports: AnalyticsScheduledReport[] }>('/analytics/reports'),
  saveScheduledReport: (report: AnalyticsScheduledReport) =>
    request<{ ok: boolean; report: AnalyticsScheduledReport }>('/analytics/reports', {
      method: 'POST',
      json: report,
    }),
  deleteScheduledReport: (id: string) =>
    request<{ ok: boolean }>(`/analytics/reports/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getGoogleStatus: () => request<GoogleStatusResponse>('/google/status', { noRetry: true }),
  getGa4Realtime: () => request<Ga4RealtimeResponse>('/google/ga4/realtime', { noRetry: true }),
  getGa4Report: () => request<Ga4ReportResponse>('/google/ga4/report', { noRetry: true }),
  getGscPerformance: (rowLimit = 100) =>
    request<GscPerformanceResponse>(
      `/google/gsc/performance?rowLimit=${encodeURIComponent(String(Math.max(1, Math.min(100, Math.floor(rowLimit)))))}`,
      { noRetry: true }
    ),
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

let localBackendPromise: Promise<typeof import('./localBackend.ts').localBackend> | null = null;
function getLocalBackend() {
  if (!localBackendPromise) {
    localBackendPromise = import('./localBackend.ts').then((m) => m.localBackend);
  }
  return localBackendPromise;
}

const googleNeedsBackend = async (): Promise<never> => {
  const err = new Error(
    'No PhoneFarm backend URL configured (VITE_API_BASE is empty on GitHub Pages).'
  ) as Error & { status?: number; payload?: Partial<GoogleApiErrorResponse> };
  err.status = 503;
  err.payload = {
    ok: false,
    configured: false,
    reason: 'Backend URL not configured in this static site.',
    error: 'Backend URL not configured in this static site.',
    hint: 'Set VITE_API_BASE to your Render backend URL when building GitHub Pages, or enter it in Bridge settings.',
  };
  throw err;
};

const staticOverrides: Partial<typeof remoteApi> = {
  syncSessionStorage: async (_id: string, _payload: ProxyStorageSyncPayload) => ({ ok: true }),
  aiStatus: async () => ({ active: false, instruction: '', startedAt: 0, activeDeviceIds: [] }),
  aiStart: unavailable('Auto Browse'),
  aiStop: async (_payload?: { sessionIds?: string[] }) => ({ ok: true, active: false }),
  aiBrowseStep: unavailable('Auto Browse'),
  getGoogleStatus: googleNeedsBackend,
  getGa4Realtime: googleNeedsBackend,
  getGa4Report: googleNeedsBackend,
  getGscPerformance: googleNeedsBackend,
  proxyUrl: (_sessionId: string, targetUrl: string) => targetUrl,
};

export const api: typeof remoteApi = new Proxy({} as typeof remoteApi, {
  get: (_t, key: string) => {
    if (!isStaticMode()) {
      return remoteApi[key as keyof typeof remoteApi];
    }
    const override = staticOverrides[key as keyof typeof remoteApi];
    if (override) return override;
    return async (...args: unknown[]) => {
      const lb = await getLocalBackend();
      const fn = lb[key as keyof typeof lb] as ((...a: unknown[]) => unknown) | undefined;
      if (typeof fn === 'function') return fn(...args);
      const remoteFn = remoteApi[key as keyof typeof remoteApi] as (...a: unknown[]) => unknown;
      return remoteFn(...args);
    };
  },
});
