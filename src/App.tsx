import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Smartphone } from 'lucide-react';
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
  ToastMessage,
  TrafficAttributionInput,
  WebsiteResolveResponse,
} from './types.ts';
import { api, apiPrefix, isStaticMode, localBackend } from './lib/api.ts';
import { looksLikeUrlOrDomain, normalizeDirectUrl } from './lib/urlInput.ts';
import {
  computeLiveFrameBudget,
  createClientMemoryMonitor,
  readBrowserHeapRatio,
} from './lib/memoryMonitor.ts';
import { extractHeartbeatResourceFields } from './lib/resourceMetrics.ts';
import { loadSessionPresets, saveSessionPresets } from './lib/presets.ts';
import { Header, type ActiveSection } from './components/Header.tsx';
import {
  WorkspaceToolbar,
  type LayoutMode,
  type PlatformFilter,
  type ScaleMode,
  type UrlInputMode,
} from './components/WorkspaceToolbar.tsx';
import { PhoneCard } from './components/PhoneCard.tsx';
import type { DeviceOsScreen } from './components/DeviceOSViewport.tsx';
import { AddDeviceSheet } from './components/AddDeviceSheet.tsx';
import { PresetsSheet } from './components/PresetsSheet.tsx';
import { AnalyticsPanel } from './components/AnalyticsPanel.tsx';
import { SearchConsolePanel } from './components/SearchConsolePanel.tsx';
import { ScraperPanel } from './components/ScraperPanel.tsx';
import { ScreenshotModal } from './components/ScreenshotModal.tsx';
import { BridgePanel } from './components/BridgePanel.tsx';

const MAX_LIVE_FRAMES = 12;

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

  const [realtime, setRealtime] = useState<RealtimeSnapshot | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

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

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.classList.contains('dark');
  });

  const pushToast = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const [modelsRes, sessionsRes, snapshotRes, aiStatusRes] = await Promise.all([
        api.getModels(),
        api.getSessions(),
        api.getRealtimeSnapshot(),
        api.aiStatus().catch(() => ({
          active: false,
          instruction: '',
          startedAt: 0,
          activeDeviceIds: [],
        })),
      ]);
      const loadedDevices = sessionsRes.devices || [];
      setModels(modelsRes.models || []);
      setDevices(loadedDevices);
      setRealtime(snapshotRes);
      if (aiStatusRes.active) {
        aiActiveRef.current = true;
        setAiActive(true);
        if (aiStatusRes.instruction) {
          setAiInstruction(aiStatusRes.instruction);
        }
      }
      setServerAutoBrowseIds(new Set(aiStatusRes.activeDeviceIds || []));
      purgeStaleParentFrameStorage(new Set(loadedDevices.map((d) => d.id)));
      setWorkspaceError(null);
    } catch (err) {
      setWorkspaceError(err instanceof Error ? err.message : 'Failed to load devices');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Resync devices, snapshot, and background AI browsing state immediately when returning to this tab
  useEffect(() => {
    const syncOnReturn = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const [sessionsRes, snapshotRes, aiStatusRes] = await Promise.all([
          api.getSessions(),
          api.getRealtimeSnapshot(),
          api.aiStatus().catch(() => null),
        ]);
        if (sessionsRes?.devices) {
          setDevices(sessionsRes.devices);
        }
        if (snapshotRes) {
          setRealtime(snapshotRes);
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
  }, [endpointVersion]);

  // Reconnect the event stream when the API endpoint changes.
  useEffect(() => {
    if (isStaticMode()) {
      const stop = localBackend.subscribe(setRealtime, () => setSseConnected(true));
      return () => {
        stop();
        setSseConnected(false);
      };
    }
    const clientId = `tab-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
    const url = `${apiPrefix()}/realtime/stream?clientId=${encodeURIComponent(clientId)}`;
    const es = new EventSource(url);

    es.onopen = () => {
      setSseConnected(true);
    };
    es.onmessage = (ev) => {
      try {
        const snapshot = JSON.parse(ev.data) as RealtimeSnapshot;
        setRealtime(snapshot);
      } catch {
        // ignore malformed event
      }
    };
    es.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [endpointVersion]);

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
  // adapts live iframe budget for 1000+ concurrent devices, and triggers server sweeps under pressure.
  const devicesLengthRef = useRef(0);
  devicesLengthRef.current = devices.length;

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
  }, [devices.length]);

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

  // Keep device list URLs & titles in sync with server background browsing updates
  useEffect(() => {
    if (!realtime?.activeSessions || realtime.activeSessions.length === 0) return;
    const byId = new Map(realtime.activeSessions.map((s) => [s.id, s]));
    setDevices((prev) => {
      let changed = false;
      const next = prev.map((d) => {
        const live = byId.get(d.id);
        if (!live) return d;
        const urlChanged = Boolean(live.url) && live.url !== d.current_url;
        const titleChanged = Boolean(live.pageTitle) && live.pageTitle !== d.pageTitle;
        if (!urlChanged && !titleChanged) return d;
        changed = true;
        return {
          ...d,
          ...(urlChanged ? { current_url: live.url } : {}),
          ...(titleChanged ? { pageTitle: live.pageTitle } : {}),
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

  const handleToggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem('phonefarm_theme', next ? 'dark' : 'light');
    } catch {
      // ignore storage errors
    }
  };

  const startAutoBrowseForDevices = useCallback(
    (targetDevices: DeviceSession[]) => {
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
    const qty = payload.kind === 'emulated' ? Math.max(1, Math.min(1200, payload.count ?? 1)) : 1;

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
      if (payload.autoBrowse) {
        setWorkspaceOsView({ mode: 'browser', nonce: Date.now() });
        startAutoBrowseForDevices(nextDevices);
      }
      setPlatformFilter('all');
      setFocusedDeviceId(null);
      setActiveSection('devices');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      pushToast(
        'success',
        payload.autoBrowse
          ? `Launched ${res.devices.length} devices on ${normalized} — browsing started`
          : `Launched ${res.devices.length} devices`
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
        adb_bridge: payload.adbBridge,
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
    if (payload.startOnHome) {
      initialHomeDeviceIdsRef.current.add(res.device.id);
      initialBrowserDeviceIdsRef.current.delete(res.device.id);
    } else {
      initialHomeDeviceIdsRef.current.delete(res.device.id);
      initialBrowserDeviceIdsRef.current.add(res.device.id);
    }
    const nextDevices = [...devicesRef.current, res.device];
    setDevices(nextDevices);
    if (payload.autoBrowse) {
      setWorkspaceOsView({ mode: 'browser', nonce: Date.now() });
      startAutoBrowseForDevices(nextDevices);
    }
    setPlatformFilter('all');
    setFocusedDeviceId(null);
    setActiveSection('devices');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    pushToast(
      'success',
      payload.autoBrowse
        ? `Launched ${res.device.name} on ${normalized} — browsing started`
        : `Launched ${res.device.name}`
    );
  };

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
      setDevices((prev) => {
        const target = prev.find((d) => d.id === id);
        if (target) pushToast('info', `Removed ${target.name}`);
        return prev.filter((d) => d.id !== id);
      });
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
      purgeStaleParentFrameStorage(
        new Set(devicesRef.current.filter((d) => d.id !== id).map((d) => d.id))
      );
      try {
        await api.removeSession(id);
      } catch {
        // ignore if already deleted
      }
    },
    [pushToast]
  );

  const handleClearAll = useCallback(async () => {
    if (aiActiveRef.current || autoBrowseDeviceIdsRef.current.size > 0) {
      aiActiveRef.current = false;
      setAiActive(false);
      setServerAutoBrowseIds(new Set());
      void api.aiStop().catch(() => {});
    }
    setStopAiNonce((n) => n + 1);
    setDevices([]);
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
      pushToast('info', 'Cleared all devices');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to clear devices');
    }
  }, [pushToast]);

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
      if (devicesRef.current.length === 0) {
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
        setDevices(nextDevices);
        if (autoBrowse) {
          startAutoBrowseForDevices(nextDevices);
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
      for (const d of res.devices) {
        initialHomeDeviceIdsRef.current.delete(d.id);
        initialBrowserDeviceIdsRef.current.add(d.id);
      }
      setDevices(res.devices);
      if (autoBrowse) {
        startAutoBrowseForDevices(res.devices);
      }
      pushToast(
        'success',
        label
          ? `${label} — browsing on ${res.devices.length} ${res.devices.length === 1 ? 'device' : 'devices'}`
          : autoBrowse
            ? `Browsing ${targetUrl} on ${res.devices.length} ${res.devices.length === 1 ? 'device' : 'devices'}`
            : `Opened ${targetUrl} on ${res.devices.length} ${res.devices.length === 1 ? 'device' : 'devices'}`
      );
    },
    [models, pushToast, startAutoBrowseForDevices]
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
        if (devicesRef.current.length === 0) {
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
          } else {
            const created = await api.addEmulatedBatch({
              count,
              platform: 'ios',
              mixModels: true,
              url: targetUrl,
              attribution,
            });
            finalDevices = created.devices;
          }
        } else {
          const navRes = await api.navigateAll(targetUrl, attribution);
          finalDevices = navRes.devices;
          if (count > finalDevices.length) {
            const extraNeeded = count - finalDevices.length;
            const added = await api.addEmulatedBatch({
              count: extraNeeded,
              platform: 'android',
              mixModels: true,
              url: targetUrl,
              attribution,
            });
            finalDevices = [...finalDevices, ...added.devices];
          }
        }

        for (const d of finalDevices) {
          initialHomeDeviceIdsRef.current.delete(d.id);
          initialBrowserDeviceIdsRef.current.add(d.id);
        }
        setDevices(finalDevices);
        if (payload.autoBrowse) {
          startAutoBrowseForDevices(finalDevices);
        }
        pushToast(
          'success',
          `Sent ${queries.length} organic search ${queries.length === 1 ? 'query' : 'queries'} to ${finalDevices.length} ${finalDevices.length === 1 ? 'device' : 'devices'}`
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Unable to dispatch search boost');
      }
    },
    [models, pushToast, startAutoBrowseForDevices]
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
        if (payload.type === 'back') {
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
    if (devices.length === 0) {
      pushToast('error', 'Launch at least one phone first');
      return;
    }
    if (!startAutoBrowseForDevices(devices)) {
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
    if (devices.length === 0 && aiActive) {
      aiActiveRef.current = false;
      setAiActive(false);
    }
  }, [devices.length, aiActive]);

  const handleSavePreset = (name: string) => {
    if (devices.length === 0) {
      pushToast('error', 'Launch at least one phone before saving a preset');
      return;
    }
    const preset: SessionPreset = {
      id: `preset-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      createdAt: Date.now(),
      globalUrl,
      platformFilter,
      scaleMode,
      devices: devices.map((d) => ({
        platform: d.platform,
        model: d.model,
        kind: d.kind,
        url: d.current_url,
        loadMode: d.loadMode === 'direct' ? 'direct' : 'proxy',
        ...(d.wda_base ? { wdaBase: d.wda_base } : {}),
      })),
    };
    setPresets((prev) => {
      const next = [preset, ...prev];
      saveSessionPresets(next);
      return next;
    });
    pushToast('success', `Saved preset "${preset.name}" (${preset.devices.length} devices)`);
  };

  const handleDeletePreset = (id: string) => {
    setPresets((prev) => {
      const next = prev.filter((p) => p.id !== id);
      saveSessionPresets(next);
      return next;
    });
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
              adb_bridge: item.wdaBase,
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

    setDevices(restoredDevices);
    if (preset.globalUrl) setGlobalUrl(preset.globalUrl);
    if (preset.platformFilter) setPlatformFilter(preset.platformFilter);
    if (preset.scaleMode) setScaleMode(preset.scaleMode);
    setActiveSection('devices');
    window.scrollTo({ top: 0, behavior: 'smooth' });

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

  const visibleDevices = useMemo(
    () =>
      devices.filter((d) => {
        if (focusedDeviceId) return d.id === focusedDeviceId;
        if (platformFilter === 'all') return true;
        return d.platform === platformFilter;
      }),
    [devices, focusedDeviceId, platformFilter]
  );

  // Smooth slow up-and-down sweep from the first opened phone to the last opened phone
  const sweepDirRef = useRef<1 | -1>(1);
  const sweepPausedUntilRef = useRef<number>(0);
  const sweepHoldUntilRef = useRef<number>(0);

  useEffect(() => {
    if (
      !autoSweep ||
      activeSection !== 'devices' ||
      visibleDevices.length === 0 ||
      Boolean(focusedDeviceId) ||
      isAddOpen ||
      isPresetsOpen ||
      Boolean(snapshotDevice)
    ) {
      return;
    }

    let rafId = 0;
    let lastTs: number | null = null;
    let exactY = window.scrollY;

    const pauseBriefly = () => {
      sweepPausedUntilRef.current = Date.now() + 4500;
      exactY = window.scrollY;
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
    window.addEventListener('keydown', onKeyDown, { passive: true });

    const step = (ts: number) => {
      const now = Date.now();
      if (lastTs === null) {
        lastTs = ts;
        exactY = window.scrollY;
      }
      const dtSec = Math.min(0.1, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      const activeTag = document.activeElement?.tagName;
      const isEditingInput =
        activeTag === 'INPUT' ||
        activeTag === 'TEXTAREA' ||
        activeTag === 'SELECT' ||
        Boolean((document.activeElement as HTMLElement | null)?.isContentEditable);

      if (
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
          if (Math.abs(window.scrollY - exactY) > 18) {
            exactY = window.scrollY;
          }
          const speedPxPerSec = 34;
          exactY += sweepDirRef.current * speedPxPerSec * dtSec;

          if (exactY >= maxScroll) {
            exactY = maxScroll;
            sweepDirRef.current = -1;
            sweepHoldUntilRef.current = now + 1400;
          } else if (exactY <= 0) {
            exactY = 0;
            sweepDirRef.current = 1;
            sweepHoldUntilRef.current = now + 1400;
          }

          window.scrollTo({ top: Math.round(exactY), behavior: 'instant' as ScrollBehavior });
        }
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('wheel', pauseBriefly);
      window.removeEventListener('touchstart', pauseBriefly);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    autoSweep,
    activeSection,
    visibleDevices.length,
    focusedDeviceId,
    isAddOpen,
    isPresetsOpen,
    snapshotDevice,
  ]);

  // Budget live iframe instances dynamically (prioritizing focused + on-screen cards)
  // so 1000+ concurrent devices remain fast and never exhaust browser tab memory.
  const activeFrameIds = useMemo(() => {
    const active = new Set<string>();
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
  }, [visibleDevices, focusedDeviceId, manualWakeIds, inViewIds, liveFrameBudget]);

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 dark:bg-[#0b0e14] text-neutral-900 dark:text-neutral-100">
      <Header
        activeSection={activeSection}
        onNavigate={setActiveSection}
        onAddPhone={() => setIsAddOpen(true)}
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
          deviceCount={devices.length}
          liveFrameCount={activeFrameIds.size}
          onClearAll={handleClearAll}
          realtime={realtime}
          sseConnected={sseConnected}
          aiActive={aiActive}
          aiInstruction={aiInstruction}
          onAiInstructionChange={setAiInstruction}
          onToggleAiBrowse={handleToggleAiBrowse}
          onOpenAnalytics={() => setActiveSection('analytics')}
          onOpenBridge={() => setActiveSection('setup')}
          presetCount={presets.length}
          onOpenPresets={() => setIsPresetsOpen(true)}
          workspaceOsMode={workspaceOsView?.mode === 'browser' ? 'browser' : workspaceOsView?.mode === 'home' ? 'home' : null}
          onSetWorkspaceOsMode={(mode) => setWorkspaceOsView({ mode, nonce: Date.now() })}
          autoSweep={autoSweep}
          onToggleAutoSweep={handleToggleAutoSweep}
        />

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {isStaticMode() && (
            <div role="note" className="mb-6 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 p-3 text-sm text-blue-900 dark:text-blue-200">
              Running in browser-only mode. Some sites (for example ones that send X-Frame-Options) refuse to open inside a phone frame and stay blank. Use the blue "Open in phone window" button (or ↗) to open them in a phone-sized window instead.
            </div>
          )}
          {workspaceError && (
            <div role="alert" className="mb-6 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-4 text-sm text-red-800 dark:text-red-200">
              <p className="font-semibold">Unable to connect to the PhoneFarm backend</p>
              <p className="mt-1">{workspaceError}. Check that the server is running and configure its URL in Bridge settings. GitHub Pages hosts the interface only.</p>
              <div className="mt-3 flex gap-3">
                <button type="button" onClick={() => setActiveSection('setup')} className="underline font-medium">Bridge settings</button>
                <button type="button" onClick={() => void loadWorkspace()} className="underline font-medium">Retry</button>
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
          ) : workspaceError ? null : visibleDevices.length === 0 ? (
            <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 sm:p-14 text-center max-w-lg mx-auto my-8">
              <div className="w-11 h-11 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center mx-auto mb-4 text-neutral-500 dark:text-neutral-400">
                <Smartphone className="w-5 h-5" />
              </div>
              <h1 className="font-display text-lg font-semibold text-neutral-900 dark:text-neutral-50">
                {devices.length === 0 ? 'No active devices' : 'No matching devices'}
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1.5 mb-6">
                {devices.length === 0
                  ? 'Launch an emulated Android or iPhone viewport, or attach a physical device via bridge.'
                  : `No ${platformFilter} devices are currently running.`}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                {devices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPlatformFilter('all')}
                    className="min-h-[44px] px-4 py-2 text-sm font-medium border border-neutral-200 dark:border-neutral-800 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    Show all devices
                  </button>
                )}
                {devices.length === 0 && presets.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsPresetsOpen(true)}
                    className="min-h-[44px] px-4 py-2 text-sm font-medium border border-neutral-200 dark:border-neutral-800 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    Restore preset
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsAddOpen(true)}
                  className="min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors cursor-pointer"
                >
                  Add phone
                </button>
              </div>
            </div>
          ) : (
            <div
              className={
                focusedDeviceId
                  ? 'flex justify-center'
                  : layoutMode === 'list'
                    ? 'flex flex-col gap-3.5 max-w-5xl mx-auto'
                    : visibleDevices.length === 1
                      ? 'max-w-[360px] mx-auto'
                      : visibleDevices.length === 2
                        ? 'grid grid-cols-1 sm:grid-cols-2 items-start max-w-3xl mx-auto gap-5 sm:gap-6'
                        : scaleMode === 'actual'
                          ? 'grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 items-start gap-5 sm:gap-6'
                          : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 items-start gap-5 sm:gap-6'
              }
            >
              {visibleDevices.map((device) => {
                const liveSession = liveSessionById.get(device.id);
                const hasResourceSamples = Boolean(
                  liveSession?.resourceHistory?.length || device.resourceHistory?.length
                );
                return (
                  <div
                    key={device.id}
                    ref={(el) => registerCardRef(device.id, el)}
                    style={
                      visibleDevices.length > 12 && !focusedDeviceId
                        ? {
                            contentVisibility: 'auto',
                            containIntrinsicSize:
                              layoutMode === 'list' ? 'auto 160px' : 'auto 540px',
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
                      serverNow={hasResourceSamples ? realtime?.serverNow : undefined}
                      frameActive={activeFrameIds.has(device.id)}
                      highDensity={devices.length >= 40}
                      memoryAction={memoryActions[device.id] ?? null}
                      initialOsScreen={
                        initialHomeDeviceIdsRef.current.has(device.id)
                          ? 'home'
                          : initialBrowserDeviceIdsRef.current.has(device.id)
                            ? 'browser'
                            : device.current_url === 'https://example.com'
                              ? 'home'
                              : 'browser'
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
                    />
                  </div>
                );
              })}
            </div>
          )}
        </main>
      </div>

      {activeSection === 'analytics' && (
        <main className="flex-1">
          <AnalyticsPanel
            realtime={realtime}
            sseConnected={sseConnected}
            onOpenAddDevice={() => setIsAddOpen(true)}
            onRecordLeadEvent={handleRecordLeadEvent}
            onAutoQualifyLeads={handleAutoQualifyLeads}
            onAuditSeoUrl={handleAuditSeoUrl}
            onResetSearchMetrics={handleResetSearchMetrics}
          />
        </main>
      )}

      {activeSection === 'search_console' && (
        <main className="flex-1">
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
            onResetSearchMetrics={handleResetSearchMetrics}
            onGoToDevices={() => setActiveSection('devices')}
          />
        </main>
      )}

      {activeSection === 'scraper' && (
        <main className="flex-1">
          <ScraperPanel
            deviceCount={devices.length}
            results={scrapeResults}
            isScraping={isScraping}
            onScrape={handleScrapeAll}
            onClearResults={() => setScrapeResults(null)}
          />
        </main>
      )}

      {activeSection === 'setup' && (
        <main className="flex-1">
          <BridgePanel onEndpointChanged={() => {
            setEndpointVersion((version) => version + 1);
            void loadWorkspace();
          }} />
        </main>
      )}

      <AddDeviceSheet
        isOpen={isAddOpen}
        models={models}
        defaultUrl={globalUrl}
        onClose={() => setIsAddOpen(false)}
        onAdd={handleAddDevice}
      />

      <PresetsSheet
        isOpen={isPresetsOpen}
        presets={presets}
        currentDevices={devices}
        onClose={() => setIsPresetsOpen(false)}
        onSavePreset={handleSavePreset}
        onRestorePreset={handleRestorePreset}
        onDeletePreset={handleDeletePreset}
      />

      <ScreenshotModal
        device={snapshotDevice}
        onClose={() => setSnapshotDevice(null)}
      />

      {/* Non-blocking status toasts */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 left-4 sm:left-auto z-50 flex flex-col gap-2 pointer-events-none sm:max-w-sm"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto px-4 py-3 rounded-xl border text-xs font-medium shadow-lg backdrop-blur-md ${
                t.type === 'error'
                  ? 'bg-red-50/95 dark:bg-red-950/90 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                  : 'bg-white/95 dark:bg-[#131720]/95 border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-100'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
