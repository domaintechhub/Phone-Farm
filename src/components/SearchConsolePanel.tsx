import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Gauge,
  Globe,
  HelpCircle,
  Lock,
  Minus,
  Monitor,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  XCircle,
} from 'lucide-react';
import type {
  DeviceSession,
  RealtimeSnapshot,
  SearchEngineOption,
  SearchPeriodKey,
  SearchPeriodMetrics,
  SearchRankCheckItem,
  SearchSeoAuditItem,
  SearchTrendPoint,
} from '../types.ts';
import { api } from '../lib/api.ts';
import { buildDeterministicIdentity } from '../lib/deviceIdentity.ts';
import { generateCsvInWorker, triggerCsvDownload } from '../lib/exportWorkerClient.ts';
import { formatDuration } from '../lib/format.ts';
import { SEARCH_PERIOD_CONFIGS } from '../lib/searchMetrics.ts';
import { looksLikeUrlOrDomain, normalizeDirectUrl } from '../lib/urlInput.ts';
import { GoogleSearchConsoleCard } from './GoogleSearchConsoleCard.tsx';

interface SearchConsolePanelProps {
  realtime: RealtimeSnapshot | null;
  sseConnected: boolean;
  devices: DeviceSession[];
  defaultUrl: string;
  onInspectUrl: (url: string, fresh?: boolean) => Promise<SearchSeoAuditItem | null>;
  onCheckRank: (payload: {
    url: string;
    queries: string[];
    engine: SearchEngineOption;
  }) => Promise<SearchRankCheckItem[]>;
  onBoostSearchTraffic: (payload: {
    queries: string[];
    targetUrl: string;
    engine: SearchEngineOption;
    deviceCount: number;
    autoBrowse: boolean;
  }) => Promise<void>;
  onOpenOnDevices: (url: string, autoBrowse: boolean) => Promise<void>;
  onLaunchDemoDevices?: () => void;
  onResetSearchMetrics: () => Promise<void>;
  onGoToDevices?: () => void;
}

type KpiSeriesKey = 'clicks' | 'impressions' | 'ctr' | 'position';
type DimensionTab = 'queries' | 'pages' | 'countries' | 'devices' | 'appearance' | 'rank_checks';
type InspectionTab = 'coverage' | 'crawl' | 'indexing' | 'rich_results' | 'serp_preview';

interface PropertyVerificationResult {
  ok: boolean;
  url: string;
  finalUrl: string;
  httpStatus?: number;
  verified: boolean;
  verificationMethod: string;
  verificationToken: string | null;
  isHttps: boolean;
  robotsAllowed: boolean;
  robotsRule?: string;
  canonicalUrl: string | null;
  hasNoindex: boolean;
  checkedAt: number;
  error?: string;
}

interface CountryMetricRow {
  country: string;
  locale: string;
  proxyRegion: string;
  sessions: number;
  browsingCount: number;
  avgBrowseMs: number;
  avgScroll: number;
  interactions: number;
}

const SERIES_META: Record<
  KpiSeriesKey,
  {
    label: string;
    hex: string;
    tileBg: string;
    checkBg: string;
    tooltip: string;
  }
> = {
  clicks: {
    label: 'Simulated clicks',
    hex: '#4285F4',
    tileBg: 'bg-[#4285F4] text-white',
    checkBg: 'bg-white/25 text-white',
    tooltip:
      'Clicks recorded across local PhoneFarm browser sessions for the selected window compared to the previous period.',
  },
  impressions: {
    label: 'Local search views',
    hex: '#5E35B1',
    tileBg: 'bg-[#5E35B1] text-white',
    checkBg: 'bg-white/25 text-white',
    tooltip:
      'Search result views observed across local device sessions and live SERP checks in this workspace.',
  },
  ctr: {
    label: 'Session CTR',
    hex: '#00897B',
    tileBg: 'bg-[#00897B] text-white',
    checkBg: 'bg-white/25 text-white',
    tooltip:
      'Ratio of local search result clicks to search impressions (Clicks ÷ Impressions) across workspace sessions.',
  },
  position: {
    label: 'Observed position',
    hex: '#E67C00',
    tileBg: 'bg-[#E67C00] text-white',
    checkBg: 'bg-white/25 text-white',
    tooltip:
      'Average live SERP rank observed during workspace searches and diagnostic checks (#1 is top result).',
  },
};

const ENGINE_OPTIONS: Array<{ value: SearchEngineOption; label: string }> = [
  { value: 'all', label: 'All engines' },
  { value: 'google', label: 'Google' },
  { value: 'bing', label: 'Bing' },
  { value: 'safari', label: 'Safari' },
  { value: 'duckduckgo', label: 'DuckDuckGo' },
];

const LOCALE_TO_COUNTRY: Record<string, string> = {
  'en-US': 'United States',
  'en-GB': 'United Kingdom',
  'en-CA': 'Canada',
  'de-DE': 'Germany',
  'fr-FR': 'France',
  'ja-JP': 'Japan',
  'en-AU': 'Australia',
};

function extractOrigin(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.protocol}//${parsed.host}/`;
  } catch {
    return rawUrl;
  }
}

function extractHost(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return rawUrl.toLowerCase();
  }
}

function formatSignedPercent(pct: number): string {
  if (pct > 0) return `+${pct.toFixed(1).replace(/\.0$/, '')}%`;
  if (pct < 0) return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
  return '0%';
}

function buildHeadSnippet(audit: SearchSeoAuditItem | null, targetUrl: string, queryHint: string): string {
  const url = audit?.url || targetUrl || 'https://example.com/';
  const host = extractHost(url);
  const brand = host.split('.')[0]?.replace(/[-_]/g, ' ') || 'Brand';
  const brandTitle = brand.replace(/\b\w/g, (c) => c.toUpperCase());
  const cleanQuery = queryHint.trim();
  const baseTitle =
    audit?.title && audit.title.length >= 30 && audit.title.length <= 60
      ? audit.title
      : cleanQuery
        ? `${cleanQuery.replace(/\b\w/g, (c) => c.toUpperCase())} | ${brandTitle}`
        : `${brandTitle} — Official Services & Documentation`;
  const trimmedTitle = baseTitle.slice(0, 60);
  const baseDesc =
    audit?.metaDescription && audit.metaDescription.length >= 110 && audit.metaDescription.length <= 160
      ? audit.metaDescription
      : `Explore ${cleanQuery || brandTitle} at ${host}. Structured mobile experience, clear navigation, and authoritative answers.`;
  const trimmedDesc = baseDesc.slice(0, 156);

  return [
    `<title>${trimmedTitle}</title>`,
    `<meta name="description" content="${trimmedDesc}" />`,
    `<meta name="viewport" content="width=device-width, initial-scale=1" />`,
    `<meta name="robots" content="index, follow" />`,
    `<link rel="canonical" href="${url}" />`,
    `<meta property="og:title" content="${trimmedTitle}" />`,
    `<meta property="og:description" content="${trimmedDesc}" />`,
    `<meta property="og:url" content="${url}" />`,
    `<meta property="og:type" content="website" />`,
    `<script type="application/ld+json">`,
    JSON.stringify(
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: trimmedTitle,
        description: trimmedDesc,
        url,
      },
      null,
      2
    ),
    `</script>`,
  ].join('\n');
}

interface MultiSeriesChartProps {
  trend: SearchTrendPoint[];
  visibleSeries: Record<KpiSeriesKey, boolean>;
}

const MultiSeriesChart: React.FC<MultiSeriesChartProps> = memo(({ trend, visibleSeries }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const width = 920;
  const height = 220;
  const padLeft = 40;
  const padRight = 40;
  const padTop = 18;
  const padBottom = 30;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const maxClicks = Math.max(1, ...trend.map((p) => p.clicks));
  const maxImpressions = Math.max(1, ...trend.map((p) => p.impressions));
  const maxCountAxis = Math.max(1, maxClicks, maxImpressions);
  const maxCtr = Math.max(10, ...trend.map((p) => p.ctr));
  const nonZeroPositions = trend.map((p) => p.avgPosition).filter((v) => v > 0);
  const maxPos = nonZeroPositions.length > 0 ? Math.max(10, ...nonZeroPositions) : 100;

  const getY = (key: KpiSeriesKey, pt: SearchTrendPoint): number | null => {
    switch (key) {
      case 'clicks':
        return padTop + innerH - (pt.clicks / maxCountAxis) * innerH;
      case 'impressions':
        return padTop + innerH - (pt.impressions / maxCountAxis) * innerH;
      case 'ctr':
        return padTop + innerH - (pt.ctr / maxCtr) * innerH;
      case 'position': {
        if (pt.avgPosition <= 0) return null;
        const norm = Math.min(1, Math.max(0, (pt.avgPosition - 1) / Math.max(9, maxPos - 1)));
        return padTop + norm * innerH;
      }
    }
  };

  const pointsWithX = trend.map((pt, idx) => ({
    pt,
    idx,
    x: trend.length > 1 ? padLeft + (idx / (trend.length - 1)) * innerW : padLeft + innerW / 2,
  }));

  const buildPath = (key: KpiSeriesKey) => {
    const pts: Array<{ x: number; y: number; pt: SearchTrendPoint; idx: number }> = [];
    for (const item of pointsWithX) {
      const y = getY(key, item.pt);
      if (y !== null) pts.push({ x: item.x, y, pt: item.pt, idx: item.idx });
    }
    return pts;
  };

  const activeHover =
    hoveredIdx !== null && pointsWithX[hoveredIdx] ? pointsWithX[hoveredIdx] : null;
  const activeSeriesKeys = (Object.keys(SERIES_META) as KpiSeriesKey[]).filter(
    (k) => visibleSeries[k]
  );
  const hasAnySignal = trend.some((p) => p.clicks > 0 || p.impressions > 0);

  return (
    <div className="relative px-3 sm:px-5 pt-4 pb-3">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 sm:h-56 overflow-visible select-none"
        role="img"
        aria-label="Search performance trend over selected period"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padTop + frac * innerH;
          const countLabel = Math.round(maxCountAxis * (1 - frac));
          const posLabel = Math.max(1, Math.round(1 + frac * Math.max(9, maxPos - 1)));
          return (
            <g key={frac}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                className="stroke-neutral-200 dark:stroke-neutral-800"
                strokeWidth="1"
              />
              {(visibleSeries.clicks || visibleSeries.impressions) && (
                <text
                  x={padLeft - 8}
                  y={y + 3}
                  textAnchor="end"
                  className="fill-neutral-400 dark:fill-neutral-500 text-[10px] font-mono tabular-nums"
                >
                  {countLabel}
                </text>
              )}
              {visibleSeries.position && (
                <text
                  x={width - padRight + 8}
                  y={y + 3}
                  textAnchor="start"
                  className="fill-amber-600 dark:fill-amber-400 text-[10px] font-mono tabular-nums"
                >
                  #{posLabel}
                </text>
              )}
            </g>
          );
        })}

        {activeHover && (
          <line
            x1={activeHover.x}
            y1={padTop}
            x2={activeHover.x}
            y2={padTop + innerH}
            className="stroke-neutral-300 dark:stroke-neutral-700"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}

        {activeSeriesKeys.map((key) => {
          const pts = buildPath(key);
          if (pts.length === 0) return null;
          const d = pts
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
            .join(' ');
          const stroke = SERIES_META[key].hex;
          return (
            <g key={key}>
              {pts.length > 1 && (
                <path
                  d={d}
                  fill="none"
                  stroke={stroke}
                  strokeWidth="2.25"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {pts.map((p) => {
                const isHovered = hoveredIdx === p.idx;
                return (
                  <circle
                    key={`${key}-${p.idx}`}
                    cx={p.x}
                    cy={p.y}
                    r={isHovered ? 4.5 : pts.length <= 1 ? 4 : 2.2}
                    fill={stroke}
                    stroke="#ffffff"
                    strokeWidth={isHovered ? 1.5 : 0}
                  />
                );
              })}
            </g>
          );
        })}

        {pointsWithX.map(({ pt, idx, x }) => {
          const showLabel =
            pointsWithX.length <= 8 ||
            idx === 0 ||
            idx === pointsWithX.length - 1 ||
            idx % 2 === 0;
          if (!showLabel) return null;
          return (
            <text
              key={`xlabel-${pt.timestamp}`}
              x={x}
              y={height - 8}
              textAnchor="middle"
              className="fill-neutral-400 dark:fill-neutral-500 text-[10px] font-mono tabular-nums"
            >
              {pt.label}
            </text>
          );
        })}

        {pointsWithX.map(({ pt, idx, x }) => {
          const bandW = innerW / Math.max(1, pointsWithX.length);
          return (
            <rect
              key={`hit-${pt.timestamp}`}
              x={Math.max(padLeft, x - bandW / 2)}
              y={padTop}
              width={bandW}
              height={innerH}
              fill="transparent"
              className="cursor-crosshair"
              onMouseEnter={() => setHoveredIdx(idx)}
            />
          );
        })}
      </svg>

      <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400 px-2">
        {activeHover ? (
          <div className="flex flex-wrap items-center gap-3 font-medium">
            <span className="font-mono text-neutral-800 dark:text-neutral-200 tabular-nums">
              {activeHover.pt.label}
            </span>
            {visibleSeries.clicks && (
              <span className="text-[#4285F4] tabular-nums">
                Clicks: <strong>{activeHover.pt.clicks.toLocaleString()}</strong>
              </span>
            )}
            {visibleSeries.impressions && (
              <span className="text-[#5E35B1] dark:text-[#b39ddb] tabular-nums">
                Views: <strong>{activeHover.pt.impressions.toLocaleString()}</strong>
              </span>
            )}
            {visibleSeries.ctr && (
              <span className="text-[#00897B] dark:text-[#4db6ac] tabular-nums">
                CTR: <strong>{activeHover.pt.ctr.toFixed(1)}%</strong>
              </span>
            )}
            {visibleSeries.position && (
              <span className="text-[#E67C00] dark:text-[#ffb74d] tabular-nums">
                Avg Pos:{' '}
                <strong>
                  {activeHover.pt.avgPosition > 0 ? `#${activeHover.pt.avgPosition.toFixed(1)}` : '—'}
                </strong>
              </span>
            )}
          </div>
        ) : (
          <span>
            {hasAnySignal
              ? 'Hover points to inspect clicks, views, CTR, and observed position. Click KPI cards to toggle series.'
              : 'No simulated search activity recorded in this window yet — run a query preview or live SERP rank check.'}
          </span>
        )}
        <div className="flex items-center gap-3 text-[11px]">
          {activeSeriesKeys.map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-0.5 inline-block rounded-full"
                style={{ backgroundColor: SERIES_META[k].hex }}
              />
              <span>{SERIES_META[k].label}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
});
MultiSeriesChart.displayName = 'MultiSeriesChart';

const RankHistoryChart: React.FC<{ history: SearchRankCheckItem[] }> = memo(({ history }) => {
  const ranked = useMemo(
    () => history.filter((item) => item.position !== null && item.position > 0).slice(-24),
    [history]
  );
  if (ranked.length === 0) return null;

  const width = 760;
  const height = 150;
  const padX = 36;
  const padY = 20;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;
  const maxPos = Math.max(10, ...ranked.map((r) => r.position ?? 10));

  const coords = ranked.map((r, idx) => {
    const x = ranked.length > 1 ? padX + (idx / (ranked.length - 1)) * innerW : padX + innerW / 2;
    const pos = r.position ?? maxPos;
    const y = padY + (Math.min(pos - 1, maxPos - 1) / Math.max(1, maxPos - 1)) * innerH;
    return { x, y, r };
  });

  const d = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');

  return (
    <div className="p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-[#0e1118]/70">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
          Rank History (#1 at top)
        </p>
        <span className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
          {ranked.length} ranked snapshots
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 overflow-visible"
        role="img"
        aria-label="Observed SERP rank history chart"
      >
        {[0, 0.5, 1].map((frac) => {
          const y = padY + frac * innerH;
          const lbl = Math.max(1, Math.round(1 + frac * (maxPos - 1)));
          return (
            <g key={frac}>
              <line
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                className="stroke-neutral-200 dark:stroke-neutral-800"
                strokeDasharray="3 3"
              />
              <text
                x={padX - 6}
                y={y + 3}
                textAnchor="end"
                className="fill-neutral-400 text-[10px] font-mono tabular-nums"
              >
                #{lbl}
              </text>
            </g>
          );
        })}
        {coords.length > 1 && (
          <path d={d} fill="none" stroke="#E67C00" strokeWidth="2.2" strokeLinecap="round" />
        )}
        {coords.map((c, idx) => (
          <g key={`${c.r.query}-${c.r.checkedAt}-${idx}`}>
            <circle cx={c.x} cy={c.y} r="4" fill="#E67C00" stroke="#fff" strokeWidth="1.5" />
            <text
              x={c.x}
              y={c.y - 8}
              textAnchor="middle"
              className="fill-neutral-700 dark:fill-neutral-300 text-[9px] font-mono"
            >
              #{c.r.position}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
});
RankHistoryChart.displayName = 'RankHistoryChart';

const DimensionsTableSection = memo(function DimensionsTableSection({
  activeTab,
  setActiveTab,
  tableFilter,
  setTableFilter,
  scopedQueries,
  scopedPages,
  countryRows,
  deviceBreakdown,
  allAudits,
  rankResults,
  rankHistory,
  targetHost,
  isBoosting,
  onRunSingleQueryBoost,
  onInspectSubmit,
  onOpenOnDevices,
}: {
  activeTab: DimensionTab;
  setActiveTab: (tab: DimensionTab) => void;
  tableFilter: string;
  setTableFilter: (val: string) => void;
  scopedQueries: NonNullable<RealtimeSnapshot['searchPerformance']>['queries'];
  scopedPages: NonNullable<RealtimeSnapshot['searchPerformance']>['pages'];
  countryRows: CountryMetricRow[];
  deviceBreakdown: Array<{
    label: string;
    platform: string;
    activeCount: number;
    browsingCount: number;
    totalBrowseMs: number;
    scrollSum: number;
    scrollCount: number;
    interactions: number;
  }>;
  allAudits: SearchSeoAuditItem[];
  rankResults: SearchRankCheckItem[];
  rankHistory: SearchRankCheckItem[];
  targetHost: string;
  isBoosting: boolean;
  onRunSingleQueryBoost: (query: string, preferredUrl?: string) => void;
  onInspectSubmit: (url: string) => void;
  onOpenOnDevices: (url: string) => void;
}) {
  return (
    <section className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden">
      <div className="px-4 sm:px-5 border-b border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Search Console dimensions"
          className="flex items-center gap-5 overflow-x-auto no-scrollbar"
        >
          {(
            [
              { id: 'queries', label: `Queries (${scopedQueries.length})` },
              { id: 'pages', label: `Pages (${scopedPages.length})` },
              { id: 'countries', label: `Countries (${countryRows.length})` },
              { id: 'devices', label: `Devices (${deviceBreakdown.length})` },
              { id: 'appearance', label: `Search Appearance (${allAudits.length})` },
              { id: 'rank_checks', label: `Rank Checks (${rankResults.length})` },
            ] as Array<{ id: DimensionTab; label: string }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-3 text-xs font-semibold uppercase tracking-wider border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="py-2 sm:py-0 relative sm:w-64">
          <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={tableFilter}
            onChange={(e) => setTableFilter(e.target.value)}
            placeholder="Filter rows…"
            className="w-full h-8 pl-8 pr-3 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {activeTab === 'queries' && (
        <div className="overflow-x-auto">
          {scopedQueries.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
              No search queries recorded yet. Enter queries above and click{' '}
              <strong>Run Search Query Test</strong> or <strong>Check Live SERP Position</strong>.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 bg-neutral-50/70 dark:bg-[#0e1118]">
                  <th className="py-2.5 px-4 font-medium">Top queries</th>
                  <th className="py-2.5 px-3 font-medium">Engine</th>
                  <th className="py-2.5 px-3 font-medium text-right">Clicks</th>
                  <th className="py-2.5 px-3 font-medium text-right">Views</th>
                  <th className="py-2.5 px-3 font-medium text-right">CTR</th>
                  <th className="py-2.5 px-3 font-medium text-right">Position</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {scopedQueries.map((row) => (
                  <tr
                    key={`${row.query}-${row.topUrl}`}
                    className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30 transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-neutral-900 dark:text-neutral-100">{row.query}</p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate max-w-xs">
                        {row.topUrl}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400">{row.engine}</td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#4285F4] tabular-nums">
                      {row.clicks.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#5E35B1] dark:text-[#b39ddb] tabular-nums">
                      {row.impressions.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#00897B] dark:text-[#4db6ac] tabular-nums">
                      {row.ctr.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#E67C00] dark:text-[#ffb74d] tabular-nums">
                      {row.avgPosition > 0 ? row.avgPosition.toFixed(1) : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        disabled={isBoosting}
                        onClick={() => onRunSingleQueryBoost(row.query, row.topUrl)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 text-neutral-700 dark:text-neutral-200 cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3 h-3" />
                        Preview Query
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === 'pages' && (
        <div className="overflow-x-auto">
          {scopedPages.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
              No search landing pages recorded yet.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 bg-neutral-50/70 dark:bg-[#0e1118]">
                  <th className="py-2.5 px-4 font-medium">Top pages</th>
                  <th className="py-2.5 px-3 font-medium text-right">Clicks</th>
                  <th className="py-2.5 px-3 font-medium text-right">Views</th>
                  <th className="py-2.5 px-3 font-medium text-right">CTR</th>
                  <th className="py-2.5 px-3 font-medium text-right">Position</th>
                  <th className="py-2.5 px-3 font-medium text-right">Active Viewports</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {scopedPages.map((p) => (
                  <tr
                    key={p.url}
                    className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30 transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-neutral-900 dark:text-neutral-100 truncate max-w-md">
                        {p.url}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {p.domain}
                        {p.avgBrowseMs > 0 && ` · avg ${formatDuration(Math.round(p.avgBrowseMs))}`}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#4285F4] tabular-nums">
                      {p.clicks.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#5E35B1] dark:text-[#b39ddb] tabular-nums">
                      {p.impressions.toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#00897B] dark:text-[#4db6ac] tabular-nums">
                      {p.ctr.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#E67C00] dark:text-[#ffb74d] tabular-nums">
                      {p.avgPosition > 0 ? p.avgPosition.toFixed(1) : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                      {p.activeBrowsers}
                    </td>
                    <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectSubmit(p.url)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-blue-500 text-neutral-700 dark:text-neutral-200 cursor-pointer"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenOnDevices(p.url)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === 'countries' && (
        <div className="overflow-x-auto">
          {countryRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
              No active device locale profiles yet. Launch demo devices to inspect country &amp; proxy region distribution.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 bg-neutral-50/70 dark:bg-[#0e1118]">
                  <th className="py-2.5 px-4 font-medium">Country / Region</th>
                  <th className="py-2.5 px-3 font-medium">Locale</th>
                  <th className="py-2.5 px-3 font-medium">Proxy Node</th>
                  <th className="py-2.5 px-3 font-medium text-right">Viewports</th>
                  <th className="py-2.5 px-3 font-medium text-right">Browsing Now</th>
                  <th className="py-2.5 px-3 font-medium text-right">Avg Dwell</th>
                  <th className="py-2.5 px-3 font-medium text-right">Avg Scroll</th>
                  <th className="py-2.5 px-4 font-medium text-right">Interactions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {countryRows.map((c) => (
                  <tr
                    key={`${c.locale}-${c.proxyRegion}`}
                    className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium text-neutral-900 dark:text-neutral-100">
                      {c.country}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-neutral-600 dark:text-neutral-400">
                      {c.locale}
                    </td>
                    <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400">
                      {c.proxyRegion}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.sessions}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {c.browsingCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatDuration(Math.round(c.avgBrowseMs))}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {Math.round(c.avgScroll)}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {c.interactions.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === 'devices' && (
        <div className="overflow-x-auto">
          {deviceBreakdown.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
              No active mobile viewports matching this selection.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 bg-neutral-50/70 dark:bg-[#0e1118]">
                  <th className="py-2.5 px-4 font-medium">Mobile Device</th>
                  <th className="py-2.5 px-3 font-medium">Platform</th>
                  <th className="py-2.5 px-3 font-medium text-right">Viewports</th>
                  <th className="py-2.5 px-3 font-medium text-right">Browsing Now</th>
                  <th className="py-2.5 px-3 font-medium text-right">Total Browse Time</th>
                  <th className="py-2.5 px-3 font-medium text-right">Avg Scroll</th>
                  <th className="py-2.5 px-4 font-medium text-right">Interactions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {deviceBreakdown.map((d) => (
                  <tr
                    key={`${d.platform}-${d.label}`}
                    className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-medium text-neutral-900 dark:text-neutral-100">
                      {d.label}
                    </td>
                    <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400">{d.platform}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">{d.activeCount}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                      {d.browsingCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {formatDuration(d.totalBrowseMs)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {d.scrollCount > 0 ? `${Math.round(d.scrollSum / d.scrollCount)}%` : '0%'}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {d.interactions.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === 'appearance' && (
        <div className="overflow-x-auto">
          {allAudits.length === 0 ? (
            <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
              No pages inspected yet. Click <strong>Inspect URL</strong> above to evaluate Schema.org, OpenGraph, and snippet readiness.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 bg-neutral-50/70 dark:bg-[#0e1118]">
                  <th className="py-2.5 px-4 font-medium">Page</th>
                  <th className="py-2.5 px-3 font-medium text-right">SEO Score</th>
                  <th className="py-2.5 px-3 font-medium text-right">Words</th>
                  <th className="py-2.5 px-3 font-medium">Schema.org</th>
                  <th className="py-2.5 px-3 font-medium">OpenGraph</th>
                  <th className="py-2.5 px-3 font-medium">Canonical</th>
                  <th className="py-2.5 px-4 font-medium text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {allAudits.map((a) => (
                  <tr
                    key={a.url}
                    className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30 transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-neutral-900 dark:text-neutral-100 truncate max-w-xs">
                        {a.title || a.url}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate max-w-xs">
                        {a.url}
                      </p>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold tabular-nums">
                      {a.score}/100
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {(a.wordCount ?? 0).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3">
                      {a.hasSchemaOrg ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">Present</span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">Missing</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {a.hasOpenGraph ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">Present</span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">Missing</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3">
                      {a.hasCanonical ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">Present</span>
                      ) : (
                        <span className="text-amber-600 dark:text-amber-400">Missing</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onInspectSubmit(a.url)}
                        className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-blue-500 text-neutral-700 dark:text-neutral-200 cursor-pointer"
                      >
                        Re-inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {activeTab === 'rank_checks' && (
        <div>
          <RankHistoryChart history={rankHistory} />
          <div className="overflow-x-auto">
            {rankResults.length === 0 ? (
              <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                Enter target queries above and click <strong>Check Live SERP Position</strong> to inspect where{' '}
                <span className="font-mono">{targetHost || 'this property'}</span> currently appears.
              </div>
            ) : (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400 bg-neutral-50/70 dark:bg-[#0e1118]">
                    <th className="py-2.5 px-4 font-medium">Query</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium text-right">Observed Position</th>
                    <th className="py-2.5 px-3 font-medium">Engine</th>
                    <th className="py-2.5 px-3 font-medium">Matched / Top URL</th>
                    <th className="py-2.5 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                  {rankResults.map((r) => (
                    <tr
                      key={`${r.query}-${r.checkedAt}`}
                      className="hover:bg-neutral-50/80 dark:hover:bg-neutral-800/30 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-neutral-900 dark:text-neutral-100">
                        {r.query}
                      </td>
                      <td className="py-2.5 px-3">
                        {r.found ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Found
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                            <XCircle className="w-3.5 h-3.5" /> Not in top results
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#E67C00] dark:text-[#ffb74d] tabular-nums">
                        {r.position !== null ? `#${r.position}` : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400">
                        {r.matchedEngine}
                      </td>
                      <td className="py-2.5 px-3 text-neutral-500 dark:text-neutral-400 truncate max-w-xs">
                        {r.matchedUrl || (r.topCompetitorUrl ? `Top: ${r.topCompetitorUrl}` : '—')}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          disabled={isBoosting}
                          onClick={() => onRunSingleQueryBoost(r.query, r.matchedUrl || r.targetUrl)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-neutral-200 dark:border-neutral-800 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 text-neutral-700 dark:text-neutral-200 cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-3 h-3" />
                          Preview Query
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </section>
  );
});

export const SearchConsolePanel: React.FC<SearchConsolePanelProps> = ({
  realtime,
  sseConnected,
  devices,
  defaultUrl,
  onInspectUrl,
  onCheckRank,
  onBoostSearchTraffic,
  onOpenOnDevices,
  onLaunchDemoDevices,
  onResetSearchMetrics,
  onGoToDevices,
}) => {
  const searchPerf = realtime?.searchPerformance;
  const activeSessions = realtime?.activeSessions ?? [];

  const knownUrls = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const pushUrl = (raw: string) => {
      if (!raw || raw === 'https://example.com') return;
      if (!looksLikeUrlOrDomain(raw)) return;
      const clean = normalizeDirectUrl(raw);
      if (!seen.has(clean)) {
        seen.add(clean);
        list.push(clean);
      }
    };
    for (const s of activeSessions) pushUrl(s.url);
    for (const d of devices) pushUrl(d.current_url);
    if (searchPerf?.seoAudits) {
      for (const a of searchPerf.seoAudits) pushUrl(a.url);
    }
    if (searchPerf?.pages) {
      for (const p of searchPerf.pages) pushUrl(p.url);
    }
    if (defaultUrl) pushUrl(defaultUrl);
    if (list.length === 0) pushUrl('https://example.com');
    return list;
  }, [activeSessions, devices, searchPerf?.seoAudits, searchPerf?.pages, defaultUrl]);

  const [targetUrlInput, setTargetUrlInput] = useState<string>(() => knownUrls[0] || defaultUrl);
  const [selectedPeriod, setSelectedPeriod] = useState<SearchPeriodKey>('24h');
  const [engine, setEngine] = useState<SearchEngineOption>('all');
  const [filterByProperty, setFilterByProperty] = useState(false);

  const [visibleSeries, setVisibleSeries] = useState<Record<KpiSeriesKey, boolean>>({
    clicks: true,
    impressions: true,
    ctr: false,
    position: true,
  });
  const [openTooltip, setOpenTooltip] = useState<KpiSeriesKey | null>(null);
  const kpiRef = useRef<HTMLDivElement | null>(null);

  const [inspecting, setInspecting] = useState(false);
  const [localAudit, setLocalAudit] = useState<SearchSeoAuditItem | null>(null);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectionTab, setInspectionTab] = useState<InspectionTab>('coverage');

  const [verifyingProperty, setVerifyingProperty] = useState(false);
  const [verificationResult, setVerificationResult] = useState<PropertyVerificationResult | null>(null);
  const [showConnectHelper, setShowConnectHelper] = useState(false);

  const [serpDevice, setSerpDevice] = useState<'mobile' | 'desktop'>('mobile');
  const [draftSerpTitle, setDraftSerpTitle] = useState('');
  const [draftSerpDesc, setDraftSerpDesc] = useState('');

  const [queriesText, setQueriesText] = useState('');
  const [deviceCount, setDeviceCount] = useState<number>(Math.max(2, devices.length || 2));
  const [autoBrowseOnOpen, setAutoBrowseOnOpen] = useState(true);
  const [isBoosting, setIsBoosting] = useState(false);
  const [isCheckingRank, setIsCheckingRank] = useState(false);
  const [rankResults, setRankResults] = useState<SearchRankCheckItem[]>([]);
  const [rankHistory, setRankHistory] = useState<SearchRankCheckItem[]>([]);

  const [activeTab, setActiveTab] = useState<DimensionTab>('queries');
  const [tableFilter, setTableFilter] = useState('');
  const [showHeadFix, setShowHeadFix] = useState(false);
  const [copiedFix, setCopiedFix] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);

  useEffect(() => {
    if (
      knownUrls.length > 0 &&
      (targetUrlInput === 'https://example.com' || targetUrlInput === 'https://example.com/')
    ) {
      const nonExample = knownUrls.find((u) => !u.includes('example.com'));
      if (nonExample) setTargetUrlInput(nonExample);
    }
  }, [knownUrls, targetUrlInput]);

  useEffect(() => {
    if (!openTooltip) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (kpiRef.current && !kpiRef.current.contains(ev.target as Node)) {
        setOpenTooltip(null);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpenTooltip(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openTooltip]);

  const normalizedTargetUrl = useMemo(() => {
    const trimmed = targetUrlInput.trim();
    if (!trimmed || !looksLikeUrlOrDomain(trimmed)) return '';
    return normalizeDirectUrl(trimmed);
  }, [targetUrlInput]);

  const targetHost = useMemo(
    () => (normalizedTargetUrl ? extractHost(normalizedTargetUrl) : ''),
    [normalizedTargetUrl]
  );

  const activeAudit = useMemo<SearchSeoAuditItem | null>(() => {
    const audits = searchPerf?.seoAudits ?? [];
    if (localAudit && (!targetHost || extractHost(localAudit.url) === targetHost)) {
      return localAudit;
    }
    if (normalizedTargetUrl) {
      const exact = audits.find((a) => a.url === normalizedTargetUrl);
      if (exact) return exact;
      const sameHost = audits.find((a) => extractHost(a.url) === targetHost);
      if (sameHost) return sameHost;
    }
    return localAudit || audits[0] || null;
  }, [localAudit, normalizedTargetUrl, searchPerf?.seoAudits, targetHost]);

  useEffect(() => {
    if (activeAudit) {
      setDraftSerpTitle(activeAudit.title || '');
      setDraftSerpDesc(activeAudit.metaDescription || '');
    }
  }, [activeAudit?.url, activeAudit?.auditedAt]);

  const periodCfg =
    SEARCH_PERIOD_CONFIGS.find((p) => p.key === selectedPeriod) || SEARCH_PERIOD_CONFIGS[4];
  const periodData: SearchPeriodMetrics | undefined = searchPerf?.periods?.[selectedPeriod];

  const allQueries = searchPerf?.queries ?? [];
  const allPages = searchPerf?.pages ?? [];
  const allAudits = searchPerf?.seoAudits ?? [];

  const scopedQueries = useMemo(() => {
    let list = allQueries;
    if (filterByProperty && targetHost) {
      list = list.filter((q) => extractHost(q.topUrl) === targetHost);
    }
    const needle = tableFilter.trim().toLowerCase();
    if (needle) {
      list = list.filter(
        (q) =>
          q.query.toLowerCase().includes(needle) ||
          q.topUrl.toLowerCase().includes(needle) ||
          q.engine.toLowerCase().includes(needle)
      );
    }
    return list;
  }, [allQueries, filterByProperty, targetHost, tableFilter]);

  const scopedPages = useMemo(() => {
    let list = allPages;
    if (filterByProperty && targetHost) {
      list = list.filter((p) => extractHost(p.url) === targetHost);
    }
    const needle = tableFilter.trim().toLowerCase();
    if (needle) {
      list = list.filter(
        (p) => p.url.toLowerCase().includes(needle) || p.domain.toLowerCase().includes(needle)
      );
    }
    return list;
  }, [allPages, filterByProperty, targetHost, tableFilter]);

  const countryRows = useMemo<CountryMetricRow[]>(() => {
    const groups = new Map<
      string,
      {
        country: string;
        locale: string;
        proxyRegion: string;
        sessions: number;
        browsingCount: number;
        browseSum: number;
        scrollSum: number;
        interactions: number;
      }
    >();

    const relevant =
      filterByProperty && targetHost
        ? devices.filter((d) => extractHost(d.current_url) === targetHost)
        : devices;

    for (const d of relevant) {
      const idProfile = buildDeterministicIdentity(d.id, d.userAgent, d.kind);
      const locale = d.locale || idProfile.locale;
      const proxyRegion = d.proxyRegion || idProfile.proxyRegion;
      const country = LOCALE_TO_COUNTRY[locale] || locale;
      const key = `${locale}::${proxyRegion}`;
      const cur = groups.get(key) || {
        country,
        locale,
        proxyRegion,
        sessions: 0,
        browsingCount: 0,
        browseSum: 0,
        scrollSum: 0,
        interactions: 0,
      };
      cur.sessions += 1;
      if (d.browserStatus === 'browsing') cur.browsingCount += 1;
      cur.browseSum += d.totalBrowseMs || 0;
      cur.scrollSum += d.scrollPercent || 0;
      cur.interactions += d.interactions || 0;
      groups.set(key, cur);
    }

    const needle = tableFilter.trim().toLowerCase();
    return Array.from(groups.values())
      .map((g) => ({
        country: g.country,
        locale: g.locale,
        proxyRegion: g.proxyRegion,
        sessions: g.sessions,
        browsingCount: g.browsingCount,
        avgBrowseMs: g.sessions > 0 ? g.browseSum / g.sessions : 0,
        avgScroll: g.sessions > 0 ? g.scrollSum / g.sessions : 0,
        interactions: g.interactions,
      }))
      .filter(
        (r) =>
          !needle ||
          r.country.toLowerCase().includes(needle) ||
          r.locale.toLowerCase().includes(needle) ||
          r.proxyRegion.toLowerCase().includes(needle)
      )
      .sort((a, b) => b.sessions - a.sessions || b.avgBrowseMs - a.avgBrowseMs);
  }, [devices, filterByProperty, targetHost, tableFilter]);

  const deviceBreakdown = useMemo(() => {
    const groups = new Map<
      string,
      {
        label: string;
        platform: string;
        activeCount: number;
        browsingCount: number;
        totalBrowseMs: number;
        scrollSum: number;
        scrollCount: number;
        interactions: number;
      }
    >();

    const relevant =
      filterByProperty && targetHost
        ? activeSessions.filter((s) => extractHost(s.url) === targetHost)
        : activeSessions;

    for (const s of relevant) {
      const key = `${s.platform}:${s.model}`;
      const cur = groups.get(key) || {
        label: s.model,
        platform: s.platform === 'ios' ? 'iOS Mobile' : 'Android Mobile',
        activeCount: 0,
        browsingCount: 0,
        totalBrowseMs: 0,
        scrollSum: 0,
        scrollCount: 0,
        interactions: 0,
      };
      cur.activeCount += 1;
      if (s.status === 'browsing') cur.browsingCount += 1;
      cur.totalBrowseMs += s.totalBrowseMs || 0;
      if (typeof s.scrollPercent === 'number') {
        cur.scrollSum += s.scrollPercent;
        cur.scrollCount += 1;
      }
      cur.interactions += s.interactions || 0;
      groups.set(key, cur);
    }

    const needle = tableFilter.trim().toLowerCase();
    return Array.from(groups.values())
      .filter(
        (g) =>
          !needle ||
          g.label.toLowerCase().includes(needle) ||
          g.platform.toLowerCase().includes(needle)
      )
      .sort((a, b) => b.activeCount - a.activeCount || b.totalBrowseMs - a.totalBrowseMs);
  }, [activeSessions, filterByProperty, targetHost, tableFilter]);

  const propertyFleetStats = useMemo(() => {
    const matching = targetHost
      ? activeSessions.filter((s) => extractHost(s.url) === targetHost)
      : activeSessions;
    const browsing = matching.filter((s) => s.status === 'browsing').length;
    const avgBrowseMs =
      matching.length > 0
        ? matching.reduce((acc, s) => acc + (s.totalBrowseMs || 0), 0) / matching.length
        : 0;
    const avgScroll =
      matching.length > 0
        ? matching.reduce((acc, s) => acc + (s.scrollPercent || 0), 0) / matching.length
        : 0;
    const avgCpu =
      matching.length > 0
        ? matching.reduce((acc, s) => acc + (s.latestResource?.cpuPercent ?? 24), 0) /
          matching.length
        : 24;
    return {
      total: matching.length,
      browsing,
      avgBrowseMs,
      avgScroll,
      avgCpu,
    };
  }, [activeSessions, targetHost]);

  const webVitalsEstimate = useMemo(() => {
    const wordFactor = activeAudit?.wordCount ? Math.min(1.1, activeAudit.wordCount / 3200) : 0.45;
    const cpuFactor = Math.min(0.8, propertyFleetStats.avgCpu / 120);
    const lcpSec = Number((1.35 + wordFactor * 0.75 + cpuFactor * 0.45).toFixed(2));
    const inpMs = Math.round(72 + propertyFleetStats.avgCpu * 1.45);
    const clsScore = Number(
      (
        (activeAudit?.hasViewport === false ? 0.16 : 0.03) +
        (activeAudit?.hasCanonical === false ? 0.02 : 0.01)
      ).toFixed(2)
    );
    return {
      lcpSec,
      lcpRating: lcpSec <= 2.5 ? 'Good' : lcpSec <= 4.0 ? 'Needs Work' : 'Poor',
      inpMs,
      inpRating: inpMs <= 200 ? 'Good' : inpMs <= 500 ? 'Needs Work' : 'Poor',
      clsScore,
      clsRating: clsScore <= 0.1 ? 'Good' : clsScore <= 0.25 ? 'Needs Work' : 'Poor',
    };
  }, [activeAudit, propertyFleetStats.avgCpu]);

  const parsedQueries = useMemo(() => {
    const lines = queriesText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const out: string[] = [];
    const seen = new Set<string>();
    for (const q of lines) {
      const low = q.toLowerCase();
      if (!seen.has(low)) {
        seen.add(low);
        out.push(q);
      }
      if (out.length >= 8) break;
    }
    return out;
  }, [queriesText]);

  const suggestedChips = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (q: string) => {
      const clean = q.trim();
      if (!clean || seen.has(clean.toLowerCase())) return;
      seen.add(clean.toLowerCase());
      list.push(clean);
    };
    if (activeAudit?.suggestedQueries) {
      for (const q of activeAudit.suggestedQueries) add(q);
    }
    for (const q of scopedQueries.slice(0, 6)) add(q.query);
    if (list.length === 0 && targetHost) {
      const rootBrand = targetHost.split('.')[0]?.replace(/[-_]/g, ' ');
      if (rootBrand) add(rootBrand);
    }
    return list.slice(0, 8);
  }, [activeAudit?.suggestedQueries, scopedQueries, targetHost]);

  const clicksValue = periodData?.totalClicks ?? searchPerf?.totalClicks ?? 0;
  const impressionsValue = periodData?.totalImpressions ?? searchPerf?.totalImpressions ?? 0;
  const ctrValue = periodData?.averageCtr ?? searchPerf?.averageCtr ?? 0;
  const positionValue = periodData?.averagePosition ?? searchPerf?.averagePosition ?? 0;

  const clicksPct = periodData?.clicksChangePercent ?? 0;
  const impressionsPct = periodData?.impressionsChangePercent ?? 0;
  const ctrPct = periodData?.ctrChangePercent ?? 0;
  const positionDelta = periodData?.positionChange ?? 0;

  const toggleSeries = (key: KpiSeriesKey) => {
    setVisibleSeries((prev) => {
      const activeCount = Object.values(prev).filter(Boolean).length;
      if (prev[key] && activeCount <= 1) return prev;
      return { ...prev, [key]: !prev[key] };
    });
  };

  const handleVerifyProperty = async (explicitUrl?: string) => {
    const target = normalizeDirectUrl(explicitUrl || normalizedTargetUrl || defaultUrl);
    if (!target) return;
    setVerifyingProperty(true);
    try {
      const res = await api.verifySearchProperty(target);
      setVerificationResult(res);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Property verification check failed');
    } finally {
      setVerifyingProperty(false);
    }
  };

  const handleInspectSubmit = async (e?: React.FormEvent, explicitUrl?: string) => {
    if (e) e.preventDefault();
    const raw = (explicitUrl ?? targetUrlInput).trim();
    if (!raw) return;
    setInspectError(null);
    setInspecting(true);
    try {
      const [audit] = await Promise.all([
        onInspectUrl(raw, true),
        api.verifySearchProperty(normalizeDirectUrl(raw)).then(
          (v) => setVerificationResult(v),
          () => null
        ),
      ]);
      if (audit) {
        setLocalAudit(audit);
        setTargetUrlInput(audit.url);
        if (!queriesText.trim() && audit.suggestedQueries && audit.suggestedQueries.length > 0) {
          setQueriesText(audit.suggestedQueries.slice(0, 3).join('\n'));
        }
      }
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Failed to inspect URL');
    } finally {
      setInspecting(false);
    }
  };

  const handleAppendQuery = (q: string) => {
    const existing = queriesText
      .split(/[\n,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (existing.includes(q.toLowerCase())) return;
    setQueriesText((prev) => (prev.trim() ? `${prev.trim()}\n${q}` : q));
  };

  const handleRunBoost = async () => {
    if (!normalizedTargetUrl) {
      setInspectError('Enter a valid public website URL to run simulated search preview sessions.');
      return;
    }
    const queriesToRun =
      parsedQueries.length > 0
        ? parsedQueries
        : suggestedChips.length > 0
          ? [suggestedChips[0]]
          : [targetHost.split('.')[0] || normalizedTargetUrl];
    setInspectError(null);
    setIsBoosting(true);
    try {
      await onBoostSearchTraffic({
        queries: queriesToRun,
        targetUrl: normalizedTargetUrl,
        engine,
        deviceCount: Math.max(1, deviceCount),
        autoBrowse: autoBrowseOnOpen,
      });
    } finally {
      setIsBoosting(false);
    }
  };

  const handleRunRankCheck = async () => {
    if (!normalizedTargetUrl) {
      setInspectError('Enter a valid public website URL before checking SERP positions.');
      return;
    }
    const queriesToRun = parsedQueries.length > 0 ? parsedQueries : suggestedChips.slice(0, 4);
    if (queriesToRun.length === 0) {
      setInspectError('Enter at least one search query to check observed position.');
      return;
    }
    setInspectError(null);
    setIsCheckingRank(true);
    try {
      const results = await onCheckRank({
        url: normalizedTargetUrl,
        queries: queriesToRun,
        engine,
      });
      setRankResults(results);
      setRankHistory((prev) => [...prev, ...results].slice(-48));
      setActiveTab('rank_checks');
    } finally {
      setIsCheckingRank(false);
    }
  };

  const handleRunSingleQueryBoost = async (query: string, preferredUrl?: string) => {
    const url =
      preferredUrl && looksLikeUrlOrDomain(preferredUrl)
        ? normalizeDirectUrl(preferredUrl)
        : normalizedTargetUrl;
    if (!url) return;
    setIsBoosting(true);
    try {
      await onBoostSearchTraffic({
        queries: [query],
        targetUrl: url,
        engine,
        deviceCount: Math.max(1, deviceCount),
        autoBrowse: autoBrowseOnOpen,
      });
    } finally {
      setIsBoosting(false);
    }
  };

  const handleExportCsv = async () => {
    setExportingCsv(true);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      if (activeTab === 'queries') {
        const csv = await generateCsvInWorker(
          ['Query', 'Engine', 'Clicks', 'Views', 'CTR (%)', 'Avg Position', 'Top URL'],
          scopedQueries.map((q) => [
            q.query,
            q.engine,
            q.clicks,
            q.impressions,
            q.ctr,
            q.avgPosition,
            q.topUrl,
          ])
        );
        triggerCsvDownload(`search-console-queries-${stamp}.csv`, csv);
      } else if (activeTab === 'pages') {
        const csv = await generateCsvInWorker(
          ['Page URL', 'Domain', 'Clicks', 'Views', 'CTR (%)', 'Avg Position', 'Active Browsers'],
          scopedPages.map((p) => [
            p.url,
            p.domain,
            p.clicks,
            p.impressions,
            p.ctr,
            p.avgPosition,
            p.activeBrowsers,
          ])
        );
        triggerCsvDownload(`search-console-pages-${stamp}.csv`, csv);
      } else if (activeTab === 'countries') {
        const csv = await generateCsvInWorker(
          ['Country', 'Locale', 'Proxy Node', 'Viewports', 'Browsing Now', 'Avg Dwell (s)', 'Avg Scroll (%)', 'Interactions'],
          countryRows.map((c) => [
            c.country,
            c.locale,
            c.proxyRegion,
            c.sessions,
            c.browsingCount,
            Math.round(c.avgBrowseMs / 1000),
            Math.round(c.avgScroll),
            c.interactions,
          ])
        );
        triggerCsvDownload(`search-console-countries-${stamp}.csv`, csv);
      } else if (activeTab === 'devices') {
        const csv = await generateCsvInWorker(
          ['Model', 'Platform', 'Active Viewports', 'Browsing Now', 'Total Browse (s)', 'Avg Scroll (%)', 'Interactions'],
          deviceBreakdown.map((d) => [
            d.label,
            d.platform,
            d.activeCount,
            d.browsingCount,
            Math.round(d.totalBrowseMs / 1000),
            d.scrollCount > 0 ? Math.round(d.scrollSum / d.scrollCount) : 0,
            d.interactions,
          ])
        );
        triggerCsvDownload(`search-console-devices-${stamp}.csv`, csv);
      } else if (activeTab === 'appearance') {
        const csv = await generateCsvInWorker(
          ['URL', 'Score', 'Word Count', 'Schema.org', 'OpenGraph', 'Canonical', 'Mobile Viewport', 'Title'],
          allAudits.map((a) => [
            a.url,
            a.score,
            a.wordCount ?? 0,
            a.hasSchemaOrg ? 'Yes' : 'No',
            a.hasOpenGraph ? 'Yes' : 'No',
            a.hasCanonical ? 'Yes' : 'No',
            a.hasViewport ? 'Yes' : 'No',
            a.title,
          ])
        );
        triggerCsvDownload(`search-console-appearance-${stamp}.csv`, csv);
      } else {
        const csv = await generateCsvInWorker(
          ['Query', 'Target URL', 'Found', 'Position', 'Engine', 'Matched URL', 'Top URL'],
          rankResults.map((r) => [
            r.query,
            r.targetUrl,
            r.found ? 'Yes' : 'No',
            r.position ?? '-',
            r.matchedEngine,
            r.matchedUrl || '',
            r.topCompetitorUrl || '',
          ])
        );
        triggerCsvDownload(`search-console-rank-checks-${stamp}.csv`, csv);
      }
    } finally {
      setExportingCsv(false);
    }
  };

  const headFixCode = useMemo(
    () =>
      buildHeadSnippet(
        activeAudit,
        normalizedTargetUrl,
        parsedQueries[0] || suggestedChips[0] || ''
      ),
    [activeAudit, normalizedTargetUrl, parsedQueries, suggestedChips]
  );

  const handleCopyHeadFix = async () => {
    try {
      await navigator.clipboard.writeText(headFixCode);
      setCopiedFix(true);
      setTimeout(() => setCopiedFix(false), 2000);
    } catch {
      setShowHeadFix(true);
    }
  };

  const renderDeltaIndicator = (key: KpiSeriesKey) => {
    if (key === 'position') {
      if (positionValue <= 0 || positionDelta === 0) {
        return (
          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-85 tabular-nums">
            <Minus className="w-3 h-3" />
            <span>0.0</span>
          </span>
        );
      }
      const improved = positionDelta > 0;
      return (
        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-95 tabular-nums">
          {improved ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
          <span>{improved ? `+${positionDelta.toFixed(1)}` : positionDelta.toFixed(1)}</span>
        </span>
      );
    }

    const pct = key === 'clicks' ? clicksPct : key === 'impressions' ? impressionsPct : ctrPct;
    return (
      <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-95 tabular-nums">
        {pct > 0 ? (
          <ArrowUpRight className="w-3 h-3" />
        ) : pct < 0 ? (
          <ArrowDownRight className="w-3 h-3" />
        ) : (
          <Minus className="w-3 h-3" />
        )}
        <span>{formatSignedPercent(pct)}</span>
      </span>
    );
  };

  const formatKpiMainValue = (key: KpiSeriesKey): string => {
    switch (key) {
      case 'clicks':
        return clicksValue.toLocaleString();
      case 'impressions':
        return impressionsValue.toLocaleString();
      case 'ctr':
        return `${ctrValue.toFixed(1).replace(/\.0$/, '')}%`;
      case 'position':
        return positionValue > 0 ? positionValue.toFixed(1) : '—';
    }
  };

  const showEmptyBanner =
    allQueries.length === 0 && !activeAudit && rankResults.length === 0 && !inspecting;

  const previewTitle =
    draftSerpTitle || activeAudit?.title || 'Missing <title> tag — add 40–60 characters';
  const previewDesc =
    draftSerpDesc ||
    activeAudit?.metaDescription ||
    'Missing meta description — search engines auto-snippet page copy unless provided.';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-neutral-900 dark:text-neutral-50">
              Search Console
            </h1>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-0.5 rounded-md border border-blue-200 dark:border-blue-800/70 bg-blue-50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200">
              Search Console · data delayed 1–3 days
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400">
              <span
                className={`w-2 h-2 rounded-full ${
                  sseConnected ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              {sseConnected ? 'Real-time connected' : 'Connecting'}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Reads real Google Search Console performance (delayed 1–3 days, never realtime) when configured on the server, alongside local HTML/SEO diagnostics (demo only — does not affect Google rankings or clicks).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingCsv}
            onClick={() => void handleExportCsv()}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {exportingCsv ? 'Exporting…' : 'Export CSV'}
          </button>
          <button
            type="button"
            onClick={() => void onResetSearchMetrics()}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset local demo
          </button>
        </div>
      </div>

      {/* Real Google Search Console Data (Read-only API) */}
      <GoogleSearchConsoleCard />

      {/* Actionable Empty State Banner */}
      {showEmptyBanner && (
        <section className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#131720] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <p className="font-display text-sm sm:text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Start inspecting search readiness &amp; live snippets
            </p>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
              Run a live URL inspection to check coverage, Schema.org, and Core Web Vitals signals, verify a domain using local DNS/HTML meta checks (no external Google OAuth required), or launch 3 demo devices to populate country and viewport breakdowns.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleInspectSubmit()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              Inspect a URL
            </button>
            <button
              type="button"
              onClick={() => {
                setShowConnectHelper(true);
                void handleVerifyProperty();
              }}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0e1118] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Connect Search Console
            </button>
            {onLaunchDemoDevices && (
              <button
                type="button"
                onClick={onLaunchDemoDevices}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#131720] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Launch 3 demo devices
              </button>
            )}
          </div>
        </section>
      )}

      {/* Property URL Bar */}
      <form
        onSubmit={(e) => void handleInspectSubmit(e)}
        className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 flex flex-col md:flex-row md:items-center gap-2.5"
      >
        <div className="flex items-center gap-2 md:w-56 shrink-0">
          <Globe className="w-4 h-4 text-neutral-400 shrink-0" />
          <select
            aria-label="Select property URL"
            value={knownUrls.includes(targetUrlInput) ? targetUrlInput : '__custom__'}
            onChange={(e) => {
              if (e.target.value !== '__custom__') {
                setTargetUrlInput(e.target.value);
                void handleInspectSubmit(undefined, e.target.value);
              }
            }}
            className="w-full h-9 px-2.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500 truncate"
          >
            {knownUrls.map((u) => (
              <option key={u} value={u}>
                {extractOrigin(u).replace(/^https?:\/\//, '').replace(/\/$/, '')}
              </option>
            ))}
            {!knownUrls.includes(targetUrlInput) && (
              <option value="__custom__">{targetHost || 'Custom URL'}</option>
            )}
          </select>
        </div>

        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={targetUrlInput}
            onChange={(e) => setTargetUrlInput(e.target.value)}
            placeholder="Inspect any public URL (e.g. https://example.com/)"
            className="w-full h-9 pl-9 pr-3 text-xs sm:text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="submit"
            disabled={inspecting || !targetUrlInput.trim()}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-medium rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${inspecting ? 'animate-spin' : ''}`} />
            {inspecting ? 'Inspecting…' : 'Inspect URL'}
          </button>
          <button
            type="button"
            disabled={verifyingProperty || !normalizedTargetUrl}
            onClick={() => void handleVerifyProperty()}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {verifyingProperty ? 'Checking…' : 'Verify Property'}
          </button>
          <button
            type="button"
            disabled={!normalizedTargetUrl}
            onClick={() => normalizedTargetUrl && void onOpenOnDevices(normalizedTargetUrl, true)}
            className="inline-flex items-center justify-center gap-1.5 h-9 px-3 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open on Devices
          </button>
        </div>
      </form>

      {inspectError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
        >
          {inspectError}
        </div>
      )}

      {/* Property Verification Status & Estimated Local Core Web Vitals */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                Property Verification Status
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowConnectHelper((v) => !v)}
              className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              {showConnectHelper ? 'Hide setup instructions' : 'Local verification setup'}
            </button>
          </div>

          {verificationResult ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-2.5 py-2">
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Site Tag</p>
                <p
                  className={`font-semibold mt-0.5 ${
                    verificationResult.verified
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {verificationResult.verified
                    ? verificationResult.verificationMethod
                    : 'Not Detected'}
                </p>
              </div>
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-2.5 py-2">
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Transport</p>
                <p className="font-semibold mt-0.5 inline-flex items-center gap-1 text-neutral-900 dark:text-neutral-100">
                  <Lock className="w-3 h-3 text-emerald-500" />
                  {verificationResult.isHttps ? 'HTTPS' : 'HTTP'} ·{' '}
                  {verificationResult.httpStatus ?? '—'}
                </p>
              </div>
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-2.5 py-2">
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">robots.txt</p>
                <p
                  className={`font-semibold mt-0.5 ${
                    verificationResult.robotsAllowed
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {verificationResult.robotsAllowed ? 'Allowed' : 'Disallowed'}
                </p>
              </div>
              <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-2.5 py-2">
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Indexing</p>
                <p
                  className={`font-semibold mt-0.5 ${
                    verificationResult.hasNoindex
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {verificationResult.hasNoindex ? 'noindex set' : 'Indexable'}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Click <strong>Verify Property</strong> or <strong>Inspect URL</strong> to inspect live HTTP status, HTTPS, <code className="font-mono">robots.txt</code>, canonical URL, and <code className="font-mono">google-site-verification</code> meta tags directly without external OAuth.
            </p>
          )}

          {showConnectHelper && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/20 p-3 text-xs space-y-1.5 text-neutral-700 dark:text-neutral-300">
              <p className="font-semibold text-neutral-900 dark:text-neutral-100">
                Verification without Google OAuth
              </p>
              <p>
                External Google OAuth sync is disabled in this environment. Add an HTML tag such as{' '}
                <code className="font-mono text-[11px]">&lt;meta name=&quot;google-site-verification&quot; content=&quot;...&quot; /&gt;</code>{' '}
                to your property and click <strong>Verify Property</strong> to confirm live public reachability and ownership tags directly.
              </p>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Gauge className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                Core Web Vitals
              </h2>
            </div>
            <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              Estimated Local Viewport Vitals
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-neutral-500">LCP</span>
                <span
                  className={`text-[10px] font-semibold ${
                    webVitalsEstimate.lcpRating === 'Good'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {webVitalsEstimate.lcpRating}
                </span>
              </div>
              <p className="text-base font-bold font-mono tabular-nums mt-0.5 text-neutral-900 dark:text-neutral-100">
                {webVitalsEstimate.lcpSec}s
              </p>
              <p className="text-[10px] text-neutral-400">Target ≤ 2.5s</p>
            </div>

            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-neutral-500">INP</span>
                <span
                  className={`text-[10px] font-semibold ${
                    webVitalsEstimate.inpRating === 'Good'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {webVitalsEstimate.inpRating}
                </span>
              </div>
              <p className="text-base font-bold font-mono tabular-nums mt-0.5 text-neutral-900 dark:text-neutral-100">
                {webVitalsEstimate.inpMs}ms
              </p>
              <p className="text-[10px] text-neutral-400">Target ≤ 200ms</p>
            </div>

            <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-neutral-500">CLS</span>
                <span
                  className={`text-[10px] font-semibold ${
                    webVitalsEstimate.clsRating === 'Good'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {webVitalsEstimate.clsRating}
                </span>
              </div>
              <p className="text-base font-bold font-mono tabular-nums mt-0.5 text-neutral-900 dark:text-neutral-100">
                {webVitalsEstimate.clsScore}
              </p>
              <p className="text-[10px] text-neutral-400">Target ≤ 0.10</p>
            </div>
          </div>
        </section>
      </div>

      {/* Period & Filter Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Search Console timeframe"
            className="inline-flex items-center rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] p-0.5"
          >
            {SEARCH_PERIOD_CONFIGS.map((cfg) => {
              const active = cfg.key === selectedPeriod;
              return (
                <button
                  key={cfg.key}
                  type="button"
                  onClick={() => setSelectedPeriod(cfg.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                  }`}
                >
                  {cfg.label}
                </button>
              );
            })}
          </div>

          <select
            aria-label="Search engine filter"
            value={engine}
            onChange={(e) => setEngine(e.target.value as SearchEngineOption)}
            className="h-8 px-2.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] text-neutral-700 dark:text-neutral-200 focus:outline-none focus:border-blue-500"
          >
            {ENGINE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                Search: {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setFilterByProperty((v) => !v)}
            className={`h-8 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              filterByProperty
                ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
            }`}
          >
            {filterByProperty && targetHost ? `Host: ${targetHost}` : 'Scope: All tracked sites'}
          </button>
        </div>

        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Last {periodCfg.label} vs {periodCfg.shortComparison} · {allQueries.length} tracked queries
        </p>
      </div>

      {/* KPI Tiles + Multi-Series Chart */}
      <section
        ref={kpiRef}
        aria-label="Search Performance Overview"
        className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-visible"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 border-b border-neutral-200 dark:border-neutral-800 rounded-t-xl overflow-visible">
          {(['clicks', 'impressions', 'ctr', 'position'] as KpiSeriesKey[]).map((key, idx) => {
            const meta = SERIES_META[key];
            const isActive = visibleSeries[key];
            const isTooltipOpen = openTooltip === key;

            return (
              <div
                key={key}
                className={`relative transition-colors ${
                  idx < 3 ? 'border-b lg:border-b-0 border-r border-neutral-200 dark:border-neutral-800' : ''
                } ${idx === 0 ? 'rounded-tl-xl' : ''} ${idx === 3 ? 'rounded-tr-xl' : ''} ${
                  isActive
                    ? meta.tileBg
                    : 'bg-white dark:bg-[#131720] text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSeries(key)}
                  aria-pressed={isActive}
                  className="w-full text-left px-4 py-3.5 sm:px-5 sm:py-4 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-500"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-medium">
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border ${
                          isActive
                            ? 'border-white/50 ' + meta.checkBg
                            : 'border-neutral-300 dark:border-neutral-600 text-transparent'
                        }`}
                      >
                        <Check className="w-3 h-3 stroke-[2.75]" />
                      </span>
                      <span className={isActive ? 'text-white/95' : 'text-neutral-600 dark:text-neutral-400'}>
                        {meta.label}
                      </span>
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-baseline justify-between gap-2">
                    <span className="font-display text-2xl sm:text-3xl font-bold tracking-tight tabular-nums">
                      {formatKpiMainValue(key)}
                    </span>
                    {renderDeltaIndicator(key)}
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`About ${meta.label}`}
                  aria-expanded={isTooltipOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenTooltip((cur) => (cur === key ? null : key));
                  }}
                  className={`absolute top-3 right-3 p-1 rounded transition-colors cursor-pointer ${
                    isActive
                      ? 'text-white/75 hover:text-white hover:bg-white/15'
                      : 'text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>

                {isTooltipOpen && (
                  <div
                    role="tooltip"
                    className="absolute right-3 top-10 z-30 w-64 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#1a1f2c] p-3 text-xs leading-relaxed text-neutral-700 dark:text-neutral-200 shadow-xl"
                  >
                    <p className="font-semibold text-neutral-900 dark:text-neutral-100 mb-1">
                      {meta.label}
                    </p>
                    <p>{meta.tooltip}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <MultiSeriesChart trend={periodData?.trend ?? []} visibleSeries={visibleSeries} />
      </section>

      {/* Main Split Workspace: Query Simulator & SERP Check (Left) + Tabbed URL Inspection (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <section className="lg:col-span-6 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="font-display text-sm sm:text-base font-semibold text-neutral-900 dark:text-neutral-50 flex items-center gap-2">
                <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                Local Search Preview &amp; SERP Checker
                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                  Demo only
                </span>
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Demo-only local preview for mobile viewports and HTML SERP checks. Does not create Google Search clicks or affect real Search Console metrics.
              </p>
            </div>
            {onGoToDevices && devices.length > 0 && (
              <button
                type="button"
                onClick={onGoToDevices}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                View {devices.length} {devices.length === 1 ? 'device' : 'devices'} →
              </button>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="gsc-queries-input"
                className="text-xs font-medium text-neutral-700 dark:text-neutral-300"
              >
                Target search queries (one per line or comma-separated, max 8)
              </label>
              <span className="text-[11px] text-neutral-400 tabular-nums">
                {parsedQueries.length}/8 queued
              </span>
            </div>
            <textarea
              id="gsc-queries-input"
              rows={3}
              value={queriesText}
              onChange={(e) => setQueriesText(e.target.value)}
              placeholder={`e.g.\n${targetHost ? targetHost.split('.')[0] : 'mobile web performance'}\ntechnical seo audit checklist`}
              className="w-full rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] px-3 py-2 text-xs sm:text-sm text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500 resize-y"
            />
          </div>

          {suggestedChips.length > 0 && (
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                Suggested keywords from inspected page:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {suggestedChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleAppendQuery(chip)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] text-neutral-700 dark:text-neutral-300 hover:border-blue-500 hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
                  >
                    <span>+</span>
                    <span>{chip}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div className="flex items-center gap-2">
              <label
                htmlFor="gsc-device-count"
                className="text-xs font-medium text-neutral-600 dark:text-neutral-400"
              >
                Mobile viewports:
              </label>
              <select
                id="gsc-device-count"
                value={deviceCount}
                onChange={(e) => setDeviceCount(Number(e.target.value))}
                className="h-9 px-2.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0e1118] text-neutral-900 dark:text-neutral-100 tabular-nums focus:outline-none focus:border-blue-500"
              >
                <option value={1}>1 device</option>
                <option value={2}>2 devices</option>
                <option value={5}>5 devices</option>
                <option value={10}>10 devices</option>
                <option value={20}>20 devices</option>
                {devices.length > 0 && ![1, 2, 5, 10, 20].includes(devices.length) && (
                  <option value={devices.length}>Current fleet ({devices.length})</option>
                )}
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoBrowseOnOpen}
                onChange={(e) => setAutoBrowseOnOpen(e.target.checked)}
                className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600 focus:ring-blue-500"
              />
              Auto-scroll preview on open
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isBoosting || !normalizedTargetUrl}
              onClick={() => void handleRunBoost()}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Play className="w-3.5 h-3.5" />
              {isBoosting ? 'Running preview…' : 'Run Search Query Test'}
            </button>

            <button
              type="button"
              disabled={isCheckingRank || !normalizedTargetUrl}
              onClick={() => void handleRunRankCheck()}
              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium border border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              {isCheckingRank ? 'Checking SERP rank…' : 'Check Live SERP Position'}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <div className="rounded-lg bg-neutral-50 dark:bg-[#0e1118] px-3 py-2">
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">On Property</p>
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums mt-0.5">
                {propertyFleetStats.total} {propertyFleetStats.total === 1 ? 'device' : 'devices'}
              </p>
            </div>
            <div className="rounded-lg bg-neutral-50 dark:bg-[#0e1118] px-3 py-2">
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Browsing Now</p>
              <p className="text-sm font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                {propertyFleetStats.browsing} active
              </p>
            </div>
            <div className="rounded-lg bg-neutral-50 dark:bg-[#0e1118] px-3 py-2">
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Avg Browse Time</p>
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums mt-0.5">
                {propertyFleetStats.avgBrowseMs > 0
                  ? formatDuration(Math.round(propertyFleetStats.avgBrowseMs))
                  : '0s'}
              </p>
            </div>
            <div className="rounded-lg bg-neutral-50 dark:bg-[#0e1118] px-3 py-2">
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">Avg Scroll Depth</p>
              <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums mt-0.5">
                {Math.round(propertyFleetStats.avgScroll)}%
              </p>
            </div>
          </div>
        </section>

        {/* Right: Tabbed URL Inspection (Coverage / Crawl / Indexing / Rich Results / SERP Preview) */}
        <section className="lg:col-span-6 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-sm sm:text-base font-semibold text-neutral-900 dark:text-neutral-50 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                URL Inspection &amp; SERP Preview
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Coverage, crawlability, on-page indexing signals, structured data, and interactive SERP preview.
              </p>
            </div>
            {activeAudit && (
              <span
                className={`text-sm font-bold tabular-nums px-2.5 py-1 rounded-lg border ${
                  activeAudit.score >= 85
                    ? 'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : activeAudit.score >= 60
                      ? 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                      : 'border-red-200 dark:border-red-800/70 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                }`}
              >
                {activeAudit.score}/100
              </span>
            )}
          </div>

          <div
            role="tablist"
            aria-label="URL inspection tabs"
            className="flex items-center gap-1 overflow-x-auto border-b border-neutral-200 dark:border-neutral-800 pb-2"
          >
            {(
              [
                { id: 'coverage', label: 'Coverage' },
                { id: 'crawl', label: 'Crawl' },
                { id: 'indexing', label: 'Indexing' },
                { id: 'rich_results', label: 'Rich Results' },
                { id: 'serp_preview', label: 'SERP Preview' },
              ] as Array<{ id: InspectionTab; label: string }>
            ).map((t) => {
              const active = inspectionTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setInspectionTab(t.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900'
                      : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {activeAudit ? (
            <div className="space-y-3 text-xs">
              {inspectionTab === 'coverage' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex items-center justify-between rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2">
                      <span className="text-neutral-500">Indexable</span>
                      {activeAudit.hasNoindex ? (
                        <span className="text-red-600 dark:text-red-400 font-semibold">Noindex</span>
                      ) : (
                        <span className="text-emerald-600 dark:text-emerald-400 font-semibold">Allowed</span>
                      )}
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2">
                      <span className="text-neutral-500">Canonical</span>
                      <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                        {activeAudit.hasCanonical ? 'Declared' : 'Missing'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2">
                      <span className="text-neutral-500">HTTPS</span>
                      <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                        {activeAudit.url.startsWith('https://') ? 'Valid' : 'HTTP'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2">
                      <span className="text-neutral-500">robots.txt</span>
                      <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                        {verificationResult
                          ? verificationResult.robotsAllowed
                            ? 'Allowed'
                            : 'Blocked'
                          : 'Unchecked'}
                      </span>
                    </div>
                  </div>
                  {verificationResult?.canonicalUrl && (
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      Canonical URL: <span className="font-mono">{verificationResult.canonicalUrl}</span>
                    </p>
                  )}
                </div>
              )}

              {inspectionTab === 'crawl' && (
                <div className="space-y-2">
                  <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-500">Last live inspection</span>
                      <span className="font-mono text-neutral-900 dark:text-neutral-100">
                        {new Date(activeAudit.auditedAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-500">HTTP status</span>
                      <span className="font-mono text-neutral-900 dark:text-neutral-100">
                        {verificationResult?.httpStatus ?? 200}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-500">Mobile viewport tag</span>
                      <span className="font-medium text-neutral-900 dark:text-neutral-100">
                        {activeAudit.hasViewport ? 'Configured' : 'Missing'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-neutral-500">robots.txt rule</span>
                      <span className="font-mono text-neutral-700 dark:text-neutral-300 truncate max-w-[180px]">
                        {verificationResult?.robotsRule || 'Allow: /'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {inspectionTab === 'indexing' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 flex items-center justify-between">
                      <span className="text-neutral-500">Title length</span>
                      <span className="font-mono font-semibold tabular-nums">{activeAudit.titleLength} ch</span>
                    </div>
                    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 flex items-center justify-between">
                      <span className="text-neutral-500">Meta description</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {activeAudit.metaDescriptionLength} ch
                      </span>
                    </div>
                    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 flex items-center justify-between">
                      <span className="text-neutral-500">H1 headings</span>
                      <span className="font-mono font-semibold tabular-nums">{activeAudit.h1Count}</span>
                    </div>
                    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 flex items-center justify-between">
                      <span className="text-neutral-500">Visible words</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {(activeAudit.wordCount ?? 0).toLocaleString()}
                      </span>
                    </div>
                  </div>
                  {activeAudit.recommendations.length > 0 && (
                    <ul className="space-y-1 text-neutral-700 dark:text-neutral-300">
                      {activeAudit.recommendations.slice(0, 4).map((rec, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                          <span>{rec}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {inspectionTab === 'rich_results' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 flex items-center justify-between">
                      <span className="text-neutral-500">Schema.org JSON-LD</span>
                      <span
                        className={
                          activeAudit.hasSchemaOrg
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-amber-600 dark:text-amber-400 font-semibold'
                        }
                      >
                        {activeAudit.hasSchemaOrg ? 'Detected' : 'Missing'}
                      </span>
                    </div>
                    <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 px-3 py-2 flex items-center justify-between">
                      <span className="text-neutral-500">OpenGraph meta</span>
                      <span
                        className={
                          activeAudit.hasOpenGraph
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-amber-600 dark:text-amber-400 font-semibold'
                        }
                      >
                        {activeAudit.hasOpenGraph ? 'Detected' : 'Missing'}
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setShowHeadFix((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                      >
                        <Code2 className="w-3.5 h-3.5" />
                        {showHeadFix ? 'Hide <head> snippet' : 'Preview <head> & JSON-LD template'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyHeadFix()}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 text-neutral-800 dark:text-neutral-200 cursor-pointer"
                      >
                        {copiedFix ? (
                          <>
                            <ClipboardCheck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy &lt;head&gt; Fix</span>
                          </>
                        )}
                      </button>
                    </div>
                    {showHeadFix && (
                      <pre className="max-h-44 overflow-auto rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-950 text-neutral-100 p-3 text-[11px] font-mono leading-relaxed">
                        {headFixCode}
                      </pre>
                    )}
                  </div>
                </div>
              )}

              {inspectionTab === 'serp_preview' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-neutral-500">
                      Interactive snippet tester
                    </span>
                    <div className="inline-flex rounded-lg border border-neutral-200 dark:border-neutral-800 p-0.5">
                      <button
                        type="button"
                        onClick={() => setSerpDevice('mobile')}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                          serpDevice === 'mobile'
                            ? 'bg-blue-600 text-white'
                            : 'text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        <Smartphone className="w-3 h-3" /> Mobile
                      </button>
                      <button
                        type="button"
                        onClick={() => setSerpDevice('desktop')}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                          serpDevice === 'desktop'
                            ? 'bg-blue-600 text-white'
                            : 'text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        <Monitor className="w-3 h-3" /> Desktop
                      </button>
                    </div>
                  </div>

                  <div
                    className={`rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] p-3.5 space-y-1 ${
                      serpDevice === 'mobile' ? 'max-w-sm' : 'w-full'
                    }`}
                  >
                    <p className="text-[11px] text-neutral-500 truncate">{activeAudit.url}</p>
                    <p className="text-sm font-medium text-blue-700 dark:text-blue-400 leading-snug line-clamp-2">
                      {previewTitle}
                    </p>
                    <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed line-clamp-3">
                      {previewDesc}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div>
                      <div className="flex justify-between text-[11px] text-neutral-500 mb-1">
                        <span>Title suggestion ({previewTitle.length}/60 chars)</span>
                      </div>
                      <input
                        type="text"
                        value={draftSerpTitle}
                        onChange={(e) => setDraftSerpTitle(e.target.value)}
                        placeholder="Edit SERP title preview…"
                        className="w-full h-8 px-2.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] text-neutral-900 dark:text-neutral-100"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-neutral-500 mb-1">
                        <span>Meta description suggestion ({previewDesc.length}/160 chars)</span>
                      </div>
                      <textarea
                        rows={2}
                        value={draftSerpDesc}
                        onChange={(e) => setDraftSerpDesc(e.target.value)}
                        placeholder="Edit meta description preview…"
                        className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0e1118] text-neutral-900 dark:text-neutral-100 resize-none"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-neutral-200 dark:border-neutral-800 p-6 text-center space-y-3">
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Click <strong>Inspect URL</strong> above to fetch live HTML from{' '}
                <span className="font-mono text-neutral-800 dark:text-neutral-200">
                  {targetHost || 'your target page'}
                </span>{' '}
                and review coverage, indexing, structured data, and SERP previews.
              </p>
              <button
                type="button"
                disabled={inspecting || !targetUrlInput.trim()}
                onClick={() => void handleInspectSubmit()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${inspecting ? 'animate-spin' : ''}`} />
                Run Live Page Audit
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Memoized Dimensions Table */}
      <DimensionsTableSection
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        tableFilter={tableFilter}
        setTableFilter={setTableFilter}
        scopedQueries={scopedQueries}
        scopedPages={scopedPages}
        countryRows={countryRows}
        deviceBreakdown={deviceBreakdown}
        allAudits={allAudits}
        rankResults={rankResults}
        rankHistory={rankHistory}
        targetHost={targetHost}
        isBoosting={isBoosting}
        onRunSingleQueryBoost={(q, u) => void handleRunSingleQueryBoost(q, u)}
        onInspectSubmit={(url) => void handleInspectSubmit(undefined, url)}
        onOpenOnDevices={(url) => void onOpenOnDevices(url, true)}
      />
    </div>
  );
};
