import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Check, HelpCircle, Minus } from 'lucide-react';
import type {
  SearchPeriodKey,
  SearchPeriodMetrics,
  SearchPerformanceSnapshot,
  SearchTrendPoint,
} from '../types.ts';
import { SEARCH_PERIOD_CONFIGS } from '../lib/searchMetrics.ts';

interface SearchKpiCardsProps {
  searchPerf?: SearchPerformanceSnapshot;
  sseConnected: boolean;
}

type CardKey = 'clicks' | 'impressions' | 'ctr' | 'position';

const CARD_TOOLTIPS: Record<CardKey, string> = {
  clicks:
    'How many times users clicked your site in Google search results during the selected period. The percentage indicates the change in total clicks compared to the previous period. The small graph illustrates the trend of clicks within the selected period.',
  impressions:
    "How many times your site appeared in Google Search results for users during the selected period, even if they didn't click. The percentage indicates the change in total impressions compared to the previous period. The small graph illustrates the trend of impressions within the selected period.",
  ctr: 'The percentage of impressions that resulted in a click during the selected period. The percentage indicates the change in CTR compared to the previous period, and the small graph shows the trend.',
  position:
    'The average ranking position of your site in search results during the selected period (1 is highest). The delta shows rank change compared to the previous period, and the small graph shows the trend.',
};

interface SparklineProps {
  points: SearchTrendPoint[];
  metric: CardKey;
  strokeColor: string;
  fillColor: string;
  dotColor: string;
  invertY?: boolean;
  onHoverPoint: (idx: number | null) => void;
  hoveredIdx: number | null;
}

const MetricTrendSparkline: React.FC<SparklineProps> = ({
  points,
  metric,
  strokeColor,
  fillColor,
  dotColor,
  invertY = false,
  onHoverPoint,
  hoveredIdx,
}) => {
  const gradId = useId();
  const width = 180;
  const height = 40;
  const padX = 4;
  const padTop = 5;
  const padBottom = 5;
  const innerH = height - padTop - padBottom;
  const innerW = width - padX * 2;

  const getValue = (pt: SearchTrendPoint): number => {
    switch (metric) {
      case 'clicks':
        return pt.clicks;
      case 'impressions':
        return pt.impressions;
      case 'ctr':
        return pt.ctr;
      case 'position':
        return pt.avgPosition;
    }
  };

  const values = points.map(getValue);
  const nonZeroValues = values.filter((v) => v > 0);
  const maxVal = nonZeroValues.length > 0 ? Math.max(...nonZeroValues) : 0;
  const minVal = nonZeroValues.length > 0 ? Math.min(...nonZeroValues) : 0;

  const coords = points.map((pt, idx) => {
    const x =
      points.length > 1 ? padX + (idx / (points.length - 1)) * innerW : width / 2;
    const raw = getValue(pt);
    let y = height - padBottom;
    if (maxVal > 0) {
      if (metric === 'position') {
        if (raw <= 0) {
          y = height - padBottom;
        } else if (maxVal === minVal) {
          y = padTop + innerH * 0.45;
        } else {
          const norm = (raw - minVal) / (maxVal - minVal);
          y = invertY
            ? padTop + norm * innerH
            : height - padBottom - norm * innerH;
        }
      } else {
        const norm = raw / maxVal;
        y = height - padBottom - norm * innerH;
      }
    }
    return { x, y, pt, raw };
  });

  const linePath =
    coords.length > 0
      ? coords
          .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
          .join(' ')
      : '';

  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padBottom).toFixed(
          1
        )} L ${coords[0].x.toFixed(1)} ${(height - padBottom).toFixed(1)} Z`
      : '';

  const activePoint =
    hoveredIdx !== null && coords[hoveredIdx]
      ? coords[hoveredIdx]
      : coords[coords.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full h-10 overflow-visible select-none"
      role="img"
      aria-label={`${metric} trend graph`}
      onMouseLeave={() => onHoverPoint(null)}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={fillColor} stopOpacity="0.34" />
          <stop offset="100%" stopColor={fillColor} stopOpacity="0.03" />
        </linearGradient>
      </defs>

      <line
        x1={padX}
        y1={height - padBottom}
        x2={width - padX}
        y2={height - padBottom}
        stroke={strokeColor}
        strokeOpacity="0.22"
        strokeWidth="1"
      />

      {areaPath && maxVal > 0 && <path d={areaPath} fill={`url(#${gradId})`} />}

      {linePath && (
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}

      {activePoint && (maxVal > 0 || hoveredIdx !== null) && (
        <circle
          cx={activePoint.x}
          cy={activePoint.y}
          r={hoveredIdx !== null ? 3.2 : 2.3}
          fill={dotColor}
        />
      )}

      {coords.map((c, idx) => {
        const bandW = innerW / Math.max(1, coords.length);
        return (
          <rect
            key={c.pt.timestamp}
            x={Math.max(0, c.x - bandW / 2)}
            y={0}
            width={bandW}
            height={height}
            fill="transparent"
            className="cursor-crosshair"
            onMouseEnter={() => onHoverPoint(idx)}
          />
        );
      })}
    </svg>
  );
};

function formatSignedPercent(pct: number): string {
  if (pct > 0) return `+${pct.toFixed(1).replace(/\.0$/, '')}%`;
  if (pct < 0) return `${pct.toFixed(1).replace(/\.0$/, '')}%`;
  return '0%';
}

export const SearchKpiCards: React.FC<SearchKpiCardsProps> = ({
  searchPerf,
  sseConnected,
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<SearchPeriodKey>('15m');
  const [openTooltip, setOpenTooltip] = useState<CardKey | null>(null);
  const [hoveredBucket, setHoveredBucket] = useState<{
    card: CardKey;
    idx: number;
  } | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openTooltip) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(ev.target as Node)) {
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

  const periodCfg =
    SEARCH_PERIOD_CONFIGS.find((p) => p.key === selectedPeriod) ||
    SEARCH_PERIOD_CONFIGS[2];

  const periodData: SearchPeriodMetrics | undefined =
    searchPerf?.periods?.[selectedPeriod];

  const clicksValue = periodData?.totalClicks ?? searchPerf?.totalClicks ?? 0;
  const prevClicks = periodData?.previousClicks ?? 0;
  const clicksPct = periodData?.clicksChangePercent ?? 0;

  const impressionsValue =
    periodData?.totalImpressions ?? searchPerf?.totalImpressions ?? 0;
  const prevImpressions = periodData?.previousImpressions ?? 0;
  const impressionsPct = periodData?.impressionsChangePercent ?? 0;

  const ctrValue = periodData?.averageCtr ?? searchPerf?.averageCtr ?? 0;
  const prevCtr = periodData?.previousCtr ?? 0;
  const ctrPct = periodData?.ctrChangePercent ?? 0;

  const positionValue =
    periodData?.averagePosition ?? searchPerf?.averagePosition ?? 0;
  const prevPosition = periodData?.previousPosition ?? 0;
  const positionDelta = periodData?.positionChange ?? 0;

  const trendPoints: SearchTrendPoint[] = periodData?.trend ?? [];

  const renderTrendHoverCaption = (
    card: CardKey,
    fallbackText: string,
    formatPoint: (pt: SearchTrendPoint) => string
  ) => {
    if (
      hoveredBucket &&
      hoveredBucket.card === card &&
      trendPoints[hoveredBucket.idx]
    ) {
      const pt = trendPoints[hoveredBucket.idx];
      return `${pt.label} · ${formatPoint(pt)}`;
    }
    return fallbackText;
  };

  const renderDeltaBadge = (
    pct: number,
    isDarkText = false
  ): React.ReactNode => {
    const icon =
      pct > 0 ? (
        <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : pct < 0 ? (
        <ArrowDownRight className="w-3 h-3 shrink-0" aria-hidden="true" />
      ) : (
        <Minus className="w-3 h-3 shrink-0" aria-hidden="true" />
      );
    return (
      <span
        className={`inline-flex items-center gap-0.5 text-xs font-mono font-medium tabular-nums px-1.5 py-0.5 rounded-md ${
          isDarkText
            ? 'bg-neutral-950/12 text-neutral-950'
            : 'bg-white/18 text-white'
        }`}
      >
        {icon}
        <span>{formatSignedPercent(pct)}</span>
      </span>
    );
  };

  const renderHelpTrigger = (
    card: CardKey,
    label: string,
    isDarkText = false
  ) => {
    const isOpen = openTooltip === card;
    return (
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => setOpenTooltip((cur) => (cur === card ? null : card))}
          aria-expanded={isOpen}
          aria-label={`About ${label}`}
          title={`About ${label}`}
          className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
            isDarkText
              ? 'text-neutral-900/75 hover:text-neutral-950 hover:bg-neutral-950/10'
              : 'text-white/80 hover:text-white hover:bg-white/15'
          }`}
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {isOpen && (
          <div
            role="tooltip"
            className="absolute right-0 bottom-8 z-30 w-64 sm:w-72 max-w-[calc(100vw-3rem)] p-3.5 rounded-xl bg-neutral-900 text-neutral-100 border border-neutral-700 shadow-xl text-xs leading-relaxed text-left"
          >
            <div className="font-semibold text-white mb-1">{label}</div>
            <p className="text-neutral-300">{CARD_TOOLTIPS[card]}</p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div ref={barRef} className="space-y-3">
      {/* Period Selector & Comparison Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
            Selected period:
          </span>
          <div
            role="group"
            aria-label="Search performance time period"
            className="inline-flex items-center p-0.5 rounded-xl bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800"
          >
            {SEARCH_PERIOD_CONFIGS.map((cfg) => {
              const active = cfg.key === selectedPeriod;
              return (
                <button
                  key={cfg.key}
                  type="button"
                  onClick={() => setSelectedPeriod(cfg.key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-neutral-900 text-white dark:bg-blue-600 dark:text-white'
                      : 'text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white'
                  }`}
                >
                  {cfg.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
          {sseConnected && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
              aria-hidden="true"
            />
          )}
          <span>
            Comparing last {periodCfg.label} vs {periodCfg.shortComparison}
          </span>
        </div>
      </div>

      {/* Search Console-style 4-card KPI bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 overflow-visible rounded-2xl shadow-sm border border-neutral-200 dark:border-neutral-800">
        {/* 1. Total clicks */}
        <div className="p-5 bg-[#4285F4] text-white flex flex-col justify-between gap-2.5 rounded-t-2xl sm:rounded-tr-none sm:rounded-tl-2xl lg:rounded-l-2xl lg:rounded-tr-none">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-white/95">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 rounded-[3px] bg-white/90 text-[#4285F4] inline-flex items-center justify-center"
              >
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </span>
              <span>Total clicks</span>
            </span>
            {renderDeltaBadge(clicksPct)}
          </div>

          <div className="font-display text-3xl font-semibold tabular-nums leading-none">
            {clicksValue.toLocaleString()}
          </div>

          <MetricTrendSparkline
            points={trendPoints}
            metric="clicks"
            strokeColor="#ffffff"
            fillColor="#ffffff"
            dotColor="#ffffff"
            hoveredIdx={
              hoveredBucket?.card === 'clicks' ? hoveredBucket.idx : null
            }
            onHoverPoint={(idx) =>
              setHoveredBucket(idx === null ? null : { card: 'clicks', idx })
            }
          />

          <div className="flex items-center justify-between gap-2 text-[11px] text-white/85 tabular-nums">
            <span className="truncate">
              {renderTrendHoverCaption(
                'clicks',
                `Prev: ${prevClicks.toLocaleString()} · ${periodCfg.shortComparison}`,
                (pt) => `${pt.clicks} ${pt.clicks === 1 ? 'click' : 'clicks'}`
              )}
            </span>
            {renderHelpTrigger('clicks', 'Total clicks')}
          </div>
        </div>

        {/* 2. Total impressions */}
        <div className="p-5 bg-[#5E35B1] text-white flex flex-col justify-between gap-2.5 sm:rounded-tr-2xl lg:rounded-none">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-white/95">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 rounded-[3px] bg-white/90 text-[#5E35B1] inline-flex items-center justify-center"
              >
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </span>
              <span>Total impressions</span>
            </span>
            {renderDeltaBadge(impressionsPct)}
          </div>

          <div className="font-display text-3xl font-semibold tabular-nums leading-none">
            {impressionsValue.toLocaleString()}
          </div>

          <MetricTrendSparkline
            points={trendPoints}
            metric="impressions"
            strokeColor="#ffffff"
            fillColor="#ffffff"
            dotColor="#ffffff"
            hoveredIdx={
              hoveredBucket?.card === 'impressions' ? hoveredBucket.idx : null
            }
            onHoverPoint={(idx) =>
              setHoveredBucket(
                idx === null ? null : { card: 'impressions', idx }
              )
            }
          />

          <div className="flex items-center justify-between gap-2 text-[11px] text-white/85 tabular-nums">
            <span className="truncate">
              {renderTrendHoverCaption(
                'impressions',
                `Prev: ${prevImpressions.toLocaleString()} · ${periodCfg.shortComparison}`,
                (pt) =>
                  `${pt.impressions} ${
                    pt.impressions === 1 ? 'impression' : 'impressions'
                  }`
              )}
            </span>
            {renderHelpTrigger('impressions', 'Total impressions')}
          </div>
        </div>

        {/* 3. Average CTR */}
        <div className="p-5 bg-[#00897B] text-white flex flex-col justify-between gap-2.5 sm:rounded-bl-2xl lg:rounded-none">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-white/95">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 rounded-[3px] bg-white/90 text-[#00897B] inline-flex items-center justify-center"
              >
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </span>
              <span>Average CTR</span>
            </span>
            {renderDeltaBadge(ctrPct)}
          </div>

          <div className="font-display text-3xl font-semibold tabular-nums leading-none">
            {ctrValue.toFixed(1)}%
          </div>

          <MetricTrendSparkline
            points={trendPoints}
            metric="ctr"
            strokeColor="#ffffff"
            fillColor="#ffffff"
            dotColor="#ffffff"
            hoveredIdx={hoveredBucket?.card === 'ctr' ? hoveredBucket.idx : null}
            onHoverPoint={(idx) =>
              setHoveredBucket(idx === null ? null : { card: 'ctr', idx })
            }
          />

          <div className="flex items-center justify-between gap-2 text-[11px] text-white/85 tabular-nums">
            <span className="truncate">
              {renderTrendHoverCaption(
                'ctr',
                `Prev: ${prevCtr.toFixed(1)}% · ${periodCfg.shortComparison}`,
                (pt) => `${pt.ctr.toFixed(1)}% CTR`
              )}
            </span>
            {renderHelpTrigger('ctr', 'Average CTR')}
          </div>
        </div>

        {/* 4. Average position */}
        <div className="p-5 bg-[#FB8C00] text-neutral-950 flex flex-col justify-between gap-2.5 rounded-b-2xl sm:rounded-bl-none sm:rounded-br-2xl lg:rounded-r-2xl lg:rounded-bl-none">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-neutral-950/90">
            <span className="inline-flex items-center gap-2">
              <span
                aria-hidden="true"
                className="w-3.5 h-3.5 rounded-[3px] bg-neutral-950/85 text-[#FB8C00] inline-flex items-center justify-center"
              >
                <Check className="w-2.5 h-2.5 stroke-[3]" />
              </span>
              <span>Average position</span>
            </span>
            <span className="inline-flex items-center gap-0.5 text-xs font-mono font-medium tabular-nums px-1.5 py-0.5 rounded-md bg-neutral-950/12 text-neutral-950">
              {positionDelta > 0 ? (
                <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : positionDelta < 0 ? (
                <ArrowDownRight className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <Minus className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>
                {positionDelta > 0
                  ? `+${positionDelta.toFixed(1)}`
                  : positionDelta < 0
                    ? positionDelta.toFixed(1)
                    : '0'}
              </span>
            </span>
          </div>

          <div className="font-display text-3xl font-semibold tabular-nums leading-none">
            {positionValue > 0 ? positionValue.toFixed(1) : '—'}
          </div>

          <MetricTrendSparkline
            points={trendPoints}
            metric="position"
            strokeColor="#171717"
            fillColor="#171717"
            dotColor="#171717"
            invertY
            hoveredIdx={
              hoveredBucket?.card === 'position' ? hoveredBucket.idx : null
            }
            onHoverPoint={(idx) =>
              setHoveredBucket(idx === null ? null : { card: 'position', idx })
            }
          />

          <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-950/80 tabular-nums">
            <span className="truncate">
              {renderTrendHoverCaption(
                'position',
                `Prev: ${prevPosition > 0 ? prevPosition.toFixed(1) : '—'} · ${periodCfg.shortComparison}`,
                (pt) =>
                  pt.avgPosition > 0 ? `Pos ${pt.avgPosition.toFixed(1)}` : 'No results'
              )}
            </span>
            {renderHelpTrigger('position', 'Average position', true)}
          </div>
        </div>
      </div>
    </div>
  );
};
