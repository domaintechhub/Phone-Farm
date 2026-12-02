import type {
  DeviceMemoryGuardState,
  DeviceSession,
  MemoryMitigationType,
  MemoryPressureLevel,
  ResourceSample,
} from '../types.ts';

export const MEMORY_THRESHOLDS = {
  cacheClearPercent: 78,
  softRefreshPercent: 88,
  cacheClearMb: 420,
  softRefreshMb: 560,
  cacheClearCooldownMs: 15_000,
  softRefreshCooldownMs: 30_000,
  retainedHistorySamples: 6,
  retainedNavHistory: 5,
} as const;

export interface MemoryEvaluationResult {
  level: MemoryPressureLevel;
  action: MemoryMitigationType | null;
  reason: string;
}

export function classifyMemoryPressure(
  sample?: ResourceSample | null
): MemoryPressureLevel {
  if (!sample) return 'normal';
  const pct = typeof sample.memoryPercent === 'number' ? sample.memoryPercent : 0;
  const mb = typeof sample.memoryMb === 'number' ? sample.memoryMb : 0;

  if (pct >= MEMORY_THRESHOLDS.softRefreshPercent || mb >= MEMORY_THRESHOLDS.softRefreshMb) {
    return 'critical';
  }
  if (pct >= MEMORY_THRESHOLDS.cacheClearPercent || mb >= MEMORY_THRESHOLDS.cacheClearMb) {
    return 'elevated';
  }
  return 'normal';
}

function formatMemoryReason(sample: ResourceSample): string {
  const parts: string[] = [];
  if (typeof sample.memoryPercent === 'number') {
    parts.push(`${Math.round(sample.memoryPercent)}% RAM`);
  }
  if (typeof sample.memoryMb === 'number') {
    parts.push(`${Math.round(sample.memoryMb)} MB`);
  }
  return parts.join(' · ') || 'High memory usage';
}

export function evaluateDeviceMemory(opts: {
  sample?: ResourceSample | null;
  lastCacheClearAt?: number;
  lastSoftRefreshAt?: number;
  now?: number;
}): MemoryEvaluationResult {
  const { sample, lastCacheClearAt = 0, lastSoftRefreshAt = 0, now = Date.now() } = opts;
  const level = classifyMemoryPressure(sample);

  if (level === 'normal' || !sample) {
    return { level: 'normal', action: null, reason: '' };
  }

  const reason = formatMemoryReason(sample);

  if (
    level === 'critical' &&
    now - lastSoftRefreshAt >= MEMORY_THRESHOLDS.softRefreshCooldownMs
  ) {
    return {
      level,
      action: 'soft_refresh',
      reason: `Critical memory (${reason}) — triggering soft refresh`,
    };
  }

  if (now - lastCacheClearAt >= MEMORY_THRESHOLDS.cacheClearCooldownMs) {
    return {
      level,
      action: 'clear_cache',
      reason: `Elevated memory (${reason}) — clearing non-essential cache`,
    };
  }

  return { level, action: null, reason: '' };
}

export function trimNonEssentialDeviceState(session: DeviceSession): number {
  let trimmedItems = 0;

  if (
    session.resourceHistory &&
    session.resourceHistory.length > MEMORY_THRESHOLDS.retainedHistorySamples
  ) {
    trimmedItems +=
      session.resourceHistory.length - MEMORY_THRESHOLDS.retainedHistorySamples;
    session.resourceHistory = session.resourceHistory.slice(
      -MEMORY_THRESHOLDS.retainedHistorySamples
    );
    session.latestResource =
      session.resourceHistory[session.resourceHistory.length - 1];
  }

  if (session.history.length > MEMORY_THRESHOLDS.retainedNavHistory) {
    const dropped = session.history.length - MEMORY_THRESHOLDS.retainedNavHistory;
    trimmedItems += dropped;
    session.history = session.history.slice(-MEMORY_THRESHOLDS.retainedNavHistory);
    session.historyIndex = Math.max(
      0,
      Math.min(session.history.length - 1, session.historyIndex - dropped)
    );
  }

  if (session.kind === 'emulated' && session.lastFramePng) {
    session.lastFramePng = undefined;
    trimmedItems += 1;
  }

  if (session.leadEvents && session.leadEvents.length > 12) {
    trimmedItems += session.leadEvents.length - 12;
    session.leadEvents = session.leadEvents.slice(-12);
  }

  return trimmedItems;
}

export function computeLiveFrameBudget(
  deviceCount: number,
  browserHeapRatio?: number
): number {
  let heapCap = 12;
  if (typeof browserHeapRatio === 'number') {
    if (browserHeapRatio >= 0.85) heapCap = 3;
    else if (browserHeapRatio >= 0.72) heapCap = 4;
    else if (browserHeapRatio >= 0.6) heapCap = 6;
  }

  let countCap = 12;
  if (deviceCount >= 700) countCap = 4;
  else if (deviceCount >= 350) countCap = 5;
  else if (deviceCount >= 200) countCap = 6;
  else if (deviceCount >= 100) countCap = 8;

  return Math.min(heapCap, countCap);
}

export function readBrowserHeapRatio(): number | undefined {
  if (typeof performance === 'undefined') return undefined;
  const mem = (
    performance as Performance & {
      memory?: { usedJSHeapSize?: number; jsHeapSizeLimit?: number };
    }
  ).memory;
  if (
    !mem ||
    typeof mem.usedJSHeapSize !== 'number' ||
    typeof mem.jsHeapSizeLimit !== 'number' ||
    mem.jsHeapSizeLimit <= 0
  ) {
    return undefined;
  }
  return mem.usedJSHeapSize / mem.jsHeapSizeLimit;
}

export interface ClientMemoryMonitorController {
  processServerGuard: (
    deviceId: string,
    guard?: DeviceMemoryGuardState,
    sample?: ResourceSample
  ) => { action: MemoryMitigationType; reason: string } | null;
  evaluateLocalSample: (
    deviceId: string,
    sample?: ResourceSample
  ) => { action: MemoryMitigationType; reason: string } | null;
  markDeviceRemoved: (deviceId: string) => void;
  resetAll: () => void;
}

export function createClientMemoryMonitor(): ClientMemoryMonitorController {
  const handledNonces = new Map<string, number>();
  const lastCacheClearByDevice = new Map<string, number>();
  const lastSoftRefreshByDevice = new Map<string, number>();

  return {
    processServerGuard(deviceId, guard) {
      const pending = guard?.pendingAction;
      if (!pending) return null;
      const prevNonce = handledNonces.get(deviceId) ?? 0;
      if (pending.nonce <= prevNonce) return null;
      handledNonces.set(deviceId, pending.nonce);

      const now = Date.now();
      if (pending.type === 'soft_refresh') {
        lastSoftRefreshByDevice.set(deviceId, now);
        lastCacheClearByDevice.set(deviceId, now);
      } else {
        lastCacheClearByDevice.set(deviceId, now);
      }
      return { action: pending.type, reason: pending.reason };
    },

    evaluateLocalSample(deviceId, sample) {
      const now = Date.now();
      const result = evaluateDeviceMemory({
        sample,
        lastCacheClearAt: lastCacheClearByDevice.get(deviceId) ?? 0,
        lastSoftRefreshAt: lastSoftRefreshByDevice.get(deviceId) ?? 0,
        now,
      });
      if (!result.action) return null;
      if (result.action === 'soft_refresh') {
        lastSoftRefreshByDevice.set(deviceId, now);
        lastCacheClearByDevice.set(deviceId, now);
      } else {
        lastCacheClearByDevice.set(deviceId, now);
      }
      return { action: result.action, reason: result.reason };
    },

    markDeviceRemoved(deviceId) {
      handledNonces.delete(deviceId);
      lastCacheClearByDevice.delete(deviceId);
      lastSoftRefreshByDevice.delete(deviceId);
    },

    resetAll() {
      handledNonces.clear();
      lastCacheClearByDevice.clear();
      lastSoftRefreshByDevice.clear();
    },
  };
}
