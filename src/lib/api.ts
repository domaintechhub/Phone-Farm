import type {
  AnalyticsConfigSummary,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  LoadMode,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapeSpec,
  ThirdPartyProviderStatus,
} from '../types.ts';

const CUSTOM_BASE_KEY = 'phonefarm_api_base';

export function getApiBase(): string {
  try {
    return localStorage.getItem(CUSTOM_BASE_KEY) || '';
  } catch {
    return '';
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
    data = { raw: text };
  }

  if (!res.ok) {
    const errMsg =
      (typeof data.error === 'string' && data.error) || res.statusText || `HTTP ${res.status}`;
    throw new Error(errMsg);
  }

  return data as T;
}

export const api = {
  getModels: () => request<{ models: DeviceModel[] }>('/models'),
  getSessions: () => request<{ devices: DeviceSession[] }>('/sessions'),
  addEmulated: (body: {
    platform: DevicePlatform;
    model?: string;
    url?: string;
    loadMode?: LoadMode;
  }) => request<{ device: DeviceSession }>('/devices/emulated', { method: 'POST', json: body }),
  addAndroidReal: (body: { url?: string; adb_bridge?: string; model?: string }) =>
    request<{ device: DeviceSession }>('/devices/android', { method: 'POST', json: body }),
  addIosReal: (body: { wda_base: string; model?: string; url?: string }) =>
    request<{ device: DeviceSession }>('/devices/ios', { method: 'POST', json: body }),
  removeSession: (id: string) =>
    request<{ ok: boolean }>(`/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setLoadMode: (id: string, loadMode: LoadMode) =>
    request<{ ok: boolean; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/mode`,
      { method: 'POST', json: { loadMode } }
    ),
  navigate: (id: string, url: string) =>
    request<{ ok: boolean; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/navigate`,
      { method: 'POST', json: { url } }
    ),
  sendInput: (
    id: string,
    payload: { type: 'tap' | 'scroll' | 'back'; x?: number; y?: number; dx?: number; dy?: number }
  ) =>
    request<{ ok: boolean; device: DeviceSession }>(
      `/sessions/${encodeURIComponent(id)}/input`,
      { method: 'POST', json: payload }
    ),
  scrapeAll: (spec: ScrapeSpec) =>
    request<{ results: ScrapeDeviceResult[] }>('/scrape-all', { method: 'POST', json: spec }),
  getRealtimeSnapshot: () => request<RealtimeSnapshot>('/realtime/snapshot'),
  getAnalyticsConfig: () => request<AnalyticsConfigSummary>('/analytics/config'),
  saveAnalyticsConfig: (payload: {
    ga4?: {
      measurementId?: string;
      apiSecret?: string;
      propertyId?: string;
      accessToken?: string;
    };
    plausible?: { siteId?: string; apiKey?: string };
    umami?: { baseUrl?: string; websiteId?: string; apiToken?: string };
  }) =>
    request<{ config: AnalyticsConfigSummary; providers: ThirdPartyProviderStatus[] }>(
      '/analytics/config',
      { method: 'POST', json: payload }
    ),
  refreshAnalytics: () =>
    request<{ providers: ThirdPartyProviderStatus[]; snapshot: RealtimeSnapshot }>(
      '/analytics/refresh',
      { method: 'POST' }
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
