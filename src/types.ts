export type DevicePlatform = 'android' | 'ios';
export type DeviceKind = 'emulated' | 'real';
export type LoadMode = 'proxy' | 'direct';
export type BrowserStatus = 'loading' | 'browsing' | 'idle';

export interface DeviceScreen {
  width: number;
  height: number;
  scale: number;
}

export interface DeviceModel {
  platform: DevicePlatform;
  model: string;
  osVersion?: string;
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
  osVersion?: string;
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
  pageTitle?: string;
  browserStatus: BrowserStatus;
  pageStartedAt: number;
  lastHeartbeatAt: number;
  activeBrowseMs: number;
  totalBrowseMs: number;
  scrollPercent: number;
  interactions: number;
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
  activeBrowsers: number;
  totalHits: number;
  totalBrowseMs: number;
  detectedTrackers: DetectedTracker[];
  lastActiveAt: number;
}

export interface ActiveBrowserSummary {
  id: string;
  name: string;
  platform: DevicePlatform;
  model: string;
  url: string;
  pageTitle?: string;
  loadMode: LoadMode;
  status: BrowserStatus;
  activeBrowseMs: number;
  pageStartedAt: number;
  lastHeartbeatAt: number;
  scrollPercent: number;
  interactions: number;
}

export interface AnalyticsHitEvent {
  id: string;
  timestamp: number;
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  url: string;
  eventType?: 'open' | 'loaded';
  detectedTrackers: string[];
}

export interface RealtimeSnapshot {
  serverNow: number;
  connectedClients: number;
  activeDevices: number;
  activeBrowsers: number;
  totalOpens: number;
  totalBrowseMs: number;
  byUrl: LinkPresenceSummary[];
  activeSessions: ActiveBrowserSummary[];
  recentHits: AnalyticsHitEvent[];
}

export interface HeartbeatPayload {
  visible: boolean;
  pageLoaded?: boolean;
  scrollPercent?: number;
  interactionsDelta?: number;
  title?: string;
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}
