import * as cheerio from 'cheerio';
import { GoogleGenAI } from '@google/genai';
import type {
  SearchEngineOption,
  SearchSeoAuditItem,
  WebsiteResolveResponse,
  WebsiteSearchCandidate,
} from './src/types.ts';
import { looksLikeUrlOrDomain, normalizeDirectUrl } from './src/lib/urlInput.ts';

const geminiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
  : null;

const SEARCH_CACHE_TTL_MS = 60_000;
const SEARCH_CACHE_MAX = 150;
const searchCache = new Map<string, { data: WebsiteResolveResponse; storedAt: number }>();

const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';
const SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';

interface RawCandidate {
  url: string;
  title: string;
  description?: string;
  engine: string;
  baseScore: number;
  isOfficialHint?: boolean;
}

export function isSafePublicHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

function cleanCandidateUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'msclkid']) {
      parsed.searchParams.delete(key);
    }
    if (!parsed.pathname) parsed.pathname = '/';
    const href = parsed.href;
    return isSafePublicHttpUrl(href) ? href : null;
  } catch {
    return null;
  }
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeBingTrackingUrl(rawHref: string): string {
  try {
    const parsed = new URL(rawHref);
    if (parsed.hostname.endsWith('bing.com') && parsed.pathname.startsWith('/ck/a')) {
      const u = parsed.searchParams.get('u');
      if (u && u.startsWith('a1')) {
        const b64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/');
        const decoded = Buffer.from(b64, 'base64').toString('utf-8');
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
    }
  } catch {
    // ignore
  }
  return rawHref;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 3800
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchBing(query: string, userAgent = DESKTOP_UA, engineLabel = 'Bing'): Promise<RawCandidate[]> {
  const out: RawCandidate[] = [];
  const rssUrl = new URL('https://www.bing.com/search');
  rssUrl.searchParams.set('q', query);
  rssUrl.searchParams.set('format', 'rss');
  rssUrl.searchParams.set('mkt', 'en-US');

  try {
    const res = await fetchWithTimeout(rssUrl.toString(), {
      headers: {
        'User-Agent': userAgent,
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (res.ok) {
      const xml = await res.text();
      const itemRegex = /<item>([\s\S]*?)<\/item>/g;
      let idx = 0;
      for (const match of xml.matchAll(itemRegex)) {
        if (idx >= 8) break;
        const block = match[1];
        const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/);
        const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/);
        const descMatch = block.match(/<description>([\s\S]*?)<\/description>/);
        const rawLink = linkMatch ? decodeXmlEntities(linkMatch[1]) : '';
        const cleaned = cleanCandidateUrl(rawLink);
        if (!cleaned) continue;
        out.push({
          url: cleaned,
          title: titleMatch ? decodeXmlEntities(titleMatch[1]) : cleaned,
          description: descMatch ? decodeXmlEntities(descMatch[1]).slice(0, 180) : undefined,
          engine: engineLabel,
          baseScore: 108 - idx * 10,
        });
        idx++;
      }
    }
  } catch {
    // fallback to HTML below
  }

  if (out.length < 3) {
    try {
      const htmlUrl = new URL('https://www.bing.com/search');
      htmlUrl.searchParams.set('q', query);
      htmlUrl.searchParams.set('setlang', 'en-US');
      htmlUrl.searchParams.set('cc', 'US');
      const res = await fetchWithTimeout(htmlUrl.toString(), {
        headers: {
          'User-Agent': userAgent,
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
      if (res.ok) {
        const html = await res.text();
        const $ = cheerio.load(html);
        let idx = 0;
        $('li.b_algo').each((_, el) => {
          if (idx >= 6) return false;
          const anchor = $(el).find('h2 a').first();
          const rawHref = anchor.attr('href') || '';
          const decoded = decodeBingTrackingUrl(rawHref);
          const cleaned = cleanCandidateUrl(decoded);
          if (!cleaned) return;
          const title = anchor.text().replace(/\s+/g, ' ').trim();
          const desc = $(el).find('.b_caption p').first().text().replace(/\s+/g, ' ').trim();
          out.push({
            url: cleaned,
            title: title || cleaned,
            description: desc ? desc.slice(0, 180) : undefined,
            engine: engineLabel,
            baseScore: 102 - idx * 10,
          });
          idx++;
        });
      }
    } catch {
      // ignore HTML fallback errors
    }
  }

  return out;
}

async function searchDuckDuckGo(query: string): Promise<RawCandidate[]> {
  const out: RawCandidate[] = [];
  try {
    const url = new URL('https://api.duckduckgo.com/');
    url.searchParams.set('q', query);
    url.searchParams.set('format', 'json');
    url.searchParams.set('no_html', '1');
    url.searchParams.set('skip_disambig', '1');

    const res = await fetchWithTimeout(url.toString(), {
      headers: {
        'User-Agent': SAFARI_UA,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return out;
    const data = (await res.json()) as {
      Heading?: string;
      AbstractText?: string;
      AbstractURL?: string;
      Redirect?: string;
      Results?: Array<{ FirstURL?: string; Text?: string }>;
    };

    if (data.Redirect) {
      const cleaned = cleanCandidateUrl(data.Redirect);
      if (cleaned) {
        out.push({
          url: cleaned,
          title: data.Heading || cleaned,
          description: data.AbstractText?.slice(0, 180),
          engine: 'DuckDuckGo',
          baseScore: 112,
          isOfficialHint: true,
        });
      }
    }

    if (Array.isArray(data.Results)) {
      data.Results.forEach((item, idx) => {
        if (!item?.FirstURL) return;
        const cleaned = cleanCandidateUrl(item.FirstURL);
        if (!cleaned) return;
        out.push({
          url: cleaned,
          title: item.Text || data.Heading || cleaned,
          description: data.AbstractText?.slice(0, 180),
          engine: 'DuckDuckGo',
          baseScore: 114 - idx * 8,
          isOfficialHint: /official/i.test(item.Text || ''),
        });
      });
    }

    if (data.AbstractURL) {
      const cleaned = cleanCandidateUrl(data.AbstractURL);
      if (cleaned) {
        out.push({
          url: cleaned,
          title: data.Heading || cleaned,
          description: data.AbstractText?.slice(0, 180),
          engine: 'DuckDuckGo',
          baseScore: 42,
        });
      }
    }
  } catch {
    // ignore DDG API errors
  }
  return out;
}

function queryTokens(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

async function searchBrandAndSafari(query: string): Promise<RawCandidate[]> {
  const out: RawCandidate[] = [];
  const tokens = queryTokens(query);

  const [cbRes, itunesRes] = await Promise.allSettled([
    fetchWithTimeout(
      `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(query)}`,
      { headers: { Accept: 'application/json' } },
      2800
    ).then((r) => (r.ok ? r.json() : [])),
    fetchWithTimeout(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&entity=software&limit=4`,
      { headers: { 'User-Agent': SAFARI_UA, Accept: 'application/json' } },
      2800
    ).then((r) => (r.ok ? r.json() : { results: [] })),
  ]);

  if (cbRes.status === 'fulfilled' && Array.isArray(cbRes.value)) {
    cbRes.value.slice(0, 4).forEach((item: { name?: string; domain?: string }, idx: number) => {
      if (!item?.domain) return;
      const cleaned = cleanCandidateUrl(`https://${item.domain}/`);
      if (!cleaned) return;
      const nameLow = (item.name || '').toLowerCase();
      const strongNameMatch =
        tokens.length > 0 && tokens.every((t) => nameLow.includes(t) || item.domain!.toLowerCase().includes(t));
      out.push({
        url: cleaned,
        title: item.name || item.domain,
        description: `Brand domain (${item.domain})`,
        engine: 'Brand Index',
        baseScore: (strongNameMatch ? 88 : 58) - idx * 10,
      });
    });
  }

  if (
    itunesRes.status === 'fulfilled' &&
    itunesRes.value &&
    Array.isArray((itunesRes.value as { results?: unknown[] }).results)
  ) {
    const items = (itunesRes.value as {
      results: Array<{ trackName?: string; sellerName?: string; sellerUrl?: string }>;
    }).results;
    items.slice(0, 3).forEach((item, idx) => {
      if (!item?.sellerUrl) return;
      const cleaned = cleanCandidateUrl(item.sellerUrl);
      if (!cleaned) return;
      const hay = `${item.trackName || ''} ${item.sellerName || ''}`.toLowerCase();
      const matches = tokens.length > 0 && tokens.some((t) => hay.includes(t));
      if (!matches) return;
      const strongMatch = tokens.every((t) => hay.includes(t));
      out.push({
        url: cleaned,
        title: item.sellerName || item.trackName || cleaned,
        description: item.trackName ? `Apple / Safari App index (${item.trackName})` : undefined,
        engine: 'Safari',
        baseScore: (strongMatch ? 82 : 52) - idx * 8,
      });
    });
  }

  return out;
}

async function searchGoogleGrounding(query: string): Promise<RawCandidate[]> {
  if (!geminiClient) return [];
  const out: RawCandidate[] = [];
  try {
    const response = await Promise.race([
      geminiClient.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Find the official primary website URL for: "${query}". Reply with the exact official URL and site title.`,
        config: {
          tools: [{ googleSearch: {} }],
        },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 4500)),
    ]);

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
    if (Array.isArray(chunks)) {
      chunks.forEach((chunk, idx) => {
        const uri = chunk?.web?.uri;
        if (!uri) return;
        const cleaned = cleanCandidateUrl(uri);
        if (!cleaned) return;
        out.push({
          url: cleaned,
          title: chunk.web?.title || cleaned,
          engine: 'Google',
          baseScore: 122 - idx * 10,
        });
      });
    }

    const text = response.text || '';
    const urlMatches = text.match(/https?:\/\/[^\s"'<>)\]]+/gi) || [];
    for (const raw of urlMatches.slice(0, 3)) {
      const cleaned = cleanCandidateUrl(raw.replace(/[.,;:]+$/, ''));
      if (!cleaned) continue;
      out.push({
        url: cleaned,
        title: query,
        engine: 'Google',
        baseScore: 118,
      });
    }
  } catch {
    // ignore Gemini grounding failure when falling back to other engines
  }
  return out;
}

async function probeDirectDomainCandidate(query: string): Promise<RawCandidate[]> {
  const slug = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (slug.length < 2 || slug.length > 36) return [];

  const tlds = ['com', 'org', 'io', 'ai', 'net'];
  const checks = await Promise.allSettled(
    tlds.map(async (tld, idx): Promise<RawCandidate | null> => {
      const candidate = `https://${slug}.${tld}/`;
      if (!isSafePublicHttpUrl(candidate)) return null;
      const res = await fetchWithTimeout(
        candidate,
        {
          method: 'HEAD',
          redirect: 'follow',
          headers: { 'User-Agent': DESKTOP_UA },
        },
        1600
      );
      if (!res.ok && res.status !== 403 && res.status !== 405) return null;
      const finalCleaned = cleanCandidateUrl(res.url || candidate);
      if (!finalCleaned) return null;
      return {
        url: finalCleaned,
        title: `${slug}.${tld}`,
        description: 'Direct domain check',
        engine: 'Direct DNS',
        baseScore: 68 - idx * 6,
      };
    })
  );

  const out: RawCandidate[] = [];
  for (const r of checks) {
    if (r.status === 'fulfilled' && r.value) {
      out.push(r.value);
    }
  }
  return out;
}

function scoreAndRankCandidates(
  rawList: RawCandidate[],
  query: string
): WebsiteSearchCandidate[] {
  const qLower = query.trim().toLowerCase();
  const slug = qLower.replace(/[^a-z0-9]/g, '');
  const tokens = queryTokens(query);

  const wantsLogin = /\b(login|sign\s*in|signin|dashboard|portal|account|admin)\b/i.test(qLower);
  const wantsDocs = /\b(docs|documentation|api|reference|guide|wiki|wikipedia)\b/i.test(qLower);
  const wantsSocial = (host: string) => {
    const root = host.split('.')[0];
    return qLower.includes(root);
  };

  interface MergedEntry {
    url: string;
    title: string;
    description?: string;
    domain: string;
    engines: Set<string>;
    score: number;
    preferHttps: boolean;
  }

  const byCanonicalKey = new Map<string, MergedEntry>();
  const enginesByDomain = new Map<string, Set<string>>();

  for (const item of rawList) {
    try {
      const parsed = new URL(item.url);
      const domain = normalizeHost(parsed.hostname);
      let engineSet = enginesByDomain.get(domain);
      if (!engineSet) {
        engineSet = new Set<string>();
        enginesByDomain.set(domain, engineSet);
      }
      engineSet.add(item.engine);
    } catch {
      // ignore
    }
  }

  for (const item of rawList) {
    let parsed: URL;
    try {
      parsed = new URL(item.url);
    } catch {
      continue;
    }

    const domain = normalizeHost(parsed.hostname);
    const key = `${domain}${parsed.pathname.replace(/\/+$/, '') || '/'}${parsed.search}`;
    const existing = byCanonicalKey.get(key);

    if (existing) {
      existing.engines.add(item.engine);
      if (item.baseScore > existing.score) {
        existing.score = item.baseScore;
      }
      if (parsed.protocol === 'https:' && !existing.preferHttps) {
        existing.url = item.url;
        existing.preferHttps = true;
      }
      if (!existing.description && item.description) {
        existing.description = item.description;
      }
      if (item.title && item.title.length > existing.title.length && existing.title === existing.url) {
        existing.title = item.title;
      }
    } else {
      byCanonicalKey.set(key, {
        url: item.url,
        title: item.title || domain,
        description: item.description,
        domain,
        engines: new Set([item.engine]),
        score: item.baseScore,
        preferHttps: parsed.protocol === 'https:',
      });
    }
  }

  const scored = Array.from(byCanonicalKey.values()).map((entry) => {
    let score = entry.score;
    const parsed = new URL(entry.url);
    const domain = entry.domain;
    const domainRoot = domain.split('.')[0];
    const pathname = parsed.pathname.toLowerCase();
    const titleLower = entry.title.toLowerCase();

    // Consensus bonus across multiple engines
    const domainEngineCount = enginesByDomain.get(domain)?.size || entry.engines.size;
    if (domainEngineCount > 1) {
      score += (domainEngineCount - 1) * 32;
    }

    // Exact brand/domain match
    if (slug && domainRoot === slug) {
      score += 75;
    } else if (slug && domain.replace(/\./g, '').includes(slug)) {
      score += 30;
    }

    // Query tokens in hostname or title
    if (tokens.length > 0) {
      const hostMatches = tokens.filter((t) => domain.includes(t)).length;
      const titleMatches = tokens.filter((t) => titleLower.includes(t)).length;
      score += hostMatches * 14 + titleMatches * 8;
      if (titleLower.includes(qLower)) {
        score += 18;
      }
    }

    // Homepage / root path bonus
    if (pathname === '/' || pathname === '') {
      score += 28;
    } else if (pathname.split('/').filter(Boolean).length === 1) {
      score += 8;
    }

    // Penalize login/auth/sub-portals unless explicitly asked for
    if (
      !wantsLogin &&
      (/\b(login|signin|sign-in|signup|auth|sso|account)\b/.test(pathname) ||
        /^(login|signin|accounts|dashboard|portal|status|support|help)\./.test(domain))
    ) {
      score -= 55;
    }

    // Penalize encyclopedia/dictionary/social mirrors unless the query targets them
    if (
      !wantsDocs &&
      /(wikipedia\.org|wikidata\.org|britannica\.com|merriam-webster\.com|dictionary\.cambridge\.org|thefreedictionary\.com)$/i.test(
        domain
      )
    ) {
      score -= 48;
    }

    if (
      /(facebook\.com|instagram\.com|linkedin\.com|twitter\.com|x\.com|youtube\.com|tiktok\.com|reddit\.com)$/i.test(
        domain
      ) &&
      !wantsSocial(domain)
    ) {
      score -= 40;
    }

    return {
      candidate: {
        url: entry.url,
        title: entry.title,
        ...(entry.description ? { description: entry.description } : {}),
        engine: Array.from(entry.engines).join(' · '),
        domain,
      } satisfies WebsiteSearchCandidate,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  // Keep at most 2 URLs per domain so the user sees diverse alternatives
  const finalResults: WebsiteSearchCandidate[] = [];
  const perDomain = new Map<string, number>();
  for (const item of scored) {
    const count = perDomain.get(item.candidate.domain) || 0;
    if (count >= 2) continue;
    perDomain.set(item.candidate.domain, count + 1);
    finalResults.push({
      ...item.candidate,
      position: finalResults.length + 1,
    });
    if (finalResults.length >= 6) break;
  }

  return finalResults;
}

export async function resolveWebsiteInput(
  rawQuery: string,
  engine: SearchEngineOption = 'all'
): Promise<WebsiteResolveResponse> {
  const query = rawQuery.trim();
  if (!query) {
    throw new Error('Please enter a URL or website name.');
  }

  if (looksLikeUrlOrDomain(query)) {
    const normalized = normalizeDirectUrl(query);
    if (!isSafePublicHttpUrl(normalized)) {
      throw new Error('Only public http:// or https:// URLs are permitted.');
    }
    return {
      query,
      isDirectUrl: true,
      resolvedUrl: normalized,
      matchedEngine: 'Direct URL',
      enginesSearched: [],
      results: [],
    };
  }

  const cacheKey = `${engine}:${query.toLowerCase()}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.storedAt <= SEARCH_CACHE_TTL_MS) {
    return cached.data;
  }

  const enginesSearched: string[] = [];
  const tasks: Array<Promise<RawCandidate[]>> = [];

  if (engine === 'all' || engine === 'google') {
    if (geminiClient) {
      enginesSearched.push('Google');
      tasks.push(searchGoogleGrounding(query));
    }
    if (engine === 'google') {
      enginesSearched.push('Bing', 'DuckDuckGo', 'Brand Index');
      tasks.push(searchBing(query, DESKTOP_UA, 'Bing'));
      tasks.push(searchDuckDuckGo(query));
      tasks.push(searchBrandAndSafari(query));
    }
  }

  if (engine === 'all' || engine === 'bing') {
    if (!enginesSearched.includes('Bing')) {
      enginesSearched.push('Bing');
      tasks.push(searchBing(query, DESKTOP_UA, 'Bing'));
    }
  }

  if (engine === 'safari') {
    enginesSearched.push('Safari', 'DuckDuckGo', 'Brand Index');
    tasks.push(searchBing(query, SAFARI_UA, 'Safari'));
    tasks.push(searchDuckDuckGo(query));
    tasks.push(searchBrandAndSafari(query));
  }

  if (engine === 'all' || engine === 'duckduckgo') {
    if (!enginesSearched.includes('DuckDuckGo')) {
      enginesSearched.push('DuckDuckGo');
      tasks.push(searchDuckDuckGo(query));
    }
    if (engine === 'duckduckgo') {
      enginesSearched.push('Bing');
      tasks.push(searchBing(query, SAFARI_UA, 'Bing'));
    }
  }

  if (engine === 'all' && !enginesSearched.includes('Brand Index')) {
    enginesSearched.push('Safari', 'Brand Index');
    tasks.push(searchBrandAndSafari(query));
  }

  const settled = await Promise.allSettled(tasks);
  const rawCandidates: RawCandidate[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      rawCandidates.push(...res.value);
    }
  }

  let ranked = scoreAndRankCandidates(rawCandidates, query);

  // If no strong exact domain match was found, also check direct domain DNS (.com/.org/.io/.ai)
  const slug = query.toLowerCase().replace(/[^a-z0-9]/g, '');
  const hasExactDomain = ranked.some((r) => r.domain.split('.')[0] === slug);
  if (ranked.length === 0 || (!hasExactDomain && query.split(/\s+/).length <= 2)) {
    const probed = await probeDirectDomainCandidate(query);
    if (probed.length > 0) {
      enginesSearched.push('Direct DNS');
      ranked = scoreAndRankCandidates([...rawCandidates, ...probed], query);
    }
  }

  if (ranked.length === 0) {
    throw new Error(`No matching website found for "${query}". Try a more specific name or paste the URL.`);
  }

  const best = ranked[0];
  const result: WebsiteResolveResponse = {
    query,
    isDirectUrl: false,
    resolvedUrl: best.url,
    title: best.title,
    description: best.description,
    matchedEngine: best.engine,
    enginesSearched,
    results: ranked,
  };

  if (searchCache.size >= SEARCH_CACHE_MAX) {
    const oldest = searchCache.keys().next().value;
    if (oldest) searchCache.delete(oldest);
  }
  searchCache.set(cacheKey, { data: result, storedAt: Date.now() });

  return result;
}

export function auditPageSeo(html: string, url: string): SearchSeoAuditItem {
  const recommendations: string[] = [];
  let title = '';
  let metaDescription = '';
  let hasCanonical = false;
  let hasViewport = false;
  let h1Count = 0;
  let h1Text = '';
  let wordCount = 0;
  let hasNoindex = false;
  let hasSchemaOrg = false;
  let hasOpenGraph = false;
  const suggestedQueries: string[] = [];

  try {
    const $ = cheerio.load(html);
    title = $('title').first().text().replace(/\s+/g, ' ').trim();
    metaDescription = (
      $('meta[name="description"]').attr('content') ||
      $('meta[property="og:description"]').attr('content') ||
      ''
    )
      .replace(/\s+/g, ' ')
      .trim();
    hasCanonical = $('link[rel="canonical"]').length > 0;
    hasViewport = $('meta[name="viewport"]').length > 0;
    h1Count = $('h1').length;
    h1Text = $('h1').first().text().replace(/\s+/g, ' ').trim().slice(0, 140);
    const robotsMeta = ($('meta[name="robots"]').attr('content') || '').toLowerCase();
    hasNoindex = /\bnoindex\b/.test(robotsMeta);
    hasSchemaOrg =
      $('script[type="application/ld+json"]').length > 0 ||
      $('[itemscope]').length > 0;
    hasOpenGraph =
      $('meta[property="og:title"]').length > 0 &&
      $('meta[property="og:description"]').length > 0;

    const seenSuggest = new Set<string>();
    const addSuggestion = (raw: string) => {
      const cleaned = raw
        .replace(/[|•·–—:/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const words = cleaned.split(' ').filter((w) => w.length >= 2);
      if (words.length < 2 || words.length > 7) return;
      const phrase = words.join(' ');
      if (!seenSuggest.has(phrase) && suggestedQueries.length < 8) {
        seenSuggest.add(phrase);
        suggestedQueries.push(phrase);
      }
    };

    const metaKw = $('meta[name="keywords"]').attr('content') || '';
    for (const part of metaKw.split(',')) {
      addSuggestion(part);
    }
    if (h1Text) addSuggestion(h1Text);
    for (const part of title.split(/\s*[|\-–—:]\s*/)) {
      addSuggestion(part);
    }
    $('h2')
      .slice(0, 6)
      .each((_, el) => {
        addSuggestion($(el).text());
      });

    const bodyClone = $.root().clone();
    bodyClone.find('script, style, noscript').remove();
    const bodyText = bodyClone.find('body').text().replace(/\s+/g, ' ').trim();
    wordCount = bodyText ? bodyText.split(/\s+/).length : 0;
  } catch {
    // ignore parse errors
  }

  let score = 100;

  if (hasNoindex) {
    score -= 35;
    recommendations.push('Remove noindex from <meta name="robots"> — Google cannot rank or show clicks for noindexed pages.');
  }

  if (!title) {
    score -= 25;
    recommendations.push('Add a clear <title> tag (30–60 chars) targeting your primary search keyword.');
  } else if (title.length < 25) {
    score -= 10;
    recommendations.push(`Title is short (${title.length} chars). Expand to 40–60 chars with clear value to lift SERP CTR.`);
  } else if (title.length > 65) {
    score -= 8;
    recommendations.push(`Title may truncate in Google results (${title.length} chars). Tighten under 60 chars.`);
  }

  if (!metaDescription) {
    score -= 20;
    recommendations.push('Missing meta description — add a compelling 120–155 char summary with a call-to-action to raise CTR from 0%.');
  } else if (metaDescription.length < 70) {
    score -= 8;
    recommendations.push(`Meta description is brief (${metaDescription.length} chars). Aim for 120–155 chars.`);
  } else if (metaDescription.length > 165) {
    score -= 5;
    recommendations.push(`Meta description is long (${metaDescription.length} chars) and may clip in search snippets.`);
  }

  if (h1Count === 0) {
    score -= 15;
    recommendations.push('Add one descriptive <h1> heading aligned with the query intent.');
  } else if (h1Count > 1) {
    score -= 6;
    recommendations.push(`Found ${h1Count} <h1> headings — consolidate to one primary <h1>.`);
  }

  if (wordCount > 0 && wordCount < 250) {
    score -= 8;
    recommendations.push(`Thin page copy (${wordCount} words). Add clear service/FAQ sections (400+ words) to improve average position.`);
  }

  if (!hasCanonical) {
    score -= 10;
    recommendations.push('Add a <link rel="canonical"> tag to prevent duplicate URL dilution.');
  }

  if (!hasViewport) {
    score -= 10;
    recommendations.push('Add <meta name="viewport" content="width=device-width, initial-scale=1"> for mobile-first indexing.');
  }

  if (!hasSchemaOrg) {
    score -= 10;
    recommendations.push('Add Schema.org JSON-LD structured data for rich snippets (improves CTR at positions 10–40).');
  }

  if (!hasOpenGraph) {
    score -= 10;
    recommendations.push('Add og:title and og:description tags for social & discover previews.');
  }

  return {
    url,
    title,
    titleLength: title.length,
    metaDescription,
    metaDescriptionLength: metaDescription.length,
    hasCanonical,
    hasViewport,
    hasH1: h1Count > 0,
    h1Count,
    ...(h1Text ? { h1Text } : {}),
    wordCount,
    hasNoindex,
    hasSchemaOrg,
    hasOpenGraph,
    ...(suggestedQueries.length > 0 ? { suggestedQueries } : {}),
    score: Math.max(0, Math.min(100, score)),
    recommendations,
    auditedAt: Date.now(),
  };
}
