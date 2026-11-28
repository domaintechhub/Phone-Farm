import { useCallback, useEffect, useMemo, useState } from 'react';
import { Smartphone } from 'lucide-react';
import type {
  DeviceKind,
  DeviceModel,
  DevicePlatform,
  DeviceSession,
  LoadMode,
  RealtimeSnapshot,
  ScrapeDeviceResult,
  ScrapeSpec,
  ToastMessage,
} from './types.ts';
import { api, apiPrefix } from './lib/api.ts';
import { Header, type ActiveSection } from './components/Header.tsx';
import {
  WorkspaceToolbar,
  type PlatformFilter,
  type ScaleMode,
} from './components/WorkspaceToolbar.tsx';
import { PhoneCard } from './components/PhoneCard.tsx';
import { AddDeviceSheet } from './components/AddDeviceSheet.tsx';
import { AnalyticsPanel } from './components/AnalyticsPanel.tsx';
import { ScraperPanel } from './components/ScraperPanel.tsx';
import { ScreenshotModal } from './components/ScreenshotModal.tsx';
import { BridgePanel } from './components/BridgePanel.tsx';

function normalizeUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^[a-z]+:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('devices');
  const [models, setModels] = useState<DeviceModel[]>([]);
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);

  const [globalUrl, setGlobalUrl] = useState('https://example.com');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');
  const [scaleMode, setScaleMode] = useState<ScaleMode>('compact');
  const [focusedDeviceId, setFocusedDeviceId] = useState<string | null>(null);

  const [isAddOpen, setIsAddOpen] = useState(false);
  const [snapshotDevice, setSnapshotDevice] = useState<DeviceSession | null>(null);

  const [scrapeResults, setScrapeResults] = useState<ScrapeDeviceResult[] | null>(null);
  const [isScraping, setIsScraping] = useState(false);

  const [realtime, setRealtime] = useState<RealtimeSnapshot | null>(null);
  const [sseConnected, setSseConnected] = useState(false);

  const [aiActive, setAiActive] = useState(false);
  const [aiInstruction, setAiInstruction] = useState(
    'Act as real humans browsing naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.'
  );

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
      const [modelsRes, sessionsRes, snapshotRes] = await Promise.all([
        api.getModels(),
        api.getSessions(),
        api.getRealtimeSnapshot(),
      ]);
      setModels(modelsRes.models || []);
      setDevices(sessionsRes.devices || []);
      setRealtime(snapshotRes);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load devices');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  // Real-time Server-Sent Events connection (once per browser tab)
  useEffect(() => {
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
  }, []);

  const handleHeartbeat = useCallback(
    (
      id: string,
      payload: {
        visible: boolean;
        pageLoaded?: boolean;
        scrollPercent?: number;
        interactionsDelta?: number;
        title?: string;
      }
    ) => {
      void api.heartbeat(id, payload).catch(() => {});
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
          scrollPercent?: number;
          interactionsDelta?: number;
        };
      } | null;
      if (!data || data.source !== 'phonefarm-frame' || !data.sessionId) return;
      const targetId = data.sessionId;

      if (data.type === 'navigate' && data.payload?.url) {
        const targetUrl = data.payload.url;
        void api
          .navigate(targetId, targetUrl)
          .then((res) => {
            setDevices((prev) => prev.map((d) => (d.id === targetId ? res.device : d)));
          })
          .catch(() => {});
      } else if (data.type === 'loaded') {
        handleHeartbeat(targetId, {
          visible: data.payload?.visible ?? document.visibilityState === 'visible',
          pageLoaded: true,
          scrollPercent: data.payload?.scrollPercent,
          title: data.payload?.title,
        });
      } else if (data.type === 'heartbeat' || data.type === 'visibility') {
        handleHeartbeat(targetId, {
          visible:
            (data.payload?.visible ?? true) && document.visibilityState === 'visible',
          scrollPercent: data.payload?.scrollPercent,
          interactionsDelta: data.payload?.interactionsDelta,
          title: data.payload?.title,
        });
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [handleHeartbeat]);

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

  const handleAddDevice = async (payload: {
    platform: DevicePlatform;
    model: string;
    kind: DeviceKind;
    url: string;
    wdaBase?: string;
    adbBridge?: string;
  }) => {
    const normalized = normalizeUrlInput(payload.url) || 'https://example.com';
    let res: { device: DeviceSession };
    if (payload.kind === 'emulated') {
      res = await api.addEmulated({
        platform: payload.platform,
        model: payload.model,
        url: normalized,
      });
    } else if (payload.platform === 'android') {
      res = await api.addAndroidReal({
        url: normalized,
        adb_bridge: payload.adbBridge,
        model: payload.model,
      });
    } else {
      res = await api.addIosReal({
        wda_base: payload.wdaBase || 'http://127.0.0.1:8100',
        model: payload.model,
        url: normalized,
      });
    }
    setDevices((prev) => [...prev, res.device]);
    setPlatformFilter('all');
    setFocusedDeviceId(null);
    setActiveSection('devices');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    pushToast('success', `Launched ${res.device.name}`);
  };

  const handleRemoveDevice = async (id: string) => {
    const target = devices.find((d) => d.id === id);
    setDevices((prev) => prev.filter((d) => d.id !== id));
    if (focusedDeviceId === id) setFocusedDeviceId(null);
    try {
      await api.removeSession(id);
      if (target) pushToast('info', `Removed ${target.name}`);
    } catch {
      // ignore if already deleted
    }
  };

  const handleNavigateDevice = useCallback(
    async (id: string, rawUrl: string) => {
      const url = normalizeUrlInput(rawUrl);
      if (!url) return;
      try {
        const res = await api.navigate(id, url);
        setDevices((prev) => prev.map((d) => (d.id === id ? res.device : d)));
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : 'Navigation failed');
      }
    },
    [pushToast]
  );

  const handleChangeLoadMode = async (id: string, mode: LoadMode) => {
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
  };

  const handleOpenAll = async () => {
    const url = normalizeUrlInput(globalUrl);
    if (!url || devices.length === 0) return;
    setGlobalUrl(url);
    try {
      const updated = await Promise.all(
        devices.map(async (d) => {
          const res = await api.navigate(d.id, url);
          return res.device;
        })
      );
      setDevices(updated);
      pushToast('success', `Opened ${url} on ${updated.length} devices`);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to broadcast URL');
    }
  };

  const handleDeviceInput = useCallback(
    async (
      id: string,
      payload: { type: 'scroll' | 'back'; dx?: number; dy?: number }
    ) => {
      try {
        const res = await api.sendInput(id, payload);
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
      setAiActive(false);
      pushToast('info', 'Stopped AI human browsing');
      return;
    }
    if (devices.length === 0) {
      pushToast('error', 'Launch at least one phone first');
      return;
    }
    setAiActive(true);
    pushToast(
      'success',
      `AI human browsing started across ${devices.length} ${devices.length === 1 ? 'phone' : 'phones'}`
    );
  };

  const handleAiError = useCallback(
    (message: string) => {
      setAiActive((currentlyActive) => {
        if (currentlyActive) {
          pushToast('error', message);
        }
        return false;
      });
    },
    [pushToast]
  );

  useEffect(() => {
    if (devices.length === 0 && aiActive) {
      setAiActive(false);
    }
  }, [devices.length, aiActive]);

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

  const visibleDevices = devices.filter((d) => {
    if (focusedDeviceId) return d.id === focusedDeviceId;
    if (platformFilter === 'all') return true;
    return d.platform === platformFilter;
  });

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
          onOpenAll={handleOpenAll}
          platformFilter={platformFilter}
          onPlatformFilterChange={(f) => {
            setPlatformFilter(f);
            setFocusedDeviceId(null);
          }}
          scaleMode={scaleMode}
          onScaleModeChange={setScaleMode}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          deviceCount={devices.length}
          realtime={realtime}
          sseConnected={sseConnected}
          aiActive={aiActive}
          aiInstruction={aiInstruction}
          onAiInstructionChange={setAiInstruction}
          onToggleAiBrowse={handleToggleAiBrowse}
          onOpenAnalytics={() => setActiveSection('analytics')}
          onOpenBridge={() => setActiveSection('setup')}
        />

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 h-[520px] animate-pulse"
                />
              ))}
            </div>
          ) : visibleDevices.length === 0 ? (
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
              <div className="flex items-center justify-center gap-3">
                {devices.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPlatformFilter('all')}
                    className="min-h-[44px] px-4 py-2 text-sm font-medium border border-neutral-200 dark:border-neutral-800 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    Show all devices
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
                  : 'flex flex-wrap justify-center gap-5 sm:gap-6 items-start'
              }
            >
              {visibleDevices.map((device) => (
                <PhoneCard
                  key={device.id}
                  device={device}
                  scaleMode={scaleMode}
                  isFocused={focusedDeviceId === device.id}
                  linkPresence={presenceByUrl.get(device.current_url)}
                  liveSession={liveSessionById.get(device.id)}
                  aiActive={aiActive}
                  aiInstruction={aiInstruction}
                  onAiError={handleAiError}
                  onToggleFocus={(id) =>
                    setFocusedDeviceId((cur) => (cur === id ? null : id))
                  }
                  onNavigate={handleNavigateDevice}
                  onChangeLoadMode={handleChangeLoadMode}
                  onInput={handleDeviceInput}
                  onHeartbeat={handleHeartbeat}
                  onScreenshot={setSnapshotDevice}
                  onRemove={handleRemoveDevice}
                />
              ))}
            </div>
          )}
        </main>
      </div>

      {activeSection === 'analytics' && (
        <main className="flex-1">
          <AnalyticsPanel realtime={realtime} sseConnected={sseConnected} />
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
          <BridgePanel onEndpointChanged={() => void loadWorkspace()} />
        </main>
      )}

      <AddDeviceSheet
        isOpen={isAddOpen}
        models={models}
        defaultUrl={globalUrl}
        onClose={() => setIsAddOpen(false)}
        onAdd={handleAddDevice}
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
