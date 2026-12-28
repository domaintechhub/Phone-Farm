import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Globe, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.ts';
import type {
  Ga4DailyPoint,
  Ga4RealtimeResponse,
  Ga4ReportResponse,
  GoogleStatusResponse,
} from '../types.ts';
import { GoogleSetupCard, extractGoogleError } from './GoogleSetupCard.tsx';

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
  const [status, setStatus] = useState<GoogleStatusResponse | null>(null);
  const [realtime, setRealtime] = useState<Ga4RealtimeResponse | null>(null);
  const [report, setReport] = useState<Ga4ReportResponse | null>(null);
  const [error, setError] = useState<ReturnType<typeof extractGoogleError> | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const st = await api.getGoogleStatus();
      setStatus(st);
      if (!st.ga4Configured) {
        setRealtime(null);
        setReport(null);
        setError(null);
        return;
      }
      const [rt, rep] = await Promise.all([api.getGa4Realtime(), api.getGa4Report()]);
      setRealtime(rt);
      setReport(rep);
      setError(null);
    } catch (err) {
      setRealtime(null);
      setReport(null);
      setError(extractGoogleError(err, 'Unable to load Google Analytics 4 data.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Auto-refresh GA4 realtime every 30s while connected
  useEffect(() => {
    if (!realtime || error || !status?.ga4Configured) return;
    const timer = window.setInterval(() => {
      void api
        .getGa4Realtime()
        .then((rt) => setRealtime(rt))
        .catch(() => {
          // keep last known snapshot until next refresh
        });
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [realtime, error, status?.ga4Configured]);

  const updatedLabel = realtime?.updatedAt || report?.updatedAt
    ? new Date(realtime?.updatedAt || report?.updatedAt || 0).toLocaleTimeString()
    : '';
  const showSetup = !loading && (!status?.ga4Configured || Boolean(error) || !realtime || !report);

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
              GA4 · realtime · last 30 min
            </h2>
            {realtime && !error && status?.ga4Configured ? (
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
                Not connected
              </span>
            )}
            {updatedLabel && !showSetup && (
              <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                Updated {updatedLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Real data from the GA4 Data API (read-only). Realtime covers the last 30 minutes and refreshes every 30s; simulated devices in this dashboard do not create real GA4 hits.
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

      {loading && !realtime && !error && !status ? (
        <div className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
          Checking Google Analytics 4 connection…
        </div>
      ) : showSetup ? (
        <GoogleSetupCard
          scope="ga4"
          status={status}
          error={error}
          retrying={refreshing}
          onRetry={() => void loadData(true)}
        />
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
                  <p className="text-[10px] text-neutral-500">Users</p>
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
                  <p className="text-[10px] text-neutral-500">Events</p>
                  <p className="text-lg font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-50">
                    {report.totals.eventCount.toLocaleString()}
                  </p>
                </div>
              </div>
              <MiniTrendChart points={report.daily} />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
            {report.byPage.length > 0 && (
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                <div className="px-3.5 py-2 bg-neutral-50 dark:bg-[#0e1118] border-b border-neutral-200 dark:border-neutral-800 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                  Top pages (last 28 days)
                </div>
                <div className="overflow-x-auto max-h-60 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                        <th className="text-left font-medium px-3.5 py-2">Page path</th>
                        <th className="text-right font-medium px-3.5 py-2">Users</th>
                        <th className="text-right font-medium px-3.5 py-2">Views</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.byPage.slice(0, 10).map((row) => (
                        <tr key={row.label} className="border-b last:border-b-0 border-neutral-100 dark:border-neutral-800/70">
                          <td className="px-3.5 py-2 text-neutral-800 dark:text-neutral-200 truncate max-w-xs font-mono text-[11px]">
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

            {report.byCountry.length > 0 && (
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
                <div className="px-3.5 py-2 bg-neutral-50 dark:bg-[#0e1118] border-b border-neutral-200 dark:border-neutral-800 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                  Top countries (last 28 days)
                </div>
                <div className="overflow-x-auto max-h-60 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                        <th className="text-left font-medium px-3.5 py-2">Country</th>
                        <th className="text-right font-medium px-3.5 py-2">Users</th>
                        <th className="text-right font-medium px-3.5 py-2">Sessions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.byCountry.slice(0, 10).map((row) => (
                        <tr key={row.label} className="border-b last:border-b-0 border-neutral-100 dark:border-neutral-800/70">
                          <td className="px-3.5 py-2 text-neutral-800 dark:text-neutral-200 truncate">
                            {row.label}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                            {row.activeUsers.toLocaleString()}
                          </td>
                          <td className="px-3.5 py-2 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                            {(row.sessions ?? 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
};
