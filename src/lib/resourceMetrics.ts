import type { HeartbeatPayload, ResourceSample } from '../types.ts';

export const RESOURCE_WINDOW_MS = 60_000;
const MAX_RESOURCE_SAMPLES = 35;

function toFiniteNumber(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function clampPercent(val: unknown): number | undefined {
  const n = toFiniteNumber(val);
  if (n === undefined) return undefined;
  return Math.max(0, Math.min(100, Math.round(n * 10) / 10));
}

function clampPositiveMb(val: unknown): number | undefined {
  const n = toFiniteNumber(val);
  if (n === undefined || n < 0) return undefined;
  return Math.round(n * 10) / 10;
}

export function extractResourceSample(
  payload: unknown,
  now = Date.now()
): ResourceSample | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const nested =
    (obj.resourceSample && typeof obj.resourceSample === 'object'
      ? (obj.resourceSample as Record<string, unknown>)
      : null) ||
    (obj.resources && typeof obj.resources === 'object'
      ? (obj.resources as Record<string, unknown>)
      : null);

  const cpuPercent = clampPercent(
    nested?.cpuPercent ?? nested?.cpu ?? obj.cpuPercent ?? obj.cpu
  );
  const memoryPercent = clampPercent(
    nested?.memoryPercent ?? nested?.memory ?? obj.memoryPercent ?? obj.memory
  );
  const memoryMb = clampPositiveMb(
    nested?.memoryMb ?? nested?.memMb ?? obj.memoryMb ?? obj.memMb
  );

  if (
    cpuPercent === undefined &&
    memoryPercent === undefined &&
    memoryMb === undefined
  ) {
    return null;
  }

  const rawTs = toFiniteNumber(nested?.timestamp);
  const timestamp =
    rawTs !== undefined && rawTs > 0 && rawTs <= now + 5000 ? rawTs : now;

  return {
    timestamp,
    ...(cpuPercent !== undefined ? { cpuPercent } : {}),
    ...(memoryPercent !== undefined ? { memoryPercent } : {}),
    ...(memoryMb !== undefined ? { memoryMb } : {}),
  };
}

export function appendResourceSample(
  existing: ResourceSample[] | undefined,
  sample: ResourceSample,
  now = Date.now()
): ResourceSample[] {
  const cutoff = now - RESOURCE_WINDOW_MS;
  const filtered = (existing || []).filter((item) => item.timestamp >= cutoff);
  filtered.push(sample);
  if (filtered.length > MAX_RESOURCE_SAMPLES) {
    return filtered.slice(filtered.length - MAX_RESOURCE_SAMPLES);
  }
  return filtered;
}

export function pruneResourceHistory(
  existing: ResourceSample[] | undefined,
  now = Date.now()
): ResourceSample[] {
  if (!existing || existing.length === 0) return [];
  const cutoff = now - RESOURCE_WINDOW_MS;
  return existing.filter((item) => item.timestamp >= cutoff);
}

export function extractHeartbeatResourceFields(
  payload: unknown
): Partial<HeartbeatPayload> {
  const sample = extractResourceSample(payload);
  if (!sample) return {};
  return {
    ...(sample.cpuPercent !== undefined ? { cpuPercent: sample.cpuPercent } : {}),
    ...(sample.memoryPercent !== undefined ? { memoryPercent: sample.memoryPercent } : {}),
    ...(sample.memoryMb !== undefined ? { memoryMb: sample.memoryMb } : {}),
  };
}
