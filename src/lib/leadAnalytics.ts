import type {
  AcquisitionCohortRow,
  AcquisitionRow,
  BrowserStatus,
  DeviceSession,
  HeartbeatLeadEventInput,
  LandingPageRow,
  LeadAnalyticsSnapshot,
  LeadAudienceSegment,
  LeadContactInfo,
  LeadEventRecord,
  LeadEventType,
  LeadLossCategory,
  LeadLossReasonRow,
  LeadLossSessionItem,
  LeadRecentEventItem,
  LeadRecordItem,
  LeadStage,
  QualifiedChannelRow,
  TrafficAttribution,
  TrafficAttributionInput,
  TrafficChannelGroup,
} from '../types.ts';

export interface TrafficSourcePreset {
  id: string;
  label: string;
  channel: TrafficChannelGroup;
  source: string;
  medium: string;
  campaign?: string;
  referrer?: string;
}

export const TRAFFIC_SOURCE_PRESETS: TrafficSourcePreset[] = [
  {
    id: 'direct',
    label: 'Direct',
    channel: 'Direct',
    source: '(direct)',
    medium: '(none)',
  },
  {
    id: 'organic_search',
    label: 'Organic Search (Google)',
    channel: 'Organic Search',
    source: 'google',
    medium: 'organic',
    referrer: 'https://www.google.com/',
  },
  {
    id: 'paid_search',
    label: 'Paid Search (Google Ads)',
    channel: 'Paid Search',
    source: 'google',
    medium: 'cpc',
    campaign: 'search_leads',
    referrer: 'https://www.google.com/',
  },
  {
    id: 'organic_social',
    label: 'Organic Social (Instagram)',
    channel: 'Organic Social',
    source: 'instagram',
    medium: 'social',
    referrer: 'https://www.instagram.com/',
  },
  {
    id: 'paid_social',
    label: 'Paid Social (Meta Ads)',
    channel: 'Paid Social',
    source: 'meta',
    medium: 'paid_social',
    campaign: 'lead_gen_mobile',
    referrer: 'https://l.instagram.com/',
  },
  {
    id: 'referral',
    label: 'Referral',
    channel: 'Referral',
    source: 'partner_referral',
    medium: 'referral',
    referrer: 'https://news.ycombinator.com/',
  },
  {
    id: 'email',
    label: 'Email Campaign',
    channel: 'Email',
    source: 'newsletter',
    medium: 'email',
    campaign: 'weekly_digest',
  },
];

const SEARCH_HOSTS = [
  'google.',
  'bing.com',
  'duckduckgo.com',
  'search.yahoo.',
  'baidu.com',
  'yandex.',
  'ecosia.org',
];

const SOCIAL_HOSTS = [
  'instagram.com',
  'facebook.com',
  'fb.com',
  'meta',
  'tiktok.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  't.co',
  'youtube.com',
  'reddit.com',
  'pinterest.com',
  'threads.net',
];

export function classifyChannelGroup(opts: {
  source?: string;
  medium?: string;
  referrer?: string;
  hasGclid?: boolean;
  hasFbclid?: boolean;
}): TrafficChannelGroup {
  const src = (opts.source || '').toLowerCase();
  const med = (opts.medium || '').toLowerCase();
  const ref = (opts.referrer || '').toLowerCase();

  if (
    opts.hasGclid ||
    /^(cpc|ppc|paidsearch|paid_search|sem)$/.test(med) ||
    (med === 'paid' && SEARCH_HOSTS.some((h) => src.includes(h)))
  ) {
    return 'Paid Search';
  }

  if (
    opts.hasFbclid ||
    /^(paid_social|paidsocial|social_paid|social-paid)$/.test(med) ||
    (/^(cpc|cpm|paid)$/.test(med) && SOCIAL_HOSTS.some((h) => src.includes(h)))
  ) {
    return 'Paid Social';
  }

  if (med === 'email' || med === 'e-mail' || src.includes('newsletter') || src.includes('email')) {
    return 'Email';
  }

  if (/^(display|banner|cpm|programmatic|affiliate)$/.test(med)) {
    return 'Display';
  }

  if (
    med === 'organic' ||
    (SEARCH_HOSTS.some((h) => src.includes(h) || ref.includes(h)) && !med.includes('cpc'))
  ) {
    return 'Organic Search';
  }

  if (
    /^(social|social-network|social-media|sm)$/.test(med) ||
    SOCIAL_HOSTS.some((h) => src.includes(h) || ref.includes(h))
  ) {
    return 'Organic Social';
  }

  if (med === 'referral' || (ref && ref.startsWith('http'))) {
    return 'Referral';
  }

  if (src && src !== '(direct)') {
    return 'Referral';
  }

  return 'Direct';
}

export function resolveTrafficAttribution(
  url: string,
  input?: TrafficAttributionInput | null
): TrafficAttribution {
  const preset = input?.preset
    ? TRAFFIC_SOURCE_PRESETS.find((p) => p.id === input.preset)
    : undefined;

  let utmSource = '';
  let utmMedium = '';
  let utmCampaign = '';
  let hasGclid = false;
  let hasFbclid = false;

  try {
    const parsed = new URL(url);
    utmSource = parsed.searchParams.get('utm_source')?.trim() || '';
    utmMedium = parsed.searchParams.get('utm_medium')?.trim() || '';
    utmCampaign = parsed.searchParams.get('utm_campaign')?.trim() || '';
    hasGclid = Boolean(parsed.searchParams.get('gclid') || parsed.searchParams.get('msclkid'));
    hasFbclid = Boolean(parsed.searchParams.get('fbclid') || parsed.searchParams.get('ttclid'));
  } catch {
    // ignore malformed url
  }

  const referrer =
    (input?.referrer || '').trim() || preset?.referrer || undefined;

  let refHost = '';
  if (referrer) {
    try {
      refHost = new URL(referrer).hostname.replace(/^www\./, '');
    } catch {
      refHost = '';
    }
  }

  const source =
    utmSource ||
    (input?.source || '').trim() ||
    preset?.source ||
    (hasGclid ? 'google' : hasFbclid ? 'meta' : refHost || '(direct)');

  const medium =
    utmMedium ||
    (input?.medium || '').trim() ||
    preset?.medium ||
    (hasGclid ? 'cpc' : hasFbclid ? 'paid_social' : refHost ? 'referral' : '(none)');

  const campaign =
    utmCampaign ||
    (input?.campaign || '').trim() ||
    preset?.campaign ||
    undefined;

  const channel =
    input?.channel && !utmSource && !utmMedium
      ? input.channel
      : preset && !utmSource && !utmMedium && !input?.source && !input?.medium
        ? preset.channel
        : classifyChannelGroup({ source, medium, referrer, hasGclid, hasFbclid });

  return {
    channel,
    source,
    medium,
    ...(campaign ? { campaign } : {}),
    ...(referrer ? { referrer } : {}),
  };
}

export function appendAttributionToUrl(
  rawUrl: string,
  input?: TrafficAttributionInput | null
): string {
  if (!input) return rawUrl;
  const preset = input.preset
    ? TRAFFIC_SOURCE_PRESETS.find((p) => p.id === input.preset)
    : undefined;
  const source = (input.source || preset?.source || '').trim();
  const medium = (input.medium || preset?.medium || '').trim();
  const campaign = (input.campaign || preset?.campaign || '').trim();

  if (!source || source === '(direct)') return rawUrl;

  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('utm_source')) {
      parsed.searchParams.set('utm_source', source);
    }
    if (medium && medium !== '(none)' && !parsed.searchParams.has('utm_medium')) {
      parsed.searchParams.set('utm_medium', medium);
    }
    if (campaign && !parsed.searchParams.has('utm_campaign')) {
      parsed.searchParams.set('utm_campaign', campaign);
    }
    return parsed.href;
  } catch {
    return rawUrl;
  }
}

const LEAD_STAGE_RANK: Record<LeadStage, number> = {
  visitor: 0,
  engaged: 1,
  form_started: 2,
  lead_acquired: 3,
  qualified: 4,
  disqualified: 5,
  lost: 5,
};

export function isLeadConvertedStage(stage?: LeadStage): boolean {
  return stage === 'lead_acquired' || stage === 'qualified';
}

function sanitizeLeadContact(raw?: LeadContactInfo | null): LeadContactInfo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const clean = (val: unknown, max = 100): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim().replace(/\s+/g, ' ').slice(0, max);
    return trimmed || undefined;
  };
  const out: LeadContactInfo = {
    ...(clean(raw.name, 80) ? { name: clean(raw.name, 80) } : {}),
    ...(clean(raw.email, 120) ? { email: clean(raw.email, 120) } : {}),
    ...(clean(raw.phone, 40) ? { phone: clean(raw.phone, 40) } : {}),
    ...(clean(raw.company, 80) ? { company: clean(raw.company, 80) } : {}),
    ...(clean(raw.formName, 80) ? { formName: clean(raw.formName, 80) } : {}),
  };
  return Object.keys(out).length > 0 ? out : undefined;
}

export function computeLeadEngagementScore(
  session: Pick<DeviceSession, 'scrollPercent' | 'interactions' | 'history' | 'leadStage' | 'leadContact'>,
  browseMs: number
): number {
  const dwellPts = Math.min(35, Math.round((Math.max(0, browseMs) / 45_000) * 35));
  const scrollPts = Math.min(25, Math.round((Math.max(0, Math.min(100, session.scrollPercent)) / 100) * 25));
  const interactionPts = Math.min(20, Math.max(0, session.interactions) * 4);
  const depthPts = session.history.length >= 2 ? 10 : 0;
  const contactPts = session.leadContact?.email || session.leadContact?.phone ? 5 : 0;
  const stagePts = session.leadStage === 'qualified' ? 5 : 0;
  return Math.max(0, Math.min(100, dwellPts + scrollPts + interactionPts + depthPts + contactPts + stagePts));
}

export function applyLeadEventToSession(
  session: DeviceSession,
  input: HeartbeatLeadEventInput,
  now = Date.now()
): LeadEventRecord {
  const channel =
    session.sessionAttribution?.channel ||
    session.firstAttribution?.channel ||
    'Direct';
  const eventUrl = (input.url || session.current_url).slice(0, 500);
  const label =
    (input.label || '').trim().slice(0, 120) ||
    formatLeadEventLabel(input.type);
  const ts =
    typeof input.timestamp === 'number' && Number.isFinite(input.timestamp)
      ? input.timestamp
      : now;
  const contact = sanitizeLeadContact(input.contact);

  if (contact) {
    session.leadContact = {
      ...(session.leadContact || {}),
      ...contact,
    };
  }

  const record: LeadEventRecord = {
    id: `lead-${ts}-${Math.random().toString(36).slice(2, 6)}`,
    type: input.type,
    label,
    url: eventUrl,
    timestamp: ts,
    channel,
    ...(input.reason ? { reason: input.reason.trim().slice(0, 140) } : {}),
    ...(contact ? { contact } : {}),
  };

  if (!session.leadEvents) {
    session.leadEvents = [];
  }
  session.leadEvents.push(record);
  if (session.leadEvents.length > 12) {
    session.leadEvents = session.leadEvents.slice(-12);
  }

  const curStage: LeadStage = session.leadStage || 'visitor';

  if (input.type === 'disqualify_lead' || input.type === 'close_unconvert_lead') {
    session.leadStage = 'disqualified';
    session.leadQualifiedAt = undefined;
    session.disqualificationReason =
      record.reason ||
      (input.type === 'disqualify_lead'
        ? 'Disqualified lead criteria'
        : 'Lead closed without conversion');
  } else if (input.type === 'qualify_lead' || input.type === 'close_convert_lead') {
    if (!session.leadAcquiredAt) session.leadAcquiredAt = ts;
    session.leadStage = 'qualified';
    session.leadQualifiedAt = ts;
    session.disqualificationReason = undefined;
  } else if (input.type === 'generate_lead') {
    if (!session.leadAcquiredAt) session.leadAcquiredAt = ts;
    if (curStage === 'disqualified' || LEAD_STAGE_RANK[curStage] < LEAD_STAGE_RANK.lead_acquired) {
      session.leadStage = 'lead_acquired';
      session.disqualificationReason = undefined;
    }
  } else if (input.type === 'form_start') {
    if (LEAD_STAGE_RANK[curStage] < LEAD_STAGE_RANK.form_started) {
      session.leadStage = 'form_started';
    }
  } else if (input.type === 'cta_click') {
    if (LEAD_STAGE_RANK[curStage] < LEAD_STAGE_RANK.engaged) {
      session.leadStage = 'engaged';
    }
  }

  return record;
}

export function autoQualifyEngagedLeads(
  sessionsIterable: Iterable<DeviceSession>,
  opts: {
    minBrowseMs?: number;
    minScrollPercent?: number;
    minInteractions?: number;
    now?: number;
  } = {}
): { qualifiedCount: number; sessionIds: string[] } {
  const minBrowseMs = opts.minBrowseMs ?? 10_000;
  const minScrollPercent = opts.minScrollPercent ?? 30;
  const minInteractions = opts.minInteractions ?? 2;
  const now = opts.now ?? Date.now();
  const sessionIds: string[] = [];

  for (const session of sessionsIterable) {
    if (session.leadStage !== 'lead_acquired') continue;
    const meetsEngagement =
      session.totalBrowseMs >= minBrowseMs ||
      session.scrollPercent >= minScrollPercent ||
      session.interactions >= minInteractions ||
      session.history.length >= 2 ||
      Boolean(session.leadContact?.email || session.leadContact?.phone);

    if (!meetsEngagement) continue;

    applyLeadEventToSession(
      session,
      {
        type: 'qualify_lead',
        label: 'Auto-qualified by engagement criteria',
        reason: `Qualified (${Math.round(session.totalBrowseMs / 1000)}s dwell · ${session.scrollPercent}% scroll)`,
      },
      now
    );
    sessionIds.push(session.id);
  }

  return { qualifiedCount: sessionIds.length, sessionIds };
}

export function maybeAutoQualifySession(
  session: DeviceSession,
  now = Date.now()
): LeadEventRecord | null {
  if (session.leadStage !== 'lead_acquired') return null;
  const hasContact = Boolean(session.leadContact?.email || session.leadContact?.phone);
  const deepDwell =
    session.totalBrowseMs >= 8_000 &&
    (session.scrollPercent >= 30 || session.interactions >= 3 || session.history.length >= 2);
  const multiSignalJourney =
    session.scrollPercent >= 50 &&
    session.interactions >= 4 &&
    session.history.length >= 2;
  const contactWithActivity =
    hasContact &&
    (session.totalBrowseMs >= 3_000 || session.interactions >= 2 || session.scrollPercent >= 20);

  if (!deepDwell && !multiSignalJourney && !contactWithActivity) return null;

  return applyLeadEventToSession(
    session,
    {
      type: 'qualify_lead',
      label: 'Qualified by engagement criteria',
      reason: hasContact
        ? `Contact + ${Math.round(session.totalBrowseMs / 1000)}s dwell`
        : `${Math.round(session.totalBrowseMs / 1000)}s dwell · ${session.scrollPercent}% scroll`,
    },
    now
  );
}

function formatLeadEventLabel(type: LeadEventType): string {
  switch (type) {
    case 'form_start':
      return 'Form started';
    case 'cta_click':
      return 'Lead CTA clicked';
    case 'generate_lead':
      return 'Lead submitted';
    case 'qualify_lead':
      return 'Lead qualified';
    case 'close_convert_lead':
      return 'Lead converted';
    case 'disqualify_lead':
      return 'Lead disqualified';
    case 'close_unconvert_lead':
      return 'Lead closed unconverted';
  }
}

export function isSessionEngaged(session: DeviceSession, totalBrowseMs: number): boolean {
  if (totalBrowseMs >= 10_000) return true;
  if (session.scrollPercent >= 30) return true;
  if (session.interactions >= 2) return true;
  if (session.history.length >= 2) return true;
  if (
    session.leadStage === 'form_started' ||
    session.leadStage === 'lead_acquired' ||
    session.leadStage === 'qualified'
  ) {
    return true;
  }
  return false;
}

function evaluateLoss(
  session: DeviceSession,
  status: BrowserStatus,
  totalBrowseMs: number,
  now: number
): { category: LeadLossCategory; reason: string } | null {
  if (session.leadStage === 'disqualified') {
    return {
      category: 'disqualified',
      reason: session.disqualificationReason || 'Lead marked disqualified',
    };
  }
  if (isLeadConvertedStage(session.leadStage)) {
    return null;
  }

  const idleAgeMs =
    session.lastHeartbeatAt > 0
      ? now - session.lastHeartbeatAt
      : now - (session.lastLoadedAt || session.createdAt);

  if (session.leadStage === 'form_started' && status === 'idle' && idleAgeMs >= 10_000) {
    return {
      category: 'form_abandoned',
      reason: 'Form started and abandoned before submission',
    };
  }

  if (
    status === 'idle' &&
    totalBrowseMs < 10_000 &&
    session.scrollPercent < 10 &&
    session.interactions === 0 &&
    session.history.length <= 1 &&
    idleAgeMs >= 10_000
  ) {
    return {
      category: 'bounce',
      reason: 'Zero-engagement bounce (< 10s & < 10% scroll)',
    };
  }

  if (status === 'idle' && idleAgeMs >= 15_000) {
    return {
      category: 'idle_dropoff',
      reason: 'Session went idle before lead conversion',
    };
  }

  return null;
}

function cleanDisplayUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    parsed.hash = '';
    return `${parsed.origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return raw;
  }
}

export function computeLeadAnalytics(
  sessionsIterable: Iterable<DeviceSession>,
  now: number,
  getStatus: (s: DeviceSession, now: number) => { status: BrowserStatus; pendingMs: number }
): LeadAnalyticsSnapshot {
  let totalUsers = 0;
  let newUsers = 0;
  let returningUsers = 0;
  let engagedSessions = 0;
  let totalBrowseMsAll = 0;
  let totalCtaClicks = 0;
  let totalFormStarts = 0;
  let totalLeads = 0;
  let qualifiedLeads = 0;
  let disqualifiedLeads = 0;
  let lostLeads = 0;

  interface AcqAcc {
    channel: TrafficChannelGroup;
    source: string;
    medium: string;
    campaign: string;
    users: number;
    newUsers: number;
    sessions: number;
    activeBrowsers: number;
    engagedSessions: number;
    browseMs: number;
    ctaClicks: number;
    formStarts: number;
    leads: number;
    qualifiedLeads: number;
  }

  const userAcqMap = new Map<string, AcqAcc>();
  const trafficAcqMap = new Map<string, AcqAcc>();

  interface LandingAcc {
    url: string;
    sessions: number;
    users: number;
    newUsers: number;
    engagedSessions: number;
    browseMs: number;
    scrollSum: number;
    bounces: number;
    leads: number;
  }
  const landingMap = new Map<string, LandingAcc>();

  interface CohortAcc {
    id: string;
    label: string;
    createdAt: number;
    users: number;
    activeNow: number;
    engagedUsers: number;
    multiStepUsers: number;
    leads: number;
  }
  const cohortMap = new Map<string, CohortAcc>();

  interface LossAcc {
    reason: string;
    category: LeadLossCategory;
    count: number;
    channelCounts: Map<string, number>;
  }
  const lossReasonMap = new Map<string, LossAcc>();
  const affectedSessions: LeadLossSessionItem[] = [];
  const recentEvents: LeadRecentEventItem[] = [];

  // Audience counters
  let iosUsers = 0;
  let iosEngaged = 0;
  let iosBrowseMs = 0;
  let iosLeads = 0;

  let androidUsers = 0;
  let androidEngaged = 0;
  let androidBrowseMs = 0;
  let androidLeads = 0;

  let deepReaderUsers = 0;
  let deepReaderBrowseMs = 0;
  let deepReaderLeads = 0;

  let multiPageUsers = 0;
  let multiPageBrowseMs = 0;
  let multiPageLeads = 0;

  let formStarterUsers = 0;
  let formStarterBrowseMs = 0;
  let formStarterLeads = 0;

  let engagedOnlyUsers = 0;
  let engagedOnlyBrowseMs = 0;

  const leadItems: LeadRecordItem[] = [];
  let leadBrowseSum = 0;
  let leadScoreSum = 0;
  let qualBrowseSum = 0;
  let qualScoreSum = 0;
  const qualChannelMap = new Map<
    TrafficChannelGroup,
    { acquired: number; qualified: number; browseMsSum: number; scoreSum: number }
  >();

  const displayUrlCache = new Map<string, string>();
  const getCachedDisplayUrl = (raw: string): string => {
    let cached = displayUrlCache.get(raw);
    if (cached === undefined) {
      cached = cleanDisplayUrl(raw);
      displayUrlCache.set(raw, cached);
    }
    return cached;
  };

  for (const session of sessionsIterable) {
    totalUsers += 1;
    const { status, pendingMs } = getStatus(session, now);
    const browseMs = session.totalBrowseMs + pendingMs;
    totalBrowseMsAll += browseMs;

    const isReturning = session.history.length > 1;
    if (isReturning) returningUsers += 1;
    else newUsers += 1;

    const firstAttr = session.firstAttribution || resolveTrafficAttribution(session.landingUrl || session.current_url);
    const sessAttr = session.sessionAttribution || firstAttr;
    const engaged = isSessionEngaged(session, browseMs);
    if (engaged) engagedSessions += 1;

    const events = session.leadEvents || [];
    let hasCta = false;
    let hasFormStart = false;
    let hasLead = isLeadConvertedStage(session.leadStage);
    let hasQualified = session.leadStage === 'qualified';
    let lastLeadNote = '';

    for (const ev of events) {
      if (ev.type === 'cta_click') hasCta = true;
      if (ev.type === 'form_start') hasFormStart = true;
      if (ev.type === 'generate_lead' || ev.type === 'close_convert_lead') {
        if (session.leadStage !== 'disqualified') hasLead = true;
        if (ev.reason || ev.label) lastLeadNote = ev.reason || ev.label;
      }
      if (ev.type === 'qualify_lead' || ev.type === 'close_convert_lead') {
        if (session.leadStage !== 'disqualified') {
          hasLead = true;
          hasQualified = true;
        }
        if (ev.reason || ev.label) lastLeadNote = ev.reason || ev.label;
      }
      if (recentEvents.length < 250) {
        recentEvents.push({
          ...ev,
          deviceId: session.id,
          deviceName: session.name,
          platform: session.platform,
        });
      }
    }

    if (session.leadStage === 'disqualified') {
      hasLead = false;
      hasQualified = false;
    }

    if (session.leadStage === 'form_started') hasFormStart = true;
    if (hasCta) totalCtaClicks += 1;
    if (hasFormStart) totalFormStarts += 1;
    if (hasLead) totalLeads += 1;
    if (hasQualified) qualifiedLeads += 1;

    if (hasLead) {
      const score = computeLeadEngagementScore(session, browseMs);
      leadBrowseSum += browseMs;
      leadScoreSum += score;
      if (hasQualified) {
        qualBrowseSum += browseMs;
        qualScoreSum += score;
      }

      const qc = qualChannelMap.get(sessAttr.channel) || {
        acquired: 0,
        qualified: 0,
        browseMsSum: 0,
        scoreSum: 0,
      };
      qc.acquired += 1;
      if (hasQualified) {
        qc.qualified += 1;
        qc.browseMsSum += browseMs;
        qc.scoreSum += score;
      }
      qualChannelMap.set(sessAttr.channel, qc);

      if (leadItems.length < 150) {
        leadItems.push({
          deviceId: session.id,
          deviceName: session.name,
          platform: session.platform,
          model: session.model,
          stage: hasQualified ? 'qualified' : 'lead_acquired',
          acquiredAt: session.leadAcquiredAt || session.lastLoadedAt || session.createdAt,
          ...(hasQualified ? { qualifiedAt: session.leadQualifiedAt || now } : {}),
          channel: sessAttr.channel,
          source: sessAttr.source,
          medium: sessAttr.medium,
          campaign: sessAttr.campaign || '(not set)',
          landingUrl: getCachedDisplayUrl(session.landingUrl || session.history[0] || session.current_url),
          conversionUrl: getCachedDisplayUrl(session.current_url),
          browseMs,
          scrollPercent: session.scrollPercent,
          interactions: session.interactions,
          engagementScore: score,
          ...(session.leadContact ? { contact: session.leadContact } : {}),
          ...(lastLeadNote ? { note: lastLeadNote } : {}),
        });
      }
    }

    // User acquisition bucket (firstAttribution)
    const uKey = `${firstAttr.channel}|${firstAttr.source}|${firstAttr.medium}|${firstAttr.campaign || '(not set)'}`;
    let uAcc = userAcqMap.get(uKey);
    if (!uAcc) {
      uAcc = {
        channel: firstAttr.channel,
        source: firstAttr.source,
        medium: firstAttr.medium,
        campaign: firstAttr.campaign || '(not set)',
        users: 0,
        newUsers: 0,
        sessions: 0,
        activeBrowsers: 0,
        engagedSessions: 0,
        browseMs: 0,
        ctaClicks: 0,
        formStarts: 0,
        leads: 0,
        qualifiedLeads: 0,
      };
      userAcqMap.set(uKey, uAcc);
    }
    uAcc.users += 1;
    if (!isReturning) uAcc.newUsers += 1;
    uAcc.sessions += 1;
    if (status === 'browsing') uAcc.activeBrowsers += 1;
    if (engaged) uAcc.engagedSessions += 1;
    uAcc.browseMs += browseMs;
    if (hasCta) uAcc.ctaClicks += 1;
    if (hasFormStart) uAcc.formStarts += 1;
    if (hasLead) uAcc.leads += 1;
    if (hasQualified) uAcc.qualifiedLeads += 1;

    // Traffic acquisition bucket (sessionAttribution)
    const tKey = `${sessAttr.channel}|${sessAttr.source}|${sessAttr.medium}|${sessAttr.campaign || '(not set)'}`;
    let tAcc = trafficAcqMap.get(tKey);
    if (!tAcc) {
      tAcc = {
        channel: sessAttr.channel,
        source: sessAttr.source,
        medium: sessAttr.medium,
        campaign: sessAttr.campaign || '(not set)',
        users: 0,
        newUsers: 0,
        sessions: 0,
        activeBrowsers: 0,
        engagedSessions: 0,
        browseMs: 0,
        ctaClicks: 0,
        formStarts: 0,
        leads: 0,
        qualifiedLeads: 0,
      };
      trafficAcqMap.set(tKey, tAcc);
    }
    tAcc.users += 1;
    if (!isReturning) tAcc.newUsers += 1;
    tAcc.sessions += 1;
    if (status === 'browsing') tAcc.activeBrowsers += 1;
    if (engaged) tAcc.engagedSessions += 1;
    tAcc.browseMs += browseMs;
    if (hasCta) tAcc.ctaClicks += 1;
    if (hasFormStart) tAcc.formStarts += 1;
    if (hasLead) tAcc.leads += 1;
    if (hasQualified) tAcc.qualifiedLeads += 1;

    // Landing page bucket
    const landingUrl = getCachedDisplayUrl(session.landingUrl || session.history[0] || session.current_url);
    let lAcc = landingMap.get(landingUrl);
    if (!lAcc) {
      lAcc = {
        url: landingUrl,
        sessions: 0,
        users: 0,
        newUsers: 0,
        engagedSessions: 0,
        browseMs: 0,
        scrollSum: 0,
        bounces: 0,
        leads: 0,
      };
      landingMap.set(landingUrl, lAcc);
    }
    lAcc.sessions += 1;
    lAcc.users += 1;
    if (!isReturning) lAcc.newUsers += 1;
    if (engaged) lAcc.engagedSessions += 1;
    else lAcc.bounces += 1;
    lAcc.browseMs += browseMs;
    lAcc.scrollSum += session.scrollPercent;
    if (hasLead) lAcc.leads += 1;

    // Cohorts grouped by 1-minute acquisition wave
    const cohortMinute = Math.floor(session.createdAt / 60_000) * 60_000;
    const cohortKey = String(cohortMinute);
    let cAcc = cohortMap.get(cohortKey);
    if (!cAcc) {
      const d = new Date(cohortMinute);
      const label = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      cAcc = {
        id: cohortKey,
        label: `Wave ${label}`,
        createdAt: cohortMinute,
        users: 0,
        activeNow: 0,
        engagedUsers: 0,
        multiStepUsers: 0,
        leads: 0,
      };
      cohortMap.set(cohortKey, cAcc);
    }
    cAcc.users += 1;
    if (status === 'browsing') cAcc.activeNow += 1;
    if (engaged) cAcc.engagedUsers += 1;
    if (session.history.length >= 2 || browseMs >= 30_000) cAcc.multiStepUsers += 1;
    if (hasLead) cAcc.leads += 1;

    // Audiences
    if (session.platform === 'ios') {
      iosUsers += 1;
      if (engaged) iosEngaged += 1;
      iosBrowseMs += browseMs;
      if (hasLead) iosLeads += 1;
    } else {
      androidUsers += 1;
      if (engaged) androidEngaged += 1;
      androidBrowseMs += browseMs;
      if (hasLead) androidLeads += 1;
    }
    if (session.scrollPercent >= 50) {
      deepReaderUsers += 1;
      deepReaderBrowseMs += browseMs;
      if (hasLead) deepReaderLeads += 1;
    }
    if (session.history.length >= 2) {
      multiPageUsers += 1;
      multiPageBrowseMs += browseMs;
      if (hasLead) multiPageLeads += 1;
    }
    if (hasFormStart || hasLead) {
      formStarterUsers += 1;
      formStarterBrowseMs += browseMs;
      if (hasLead) formStarterLeads += 1;
    }
    if (engaged) {
      engagedOnlyUsers += 1;
      engagedOnlyBrowseMs += browseMs;
    }

    // Disqualification & loss
    const loss = evaluateLoss(session, status, browseMs, now);
    if (loss) {
      if (loss.category === 'disqualified') disqualifiedLeads += 1;
      else lostLeads += 1;

      const lrKey = `${loss.category}:${loss.reason}`;
      let lr = lossReasonMap.get(lrKey);
      if (!lr) {
        lr = {
          reason: loss.reason,
          category: loss.category,
          count: 0,
          channelCounts: new Map(),
        };
        lossReasonMap.set(lrKey, lr);
      }
      lr.count += 1;
      lr.channelCounts.set(
        sessAttr.channel,
        (lr.channelCounts.get(sessAttr.channel) || 0) + 1
      );

      if (affectedSessions.length < 40) {
        affectedSessions.push({
          deviceId: session.id,
          deviceName: session.name,
          url: session.current_url,
          channel: sessAttr.channel,
          category: loss.category,
          reason: loss.reason,
          browseMs,
          scrollPercent: session.scrollPercent,
        });
      }
    }
  }

  const mapToAcqRows = (map: Map<string, AcqAcc>): AcquisitionRow[] =>
    Array.from(map.values())
      .map((a) => ({
        channel: a.channel,
        source: a.source,
        medium: a.medium,
        campaign: a.campaign,
        users: a.users,
        newUsers: a.newUsers,
        sessions: a.sessions,
        activeBrowsers: a.activeBrowsers,
        engagedSessions: a.engagedSessions,
        engagementRate: a.sessions > 0 ? Math.round((a.engagedSessions / a.sessions) * 1000) / 10 : 0,
        avgBrowseMs: a.sessions > 0 ? Math.round(a.browseMs / a.sessions) : 0,
        ctaClicks: a.ctaClicks,
        formStarts: a.formStarts,
        leads: a.leads,
        qualifiedLeads: a.qualifiedLeads,
        conversionRate: a.users > 0 ? Math.round((a.leads / a.users) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.users - a.users || b.engagedSessions - a.engagedSessions);

  const audiences: LeadAudienceSegment[] = [
    {
      id: 'all_users',
      name: 'All Users',
      description: 'Every launched mobile viewport session',
      users: totalUsers,
      sessions: totalUsers,
      engagedSessions,
      avgBrowseMs: totalUsers > 0 ? Math.round(totalBrowseMsAll / totalUsers) : 0,
      leads: totalLeads,
      conversionRate: totalUsers > 0 ? Math.round((totalLeads / totalUsers) * 1000) / 10 : 0,
    },
    {
      id: 'engaged_users',
      name: 'Engaged Visitors',
      description: '10s+ dwell, 30%+ scroll, 2+ interactions, or multi-page',
      users: engagedOnlyUsers,
      sessions: engagedOnlyUsers,
      engagedSessions: engagedOnlyUsers,
      avgBrowseMs: engagedOnlyUsers > 0 ? Math.round(engagedOnlyBrowseMs / engagedOnlyUsers) : 0,
      leads: totalLeads,
      conversionRate: engagedOnlyUsers > 0 ? Math.round((totalLeads / engagedOnlyUsers) * 1000) / 10 : 0,
    },
    {
      id: 'deep_readers',
      name: 'Deep Scroll Readers (50%+)',
      description: 'Sessions scrolling past 50% of landing or inner pages',
      users: deepReaderUsers,
      sessions: deepReaderUsers,
      engagedSessions: deepReaderUsers,
      avgBrowseMs: deepReaderUsers > 0 ? Math.round(deepReaderBrowseMs / deepReaderUsers) : 0,
      leads: deepReaderLeads,
      conversionRate: deepReaderUsers > 0 ? Math.round((deepReaderLeads / deepReaderUsers) * 1000) / 10 : 0,
    },
    {
      id: 'multi_page',
      name: 'Multi-Page Explorers',
      description: 'Navigated 2 or more pages in session history',
      users: multiPageUsers,
      sessions: multiPageUsers,
      engagedSessions: multiPageUsers,
      avgBrowseMs: multiPageUsers > 0 ? Math.round(multiPageBrowseMs / multiPageUsers) : 0,
      leads: multiPageLeads,
      conversionRate: multiPageUsers > 0 ? Math.round((multiPageLeads / multiPageUsers) * 1000) / 10 : 0,
    },
    {
      id: 'high_intent',
      name: 'High-Intent / Form Starters',
      description: 'Interacted with a form or submitted a lead inquiry',
      users: formStarterUsers,
      sessions: formStarterUsers,
      engagedSessions: formStarterUsers,
      avgBrowseMs: formStarterUsers > 0 ? Math.round(formStarterBrowseMs / formStarterUsers) : 0,
      leads: formStarterLeads,
      conversionRate: formStarterUsers > 0 ? Math.round((formStarterLeads / formStarterUsers) * 1000) / 10 : 0,
    },
    {
      id: 'ios_devices',
      name: 'iOS Safari Fleet',
      description: 'iPhone & iOS emulated or real viewports',
      users: iosUsers,
      sessions: iosUsers,
      engagedSessions: iosEngaged,
      avgBrowseMs: iosUsers > 0 ? Math.round(iosBrowseMs / iosUsers) : 0,
      leads: iosLeads,
      conversionRate: iosUsers > 0 ? Math.round((iosLeads / iosUsers) * 1000) / 10 : 0,
    },
    {
      id: 'android_devices',
      name: 'Android Chrome Fleet',
      description: 'Android emulated or USB bridge viewports',
      users: androidUsers,
      sessions: androidUsers,
      engagedSessions: androidEngaged,
      avgBrowseMs: androidUsers > 0 ? Math.round(androidBrowseMs / androidUsers) : 0,
      leads: androidLeads,
      conversionRate: androidUsers > 0 ? Math.round((androidLeads / androidUsers) * 1000) / 10 : 0,
    },
  ];

  const landingPages: LandingPageRow[] = Array.from(landingMap.values())
    .map((l) => ({
      url: l.url,
      sessions: l.sessions,
      users: l.users,
      newUsers: l.newUsers,
      engagedSessions: l.engagedSessions,
      avgBrowseMs: l.sessions > 0 ? Math.round(l.browseMs / l.sessions) : 0,
      avgScrollPercent: l.sessions > 0 ? Math.round(l.scrollSum / l.sessions) : 0,
      bounceRate: l.sessions > 0 ? Math.round((l.bounces / l.sessions) * 1000) / 10 : 0,
      leads: l.leads,
      conversionRate: l.sessions > 0 ? Math.round((l.leads / l.sessions) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.sessions - a.sessions || b.leads - a.leads);

  const cohorts: AcquisitionCohortRow[] = Array.from(cohortMap.values())
    .map((c) => ({
      ...c,
      retentionRate: c.users > 0 ? Math.round((c.multiStepUsers / c.users) * 1000) / 10 : 0,
      leadRate: c.users > 0 ? Math.round((c.leads / c.users) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 24);

  const totalLostOrDisqualified = disqualifiedLeads + lostLeads;
  const reasons: LeadLossReasonRow[] = Array.from(lossReasonMap.values())
    .map((r) => {
      let topChannel = 'Direct';
      let topCount = -1;
      for (const [ch, cnt] of r.channelCounts.entries()) {
        if (cnt > topCount) {
          topCount = cnt;
          topChannel = ch;
        }
      }
      return {
        reason: r.reason,
        category: r.category,
        count: r.count,
        sharePercent:
          totalLostOrDisqualified > 0
            ? Math.round((r.count / totalLostOrDisqualified) * 1000) / 10
            : 0,
        topChannel,
      };
    })
    .sort((a, b) => b.count - a.count);

  recentEvents.sort((a, b) => b.timestamp - a.timestamp);
  leadItems.sort((a, b) => b.acquiredAt - a.acquiredAt);
  const qualifiedLeadItems = leadItems
    .filter((i) => i.stage === 'qualified')
    .sort((a, b) => (b.qualifiedAt || b.acquiredAt) - (a.qualifiedAt || a.acquiredAt));

  const byQualifiedChannel: QualifiedChannelRow[] = Array.from(qualChannelMap.entries())
    .map(([channel, c]) => ({
      channel,
      acquired: c.acquired,
      qualified: c.qualified,
      qualifyRate: c.acquired > 0 ? Math.round((c.qualified / c.acquired) * 1000) / 10 : 0,
      avgBrowseMs: c.qualified > 0 ? Math.round(c.browseMsSum / c.qualified) : 0,
      avgScore: c.qualified > 0 ? Math.round(c.scoreSum / c.qualified) : 0,
    }))
    .sort((a, b) => b.qualified - a.qualified || b.acquired - a.acquired);

  const topQualChannel =
    byQualifiedChannel.find((c) => c.qualified > 0)?.channel ||
    byQualifiedChannel[0]?.channel ||
    'None';

  const pct = (n: number) =>
    totalUsers > 0 ? Math.round((n / totalUsers) * 1000) / 10 : 0;
  const qualRateOfAcquired =
    totalLeads > 0 ? Math.round((qualifiedLeads / totalLeads) * 1000) / 10 : 0;

  return {
    overview: {
      totalUsers,
      newUsers,
      returningUsers,
      engagedSessions,
      engagementRate: pct(engagedSessions),
      avgEngagementMs: totalUsers > 0 ? Math.round(totalBrowseMsAll / totalUsers) : 0,
      ctaClicks: totalCtaClicks,
      formStarts: totalFormStarts,
      totalLeads,
      qualifiedLeads,
      disqualifiedLeads,
      lostLeads,
      conversionRate: pct(totalLeads),
    },
    audiences,
    userAcquisition: mapToAcqRows(userAcqMap),
    trafficAcquisition: mapToAcqRows(trafficAcqMap),
    leadAcquisition: {
      stages: [
        { stage: 'visitors', label: 'All Visitors', count: totalUsers, rateFromUsers: 100 },
        { stage: 'engaged', label: 'Engaged Sessions', count: engagedSessions, rateFromUsers: pct(engagedSessions) },
        { stage: 'cta', label: 'CTA / Contact Clicks', count: totalCtaClicks, rateFromUsers: pct(totalCtaClicks) },
        { stage: 'form_start', label: 'Form Started', count: totalFormStarts, rateFromUsers: pct(totalFormStarts) },
        { stage: 'lead_acquired', label: 'Leads Acquired', count: totalLeads, rateFromUsers: pct(totalLeads) },
        { stage: 'qualified', label: 'Qualified Leads', count: qualifiedLeads, rateFromUsers: pct(qualifiedLeads) },
      ],
      recentEvents: recentEvents.slice(0, 30),
    },
    leadsAcquired: {
      total: totalLeads,
      awaitingQualification: Math.max(0, totalLeads - qualifiedLeads),
      qualifiedCount: qualifiedLeads,
      qualificationRate: qualRateOfAcquired,
      avgBrowseMs: totalLeads > 0 ? Math.round(leadBrowseSum / totalLeads) : 0,
      avgScore: totalLeads > 0 ? Math.round(leadScoreSum / totalLeads) : 0,
      items: leadItems,
    },
    qualifiedLeads: {
      total: qualifiedLeads,
      qualificationRate: qualRateOfAcquired,
      avgBrowseMs: qualifiedLeads > 0 ? Math.round(qualBrowseSum / qualifiedLeads) : 0,
      avgScore: qualifiedLeads > 0 ? Math.round(qualScoreSum / qualifiedLeads) : 0,
      topChannel: topQualChannel,
      byChannel: byQualifiedChannel,
      items: qualifiedLeadItems,
    },
    landingPages,
    cohorts,
    disqualificationAndLoss: {
      totalLostOrDisqualified,
      lossRate: pct(totalLostOrDisqualified),
      reasons,
      affectedSessions,
    },
  };
}
