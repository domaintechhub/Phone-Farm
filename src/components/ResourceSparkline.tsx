import React, { useId } from 'react';
import type { ResourceSample } from '../types.ts';
import { RESOURCE_WINDOW_MS } from '../lib/resourceMetrics.ts';

interface ResourceSparklineProps {
  samples?: ResourceSample[];
  nowMs?: number;
  compact?: boolean;
  className?: string;
}

interface PlotPoint {
  x: number;
  y: number;
}

const SVG_W = 200;
const SVG_H = 34;
const PAD_X = 3;
const PAD_Y = 4;
const PLOT_W = SVG_W - PAD_X * 2;
const PLOT_H = SVG_H - PAD_Y * 2;
const BASE_Y = PAD_Y + PLOT_H;

function buildLinePath(points: PlotPoint[]): string {
  return points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
}

function buildAreaPath(points: PlotPoint[]): string {
  if (points.length < 2) return '';
  const first = points[0];
  const last = points[points.length - 1];
  return `M ${first.x.toFixed(1)} ${BASE_Y.toFixed(1)} ${points
    .map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')} L ${last.x.toFixed(1)} ${BASE_Y.toFixed(1)} Z`;
}

export const ResourceSparkline: React.FC<ResourceSparklineProps> = ({
  samples,
  nowMs,
  compact = false,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');

  if (!samples || samples.length === 0) return null;

  const latestTs = samples[samples.length - 1]?.timestamp ?? 0;
  const windowEnd = Math.max(nowMs ?? Date.now(), latestTs);
  const windowStart = windowEnd - RESOURCE_WINDOW_MS;

  const recent = samples
    .filter(
      (s) =>
        s.timestamp >= windowStart &&
        (typeof s.cpuPercent === 'number' ||
          typeof s.memoryPercent === 'number' ||
          typeof s.memoryMb === 'number')
    )
    .sort((a, b) => a.timestamp - b.timestamp);

  if (recent.length === 0) return null;

  const hasCpu = recent.some((s) => typeof s.cpuPercent === 'number');
  const hasMemPct = recent.some((s) => typeof s.memoryPercent === 'number');
  const hasMemMb = recent.some((s) => typeof s.memoryMb === 'number');
  const hasMem = hasMemPct || hasMemMb;

  if (!hasCpu && !hasMem) return null;

  const maxMb = hasMemMb
    ? Math.max(
        256,
        ...recent.map((s) => (typeof s.memoryMb === 'number' ? s.memoryMb : 0))
      ) * 1.15
    : 1;

  const toX = (ts: number) => {
    const ratio = (ts - windowStart) / RESOURCE_WINDOW_MS;
    const clamped = Math.max(0, Math.min(1, ratio));
    return PAD_X + clamped * PLOT_W;
  };

  const toY = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct));
    return PAD_Y + (1 - clamped / 100) * PLOT_H;
  };

  const cpuPoints: PlotPoint[] = recent
    .filter((s): s is ResourceSample & { cpuPercent: number } => typeof s.cpuPercent === 'number')
    .map((s) => ({ x: toX(s.timestamp), y: toY(s.cpuPercent) }));

  const memPoints: PlotPoint[] = recent
    .filter((s) => typeof s.memoryPercent === 'number' || typeof s.memoryMb === 'number')
    .map((s) => {
      const pct =
        typeof s.memoryPercent === 'number'
          ? s.memoryPercent
          : ((s.memoryMb ?? 0) / maxMb) * 100;
      return { x: toX(s.timestamp), y: toY(pct) };
    });

  const latestCpu = [...recent].reverse().find((s) => typeof s.cpuPercent === 'number')?.cpuPercent;
  const latestMemSample = [...recent]
    .reverse()
    .find((s) => typeof s.memoryPercent === 'number' || typeof s.memoryMb === 'number');

  const memLabel =
    typeof latestMemSample?.memoryPercent === 'number'
      ? `${Math.round(latestMemSample.memoryPercent)}%`
      : typeof latestMemSample?.memoryMb === 'number'
        ? `${Math.round(latestMemSample.memoryMb)} MB`
        : null;

  const cpuGradId = `pf-cpu-${uid}`;
  const memGradId = `pf-mem-${uid}`;

  const ariaSummary = [
    typeof latestCpu === 'number' ? `CPU ${Math.round(latestCpu)}%` : null,
    memLabel ? `Memory ${memLabel}` : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      className={`rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/75 dark:bg-[#0b0e14]/75 px-2.5 py-1.5 ${className}`}
    >
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums mb-1">
        <span className="uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
          60s load
        </span>
        <div className="flex items-center gap-2.5 min-w-0">
          {typeof latestCpu === 'number' && (
            <span className="inline-flex items-center gap-1 text-neutral-700 dark:text-neutral-300">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-blue-500" />
              CPU {Math.round(latestCpu)}%
            </span>
          )}
          {memLabel && (
            <span className="inline-flex items-center gap-1 text-neutral-700 dark:text-neutral-300">
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              MEM {memLabel}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${SVG_W} ${SVG_H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`Last 60 seconds resource usage: ${ariaSummary}`}
        className={`w-full block overflow-visible ${compact ? 'h-6' : 'h-8'}`}
      >
        <defs>
          <linearGradient id={cpuGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3b82f6" stopOpacity="0.24" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.01" />
          </linearGradient>
          <linearGradient id={memGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* 50% reference line */}
        <line
          x1={PAD_X}
          y1={PAD_Y + PLOT_H * 0.5}
          x2={PAD_X + PLOT_W}
          y2={PAD_Y + PLOT_H * 0.5}
          stroke="currentColor"
          strokeOpacity="0.12"
          strokeDasharray="2 3"
          strokeWidth="1"
          className="text-neutral-400 dark:text-neutral-600"
        />

        {/* Memory series (drawn behind CPU) */}
        {memPoints.length >= 2 && (
          <>
            <path d={buildAreaPath(memPoints)} fill={`url(#${memGradId})`} />
            <path
              d={buildLinePath(memPoints)}
              fill="none"
              stroke="#10b981"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {memPoints.length > 0 && (
          <circle
            cx={memPoints[memPoints.length - 1].x}
            cy={memPoints[memPoints.length - 1].y}
            r="2.2"
            fill="#10b981"
          />
        )}

        {/* CPU series */}
        {cpuPoints.length >= 2 && (
          <>
            <path d={buildAreaPath(cpuPoints)} fill={`url(#${cpuGradId})`} />
            <path
              d={buildLinePath(cpuPoints)}
              fill="none"
              stroke="#3b82f6"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        )}
        {cpuPoints.length > 0 && (
          <circle
            cx={cpuPoints[cpuPoints.length - 1].x}
            cy={cpuPoints[cpuPoints.length - 1].y}
            r="2.2"
            fill="#3b82f6"
          />
        )}
      </svg>
    </div>
  );
};
