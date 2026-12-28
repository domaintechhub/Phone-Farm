import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, Globe, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { GoogleApiErrorResponse, GscBreakdownRow, GscPerformanceResponse } from '../types.ts';

type GscTab = 'queries' | 'pages' | 'countries' | 'devices';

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

export const GoogleSearchConsoleCard: React.FC = () => {
  const [data, setData] = useState<GscPerformanceResponse | null>(null);
  const [error, setError] = useState<ApiErrState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<GscTab>('queries');
  const [filter, setFilter] = useState('');

  const loadData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.getGscPerformance(100);
      setData(res);
      setError(null);
    } catch (err) {
      setError(extractApiError(err, 'Google Search Console is not configured on the server.'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const rows: GscBreakdownRow[] = useMemo(() => {
    if (!data) return [];
    const base =
      tab === 'queries'
        ? data.queries
        : tab === 'pages'
          ? data.pages
          : tab === 'countries'
            ? data.countries
            : data.devices;
    const q = filter.trim().toLowerCase();
    if (!q) return base;
    return base.filter((r) => r.key.toLowerCase().includes(q));
  }, [data, tab, filter]);

  const updatedLabel = data?.updatedAt ? new Date(data.updatedAt).toLocaleTimeString() : '';

  const tabMeta: Array<{ id: GscTab; label: string; count: number }> = [
    { id: 'queries', label: 'Queries', count: data?.queries.length ?? 0 },
    { id: 'pages', label: 'Pages', count: data?.pages.length ?? 0 },
    { id: 'countries', label: 'Countries', count: data?.countries.length ?? 0 },
    { id: 'devices', label: 'Devices', count: data?.devices.length ?? 0 },
  ];

  return (
    <section
      aria-label="Google Search Console real property data"
      className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-neutral-50 flex items-center gap-2">
              <Globe className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Search Console · data delayed 1–3 days
            </h2>
            {data && !error ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                <ShieldCheck className="w-3 h-3" /> Official GSC API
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
            Real Google Search performance (last 3 months). Search Console data lags 1–3 days and is never realtime; this panel only reads existing data.
          </p>
        </div>

        <button
          type="button"
          disabled={loading || refreshing}
          onClick={() => void loadData(true)}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0e1118] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh GSC
        </button>
      </div>

      {loading && !data && !error ? (
        <div className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
          Loading Google Search Console data…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-neutral-700 dark:text-neutral-300">
            <p className="font-semibold text-neutral-900 dark:text-neutral-100">{error.reason}</p>
            {error.hint && <p className="text-neutral-600 dark:text-neutral-400">{error.hint}</p>}
            <p className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400">
              Server env vars: GOOGLE_SERVICE_ACCOUNT_JSON (or GOOGLE_APPLICATION_CREDENTIALS), GSC_SITE_URL
            </p>
          </div>
        </div>
      ) : data ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
            <span className="font-mono">{data.siteUrl}</span>
            <span className="font-mono tabular-nums">
              {data.dateRange.startDate} → {data.dateRange.endDate}
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="rounded-xl bg-[#4285F4] text-white p-3.5">
              <p className="text-[11px] opacity-90">Total clicks</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                {data.totals.clicks.toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl bg-[#5E35B1] text-white p-3.5">
              <p className="text-[11px] opacity-90">Total impressions</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                {data.totals.impressions.toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl bg-[#00897B] text-white p-3.5">
              <p className="text-[11px] opacity-90">Average CTR</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                {data.totals.ctr.toFixed(1).replace(/\.0$/, '')}%
              </p>
            </div>
            <div className="rounded-xl bg-[#E67C00] text-white p-3.5">
              <p className="text-[11px] opacity-90">Average position</p>
              <p className="text-2xl font-bold font-mono tabular-nums mt-0.5">
                {data.totals.position > 0 ? data.totals.position.toFixed(1) : '—'}
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-neutral-50 dark:bg-[#0e1118] border-b border-neutral-200 dark:border-neutral-800">
              <div className="flex items-center gap-1 flex-wrap" role="tablist">
                {tabMeta.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={tab === t.id}
                    onClick={() => setTab(t.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg cursor-pointer transition-colors ${
                      tab === t.id
                        ? 'bg-blue-600 text-white'
                        : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {t.label} <span className="opacity-75 font-mono">({t.count})</span>
                  </button>
                ))}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={`Filter ${tab}…`}
                  aria-label={`Filter Search Console ${tab}`}
                  className="h-7 pl-8 pr-2.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#131720] text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-500 w-44"
                />
              </div>
            </div>

            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-neutral-50 dark:bg-[#0e1118] border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                  <tr>
                    <th className="text-left font-medium px-3.5 py-2 capitalize">{tab === 'queries' ? 'Top query' : tab === 'pages' ? 'Page' : tab === 'countries' ? 'Country' : 'Device'}</th>
                    <th className="text-right font-medium px-3.5 py-2">Clicks</th>
                    <th className="text-right font-medium px-3.5 py-2">Impressions</th>
                    <th className="text-right font-medium px-3.5 py-2">CTR</th>
                    <th className="text-right font-medium px-3.5 py-2">Position</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3.5 py-6 text-center text-neutral-500 dark:text-neutral-400">
                        No rows returned for this view yet.
                      </td>
                    </tr>
                  ) : (
                    rows.map((row) => (
                      <tr
                        key={row.key}
                        className="border-b last:border-b-0 border-neutral-100 dark:border-neutral-800/70 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30"
                      >
                        <td className="px-3.5 py-2 font-medium text-neutral-900 dark:text-neutral-100 break-all max-w-md">
                          {row.key}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-blue-600 dark:text-blue-400 font-semibold">
                          {row.clicks.toLocaleString()}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                          {row.impressions.toLocaleString()}
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                          {row.ctr.toFixed(1).replace(/\.0$/, '')}%
                        </td>
                        <td className="px-3.5 py-2 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-400">
                          {row.position > 0 ? row.position.toFixed(1) : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
};
