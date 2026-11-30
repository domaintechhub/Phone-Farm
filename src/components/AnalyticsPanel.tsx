import React from 'react';
import type { RealtimeSnapshot } from '../types.ts';
import { formatDuration } from '../lib/format.ts';

interface AnalyticsPanelProps {
  realtime: RealtimeSnapshot | null;
  sseConnected: boolean;
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  realtime,
  sseConnected,
}) => {
  const openedLinksCount = realtime?.byUrl.length ?? 0;
  const openViewportsCount = realtime?.activeDevices ?? 0;
  const activeBrowsersCount = realtime?.activeBrowsers ?? 0;
  const totalOpensCount = realtime?.totalOpens ?? 0;
  const totalBrowseMs = realtime?.totalBrowseMs ?? 0;
  const avgBrowseMs = openViewportsCount > 0 ? Math.round(totalBrowseMs / openViewportsCount) : 0;
  const idleViewportsCount = Math.max(0, openViewportsCount - activeBrowsersCount);
  const activeSessions = realtime?.activeSessions ?? [];

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
          Live Link Activity
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Real-time active browsers, live time on page, and opened links streamed from active viewports.
        </p>
      </div>

      {/* Live Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 dark:divide-neutral-800">
        <div className="p-5">
          <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
            {sseConnected && (
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full ${
                  activeBrowsersCount > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-emerald-500'
                }`}
              />
            )}
            <span>Active browsers / viewports</span>
          </div>
          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
            {activeBrowsersCount} / {openViewportsCount}
          </div>
          <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1">
            {openViewportsCount === 0
              ? 'No phones launched yet'
              : activeBrowsersCount === 0
                ? 'Viewports idle or loading'
                : idleViewportsCount === 0
                  ? `All ${activeBrowsersCount} ${activeBrowsersCount === 1 ? 'browser' : 'browsers'} active`
                  : `${activeBrowsersCount} browsing · ${idleViewportsCount} idle/standby`}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Live browsing time
          </div>
          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
            {formatDuration(totalBrowseMs)}
          </div>
          <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 tabular-nums">
            {totalBrowseMs === 0
              ? 'Starts counting when a page loads'
              : openViewportsCount > 1
                ? `Avg ${formatDuration(avgBrowseMs)} per viewport across ${openViewportsCount}`
                : 'Real elapsed viewport browse time'}
          </div>
        </div>

        <div className="p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Opened links / opens
          </div>
          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
            {openedLinksCount} / {totalOpensCount}
          </div>
          <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1">
            {totalOpensCount === 0
              ? 'Waiting for first navigation'
              : `${openedLinksCount} ${openedLinksCount === 1 ? 'URL' : 'URLs'} · ${totalOpensCount} total opens`}
          </div>
        </div>
      </div>

      {/* Live Active Browser Sessions */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
            Live Browser Sessions
          </h2>
          <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
            {activeBrowsersCount} active · {openViewportsCount} open
          </span>
        </div>

        {activeSessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
            No phone browsers are open. Launch one or more phones to time real-time browsing sessions.
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-[460px] overflow-y-auto">
            {activeSessions.map((session) => (
              <div
                key={session.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-neutral-50 dark:hover:bg-neutral-900/40 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        session.status === 'browsing'
                          ? 'bg-emerald-500 animate-pulse'
                          : session.status === 'loading'
                            ? 'bg-amber-400'
                            : 'bg-neutral-400'
                      }`}
                    />
                    <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {session.name}
                    </span>
                    <span className="text-xs text-neutral-400 dark:text-neutral-500 font-mono">
                      {session.status === 'browsing'
                        ? 'Browsing live'
                        : session.status === 'loading'
                          ? 'Loading'
                          : 'Idle'}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate mt-0.5 pl-4">
                    {session.pageTitle ? `${session.pageTitle} — ${session.url}` : session.url}
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0 text-neutral-700 dark:text-neutral-300 pl-4 sm:pl-0">
                  <span
                    className="font-semibold text-neutral-900 dark:text-neutral-100"
                    title={
                      session.totalBrowseMs > session.activeBrowseMs
                        ? `Current page: ${formatDuration(session.activeBrowseMs)} · Session total: ${formatDuration(session.totalBrowseMs)}`
                        : undefined
                    }
                  >
                    {formatDuration(session.activeBrowseMs)}
                  </span>
                  <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                  <span>{session.scrollPercent}% scroll</span>
                  <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                  <span>
                    {session.interactions} {session.interactions === 1 ? 'action' : 'actions'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Opened links breakdown */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
            Opened Links
          </h2>
          <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
            {openedLinksCount} {openedLinksCount === 1 ? 'URL' : 'URLs'}
          </span>
        </div>

        {!realtime || realtime.byUrl.length === 0 ? (
          <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
            No links have been opened yet. Launch a device and open a URL to track live counts here.
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {realtime.byUrl.map((item) => (
              <div
                key={item.url}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-neutral-50 dark:hover:bg-neutral-900/40 transition-colors"
              >
                <div className="min-w-0">
                  <div className="text-sm font-mono text-neutral-900 dark:text-neutral-100 truncate">
                    {item.url}
                  </div>
                  {item.detectedTrackers.length > 0 && (
                    <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                      Detected in page:{' '}
                      {item.detectedTrackers
                        .map((t) => (t.id ? `${t.provider} (${t.id})` : t.provider))
                        .join(' · ')}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0 text-neutral-600 dark:text-neutral-300 flex-wrap">
                  <span>{item.activeBrowsers} browsing</span>
                  <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                  <span>{item.activeDevices} viewports</span>
                  <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                  <span>{formatDuration(item.totalBrowseMs)}</span>
                  <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                  <span>{item.totalHits} opens</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Link Opens Feed */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
            Recent Link Activity
          </h2>
          <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Live stream
          </span>
        </div>

        {!realtime || realtime.recentHits.length === 0 ? (
          <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
            No navigation events recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {realtime.recentHits.map((hit) => (
              <div
                key={hit.id}
                className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="font-mono text-neutral-400 tabular-nums shrink-0">
                    {new Date(hit.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                  <span className="font-medium text-neutral-900 dark:text-neutral-100 shrink-0">
                    {hit.deviceName}
                  </span>
                  <span className="text-neutral-400 dark:text-neutral-500 font-mono shrink-0">
                    {hit.eventType === 'loaded' ? 'browsing' : 'opened'}
                  </span>
                  <span className="font-mono text-neutral-500 dark:text-neutral-400 truncate">
                    {hit.url}
                  </span>
                </div>
                {hit.detectedTrackers.length > 0 && (
                  <div className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
                    {hit.detectedTrackers.slice(0, 2).join(' · ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
