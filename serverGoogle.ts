import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  Ga4DailyPoint,
  Ga4DimensionRow,
  Ga4RealtimeResponse,
  Ga4ReportResponse,
  GoogleEndpointLastError,
  GoogleStatusResponse,
  GscBreakdownRow,
  GscPerformanceResponse,
} from './src/types.ts';

const GA4_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly';
const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GA4_API_BASE = 'https://analyticsdata.googleapis.com/v1beta';
const GSC_API_BASE = 'https://www.googleapis.com/webmasters/v3';

export const GA4_REALTIME_CACHE_MS = 20_000;
export const GA4_REPORT_CACHE_MS = 60_000;
export const GSC_CACHE_MS = 60_000;

export interface ServiceAccountCredentials {
  type: 'service_account';
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export class GoogleIntegrationError extends Error {
  readonly statusCode: number;
  readonly configured: boolean;
  readonly hint?: string;
  readonly missingEnvVars?: string[];
  readonly validationErrors?: string[];

  constructor(
    message: string,
    statusCode = 503,
    configured = false,
    hint?: string,
    missingEnvVars?: string[],
    validationErrors?: string[]
  ) {
    super(message);
    this.name = 'GoogleIntegrationError';
    this.statusCode = statusCode;
    this.configured = configured;
    this.hint = hint;
    this.missingEnvVars = missingEnvVars;
    this.validationErrors = validationErrors;
  }
}

interface GoogleRawRow {
  dimensionValues?: Array<{ value?: string }>;
  metricValues?: Array<{ value?: string }>;
}

interface GoogleRawGa4Report {
  rows?: GoogleRawRow[];
}

interface GoogleRawGscRow {
  keys?: string[];
  clicks?: number;
  impressions?: number;
  ctr?: number;
  position?: number;
}

interface GoogleRawGscResponse {
  rows?: GoogleRawGscRow[];
}

function toNumber(raw: unknown): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

function toInt(raw: unknown): number {
  return Math.max(0, Math.round(toNumber(raw)));
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function formatIsoDateUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatGa4Date(raw: string): string {
  const s = String(raw || '').trim();
  if (/^\d{8}$/.test(s)) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return s || 'unknown';
}

export function parseServiceAccountJson(raw: string): ServiceAccountCredentials {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    throw new GoogleIntegrationError(
      'Google service account credentials are not configured.',
      503,
      false,
      'Set GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS in server environment variables.'
    );
  }
  let text = trimmed;
  if (!text.startsWith('{')) {
    try {
      const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) text = decoded;
    } catch {
      // fall through to JSON.parse error handling
    }
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new GoogleIntegrationError(
      'GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.',
      503,
      false,
      'Provide the full Google Cloud service account JSON key (raw JSON or base64-encoded).'
    );
  }
  const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
  const privateKey = typeof parsed.private_key === 'string' ? parsed.private_key.replace(/\\n/g, '\n') : '';
  if (parsed.type !== 'service_account' || !clientEmail || !privateKey.includes('PRIVATE KEY')) {
    throw new GoogleIntegrationError(
      'Google service account JSON is missing required fields (type, client_email, or private_key).',
      503,
      false,
      'Download a Service Account JSON key from Google Cloud Console.'
    );
  }
  return {
    type: 'service_account',
    client_email: clientEmail,
    private_key: privateKey,
    token_uri: typeof parsed.token_uri === 'string' ? parsed.token_uri : undefined,
  };
}

export function validateGa4PropertyId(raw: string | undefined): string {
  const clean = String(raw || '').trim().replace(/^properties\//i, '');
  if (!clean) {
    throw new GoogleIntegrationError(
      'GA4 property not configured.',
      503,
      false,
      'Set GA4_PROPERTY_ID to your numeric GA4 Property ID (Admin → Property settings → Property details).',
      ['GA4_PROPERTY_ID']
    );
  }
  if (/^G-/i.test(clean)) {
    throw new GoogleIntegrationError(
      'GA4_PROPERTY_ID must be your numeric GA4 Property ID, not the G-... Measurement ID.',
      503,
      false,
      'In Google Analytics, open Admin → Property settings → Property details to copy the numeric Property ID.',
      undefined,
      ['GA4_PROPERTY_ID']
    );
  }
  if (!/^\d{5,20}$/.test(clean)) {
    throw new GoogleIntegrationError(
      'GA4_PROPERTY_ID format is invalid (expected digits only).',
      503,
      false,
      'Copy the numeric Property ID from Google Analytics Admin → Property details.',
      undefined,
      ['GA4_PROPERTY_ID']
    );
  }
  return clean;
}

export function validateGscSiteUrl(raw: string | undefined): string {
  const clean = String(raw || '').trim();
  if (!clean) {
    throw new GoogleIntegrationError(
      'Search Console property not configured.',
      503,
      false,
      'Set GSC_SITE_URL to your verified property (e.g. https://www.thirdplacecoffee.online/ or sc-domain:thirdplacecoffee.online).',
      ['GSC_SITE_URL']
    );
  }
  if (clean.startsWith('sc-domain:')) {
    const domain = clean.slice('sc-domain:'.length).trim();
    if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) {
      throw new GoogleIntegrationError(
        'GSC_SITE_URL domain property format is invalid.',
        503,
        false,
        'Use sc-domain:example.com or a full URL-prefix property like https://www.example.com/.',
        undefined,
        ['GSC_SITE_URL']
      );
    }
    return `sc-domain:${domain.toLowerCase()}`;
  }
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new Error('scheme');
    }
    return parsed.href;
  } catch {
    throw new GoogleIntegrationError(
      'GSC_SITE_URL must be an http(s) URL-prefix property or sc-domain: property.',
      503,
      false,
      'Example: https://www.thirdplacecoffee.online/ or sc-domain:thirdplacecoffee.online',
      undefined,
      ['GSC_SITE_URL']
    );
  }
}

export function loadServiceAccountCredentials(): ServiceAccountCredentials {
  const inlineJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (inlineJson && inlineJson.trim()) {
    return parseServiceAccountJson(inlineJson);
  }
  const credPath = String(process.env.GOOGLE_APPLICATION_CREDENTIALS || '').trim();
  if (!credPath) {
    throw new GoogleIntegrationError(
      'Google service account credentials not configured.',
      503,
      false,
      'Set GOOGLE_SERVICE_ACCOUNT_JSON (recommended for Render/hosted environments) or GOOGLE_APPLICATION_CREDENTIALS on the server.',
      ['GOOGLE_SERVICE_ACCOUNT_JSON']
    );
  }
  const resolved = path.resolve(credPath);
  let fileContent: string;
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      throw new Error('not a file');
    }
    fileContent = fs.readFileSync(resolved, 'utf8');
  } catch {
    throw new GoogleIntegrationError(
      'Could not read GOOGLE_APPLICATION_CREDENTIALS file on the server.',
      503,
      false,
      'Verify the file exists and is readable, or set GOOGLE_SERVICE_ACCOUNT_JSON directly.',
      ['GOOGLE_APPLICATION_CREDENTIALS']
    );
  }
  return parseServiceAccountJson(fileContent);
}

/* -------- Pure Mappers (unit-testable with sample Google API payloads) -------- */

function mapGa4DimensionRows(raw: GoogleRawGa4Report | undefined, includeExtra: boolean): Ga4DimensionRow[] {
  const rows = Array.isArray(raw?.rows) ? raw.rows : [];
  return rows
    .map((row) => {
      const label = String(row.dimensionValues?.[0]?.value || '(not set)').trim() || '(not set)';
      const m = row.metricValues || [];
      if (includeExtra) {
        return {
          label,
          activeUsers: toInt(m[0]?.value),
          sessions: toInt(m[1]?.value),
          screenPageViews: toInt(m[2]?.value),
          eventCount: m[3] ? toInt(m[3].value) : undefined,
        };
      }
      return {
        label,
        activeUsers: toInt(m[0]?.value),
        screenPageViews: toInt(m[1]?.value),
      };
    })
    .filter((r) => r.activeUsers > 0 || r.screenPageViews > 0 || (r.sessions || 0) > 0);
}

export function mapGa4RealtimeResponse(params: {
  propertyId: string;
  totalsRaw?: GoogleRawGa4Report;
  countryRaw?: GoogleRawGa4Report;
  pageRaw?: GoogleRawGa4Report;
  updatedAt?: number;
  cached?: boolean;
}): Ga4RealtimeResponse {
  const totalMetrics = params.totalsRaw?.rows?.[0]?.metricValues || [];
  return {
    ok: true,
    source: 'google_analytics_4_realtime',
    propertyId: params.propertyId,
    windowLabel: 'Last 30 minutes',
    updatedAt: params.updatedAt ?? Date.now(),
    cached: Boolean(params.cached),
    totals: {
      activeUsers: toInt(totalMetrics[0]?.value),
      screenPageViews: toInt(totalMetrics[1]?.value),
      eventCount: toInt(totalMetrics[2]?.value),
    },
    byCountry: mapGa4DimensionRows(params.countryRaw, false).slice(0, 20),
    byPage: mapGa4DimensionRows(params.pageRaw, false).slice(0, 20),
  };
}

export function mapGa4ReportResponse(params: {
  propertyId: string;
  startDate: string;
  endDate: string;
  totalsRaw?: GoogleRawGa4Report;
  dailyRaw?: GoogleRawGa4Report;
  countryRaw?: GoogleRawGa4Report;
  pageRaw?: GoogleRawGa4Report;
  updatedAt?: number;
  cached?: boolean;
}): Ga4ReportResponse {
  const totalMetrics = params.totalsRaw?.rows?.[0]?.metricValues || [];
  const daily: Ga4DailyPoint[] = (Array.isArray(params.dailyRaw?.rows) ? params.dailyRaw.rows : [])
    .map((row) => {
      const m = row.metricValues || [];
      return {
        date: formatGa4Date(row.dimensionValues?.[0]?.value || ''),
        activeUsers: toInt(m[0]?.value),
        sessions: toInt(m[1]?.value),
        screenPageViews: toInt(m[2]?.value),
        eventCount: toInt(m[3]?.value),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    ok: true,
    source: 'google_analytics_4_report',
    propertyId: params.propertyId,
    dateRange: {
      startDate: params.startDate,
      endDate: params.endDate,
    },
    updatedAt: params.updatedAt ?? Date.now(),
    cached: Boolean(params.cached),
    totals: {
      activeUsers: toInt(totalMetrics[0]?.value),
      sessions: toInt(totalMetrics[1]?.value),
      screenPageViews: toInt(totalMetrics[2]?.value),
      eventCount: toInt(totalMetrics[3]?.value),
    },
    daily,
    byCountry: mapGa4DimensionRows(params.countryRaw, true).slice(0, 25),
    byPage: mapGa4DimensionRows(params.pageRaw, true).slice(0, 25),
  };
}

function mapGscRows(raw: GoogleRawGscResponse | undefined): GscBreakdownRow[] {
  const rows = Array.isArray(raw?.rows) ? raw.rows : [];
  return rows.map((row) => {
    const clicks = toNumber(row.clicks);
    const impressions = toNumber(row.impressions);
    const ctrFraction = typeof row.ctr === 'number' && Number.isFinite(row.ctr)
      ? row.ctr
      : impressions > 0
        ? clicks / impressions
        : 0;
    const position = typeof row.position === 'number' && Number.isFinite(row.position) ? row.position : 0;
    return {
      key: String(row.keys?.[0] || '(unknown)'),
      clicks: Math.round(clicks),
      impressions: Math.round(impressions),
      ctr: Math.round(ctrFraction * 1000) / 10,
      position: Math.round(position * 10) / 10,
    };
  });
}

export function mapGscPerformanceResponse(params: {
  siteUrl: string;
  startDate: string;
  endDate: string;
  totalsRaw?: GoogleRawGscResponse;
  queriesRaw?: GoogleRawGscResponse;
  pagesRaw?: GoogleRawGscResponse;
  countriesRaw?: GoogleRawGscResponse;
  devicesRaw?: GoogleRawGscResponse;
  updatedAt?: number;
  cached?: boolean;
}): GscPerformanceResponse {
  const totalRow = params.totalsRaw?.rows?.[0];
  const queries = mapGscRows(params.queriesRaw);
  const fallbackClicks = queries.reduce((sum, r) => sum + r.clicks, 0);
  const fallbackImpressions = queries.reduce((sum, r) => sum + r.impressions, 0);
  const fallbackPosWeighted = queries.reduce((sum, r) => sum + r.position * r.impressions, 0);

  const clicks = totalRow ? Math.round(toNumber(totalRow.clicks)) : fallbackClicks;
  const impressions = totalRow ? Math.round(toNumber(totalRow.impressions)) : fallbackImpressions;
  const ctrFraction = totalRow && typeof totalRow.ctr === 'number'
    ? totalRow.ctr
    : impressions > 0
      ? clicks / impressions
      : 0;
  const position = totalRow && typeof totalRow.position === 'number'
    ? totalRow.position
    : fallbackImpressions > 0
      ? fallbackPosWeighted / fallbackImpressions
      : 0;

  return {
    ok: true,
    source: 'google_search_console',
    siteUrl: params.siteUrl,
    dateRange: {
      startDate: params.startDate,
      endDate: params.endDate,
    },
    delayNote: 'Search Console data lags 1–3 days and is never realtime.',
    updatedAt: params.updatedAt ?? Date.now(),
    cached: Boolean(params.cached),
    totals: {
      clicks,
      impressions,
      ctr: Math.round(ctrFraction * 1000) / 10,
      position: Math.round(position * 10) / 10,
    },
    queries,
    pages: mapGscRows(params.pagesRaw),
    countries: mapGscRows(params.countriesRaw),
    devices: mapGscRows(params.devicesRaw),
  };
}

/* -------- OAuth2 Service Account Token Cache -------- */

const tokenCache = new Map<string, { accessToken: string; expiresAt: number }>();
const dataCache = new Map<string, { at: number; data: unknown }>();
const inFlight = new Map<string, Promise<unknown>>();
const lastEndpointErrors: {
  realtime: GoogleEndpointLastError | null;
  report: GoogleEndpointLastError | null;
  gsc: GoogleEndpointLastError | null;
} = {
  realtime: null,
  report: null,
  gsc: null,
};

function recordEndpointError(slot: 'realtime' | 'report' | 'gsc', err: unknown): void {
  const status = err instanceof GoogleIntegrationError ? err.statusCode : 503;
  const rawMsg = err instanceof Error ? err.message : 'Unexpected Google API error.';
  // Ensure private keys / long payloads never appear in status output
  const safeMsg = rawMsg.includes('PRIVATE KEY')
    ? 'Invalid service account private key format.'
    : rawMsg.slice(0, 260);
  lastEndpointErrors[slot] = { status, message: safeMsg, at: Date.now() };
}

function clearEndpointError(slot: 'realtime' | 'report' | 'gsc'): void {
  lastEndpointErrors[slot] = null;
}

export function getGoogleConfigStatus(): GoogleStatusResponse {
  const missingEnvVars: string[] = [];
  const validationErrors: string[] = [];
  let serviceAccountEmail: string | null = null;
  let credsOk = false;
  let ga4PropertyId: string | null = null;
  let gscSiteUrl: string | null = null;

  const hasInlineCreds = Boolean(process.env.GOOGLE_SERVICE_ACCOUNT_JSON?.trim());
  const hasFileCreds = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim());
  if (!hasInlineCreds && !hasFileCreds) {
    missingEnvVars.push('GOOGLE_SERVICE_ACCOUNT_JSON');
  } else {
    try {
      const creds = loadServiceAccountCredentials();
      serviceAccountEmail = creds.client_email;
      credsOk = true;
    } catch (err) {
      validationErrors.push(err instanceof Error ? err.message : 'Invalid Google service account credentials.');
    }
  }

  const rawGa4 = process.env.GA4_PROPERTY_ID;
  if (!rawGa4 || !rawGa4.trim()) {
    missingEnvVars.push('GA4_PROPERTY_ID');
  } else {
    try {
      ga4PropertyId = validateGa4PropertyId(rawGa4);
    } catch (err) {
      validationErrors.push(err instanceof Error ? err.message : 'Invalid GA4_PROPERTY_ID.');
    }
  }

  const rawGsc = process.env.GSC_SITE_URL;
  if (!rawGsc || !rawGsc.trim()) {
    missingEnvVars.push('GSC_SITE_URL');
  } else {
    try {
      gscSiteUrl = validateGscSiteUrl(rawGsc);
    } catch (err) {
      validationErrors.push(err instanceof Error ? err.message : 'Invalid GSC_SITE_URL.');
    }
  }

  const ga4Configured = credsOk && Boolean(ga4PropertyId);
  const gscConfigured = credsOk && Boolean(gscSiteUrl);

  return {
    ok: true,
    configured: ga4Configured && gscConfigured,
    ga4Configured,
    gscConfigured,
    missingEnvVars,
    validationErrors,
    ga4PropertyId,
    gscSiteUrl,
    serviceAccountEmail,
    lastError: {
      realtime: lastEndpointErrors.realtime ? { ...lastEndpointErrors.realtime } : null,
      report: lastEndpointErrors.report ? { ...lastEndpointErrors.report } : null,
      gsc: lastEndpointErrors.gsc ? { ...lastEndpointErrors.gsc } : null,
    },
  };
}

async function getAccessToken(creds: ServiceAccountCredentials, scope: string): Promise<string> {
  const key = `${creds.client_email}:${scope}`;
  const cached = tokenCache.get(key);
  if (cached && Date.now() < cached.expiresAt - 60_000) {
    return cached.accessToken;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope,
      aud: TOKEN_URL,
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  let signature: string;
  try {
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    signature = base64UrlEncode(signer.sign(creds.private_key));
  } catch {
    throw new GoogleIntegrationError(
      'Failed to sign Google service account token — check private_key formatting.',
      503,
      false,
      'Ensure GOOGLE_SERVICE_ACCOUNT_JSON contains the exact private_key from your Google Cloud key file.'
    );
  }
  const assertion = `${signingInput}.${signature}`;
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };
    if (!res.ok || !data.access_token) {
      throw new GoogleIntegrationError(
        `Google authentication failed: ${data.error_description || data.error || `HTTP ${res.status}`}`,
        503,
        false,
        'Verify the service account JSON key is valid, active, and not revoked in Google Cloud Console.'
      );
    }
    const expiresInSec = Number(data.expires_in) || 3600;
    tokenCache.set(key, {
      accessToken: data.access_token,
      expiresAt: Date.now() + expiresInSec * 1000,
    });
    return data.access_token;
  } finally {
    clearTimeout(timer);
  }
}

async function postGoogleJson<T>(url: string, token: string, payload: unknown): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    const text = await res.text();
    let parsed: Record<string, unknown> = {};
    try {
      parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    } catch {
      parsed = {};
    }
    if (!res.ok) {
      const apiErr = (parsed.error as { message?: string } | undefined)?.message;
      const hint =
        res.status === 403
          ? 'Grant the service account email Viewer access in GA4 (or Restricted access in Search Console) and enable the API in Google Cloud.'
          : undefined;
      throw new GoogleIntegrationError(
        apiErr ? `Google API error: ${apiErr}` : `Google API returned HTTP ${res.status}.`,
        res.status === 401 || res.status === 403 ? 503 : res.status,
        true,
        hint
      );
    }
    return parsed as T;
  } finally {
    clearTimeout(timer);
  }
}

async function withServerCache<T extends { cached: boolean }>(
  key: string,
  ttlMs: number,
  loader: () => Promise<T>
): Promise<T> {
  const hit = dataCache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) {
    return { ...(hit.data as T), cached: true };
  }
  const existing = inFlight.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const p = loader()
    .then((result) => {
      dataCache.set(key, { at: Date.now(), data: result });
      return result;
    })
    .finally(() => {
      inFlight.delete(key);
    });
  inFlight.set(key, p);
  return p;
}

export async function fetchGa4Realtime(): Promise<Ga4RealtimeResponse> {
  try {
    const propertyId = validateGa4PropertyId(process.env.GA4_PROPERTY_ID);
    const creds = loadServiceAccountCredentials();
    const cacheKey = `ga4:realtime:${propertyId}`;

    const result = await withServerCache(cacheKey, GA4_REALTIME_CACHE_MS, async () => {
      const token = await getAccessToken(creds, GA4_SCOPE);
      const endpoint = `${GA4_API_BASE}/properties/${encodeURIComponent(propertyId)}:runRealtimeReport`;
      const [totalsRaw, countryRaw, pageRaw] = await Promise.all([
        postGoogleJson<GoogleRawGa4Report>(endpoint, token, {
          metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }, { name: 'eventCount' }],
        }),
        postGoogleJson<GoogleRawGa4Report>(endpoint, token, {
          dimensions: [{ name: 'country' }],
          metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
          limit: 20,
        }),
        postGoogleJson<GoogleRawGa4Report>(endpoint, token, {
          dimensions: [{ name: 'unifiedScreenName' }],
          metrics: [{ name: 'activeUsers' }, { name: 'screenPageViews' }],
          limit: 20,
        }),
      ]);
      return mapGa4RealtimeResponse({
        propertyId,
        totalsRaw,
        countryRaw,
        pageRaw,
        updatedAt: Date.now(),
        cached: false,
      });
    });
    clearEndpointError('realtime');
    return result;
  } catch (err) {
    recordEndpointError('realtime', err);
    throw err;
  }
}

export async function fetchGa4Report(): Promise<Ga4ReportResponse> {
  try {
    const propertyId = validateGa4PropertyId(process.env.GA4_PROPERTY_ID);
    const creds = loadServiceAccountCredentials();
    const cacheKey = `ga4:report:${propertyId}:28d`;

    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - 27 * 24 * 60 * 60 * 1000);
    const startStr = formatIsoDateUtc(startDate);
    const endStr = formatIsoDateUtc(endDate);

    const result = await withServerCache(cacheKey, GA4_REPORT_CACHE_MS, async () => {
      const token = await getAccessToken(creds, GA4_SCOPE);
      const endpoint = `${GA4_API_BASE}/properties/${encodeURIComponent(propertyId)}:runReport`;
      const dateRanges = [{ startDate: startStr, endDate: endStr }];
      const [totalsRaw, dailyRaw, countryRaw, pageRaw] = await Promise.all([
        postGoogleJson<GoogleRawGa4Report>(endpoint, token, {
          dateRanges,
          metrics: [
            { name: 'activeUsers' },
            { name: 'sessions' },
            { name: 'screenPageViews' },
            { name: 'eventCount' },
          ],
        }),
        postGoogleJson<GoogleRawGa4Report>(endpoint, token, {
          dateRanges,
          dimensions: [{ name: 'date' }],
          metrics: [
            { name: 'activeUsers' },
            { name: 'sessions' },
            { name: 'screenPageViews' },
            { name: 'eventCount' },
          ],
          orderBys: [{ dimension: { dimensionName: 'date' } }],
          limit: 40,
        }),
        postGoogleJson<GoogleRawGa4Report>(endpoint, token, {
          dateRanges,
          dimensions: [{ name: 'country' }],
          metrics: [
            { name: 'activeUsers' },
            { name: 'sessions' },
            { name: 'screenPageViews' },
          ],
          orderBys: [{ metric: { metricName: 'activeUsers' }, desc: true }],
          limit: 25,
        }),
        postGoogleJson<GoogleRawGa4Report>(endpoint, token, {
          dateRanges,
          dimensions: [{ name: 'pagePath' }],
          metrics: [
            { name: 'activeUsers' },
            { name: 'sessions' },
            { name: 'screenPageViews' },
            { name: 'eventCount' },
          ],
          orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
          limit: 25,
        }),
      ]);
      return mapGa4ReportResponse({
        propertyId,
        startDate: startStr,
        endDate: endStr,
        totalsRaw,
        dailyRaw,
        countryRaw,
        pageRaw,
        updatedAt: Date.now(),
        cached: false,
      });
    });
    clearEndpointError('report');
    return result;
  } catch (err) {
    recordEndpointError('report', err);
    throw err;
  }
}

export async function fetchGscPerformance(rowLimitRaw?: unknown): Promise<GscPerformanceResponse> {
  try {
    const siteUrl = validateGscSiteUrl(process.env.GSC_SITE_URL);
    const creds = loadServiceAccountCredentials();
    const parsedLimit = Math.floor(Number(rowLimitRaw) || 100);
    const rowLimit = Math.max(1, Math.min(100, parsedLimit));
    const cacheKey = `gsc:perf:${siteUrl}:${rowLimit}`;

    const endDate = new Date();
    const startDate = new Date(endDate.getTime() - 90 * 24 * 60 * 60 * 1000);
    const startStr = formatIsoDateUtc(startDate);
    const endStr = formatIsoDateUtc(endDate);

    const result = await withServerCache(cacheKey, GSC_CACHE_MS, async () => {
      const token = await getAccessToken(creds, GSC_SCOPE);
      const endpoint = `${GSC_API_BASE}/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
      const baseBody = { startDate: startStr, endDate: endStr, type: 'web' };

      const [totalsRaw, queriesRaw, pagesRaw, countriesRaw, devicesRaw] = await Promise.all([
        postGoogleJson<GoogleRawGscResponse>(endpoint, token, baseBody),
        postGoogleJson<GoogleRawGscResponse>(endpoint, token, {
          ...baseBody,
          dimensions: ['query'],
          rowLimit,
        }),
        postGoogleJson<GoogleRawGscResponse>(endpoint, token, {
          ...baseBody,
          dimensions: ['page'],
          rowLimit,
        }),
        postGoogleJson<GoogleRawGscResponse>(endpoint, token, {
          ...baseBody,
          dimensions: ['country'],
          rowLimit: Math.min(rowLimit, 50),
        }),
        postGoogleJson<GoogleRawGscResponse>(endpoint, token, {
          ...baseBody,
          dimensions: ['device'],
          rowLimit: 10,
        }),
      ]);

      return mapGscPerformanceResponse({
        siteUrl,
        startDate: startStr,
        endDate: endStr,
        totalsRaw,
        queriesRaw,
        pagesRaw,
        countriesRaw,
        devicesRaw,
        updatedAt: Date.now(),
        cached: false,
      });
    });
    clearEndpointError('gsc');
    return result;
  } catch (err) {
    recordEndpointError('gsc', err);
    throw err;
  }
}
