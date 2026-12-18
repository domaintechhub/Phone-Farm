import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  GitCompare,
  Play,
  ShieldCheck,
  Sparkles,
  Wand2,
} from 'lucide-react';
import type {
  DeviceSession,
  ScrapeDeviceResult,
  ScrapeKind,
  ScrapePreviewResult,
  ScrapeSpec,
} from '../types.ts';
import { api } from '../lib/api.ts';
import {
  computeScrapeDiffInWorker,
  generateCsvInWorker,
  triggerCsvDownload,
} from '../lib/exportWorkerClient.ts';

interface ScraperPanelProps {
  deviceCount: number;
  devices?: DeviceSession[];
  results: ScrapeDeviceResult[] | null;
  isScraping: boolean;
  onScrape: (spec: ScrapeSpec) => Promise<void>;
  onLaunchDemoDevices?: () => void;
  onClearResults: () => void;
}

const SCRAPE_MODES: Array<{ value: ScrapeKind; label: string; placeholder: string }> = [
  { value: 'selector', label: 'CSS selector', placeholder: 'e.g. h1, a, .price' },
  { value: 'xpath', label: 'XPath', placeholder: 'e.g. //h1 | //a/@href' },
  { value: 'regex', label: 'Regex pattern', placeholder: 'e.g. \\$[0-9]+(\\.[0-9]{2})?' },
  { value: 'jsonpath', label: 'JSONPath', placeholder: 'e.g. $.props.pageProps.title' },
  { value: 'text', label: 'Visible text', placeholder: 'Extracts visible body text' },
  { value: 'links', label: 'Links', placeholder: 'Extracts anchor text and href URLs' },
  { value: 'title', label: 'Page title', placeholder: 'Extracts <title>' },
  { value: 'meta', label: 'Meta tags', placeholder: 'Extracts meta name/property pairs' },
  { value: 'html', label: 'HTML source', placeholder: 'Extracts raw HTML snippet' },
];

type ResultsTab = 'json' | 'cards' | 'diff';

export const ScraperPanel: React.FC<ScraperPanelProps> = ({
  deviceCount,
  devices = [],
  results,
  isScraping,
  onScrape,
  onLaunchDemoDevices,
  onClearResults,
}) => {
  const [kind, setKind] = useState<ScrapeKind>('selector');
  const [selector, setSelector] = useState('h1, a, .price');
  const [attr, setAttr] = useState('');
  const [limitText, setLimitText] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Crawl / wait / safety rules
  const [paginationSelector, setPaginationSelector] = useState('');
  const [maxPages, setMaxPages] = useState('1');
  const [waitForSelector, setWaitForSelector] = useState('');
  const [waitMs, setWaitMs] = useState('0');
  const [respectRobotsTxt, setRespectRobotsTxt] = useState(true);
  const [rateLimitMs, setRateLimitMs] = useState('150');
  const [timeoutMs, setTimeoutMs] = useState('12000');

  // Schema validation rules
  const [valRequired, setValRequired] = useState(false);
  const [valMinItems, setValMinItems] = useState('0');
  const [valPattern, setValPattern] = useState('');

  // Visual selector preview
  const [previewUrl, setPreviewUrl] = useState(() => devices[0]?.current_url || 'https://example.com');
  const [previewing, setPreviewing] = useState(false);
  const [previewResult, setPreviewResult] = useState<ScrapePreviewResult | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Results presentation & worker diff / export
  const [resultsTab, setResultsTab] = useState<ResultsTab>('cards');
  const [copied, setCopied] = useState(false);
  const [exportingCsv, setExportingCsv] = useState(false);
  const [diffRows, setDiffRows] = useState<
    Array<{
      deviceId: string;
      deviceName: string;
      baselineName: string;
      differences: string[];
      identical: boolean;
    }>
  >([]);
  const [computingDiff, setComputingDiff] = useState(false);

  useEffect(() => {
    if (devices.length > 0 && previewUrl === 'https://example.com' && devices[0].current_url) {
      setPreviewUrl(devices[0].current_url);
    }
  }, [devices, previewUrl]);

  const buildSpec = (): ScrapeSpec => {
    const parsedLimit = Number(limitText);
    const parsedPages = Math.max(1, Math.min(5, Math.floor(Number(maxPages) || 1)));
    const parsedWait = Math.max(0, Math.min(10000, Math.floor(Number(waitMs) || 0)));
    const parsedRate = Math.max(0, Math.min(5000, Math.floor(Number(rateLimitMs) || 0)));
    const parsedTimeout = Math.max(2000, Math.min(30000, Math.floor(Number(timeoutMs) || 12000)));
    const parsedMinItems = Math.max(0, Math.floor(Number(valMinItems) || 0));
    const hasValidation = valRequired || parsedMinItems > 0 || Boolean(valPattern.trim());

    return {
      kind,
      selector: ['selector', 'xpath', 'regex', 'jsonpath'].includes(kind)
        ? selector.trim() || undefined
        : undefined,
      attr: attr.trim() || null,
      limit: Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : null,
      ...(paginationSelector.trim() ? { paginationSelector: paginationSelector.trim() } : {}),
      ...(parsedPages > 1 ? { maxPages: parsedPages } : {}),
      ...(waitForSelector.trim() ? { waitForSelector: waitForSelector.trim() } : {}),
      ...(parsedWait > 0 ? { waitMs: parsedWait } : {}),
      respectRobotsTxt,
      rateLimitMs: parsedRate,
      timeoutMs: parsedTimeout,
      ...(hasValidation
        ? {
            validation: {
              required: valRequired,
              ...(parsedMinItems > 0 ? { minItems: parsedMinItems } : {}),
              ...(valPattern.trim() ? { pattern: valPattern.trim() } : {}),
            },
          }
        : {}),
    };
  };

  const handleRun = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await onScrape(buildSpec());
  };

  const handlePreview = async () => {
    const cleanUrl = previewUrl.trim();
    if (!cleanUrl) return;
    setPreviewing(true);
    setPreviewError(null);
    try {
      const res = await api.scrapePreview({ url: cleanUrl, spec: buildSpec() });
      setPreviewResult(res);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Preview request failed');
    } finally {
      setPreviewing(false);
    }
  };

  useEffect(() => {
    if (!results || results.length < 2) {
      setDiffRows([]);
      return;
    }
    let cancelled = false;
    setComputingDiff(true);
    const baseline = results[0];
    void Promise.all(
      results.slice(1).map(async (item) => {
        const diff = await computeScrapeDiffInWorker(baseline.data ?? null, item.data ?? null);
        const differences = [
          ...diff.added.slice(0, 12).map((v) => `+ ${v}`),
          ...diff.removed.slice(0, 12).map((v) => `- ${v}`),
        ];
        return {
          deviceId: item.id,
          deviceName: item.name,
          baselineName: baseline.name,
          differences,
          identical: diff.added.length === 0 && diff.removed.length === 0,
        };
      })
    )
      .then((rows) => {
        if (!cancelled) setDiffRows(rows);
      })
      .catch(() => {
        if (!cancelled) setDiffRows([]);
      })
      .finally(() => {
        if (!cancelled) setComputingDiff(false);
      });
    return () => {
      cancelled = true;
    };
  }, [results]);

  const jsonString = useMemo(() => (results ? JSON.stringify(results, null, 2) : ''), [results]);

  const handleCopy = async () => {
    if (!jsonString) return;
    try {
      await navigator.clipboard.writeText(jsonString);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleDownloadJson = () => {
    if (!jsonString) return;
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phonefarm-scrape-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadCsv = async () => {
    if (!results || results.length === 0) return;
    setExportingCsv(true);
    try {
      const headers = [
        'Device ID',
        'Device Name',
        'Platform',
        'Model',
        'URL',
        'OK',
        'Duration (ms)',
        'Pages',
        'Robots Blocked',
        'Validation',
        'Extracted Data',
        'Error',
      ];
      const rows = results.map((r) => [
        r.id,
        r.name,
        r.platform,
        r.model,
        r.url,
        r.ok ? 'true' : 'false',
        r.durationMs,
        r.pagesScraped ?? 1,
        r.robotsBlocked ? 'true' : 'false',
        r.validation ? (r.validation.valid ? 'valid' : r.validation.issues.join('; ')) : 'n/a',
        typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? ''),
        r.error || '',
      ]);
      const csv = await generateCsvInWorker(headers, rows);
      triggerCsvDownload(`phonefarm-scrape-${Date.now()}.csv`, csv);
    } finally {
      setExportingCsv(false);
    }
  };

  const currentModeMeta = SCRAPE_MODES.find((m) => m.value === kind) || SCRAPE_MODES[0];
  const needsExpression = ['selector', 'xpath', 'regex', 'jsonpath'].includes(kind);

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
            Multi-Device Scraper
          </h1>
          <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            Extract CSS, XPath, Regex, or JSONPath fields across {deviceCount.toLocaleString()} active{' '}
            {deviceCount === 1 ? 'device' : 'devices'} with robots.txt checks, schema validation, and
            per-device diffing.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="min-h-[38px] px-3.5 text-xs font-medium rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#131720] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 cursor-pointer self-start sm:self-auto"
        >
          {showAdvanced ? 'Hide crawl & validation rules' : 'Crawl, robots & validation rules'}
        </button>
      </div>

      {/* Extraction Form + Advanced Rules */}
      <form
        onSubmit={handleRun}
        className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="lg:w-44 shrink-0">
            <label
              htmlFor="scrape-kind-select"
              className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1"
            >
              Extraction Mode
            </label>
            <select
              id="scrape-kind-select"
              value={kind}
              onChange={(e) => setKind(e.target.value as ScrapeKind)}
              className="w-full min-h-[42px] px-3 text-sm bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            >
              {SCRAPE_MODES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-w-0">
            <label
              htmlFor="scrape-selector-input"
              className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1"
            >
              Expression / Selector
            </label>
            <input
              id="scrape-selector-input"
              type="text"
              value={selector}
              disabled={!needsExpression}
              onChange={(e) => setSelector(e.target.value)}
              placeholder={currentModeMeta.placeholder}
              className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 disabled:opacity-50 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="lg:w-32 shrink-0">
            <label
              htmlFor="scrape-attr-input"
              className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1"
            >
              Attr (optional)
            </label>
            <input
              id="scrape-attr-input"
              type="text"
              value={attr}
              onChange={(e) => setAttr(e.target.value)}
              placeholder="href, src"
              className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="lg:w-24 shrink-0">
            <label
              htmlFor="scrape-limit-input"
              className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1"
            >
              Max items
            </label>
            <input
              id="scrape-limit-input"
              type="number"
              min={1}
              max={500}
              value={limitText}
              onChange={(e) => setLimitText(e.target.value)}
              placeholder="50"
              className="w-full min-h-[42px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="flex items-end shrink-0">
            <button
              type="submit"
              disabled={isScraping || deviceCount === 0}
              className="w-full lg:w-auto min-h-[42px] px-5 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Play className="w-4 h-4" />
              <span>{isScraping ? 'Scraping…' : 'Scrape all phones'}</span>
            </button>
          </div>
        </div>

        {showAdvanced && (
          <div className="pt-4 border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Pagination CSS selector (next page)
              </label>
              <input
                type="text"
                value={paginationSelector}
                onChange={(e) => setPaginationSelector(e.target.value)}
                placeholder="a.next, link[rel=next]"
                className="w-full h-9 px-2.5 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Max pages (1–5) / Wait for selector
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min={1}
                  max={5}
                  value={maxPages}
                  onChange={(e) => setMaxPages(e.target.value)}
                  className="w-16 h-9 px-2 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                />
                <input
                  type="text"
                  value={waitForSelector}
                  onChange={(e) => setWaitForSelector(e.target.value)}
                  placeholder="Wait selector (e.g. main)"
                  className="flex-1 min-w-0 h-9 px-2.5 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Wait (ms) / Rate limit (ms) / Timeout (ms)
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="number"
                  min={0}
                  max={10000}
                  value={waitMs}
                  onChange={(e) => setWaitMs(e.target.value)}
                  aria-label="Wait milliseconds"
                  className="h-9 px-2 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                />
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={rateLimitMs}
                  onChange={(e) => setRateLimitMs(e.target.value)}
                  aria-label="Rate limit milliseconds"
                  className="h-9 px-2 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                />
                <input
                  type="number"
                  min={2000}
                  max={30000}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(e.target.value)}
                  aria-label="Request timeout milliseconds"
                  className="h-9 px-2 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-neutral-500 dark:text-neutral-400 mb-1">
                Schema Validation
              </label>
              <div className="flex items-center gap-2">
                <label className="inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={valRequired}
                    onChange={(e) => setValRequired(e.target.checked)}
                    className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600"
                  />
                  <span>Required</span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={valMinItems}
                  onChange={(e) => setValMinItems(e.target.value)}
                  placeholder="Min"
                  aria-label="Minimum extracted items"
                  className="w-16 h-9 px-2 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                />
                <input
                  type="text"
                  value={valPattern}
                  onChange={(e) => setValPattern(e.target.value)}
                  placeholder="Regex match"
                  aria-label="Validation regex pattern"
                  className="flex-1 min-w-0 h-9 px-2 font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                />
              </div>
            </div>
            <div className="md:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={respectRobotsTxt}
                  onChange={(e) => setRespectRobotsTxt(e.target.checked)}
                  className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600"
                />
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Respect robots.txt disallow rules before scraping</span>
              </label>
            </div>
          </div>
        )}
      </form>

      {/* Visual Selector Builder & Live Preview */}
      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wand2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
              Visual Selector Builder &amp; Live Test
            </h2>
          </div>
          <div className="flex flex-1 sm:max-w-lg items-center gap-2">
            <input
              type="url"
              value={previewUrl}
              onChange={(e) => setPreviewUrl(e.target.value)}
              placeholder="https://example.com"
              aria-label="Preview target URL"
              className="flex-1 min-w-0 h-9 px-3 text-xs font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            />
            <button
              type="button"
              disabled={previewing || !previewUrl.trim()}
              onClick={() => void handlePreview()}
              className="h-9 px-3.5 text-xs font-medium bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:opacity-90 disabled:opacity-45 rounded-lg transition-opacity cursor-pointer whitespace-nowrap"
            >
              {previewing ? 'Inspecting DOM…' : 'Preview selectors'}
            </button>
          </div>
        </div>

        {previewError && (
          <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300">
            {previewError}
          </div>
        )}

        {previewResult && (
          <div className="space-y-3 pt-2 border-t border-neutral-200 dark:border-neutral-800">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`px-2 py-0.5 rounded-md font-medium ${
                  previewResult.robotsAllowed
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                }`}
              >
                {previewResult.robotsAllowed
                  ? 'robots.txt: Allowed'
                  : `robots.txt: Restricted (${previewResult.robotsRule || 'Disallow'})`}
              </span>
              <span className="font-mono text-neutral-600 dark:text-neutral-300">
                {previewResult.matchCount} matches in {previewResult.durationMs}ms
              </span>
              <span className="font-mono text-neutral-400 truncate max-w-sm">
                {previewResult.finalUrl}
              </span>
            </div>

            {previewResult.suggestedSelectors.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {previewResult.suggestedSelectors.map((sug) => (
                  <button
                    key={sug.selector}
                    type="button"
                    onClick={() => {
                      setKind('selector');
                      setSelector(sug.selector);
                    }}
                    className="px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0b0e14] hover:border-blue-500 text-xs text-left cursor-pointer transition-colors"
                    title={sug.sample}
                  >
                    <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                      {sug.selector}
                    </span>
                    <span className="text-neutral-400 ml-1.5">({sug.count})</span>
                  </button>
                ))}
              </div>
            )}

            {previewResult.samples.length > 0 && (
              <pre className="p-3 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 text-[11px] font-mono text-neutral-800 dark:text-neutral-200 overflow-auto max-h-40">
                {JSON.stringify(previewResult.samples, null, 2)}
              </pre>
            )}
          </div>
        )}
      </div>

      {isScraping && (
        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
          <div className="h-4 w-48 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
          <div className="h-24 w-full bg-neutral-100 dark:bg-neutral-900 rounded-xl animate-pulse" />
        </div>
      )}

      {/* Actionable Empty State */}
      {!isScraping && !results && (
        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center space-y-3">
          <h2 className="font-display text-base font-semibold text-neutral-900 dark:text-neutral-100">
            Run your first scrape
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
            {deviceCount > 0
              ? `All ${deviceCount.toLocaleString()} active viewports will execute the configured extraction rule with bounded concurrency, robots.txt checking, and automatic schema validation.`
              : 'Launch demo or custom devices first so each active viewport URL can be extracted, validated, and compared side by side.'}
          </p>
          <div className="pt-1 flex flex-wrap justify-center gap-2.5">
            {deviceCount > 0 ? (
              <button
                type="button"
                onClick={() => void handleRun()}
                className="min-h-[40px] px-5 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run your first scrape</span>
              </button>
            ) : (
              onLaunchDemoDevices && (
                <button
                  type="button"
                  onClick={onLaunchDemoDevices}
                  className="min-h-[40px] px-5 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Launch 3 demo devices</span>
                </button>
              )
            )}
          </div>
        </div>
      )}

      {/* Results View */}
      {!isScraping && results && (
        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              <div className="inline-flex rounded-lg border border-neutral-200 dark:border-neutral-800 p-0.5 bg-neutral-50 dark:bg-[#0b0e14]">
                {(
                  [
                    { id: 'cards', label: 'Per-Device' },
                    { id: 'diff', label: `Diff (${diffRows.filter((d) => !d.identical).length})` },
                    { id: 'json', label: 'Raw JSON' },
                  ] as Array<{ id: ResultsTab; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setResultsTab(t.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      resultsTab === t.id
                        ? 'bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 shadow-xs'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                {results.filter((r) => r.ok).length}/{results.length} succeeded
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[34px] px-3 text-xs font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </button>
              <button
                type="button"
                disabled={exportingCsv}
                onClick={() => void handleDownloadCsv()}
                className="min-h-[34px] px-3 text-xs font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>{exportingCsv ? 'Exporting…' : 'Export CSV'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="min-h-[34px] px-3 text-xs font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={onClearResults}
                className="min-h-[34px] px-3 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          {resultsTab === 'json' && (
            <pre className="p-4 sm:p-5 text-xs font-mono text-neutral-800 dark:text-neutral-200 bg-neutral-50 dark:bg-[#0b0e14] overflow-auto max-h-[60vh] leading-relaxed">
              {jsonString}
            </pre>
          )}

          {resultsTab === 'cards' && (
            <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-[62vh] overflow-y-auto">
              {results.map((r) => (
                <div key={r.id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                        {r.name}
                      </span>
                      <span className="text-neutral-400 font-mono truncate max-w-xs">{r.url}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {r.robotsBlocked && (
                        <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-medium">
                          robots.txt blocked
                        </span>
                      )}
                      {r.validation && (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-medium ${
                            r.validation.valid
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {r.validation.valid ? (
                            <>
                              <CheckCircle2 className="w-3 h-3" /> Valid
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-3 h-3" /> {r.validation.issues[0]}
                            </>
                          )}
                        </span>
                      )}
                      <span className="font-mono text-neutral-400 tabular-nums">
                        {r.durationMs}ms · {r.pagesScraped ?? 1}p
                      </span>
                    </div>
                  </div>
                  {r.error ? (
                    <p className="text-xs font-mono text-red-600 dark:text-red-400">{r.error}</p>
                  ) : (
                    <pre className="p-2.5 rounded-lg bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 text-[11px] font-mono text-neutral-800 dark:text-neutral-200 overflow-auto max-h-36">
                      {typeof r.data === 'string' ? r.data : JSON.stringify(r.data, null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}

          {resultsTab === 'diff' && (
            <div className="p-4 sm:p-5 space-y-3">
              {results.length < 2 ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Run a scrape across 2 or more devices to compare structural differences against the
                  baseline device.
                </p>
              ) : computingDiff ? (
                <p className="text-xs text-neutral-500 dark:text-neutral-400">
                  Computing per-device diffs in background worker…
                </p>
              ) : (
                <div className="space-y-2.5">
                  {diffRows.map((row) => (
                    <div
                      key={row.deviceId}
                      className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                          <GitCompare className="w-3.5 h-3.5 text-neutral-400" />
                          {row.deviceName} vs {row.baselineName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-medium ${
                            row.identical
                              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {row.identical ? 'Identical output' : `${row.differences.length} differences`}
                        </span>
                      </div>
                      {!row.identical && (
                        <ul className="space-y-1 font-mono text-[11px] text-neutral-600 dark:text-neutral-300 pl-5 list-disc">
                          {row.differences.map((d, idx) => (
                            <li key={idx}>{d}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
