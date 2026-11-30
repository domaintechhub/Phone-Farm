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

export interface ResourceSample {
  timestamp: number;
  cpuPercent?: number;
  memoryPercent?: number;
  memoryMb?: number;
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
  resourceHistory?: ResourceSample[];
  latestResource?: ResourceSample;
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
  totalBrowseMs: number;
  pageStartedAt: number;
  lastHeartbeatAt: number;
  scrollPercent: number;
  interactions: number;
  resourceHistory?: ResourceSample[];
  latestResource?: ResourceSample;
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
  cpuPercent?: number;
  memoryPercent?: number;
  memoryMb?: number;
  resourceSample?: {
    cpuPercent?: number;
    memoryPercent?: number;
    memoryMb?: number;
    timestamp?: number;
  };
}

export interface HeartbeatBatchItem extends HeartbeatPayload {
  id: string;
}

export interface PageLinkOption {
  text: string;
  href: string;
}

export interface PageContextSnapshot {
  url: string;
  title: string;
  scrollPercent: number;
  textSnippet: string;
  links: PageLinkOption[];
}

export interface AiBrowseAction {
  type: 'scroll' | 'pause' | 'click_link' | 'back';
  dy?: number;
  pauseMs?: number;
  targetUrl?: string;
  note: string;
}

export interface AiBrowseStepRequest {
  sessionId: string;
  instruction: string;
  deviceName: string;
  platform: DevicePlatform;
  model: string;
  osVersion?: string;
  url: string;
  givenUrl?: string;
  title?: string;
  scrollPercent?: number;
  textSnippet?: string;
  links?: PageLinkOption[];
  historyDepth?: number;
  recentActions?: string[];
}

export interface AiBrowsePlanResponse {
  personaLabel: string;
  thought: string;
  actions: AiBrowseAction[];
}

export interface AiStartDeviceTarget {
  sessionId: string;
  url: string;
  givenUrl?: string;
  deviceName?: string;
  osVersion?: string;
  title?: string;
}

export interface AiStartRequest {
  instruction: string;
  devices: AiStartDeviceTarget[];
}

export interface AiStartResponse {
  ok: boolean;
  active: boolean;
  startedAt: number;
}

export interface SessionPresetDevice {
  platform: DevicePlatform;
  model: string;
  kind: DeviceKind;
  url: string;
  loadMode?: LoadMode;
  wdaBase?: string;
}

export interface SessionPreset {
  id: string;
  name: string;
  createdAt: number;
  globalUrl: string;
  platformFilter?: 'all' | DevicePlatform;
  scaleMode?: 'compact' | 'actual';
  devices: SessionPresetDevice[];
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}
