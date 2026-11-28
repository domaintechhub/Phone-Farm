import React, { useState } from 'react';
import { Check, Copy, Download, Play } from 'lucide-react';
import type { ScrapeDeviceResult, ScrapeKind, ScrapeSpec } from '../types.ts';

interface ScraperPanelProps {
  deviceCount: number;
  results: ScrapeDeviceResult[] | null;
  isScraping: boolean;
  onScrape: (spec: ScrapeSpec) => Promise<void>;
  onClearResults: () => void;
}

const SCRAPE_MODES: Array<{ value: ScrapeKind; label: string }> = [
  { value: 'selector', label: 'CSS selector' },
  { value: 'text', label: 'Visible text' },
  { value: 'links', label: 'Links' },
  { value: 'title', label: 'Page title' },
  { value: 'meta', label: 'Meta tags' },
  { value: 'html', label: 'HTML source' },
];

export const ScraperPanel: React.FC<ScraperPanelProps> = ({
  deviceCount,
  results,
  isScraping,
  onScrape,
  onClearResults,
}) => {
  const [kind, setKind] = useState<ScrapeKind>('selector');
  const [selector, setSelector] = useState('h1, a, .price');
  const [copied, setCopied] = useState(false);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    await onScrape({
      kind,
      selector: kind === 'selector' ? selector.trim() || 'body' : undefined,
      attr: null,
      limit: null,
    });
  };

  const jsonString = results ? JSON.stringify(results, null, 2) : '';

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

  const handleDownload = () => {
    if (!jsonString) return;
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phonefarm-scrape-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <div className="mb-6">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
          Multi-Device Scraper
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          Extract DOM elements, links, metadata, or visible text across all {deviceCount} active viewports simultaneously.
        </p>
      </div>

      <form
        onSubmit={handleRun}
        className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-3 mb-6"
      >
        <div className="sm:w-48 shrink-0">
          <label htmlFor="scrape-kind-select" className="sr-only">
            Extraction mode
          </label>
          <select
            id="scrape-kind-select"
            value={kind}
            onChange={(e) => setKind(e.target.value as ScrapeKind)}
            className="w-full min-h-[44px] px-3 text-sm bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
          >
            {SCRAPE_MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 min-w-0">
          <label htmlFor="scrape-selector-input" className="sr-only">
            CSS Selector
          </label>
          <input
            id="scrape-selector-input"
            type="text"
            value={selector}
            disabled={kind !== 'selector'}
            onChange={(e) => setSelector(e.target.value)}
            placeholder={
              kind === 'selector'
                ? 'CSS selector, e.g. h1, a, .price'
                : `Extracting ${kind} from all active phones`
            }
            className="w-full min-h-[44px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 disabled:opacity-50 focus:outline-none focus:border-blue-600"
          />
        </div>

        <button
          type="submit"
          disabled={isScraping || deviceCount === 0}
          className="min-h-[44px] px-5 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-xl flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Play className="w-4 h-4" />
          <span>{isScraping ? 'Scraping…' : 'Scrape all phones'}</span>
        </button>
      </form>

      {isScraping && (
        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 space-y-3">
          <div className="h-4 w-48 bg-neutral-200 dark:bg-neutral-800 rounded animate-pulse" />
          <div className="h-24 w-full bg-neutral-100 dark:bg-neutral-900 rounded-xl animate-pulse" />
        </div>
      )}

      {!isScraping && !results && (
        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center">
          <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            No scrape results yet
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {deviceCount > 0
              ? 'Choose an extraction mode above and run a scrape across your active devices.'
              : 'Add at least one phone in the Devices tab before running a scrape.'}
          </p>
        </div>
      )}

      {!isScraping && results && (
        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-5 py-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
              {results.length} {results.length === 1 ? 'response' : 'responses'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-[36px] px-3 text-xs font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[36px] px-3 text-xs font-medium border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
              <button
                type="button"
                onClick={onClearResults}
                className="min-h-[36px] px-3 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          <pre className="p-4 sm:p-5 text-xs font-mono text-neutral-800 dark:text-neutral-200 bg-neutral-50 dark:bg-[#0b0e14] overflow-auto max-h-[60vh] leading-relaxed">
            {jsonString}
          </pre>
        </div>
      )}
    </section>
  );
};
