import type { SearchPeriodKey, SearchPeriodMetrics, SearchTrendPoint } from '../types.ts';

export interface SearchMetricEvent {
  timestamp: number;
  type: 'impression' | 'click';
  count: number;
  positionSum: number;
}

export const SEARCH_PERIOD_CONFIGS: Array<{
  key: SearchPeriodKey;
  label: string;
  windowMs: number;
  shortComparison: string;
}> = [
  { key: '1m', label: '1 min', windowMs: 60_000, shortComparison: 'previous 1m' },
  { key: '5m', label: '5 min', windowMs: 300_000, shortComparison: 'previous 5m' },
  { key: '15m', label: '15 min', windowMs: 900_000, shortComparison: 'previous 15m' },
  { key: '1h', label: '1 hour', windowMs: 3_600_000, shortComparison: 'previous 1h' },
  { key: '24h', label: '24 hours', windowMs: 86_400_000, shortComparison: 'previous 24h' },
];

const BUCKET_COUNT = 12;
const MAX_TIMELINE_EVENTS = 10_000;

export function pushSearchMetricEvent(
  events: SearchMetricEvent[],
  event: SearchMetricEvent
): void {
  events.push(event);
  if (events.length > MAX_TIMELINE_EVENTS) {
    events.splice(0, events.length - MAX_TIMELINE_EVENTS);
  }
}

function calcPercentChange(current: number, previous: number): number {
  if (previous > 0) {
    return Number((((current - previous) / previous) * 100).toFixed(1));
  }
  if (current > 0) return 100;
  return 0;
}

function formatBucketLabel(ts: number, windowMs: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (windowMs <= 300_000) {
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  return `${hh}:${mm}`;
}

export function buildSearchPeriods(
  events: SearchMetricEvent[],
  now = Date.now()
): Record<SearchPeriodKey, SearchPeriodMetrics> {
  const out = {} as Record<SearchPeriodKey, SearchPeriodMetrics>;

  for (const cfg of SEARCH_PERIOD_CONFIGS) {
    const windowMs = cfg.windowMs;
    const currentStart = now - windowMs;
    const prevStart = now - windowMs * 2;
    const bucketMs = windowMs / BUCKET_COUNT;

    let totalClicks = 0;
    let previousClicks = 0;
    let totalImpressions = 0;
    let previousImpressions = 0;
    let curPosSum = 0;
    let prevPosSum = 0;

    const bucketClicks = new Array<number>(BUCKET_COUNT).fill(0);
    const bucketImpressions = new Array<number>(BUCKET_COUNT).fill(0);
    const bucketPosSum = new Array<number>(BUCKET_COUNT).fill(0);

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.timestamp > now || ev.timestamp < prevStart) continue;

      if (ev.timestamp >= currentStart) {
        const idx = Math.min(
          BUCKET_COUNT - 1,
          Math.max(0, Math.floor((ev.timestamp - currentStart) / bucketMs))
        );
        if (ev.type === 'click') {
          totalClicks += ev.count;
          bucketClicks[idx] += ev.count;
        } else {
          totalImpressions += ev.count;
          curPosSum += ev.positionSum;
          bucketImpressions[idx] += ev.count;
          bucketPosSum[idx] += ev.positionSum;
        }
      } else {
        if (ev.type === 'click') {
          previousClicks += ev.count;
        } else {
          previousImpressions += ev.count;
          prevPosSum += ev.positionSum;
        }
      }
    }

    const averageCtr =
      totalImpressions > 0
        ? Number(Math.min(100, (totalClicks / totalImpressions) * 100).toFixed(1))
        : 0;
    const previousCtr =
      previousImpressions > 0
        ? Number(Math.min(100, (previousClicks / previousImpressions) * 100).toFixed(1))
        : 0;

    const averagePosition =
      totalImpressions > 0 ? Number((curPosSum / totalImpressions).toFixed(1)) : 0;
    const previousPosition =
      previousImpressions > 0 ? Number((prevPosSum / previousImpressions).toFixed(1)) : 0;

    const positionChange =
      averagePosition > 0 && previousPosition > 0
        ? Number((previousPosition - averagePosition).toFixed(1))
        : 0;

    const trend: SearchTrendPoint[] = [];
    for (let b = 0; b < BUCKET_COUNT; b++) {
      const bucketTs = Math.round(currentStart + (b + 1) * bucketMs);
      const bClicks = bucketClicks[b];
      const bImpr = bucketImpressions[b];
      const bCtr =
        bImpr > 0 ? Number(Math.min(100, (bClicks / bImpr) * 100).toFixed(1)) : 0;
      const bPos = bImpr > 0 ? Number((bucketPosSum[b] / bImpr).toFixed(1)) : 0;
      trend.push({
        timestamp: bucketTs,
        label: formatBucketLabel(bucketTs, windowMs),
        clicks: bClicks,
        impressions: bImpr,
        ctr: bCtr,
        avgPosition: bPos,
      });
    }

    out[cfg.key] = {
      period: cfg.key,
      windowMs,
      totalClicks,
      previousClicks,
      clicksChangePercent: calcPercentChange(totalClicks, previousClicks),
      totalImpressions,
      previousImpressions,
      impressionsChangePercent: calcPercentChange(totalImpressions, previousImpressions),
      averageCtr,
      previousCtr,
      ctrChangePercent: calcPercentChange(averageCtr, previousCtr),
      averagePosition,
      previousPosition,
      positionChange,
      trend,
    };
  }

  return out;
}
