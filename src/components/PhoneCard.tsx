import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BatteryCharging,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  Home,
  Info,
  Maximize2,
  Minimize2,
  Pin,
  RotateCw,
  Wifi,
  X,
} from 'lucide-react';
import type {
  ActiveBrowserSummary,
  DeviceSession,
  HeartbeatPayload,
  LinkPresenceSummary,
  LoadMode,
  MemoryMitigationType,
  PageContextSnapshot,
} from '../types.ts';
import { api, isStaticMode } from '../lib/api.ts';
import { enqueueAiBrowseStep } from '../lib/aiQueue.ts';
import { formatDuration } from '../lib/format.ts';
import { looksLikeUrlOrDomain } from '../lib/urlInput.ts';
import {
  DeviceOSViewport,
  getDeviceBrandStyle,
  isDynamicIslandModel,
  type DeviceOsScreen,
} from './DeviceOSViewport.tsx';
import { ResourceSparkline } from './ResourceSparkline.tsx';
import type { LayoutMode, ScaleMode } from './WorkspaceToolbar.tsx';

function openPhoneWindow(url: string, width: number, height: number): void {
  const opened = window.open(
    url,
    '_blank',
    `popup=yes,width=${width},height=${height},noopener,noreferrer`
  );
  if (!opened) window.open(url, '_blank', 'noopener,noreferrer');
}

interface PhoneCardProps {
  device: DeviceSession;
  scaleMode: ScaleMode;
  layoutMode: LayoutMode;
  isFocused: boolean;
  linkPresence?: LinkPresenceSummary;
  liveSession?: ActiveBrowserSummary;
  serverNow?: number;
  frameActive?: boolean;
  highDensity?: boolean;
  memoryAction?: { type: MemoryMitigationType; nonce: number } | null;
  initialOsScreen?: DeviceOsScreen;
  workspaceOsView?: { mode: DeviceOsScreen; nonce: number } | null;
  onWakeFrame?: (id: string) => void;
  aiActive: boolean;
  serverAutoBrowse?: boolean;
  autoScrollDevices?: boolean;
  stopAiNonce?: number;
  aiInstruction: string;
  onAiError: (message: string) => void;
  onStopDeviceAutoBrowse?: (id: string) => void;
  onToggleFocus: (id: string) => void;
  onNavigate: (id: string, url: string, autoStartBrowse?: boolean) => Promise<void>;
  onChangeLoadMode: (id: string, mode: LoadMode) => Promise<void>;
  onInput: (
    id: string,
    payload: { type: 'scroll' | 'back'; dx?: number; dy?: number; standby?: boolean }
  ) => Promise<void>;
  onHeartbeat: (id: string, payload: HeartbeatPayload) => void;
  onScreenshot: (device: DeviceSession) => void;
  onRemove: (id: string) => void;
  isSelected?: boolean;
  onToggleSelect?: (id: string) => void;
  onInspect?: (device: DeviceSession) => void;
  onTogglePin?: (device: DeviceSession) => void;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function urlsEqual(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  try {
    return new URL(a).href === new URL(b).href;
  } catch {
    return a.trim() === b.trim();
  }
}

const PhoneCardInner: React.FC<PhoneCardProps> = ({
  device,
  scaleMode,
  layoutMode,
  isFocused,
  linkPresence,
  liveSession,
  serverNow,
  frameActive = true,
  highDensity = false,
  memoryAction,
  initialOsScreen,
  workspaceOsView,
  onWakeFrame,
  aiActive,
  serverAutoBrowse = false,
  autoScrollDevices = true,
  stopAiNonce = 0,
  aiInstruction,
  onAiError,
  onStopDeviceAutoBrowse,
  onToggleFocus,
  onNavigate,
  onChangeLoadMode,
  onInput,
  onHeartbeat,
  onScreenshot,
  onRemove,
  isSelected = false,
  onToggleSelect,
  onInspect,
  onTogglePin,
}) => {
  const [urlInput, setUrlInput] = useState(device.current_url);
  const [refreshNonce, setRefreshNonce] = useState(1);
  const [isLoading, setIsLoading] = useState(frameActive);
  const [containerWidth, setContainerWidth] = useState<number>(280);
  const [aiStatusText, setAiStatusText] = useState<string | null>(null);
  const [localAutoBrowse, setLocalAutoBrowse] = useState(serverAutoBrowse);
  const [tabVisible, setTabVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );
  const [srcReady, setSrcReady] = useState(!highDensity || isFocused);
  const [osScreen, setOsScreen] = useState<DeviceOsScreen>(() => {
    if (initialOsScreen) return initialOsScreen;
    if (aiActive || serverAutoBrowse) return 'browser';
    return device.current_url === 'https://example.com' ? 'home' : 'browser';
  });
  const effectiveAiActive = aiActive || localAutoBrowse;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const settingsScrollRef = useRef<HTMLDivElement | null>(null);
  const screenWrapRef = useRef<HTMLDivElement | null>(null);
  const latestContextRef = useRef<PageContextSnapshot | null>(null);
  const recentAiActionsRef = useRef<string[]>([]);
  const givenUrlRef = useRef<string>(device.current_url);
  const prevUrlRef = useRef<string>(device.current_url);
  const aiNavTargetRef = useRef<string | null>(null);
  const wasAiActiveRef = useRef<boolean>(false);
  const lastHandledMemoryNonceRef = useRef<number>(0);
  const lastHandledOsNonceRef = useRef<number>(workspaceOsView?.nonce ?? 0);
  const prevServerAutoBrowseRef = useRef<boolean>(serverAutoBrowse);
  const pendingScrollDyRef = useRef<number>(0);
  const manualScrollPauseUntilRef = useRef<number>(0);
  const loadMode: LoadMode = device.loadMode === 'direct' ? 'direct' : 'proxy';

  useEffect(() => {
    setUrlInput(device.current_url);
    latestContextRef.current = null;
    if (!frameActive) {
      setIsLoading(false);
      setSrcReady(false);
      return;
    }
    setIsLoading(true);
    let staggerTimer: number | null = null;
    if (highDensity && !isFocused) {
      setSrcReady(false);
      let hash = 0;
      for (let i = 0; i < device.id.length; i++) {
        hash = (hash * 31 + device.id.charCodeAt(i)) | 0;
      }
      const staggerMs = (Math.abs(hash) % 6) * 110;
      staggerTimer = window.setTimeout(() => {
        setSrcReady(true);
      }, staggerMs);
    } else {
      setSrcReady(true);
    }
    const fallback = window.setTimeout(() => {
      setIsLoading(false);
    }, 7000);
    return () => {
      if (staggerTimer !== null) window.clearTimeout(staggerTimer);
      window.clearTimeout(fallback);
    };
  }, [device.id, device.current_url, loadMode, frameActive, highDensity, isFocused]);

  const cssWidth = Math.round(device.screen.width / device.screen.scale);
  const cssHeight = Math.round(device.screen.height / device.screen.scale);
  const isListLayout = layoutMode === 'list' && !isFocused;

  const desiredMaxWidth = isFocused
    ? Math.min(cssWidth, 400)
    : isListLayout
      ? 96
      : scaleMode === 'actual'
        ? cssWidth
        : Math.min(cssWidth, 286);

  useEffect(() => {
    const el = screenWrapRef.current;
    if (!el) return;
    const updateWidth = () => {
      const w = el.clientWidth;
      if (w > 0) setContainerWidth(w);
    };
    updateWidth();
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [desiredMaxWidth, frameActive, device.kind, layoutMode, isFocused]);

  useEffect(() => {
    if (workspaceOsView && workspaceOsView.nonce > lastHandledOsNonceRef.current) {
      lastHandledOsNonceRef.current = workspaceOsView.nonce;
      setOsScreen(workspaceOsView.mode);
    }
  }, [workspaceOsView]);

  useEffect(() => {
    const wasServerAuto = prevServerAutoBrowseRef.current;
    prevServerAutoBrowseRef.current = serverAutoBrowse;
    if (aiActive || serverAutoBrowse) {
      setOsScreen('browser');
      if (serverAutoBrowse) {
        setLocalAutoBrowse(true);
      }
    } else if (wasServerAuto && !serverAutoBrowse) {
      setLocalAutoBrowse(false);
    }
  }, [aiActive, serverAutoBrowse]);

  const handleChangeOsScreen = useCallback(
    (nextScreen: DeviceOsScreen) => {
      if (nextScreen === 'home' && localAutoBrowse) {
        setLocalAutoBrowse(false);
        onStopDeviceAutoBrowse?.(device.id);
      }
      setOsScreen(nextScreen);
    },
    [device.id, localAutoBrowse, onStopDeviceAutoBrowse]
  );

  useEffect(() => {
    const onVis = () => {
      setTabVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (stopAiNonce > 0) {
      setLocalAutoBrowse(false);
    }
  }, [stopAiNonce]);

  useEffect(() => {
    if (osScreen === 'home') {
      setLocalAutoBrowse(false);
    }
  }, [osScreen]);

  // Execute automatic memory-monitor actions (clear non-essential cache or soft refresh)
  useEffect(() => {
    const action = memoryAction;
    if (!action || action.nonce <= lastHandledMemoryNonceRef.current) return;
    lastHandledMemoryNonceRef.current = action.nonce;

    latestContextRef.current = null;
    if (recentAiActionsRef.current.length > 2) {
      recentAiActionsRef.current = recentAiActionsRef.current.slice(-2);
    }

    if (frameActive && loadMode === 'proxy' && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        { target: 'phonefarm-frame', type: 'clear_non_essential_cache' },
        '*'
      );
    }

    if (action.type === 'soft_refresh' && frameActive && device.kind === 'emulated') {
      setIsLoading(true);
      setRefreshNonce((n) => n + 1);
    }
  }, [memoryAction, frameActive, loadMode, device.kind]);

  const flushPendingScroll = useCallback(() => {
    const dy = pendingScrollDyRef.current;
    if (dy === 0) return;
    const win = iframeRef.current?.contentWindow;
    if (!frameActive || loadMode !== 'proxy' || !win) return;
    pendingScrollDyRef.current = 0;
    win.postMessage({ target: 'phonefarm-frame', type: 'scroll', dx: 0, dy }, '*');
  }, [frameActive, loadMode]);

  // Capture live DOM readiness & context updates from this phone's proxied iframe
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      const data = ev.data as {
        source?: string;
        sessionId?: string;
        type?: string;
        payload?: PageContextSnapshot;
      } | null;
      if (!data || data.source !== 'phonefarm-frame' || data.sessionId !== device.id) {
        return;
      }
      if (data.type === 'loaded') {
        setIsLoading(false);
        flushPendingScroll();
      } else if (data.type === 'context' && data.payload) {
        latestContextRef.current = data.payload;
        setIsLoading(false);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [device.id, flushPendingScroll]);

  // In Direct mode (cross-origin iframe), Standby Keep-Alive, or real devices, track live heartbeats cleanly
  useEffect(() => {
    if (!tabVisible && device.kind === 'emulated') {
      // Server-side background engine keeps all opened emulated devices online while browser tab is hidden
      return;
    }
    if (device.kind === 'emulated' && !frameActive) {
      const pingStandby = (pageLoaded = false) => {
        const isVisible = document.visibilityState === 'visible';
        if (!isVisible) return;
        onHeartbeat(device.id, {
          visible: true,
          inFocus: true,
          ...(pageLoaded ? { pageLoaded: true } : {}),
        });
      };
      pingStandby(true);
      const timer = window.setInterval(() => {
        pingStandby(false);
      }, 4200);
      return () => {
        window.clearInterval(timer);
      };
    }

    if (device.kind === 'emulated' && loadMode !== 'direct') return;

    const ping = (pageLoaded = false) => {
      const isVisible = document.visibilityState === 'visible';
      if (!isVisible && device.kind === 'emulated') return;
      onHeartbeat(device.id, {
        visible: isVisible,
        inFocus: isVisible,
        pageLoaded,
      });
    };

    ping(true);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        ping(false);
      }
    }, 2500);

    const onVisibility = () => ping(false);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [device.id, device.kind, frameActive, tabVisible, loadMode, isLoading, onHeartbeat]);

  const callbacksRef = useRef({ onNavigate, onInput, onAiError, onHeartbeat });
  callbacksRef.current = { onNavigate, onInput, onAiError, onHeartbeat };

  const deviceMetaRef = useRef({
    name: device.name,
    platform: device.platform,
    model: device.model,
    osVersion: device.osVersion,
    pageTitle: device.pageTitle,
    historyIndex: device.historyIndex,
    scrollPercent: liveSession?.scrollPercent ?? 0,
    aiInstruction,
  });
  deviceMetaRef.current = {
    name: device.name,
    platform: device.platform,
    model: device.model,
    osVersion: device.osVersion,
    pageTitle: device.pageTitle,
    historyIndex: device.historyIndex,
    scrollPercent: liveSession?.scrollPercent ?? 0,
    aiInstruction,
  };

  // Keep the AI anchored to the originally given URL while allowing brief link peeks
  useEffect(() => {
    const urlChanged = !urlsEqual(prevUrlRef.current, device.current_url);
    prevUrlRef.current = device.current_url;

    if (!effectiveAiActive) {
      wasAiActiveRef.current = false;
      aiNavTargetRef.current = null;
      givenUrlRef.current = device.current_url;
      return;
    }

    if (!wasAiActiveRef.current) {
      wasAiActiveRef.current = true;
      aiNavTargetRef.current = null;
      givenUrlRef.current = device.current_url;
      return;
    }

    if (urlChanged) {
      const expected = aiNavTargetRef.current;
      if (expected === '__BACK__' || (expected && urlsEqual(device.current_url, expected))) {
        aiNavTargetRef.current = null;
      } else {
        aiNavTargetRef.current = null;
        givenUrlRef.current = device.current_url;
      }
    }
  }, [effectiveAiActive, device.current_url]);

  // AI Human Browsing loop powered by Gemini on the server (hands off cleanly to server background loop when tab is hidden)
  useEffect(() => {
    if (!effectiveAiActive) {
      setAiStatusText(null);
      return;
    }
    if (!tabVisible) {
      setAiStatusText('Running in background…');
      return;
    }
    if ((frameActive && isLoading) || device.kind !== 'emulated') {
      setAiStatusText(frameActive && isLoading ? 'Waiting for page load…' : null);
      return;
    }

    let cancelled = false;

    const fetchNextPlan = () => {
      if (cancelled) return Promise.resolve(null);
      if (frameActive && loadMode === 'proxy' && iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage(
          { target: 'phonefarm-frame', type: 'request_context' },
          '*'
        );
      }
      const givenUrl = givenUrlRef.current || device.current_url;
      const ctx = latestContextRef.current;
      const meta = deviceMetaRef.current;
      return enqueueAiBrowseStep(
        () =>
          api.aiBrowseStep({
            sessionId: device.id,
            instruction:
              meta.aiInstruction.trim() ||
              'Act as real humans browsing naturally across separate pages on this site: read sections, scroll smoothly, and explore pages independently.',
            deviceName: meta.name,
            platform: meta.platform,
            model: meta.model,
            osVersion: meta.osVersion,
            url: device.current_url,
            givenUrl,
            title: ctx?.title || meta.pageTitle || '',
            scrollPercent: ctx?.scrollPercent ?? meta.scrollPercent,
            textSnippet: ctx?.textSnippet || '',
            links: ctx?.links || [],
            ctas: ctx?.ctas || [],
            forms: ctx?.forms || [],
            historyDepth: meta.historyIndex,
            recentActions: recentAiActionsRef.current.slice(-5),
          }),
        () => cancelled,
        frameActive
      );
    };

    const run = async () => {
      setAiStatusText(frameActive ? 'Starting auto browse…' : 'Auto browsing (standby)…');
      if (!frameActive) {
        await sleep(Math.floor(Math.random() * 4000));
        if (cancelled) return;
      }
      let nextPlanPromise = fetchNextPlan();

      while (!cancelled) {
        try {
          const plan = await nextPlanPromise;

          if (cancelled || !plan) return;
          const actions = Array.isArray(plan.actions) ? plan.actions : [];
          if (actions.length === 0) {
            throw new Error('Auto browse returned an empty plan.');
          }
          setAiStatusText(plan.thought || 'Browsing page');

          const hasNavigation = actions.some(
            (a) =>
              a.type === 'click_link' ||
              a.type === 'back' ||
              (a.type === 'click_cta' &&
                Boolean(a.targetUrl) &&
                !urlsEqual(a.targetUrl, device.current_url))
          );
          let prefetched: ReturnType<typeof fetchNextPlan> | null = null;
          let navigated = false;

          for (let i = 0; i < actions.length; i++) {
            const action = actions[i];
            if (cancelled) return;
            recentAiActionsRef.current = [
              ...recentAiActionsRef.current.slice(-4),
              `${action.type}: ${action.note}`,
            ];
            setAiStatusText(action.note);
            callbacksRef.current.onHeartbeat(device.id, {
              visible: true,
              scrollPercent: latestContextRef.current?.scrollPercent,
              title: latestContextRef.current?.title,
            });

            const isLastAction = i === actions.length - 1;
            if (isLastAction && !hasNavigation && !prefetched && frameActive) {
              const nextReq = fetchNextPlan();
              nextReq.catch(() => {});
              prefetched = nextReq;
            }

            if (action.type === 'scroll') {
              const dy = action.dy ?? 300;
              if (frameActive && loadMode === 'proxy' && iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  { target: 'phonefarm-frame', type: 'ai_scroll', dx: 0, dy },
                  '*'
                );
              } else {
                void callbacksRef.current.onInput(device.id, {
                  type: 'scroll',
                  dx: 0,
                  dy,
                  standby: true,
                });
              }
              await sleep(action.pauseMs ?? 1500);
            } else if (action.type === 'pause') {
              await sleep(action.pauseMs ?? 1800);
            } else if (action.type === 'click_link' && action.targetUrl) {
              aiNavTargetRef.current = action.targetUrl;
              if (frameActive && loadMode === 'proxy' && iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  { target: 'phonefarm-frame', type: 'ai_click_url', url: action.targetUrl },
                  '*'
                );
              } else {
                await callbacksRef.current.onNavigate(device.id, action.targetUrl);
              }
              navigated = true;
              await sleep(600);
              break;
            } else if (action.type === 'click_cta') {
              const hasBridge =
                frameActive &&
                loadMode === 'proxy' &&
                Boolean(latestContextRef.current) &&
                Boolean(iframeRef.current?.contentWindow);
              if (hasBridge && iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  {
                    target: 'phonefarm-frame',
                    type: 'ai_click_cta',
                    label: action.label,
                    url: action.targetUrl,
                  },
                  '*'
                );
                if (action.targetUrl && !urlsEqual(action.targetUrl, device.current_url)) {
                  aiNavTargetRef.current = action.targetUrl;
                  navigated = true;
                  await sleep(600);
                  break;
                }
                await sleep(action.pauseMs ?? 1800);
              } else {
                void api
                  .recordLeadEvent(device.id, {
                    type: 'cta_click',
                    label: action.label || 'Lead CTA',
                    url: action.targetUrl || device.current_url,
                  })
                  .catch(() => {});
                if (action.targetUrl && !urlsEqual(action.targetUrl, device.current_url)) {
                  aiNavTargetRef.current = action.targetUrl;
                  await callbacksRef.current.onNavigate(device.id, action.targetUrl);
                  navigated = true;
                  await sleep(600);
                  break;
                }
                await sleep(action.pauseMs ?? 1800);
              }
            } else if (action.type === 'start_form') {
              const hasBridge =
                frameActive &&
                loadMode === 'proxy' &&
                Boolean(latestContextRef.current) &&
                Boolean(iframeRef.current?.contentWindow);
              if (hasBridge && iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  {
                    target: 'phonefarm-frame',
                    type: 'ai_interact_form',
                    submit: false,
                    label: action.label,
                  },
                  '*'
                );
              } else {
                void api
                  .recordLeadEvent(device.id, {
                    type: 'form_start',
                    label: action.label || 'Lead form',
                    url: device.current_url,
                  })
                  .catch(() => {});
              }
              await sleep(action.pauseMs ?? 2000);
            } else if (action.type === 'submit_lead') {
              const hasBridge =
                frameActive &&
                loadMode === 'proxy' &&
                Boolean(latestContextRef.current) &&
                Boolean(iframeRef.current?.contentWindow);
              if (hasBridge && iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage(
                  {
                    target: 'phonefarm-frame',
                    type: 'ai_interact_form',
                    submit: true,
                    label: action.label,
                  },
                  '*'
                );
              } else {
                void api
                  .recordLeadEvent(device.id, {
                    type: 'generate_lead',
                    label: action.label || 'Lead form',
                    url: device.current_url,
                    contact: action.label ? { formName: action.label } : undefined,
                  })
                  .catch(() => {});
              }
              await sleep(action.pauseMs ?? 2200);
            } else if (action.type === 'back') {
              const givenUrl = givenUrlRef.current || device.current_url;
              if (deviceMetaRef.current.historyIndex > 0) {
                aiNavTargetRef.current = '__BACK__';
                await callbacksRef.current.onInput(device.id, { type: 'back' });
              } else {
                aiNavTargetRef.current = givenUrl;
                await callbacksRef.current.onNavigate(device.id, givenUrl);
              }
              navigated = true;
              await sleep(500);
              break;
            }
          }

          if (navigated) {
            return;
          }

          nextPlanPromise = prefetched ?? fetchNextPlan();
        } catch (err) {
          if (cancelled || (err instanceof Error && err.message === 'Cancelled')) {
            return;
          }
          callbacksRef.current.onAiError(
            err instanceof Error ? err.message : 'Auto browsing failed.'
          );
          return;
        }
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, [effectiveAiActive, tabVisible, device.id, device.current_url, device.kind, loadMode, isLoading, frameActive]);

  // Gentle slow up-and-down page scrolling inside each opened phone when AI Auto Browse isn't driving
  const passiveScrollDirRef = useRef<1 | -1>(1);
  const lastPassivePctRef = useRef<number | null>(null);
  const stuckPassiveTicksRef = useRef<number>(0);

  useEffect(() => {
    if (
      !autoScrollDevices ||
      !tabVisible ||
      !frameActive ||
      loadMode !== 'proxy' ||
      isLoading ||
      effectiveAiActive ||
      osScreen !== 'browser' ||
      device.kind !== 'emulated'
    ) {
      return;
    }

    let hash = 0;
    for (let i = 0; i < device.id.length; i++) {
      hash = (hash * 31 + device.id.charCodeAt(i)) | 0;
    }
    const initialDelayMs = 650 + (Math.abs(hash) % 1200);
    let intervalId: number | null = null;

    const tick = () => {
      if (Date.now() < manualScrollPauseUntilRef.current) return;
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      const pct = latestContextRef.current?.scrollPercent ?? deviceMetaRef.current.scrollPercent ?? 0;
      if (lastPassivePctRef.current !== null && Math.abs(pct - lastPassivePctRef.current) < 1) {
        stuckPassiveTicksRef.current += 1;
      } else {
        stuckPassiveTicksRef.current = 0;
      }
      lastPassivePctRef.current = pct;

      if (pct >= 92 || (passiveScrollDirRef.current > 0 && stuckPassiveTicksRef.current >= 2 && pct > 0)) {
        passiveScrollDirRef.current = -1;
        stuckPassiveTicksRef.current = 0;
      } else if (pct <= 6 || (passiveScrollDirRef.current < 0 && stuckPassiveTicksRef.current >= 2)) {
        passiveScrollDirRef.current = 1;
        stuckPassiveTicksRef.current = 0;
      }

      win.postMessage(
        {
          target: 'phonefarm-frame',
          type: 'ai_scroll',
          dx: 0,
          dy: passiveScrollDirRef.current * 105,
        },
        '*'
      );
    };

    const startTimer = window.setTimeout(() => {
      tick();
      intervalId = window.setInterval(tick, 2300);
    }, initialDelayMs);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [
    autoScrollDevices,
    tabVisible,
    frameActive,
    loadMode,
    isLoading,
    effectiveAiActive,
    osScreen,
    device.id,
    device.kind,
  ]);

  const scaleFactor = containerWidth / cssWidth;

  const launchUrlInDevice = async (rawTarget: string, autoStartBrowse = true) => {
    const trimmed = rawTarget.trim();
    if (!trimmed) return;
    const prevUrl = device.current_url;
    setOsScreen('browser');
    setIsLoading(true);
    if (autoStartBrowse && device.kind === 'emulated') {
      setLocalAutoBrowse(true);
    }
    try {
      await onNavigate(device.id, trimmed, autoStartBrowse && device.kind === 'emulated');
      if (urlsEqual(prevUrl, trimmed) || urlsEqual(prevUrl, `https://${trimmed}`)) {
        setRefreshNonce((n) => n + 1);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleGo = async (e: React.FormEvent) => {
    e.preventDefault();
    await launchUrlInDevice(urlInput, true);
  };

  const handleReload = () => {
    setOsScreen('browser');
    setIsLoading(true);
    setRefreshNonce((n) => n + 1);
  };

  const handleFrameLoad = () => {
    setIsLoading(false);
    flushPendingScroll();
    onHeartbeat(device.id, {
      visible: document.visibilityState === 'visible',
      pageLoaded: true,
    });
  };

  const handleScroll = (dy: number) => {
    manualScrollPauseUntilRef.current = Date.now() + 5000;

    if (osScreen === 'settings') {
      settingsScrollRef.current?.scrollBy({ top: dy, behavior: 'smooth' });
      return;
    }

    if (osScreen === 'home') {
      setOsScreen('browser');
      if (!frameActive) {
        onWakeFrame?.(device.id);
      }
      pendingScrollDyRef.current += dy;
      void onInput(device.id, { type: 'scroll', dx: 0, dy, standby: true });
      return;
    }

    if (!frameActive) {
      onWakeFrame?.(device.id);
      pendingScrollDyRef.current += dy;
      void onInput(device.id, { type: 'scroll', dx: 0, dy, standby: true });
      return;
    }

    if (loadMode === 'proxy') {
      if (isLoading || !iframeRef.current?.contentWindow) {
        pendingScrollDyRef.current += dy;
        void onInput(device.id, { type: 'scroll', dx: 0, dy, standby: true });
        return;
      }
      iframeRef.current.contentWindow.postMessage(
        { target: 'phonefarm-frame', type: 'scroll', dx: 0, dy },
        '*'
      );
      return;
    }

    void onInput(device.id, { type: 'scroll', dx: 0, dy, standby: true });
  };

  const handleBack = () => {
    void onInput(device.id, { type: 'back' });
  };

  const toggleLoadMode = () => {
    const next: LoadMode = loadMode === 'proxy' ? 'direct' : 'proxy';
    setIsLoading(true);
    void onChangeLoadMode(device.id, next);
  };

  const frameSrc =
    loadMode === 'direct' && /^https?:\/\//i.test(device.current_url)
      ? device.current_url
      : api.proxyUrl(device.id, device.current_url, refreshNonce);

  const trackers = linkPresence?.detectedTrackers?.length
    ? linkPresence.detectedTrackers
    : device.detectedTrackers || [];

  const rawLiveStatus =
    liveSession?.status ??
    (device.kind === 'emulated' && device.browserStatus === 'loading'
      ? 'browsing'
      : device.browserStatus) ??
    (device.kind === 'emulated' ? 'browsing' : 'loading');
  const liveStatus =
    device.kind === 'emulated' && rawLiveStatus === 'loading' ? 'browsing' : rawLiveStatus;
  const liveDurationMs =
    liveSession?.activeBrowseMs ??
    (liveStatus === 'browsing' && device.pageStartedAt
      ? Math.max(
          device.activeBrowseMs ?? 0,
          Math.max(0, (serverNow ?? Date.now()) - device.pageStartedAt)
        )
      : device.activeBrowseMs ?? 0);
  const scrollPct = liveSession?.scrollPercent ?? device.scrollPercent ?? 0;
  const resourceSamples = liveSession?.resourceHistory ?? device.resourceHistory;

  const connState =
    liveSession?.connectionState ??
    device.connectionState ??
    (liveStatus === 'browsing' ? 'online' : liveStatus === 'loading' ? 'connecting' : 'idle');
  const batteryPct = liveSession?.batteryPercent ?? device.batteryPercent ?? 88;
  const networkType = liveSession?.networkType ?? device.networkType ?? '5G';
  const isSimulated = Boolean(liveSession?.isSimulated ?? device.isSimulated);

  return (
    <article
      className={`bg-white dark:bg-[#131720] border rounded-2xl transition-colors ${
        isSelected
          ? 'border-blue-600 ring-1 ring-blue-600/30'
          : 'border-neutral-200 dark:border-neutral-800'
      } ${
        isFocused
          ? 'p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-[420px_1fr] gap-5 w-full max-w-5xl mx-auto'
          : isListLayout
            ? 'pf-device-card-list p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-4 w-full'
            : 'pf-device-card p-4 flex flex-col gap-3 w-full'
      }`}
    >
      {/* Info & Controls wrapper */}
      <div
        className={
          isFocused
            ? 'flex flex-col gap-3 lg:order-2'
            : isListLayout
              ? 'flex-1 min-w-0 flex flex-col gap-2.5 sm:order-2'
              : 'contents'
        }
      >
        {/* Header metadata */}
        <div className={`flex items-start justify-between gap-2 ${isListLayout || isFocused ? '' : 'order-1'}`}>
          <div className="min-w-0 flex items-start gap-2">
            {onToggleSelect && !isFocused && (
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => onToggleSelect(device.id)}
                aria-label={`Select ${device.name}`}
                className="mt-1 rounded border-neutral-300 dark:border-neutral-700 text-blue-600 focus:ring-blue-600 cursor-pointer shrink-0"
              />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50 truncate">
                  {device.name}
                </h2>
                {isSimulated && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-300">
                    Simulated
                  </span>
                )}
                {device.group && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                    {device.group}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums font-mono flex-wrap">
                <span className="inline-flex items-center gap-1.5 text-neutral-700 dark:text-neutral-300">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full ${
                      connState === 'online'
                        ? 'bg-emerald-500 animate-pulse'
                        : connState === 'connecting' || connState === 'reconnecting'
                          ? 'bg-amber-400 animate-pulse'
                          : connState === 'offline'
                            ? 'bg-red-500'
                            : 'bg-neutral-400'
                    }`}
                  />
                  {liveStatus === 'browsing'
                    ? `${connState === 'online' ? 'Online' : connState} ${formatDuration(liveDurationMs)}`
                    : liveStatus === 'loading'
                      ? 'Connecting'
                      : `Idle ${formatDuration(liveDurationMs)}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>{device.osVersion || (device.platform === 'ios' ? 'iOS' : 'Android')}</span>
                <span aria-hidden="true">·</span>
                <span>{batteryPct}%</span>
                <span aria-hidden="true">·</span>
                <span>{networkType}</span>
                {scrollPct > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{scrollPct}% scroll</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {onInspect && (
              <button
                type="button"
                onClick={() => onInspect(device)}
                aria-label={`Inspect ${device.name}`}
                title="Inspect identity, timeline & logs"
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            )}
            {onTogglePin && (
              <button
                type="button"
                onClick={() => onTogglePin(device)}
                aria-label={device.pinned ? `Unpin ${device.name}` : `Pin ${device.name}`}
                title={device.pinned ? 'Unpin device' : 'Pin device to top'}
                className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                  device.pinned
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <Pin className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => handleChangeOsScreen(osScreen === 'home' ? 'browser' : 'home')}
              aria-label={osScreen === 'home' ? 'Open browser' : 'Show OS Home Screen'}
              title={osScreen === 'home' ? 'Switch to Browser view' : 'Show real OS Home Screen & apps'}
              className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                osScreen === 'home'
                  ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400'
                  : 'border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Home className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={toggleLoadMode}
              title={
                loadMode === 'proxy'
                  ? 'Proxy mode (isolated browser storage & frame bridge). Click for Direct mode.'
                  : 'Direct mode (native cross-origin iframe). Click for Proxy mode.'
              }
              className="min-h-[34px] px-2 text-[11px] font-mono rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              {loadMode === 'proxy' ? 'Proxy' : 'Direct'}
            </button>
            <a
              href={/^https?:\/\//i.test(device.current_url) ? device.current_url : '#'}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => {
                if (!isStaticMode() || !/^https?:\/\//i.test(device.current_url)) return;
                e.preventDefault();
                openPhoneWindow(device.current_url, cssWidth, cssHeight);
              }}
              aria-label={`Open ${device.current_url} in new tab`}
              title="Open in a phone-sized window"
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => onToggleFocus(device.id)}
              aria-label={isFocused ? 'Exit focus view' : `Focus ${device.name}`}
              title={isFocused ? 'Exit focus view' : 'Focus device'}
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
            >
              {isFocused ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onRemove(device.id)}
              aria-label={`Remove ${device.name}`}
              title="Remove device"
              className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Live auto-browse activity line */}
        {effectiveAiActive && aiStatusText && (
          <div
            className={`flex items-center justify-between gap-2 text-[11px] font-mono text-blue-700 dark:text-blue-300 ${
              isListLayout ? '' : 'order-2'
            }`}
          >
            <div className="flex items-center gap-1.5 min-w-0 truncate">
              <Compass className="w-3 h-3 shrink-0 animate-spin" aria-hidden="true" />
              <span className="truncate">{aiStatusText}</span>
            </div>
            {localAutoBrowse && !aiActive && (
              <button
                type="button"
                onClick={() => {
                  setLocalAutoBrowse(false);
                  onStopDeviceAutoBrowse?.(device.id);
                }}
                className="text-[10px] font-medium text-neutral-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 shrink-0 cursor-pointer"
              >
                Stop
              </button>
            )}
          </div>
        )}

        {/* Per-device URL or website search bar */}
        <form
          onSubmit={handleGo}
          className={`flex items-center gap-1.5 ${isListLayout ? '' : 'order-3'}`}
        >
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData('text')?.trim();
              if (!pasted) return;
              e.preventDefault();
              setUrlInput(pasted);
              void launchUrlInDevice(pasted, true);
            }}
            aria-label={`URL or website name for ${device.name}`}
            placeholder="Paste URL or name to browse live"
            className="flex-1 min-w-0 min-h-[40px] px-2.5 text-xs font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-800 dark:text-neutral-200 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 transition-colors"
          />
          <button
            type="submit"
            className="min-h-[40px] px-3 text-xs font-medium bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {urlInput.trim() && !looksLikeUrlOrDomain(urlInput) ? 'Search' : 'Go'}
          </button>
          <button
            type="button"
            onClick={handleReload}
            aria-label={`Reload ${device.name}`}
            title="Reload"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-600 dark:text-neutral-300 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </form>

        {/* 60-second CPU / Memory sparkline (only shown when heartbeat provides resource data) */}
        <ResourceSparkline
          samples={resourceSamples}
          nowMs={serverNow}
          compact={isListLayout}
          className={isListLayout ? '' : 'order-5'}
        />

        {/* Detected page scripts */}
        {trackers.length > 0 && (
          <p
            className={`text-[11px] font-mono text-neutral-500 dark:text-neutral-400 truncate ${
              isListLayout ? '' : 'order-6'
            }`}
          >
            Detected:{' '}
            {trackers.map((t) => (t.id ? `${t.provider} (${t.id})` : t.provider)).join(' · ')}
          </p>
        )}

        {/* Action Controls */}
        <div
          className={`grid grid-cols-4 gap-1.5 pt-1 ${
            isListLayout ? 'sm:max-w-xs' : 'order-7'
          }`}
        >
          <button
            type="button"
            onClick={handleBack}
            disabled={device.historyIndex <= 0}
            aria-label="Back"
            title="Back"
            className="min-h-[44px] sm:min-h-[38px] flex items-center justify-center gap-1 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="sr-only sm:not-sr-only">Back</span>
          </button>

          <button
            type="button"
            onClick={() => handleScroll(-320)}
            aria-label="Scroll up"
            title="Scroll up"
            className="min-h-[44px] sm:min-h-[38px] flex items-center justify-center text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <ChevronUp className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => handleScroll(320)}
            aria-label="Scroll down"
            title="Scroll down"
            className="min-h-[44px] sm:min-h-[38px] flex items-center justify-center text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <ChevronDown className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onScreenshot(device)}
            aria-label="Capture snapshot"
            title="Snapshot"
            className="min-h-[44px] sm:min-h-[38px] flex items-center justify-center gap-1 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="sr-only sm:not-sr-only">Shot</span>
          </button>
        </div>
        {/* Focus Mode Side Panel Inspector Summary */}
        {isFocused && (
          <div className="mt-2 p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] uppercase tracking-wider text-neutral-500">
                Focus Inspector
              </span>
              {onInspect && (
                <button
                  type="button"
                  onClick={() => onInspect(device)}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Open full drawer →
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
              <div className="p-2 rounded-lg bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800">
                <div className="text-neutral-400 text-[10px]">Locale / Region</div>
                <div className="text-neutral-800 dark:text-neutral-200 truncate">
                  {device.locale || 'en-US'} · {device.proxyRegion || 'Direct'}
                </div>
              </div>
              <div className="p-2 rounded-lg bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                <BatteryCharging className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>{batteryPct}%</span>
                <Wifi className="w-3.5 h-3.5 text-blue-500 ml-1 shrink-0" />
                <span>{networkType}</span>
              </div>
            </div>
            <div className="text-[11px] text-neutral-600 dark:text-neutral-300">
              <span className="font-mono text-neutral-400">Last action: </span>
              {liveSession?.lastAction || device.lastAction || `Viewing ${device.current_url}`}
            </div>
            {(device.activityLog?.length ?? 0) > 0 && (
              <div className="space-y-1 max-h-36 overflow-y-auto pt-1 border-t border-neutral-200 dark:border-neutral-800">
                {device.activityLog?.slice(0, 5).map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-neutral-700 dark:text-neutral-300">
                      [{ev.source}] {ev.message}
                    </span>
                    <span className="font-mono text-[10px] text-neutral-400 shrink-0">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Authentic Hardware Device Chassis (iPhone / Pixel / Samsung Galaxy) */}
      {(() => {
        const brand = getDeviceBrandStyle(device);
        const dynamicIsland = brand === 'ios' && isDynamicIslandModel(device.model);
        const bezelPad = isListLayout ? (brand === 'ios' ? 5 : 4) : brand === 'ios' ? 9 : 7;
        const outerRadius = isListLayout
          ? brand === 'ios'
            ? 'rounded-[16px]'
            : 'rounded-[12px]'
          : brand === 'ios'
            ? 'rounded-[34px]'
            : brand === 'pixel'
              ? 'rounded-[24px]'
              : 'rounded-[20px]';
        const screenRadius = isListLayout
          ? brand === 'ios'
            ? '11px'
            : '8px'
          : brand === 'ios'
            ? '25px'
            : brand === 'pixel'
              ? '17px'
              : '14px';

        return (
          <div
            className={`flex justify-center ${
              isFocused ? 'lg:order-1 shrink-0' : isListLayout ? 'sm:order-1 shrink-0' : 'order-4'
            }`}
          >
            <div
              className="relative mx-auto"
              style={{
                width: isListLayout ? `${desiredMaxWidth + bezelPad * 2}px` : '100%',
                maxWidth: `${desiredMaxWidth + bezelPad * 2}px`,
              }}
            >
              {/* Protruding Physical Side Buttons (iPhone / Pixel / Galaxy authentic placement) */}
              {!isListLayout && brand === 'ios' && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute -left-[2.5px] top-[72px] w-[2.5px] h-5 rounded-l bg-neutral-700 dark:bg-neutral-600"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -left-[2.5px] top-[106px] w-[2.5px] h-9 rounded-l bg-neutral-700 dark:bg-neutral-600"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -left-[2.5px] top-[150px] w-[2.5px] h-9 rounded-l bg-neutral-700 dark:bg-neutral-600"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -right-[2.5px] top-[120px] w-[2.5px] h-14 rounded-r bg-neutral-700 dark:bg-neutral-600"
                  />
                </>
              )}
              {!isListLayout && brand === 'pixel' && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute -right-[2.5px] top-[96px] w-[2.5px] h-8 rounded-r bg-neutral-700 dark:bg-neutral-600"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -right-[2.5px] top-[140px] w-[2.5px] h-14 rounded-r bg-neutral-700 dark:bg-neutral-600"
                  />
                </>
              )}
              {!isListLayout && brand === 'galaxy' && (
                <>
                  <span
                    aria-hidden="true"
                    className="absolute -right-[2.5px] top-[96px] w-[2.5px] h-14 rounded-r bg-neutral-700 dark:bg-neutral-600"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -right-[2.5px] top-[164px] w-[2.5px] h-8 rounded-r bg-neutral-700 dark:bg-neutral-600"
                  />
                </>
              )}

              <div
                className={`relative overflow-hidden shadow-md ${outerRadius} ${
                  brand === 'ios'
                    ? 'bg-[#17191f] ring-1 ring-neutral-600/80'
                    : brand === 'pixel'
                      ? 'bg-[#121317] ring-1 ring-neutral-700/80'
                      : 'bg-[#101116] ring-1 ring-neutral-700/75'
                }`}
                style={{ padding: `${bezelPad}px` }}
              >
                {/* Dynamic Island / iOS Notch / Android Punch-Hole Camera */}
                {brand === 'ios' ? (
                  dynamicIsland ? (
                    <div
                      aria-hidden="true"
                      className={`absolute left-1/2 -translate-x-1/2 bg-black rounded-full z-30 pointer-events-none flex items-center justify-end pr-1.5 ${
                        isListLayout ? 'top-[8px] w-7 h-[6px]' : 'top-[16px] w-[66px] h-[16px]'
                      }`}
                    >
                      {!isListLayout && (
                        <span className="w-2 h-2 rounded-full bg-[#0f172a] ring-1 ring-blue-950/80" />
                      )}
                    </div>
                  ) : (
                    <div
                      aria-hidden="true"
                      className={`absolute left-1/2 -translate-x-1/2 bg-[#17191f] rounded-b-[11px] z-30 pointer-events-none flex items-center justify-center ${
                        isListLayout ? 'top-[4px] w-8 h-[6px]' : 'top-[8px] w-[86px] h-[16px]'
                      }`}
                    >
                      {!isListLayout && (
                        <span className="w-6 h-[3px] rounded-full bg-neutral-800" />
                      )}
                    </div>
                  )
                ) : (
                  <div
                    aria-hidden="true"
                    className={`absolute left-1/2 -translate-x-1/2 bg-[#07080b] rounded-full z-30 pointer-events-none flex items-center justify-center ring-1 ring-neutral-800/80 ${
                      isListLayout
                        ? 'top-[6px] w-1.5 h-1.5'
                        : brand === 'pixel'
                          ? 'top-[13px] w-[10px] h-[10px]'
                          : 'top-[12px] w-[8px] h-[8px]'
                    }`}
                  >
                    {!isListLayout && (
                      <span className="w-[3px] h-[3px] rounded-full bg-sky-950" />
                    )}
                  </div>
                )}

                <div
                  ref={screenWrapRef}
                  className="relative w-full bg-neutral-950 overflow-hidden"
                  style={{
                    borderRadius: screenRadius,
                    aspectRatio: `${cssWidth} / ${cssHeight}`,
                  }}
                >
                  <div
                    className="origin-top-left"
                    style={{
                      width: `${cssWidth}px`,
                      height: `${cssHeight}px`,
                      transform: `scale(${scaleFactor})`,
                    }}
                  >
                    <DeviceOSViewport
                      device={device}
                      cssWidth={cssWidth}
                      cssHeight={cssHeight}
                      osScreen={osScreen}
                      onChangeOsScreen={handleChangeOsScreen}
                      frameActive={frameActive}
                      isListLayout={isListLayout}
                      isLoading={isLoading}
                      loadMode={loadMode}
                      srcReady={srcReady}
                      frameSrc={frameSrc}
                      iframeRef={iframeRef}
                      onFrameLoad={handleFrameLoad}
                      onLaunchUrl={(target) => {
                        void launchUrlInDevice(target, true);
                      }}
                      onBack={handleBack}
                      onReload={handleReload}
                      onChangeLoadMode={(nextMode) => {
                        setIsLoading(true);
                        void onChangeLoadMode(device.id, nextMode);
                      }}
                      onWakeFrame={onWakeFrame}
                      showStaticPopupHint={isStaticMode() && device.kind === 'emulated'}
                      onOpenPhoneWindow={() => openPhoneWindow(device.current_url, cssWidth, cssHeight)}
                      isAiBrowsing={effectiveAiActive}
                      deviceStatus={liveStatus}
                      aiStatusText={aiStatusText}
                      scrollPercent={scrollPct}
                      settingsScrollRef={settingsScrollRef}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </article>
  );
};

function arePhoneCardPropsEqual(prev: PhoneCardProps, next: PhoneCardProps): boolean {
  if (
    prev.device !== next.device ||
    prev.scaleMode !== next.scaleMode ||
    prev.layoutMode !== next.layoutMode ||
    prev.isFocused !== next.isFocused ||
    prev.isSelected !== next.isSelected ||
    prev.frameActive !== next.frameActive ||
    prev.highDensity !== next.highDensity ||
    prev.aiActive !== next.aiActive ||
    prev.serverAutoBrowse !== next.serverAutoBrowse ||
    prev.autoScrollDevices !== next.autoScrollDevices ||
    prev.stopAiNonce !== next.stopAiNonce ||
    prev.serverNow !== next.serverNow ||
    prev.initialOsScreen !== next.initialOsScreen ||
    prev.workspaceOsView?.nonce !== next.workspaceOsView?.nonce ||
    prev.workspaceOsView?.mode !== next.workspaceOsView?.mode ||
    prev.memoryAction?.nonce !== next.memoryAction?.nonce ||
    prev.memoryAction?.type !== next.memoryAction?.type
  ) {
    return false;
  }
  if (prev.aiActive && prev.aiInstruction !== next.aiInstruction) {
    return false;
  }
  const pTrackers = prev.linkPresence?.detectedTrackers?.length ?? 0;
  const nTrackers = next.linkPresence?.detectedTrackers?.length ?? 0;
  if (pTrackers !== nTrackers) return false;

  const pLive = prev.liveSession;
  const nLive = next.liveSession;
  if (pLive === nLive) return true;
  if (!pLive || !nLive) return false;

  if (
    pLive.status !== nLive.status ||
    pLive.connectionState !== nLive.connectionState ||
    pLive.scrollPercent !== nLive.scrollPercent ||
    pLive.url !== nLive.url ||
    pLive.batteryPercent !== nLive.batteryPercent ||
    pLive.networkType !== nLive.networkType ||
    pLive.lastAction !== nLive.lastAction ||
    Math.floor(pLive.activeBrowseMs / 1000) !== Math.floor(nLive.activeBrowseMs / 1000)
  ) {
    return false;
  }
  const pHist = pLive.resourceHistory;
  const nHist = nLive.resourceHistory;
  if ((pHist?.length ?? 0) !== (nHist?.length ?? 0)) return false;
  if (pHist && nHist && pHist.length > 0) {
    const pLast = pHist[pHist.length - 1];
    const nLast = nHist[nHist.length - 1];
    if (
      pLast.timestamp !== nLast.timestamp ||
      pLast.memoryPercent !== nLast.memoryPercent ||
      pLast.cpuPercent !== nLast.cpuPercent
    ) {
      return false;
    }
  }
  return true;
}

export const PhoneCard = React.memo(PhoneCardInner, arePhoneCardPropsEqual);
