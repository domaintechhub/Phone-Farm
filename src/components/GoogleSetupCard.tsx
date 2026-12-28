import React, { useState } from 'react';
import { AlertCircle, Check, Copy, RefreshCw, ShieldCheck } from 'lucide-react';
import { apiPrefix, getApiBase, isStaticMode } from '../lib/api.ts';
import type { GoogleApiErrorResponse, GoogleStatusResponse } from '../types.ts';

interface GoogleSetupCardProps {
  scope: 'ga4' | 'gsc';
  status: GoogleStatusResponse | null;
  error?: {
    reason: string;
    hint?: string;
    missingEnvVars?: string[];
    validationErrors?: string[];
    httpStatus?: number;
  } | null;
  onRetry: () => void;
  retrying?: boolean;
}

export function extractGoogleError(err: unknown, fallback: string) {
  if (err && typeof err === 'object') {
    const e = err as { status?: number; message?: string; payload?: Partial<GoogleApiErrorResponse> };
    const payload = e.payload;
    if (payload && typeof payload.reason === 'string' && payload.reason) {
      return {
        reason: payload.reason,
        hint: payload.hint,
        missingEnvVars: payload.missingEnvVars,
        validationErrors: payload.validationErrors,
        httpStatus: e.status,
      };
    }
    if (e.message) {
      return { reason: e.message, httpStatus: e.status };
    }
  }
  return { reason: fallback };
}

export const GoogleSetupCard: React.FC<GoogleSetupCardProps> = ({
  scope,
  status,
  error,
  onRetry,
  retrying = false,
}) => {
  const [copied, setCopied] = useState(false);

  const staticNoBackend = isStaticMode();
  const baseUrlLabel = staticNoBackend
    ? 'Static GitHub Pages mode (no VITE_API_BASE configured)'
    : getApiBase() || `${window.location.origin} (same-origin ${apiPrefix()})`;

  const serviceLabel = scope === 'ga4' ? 'Google Analytics 4' : 'Google Search Console';
  const missingVars = Array.from(
    new Set([...(status?.missingEnvVars || []), ...(error?.missingEnvVars || [])])
  );
  const validationErrors = Array.from(
    new Set([...(status?.validationErrors || []), ...(error?.validationErrors || [])])
  );
  const relevantLastErrors =
    scope === 'ga4'
      ? [
          status?.lastError.realtime ? { label: 'GA4 Realtime', ...status.lastError.realtime } : null,
          status?.lastError.report ? { label: 'GA4 Report', ...status.lastError.report } : null,
        ].filter((x): x is { label: string; status: number; message: string; at: number } => Boolean(x))
      : status?.lastError.gsc
        ? [{ label: 'Search Console', ...status.lastError.gsc }]
        : [];

  const copyEmail = async () => {
    if (!status?.serviceAccountEmail) return;
    try {
      await navigator.clipboard.writeText(status.serviceAccountEmail);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/20 p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Connect Google to see live data
            </p>
            <p className="text-neutral-600 dark:text-neutral-400">
              {error?.reason ||
                `${serviceLabel} is not yet configured on this server. No zeros or mock metrics are shown until real Google API data is returned.`}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={retrying}
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 min-h-[32px] px-3 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-[#131720] text-neutral-800 dark:text-neutral-100 hover:bg-amber-50 dark:hover:bg-neutral-800 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} />
          Test connection
        </button>
      </div>

      {error?.hint && (
        <p className="text-neutral-700 dark:text-neutral-300 pl-6">{error.hint}</p>
      )}

      <div className="pl-6 space-y-2.5">
        <div className="text-[11px] font-mono text-neutral-600 dark:text-neutral-400 break-all">
          Backend API: <span className="text-neutral-900 dark:text-neutral-200">{baseUrlLabel}</span>
          {typeof error?.httpStatus === 'number' && (
            <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200">
              HTTP {error.httpStatus}
            </span>
          )}
        </div>

        {missingVars.length > 0 && (
          <div className="space-y-1">
            <p className="text-[11px] font-semibold text-neutral-800 dark:text-neutral-200">
              Missing server environment variables (set in Render Dashboard):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {missingVars.map((v) => (
                <code
                  key={v}
                  className="px-2 py-0.5 rounded-md bg-white dark:bg-[#0e1118] border border-amber-200 dark:border-amber-800 text-[11px] font-mono text-amber-900 dark:text-amber-200"
                >
                  {v}
                </code>
              ))}
            </div>
          </div>
        )}

        {validationErrors.length > 0 && (
          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-red-700 dark:text-red-300">
            {validationErrors.map((msg, idx) => (
              <li key={idx}>{msg}</li>
            ))}
          </ul>
        )}

        {status?.serviceAccountEmail && (
          <div className="rounded-lg bg-white dark:bg-[#0e1118] border border-neutral-200 dark:border-neutral-800 p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-600" /> Service account email to grant access
              </p>
              <code className="text-[11px] font-mono text-neutral-900 dark:text-neutral-100 break-all">
                {status.serviceAccountEmail}
              </code>
            </div>
            <button
              type="button"
              onClick={() => void copyEmail()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#131720] hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer shrink-0"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}

        <ol className="list-decimal pl-4 space-y-1 text-[11px] text-neutral-700 dark:text-neutral-300">
          <li>
            <strong>GA4:</strong> Admin → Property access management → add service account email as <strong>Viewer</strong> (use numeric <code>GA4_PROPERTY_ID</code>, not <code>G-MDJCEGSXER</code>).
          </li>
          <li>
            <strong>Search Console:</strong> Settings → Users and permissions → add service account email as <strong>Restricted user</strong> (set <code>GSC_SITE_URL</code> to <code>https://www.thirdplacecoffee.online/</code> or <code>sc-domain:thirdplacecoffee.online</code>).
          </li>
        </ol>

        {relevantLastErrors.length > 0 && (
          <div className="pt-1 border-t border-amber-200/70 dark:border-amber-800/50 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-neutral-500">
              Latest API response
            </p>
            {relevantLastErrors.map((le) => (
              <p key={le.label} className="text-[11px] font-mono text-neutral-700 dark:text-neutral-300">
                <span className="font-semibold">{le.label}</span> (HTTP {le.status}): {le.message}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
