import { useSyncExternalStore } from 'react';
import type { RealtimeSnapshot } from '../types.ts';
import { api, apiPrefix, isStaticMode } from './api.ts';

interface RealtimeStoreState {
  snapshot: RealtimeSnapshot | null;
  sseConnected: boolean;
}

const listeners = new Set<() => void>();
let state: RealtimeStoreState = {
  snapshot: null,
  sseConnected: false,
};

let pendingSnapshot: RealtimeSnapshot | null = null;
let rafHandle: number | null = null;
let started = false;
let stopRef: (() => void) | null = null;
let subscriberRefs = 0;

function emit() {
  for (const listener of listeners) {
    listener();
  }
}

function scheduleSnapshot(next: RealtimeSnapshot) {
  pendingSnapshot = next;
  if (rafHandle !== null) return;
  rafHandle = window.requestAnimationFrame(() => {
    rafHandle = null;
    if (!pendingSnapshot) return;
    state = {
      ...state,
      snapshot: pendingSnapshot,
    };
    pendingSnapshot = null;
    emit();
  });
}

function setConnected(connected: boolean) {
  if (state.sseConnected === connected) return;
  state = { ...state, sseConnected: connected };
  emit();
}

function startRealtimeConnection(): () => void {
  if (isStaticMode()) {
    let disposed = false;
    let unsub: (() => void) | null = null;
    void import('./localBackend.ts').then(({ localBackend }) => {
      if (disposed) return;
      unsub = localBackend.subscribe(
        (snap) => scheduleSnapshot(snap),
        () => setConnected(true)
      );
    });
    return () => {
      disposed = true;
      unsub?.();
      setConnected(false);
    };
  }

  let closed = false;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;
  let retryAttempt = 0;
  let lastEventId = '';
  const sseClientId = `ui-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const clearReconnect = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const connect = () => {
    if (closed) return;
    clearReconnect();
    const params = new URLSearchParams({ clientId: sseClientId });
    if (lastEventId) params.set('lastEventId', lastEventId);
    const url = `${apiPrefix()}/realtime/stream?${params.toString()}`;
    es = new EventSource(url);

    es.onopen = () => {
      retryAttempt = 0;
      setConnected(true);
    };

    es.onmessage = (event) => {
      if (event.lastEventId) {
        lastEventId = event.lastEventId;
      }
      try {
        const parsed = JSON.parse(event.data) as RealtimeSnapshot;
        scheduleSnapshot(parsed);
        setConnected(true);
      } catch {
        // ignore malformed frame
      }
    };

    es.onerror = () => {
      setConnected(false);
      es?.close();
      es = null;
      if (closed) return;
      const delay = Math.min(15_000, 1000 * Math.pow(1.6, retryAttempt));
      retryAttempt += 1;
      reconnectTimer = window.setTimeout(connect, delay);
    };
  };

  // Seed immediately with REST snapshot before stream warms up
  void api
    .getRealtimeSnapshot()
    .then((snap) => {
      if (!closed && snap) scheduleSnapshot(snap);
    })
    .catch(() => {
      // ignore initial snapshot miss
    });

  connect();

  return () => {
    closed = true;
    clearReconnect();
    es?.close();
    es = null;
    setConnected(false);
  };
}

export const realtimeStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    subscriberRefs += 1;
    if (!started) {
      started = true;
      stopRef = startRealtimeConnection();
    }
    return () => {
      listeners.delete(listener);
      subscriberRefs = Math.max(0, subscriberRefs - 1);
      if (subscriberRefs === 0 && started) {
        started = false;
        stopRef?.();
        stopRef = null;
        if (rafHandle !== null) {
          window.cancelAnimationFrame(rafHandle);
          rafHandle = null;
        }
      }
    };
  },
  getState(): RealtimeStoreState {
    return state;
  },
  getSnapshot(): RealtimeSnapshot | null {
    return state.snapshot;
  },
  getConnected(): boolean {
    return state.sseConnected;
  },
  async refreshNow(): Promise<void> {
    try {
      const snap = await api.getRealtimeSnapshot();
      scheduleSnapshot(snap);
    } catch {
      // ignore refresh error
    }
  },
  reconnect(): void {
    stopRef?.();
    stopRef = startRealtimeConnection();
  },
};

export function useRealtimeSnapshot(): RealtimeSnapshot | null {
  return useSyncExternalStore(
    realtimeStore.subscribe,
    realtimeStore.getSnapshot,
    realtimeStore.getSnapshot
  );
}

export function useSseConnected(): boolean {
  return useSyncExternalStore(
    realtimeStore.subscribe,
    realtimeStore.getConnected,
    realtimeStore.getConnected
  );
}
