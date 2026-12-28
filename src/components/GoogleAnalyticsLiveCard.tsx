import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertCircle, Globe, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  Ga4DailyPoint,
  Ga4RealtimeResponse,
  Ga4ReportResponse,
  GoogleApiErrorResponse,
} from '../types.ts';

interface ApiErrState {
  reason: string;
  hint?: string;
}

function extractApiError(err: unknown, fallback: string): ApiErrState {
  if (err && typeof err === 'object') {
    const payload = (err as { payload?: Partial<GoogleApiErrorResponse> }).payload;
    if (payload && typeof payload.reason === 'string' && payload.reason) {
      return { reason: payload.reason, hint: payload.hint };
    }
    if (err instanceof Error && err.message) {
      return { reason: err.message };
    }
  }
  return { reason: fallback };
}

function MiniTrendChart({ points }: { points: Ga4DailyPoint[] }) {
  if (points.length < 2) return null;
  const maxVal = Math.max(1, ...points.map((p) => p.screenPageViews));
  const width = 420;
  const height = 74;
  const pad = 6;
  const stepX = (width - pad * 2) / Math.max(1, points.length - 1);
  const path = points
    .map((p, i) => {
      const x = pad + i * stepX;
      const y = height - pad - (p.screenPageViews / maxVal) * (height - pad * 2);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const areaPath = `${path} L${(pad + (points.length - 1) * stepX).toFixed(1)},${height - pad} L${pad},${height - pad} Z`;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
        <span>Views trend (last 28 days)</span>
        <span className="font-mono tabular-nums">
          {points[0]?.date} → {points[points.length - 1]?.date}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-[74px] rounded-lg bg-neutral-50 dark:bg-[#0e1118] border border-neutral-200/70 dark:border-neutral-800"
        role="img"
        aria-label="GA4 28-day views trend"
      >
        <path d={areaPath} fill="rgba(37, 99, 235, 0.12)" />
        <path d={path} fill="none" stroke="#2563eb" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
    </div>
  );
}

export const GoogleAnalyticsLiveCard: React.FC = () => {
  const [realtime, setRealtime] = useState<Ga4RealtimeResponse | null>(null);
  const [report, setReport] = useState<Ga4ReportResponse | null>(null);
  const [error, setError] = useState<ApiErrState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const [rt, rep] = await Promise.all([api.getGa4Realtime(), api.getGa4Report()]);
      setRealtime(rt);
      setReport(rep);
      setError(null);
    } catch (err) {
      setError(extractApiError(err, 'Google Analytics 4 is not configured on the server.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Poll GA4 realtime every 25s only while connected
  useEffect(() => {
    if (!realtime || error) return;
    const timer = window.setInterval(() => {
      void api
        .getGa4Realtime()
        .then((rt) => setRealtime(rt))
        .catch(() => {
          // keep last known snapshot until manual refresh
        });
    }, 25_000);
    return () => window.clearInterval(timer);
  }, [realtime, error]);

  const updatedLabel = realtime?.updatedAt || report?.updatedAt
    ? new Date(realtime?.updatedAt || report?.updatedAt || 0).toLocaleTimeString()
    : '';

  return (
    <section
      aria-label="Google Analytics 4 real property data"
      className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-neutral-50 flex items-center gap-2">
              <Activity className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Google Analytics 4 · live
            </h2>
            {realtime && !error ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
                Read-only API
              </span>
            )}
            {updatedLabel && (
              <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                Updated {updatedLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Real data from the GA4 Data API (read-only). Realtime covers the last 30 minutes only; this panel never creates or inflates hits.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || refreshing}
          onClick={() => void loadData(true)}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0e1118] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh GA4
        </button>
      </div>

      {loading && !realtime && !error ? (
        <div className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
          Loading Google Analytics 4 data…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-neutral-700 dark:text-neutral-300">
            <p className="font-semibold text-neutral-900 dark:text-neutral-100">{error.reason}</p>
            {error.hint && <p className="text-neutral-600 dark:text-neutral-400">{error.hint}</p>}
            <p className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
              Server env vars: GOOGLE_SERVICE_ACCOUNT_JSON (or GOOGLE_APPLICATION_CREDENTIALS), GA4_PROPERTY_ID
            </p>
          </div>
        </div>
      ) : realtime && report ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            {/* Realtime (Last 30 min) */}
            <div className="lg:col-span-5 rounded-xl border border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/30 dark:bg-emerald-950/10 p-3.5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  Realtime · {realtime.windowLabel}
                </span>
                <span className="text-[10px] font-mono text-neutral-500">Property {realtime.propertyId}</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-lg bg-white dark:bg-[#0e1118] border border-neutral-200/70 dark:border-neutral-800 p-2.5">
                  <p className="text-[10px] text-neutral-500">Active users</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {realtime.totals.activeUsers.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0e1118] border border-neutral-200/70 dark:border-neutral-800 p-2.5">
                  <p className="text-[10px] text-neutral-500">Views</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {realtime.totals.screenPageViews.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#0e1118] border border-neutral-200/70 dark:border-neutral-800 p-2.5">
                  <p className="text-[10px] text-neutral-500">Events</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {realtime.totals.eventCount.toLocaleString()}
                  </p>
                </div>
              </div>
              {realtime.byCountry.length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 flex items-center gap-1">
                    <Globe className="w-3 h-3" /> Active by country
                  </p>
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-1">
                    {realtime.byCountry.slice(0, 6).map((c) => (
                      <div key={c.label} className="flex items-center justify-between text-xs">
                        <span className="text-neutral-700 dark:text-neutral-300 truncate">{c.label}</span>
                        <span className="font-mono tabular-nums font-medium text-neutral-900 dark:text-neutral-100">
                          {c.activeUsers.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Last 28 Days */}
            <div className="lg:col-span-7 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/40 dark:bg-[#0e1118]/60 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                  Last 28 days ({report.dateRange.startDate} → {report.dateRange.endDate})
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400 font-medium">
                  <ShieldCheck className="w-3 h-3" /> Official GA4 API
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-lg bg-white dark:bg-[#131720] border border-neutral-200/70 dark:border-neutral-800 p-2.5">
                  <p className="text-[10px] text-neutral-500">Active users</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {report.totals.activeUsers.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#131720] border border-neutral-200/70 dark:border-neutral-800 p-2.5">
                  <p className="text-[10px] text-neutral-500">Sessions</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {report.totals.sessions.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#131720] border border-neutral-200/70 dark:border-neutral-800 p-2.5">
                  <p className="text-[10px] text-neutral-500">Views</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {report.totals.screenPageViews.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-lg bg-white dark:bg-[#131720] border border-neutral-200/70 dark:border-neutral-800 p-2.5">
                  <p className="text-[10px] text-neutral-500">Event count</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {report.totals.eventCount.toLocaleString()}
                  </p>
                </div>
              </div>
              <MiniTrendChart points={report.daily} />
            </div>
          </div>

          {realtime.byPage.length > 0 && (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
              <div className="px-3.5 py-2 bg-neutral-50 dark:bg-[#0e1118] border-b border-neutral-200 dark:border-neutral-800 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                Active pages / screens (last 30 minutes)
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                      <th className="text-left font-medium px-3.5 py-2">Page / screen name</th>
                      <th className="text-right font-medium px-3.5 py-2">Active users</th>
                      <th className="text-right font-medium px-3.5 py-2">Views</th>
                    </tr>
                  </thead>
                  <tbody>
                    {realtime.byPage.slice(0, 8).map((row) => (
                      <tr key={row.label} className="border-b last:border-b-0 border-neutral-100 dark:border-neutral-800/70">
                        <td className="px-3.5 py-2 text-neutral-800 dark:text-neutral-200 truncate max-w-md">
                          {row.label}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                          {row.activeUsers.toLocaleString()}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                          {row.screenPageViews.toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
};
