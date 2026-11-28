import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type {
  AnalyticsConfigSummary,
  RealtimeSnapshot,
} from '../types.ts';
import { api } from '../lib/api.ts';

interface AnalyticsPanelProps {
  realtime: RealtimeSnapshot | null;
  sseConnected: boolean;
  onRefresh: () => Promise<void>;
  onNotify: (type: 'info' | 'success' | 'error', message: string) => void;
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  realtime,
  sseConnected,
  onRefresh,
  onNotify,
}) => {
  const [config, setConfig] = useState<AnalyticsConfigSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [ga4MeasurementId, setGa4MeasurementId] = useState('');
  const [ga4ApiSecret, setGa4ApiSecret] = useState('');
  const [ga4PropertyId, setGa4PropertyId] = useState('');
  const [ga4AccessToken, setGa4AccessToken] = useState('');

  const [plausibleSiteId, setPlausibleSiteId] = useState('');
  const [plausibleApiKey, setPlausibleApiKey] = useState('');

  const [umamiBaseUrl, setUmamiBaseUrl] = useState('');
  const [umamiWebsiteId, setUmamiWebsiteId] = useState('');
  const [umamiApiToken, setUmamiApiToken] = useState('');

  const [activeConnectorTab, setActiveConnectorTab] = useState<'ga4' | 'plausible' | 'umami'>('ga4');

  useEffect(() => {
    void api
      .getAnalyticsConfig()
      .then((cfg) => {
        setConfig(cfg);
        setGa4PropertyId(cfg.ga4.propertyId || '');
        setPlausibleSiteId(cfg.plausible.siteId || '');
        setUmamiBaseUrl(cfg.umami.baseUrl || '');
        setUmamiWebsiteId(cfg.umami.websiteId || '');
      })
      .catch(() => {});
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.saveAnalyticsConfig({
        ga4: {
          measurementId: ga4MeasurementId || undefined,
          apiSecret: ga4ApiSecret || '__KEEP__',
          propertyId: ga4PropertyId,
          accessToken: ga4AccessToken || '__KEEP__',
        },
        plausible: {
          siteId: plausibleSiteId,
          apiKey: plausibleApiKey || '__KEEP__',
        },
        umami: {
          baseUrl: umamiBaseUrl,
          websiteId: umamiWebsiteId,
          apiToken: umamiApiToken || '__KEEP__',
        },
      });
      setConfig(res.config);
      setGa4ApiSecret('');
      setGa4AccessToken('');
      setPlausibleApiKey('');
      setUmamiApiToken('');
      onNotify('success', 'Analytics connector settings saved on server.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const ga4Status = realtime?.providers.find((p) => p.provider === 'ga4');
  const plausibleStatus = realtime?.providers.find((p) => p.provider === 'plausible');
  const umamiStatus = realtime?.providers.find((p) => p.provider === 'umami');

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
            Real-Time &amp; Third-Party Analytics
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Live counts directly from connected Google Analytics 4, Plausible, and Umami APIs alongside real server SSE state.
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-medium border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>Refresh live APIs</span>
        </button>
      </div>

      {/* Live Metrics Strip — strictly factual */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 dark:divide-neutral-800">
        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
            {sseConnected && (
              <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            )}
            <span>Opened links / viewports</span>
          </div>
          <div className="font-display text-2xl font-semibold tabular-nums mt-1 text-neutral-900 dark:text-neutral-50">
            {realtime?.byUrl.length ?? 0} / {realtime?.activeDevices ?? 0}
          </div>
          <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-0.5">
            {(realtime?.recentHits.length ?? 0) === 0
              ? 'No links opened yet'
              : `${realtime?.recentHits.length} recorded opens`}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Google Analytics 4
          </div>
          <div className="font-display text-2xl font-semibold tabular-nums mt-1 text-neutral-900 dark:text-neutral-50">
            {ga4Status?.configured
              ? ga4Status.activeUsers !== null
                ? ga4Status.activeUsers
                : '—'
              : 'Not connected'}
          </div>
          <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-0.5 truncate">
            {ga4Status?.error
              ? ga4Status.error
              : ga4Status?.configured
                ? ga4Status.detail || 'Real-time activeUsers'
                : 'Requires GA4 Property & token'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Plausible Realtime
          </div>
          <div className="font-display text-2xl font-semibold tabular-nums mt-1 text-neutral-900 dark:text-neutral-50">
            {plausibleStatus?.configured
              ? plausibleStatus.activeUsers !== null
                ? plausibleStatus.activeUsers
                : '—'
              : 'Not connected'}
          </div>
          <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-0.5 truncate">
            {plausibleStatus?.error
              ? plausibleStatus.error
              : plausibleStatus?.configured
                ? plausibleStatus.detail || 'Real-time visitors'
                : 'Requires Site ID & API key'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Umami Active
          </div>
          <div className="font-display text-2xl font-semibold tabular-nums mt-1 text-neutral-900 dark:text-neutral-50">
            {umamiStatus?.configured
              ? umamiStatus.activeUsers !== null
                ? umamiStatus.activeUsers
                : '—'
              : 'Not connected'}
          </div>
          <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-0.5 truncate">
            {umamiStatus?.error
              ? umamiStatus.error
              : umamiStatus?.configured
                ? umamiStatus.detail || 'Active visitors'
                : 'Requires Umami API token'}
          </div>
        </div>
      </div>

      {/* Opened links breakdown */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
            Opened Links &amp; Detected Trackers
          </h2>
          <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
            {realtime?.byUrl.length ?? 0} URLs
          </span>
        </div>

        {!realtime || realtime.byUrl.length === 0 ? (
          <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
            No links have been opened yet. Launch a device and open a URL to inspect its trackers and record real opens.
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
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                    {item.detectedTrackers.length > 0
                      ? `Detected in HTML: ${item.detectedTrackers
                          .map((t) => (t.id ? `${t.provider} (${t.id})` : t.provider))
                          .join(' · ')}`
                      : 'No analytics scripts detected in HTML'}
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs font-mono tabular-nums shrink-0 text-neutral-600 dark:text-neutral-300">
                  <span>{item.activeDevices} open viewports</span>
                  <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-700">·</span>
                  <span>{item.totalHits} total opens</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Third-Party Analytics Connectors */}
      <form
        onSubmit={handleSaveConfig}
        className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
              Third-Party Analytics APIs
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Connect your own analytics credentials to fetch real-time online visitor counts directly from external APIs.
            </p>
          </div>

          <div
            role="tablist"
            className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl self-start"
          >
            {(
              [
                { id: 'ga4', label: 'Google (GA4)' },
                { id: 'plausible', label: 'Plausible' },
                { id: 'umami', label: 'Umami' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeConnectorTab === tab.id}
                onClick={() => setActiveConnectorTab(tab.id)}
                className={`min-h-[36px] px-3 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  activeConnectorTab === tab.id
                    ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {activeConnectorTab === 'ga4' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                GA4 Measurement ID {config?.ga4.hasMeasurementId ? `(${config.ga4.measurementIdMasked})` : ''}
              </label>
              <input
                type="text"
                value={ga4MeasurementId}
                onChange={(e) => setGa4MeasurementId(e.target.value)}
                placeholder="G-XXXXXXXXXX"
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Measurement Protocol API Secret {config?.ga4.hasApiSecret ? '(Saved)' : ''}
              </label>
              <input
                type="password"
                value={ga4ApiSecret}
                onChange={(e) => setGa4ApiSecret(e.target.value)}
                placeholder={config?.ga4.hasApiSecret ? 'Leave blank to keep existing' : 'Optional for sending GA4 hits'}
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                GA4 Numeric Property ID (for Realtime API)
              </label>
              <input
                type="text"
                value={ga4PropertyId}
                onChange={(e) => setGa4PropertyId(e.target.value)}
                placeholder="e.g. 345678901"
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                GA4 Bearer Access Token {config?.ga4.hasAccessToken ? '(Saved in server memory)' : ''}
              </label>
              <input
                type="password"
                value={ga4AccessToken}
                onChange={(e) => setGa4AccessToken(e.target.value)}
                placeholder={config?.ga4.hasAccessToken ? 'Leave blank to keep existing' : 'analytics.readonly Bearer token'}
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>
          </div>
        )}

        {activeConnectorTab === 'plausible' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Plausible Site ID (domain)
              </label>
              <input
                type="text"
                value={plausibleSiteId}
                onChange={(e) => setPlausibleSiteId(e.target.value)}
                placeholder="example.com"
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Plausible API Key {config?.plausible.hasApiKey ? '(Saved)' : ''}
              </label>
              <input
                type="password"
                value={plausibleApiKey}
                onChange={(e) => setPlausibleApiKey(e.target.value)}
                placeholder={config?.plausible.hasApiKey ? 'Leave blank to keep existing' : 'Bearer API key'}
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>
          </div>
        )}

        {activeConnectorTab === 'umami' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Umami Base URL
              </label>
              <input
                type="text"
                value={umamiBaseUrl}
                onChange={(e) => setUmamiBaseUrl(e.target.value)}
                placeholder="https://analytics.yourdomain.com"
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Website ID
              </label>
              <input
                type="text"
                value={umamiWebsiteId}
                onChange={(e) => setUmamiWebsiteId(e.target.value)}
                placeholder="UUID"
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                API Token {config?.umami.hasApiToken ? '(Saved)' : ''}
              </label>
              <input
                type="password"
                value={umamiApiToken}
                onChange={(e) => setUmamiApiToken(e.target.value)}
                placeholder={config?.umami.hasApiToken ? 'Leave blank to keep existing' : 'Bearer token'}
                className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              />
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 pt-1 flex-wrap">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Tokens and secrets are kept exclusively on the server and never stored in browser storage.
          </p>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] sm:min-h-[40px] px-5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            {saving ? 'Saving…' : 'Save & query live API'}
          </button>
        </div>
      </form>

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
                  <span className="font-mono text-neutral-500 dark:text-neutral-400 truncate">
                    {hit.url}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
                  {hit.dispatchedTo.length > 0
                    ? `Sent to ${hit.dispatchedTo.join(', ')}`
                    : hit.detectedTrackers.length > 0
                      ? hit.detectedTrackers.slice(0, 2).join(', ')
                      : 'Recorded'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
