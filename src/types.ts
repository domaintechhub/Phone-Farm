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

export type MemoryPressureLevel = 'normal' | 'elevated' | 'critical';
export type MemoryMitigationType = 'clear_cache' | 'soft_refresh';

export interface DeviceMemoryGuardAction {
  type: MemoryMitigationType;
  nonce: number;
  reason: string;
  triggeredAt: number;
}

export interface DeviceMemoryGuardState {
  level: MemoryPressureLevel;
  lastCacheClearAt?: number;
  lastSoftRefreshAt?: number;
  cleanupCount: number;
  pendingAction?: DeviceMemoryGuardAction;
}

export type TrafficChannelGroup =
  | 'Direct'
  | 'Organic Search'
  | 'Paid Search'
  | 'Organic Social'
  | 'Paid Social'
  | 'Referral'
  | 'Email'
  | 'Display';

export interface TrafficAttribution {
  channel: TrafficChannelGroup;
  source: string;
  medium: string;
  campaign?: string;
  referrer?: string;
}

export interface TrafficAttributionInput {
  preset?: string;
  channel?: TrafficChannelGroup;
  source?: string;
  medium?: string;
  campaign?: string;
  referrer?: string;
}

export type LeadStage =
  | 'visitor'
  | 'engaged'
  | 'form_started'
  | 'lead_acquired'
  | 'qualified'
  | 'disqualified'
  | 'lost';

export type LeadEventType =
  | 'form_start'
  | 'cta_click'
  | 'generate_lead'
  | 'qualify_lead'
  | 'close_convert_lead'
  | 'disqualify_lead'
  | 'close_unconvert_lead';

export interface LeadContactInfo {
  name?: string;
  email?: string;
  phone?: string;
  company?: string;
  formName?: string;
}

export interface LeadEventRecord {
  id: string;
  type: LeadEventType;
  label: string;
  url: string;
  timestamp: number;
  channel: TrafficChannelGroup;
  reason?: string;
  contact?: LeadContactInfo;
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
  landingUrl?: string;
  firstAttribution?: TrafficAttribution;
  sessionAttribution?: TrafficAttribution;
  leadStage?: LeadStage;
  leadEvents?: LeadEventRecord[];
  leadContact?: LeadContactInfo;
  leadAcquiredAt?: number;
  leadQualifiedAt?: number;
  disqualificationReason?: string;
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
  memoryGuard?: DeviceMemoryGuardState;
  inFocus?: boolean;
  hasGoogleTag?: boolean;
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
  memoryGuard?: DeviceMemoryGuardState;
  channel?: TrafficChannelGroup;
  leadStage?: LeadStage;
  inFocus?: boolean;
  hasGoogleTag?: boolean;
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

export interface LeadOverviewMetrics {
  totalUsers: number;
  newUsers: number;
  returningUsers: number;
  engagedSessions: number;
  engagementRate: number;
  avgEngagementMs: number;
  ctaClicks: number;
  formStarts: number;
  totalLeads: number;
  qualifiedLeads: number;
  disqualifiedLeads: number;
  lostLeads: number;
  conversionRate: number;
}

export interface LeadAudienceSegment {
  id: string;
  name: string;
  description: string;
  users: number;
  sessions: number;
  engagedSessions: number;
  avgBrowseMs: number;
  leads: number;
  conversionRate: number;
}

export interface AcquisitionRow {
  channel: TrafficChannelGroup;
  source: string;
  medium: string;
  campaign: string;
  users: number;
  newUsers: number;
  sessions: number;
  activeBrowsers: number;
  engagedSessions: number;
  engagementRate: number;
  avgBrowseMs: number;
  ctaClicks: number;
  formStarts: number;
  leads: number;
  qualifiedLeads: number;
  conversionRate: number;
}

export interface LandingPageRow {
  url: string;
  sessions: number;
  users: number;
  newUsers: number;
  engagedSessions: number;
  avgBrowseMs: number;
  avgScrollPercent: number;
  bounceRate: number;
  leads: number;
  conversionRate: number;
}

export interface AcquisitionCohortRow {
  id: string;
  label: string;
  createdAt: number;
  users: number;
  activeNow: number;
  engagedUsers: number;
  multiStepUsers: number;
  leads: number;
  retentionRate: number;
  leadRate: number;
}

export type LeadLossCategory =
  | 'disqualified'
  | 'form_abandoned'
  | 'bounce'
  | 'idle_dropoff';

export interface LeadLossReasonRow {
  reason: string;
  category: LeadLossCategory;
  count: number;
  sharePercent: number;
  topChannel: string;
}

export interface LeadLossSessionItem {
  deviceId: string;
  deviceName: string;
  url: string;
  channel: TrafficChannelGroup;
  category: LeadLossCategory;
  reason: string;
  browseMs: number;
  scrollPercent: number;
}

export interface LeadRecentEventItem extends LeadEventRecord {
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
}

export interface LeadRecordItem {
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
  model: string;
  stage: 'lead_acquired' | 'qualified';
  acquiredAt: number;
  qualifiedAt?: number;
  channel: TrafficChannelGroup;
  source: string;
  medium: string;
  campaign: string;
  landingUrl: string;
  conversionUrl: string;
  browseMs: number;
  scrollPercent: number;
  interactions: number;
  engagementScore: number;
  contact?: LeadContactInfo;
  note?: string;
}

export interface QualifiedChannelRow {
  channel: TrafficChannelGroup;
  acquired: number;
  qualified: number;
  qualifyRate: number;
  avgBrowseMs: number;
  avgScore: number;
}

export interface LeadAnalyticsSnapshot {
  overview: LeadOverviewMetrics;
  audiences: LeadAudienceSegment[];
  userAcquisition: AcquisitionRow[];
  trafficAcquisition: AcquisitionRow[];
  leadAcquisition: {
    stages: Array<{ stage: string; label: string; count: number; rateFromUsers: number }>;
    recentEvents: LeadRecentEventItem[];
  };
  leadsAcquired: {
    total: number;
    awaitingQualification: number;
    qualifiedCount: number;
    qualificationRate: number;
    avgBrowseMs: number;
    avgScore: number;
    items: LeadRecordItem[];
  };
  qualifiedLeads: {
    total: number;
    qualificationRate: number;
    avgBrowseMs: number;
    avgScore: number;
    topChannel: string;
    byChannel: QualifiedChannelRow[];
    items: LeadRecordItem[];
  };
  landingPages: LandingPageRow[];
  cohorts: AcquisitionCohortRow[];
  disqualificationAndLoss: {
    totalLostOrDisqualified: number;
    lossRate: number;
    reasons: LeadLossReasonRow[];
    affectedSessions: LeadLossSessionItem[];
  };
}

export interface RealtimeSnapshot {
  serverNow: number;
  connectedClients: number;
  activeDevices: number;
  activeBrowsers: number;
  iosCount?: number;
  androidCount?: number;
  totalOpens: number;
  totalBrowseMs: number;
  avgOnlineEngagementMs?: number;
  googleTagActiveCount?: number;
  byUrl: LinkPresenceSummary[];
  activeSessions: ActiveBrowserSummary[];
  recentHits: AnalyticsHitEvent[];
  leadAnalytics?: LeadAnalyticsSnapshot;
  searchPerformance?: SearchPerformanceSnapshot;
}

export interface HeartbeatLeadEventInput {
  type: LeadEventType;
  label?: string;
  url?: string;
  reason?: string;
  timestamp?: number;
  contact?: LeadContactInfo;
}

export interface HeartbeatPayload {
  visible: boolean;
  inFocus?: boolean;
  hasGoogleTag?: boolean;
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
  leadEvents?: HeartbeatLeadEventInput[];
}

export interface HeartbeatBatchItem extends HeartbeatPayload {
  id: string;
}

export interface PageLinkOption {
  text: string;
  href: string;
}

export interface PageCtaOption {
  text: string;
  href?: string;
}

export interface PageFormOption {
  label: string;
  hasEmail?: boolean;
  hasPhone?: boolean;
}

export interface PageContextSnapshot {
  url: string;
  title: string;
  scrollPercent: number;
  textSnippet: string;
  links: PageLinkOption[];
  ctas?: PageCtaOption[];
  forms?: PageFormOption[];
}

export interface AiBrowseAction {
  type: 'scroll' | 'pause' | 'click_link' | 'back' | 'click_cta' | 'start_form' | 'submit_lead';
  dy?: number;
  pauseMs?: number;
  targetUrl?: string;
  label?: string;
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
  ctas?: PageCtaOption[];
  forms?: PageFormOption[];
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
  scope?: 'all' | 'devices';
}

export interface AiStartResponse {
  ok: boolean;
  active: boolean;
  startedAt: number;
}

export interface AiStatusResponse {
  active: boolean;
  instruction: string;
  startedAt: number;
  activeDeviceIds: string[];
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

export type SearchEngineOption = 'all' | 'google' | 'bing' | 'safari' | 'duckduckgo';

export interface WebsiteSearchCandidate {
  url: string;
  title: string;
  description?: string;
  engine: string;
  domain: string;
  position?: number;
}

export interface WebsiteResolveResponse {
  query: string;
  isDirectUrl: boolean;
  resolvedUrl: string;
  title?: string;
  description?: string;
  matchedEngine: string;
  enginesSearched: string[];
  results: WebsiteSearchCandidate[];
}

export interface SearchQueryPerformanceRow {
  query: string;
  engine: string;
  impressions: number;
  clicks: number;
  ctr: number;
  avgPosition: number;
  topUrl: string;
  lastSearchedAt: number;
}

export interface SearchPagePerformanceRow {
  url: string;
  domain: string;
  impressions: number;
  clicks: number;
  ctr: number;
  avgPosition: number;
  activeBrowsers: number;
  avgBrowseMs: number;
}

export interface SearchSeoAuditItem {
  url: string;
  title: string;
  titleLength: number;
  metaDescription: string;
  metaDescriptionLength: number;
  hasCanonical: boolean;
  hasViewport: boolean;
  hasH1: boolean;
  h1Count: number;
  h1Text?: string;
  wordCount?: number;
  hasNoindex?: boolean;
  hasSchemaOrg: boolean;
  hasOpenGraph: boolean;
  suggestedQueries?: string[];
  score: number;
  recommendations: string[];
  auditedAt: number;
}

export interface SearchRankCheckItem {
  query: string;
  targetUrl: string;
  found: boolean;
  position: number | null;
  matchedUrl?: string;
  matchedEngine: string;
  topCompetitorUrl?: string;
  checkedAt: number;
}

export type SearchPeriodKey = '1m' | '5m' | '15m' | '1h' | '24h';

export interface SearchTrendPoint {
  timestamp: number;
  label: string;
  clicks: number;
  impressions: number;
  ctr: number;
  avgPosition: number;
}

export interface SearchPeriodMetrics {
  period: SearchPeriodKey;
  windowMs: number;
  totalClicks: number;
  previousClicks: number;
  clicksChangePercent: number;
  totalImpressions: number;
  previousImpressions: number;
  impressionsChangePercent: number;
  averageCtr: number;
  previousCtr: number;
  ctrChangePercent: number;
  averagePosition: number;
  previousPosition: number;
  positionChange: number;
  trend: SearchTrendPoint[];
}

export interface SearchPerformanceSnapshot {
  totalClicks: number;
  totalImpressions: number;
  averageCtr: number;
  averagePosition: number;
  periods?: Record<SearchPeriodKey, SearchPeriodMetrics>;
  queries: SearchQueryPerformanceRow[];
  pages: SearchPagePerformanceRow[];
  seoAudits: SearchSeoAuditItem[];
}

export interface ProxyStorageCookieEntry {
  val: string;
  exp: number;
}

export interface ProxyStorageSyncPayload {
  site?: string;
  host?: string;
  cookies?: Record<string, ProxyStorageCookieEntry>;
  ls?: Record<string, string>;
  ss?: Record<string, string>;
}

export interface ToastMessage {
  id: string;
  type: 'info' | 'success' | 'error';
  message: string;
}
