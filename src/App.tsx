import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Smartphone, Sparkles, X } from 'lucide-react';
import type {
  DeviceKind,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  HeartbeatBatchItem,
  HeartbeatLeadEventInput,
  HeartbeatPayload,
  LeadContactInfo,
  LeadEventType,
  LoadMode,
  MemoryMitigationType,
  ProxyStorageSyncPayload,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapeSpec,
  SearchEngineOption,
  SearchRankCheckItem,
  SearchSeoAuditItem,
  SessionPreset,
  TrafficAttributionInput,
  WebsiteResolveResponse,
} from './types.ts';
import { api, isStaticMode } from './lib/api.ts';
import { looksLikeUrlOrDomain, normalizeDirectUrl } from './lib/urlInput.ts';
import {
  computeLiveFrameBudget,
  createClientMemoryMonitor,
  readBrowserHeapRatio,
} from './lib/memoryMonitor.ts';
import { extractHeartbeatResourceFields } from './lib/resourceMetrics.ts';
import { loadSessionPresets, saveSessionPresets } from './lib/presets.ts';
import { realtimeStore, useRealtimeSnapshot, useSseConnected } from './lib/realtimeStore.ts';
import { useWorkspace } from './lib/workspaceContext.tsx';
import { Header, type ActiveSection } from './components/Header.tsx';
import {
  WorkspaceToolbar,
  type DeviceSortKey,
  type LayoutMode,
  type PlatformFilter,
  type ScaleMode,
  type UrlInputMode,
} from './components/WorkspaceToolbar.tsx';
import { PhoneCard } from './components/PhoneCard.tsx';
import type { DeviceOsScreen } from './components/DeviceOSViewport.tsx';
import { ConfirmDialog } from './components/ConfirmDialog.tsx';

const AddDeviceSheet = lazy(() =>
  import('./components/AddDeviceSheet.tsx').then((m) => ({ default: m.AddDeviceSheet }))
);
const PresetsSheet = lazy(() =>
  import('./components/PresetsSheet.tsx').then((m) => ({ default: m.PresetsSheet }))
);
const ScreenshotModal = lazy(() =>
  import('./components/ScreenshotModal.tsx').then((m) => ({ default: m.ScreenshotModal }))
);
const DeviceDetailDrawer = lazy(() =>
  import('./components/DeviceDetailDrawer.tsx').then((m) => ({ default: m.DeviceDetailDrawer }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette.tsx').then((m) => ({ default: m.CommandPalette }))
);

const AnalyticsPanel = lazy(() =>
  import('./components/AnalyticsPanel.tsx').then((m) => ({ default: m.AnalyticsPanel }))
);
const SearchConsolePanel = lazy(() =>
  import('./components/SearchConsolePanel.tsx').then((m) => ({ default: m.SearchConsolePanel }))
);
const ScraperPanel = lazy(() =>
  import('./components/ScraperPanel.tsx').then((m) => ({ default: m.ScraperPanel }))
);
const BridgePanel = lazy(() =>
  import('./components/BridgePanel.tsx').then((m) => ({ default: m.BridgePanel }))
);

const MAX_LIVE_FRAMES = 12;
const VIRTUAL_THRESHOLD = 180;
const WINDOW_PAGE_SIZE = 48;
const MAX_VIRTUAL_CONTAINER_PX = 6_000_000;

function purgeStaleParentFrameStorage(activeSessionIds: Set<string>): void {
  try {
    const pruneStorage = (store: Storage | undefined) => {
      if (!store) return;
      const toRemove: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i);
        if (!key || !key.startsWith('__pf_')) continue;
        const m = /^__pf_(?:jar_)?([^_]+)_/.exec(key);
        const sid = m?.[1];
        if (!sid || !activeSessionIds.has(sid)) {
          toRemove.push(key);
        }
      }
      for (const k of toRemove) {
        store.removeItem(k);
      }
    };
    pruneStorage(window.localStorage);
    pruneStorage(window.sessionStorage);
  } catch {
    // ignore storage access errors
  }
}

function buildOrganicSearchAttribution(
  engineOpt: SearchEngineOption,
  matchedEngine?: string
): TrafficAttributionInput {
  const hint = (matchedEngine || engineOpt || '').toLowerCase();
  if (hint.includes('bing')) {
    return {
      preset: 'organic_search',
      channel: 'Organic Search',
      source: 'bing',
      medium: 'organic',
      referrer: 'https://www.bing.com/',
    };
  }
  if (hint.includes('duckduckgo')) {
    return {
      preset: 'organic_search',
      channel: 'Organic Search',
      source: 'duckduckgo',
      medium: 'organic',
      referrer: 'https://duckduckgo.com/',
    };
  }
  if (hint.includes('safari') || engineOpt === 'safari') {
    return {
      preset: 'organic_search',
      channel: 'Organic Search',
      source: 'safari',
      medium: 'organic',
      referrer: 'https://www.google.com/',
    };
  }
  return {
    preset: 'organic_search',
    channel: 'Organic Search',
    source: 'google',
    medium: 'organic',
    referrer: 'https://www.google.com/',
  };
}

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('devices');
  const [models, setModels] = useState<DeviceModel[]>([]);
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const devicesRef = useRef<DeviceSession[]>(devices);
  devicesRef.current = devices;
  const [loading, setLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [endpointVersion, setEndpointVersion] = useState(0);

  const [globalUrl, setGlobalUrl] = useState('https://example.com');
  const [urlInputMode, setUrlInputMode] = useState<UrlInputMode>(() => {
    try {
      const saved = localStorage.getItem('phonefarm_url_input_mode');
      return saved === 'direct' ? 'direct' : 'auto_search';
    } catch {
      return 'auto_search';
    }
  });
  const [searchEngine, setSearchEngine] = useState<SearchEngineOption>('all');
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);
  const [lastSearchResult, setLastSearchResult] = useState<WebsiteResolveResponse | null>(null);
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [scaleMode, setScaleMode] = useState<ScaleMode>('compact');
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => {
    try {
      const saved = localStorage.getItem('phonefarm_layout_mode');
      return saved === 'list' ? 'list' : 'masonry';
    } catch {
      return 'masonry';
    }
  });
  const [focusedDeviceId, setFocusedDeviceId] = useState<string | null>(null);
  const [autoSweep, setAutoSweep] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('phonefarm_auto_sweep');
      return saved === 'false' ? false : true;
    } catch {
      return true;
    }
  });
  const [workspaceOsView, setWorkspaceOsView] = useState<{ mode: DeviceOsScreen; nonce: number } | null>(null);
  const [stopAiNonce, setStopAiNonce] = useState(0);
  const [fleetCounts, setFleetCounts] = useState<{ total: number; ios: number; android: number }>({
    total: 0,
    ios: 0,
    android: 0,
  });
  const fleetCountsRef = useRef(fleetCounts);
  fleetCountsRef.current = fleetCounts;

  const defaultBulkOsScreenRef = useRef<DeviceOsScreen>('browser');
  const windowCacheRef = useRef<Map<string, DeviceSession[]>>(new Map());
  const windowInFlightRef = useRef<Map<string, Promise<DeviceSession[]>>>(new Map());
  const [windowCacheVersion, setWindowCacheVersion] = useState(0);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [windowRange, setWindowRange] = useState<{
    startIndex: number;
    endIndex: number;
    innerTop: number;
    containerHeight: number;
    compressionRatio: number;
    cols: number;
    rowStride: number;
    totalScrollableVirtualPx: number;
    maxRelScroll: number;
  }>({
    startIndex: 0,
    endIndex: 18,
    innerTop: 0,
    containerHeight: 0,
    compressionRatio: 1,
    cols: 3,
    rowStride: 584,
    totalScrollableVirtualPx: 0,
    maxRelScroll: 0,
  });
  const virtualGridOuterRef = useRef<HTMLDivElement | null>(null);
  const [jumpInputValue, setJumpInputValue] = useState('1');

  const initialHomeDeviceIdsRef = useRef<Set<string>>(new Set());
  const initialBrowserDeviceIdsRef = useRef<Set<string>>(new Set());
  const [inViewIds, setInViewIds] = useState<Set<string>>(() => new Set());
  const [manualWakeIds, setManualWakeIds] = useState<string[]>([]);
  const [liveFrameBudget, setLiveFrameBudget] = useState<number>(MAX_LIVE_FRAMES);
  const [memoryActions, setMemoryActions] = useState<
    Record<string, { type: MemoryMitigationType; nonce: number }>
  >({});
  const memoryActionsRef = useRef(memoryActions);
  memoryActionsRef.current = memoryActions;
  const memoryMonitorRef = useRef(createClientMemoryMonitor());
  const latestFrameStorageRef = useRef<Map<string, ProxyStorageSyncPayload>>(new Map());
  const cardElsRef = useRef<Map<string, HTMLElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isPresetsOpen, setIsPresetsOpen] = useState(false);
  const [presets, setPresets] = useState<SessionPreset[]>(() => loadSessionPresets());
  const [snapshotDevice, setSnapshotDevice] = useState<DeviceSession | null>(null);

  const [scrapeResults, setScrapeResults] = useState<ScrapeDeviceResult[] | null>(null);
  const [isScraping, setIsScraping] = useState(false);

  const realtime = useRealtimeSnapshot();
  const sseConnected = useSseConnected();

  const {
    theme,
    toggleTheme,
    highContrast,
    toggleHighContrast,
    toasts,
    pushToast,
    dismissToast,
    undoStack,
    redoStack,
    pushUndoable,
    undoLast,
    redoLast,
    commandPaletteOpen,
    setCommandPaletteOpen,
  } = useWorkspace();
  const isDark = theme === 'dark';

  const [deviceSearch, setDeviceSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [sortBy, setSortBy] = useState<DeviceSortKey>('newest');
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [inspectedDeviceId, setInspectedDeviceId] = useState<string | null>(null);
  const [launchingDemo, setLaunchingDemo] = useState(false);
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void> | void;
  }>({
    open: false,
    title: '',
    description: '',
    confirmLabel: 'Confirm',
    onConfirm: () => {},
  });

  const [aiActive, setAiActive] = useState(false);
  const aiActiveRef = useRef(false);
  aiActiveRef.current = aiActive;
  const [serverAutoBrowseIds, setServerAutoBrowseIds] = useState<Set<string>>(() => new Set());
  const autoBrowseDeviceIdsRef = useRef<Set<string>>(serverAutoBrowseIds);
  autoBrowseDeviceIdsRef.current = serverAutoBrowseIds;
  const [aiInstruction, setAiInstruction] = useState(
    'Browse naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.'
  );
  const aiInstructionRef = useRef(aiInstruction);
  aiInstructionRef.current = aiInstruction;

  const invalidateWindowCache = useCallback(() => {
    windowCacheRef.current.clear();
    windowInFlightRef.current.clear();
    setWindowCacheVersion((v) => v + 1);
  }, []);

  const handleNavigateSection = useCallback((sec: ActiveSection) => {
    setActiveSection(sec);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const applySessionResponseCounts = useCallback(
    (res: { devices: DeviceSession[]; totalAll?: number; iosCount?: number; androidCount?: number }) => {
      const list = res.devices || [];
      const fallbackIos = list.filter((d) => d.platform === 'ios').length;
      const fallbackAndroid = list.length - fallbackIos;
      const total = typeof res.totalAll === 'number' ? res.totalAll : list.length;
      const ios = typeof res.iosCount === 'number' ? res.iosCount : fallbackIos;
      const android = typeof res.androidCount === 'number' ? res.androidCount : fallbackAndroid;
      setFleetCounts({ total, ios, android });
      return total;
    },
    []
  );

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [modelsRes, sessionsRes, aiStatusRes, presetsRes] = await Promise.all([
        api.getModels(),
        api.getSessions({ offset: 0, limit: 200 }),
        api.aiStatus().catch(() => ({
          active: false,
          instruction: '',
          startedAt: 0,
          activeDeviceIds: [],
        })),
        api.getPresets().catch(() => null),
        realtimeStore.refreshNow(),
      ]);
      const loadedDevices = sessionsRes.devices || [];
      applySessionResponseCounts(sessionsRes);
      invalidateWindowCache();
      setModels(modelsRes.models || []);
      setDevices(loadedDevices);
      if (presetsRes?.presets && presetsRes.presets.length > 0) {
        setPresets((prev) => {
          const map = new Map<string, SessionPreset>();
          for (const p of presetsRes.presets) map.set(p.id, p);
          for (const p of prev) {
            if (!map.has(p.id)) map.set(p.id, p);
          }
          const merged = Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
          saveSessionPresets(merged);
          return merged;
        });
      }
      if (aiStatusRes.active) {
        aiActiveRef.current = true;
        setAiActive(true);
        if (aiStatusRes.instruction) {
          setAiInstruction(aiStatusRes.instruction);
        }
      }
      setServerAutoBrowseIds(new Set(aiStatusRes.activeDeviceIds || []));
      if ((sessionsRes.totalAll ?? loadedDevices.length) <= 300) {
        purgeStaleParentFrameStorage(new Set(loadedDevices.map((d) => d.id)));
      }
      setWorkspaceError(null);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Failed to load devices');
    } finally {
      setLoading(false);
    }
  }, [applySessionResponseCounts, invalidateWindowCache]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Resync devices, snapshot, and background AI browsing state immediately when returning to this tab
  useEffect(() => {
    const syncOnReturn = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const [sessionsRes, aiStatusRes] = await Promise.all([
          api.getSessions({ offset: 0, limit: 200 }),
          api.aiStatus().catch(() => null),
          realtimeStore.refreshNow(),
        ]);
        if (sessionsRes?.devices) {
          applySessionResponseCounts(sessionsRes);
          invalidateWindowCache();
          setDevices(sessionsRes.devices);
        }
        if (aiStatusRes) {
          aiActiveRef.current = aiStatusRes.active;
          setAiActive(aiStatusRes.active);
          setServerAutoBrowseIds(new Set(aiStatusRes.activeDeviceIds || []));
        }
      } catch {
        // ignore transient sync error
      }
    };
    document.addEventListener('visibilitychange', syncOnReturn);
    return () => document.removeEventListener('visibilitychange', syncOnReturn);
  }, [endpointVersion, applySessionResponseCounts, invalidateWindowCache]);

  // Reconnect the shared SSE store if endpoint changes
  useEffect(() => {
    if (endpointVersion > 0) {
      realtimeStore.reconnect();
    }
  }, [endpointVersion]);

  // Global keyboard shortcuts: Ctrl/Cmd+K command palette, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z / Ctrl+Y redo
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const lower = e.key.toLowerCase();
      if (lower === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }
      const tag = document.activeElement?.tagName;
      const editing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean((document.activeElement as HTMLElement | null)?.isContentEditable);
      if (editing) return;
      if (lower === 'z' && !e.shiftKey) {
        e.preventDefault();
        void undoLast();
      } else if ((lower === 'z' && e.shiftKey) || lower === 'y') {
        e.preventDefault();
        void redoLast();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setCommandPaletteOpen, undoLast, redoLast]);

  const pendingHeartbeatsRef = useRef<Map<string, HeartbeatBatchItem>>(new Map());

  const applyMitigationDispatches = useCallback(
    (
      list: Array<{ id: string; action: MemoryMitigationType; nonce: number }>
    ) => {
      if (list.length === 0) return;
      setMemoryActions((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const item of list) {
          const cur = next[item.id];
          if (!cur || item.nonce > cur.nonce) {
            next[item.id] = { type: item.action, nonce: item.nonce };
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    []
  );

  useEffect(() => {
    const flush = () => {
      const pending = pendingHeartbeatsRef.current;
      if (pending.size === 0) return;
      const batch = Array.from(pending.values());
      pending.clear();
      void api
        .heartbeatBatch(batch)
        .then((res) => {
          if (res?.mitigations && res.mitigations.length > 0) {
            applyMitigationDispatches(res.mitigations);
          }
        })
        .catch(() => {});
    };

    const onVisChange = () => {
      if (document.visibilityState === 'hidden') {
        const emulatedSet = new Set(
          devicesRef.current.filter((d) => d.kind === 'emulated').map((d) => d.id)
        );
        // Drop any queued idle/hidden transitions for opened emulated devices so the server keeps them active
        for (const [id, item] of pendingHeartbeatsRef.current.entries()) {
          if (
            !item.visible &&
            (emulatedSet.has(id) || aiActiveRef.current || autoBrowseDeviceIdsRef.current.has(id))
          ) {
            pendingHeartbeatsRef.current.delete(id);
          }
        }
        flush();
      }
    };
    const timer = window.setInterval(flush, 1200);
    document.addEventListener('visibilitychange', onVisChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisChange);
      flush();
    };
  }, [endpointVersion, applyMitigationDispatches]);

  // Memory monitoring loop: processes server memoryGuard directives, checks device samples,
  // adapts live iframe budget for 50,000+ concurrent devices, and triggers server sweeps under pressure.
  const devicesLengthRef = useRef(0);
  devicesLengthRef.current = Math.max(fleetCounts.total, devices.length);

  useEffect(() => {
    let lastSweepAt = 0;
    const runCheck = () => {
      const heapRatio = readBrowserHeapRatio();
      const nextBudget = computeLiveFrameBudget(devicesLengthRef.current, heapRatio);
      setLiveFrameBudget((prev) => (prev === nextBudget ? prev : nextBudget));

      const now = Date.now();
      if (
        ((typeof heapRatio === 'number' && heapRatio >= 0.8) ||
          devicesLengthRef.current >= 900) &&
        now - lastSweepAt >= 20_000
      ) {
        lastSweepAt = now;
        if (typeof heapRatio === 'number' && heapRatio >= 0.8) {
          setManualWakeIds((prev) => (prev.length > nextBudget ? prev.slice(0, nextBudget) : prev));
        }
        void api.sweepMemory().catch(() => {});
      }
    };

    runCheck();
    const timer = window.setInterval(runCheck, 5000);
    return () => window.clearInterval(timer);
  }, [devices.length, fleetCounts.total]);

  useEffect(() => {
    if (!realtime?.activeSessions || realtime.activeSessions.length === 0) return;
    const monitor = memoryMonitorRef.current;
    const toDispatch: Array<{ id: string; action: MemoryMitigationType; nonce: number }> = [];

    for (const s of realtime.activeSessions) {
      const fromServer = monitor.processServerGuard(s.id, s.memoryGuard, s.latestResource);
      if (fromServer && s.memoryGuard?.pendingAction) {
        toDispatch.push({
          id: s.id,
          action: fromServer.action,
          nonce: s.memoryGuard.pendingAction.nonce,
        });
        continue;
      }

      if (!s.memoryGuard?.pendingAction && s.latestResource) {
        const localTrigger = monitor.evaluateLocalSample(s.id, s.latestResource);
        if (localTrigger) {
          const nextNonce = (memoryActionsRef.current[s.id]?.nonce ?? 0) + 1;
          toDispatch.push({
            id: s.id,
            action: localTrigger.action,
            nonce: nextNonce,
          });
          if (localTrigger.action === 'soft_refresh') {
            void api.softRefreshDevice(s.id).catch(() => {});
          } else {
            void api.clearDeviceCache(s.id).catch(() => {});
          }
        }
      }
    }

    if (toDispatch.length > 0) {
      applyMitigationDispatches(toDispatch);
    }
  }, [realtime, applyMitigationDispatches]);

  // Sync aggregate fleet counts & visible device URLs/titles from realtime snapshots
  useEffect(() => {
    if (!realtime) return;
    if (typeof realtime.activeDevices === 'number') {
      setFleetCounts((prev) => {
        const nextTotal = realtime.activeDevices;
        const nextIos = typeof realtime.iosCount === 'number' ? realtime.iosCount : prev.ios;
        const nextAndroid = typeof realtime.androidCount === 'number' ? realtime.androidCount : prev.android;
        if (prev.total === nextTotal && prev.ios === nextIos && prev.android === nextAndroid) {
          return prev;
        }
        return { total: nextTotal, ios: nextIos, android: nextAndroid };
      });
    }
    if (!realtime.activeSessions || realtime.activeSessions.length === 0) return;
    const byId = new Map(realtime.activeSessions.map((s) => [s.id, s]));
    setDevices((prev) => {
      let changed = false;
      const next = prev.map((d) => {
        const live = byId.get(d.id);
        if (!live) return d;
        const urlChanged = Boolean(live.url) && live.url !== d.current_url;
        const titleChanged = Boolean(live.pageTitle) && live.pageTitle !== d.pageTitle;
        const statusChanged = live.status !== d.browserStatus;
        const browseChanged = live.activeBrowseMs !== d.activeBrowseMs;
        const scrollChanged = live.scrollPercent !== d.scrollPercent;
        if (!urlChanged && !titleChanged && !statusChanged && !browseChanged && !scrollChanged) {
          return d;
        }
        changed = true;
        return {
          ...d,
          ...(urlChanged ? { current_url: live.url } : {}),
          ...(titleChanged ? { pageTitle: live.pageTitle } : {}),
          browserStatus: live.status,
          activeBrowseMs: live.activeBrowseMs,
          totalBrowseMs: live.totalBrowseMs,
          scrollPercent: live.scrollPercent,
        };
      });
      return changed ? next : prev;
    });
  }, [realtime]);

  const handleHeartbeat = useCallback(
    (id: string, payload: HeartbeatPayload) => {
      const pending = pendingHeartbeatsRef.current;
      const prev = pending.get(id);
      const mergedInteractions =
        (prev?.interactionsDelta ?? 0) + (payload.interactionsDelta ?? 0);
      pending.set(id, {
        id,
        visible: payload.visible,
        ...(payload.inFocus !== undefined
          ? { inFocus: payload.inFocus }
          : prev?.inFocus !== undefined
            ? { inFocus: prev.inFocus }
            : {}),
        ...(payload.hasGoogleTag !== undefined
          ? { hasGoogleTag: payload.hasGoogleTag }
          : prev?.hasGoogleTag !== undefined
            ? { hasGoogleTag: prev.hasGoogleTag }
            : {}),
        pageLoaded: Boolean(prev?.pageLoaded || payload.pageLoaded),
        ...(payload.scrollPercent !== undefined
          ? { scrollPercent: payload.scrollPercent }
          : prev?.scrollPercent !== undefined
            ? { scrollPercent: prev.scrollPercent }
            : {}),
        ...(mergedInteractions > 0 ? { interactionsDelta: mergedInteractions } : {}),
        ...(payload.title !== undefined
          ? { title: payload.title }
          : prev?.title !== undefined
            ? { title: prev.title }
            : {}),
        ...(payload.cpuPercent !== undefined
          ? { cpuPercent: payload.cpuPercent }
          : prev?.cpuPercent !== undefined
            ? { cpuPercent: prev.cpuPercent }
            : {}),
        ...(payload.memoryPercent !== undefined
          ? { memoryPercent: payload.memoryPercent }
          : prev?.memoryPercent !== undefined
            ? { memoryPercent: prev.memoryPercent }
            : {}),
        ...(payload.memoryMb !== undefined
          ? { memoryMb: payload.memoryMb }
          : prev?.memoryMb !== undefined
            ? { memoryMb: prev.memoryMb }
            : {}),
        ...(payload.resourceSample !== undefined
          ? { resourceSample: payload.resourceSample }
          : prev?.resourceSample !== undefined
            ? { resourceSample: prev.resourceSample }
            : {}),
      });
    },
    []
  );

  // Listen to iframe navigation, loaded, heartbeat, and visibility events from proxied viewports
  useEffect(() => {
    const handleMessage = (ev: MessageEvent) => {
      const data = ev.data as {
        source?: string;
        sessionId?: string;
        type?: string;
        payload?: {
          url?: string;
          title?: string;
          visible?: boolean;
          inFocus?: boolean;
          hasGoogleTag?: boolean;
          scrollPercent?: number;
          interactionsDelta?: number;
          cpuPercent?: number;
          memoryPercent?: number;
          memoryMb?: number;
          cpu?: number;
          memory?: number;
          memMb?: number;
          resourceSample?: HeartbeatPayload['resourceSample'];
          type?: LeadEventType;
          label?: string;
          reason?: string;
          contact?: LeadContactInfo;
          timestamp?: number;
          storageState?: ProxyStorageSyncPayload;
          site?: string;
          host?: string;
          cookies?: ProxyStorageSyncPayload['cookies'];
          ls?: Record<string, string>;
          ss?: Record<string, string>;
        };
      } | null;
      if (!data || data.source !== 'phonefarm-frame' || !data.sessionId) return;
      const targetId = data.sessionId;
      const resourceFields = extractHeartbeatResourceFields(data.payload);

      if (data.type === 'storage_sync' && data.payload) {
        latestFrameStorageRef.current.set(targetId, {
          site: data.payload.site,
          host: data.payload.host,
          cookies: data.payload.cookies,
          ls: data.payload.ls,
          ss: data.payload.ss,
        });
      } else if (data.type === 'navigate' && data.payload?.url) {
        const targetUrl = data.payload.url;
        const storageSnapshot =
          data.payload.storageState || latestFrameStorageRef.current.get(targetId);
        if (data.payload.storageState) {
          latestFrameStorageRef.current.set(targetId, data.payload.storageState);
        }
        void api
          .navigate(targetId, targetUrl, undefined, storageSnapshot)
          .then((res) => {
            setDevices((prev) => prev.map((d) => (d.id === targetId ? res.device : d)));
          })
          .catch(() => {});
      } else if (data.type === 'lead_event' && data.payload?.type) {
        void api
          .recordLeadEvent(targetId, {
            type: data.payload.type,
            label: data.payload.label,
            url: data.payload.url,
            reason: data.payload.reason,
            contact: data.payload.contact,
            timestamp: data.payload.timestamp,
          })
          .catch(() => {});
      } else if (data.type === 'loaded') {
        const tabVisible = document.visibilityState === 'visible';
        const keepAliveInBg =
          !tabVisible &&
          (aiActiveRef.current || autoBrowseDeviceIdsRef.current.has(targetId));
        if (!keepAliveInBg) {
          handleHeartbeat(targetId, {
            visible: (data.payload?.visible ?? true) && tabVisible,
            inFocus: (data.payload?.inFocus ?? true) && tabVisible,
            ...(typeof data.payload?.hasGoogleTag === 'boolean'
              ? { hasGoogleTag: data.payload.hasGoogleTag }
              : {}),
            pageLoaded: true,
            scrollPercent: data.payload?.scrollPercent,
            title: data.payload?.title,
            ...resourceFields,
          });
        }
      } else if (data.type === 'heartbeat' || data.type === 'visibility') {
        const tabVisible = document.visibilityState === 'visible';
        const keepAliveInBg =
          !tabVisible &&
          (aiActiveRef.current || autoBrowseDeviceIdsRef.current.has(targetId));
        if (!keepAliveInBg) {
          handleHeartbeat(targetId, {
            visible: (data.payload?.visible ?? true) && tabVisible,
            inFocus: (data.payload?.inFocus ?? true) && tabVisible,
            ...(typeof data.payload?.hasGoogleTag === 'boolean'
              ? { hasGoogleTag: data.payload.hasGoogleTag }
              : {}),
            scrollPercent: data.payload?.scrollPercent,
            interactionsDelta: data.payload?.interactionsDelta,
            title: data.payload?.title,
            ...resourceFields,
          });
        }
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [handleHeartbeat]);

  // Track which device cards are near/in the viewport to budget live iframes cleanly
  // (debounced to prevent mounting/aborting frames mid-scroll across 200+ cards)
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const pendingVisibility = new Map<string, boolean>();
    let flushTimer: number | null = null;

    const flushVisibility = () => {
      flushTimer = null;
      if (pendingVisibility.size === 0) return;
      const updates = Array.from(pendingVisibility.entries());
      pendingVisibility.clear();
      setInViewIds((prev) => {
        let changed = false;
        const next = new Set(prev);
        for (const [id, visible] of updates) {
          if (visible) {
            if (!next.has(id)) {
              next.add(id);
              changed = true;
            }
          } else if (next.has(id)) {
            next.delete(id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.deviceId;
          if (!id) continue;
          pendingVisibility.set(id, entry.isIntersecting);
        }
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer);
        }
        flushTimer = window.setTimeout(flushVisibility, 120);
      },
      { rootMargin: '320px 0px', threshold: 0 }
    );
    observerRef.current = observer;
    for (const el of cardElsRef.current.values()) {
      observer.observe(el);
    }
    return () => {
      if (flushTimer !== null) {
        window.clearTimeout(flushTimer);
      }
      observer.disconnect();
      observerRef.current = null;
    };
  }, []);

  const registerCardRef = useCallback((id: string, el: HTMLElement | null) => {
    const prevEl = cardElsRef.current.get(id);
    if (prevEl && observerRef.current) {
      observerRef.current.unobserve(prevEl);
    }
    if (el) {
      el.dataset.deviceId = id;
      cardElsRef.current.set(id, el);
      observerRef.current?.observe(el);
    } else {
      cardElsRef.current.delete(id);
    }
  }, []);

  const handleLayoutModeChange = (mode: LayoutMode) => {
    setLayoutMode(mode);
    try {
      localStorage.setItem('phonefarm_layout_mode', mode);
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleAutoSweep = useCallback(() => {
    setAutoSweep((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('phonefarm_auto_sweep', next ? 'true' : 'false');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  const handleToggleTheme = toggleTheme;

  const startAutoBrowseForDevices = useCallback(
    (targetDevices: DeviceSession[], totalFleetHint?: number) => {
      const totalCount = Math.max(totalFleetHint ?? 0, fleetCountsRef.current.total, targetDevices.length);
      if (totalCount > 200) {
        const instruction =
          aiInstruction.trim() ||
          'Browse naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.';
        aiActiveRef.current = true;
        setAiActive(true);
        void api
          .aiStart({
            scope: 'all',
            instruction,
            devices: [],
          })
          .catch(() => {});
        return true;
      }
      const emulatedDevices = targetDevices.filter((d) => d.kind === 'emulated');
      if (emulatedDevices.length === 0) return false;
      const instruction =
        aiInstruction.trim() ||
        'Browse naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.';
      aiActiveRef.current = true;
      setAiActive(true);
      void api
        .aiStart({
          instruction,
          devices: emulatedDevices.map((d) => ({
            sessionId: d.id,
            url: d.current_url,
            givenUrl: d.current_url,
            deviceName: d.name,
            osVersion: d.osVersion,
            title: d.pageTitle,
          })),
        })
        .catch(() => {});
      return true;
    },
    [aiInstruction]
  );

  const handleAddDevice = async (payload: {
    platform: DevicePlatform;
    model: string;
    kind: DeviceKind;
    url: string;
    count?: number;
    mixModels?: boolean;
    wdaBase?: string;
    adbBridge?: string;
    attribution?: TrafficAttributionInput;
    autoBrowse?: boolean;
    startOnHome?: boolean;
    group?: string;
  }) => {
    const rawInput = payload.url.trim();
    let normalized = 'https://example.com';
    let effectiveAttribution = payload.attribution;
    let resolvedSearchMeta: { query: string; position: number } | null = null;
    if (rawInput) {
      if (urlInputMode === 'direct' || looksLikeUrlOrDomain(rawInput)) {
        normalized = normalizeDirectUrl(rawInput);
        setLastSearchResult(null);
      } else {
        const resolved = await api.resolveWebsite(rawInput, searchEngine);
        normalized = resolved.resolvedUrl;
        setLastSearchResult(resolved);
        setGlobalUrl(resolved.resolvedUrl);
        if (!effectiveAttribution) {
          effectiveAttribution = buildOrganicSearchAttribution(searchEngine, resolved.matchedEngine);
        }
        resolvedSearchMeta = {
          query: resolved.query,
          position: resolved.results[0]?.position || 1,
        };
      }
    }
    const qty = payload.kind === 'emulated' ? Math.max(1, Math.min(100_000, payload.count ?? 1)) : 1;

    if (resolvedSearchMeta) {
      void api
        .recordSearchClick({
          query: resolvedSearchMeta.query,
          url: normalized,
          position: resolvedSearchMeta.position,
          deviceCount: qty,
        })
        .catch(() => {});
    }

    if (payload.kind === 'emulated' && qty > 1) {
      const res = await api.addEmulatedBatch({
        count: qty,
        platform: payload.platform,
        model: payload.model,
        mixModels: Boolean(payload.mixModels),
        url: normalized,
        ...(effectiveAttribution ? { attribution: effectiveAttribution } : {}),
      });
      if (payload.group) {
        const createdIds = res.devices.map((d) => d.id);
        await api.bulkSessions({ action: 'group', ids: createdIds, value: payload.group }).catch(() => {});
        res.devices = res.devices.map((d) => ({ ...d, group: payload.group }));
      }
      const totalNow = typeof res.totalDevices === 'number' ? res.totalDevices : fleetCountsRef.current.total + qty;
      defaultBulkOsScreenRef.current = payload.startOnHome ? 'home' : 'browser';
      invalidateWindowCache();
      setFleetCounts((prev) => ({
        total: totalNow,
        ios: payload.platform === 'ios' ? prev.ios + qty : prev.ios,
        android: payload.platform === 'android' ? prev.android + qty : prev.android,
      }));
      if (totalNow <= 200) {
        const nextDevices = [...devicesRef.current, ...res.devices];
        if (payload.startOnHome) {
          for (const d of res.devices) {
            initialHomeDeviceIdsRef.current.add(d.id);
            initialBrowserDeviceIdsRef.current.delete(d.id);
          }
        } else {
          for (const d of res.devices) {
            initialHomeDeviceIdsRef.current.delete(d.id);
            initialBrowserDeviceIdsRef.current.add(d.id);
          }
        }
        setDevices(nextDevices);
      } else if (devicesRef.current.length === 0) {
        setDevices(res.devices.slice(0, 48));
      }
      if (payload.autoBrowse) {
        setWorkspaceOsView({ mode: 'browser', nonce: Date.now() });
        startAutoBrowseForDevices(res.devices, totalNow);
      }
      setPlatformFilter('all');
      setFocusedDeviceId(null);
      setActiveSection('devices');
      sweepDirRef.current = 1;
      sweepHoldUntilRef.current = 0;
      sweepPausedUntilRef.current = 0;
      window.scrollTo({ top: 0, behavior: 'auto' });
      const launchedText = qty.toLocaleString();
      pushToast(
        'success',
        payload.autoBrowse
          ? `Launched ${launchedText} devices on ${normalized} — browsing started`
          : `Launched ${launchedText} devices`
      );
      return;
    }

    let res: { device: DeviceSession };
    if (payload.kind === 'emulated') {
      res = await api.addEmulated({
        platform: payload.platform,
        model: payload.model,
        url: normalized,
        ...(effectiveAttribution ? { attribution: effectiveAttribution } : {}),
      });
    } else if (payload.platform === 'android') {
      res = await api.addAndroidReal({
        url: normalized,
        adb_bridge: payload.adbBridge || 'http://127.0.0.1:5037',
        model: payload.model,
        ...(effectiveAttribution ? { attribution: effectiveAttribution } : {}),
      });
    } else {
      res = await api.addIosReal({
        wda_base: payload.wdaBase || 'http://127.0.0.1:8100',
        model: payload.model,
        url: normalized,
        ...(effectiveAttribution ? { attribution: effectiveAttribution } : {}),
      });
    }
    if (payload.group) {
      const patched = await api.patchSession(res.device.id, { group: payload.group }).catch(() => null);
      if (patched?.device) res = { device: patched.device };
      else res.device = { ...res.device, group: payload.group };
    }
    if (payload.startOnHome) {
      initialHomeDeviceIdsRef.current.add(res.device.id);
      initialBrowserDeviceIdsRef.current.delete(res.device.id);
    } else {
      initialHomeDeviceIdsRef.current.delete(res.device.id);
      initialBrowserDeviceIdsRef.current.add(res.device.id);
    }
    invalidateWindowCache();
    setFleetCounts((prev) => ({
      total: prev.total + 1,
      ios: res.device.platform === 'ios' ? prev.ios + 1 : prev.ios,
      android: res.device.platform === 'android' ? prev.android + 1 : prev.android,
    }));
    const nextDevices = [...devicesRef.current, res.device];
    setDevices(nextDevices);
    if (payload.autoBrowse) {
      setWorkspaceOsView({ mode: 'browser', nonce: Date.now() });
      startAutoBrowseForDevices(nextDevices);
    }
    setPlatformFilter('all');
    setFocusedDeviceId(null);
    setActiveSection('devices');
    sweepDirRef.current = 1;
    sweepHoldUntilRef.current = 0;
    sweepPausedUntilRef.current = 0;
    window.scrollTo({ top: 0, behavior: 'auto' });
    pushToast(
      'success',
      payload.autoBrowse
        ? `Launched ${res.device.name} on ${normalized} — browsing started`
        : `Launched ${res.device.name}`
    );
  };

  const handleLaunchDemoDevices = useCallback(async () => {
    if (launchingDemo) return;
    setLaunchingDemo(true);
    try {
      const res = await api.launchDemoDevices();
      const created = res.devices || [];
      if (created.length > 0) {
        const createdIds = created.map((d) => d.id);
        setDevices((prev) => {
          const existing = new Set(prev.map((d) => d.id));
          return [...prev, ...created.filter((d) => !existing.has(d.id))];
        });
        setFleetCounts((prev) => ({
          total: typeof res.totalDevices === 'number' ? res.totalDevices : prev.total + created.length,
          ios: prev.ios + created.filter((d) => d.platform === 'ios').length,
          android: prev.android + created.filter((d) => d.platform === 'android').length,
        }));
        invalidateWindowCache();
        setActiveSection('devices');
        pushUndoable({
          label: `Launch ${created.length} demo devices`,
          undo: async () => {
            await api.bulkSessions({ action: 'remove', ids: createdIds });
            setDevices((prev) => prev.filter((d) => !createdIds.includes(d.id)));
            setFleetCounts((prev) => ({
              total: Math.max(0, prev.total - created.length),
              ios: Math.max(0, prev.ios - created.filter((d) => d.platform === 'ios').length),
              android: Math.max(0, prev.android - created.filter((d) => d.platform === 'android').length),
            }));
            invalidateWindowCache();
          },
          redo: async () => {
            await api.bulkSessions({ action: 'restore', sessions: created });
            setDevices((prev) => [...prev, ...created]);
            setFleetCounts((prev) => ({
              total: prev.total + created.length,
              ios: prev.ios + created.filter((d) => d.platform === 'ios').length,
              android: prev.android + created.filter((d) => d.platform === 'android').length,
            }));
            invalidateWindowCache();
          },
        });
        pushToast('success', `Launched ${created.length} simulated demo devices`, {
          label: 'Undo',
          onAction: () => void undoLast(),
        });
        void realtimeStore.refreshNow();
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to launch demo devices');
    } finally {
      setLaunchingDemo(false);
    }
  }, [launchingDemo, invalidateWindowCache, pushUndoable, pushToast, undoLast]);

  const handlePatchDevice = useCallback(
    async (id: string, patch: Partial<DeviceSession>) => {
      try {
        const res = await api.patchSession(id, patch);
        setDevices((prev) => prev.map((d) => (d.id === id ? res.device : d)));
        invalidateWindowCache();
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to update device');
      }
    },
    [invalidateWindowCache, pushToast]
  );

  const handleTogglePin = useCallback(
    (device: DeviceSession) => {
      const nextPinned = !device.pinned;
      void handlePatchDevice(device.id, { pinned: nextPinned });
      pushUndoable({
        label: nextPinned ? `Pin ${device.name}` : `Unpin ${device.name}`,
        undo: () => handlePatchDevice(device.id, { pinned: !nextPinned }),
        redo: () => handlePatchDevice(device.id, { pinned: nextPinned }),
      });
    },
    [handlePatchDevice, pushUndoable]
  );

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleRecordLeadEvent = useCallback(
    async (sessionId: string, payload: HeartbeatLeadEventInput) => {
      try {
        await api.recordLeadEvent(sessionId, payload);
        pushToast('success', `Recorded ${payload.type.replace(/_/g, ' ')}`);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Unable to record lead event');
      }
    },
    [pushToast]
  );

  const handleAutoQualifyLeads = useCallback(async () => {
    try {
      const res = await api.autoQualifyLeads();
      if (res.qualifiedCount > 0) {
        pushToast(
          'success',
          `Qualified ${res.qualifiedCount} engaged ${res.qualifiedCount === 1 ? 'lead' : 'leads'}`
        );
      } else {
        pushToast('info', 'No pending engaged leads met qualification thresholds');
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to qualify leads');
    }
  }, [pushToast]);

  const handleRemoveDevice = useCallback(
    async (id: string) => {
      let removedPlatform: DevicePlatform | null = null;
      setDevices((prev) => {
        const target = prev.find((d) => d.id === id);
        if (target) {
          removedPlatform = target.platform;
          pushToast('info', `Removed ${target.name}`);
        }
        return prev.filter((d) => d.id !== id);
      });
      setFleetCounts((prev) => ({
        total: Math.max(0, prev.total - 1),
        ios: removedPlatform === 'ios' ? Math.max(0, prev.ios - 1) : prev.ios,
        android: removedPlatform === 'android' ? Math.max(0, prev.android - 1) : prev.android,
      }));
      invalidateWindowCache();
      setFocusedDeviceId((cur) => (cur === id ? null : cur));
      setManualWakeIds((prev) => prev.filter((w) => w !== id));
      initialHomeDeviceIdsRef.current.delete(id);
      initialBrowserDeviceIdsRef.current.delete(id);
      latestFrameStorageRef.current.delete(id);
      memoryMonitorRef.current.markDeviceRemoved(id);
      setMemoryActions((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      if (fleetCountsRef.current.total <= 300) {
        purgeStaleParentFrameStorage(
          new Set(devicesRef.current.filter((d) => d.id !== id).map((d) => d.id))
        );
      }
      try {
        await api.removeSession(id);
      } catch {
        // ignore if already deleted
      }
    },
    [pushToast, invalidateWindowCache]
  );

  const executeClearAll = useCallback(async () => {
    const previousSnapshot = devicesRef.current.slice(0, 200);
    const prevCounts = { ...fleetCountsRef.current };
    if (aiActiveRef.current || autoBrowseDeviceIdsRef.current.size > 0) {
      aiActiveRef.current = false;
      setAiActive(false);
      setServerAutoBrowseIds(new Set());
      void api.aiStop().catch(() => {});
    }
    setStopAiNonce((n) => n + 1);
    setDevices([]);
    setSelectedIds(new Set());
    setInspectedDeviceId(null);
    setFleetCounts({ total: 0, ios: 0, android: 0 });
    invalidateWindowCache();
    setFocusedDeviceId(null);
    setManualWakeIds([]);
    setMemoryActions({});
    initialHomeDeviceIdsRef.current.clear();
    initialBrowserDeviceIdsRef.current.clear();
    latestFrameStorageRef.current.clear();
    memoryMonitorRef.current.resetAll();
    purgeStaleParentFrameStorage(new Set());
    try {
      await api.clearSessions();
      if (previousSnapshot.length > 0 && prevCounts.total <= 200) {
        pushUndoable({
          label: `Clear ${previousSnapshot.length} devices`,
          undo: async () => {
            await api.bulkSessions({ action: 'restore', sessions: previousSnapshot });
            setDevices(previousSnapshot);
            setFleetCounts(prevCounts);
            invalidateWindowCache();
          },
          redo: async () => {
            await api.clearSessions();
            setDevices([]);
            setFleetCounts({ total: 0, ios: 0, android: 0 });
            invalidateWindowCache();
          },
        });
        pushToast('info', `Cleared ${previousSnapshot.length} devices`, {
          label: 'Undo',
          onAction: () => void undoLast(),
        });
      } else {
        pushToast('info', 'Cleared all devices');
      }
      void realtimeStore.refreshNow();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to clear devices');
    }
  }, [pushToast, invalidateWindowCache, pushUndoable, undoLast]);

  const handleRequestClearAll = useCallback(() => {
    const count = Math.max(fleetCountsRef.current.total, devicesRef.current.length);
    if (count === 0) return;
    setConfirmState({
      open: true,
      title: `Clear all ${count.toLocaleString()} devices?`,
      description:
        'This closes all active viewports and stops background browsing on the fleet. You can undo clearing up to 200 devices.',
      confirmLabel: 'Clear all devices',
      danger: true,
      onConfirm: async () => {
        setConfirmState((prev) => ({ ...prev, open: false }));
        await executeClearAll();
      },
    });
  }, [executeClearAll]);

  const handleBulkAction = useCallback(
    async (action: 'pin' | 'unpin' | 'group' | 'tag' | 'remove', value?: string) => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return;

      if (action === 'remove') {
        const snapshot = devicesRef.current.filter((d) => selectedIds.has(d.id));
        setConfirmState({
          open: true,
          title: `Remove ${ids.length} selected ${ids.length === 1 ? 'device' : 'devices'}?`,
          description: 'Selected device sessions will be terminated.',
          confirmLabel: `Remove ${ids.length}`,
          danger: true,
          onConfirm: async () => {
            setConfirmState((prev) => ({ ...prev, open: false }));
            try {
              await api.bulkSessions({ action: 'remove', ids });
              const removedSet = new Set(ids);
              setDevices((prev) => prev.filter((d) => !removedSet.has(d.id)));
              setSelectedIds(new Set());
              setFleetCounts((prev) => ({
                total: Math.max(0, prev.total - ids.length),
                ios: Math.max(0, prev.ios - snapshot.filter((d) => d.platform === 'ios').length),
                android: Math.max(
                  0,
                  prev.android - snapshot.filter((d) => d.platform === 'android').length
                ),
              }));
              invalidateWindowCache();
              if (snapshot.length > 0) {
                pushUndoable({
                  label: `Remove ${snapshot.length} devices`,
                  undo: async () => {
                    await api.bulkSessions({ action: 'restore', sessions: snapshot });
                    setDevices((prev) => [...prev, ...snapshot]);
                    setFleetCounts((prev) => ({
                      total: prev.total + snapshot.length,
                      ios: prev.ios + snapshot.filter((d) => d.platform === 'ios').length,
                      android: prev.android + snapshot.filter((d) => d.platform === 'android').length,
                    }));
                    invalidateWindowCache();
                  },
                  redo: async () => {
                    await api.bulkSessions({ action: 'remove', ids });
                    setDevices((prev) => prev.filter((d) => !removedSet.has(d.id)));
                    setFleetCounts((prev) => ({
                      total: Math.max(0, prev.total - ids.length),
                      ios: Math.max(0, prev.ios - snapshot.filter((d) => d.platform === 'ios').length),
                      android: Math.max(
                        0,
                        prev.android - snapshot.filter((d) => d.platform === 'android').length
                      ),
                    }));
                    invalidateWindowCache();
                  },
                });
                pushToast('info', `Removed ${ids.length} devices`, {
                  label: 'Undo',
                  onAction: () => void undoLast(),
                });
              }
              void realtimeStore.refreshNow();
            } catch (err) {
              pushToast('error', err instanceof Error ? err.message : 'Bulk remove failed');
            }
          },
        });
        return;
      }

      try {
        await api.bulkSessions({ action, ids, value });
        const idSet = new Set(ids);
        const prevMap = new Map(
          devicesRef.current
            .filter((d) => idSet.has(d.id))
            .map((d) => [d.id, { pinned: d.pinned, group: d.group, tags: d.tags }])
        );
        setDevices((prev) =>
          prev.map((d) => {
            if (!idSet.has(d.id)) return d;
            if (action === 'pin') return { ...d, pinned: true };
            if (action === 'unpin') return { ...d, pinned: false };
            if (action === 'group') return { ...d, group: value || '' };
            if (action === 'tag' && value) {
              const tags = Array.from(new Set([...(d.tags || []), value]));
              return { ...d, tags };
            }
            return d;
          })
        );
        invalidateWindowCache();
        if (action === 'pin' || action === 'unpin') {
          pushUndoable({
            label: `${action === 'pin' ? 'Pin' : 'Unpin'} ${ids.length} devices`,
            undo: async () => {
              await api.bulkSessions({ action: action === 'pin' ? 'unpin' : 'pin', ids });
              setDevices((prev) =>
                prev.map((d) =>
                  idSet.has(d.id) ? { ...d, pinned: Boolean(prevMap.get(d.id)?.pinned) } : d
                )
              );
            },
            redo: async () => {
              await api.bulkSessions({ action, ids });
              setDevices((prev) =>
                prev.map((d) => (idSet.has(d.id) ? { ...d, pinned: action === 'pin' } : d))
              );
            },
          });
        }
        pushToast(
          'success',
          action === 'pin'
            ? `Pinned ${ids.length} devices`
            : action === 'unpin'
              ? `Unpinned ${ids.length} devices`
              : action === 'group'
                ? `Moved ${ids.length} devices to "${value || 'Ungrouped'}"`
                : `Tagged ${ids.length} devices with #${value}`
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Bulk action failed');
      }
    },
    [selectedIds, invalidateWindowCache, pushUndoable, pushToast, undoLast]
  );

  const handleNavigateDevice = useCallback(
    async (id: string, rawInput: string, autoStartBrowse = false) => {
      const trimmed = rawInput.trim();
      if (!trimmed) return;
      try {
        let targetUrl: string;
        let matchedEngine: string | null = null;
        let attribution: TrafficAttributionInput | undefined;
        if (urlInputMode === 'direct' || looksLikeUrlOrDomain(trimmed)) {
          targetUrl = normalizeDirectUrl(trimmed);
        } else {
          const resolved = await api.resolveWebsite(trimmed, searchEngine);
          targetUrl = resolved.resolvedUrl;
          matchedEngine = resolved.matchedEngine;
          attribution = buildOrganicSearchAttribution(searchEngine, resolved.matchedEngine);
          void api
            .recordSearchClick({
              query: resolved.query,
              url: targetUrl,
              position: resolved.results[0]?.position || 1,
              deviceCount: 1,
            })
            .catch(() => {});
        }
        const storageSnapshot = latestFrameStorageRef.current.get(id);
        const res = await api.navigate(id, targetUrl, attribution, storageSnapshot);
        setDevices((prev) => prev.map((d) => (d.id === id ? res.device : d)));
        if (autoStartBrowse && res.device.kind === 'emulated') {
          setServerAutoBrowseIds((prev) => {
            const next = new Set(prev);
            next.add(id);
            return next;
          });
          void api
            .aiStart({
              scope: 'devices',
              instruction:
                aiInstructionRef.current.trim() ||
                'Browse naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.',
              devices: [
                {
                  sessionId: res.device.id,
                  url: res.device.current_url,
                  givenUrl: res.device.current_url,
                  deviceName: res.device.name,
                  osVersion: res.device.osVersion,
                  title: res.device.pageTitle,
                },
              ],
            })
            .catch(() => {});
        }
        if (matchedEngine) {
          pushToast('success', `Located ${targetUrl} via ${matchedEngine}`);
        }
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Navigation failed');
      }
    },
    [pushToast, searchEngine, urlInputMode]
  );

  const handleStopDeviceAutoBrowse = useCallback((id: string) => {
    setServerAutoBrowseIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    void api.aiStop({ sessionIds: [id] }).catch(() => {});
  }, []);

  const handleChangeLoadMode = useCallback(
    async (id: string, mode: LoadMode) => {
      try {
        const res = await api.setLoadMode(id, mode);
        setDevices((prev) => prev.map((d) => (d.id === id ? res.device : d)));
        pushToast(
          'info',
          mode === 'direct'
            ? 'Switched to Direct mode'
            : 'Switched to Proxy mode'
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to change mode');
      }
    },
    [pushToast]
  );

  const handleToggleFocus = useCallback((id: string) => {
    setFocusedDeviceId((cur) => (cur === id ? null : id));
  }, []);

  const handleWakeFrame = useCallback(
    (id: string) => {
      setManualWakeIds((prev) =>
        [id, ...prev.filter((item) => item !== id)].slice(0, liveFrameBudget)
      );
    },
    [liveFrameBudget]
  );

  const openAndOptionallyBrowse = useCallback(
    async (
      targetUrl: string,
      autoBrowse: boolean,
      label?: string,
      attribution?: TrafficAttributionInput
    ) => {
      setGlobalUrl(targetUrl);
      setWorkspaceOsView({ mode: 'browser', nonce: Date.now() });
      if (fleetCountsRef.current.total === 0 && devicesRef.current.length === 0) {
        const defaultPlatform: DevicePlatform = 'ios';
        const defaultModel =
          models.find((m) => m.platform === defaultPlatform && m.model === 'iPhone 15')?.model ||
          models.find((m) => m.platform === defaultPlatform)?.model ||
          'iPhone 15';
        const res = await api.addEmulated({
          platform: defaultPlatform,
          model: defaultModel,
          url: targetUrl,
          ...(attribution ? { attribution } : {}),
        });
        initialHomeDeviceIdsRef.current.delete(res.device.id);
        initialBrowserDeviceIdsRef.current.add(res.device.id);
        const nextDevices = [res.device];
        setFleetCounts({
          total: 1,
          ios: res.device.platform === 'ios' ? 1 : 0,
          android: res.device.platform === 'android' ? 1 : 0,
        });
        invalidateWindowCache();
        setDevices(nextDevices);
        if (autoBrowse) {
          startAutoBrowseForDevices(nextDevices, 1);
        }
        pushToast(
          'success',
          label
            ? `${label} — launched ${res.device.name} & started browsing`
            : `Launched ${res.device.name} & started browsing ${targetUrl}`
        );
        return;
      }

      const res = await api.navigateAll(targetUrl, attribution);
      const totalNow =
        typeof res.totalDevices === 'number'
          ? res.totalDevices
          : Math.max(fleetCountsRef.current.total, res.devices.length);
      defaultBulkOsScreenRef.current = 'browser';
      invalidateWindowCache();
      if (totalNow <= 200) {
        for (const d of res.devices) {
          initialHomeDeviceIdsRef.current.delete(d.id);
          initialBrowserDeviceIdsRef.current.add(d.id);
        }
      }
      setDevices(res.devices);
      if (autoBrowse) {
        startAutoBrowseForDevices(res.devices, totalNow);
      }
      const countText = totalNow.toLocaleString();
      pushToast(
        'success',
        label
          ? `${label} — browsing on ${countText} ${totalNow === 1 ? 'device' : 'devices'}`
          : autoBrowse
            ? `Browsing ${targetUrl} on ${countText} ${totalNow === 1 ? 'device' : 'devices'}`
            : `Opened ${targetUrl} on ${countText} ${totalNow === 1 ? 'device' : 'devices'}`
      );
    },
    [models, pushToast, startAutoBrowseForDevices, invalidateWindowCache]
  );

  const handleUrlInputModeChange = useCallback((mode: UrlInputMode) => {
    setUrlInputMode(mode);
    if (mode === 'direct') {
      setLastSearchResult(null);
    }
    try {
      localStorage.setItem('phonefarm_url_input_mode', mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleOpenAll = async (overrideInput?: string) => {
    const raw = (typeof overrideInput === 'string' ? overrideInput : globalUrl).trim();
    if (!raw || isResolvingUrl) return;
    const isNameSearch = urlInputMode === 'auto_search' && !looksLikeUrlOrDomain(raw);

    if (!isNameSearch) {
      setLastSearchResult(null);
      const url = normalizeDirectUrl(raw);
      try {
        await openAndOptionallyBrowse(url, true);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to broadcast URL');
      }
      return;
    }

    setIsResolvingUrl(true);
    try {
      const resolved = await api.resolveWebsite(raw, searchEngine);
      setLastSearchResult(resolved);
      const attribution = buildOrganicSearchAttribution(searchEngine, resolved.matchedEngine);
      void api
        .recordSearchClick({
          query: resolved.query,
          url: resolved.resolvedUrl,
          position: resolved.results[0]?.position || 1,
          deviceCount: Math.max(1, devicesRef.current.length),
        })
        .catch(() => {});
      await openAndOptionallyBrowse(
        resolved.resolvedUrl,
        true,
        `Located ${resolved.resolvedUrl} via ${resolved.matchedEngine}`,
        attribution
      );
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to locate website');
    } finally {
      setIsResolvingUrl(false);
    }
  };

  const handleSelectSearchCandidate = useCallback(
    async (candidateUrl: string) => {
      const matched = lastSearchResult?.results.find((r) => r.url === candidateUrl);
      const attribution = buildOrganicSearchAttribution(
        searchEngine,
        matched?.engine || lastSearchResult?.matchedEngine
      );
      setLastSearchResult((prev) =>
        prev ? { ...prev, resolvedUrl: candidateUrl } : prev
      );
      void api
        .recordSearchClick({
          query: lastSearchResult?.query,
          url: candidateUrl,
          position: matched?.position || 1,
          deviceCount: Math.max(1, devicesRef.current.length),
        })
        .catch(() => {});
      try {
        await openAndOptionallyBrowse(
          candidateUrl,
          true,
          `Switched to ${candidateUrl}`,
          attribution
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Failed to switch website');
      }
    },
    [lastSearchResult, openAndOptionallyBrowse, pushToast, searchEngine]
  );

  const handleInspectSeoUrl = useCallback(
    async (rawUrl: string, fresh = true): Promise<SearchSeoAuditItem | null> => {
      const trimmed = rawUrl.trim();
      if (!trimmed) return null;
      const target = looksLikeUrlOrDomain(trimmed)
        ? normalizeDirectUrl(trimmed)
        : (await api.resolveWebsite(trimmed, searchEngine)).resolvedUrl;
      const res = await api.auditPageSeo(target, fresh);
      pushToast('success', `Inspected ${res.audit.url} (SEO score ${res.audit.score}/100)`);
      return res.audit;
    },
    [pushToast, searchEngine]
  );

  const handleAuditSeoUrl = useCallback(
    async (rawUrl: string) => {
      try {
        await handleInspectSeoUrl(rawUrl, true);
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Unable to audit URL');
      }
    },
    [handleInspectSeoUrl, pushToast]
  );

  const handleCheckSearchRank = useCallback(
    async (payload: {
      url: string;
      queries: string[];
      engine: SearchEngineOption;
    }): Promise<SearchRankCheckItem[]> => {
      try {
        const res = await api.checkSearchRank(payload);
        const foundCount = res.results.filter((r) => r.found).length;
        pushToast(
          'success',
          `Checked ${res.results.length} ${res.results.length === 1 ? 'query' : 'queries'} — matched on ${foundCount}`
        );
        return res.results;
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Unable to check SERP position');
        return [];
      }
    },
    [pushToast]
  );

  const handleBoostSearchTraffic = useCallback(
    async (payload: {
      queries: string[];
      targetUrl: string;
      engine: SearchEngineOption;
      deviceCount: number;
      autoBrowse: boolean;
    }) => {
      const targetUrl = normalizeDirectUrl(payload.targetUrl);
      const count = Math.max(1, Math.min(200, Math.round(payload.deviceCount || 1)));
      const queries = payload.queries.map((q) => q.trim()).filter(Boolean).slice(0, 8);
      if (!targetUrl || queries.length === 0) return;

      let targetHost = '';
      try {
        targetHost = new URL(targetUrl).hostname.toLowerCase().replace(/^www\./, '');
      } catch {
        targetHost = '';
      }

      let matchedEngineHint: string | undefined;
      try {
        const resolvedList = await Promise.allSettled(
          queries.map((q) => api.resolveWebsite(q, payload.engine))
        );
        const perQueryDevices = Math.max(1, Math.ceil(count / queries.length));
        await Promise.allSettled(
          queries.map(async (q, idx) => {
            const settled = resolvedList[idx];
            let pos = 1;
            if (settled?.status === 'fulfilled') {
              if (!matchedEngineHint) matchedEngineHint = settled.value.matchedEngine;
              const match = settled.value.results.find((cand) => {
                try {
                  const h = new URL(cand.url).hostname.toLowerCase().replace(/^www\./, '');
                  return (
                    targetHost &&
                    (h === targetHost || h.endsWith(`.${targetHost}`) || targetHost.endsWith(`.${h}`))
                  );
                } catch {
                  return false;
                }
              });
              if (match?.position) {
                pos = match.position;
              } else if (settled.value.results[0]?.position) {
                pos = settled.value.results[0].position;
              }
            }
            await api.recordSearchClick({
              query: q,
              url: targetUrl,
              position: pos,
              deviceCount: perQueryDevices,
            });
          })
        );

        const attribution = buildOrganicSearchAttribution(payload.engine, matchedEngineHint);
        setGlobalUrl(targetUrl);

        let finalDevices: DeviceSession[] = [];
        let finalTotalCount = 0;
        if (fleetCountsRef.current.total === 0 && devicesRef.current.length === 0) {
          if (count === 1) {
            const created = await api.addEmulated({
              platform: 'ios',
              model:
                models.find((m) => m.platform === 'ios' && m.model === 'iPhone 15')?.model ||
                'iPhone 15',
              url: targetUrl,
              attribution,
            });
            finalDevices = [created.device];
            finalTotalCount = 1;
          } else {
            const created = await api.addEmulatedBatch({
              count,
              platform: 'ios',
              mixModels: true,
              url: targetUrl,
              attribution,
            });
            finalDevices = created.devices;
            finalTotalCount = created.totalDevices ?? created.devices.length;
          }
          setFleetCounts({
            total: finalTotalCount,
            ios: finalTotalCount,
            android: 0,
          });
        } else {
          const navRes = await api.navigateAll(targetUrl, attribution);
          finalDevices = navRes.devices;
          finalTotalCount = navRes.totalDevices ?? Math.max(fleetCountsRef.current.total, navRes.devices.length);
          if (count > finalTotalCount) {
            const extraNeeded = count - finalTotalCount;
            const added = await api.addEmulatedBatch({
              count: extraNeeded,
              platform: 'android',
              mixModels: true,
              url: targetUrl,
              attribution,
            });
            finalTotalCount = added.totalDevices ?? finalTotalCount + extraNeeded;
            if (finalDevices.length < 200) {
              finalDevices = [...finalDevices, ...added.devices];
            }
            setFleetCounts((prev) => ({
              total: finalTotalCount,
              ios: prev.ios,
              android: prev.android + extraNeeded,
            }));
          }
        }

        invalidateWindowCache();
        for (const d of finalDevices) {
          initialHomeDeviceIdsRef.current.delete(d.id);
          initialBrowserDeviceIdsRef.current.add(d.id);
        }
        setDevices(finalDevices);
        if (payload.autoBrowse) {
          startAutoBrowseForDevices(finalDevices, finalTotalCount);
        }
        pushToast(
          'success',
          `Sent ${queries.length} organic search ${queries.length === 1 ? 'query' : 'queries'} to ${finalTotalCount.toLocaleString()} ${finalTotalCount === 1 ? 'device' : 'devices'}`
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Unable to dispatch search boost');
      }
    },
    [models, pushToast, startAutoBrowseForDevices, invalidateWindowCache]
  );

  const handleResetSearchMetrics = useCallback(async () => {
    try {
      await api.resetSearchPerformance();
      pushToast('info', 'Reset search performance metrics');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Unable to reset search metrics');
    }
  }, [pushToast]);

  const handleDeviceInput = useCallback(
    async (
      id: string,
      payload: { type: 'scroll' | 'back'; dx?: number; dy?: number; standby?: boolean }
    ) => {
      try {
        const storageSnapshot =
          payload.type === 'back' ? latestFrameStorageRef.current.get(id) : undefined;
        const res = await api.sendInput(
          id,
          storageSnapshot ? { ...payload, storageState: storageSnapshot } : payload
        );
        if (res?.device) {
          setDevices((prev) => prev.map((d) => (d.id === id ? res.device : d)));
        }
      } catch {
        // ignore input forwarding error
      }
    },
    []
  );

  const handleScrapeAll = async (spec: ScrapeSpec) => {
    setIsScraping(true);
    try {
      const res = await api.scrapeAll(spec);
      setScrapeResults(res.results);
      pushToast('success', `Scraped ${res.results.length} devices`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Scrape failed');
    } finally {
      setIsScraping(false);
    }
  };

  const handleToggleAiBrowse = () => {
    if (aiActive) {
      aiActiveRef.current = false;
      setAiActive(false);
      setServerAutoBrowseIds(new Set());
      setStopAiNonce((n) => n + 1);
      void api.aiStop().catch(() => {});
      pushToast('info', 'Stopped auto browsing');
      return;
    }
    if (fleetCounts.total === 0 && devices.length === 0) {
      pushToast('error', 'Launch at least one phone first');
      return;
    }
    if (!startAutoBrowseForDevices(devices, fleetCounts.total)) {
      pushToast('error', 'Launch at least one emulated phone to start Auto Browse');
    }
  };

  const handleAiError = useCallback(
    (message: string) => {
      if (!aiActiveRef.current) return;
      aiActiveRef.current = false;
      setAiActive(false);
      void api.aiStop().catch(() => {});
      pushToast('error', message);
    },
    [pushToast]
  );

  useEffect(() => {
    if (fleetCounts.total === 0 && devices.length === 0 && aiActive) {
      aiActiveRef.current = false;
      setAiActive(false);
    }
  }, [fleetCounts.total, devices.length, aiActive]);

  const handleSavePreset = (name: string) => {
    if (devices.length === 0) {
      pushToast('error', 'Launch at least one phone before saving a preset');
      return;
    }
    const sample = devices.slice(0, 200);
    const preset: SessionPreset = {
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      createdAt: Date.now(),
      globalUrl,
      platformFilter,
      scaleMode,
      devices: sample.map((d) => ({
        platform: d.platform,
        model: d.model,
        kind: d.kind,
        url: d.current_url,
        loadMode: d.loadMode === 'direct' ? 'direct' : 'proxy',
        ...(d.wda_base ? { wdaBase: d.wda_base } : {}),
        ...(d.group ? { group: d.group } : {}),
        ...(d.tags && d.tags.length > 0 ? { tags: d.tags } : {}),
      })),
    };
    setPresets((prev) => {
      const next = [preset, ...prev];
      saveSessionPresets(next);
      return next;
    });
    void api.savePreset(preset).catch(() => {});
    pushToast(
      'success',
      fleetCounts.total > sample.length
        ? `Saved preset "${preset.name}" (first ${sample.length} of ${fleetCounts.total.toLocaleString()} devices)`
        : `Saved preset "${preset.name}" (${preset.devices.length} devices)`
    );
  };

  const handleImportPreset = (preset: SessionPreset) => {
    setPresets((prev) => {
      const next = [preset, ...prev.filter((p) => p.id !== preset.id)];
      saveSessionPresets(next);
      return next;
    });
    void api.savePreset(preset).catch(() => {});
    pushToast('success', `Imported preset "${preset.name}" (${preset.devices.length} devices)`);
  };

  const handleDeletePreset = (id: string) => {
    setPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveSessionPresets(next);
      return next;
    });
    void api.deletePreset(id).catch(() => {});
    pushToast('info', 'Removed preset');
  };

  const handleRestorePreset = async (preset: SessionPreset) => {
    if (aiActive) {
      setAiActive(false);
      void api.aiStop().catch(() => {});
    }
    setFocusedDeviceId(null);
    setManualWakeIds([]);

    await api.clearSessions().catch(() => {});

    const emulatedItems = preset.devices.filter((d) => d.kind === 'emulated');
    const realItems = preset.devices.filter((d) => d.kind !== 'emulated');

    const restoredDevices: DeviceSession[] = [];
    let failedCount = 0;

    if (emulatedItems.length > 0) {
      try {
        const batchRes = await api.addEmulatedBatch({
          devices: emulatedItems.map((item) => ({
            platform: item.platform,
            model: item.model,
            url: normalizeDirectUrl(item.url) || 'https://example.com',
            loadMode: item.loadMode === 'direct' ? 'direct' : 'proxy',
          })),
        });
        restoredDevices.push(...batchRes.devices);
      } catch {
        failedCount += emulatedItems.length;
      }
    }

    if (realItems.length > 0) {
      const results = await Promise.allSettled(
        realItems.map(async (item) => {
          const normalized = normalizeDirectUrl(item.url) || 'https://example.com';
          if (item.platform === 'android') {
            const res = await api.addAndroidReal({
              url: normalized,
              adb_bridge: item.wdaBase || 'http://127.0.0.1:5037',
              model: item.model,
            });
            return res.device;
          }
          const res = await api.addIosReal({
            wda_base: item.wdaBase || 'http://127.0.0.1:8100',
            model: item.model,
            url: normalized,
          });
          return res.device;
        })
      );

      for (const r of results) {
        if (r.status === 'fulfilled') {
          restoredDevices.push(r.value);
        } else {
          failedCount += 1;
        }
      }
    }

    invalidateWindowCache();
    setFleetCounts({
      total: restoredDevices.length,
      ios: restoredDevices.filter((d) => d.platform === 'ios').length,
      android: restoredDevices.filter((d) => d.platform === 'android').length,
    });
    setDevices(restoredDevices);
    if (preset.globalUrl) setGlobalUrl(preset.globalUrl);
    if (preset.platformFilter) setPlatformFilter(preset.platformFilter);
    if (preset.scaleMode) setScaleMode(preset.scaleMode);
    setActiveSection('devices');
    sweepDirRef.current = 1;
    sweepHoldUntilRef.current = 0;
    sweepPausedUntilRef.current = 0;
    window.scrollTo({ top: 0, behavior: 'auto' });

    if (restoredDevices.length === 0 && failedCount > 0) {
      pushToast('error', `Failed to restore "${preset.name}"`);
    } else if (failedCount > 0) {
      pushToast(
        'info',
        `Restored ${restoredDevices.length} of ${preset.devices.length} devices from "${preset.name}"`
      );
    } else {
      pushToast(
        'success',
        `Restored "${preset.name}" (${restoredDevices.length} ${restoredDevices.length === 1 ? 'device' : 'devices'})`
      );
    }
  };

  const presenceByUrl = useMemo(() => {
    const map = new Map<string, NonNullable<RealtimeSnapshot['byUrl']>[number]>();
    if (realtime?.byUrl) {
      for (const item of realtime.byUrl) {
        map.set(item.url, item);
      }
    }
    return map;
  }, [realtime]);

  const liveSessionById = useMemo(() => {
    const map = new Map<string, NonNullable<RealtimeSnapshot['activeSessions']>[number]>();
    if (realtime?.activeSessions) {
      for (const item of realtime.activeSessions) {
        map.set(item.id, item);
      }
    }
    return map;
  }, [realtime]);

  const availableGroups = useMemo(() => {
    const groups = new Set<string>();
    for (const d of devices) {
      if (d.group) groups.add(d.group);
    }
    return Array.from(groups).sort((a, b) => a.localeCompare(b));
  }, [devices]);

  const hasLocalDeviceFilter =
    Boolean(deviceSearch.trim()) || groupFilter !== 'all' || pinnedOnly;

  const visibleDevices = useMemo(() => {
    const needle = deviceSearch.trim().toLowerCase();
    const filtered = devices.filter((d) => {
      if (focusedDeviceId) return d.id === focusedDeviceId;
      if (platformFilter !== 'all' && d.platform !== platformFilter) return false;
      if (groupFilter !== 'all' && (d.group || '') !== groupFilter) return false;
      if (pinnedOnly && !d.pinned) return false;
      if (needle) {
        const match =
          d.name.toLowerCase().includes(needle) ||
          d.model.toLowerCase().includes(needle) ||
          d.current_url.toLowerCase().includes(needle) ||
          (d.group || '').toLowerCase().includes(needle) ||
          (d.locale || '').toLowerCase().includes(needle) ||
          (d.tags || []).some((t) => t.toLowerCase().includes(needle));
        if (!match) return false;
      }
      return true;
    });

    if (sortBy === 'newest' && !hasLocalDeviceFilter) return filtered;
    const sorted = [...filtered];
    sorted.sort((a, b) => {
      if (sortBy === 'pinned') {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      if (sortBy === 'activeTime') {
        return (b.totalBrowseMs || 0) - (a.totalBrowseMs || 0);
      }
      return b.createdAt - a.createdAt;
    });
    return sorted;
  }, [
    devices,
    focusedDeviceId,
    platformFilter,
    groupFilter,
    pinnedOnly,
    deviceSearch,
    sortBy,
    hasLocalDeviceFilter,
  ]);

  const visibleTotalCount =
    focusedDeviceId || hasLocalDeviceFilter
      ? visibleDevices.length
      : platformFilter === 'ios'
        ? Math.max(fleetCounts.ios, fleetCounts.total <= VIRTUAL_THRESHOLD ? visibleDevices.length : 0)
        : platformFilter === 'android'
          ? Math.max(fleetCounts.android, fleetCounts.total <= VIRTUAL_THRESHOLD ? visibleDevices.length : 0)
          : Math.max(fleetCounts.total, visibleDevices.length);

  const isVirtualized = visibleTotalCount > VIRTUAL_THRESHOLD && !focusedDeviceId && !hasLocalDeviceFilter;

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const gridMetrics = useMemo(() => {
    let cols = 1;
    let rowHeight = 560;
    let rowGap = 24;
    if (layoutMode === 'list') {
      cols = 1;
      rowHeight = 166;
      rowGap = 14;
    } else if (scaleMode === 'actual') {
      cols = viewportWidth >= 1280 ? 3 : viewportWidth >= 1024 ? 2 : 1;
      rowHeight = 820;
      rowGap = 24;
    } else {
      cols = viewportWidth >= 1024 ? 3 : viewportWidth >= 640 ? 2 : 1;
      rowHeight = 560;
      rowGap = 24;
    }
    const rowStride = rowHeight + rowGap;
    return { cols, rowHeight, rowGap, rowStride };
  }, [layoutMode, scaleMode, viewportWidth]);

  // Compute virtual viewport window on scroll/resize cleanly for up to 100,000+ phones
  useEffect(() => {
    if (!isVirtualized || activeSection !== 'devices') {
      return;
    }

    let rafId = 0;
    const recompute = () => {
      rafId = 0;
      const { cols, rowGap, rowStride } = gridMetrics;
      const totalRows = Math.max(1, Math.ceil(visibleTotalCount / cols));
      const naturalTotalPx = Math.max(rowStride, totalRows * rowStride - rowGap);
      const containerHeight = Math.min(MAX_VIRTUAL_CONTAINER_PX, naturalTotalPx);
      const winH = window.innerHeight || 800;
      const maxRelScroll = Math.max(1, containerHeight - winH);
      const totalScrollableVirtualPx = Math.max(0, naturalTotalPx - winH);
      const compressionRatio = maxRelScroll > 0 ? Math.max(1, totalScrollableVirtualPx / maxRelScroll) : 1;

      const el = virtualGridOuterRef.current;
      const gridTopDocY = el ? el.getBoundingClientRect().top + window.scrollY : 160;
      const relScrollY = Math.max(0, window.scrollY - gridTopDocY);
      const scrollFraction = Math.min(1, relScrollY / maxRelScroll);
      const virtualOffsetY = scrollFraction * totalScrollableVirtualPx;

      const overscan = 1;
      const firstRow = Math.max(0, Math.floor(virtualOffsetY / rowStride));
      const startRow = Math.max(0, firstRow - overscan);
      const viewportRows = Math.max(2, Math.ceil(winH / rowStride) + 1 + overscan * 2);
      const endRow = Math.min(totalRows, startRow + viewportRows);

      const startIndex = startRow * cols;
      const endIndex = Math.min(visibleTotalCount, endRow * cols);
      const subRowPx = virtualOffsetY - startRow * rowStride;
      const innerTop = Math.max(0, Math.min(Math.max(0, containerHeight - rowStride), relScrollY - subRowPx));

      setWindowRange((prev) => {
        if (
          prev.startIndex === startIndex &&
          prev.endIndex === endIndex &&
          Math.abs(prev.innerTop - innerTop) < 1 &&
          prev.containerHeight === containerHeight &&
          prev.cols === cols &&
          prev.rowStride === rowStride
        ) {
          return prev;
        }
        return {
          startIndex,
          endIndex,
          innerTop,
          containerHeight,
          compressionRatio,
          cols,
          rowStride,
          totalScrollableVirtualPx,
          maxRelScroll,
        };
      });
    };

    const schedule = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(recompute);
    };

    recompute();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [isVirtualized, activeSection, visibleTotalCount, gridMetrics]);

  // Fetch and cache windowed 48-device pages on demand as the user or Auto-scroll moves across 50,000+ devices
  const [windowDevices, setWindowDevices] = useState<DeviceSession[]>([]);
  const [windowLoading, setWindowLoading] = useState(false);

  useEffect(() => {
    if (!isVirtualized || activeSection !== 'devices') {
      return;
    }

    let cancelled = false;
    const chunkA = Math.floor(windowRange.startIndex / WINDOW_PAGE_SIZE) * WINDOW_PAGE_SIZE;
    const chunkB =
      windowRange.endIndex > chunkA + WINDOW_PAGE_SIZE ? chunkA + WINDOW_PAGE_SIZE : null;

    const loadChunk = (offset: number): Promise<DeviceSession[]> => {
      const key = `${platformFilter}:${offset}`;
      const cached = windowCacheRef.current.get(key);
      if (cached) return Promise.resolve(cached);
      const existing = windowInFlightRef.current.get(key);
      if (existing) return existing;

      const p = api
        .getSessions({ offset, limit: WINDOW_PAGE_SIZE, platform: platformFilter })
        .then((res) => {
          const list = res.devices || [];
          if (windowCacheRef.current.size >= 24) {
            const oldestKey = windowCacheRef.current.keys().next().value;
            if (oldestKey) windowCacheRef.current.delete(oldestKey);
          }
          windowCacheRef.current.set(key, list);
          windowInFlightRef.current.delete(key);
          return list;
        })
        .catch((err) => {
          windowInFlightRef.current.delete(key);
          throw err;
        });

      windowInFlightRef.current.set(key, p);
      return p;
    };

    const assembleFromCache = (): DeviceSession[] | null => {
      const listA = windowCacheRef.current.get(`${platformFilter}:${chunkA}`);
      if (!listA) return null;
      const listB =
        chunkB !== null ? windowCacheRef.current.get(`${platformFilter}:${chunkB}`) : undefined;
      if (chunkB !== null && !listB) return null;

      const result: DeviceSession[] = [];
      for (let idx = windowRange.startIndex; idx < windowRange.endIndex; idx++) {
        if (idx < chunkA + WINDOW_PAGE_SIZE) {
          const item = listA[idx - chunkA];
          if (item) result.push(item);
        } else if (listB) {
          const item = listB[idx - (chunkA + WINDOW_PAGE_SIZE)];
          if (item) result.push(item);
        }
      }
      return result;
    };

    const immediate = assembleFromCache();
    if (immediate) {
      setWindowDevices(immediate);
      setWindowLoading(false);
      // Prefetch adjacent chunks in both directions so top-to-bottom and back-to-top scroll stays instant
      const nextChunk = chunkA + WINDOW_PAGE_SIZE;
      if (nextChunk < visibleTotalCount && !windowCacheRef.current.has(`${platformFilter}:${nextChunk}`)) {
        void loadChunk(nextChunk).catch(() => {});
      }
      const prevChunk = chunkA - WINDOW_PAGE_SIZE;
      if (prevChunk >= 0 && !windowCacheRef.current.has(`${platformFilter}:${prevChunk}`)) {
        void loadChunk(prevChunk).catch(() => {});
      }
      return;
    }

    setWindowLoading(true);
    const promises: Array<Promise<DeviceSession[]>> = [loadChunk(chunkA)];
    if (chunkB !== null && chunkB < visibleTotalCount) {
      promises.push(loadChunk(chunkB));
    }

    void Promise.all(promises)
      .then(() => {
        if (cancelled) return;
        const ready = assembleFromCache();
        if (ready) {
          setWindowDevices(ready);
        }
        setWindowLoading(false);
      })
      .catch(() => {
        if (!cancelled) setWindowLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isVirtualized,
    activeSection,
    platformFilter,
    windowRange.startIndex,
    windowRange.endIndex,
    visibleTotalCount,
    windowCacheVersion,
  ]);

  const renderedDevices = useMemo(
    () => (isVirtualized ? windowDevices : visibleDevices),
    [isVirtualized, windowDevices, visibleDevices]
  );

  const jumpToDeviceIndex = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(Math.max(0, visibleTotalCount - 1), Math.floor(targetIdx)));
      setJumpInputValue(String(clamped + 1));
      if (!isVirtualized) {
        const target = visibleDevices[clamped];
        const cardEl = target ? cardElsRef.current.get(target.id) : null;
        if (cardEl) {
          cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
        return;
      }
      const { cols, rowStride } = gridMetrics;
      const targetRow = Math.floor(clamped / cols);
      const targetVirtualY = targetRow * rowStride;
      const frac =
        windowRange.totalScrollableVirtualPx > 0
          ? Math.min(1, targetVirtualY / windowRange.totalScrollableVirtualPx)
          : 0;
      const el = virtualGridOuterRef.current;
      const gridTopDocY = el ? el.getBoundingClientRect().top + window.scrollY : 160;
      const targetScrollY = gridTopDocY + frac * windowRange.maxRelScroll;
      window.scrollTo({ top: Math.round(targetScrollY), behavior: 'instant' as ScrollBehavior });
    },
    [
      isVirtualized,
      visibleDevices,
      visibleTotalCount,
      gridMetrics,
      windowRange.totalScrollableVirtualPx,
      windowRange.maxRelScroll,
    ]
  );

  // Smooth continuous top-to-bottom and back-to-top sweep across all opened devices
  const sweepDirRef = useRef<1 | -1>(1);
  const sweepPausedUntilRef = useRef<number>(0);
  const sweepHoldUntilRef = useRef<number>(0);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (
      !autoSweep ||
      prefersReducedMotion ||
      activeSection !== 'devices' ||
      visibleTotalCount === 0 ||
      Boolean(focusedDeviceId) ||
      Boolean(inspectedDeviceId) ||
      commandPaletteOpen ||
      confirmState.open ||
      isAddOpen ||
      isPresetsOpen ||
      Boolean(snapshotDevice)
    ) {
      return;
    }

    const prevScrollBehavior = document.documentElement.style.scrollBehavior;
    document.documentElement.style.scrollBehavior = 'auto';

    let rafId = 0;
    let lastTs: number | null = null;
    let exactY = window.scrollY;
    let lastProgrammaticY = Math.round(window.scrollY);

    const pauseBriefly = () => {
      sweepPausedUntilRef.current = Date.now() + 3200;
      exactY = window.scrollY;
      lastProgrammaticY = Math.round(window.scrollY);
    };

    const onPointerDown = (e: PointerEvent) => {
      const clientW = document.documentElement.clientWidth;
      const target = e.target instanceof Element ? e.target : null;
      const nearScrollbar =
        e.clientX >= clientW - 28 || e.clientY >= window.innerHeight - 28;
      const onInteractiveControl = Boolean(
        target?.closest('select, input, textarea, button, a, label')
      );
      if (nearScrollbar || onInteractiveControl) {
        pauseBriefly();
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest('select, input, textarea')) {
        pauseBriefly();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'PageUp' ||
        e.key === 'PageDown' ||
        e.key === 'Home' ||
        e.key === 'End' ||
        e.key === ' '
      ) {
        pauseBriefly();
      }
    };

    window.addEventListener('wheel', pauseBriefly, { passive: true });
    window.addEventListener('touchstart', pauseBriefly, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('focusin', onFocusIn, { passive: true });
    window.addEventListener('keydown', onKeyDown, { passive: true });

    const step = (ts: number) => {
      const now = Date.now();
      if (lastTs === null) {
        lastTs = ts;
        exactY = window.scrollY;
        lastProgrammaticY = Math.round(window.scrollY);
      }
      const dtSec = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      const activeTag = document.activeElement?.tagName;
      const isEditingInput =
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'SELECT' ||
        Boolean((document.activeElement as HTMLElement | null)?.isContentEditable);

      if (Math.abs(window.scrollY - lastProgrammaticY) > 4) {
        sweepPausedUntilRef.current = now + 2800;
        exactY = window.scrollY;
        lastProgrammaticY = Math.round(window.scrollY);
      } else if (
        document.visibilityState === 'visible' &&
        !isEditingInput &&
        now >= sweepPausedUntilRef.current &&
        now >= sweepHoldUntilRef.current
      ) {
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight - window.innerHeight
        );
        if (maxScroll > 12) {
          const speedPxPerSec =
            maxScroll <= 8000
              ? 58
              : maxScroll / Math.min(80, Math.max(24, maxScroll / 900));
          exactY += sweepDirRef.current * speedPxPerSec * dtSec;

          if (exactY >= maxScroll) {
            exactY = maxScroll;
            sweepDirRef.current = -1;
            sweepHoldUntilRef.current = now + 1200;
          } else if (exactY <= 0) {
            exactY = 0;
            sweepDirRef.current = 1;
            sweepHoldUntilRef.current = now + 1200;
          }

          const targetTop = Math.round(exactY);
          lastProgrammaticY = targetTop;
          window.scrollTo({ top: targetTop, behavior: 'auto' });
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('wheel', pauseBriefly);
      window.removeEventListener('touchstart', pauseBriefly);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('keydown', onKeyDown);
      document.documentElement.style.scrollBehavior = prevScrollBehavior;
    };
  }, [
    autoSweep,
    activeSection,
    visibleTotalCount,
    focusedDeviceId,
    inspectedDeviceId,
    commandPaletteOpen,
    confirmState.open,
    isAddOpen,
    isPresetsOpen,
    snapshotDevice,
  ]);

  // Budget live iframe instances dynamically (prioritizing focused + on-screen cards)
  // so 50,000+ concurrent devices remain fast and never exhaust browser tab memory.
  const activeFrameIds = useMemo(() => {
    const active = new Set<string>();
    if (isVirtualized) {
      if (focusedDeviceId) active.add(focusedDeviceId);
      const sliceIds = new Set(renderedDevices.map((d) => d.id));
      for (const id of manualWakeIds) {
        if (active.size >= liveFrameBudget) break;
        if (sliceIds.has(id)) active.add(id);
      }
      for (const d of renderedDevices) {
        if (active.size >= liveFrameBudget) break;
        if (inViewIds.has(d.id)) active.add(d.id);
      }
      if (active.size < liveFrameBudget) {
        for (const d of renderedDevices) {
          if (active.size >= liveFrameBudget) break;
          active.add(d.id);
        }
      }
      return active;
    }

    if (visibleDevices.length <= liveFrameBudget) {
      for (const d of visibleDevices) active.add(d.id);
      return active;
    }
    const visibleSet = new Set(visibleDevices.map((d) => d.id));
    if (focusedDeviceId && visibleSet.has(focusedDeviceId)) {
      active.add(focusedDeviceId);
    }
    for (const id of manualWakeIds) {
      if (active.size >= liveFrameBudget) break;
      if (visibleSet.has(id)) active.add(id);
    }
    for (const d of visibleDevices) {
      if (active.size >= liveFrameBudget) break;
      if (inViewIds.has(d.id)) active.add(d.id);
    }
    if (active.size === 0) {
      for (const d of visibleDevices.slice(0, liveFrameBudget)) {
        active.add(d.id);
      }
    }
    return active;
  }, [
    isVirtualized,
    renderedDevices,
    visibleDevices,
    focusedDeviceId,
    manualWakeIds,
    inViewIds,
    liveFrameBudget,
  ]);

  const inspectedDevice = useMemo(
    () => devices.find((d) => d.id === inspectedDeviceId) || null,
    [devices, inspectedDeviceId]
  );

  const effectiveDeviceCount = Math.max(fleetCounts.total, devices.length);

  const panelFallback = (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 space-y-3 animate-pulse">
        <div className="h-5 w-48 bg-neutral-200 dark:bg-neutral-800 rounded" />
        <div className="h-32 w-full bg-neutral-100 dark:bg-neutral-900 rounded-xl" />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col pb-16 md:pb-0 bg-neutral-50 dark:bg-[#0b0e14] text-neutral-900 dark:text-neutral-100">
      <Header
        activeSection={activeSection}
        onNavigate={handleNavigateSection}
        onAddPhone={() => setIsAddOpen(true)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        highContrast={highContrast}
        onToggleHighContrast={toggleHighContrast}
      />

      {/* Keep devices workspace mounted across tabs so live viewports stay active and timed */}
      <div className={activeSection === 'devices' ? 'flex-1 flex flex-col' : 'hidden'}>
        <WorkspaceToolbar
          globalUrl={globalUrl}
          onGlobalUrlChange={setGlobalUrl}
          urlInputMode={urlInputMode}
          onUrlInputModeChange={handleUrlInputModeChange}
          onOpenAll={handleOpenAll}
          searchEngine={searchEngine}
          onSearchEngineChange={setSearchEngine}
          isResolving={isResolvingUrl}
          lastSearchResult={lastSearchResult}
          onSelectSearchCandidate={handleSelectSearchCandidate}
          onDismissSearchResult={() => setLastSearchResult(null)}
          platformFilter={platformFilter}
          onPlatformFilterChange={(f) => {
            setPlatformFilter(f);
            setFocusedDeviceId(null);
          }}
          scaleMode={scaleMode}
          onScaleModeChange={setScaleMode}
          layoutMode={layoutMode}
          onLayoutModeChange={handleLayoutModeChange}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          deviceCount={effectiveDeviceCount}
          liveFrameCount={activeFrameIds.size}
          onClearAll={handleRequestClearAll}
          realtime={realtime}
          sseConnected={sseConnected}
          aiActive={aiActive}
          aiInstruction={aiInstruction}
          onAiInstructionChange={setAiInstruction}
          onToggleAiBrowse={handleToggleAiBrowse}
          onOpenAnalytics={() => handleNavigateSection('analytics')}
          onOpenBridge={() => handleNavigateSection('setup')}
          presetCount={presets.length}
          onOpenPresets={() => setIsPresetsOpen(true)}
          workspaceOsMode={
            workspaceOsView?.mode === 'browser'
              ? 'browser'
              : workspaceOsView?.mode === 'home'
                ? 'home'
                : null
          }
          onSetWorkspaceOsMode={(mode) => setWorkspaceOsView({ mode, nonce: Date.now() })}
          autoSweep={autoSweep}
          onToggleAutoSweep={handleToggleAutoSweep}
          deviceSearch={deviceSearch}
          onDeviceSearchChange={setDeviceSearch}
          groupFilter={groupFilter}
          onGroupFilterChange={setGroupFilter}
          availableGroups={availableGroups}
          sortBy={sortBy}
          onSortByChange={setSortBy}
          pinnedOnly={pinnedOnly}
          onTogglePinnedOnly={() => setPinnedOnly((p) => !p)}
          selectedCount={selectedIds.size}
          visibleCount={visibleDevices.length}
          onSelectAllVisible={() => setSelectedIds(new Set(visibleDevices.map((d) => d.id)))}
          onClearSelection={() => setSelectedIds(new Set())}
          onBulkAction={(action, value) => void handleBulkAction(action, value)}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          onUndo={() => void undoLast()}
          onRedo={() => void redoLast()}
        />

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {isStaticMode() && (
            <div
              role="note"
              className="mb-6 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 p-3 text-sm text-blue-900 dark:text-blue-200"
            >
              Running in browser-only mode. Some sites (for example ones that send X-Frame-Options)
              refuse to open inside a phone frame and stay blank. Use the blue &ldquo;Open in phone
              window&rdquo; button (or ↗) to open them in a phone-sized window instead.
            </div>
          )}
          {workspaceError && (
            <div
              role="alert"
              className="mb-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-800 dark:text-red-200"
            >
              <p className="font-semibold">Unable to connect to the PhoneFarm backend</p>
              <p className="mt-1">
                {workspaceError}. Check that the server is running and configure its URL in Bridge
                settings.
              </p>
              <div className="mt-3 flex gap-3">
                <button
                  type="button"
                  onClick={() => handleNavigateSection('setup')}
                  className="underline font-medium"
                >
                  Bridge settings
                </button>
                <button
                  type="button"
                  onClick={() => void loadWorkspace()}
                  className="underline font-medium"
                >
                  Retry
                </button>
              </div>
            </div>
          )}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 h-[520px] animate-pulse"
                />
              ))}
            </div>
          ) : workspaceError ? null : visibleTotalCount === 0 ? (
            <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 sm:p-12 text-center max-w-xl mx-auto my-8 shadow-xs">
              <div className="w-12 h-12 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center mx-auto mb-4 text-neutral-500 dark:text-neutral-400">
                <Smartphone className="w-6 h-6" />
              </div>
              <h1 className="font-display text-lg font-semibold text-neutral-900 dark:text-neutral-50">
                {effectiveDeviceCount === 0 ? 'Launch your device workspace' : 'No matching devices'}
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1.5 mb-6 leading-relaxed">
                {effectiveDeviceCount === 0
                  ? 'Start with 3 simulated iOS & Android demo devices (clearly labeled Simulated with seeded metrics), configure a custom fleet, or import a saved JSON preset.'
                  : 'Your current platform, group, or search filter returned no devices.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {effectiveDeviceCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPlatformFilter('all');
                      setGroupFilter('all');
                      setPinnedOnly(false);
                      setDeviceSearch('');
                    }}
                    className="min-h-[44px] px-4 py-2 text-sm font-medium border border-neutral-200 dark:border-neutral-800 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    Reset filters
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={launchingDemo}
                    onClick={() => void handleLaunchDemoDevices()}
                    className="min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors cursor-pointer inline-flex items-center gap-2"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>{launchingDemo ? 'Launching demo fleet…' : 'Launch 3 demo devices'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsPresetsOpen(true)}
                  className="min-h-[44px] px-4 py-2 text-sm font-medium border border-neutral-200 dark:border-neutral-800 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Bookmark className="w-4 h-4" />
                  <span>{presets.length > 0 ? 'Presets' : 'Import a preset'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddOpen(true)}
                  className={`min-h-[44px] px-5 py-2 text-sm font-medium rounded-xl transition-colors cursor-pointer ${
                    effectiveDeviceCount === 0
                      ? 'border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                      : 'text-white bg-blue-600 hover:bg-blue-700'
                  }`}
                >
                  Add phone
                </button>
              </div>
            </div>
          ) : (
            <>
              {isVirtualized && (
                <div className="mb-4 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white/95 dark:bg-[#131720]/95 backdrop-blur-sm px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 sticky top-16 z-20 shadow-xs">
                  <div className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-200 font-medium tabular-nums">
                    <span>
                      Phones #{(windowRange.startIndex + 1).toLocaleString()}–#
                      {Math.min(
                        visibleTotalCount,
                        windowRange.startIndex + Math.max(renderedDevices.length, 1)
                      ).toLocaleString()}{' '}
                      of {visibleTotalCount.toLocaleString()}
                    </span>
                    {windowLoading && (
                      <span className="text-blue-600 dark:text-blue-400">Loading window…</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, visibleTotalCount - 1)}
                      value={Math.min(windowRange.startIndex, Math.max(0, visibleTotalCount - 1))}
                      onChange={(e) => jumpToDeviceIndex(Number(e.target.value) || 0)}
                      aria-label="Scroll across fleet"
                      className="w-32 sm:w-44 accent-blue-600 cursor-pointer"
                    />
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => jumpToDeviceIndex(0)}
                        className="min-h-[30px] px-2 text-[11px] font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        #1
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToDeviceIndex(windowRange.startIndex - 100)}
                        className="min-h-[30px] px-2 text-[11px] font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        -100
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToDeviceIndex(windowRange.startIndex + 100)}
                        className="min-h-[30px] px-2 text-[11px] font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        +100
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToDeviceIndex(visibleTotalCount - 1)}
                        className="min-h-[30px] px-2 text-[11px] font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                      >
                        #{visibleTotalCount.toLocaleString()}
                      </button>
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const parsed = Math.floor(Number(jumpInputValue) || 1);
                        jumpToDeviceIndex(parsed - 1);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="number"
                        min={1}
                        max={visibleTotalCount}
                        value={jumpInputValue}
                        onChange={(e) => setJumpInputValue(e.target.value)}
                        aria-label="Jump to phone number"
                        className="w-20 min-h-[30px] px-2 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100 tabular-nums focus:outline-none focus:border-blue-600"
                      />
                      <button
                        type="submit"
                        className="min-h-[30px] px-2.5 text-[11px] font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors cursor-pointer"
                      >
                        Go
                      </button>
                    </form>
                  </div>
                </div>
              )}

              <div
                ref={virtualGridOuterRef}
                style={
                  isVirtualized && windowRange.containerHeight > 0
                    ? { position: 'relative', height: `${windowRange.containerHeight}px` }
                    : undefined
                }
              >
                <div
                  style={
                    isVirtualized && windowRange.containerHeight > 0
                      ? { position: 'absolute', top: `${windowRange.innerTop}px`, left: 0, right: 0 }
                      : undefined
                  }
                  className={
                    focusedDeviceId
                      ? 'w-full'
                      : layoutMode === 'list'
                        ? 'flex flex-col gap-3.5 max-w-5xl mx-auto'
                        : visibleTotalCount === 1
                          ? 'max-w-[360px] mx-auto'
                          : visibleTotalCount === 2
                            ? 'grid grid-cols-1 sm:grid-cols-2 items-start max-w-3xl mx-auto gap-5 sm:gap-6'
                            : scaleMode === 'actual'
                              ? 'grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 items-start gap-5 sm:gap-6'
                              : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 items-start gap-5 sm:gap-6'
                  }
                >
                  {renderedDevices.map((device) => {
                    const liveSession = liveSessionById.get(device.id);
                    const hasResourceSamples = Boolean(
                      liveSession?.resourceHistory?.length || device.resourceHistory?.length
                    );
                    const fallbackScreen: DeviceOsScreen =
                      defaultBulkOsScreenRef.current === 'home' &&
                      device.current_url === 'https://example.com'
                        ? 'home'
                        : 'browser';
                    return (
                      <div
                        key={device.id}
                        ref={(el) => registerCardRef(device.id, el)}
                        style={
                          !isVirtualized && visibleDevices.length > 12 && !focusedDeviceId
                            ? {
                                contentVisibility: 'auto',
                                containIntrinsicSize:
                                  layoutMode === 'list' ? 'auto 172px' : 'auto 660px',
                              }
                            : undefined
                        }
                        className="w-full"
                      >
                        <PhoneCard
                          device={device}
                          scaleMode={scaleMode}
                          layoutMode={layoutMode}
                          isFocused={focusedDeviceId === device.id}
                          linkPresence={presenceByUrl.get(device.current_url)}
                          liveSession={liveSession}
                          serverNow={
                            hasResourceSamples || (!liveSession && device.kind === 'emulated')
                              ? realtime?.serverNow
                              : undefined
                          }
                          frameActive={activeFrameIds.has(device.id)}
                          highDensity={effectiveDeviceCount >= 40}
                          memoryAction={memoryActions[device.id] ?? null}
                          initialOsScreen={
                            initialHomeDeviceIdsRef.current.has(device.id)
                              ? 'home'
                              : initialBrowserDeviceIdsRef.current.has(device.id)
                                ? 'browser'
                                : device.current_url === 'https://example.com' &&
                                    effectiveDeviceCount <= VIRTUAL_THRESHOLD
                                  ? 'home'
                                  : fallbackScreen
                          }
                          workspaceOsView={workspaceOsView}
                          onWakeFrame={handleWakeFrame}
                          aiActive={aiActive}
                          serverAutoBrowse={serverAutoBrowseIds.has(device.id)}
                          autoScrollDevices={autoSweep}
                          stopAiNonce={stopAiNonce}
                          aiInstruction={aiInstruction}
                          onAiError={handleAiError}
                          onStopDeviceAutoBrowse={handleStopDeviceAutoBrowse}
                          onToggleFocus={handleToggleFocus}
                          onNavigate={handleNavigateDevice}
                          onChangeLoadMode={handleChangeLoadMode}
                          onInput={handleDeviceInput}
                          onHeartbeat={handleHeartbeat}
                          onScreenshot={setSnapshotDevice}
                          onRemove={handleRemoveDevice}
                          isSelected={selectedIds.has(device.id)}
                          onToggleSelect={handleToggleSelect}
                          onInspect={(d) => setInspectedDeviceId(d.id)}
                          onTogglePin={handleTogglePin}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </main>
      </div>

      {activeSection === 'analytics' && (
        <main className="flex-1">
          <Suspense fallback={panelFallback}>
            <AnalyticsPanel
              realtime={realtime}
              sseConnected={sseConnected}
              onOpenAddDevice={() => setIsAddOpen(true)}
              onLaunchDemoDevices={() => void handleLaunchDemoDevices()}
              onRecordLeadEvent={handleRecordLeadEvent}
              onAutoQualifyLeads={handleAutoQualifyLeads}
              onAuditSeoUrl={handleAuditSeoUrl}
              onResetSearchMetrics={handleResetSearchMetrics}
            />
          </Suspense>
        </main>
      )}

      {activeSection === 'search_console' && (
        <main className="flex-1">
          <Suspense fallback={panelFallback}>
            <SearchConsolePanel
              realtime={realtime}
              sseConnected={sseConnected}
              devices={devices}
              defaultUrl={globalUrl}
              onInspectUrl={handleInspectSeoUrl}
              onCheckRank={handleCheckSearchRank}
              onBoostSearchTraffic={handleBoostSearchTraffic}
              onOpenOnDevices={async (url, autoBrowse) => {
                await openAndOptionallyBrowse(
                  url,
                  autoBrowse,
                  undefined,
                  buildOrganicSearchAttribution(searchEngine)
                );
              }}
              onLaunchDemoDevices={() => void handleLaunchDemoDevices()}
              onResetSearchMetrics={handleResetSearchMetrics}
              onGoToDevices={() => handleNavigateSection('devices')}
            />
          </Suspense>
        </main>
      )}

      {activeSection === 'scraper' && (
        <main className="flex-1">
          <Suspense fallback={panelFallback}>
            <ScraperPanel
              deviceCount={effectiveDeviceCount}
              devices={devices}
              results={scrapeResults}
              isScraping={isScraping}
              onScrape={handleScrapeAll}
              onLaunchDemoDevices={() => void handleLaunchDemoDevices()}
              onClearResults={() => setScrapeResults(null)}
            />
          </Suspense>
        </main>
      )}

      {activeSection === 'setup' && (
        <main className="flex-1">
          <Suspense fallback={panelFallback}>
            <BridgePanel
              onEndpointChanged={() => {
                setEndpointVersion((version) => version + 1);
                void loadWorkspace();
              }}
            />
          </Suspense>
        </main>
      )}

      <Suspense fallback={null}>
        {isAddOpen && (
          <AddDeviceSheet
            isOpen={isAddOpen}
            models={models}
            defaultUrl={globalUrl}
            onClose={() => setIsAddOpen(false)}
            onAdd={handleAddDevice}
          />
        )}

        {isPresetsOpen && (
          <PresetsSheet
            isOpen={isPresetsOpen}
            presets={presets}
            currentDevices={devices}
            onClose={() => setIsPresetsOpen(false)}
            onSavePreset={handleSavePreset}
            onImportPreset={handleImportPreset}
            onRestorePreset={handleRestorePreset}
            onDeletePreset={handleDeletePreset}
          />
        )}

        {snapshotDevice && (
          <ScreenshotModal device={snapshotDevice} onClose={() => setSnapshotDevice(null)} />
        )}

        {inspectedDevice && (
          <DeviceDetailDrawer
            device={inspectedDevice}
            liveSummary={liveSessionById.get(inspectedDevice.id)}
            onClose={() => setInspectedDeviceId(null)}
            onPatchDevice={handlePatchDevice}
          />
        )}
      </Suspense>

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        danger={confirmState.danger}
        onConfirm={() => void confirmState.onConfirm()}
        onCancel={() => setConfirmState((prev) => ({ ...prev, open: false }))}
      />

      <Suspense fallback={null}>
        {commandPaletteOpen && (
          <CommandPalette
            open={commandPaletteOpen}
            onClose={() => setCommandPaletteOpen(false)}
            devices={devices}
            onNavigateSection={handleNavigateSection}
            onOpenAddDevice={() => setIsAddOpen(true)}
            onOpenPresets={() => setIsPresetsOpen(true)}
            onLaunchDemo={() => void handleLaunchDemoDevices()}
            onToggleTheme={handleToggleTheme}
            onToggleHighContrast={toggleHighContrast}
            onUndo={() => void undoLast()}
            onRedo={() => void redoLast()}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onFocusDevice={(id) => {
              handleNavigateSection('devices');
              setFocusedDeviceId(id);
            }}
            onInspectDevice={(d) => {
              handleNavigateSection('devices');
              setInspectedDeviceId(d.id);
            }}
            onRequestClearAll={handleRequestClearAll}
          />
        )}
      </Suspense>

      {/* Non-blocking status toasts with Undo action support */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-18 md:bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 pointer-events-none sm:max-w-sm"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto px-3.5 py-2.5 rounded-xl border text-xs font-medium shadow-lg backdrop-blur-md flex items-center justify-between gap-3 ${
                t.type === 'error'
                  ? 'bg-red-50/95 dark:bg-red-950/90 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                  : 'bg-white/95 dark:bg-[#131720]/95 border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-100'
              }`}
            >
              <span className="min-w-0 flex-1">{t.message}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {t.actionLabel && t.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      t.onAction?.();
                      dismissToast(t.id);
                    }}
                    className="px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                  >
                    {t.actionLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  aria-label="Dismiss notification"
                  className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
