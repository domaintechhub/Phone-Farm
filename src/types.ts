export type DevicePlatform = 'android' | 'ios';
export type DeviceKind = 'emulated' | 'real';
export type LoadMode = 'proxy' | 'direct';

export interface DeviceScreen {
  width: number;
  height: number;
  scale: number;
}

export interface DeviceModel {
  platform: DevicePlatform;
  model: string;
  screen: DeviceScreen;
  userAgent: string;
}

export interface DetectedTracker {
  provider: string;
  id?: string;
  scriptUrl?: string;
}

export interface DeviceSession {
  id: string;
  name: string;
  platform: DevicePlatform;
  model: string;
  kind: DeviceKind;
  screen: DeviceScreen;
  current_url: string;
  history: string[];
  historyIndex: number;
  loadMode?: LoadMode;
  wda_base?: string;
  createdAt: number;
  lastFramePng?: string;
  detectedTrackers?: DetectedTracker[];
  lastLoadedAt?: number;
}

export type ScrapeKind = 'selector' | 'text' | 'html' | 'links' | 'title' | 'meta';

export interface ScrapeSpec {
  kind: ScrapeKind;
  selector?: string;
  attr?: string | null;
  limit?: number | null;
}

export interface ScrapeDeviceResult {
  id: string;
  name: string;
  platform: DevicePlatform;
  model: string;
  url: string;
  ok: boolean;
  data?: unknown;
  error?: string;
  durationMs: number;
}

export interface LinkPresenceSummary {
  url: string;
  activeDevices: number;
  totalHits: number;
  detectedTrackers: DetectedTracker[];
  lastActiveAt: number;
}

export interface AnalyticsHitEvent {
  id: string;
  timestamp: number;
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  url: string;
  detectedTrackers: string[];
  dispatchedTo: string[];
}

export interface ThirdPartyProviderStatus {
  provider: 'ga4' | 'plausible' | 'umami';
  label: string;
  configured: boolean;
  activeUsers: number | null;
  pageViews: number | null;
  detail?: string;
  error?: string;
  updatedAt: number | null;
}

export interface RealtimeSnapshot {
  connectedClients: number;
  activeDevices: number;
  byUrl: LinkPresenceSummary[];
  recentHits: AnalyticsHitEvent[];
  providers: ThirdPartyProviderStatus[];
}

export interface AnalyticsConfigSummary {
  ga4: {
    hasMeasurementId: boolean;
    hasApiSecret: boolean;
    hasPropertyId: boolean;
    hasAccessToken: boolean;
    measurementIdMasked: string;
    propertyId: string;
  };
  plausible: {
    hasSiteId: boolean;
    hasApiKey: boolean;
    siteId: string;
  };
  umami: {
    hasBaseUrl: boolean;
    hasWebsiteId: boolean;
    hasApiToken: boolean;
    baseUrl: string;
    websiteId: string;
  };
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}
