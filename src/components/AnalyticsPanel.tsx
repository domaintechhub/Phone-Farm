import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Download, HelpCircle, RotateCcw, Search, Sparkles, XCircle } from 'lucide-react';
import type {
  HeartbeatLeadEventInput,
  LeadEventType,
  RealtimeSnapshot,
} from '../types.ts';
import { formatDuration } from '../lib/format.ts';
import { SearchKpiCards } from './SearchKpiCards.tsx';

type AnalyticsReportView =
  | 'live_activity'
  | 'search_performance'
  | 'overview'
  | 'audiences'
  | 'user_acquisition'
  | 'traffic_acquisition'
  | 'lead_acquisition'
  | 'leads_acquired'
  | 'qualified_leads'
  | 'landing_page'
  | 'cohorts'
  | 'disqualification_loss';

interface AnalyticsPanelProps {
  realtime: RealtimeSnapshot | null;
  sseConnected: boolean;
  onOpenAddDevice?: () => void;
  onRecordLeadEvent?: (sessionId: string, payload: HeartbeatLeadEventInput) => Promise<void>;
  onAutoQualifyLeads?: () => Promise<void>;
  onAuditSeoUrl?: (url: string) => Promise<void>;
  onResetSearchMetrics?: () => Promise<void>;
}

const LEAD_NAV_ITEMS: Array<{ id: AnalyticsReportView; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'audiences', label: 'Audiences' },
  { id: 'user_acquisition', label: 'User acquisition' },
  { id: 'traffic_acquisition', label: 'Traffic acquisition' },
  { id: 'lead_acquisition', label: 'Lead acquisition' },
  { id: 'leads_acquired', label: 'Leads acquired' },
  { id: 'qualified_leads', label: 'Qualified leads' },
  { id: 'landing_page', label: 'Landing page' },
  { id: 'cohorts', label: 'User acquisition cohorts' },
  { id: 'disqualification_loss', label: 'Lead disqualification and loss' },
];

const VIEW_DESCRIPTIONS: Record<AnalyticsReportView, { title: string; subtitle: string }> = {
  live_activity: {
    title: 'Live Link Activity',
    subtitle: 'Real-time active browsers, live time on page, and opened links streamed from active viewports.',
  },
  search_performance: {
    title: 'Search Performance & SEO Audit',
    subtitle: 'Real-time Search Console metrics (clicks, impressions, CTR, position) from PhoneFarm searches plus live on-page CTR & rank audits.',
  },
  overview: {
    title: 'Generate leads · Overview',
    subtitle: 'End-to-end visitor engagement, lead conversions, qualification rate, and funnel progression across your device fleet.',
  },
  audiences: {
    title: 'Audiences',
    subtitle: 'Active mobile segments grouped by device platform, scroll depth, multi-page exploration, and lead intent.',
  },
  user_acquisition: {
    title: 'User acquisition',
    subtitle: 'First-touch channel, source, medium, and campaign that originally brought each device session.',
  },
  traffic_acquisition: {
    title: 'Traffic acquisition',
    subtitle: 'Session-level traffic channels, active browsers, engagement rates, and key lead events.',
  },
  lead_acquisition: {
    title: 'Lead acquisition',
    subtitle: 'Live lead conversion funnel from CTA click and form start through submission and qualification.',
  },
  leads_acquired: {
    title: 'Leads acquired',
    subtitle: 'Captured lead submissions with contact details, engagement scores, attribution, and one-click qualification triage.',
  },
  qualified_leads: {
    title: 'Qualified leads',
    subtitle: 'Leads meeting qualification criteria or verified manually, broken down by channel qualification rate and score.',
  },
  landing_page: {
    title: 'Landing page',
    subtitle: 'Entry-page performance including sessions, scroll depth, bounce rate, and lead conversion rate.',
  },
  cohorts: {
    title: 'User acquisition cohorts',
    subtitle: 'Launch-wave cohorts tracking ongoing retention, multi-step exploration, and cohort lead yield.',
  },
  disqualification_loss: {
    title: 'Lead disqualification and loss',
    subtitle: 'Diagnose where leads drop off through explicit disqualifications, abandoned forms, zero-scroll bounces, and idle exits.',
  },
};

function formatRate(value: number): string {
  return `${value.toFixed(1)}%`;
}

function escapeCsv(val: string | number): string {
  const s = String(val);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) => r.map(escapeCsv).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  realtime,
  sseConnected,
  onOpenAddDevice,
  onRecordLeadEvent,
  onAutoQualifyLeads,
  onAuditSeoUrl,
  onResetSearchMetrics,
}) => {
  const [activeView, setActiveView] = useState<AnalyticsReportView>('overview');
  const [leadsExpanded, setLeadsExpanded] = useState(true);
  const [query, setQuery] = useState('');
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [eventActionType, setEventActionType] = useState<LeadEventType>('generate_lead');
  const [eventReason, setEventReason] = useState('');
  const [submittingEvent, setSubmittingEvent] = useState(false);
  const [autoQualifying, setAutoQualifying] = useState(false);
  const [triagingId, setTriagingId] = useState<string | null>(null);
  const [auditUrlInput, setAuditUrlInput] = useState('');
  const [auditingUrl, setAuditingUrl] = useState(false);
  const [resettingSearch, setResettingSearch] = useState(false);
  const [showEngagementHelp, setShowEngagementHelp] = useState<'live' | 'overview' | null>(null);
  const helpPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showEngagementHelp) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowEngagementHelp(null);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (helpPopoverRef.current && !helpPopoverRef.current.contains(e.target as Node)) {
        setShowEngagementHelp(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [showEngagementHelp]);

  const openedLinksCount = realtime?.byUrl.length ?? 0;
  const openViewportsCount = realtime?.activeDevices ?? 0;
  const activeBrowsersCount = realtime?.activeBrowsers ?? 0;
  const totalOpensCount = realtime?.totalOpens ?? 0;
  const totalBrowseMs = realtime?.totalBrowseMs ?? 0;
  const avgBrowseMs = openViewportsCount > 0 ? Math.round(totalBrowseMs / openViewportsCount) : 0;
  const idleViewportsCount = Math.max(0, openViewportsCount - activeBrowsersCount);
  const activeSessions = realtime?.activeSessions ?? [];
  const avgOnlineEngagementMs =
    realtime?.avgOnlineEngagementMs ??
    (activeBrowsersCount > 0
      ? Math.round(
          activeSessions
            .filter((s) => s.status === 'browsing')
            .reduce((acc, s) => acc + s.totalBrowseMs, 0) / activeBrowsersCount
        )
      : avgBrowseMs);
  const googleTagActiveCount =
    realtime?.googleTagActiveCount ??
    activeSessions.filter((s) => s.status === 'browsing' && s.hasGoogleTag).length;
  const lead = realtime?.leadAnalytics;
  const searchPerf = realtime?.searchPerformance;

  const q = query.trim().toLowerCase();

  const filteredSessions = useMemo(() => {
    if (!q) return activeSessions;
    return activeSessions.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.url.toLowerCase().includes(q) ||
        (s.channel || '').toLowerCase().includes(q) ||
        (s.pageTitle || '').toLowerCase().includes(q)
    );
  }, [activeSessions, q]);

  const effectiveSessionId = useMemo(() => {
    if (selectedSessionId && activeSessions.some((s) => s.id === selectedSessionId)) {
      return selectedSessionId;
    }
    return activeSessions[0]?.id || '';
  }, [activeSessions, selectedSessionId]);

  const handleLogLeadEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRecordLeadEvent || !effectiveSessionId) return;
    setSubmittingEvent(true);
    try {
      await onRecordLeadEvent(effectiveSessionId, {
        type: eventActionType,
        ...(eventReason.trim() ? { reason: eventReason.trim(), label: eventReason.trim() } : {}),
      });
      setEventReason('');
    } finally {
      setSubmittingEvent(false);
    }
  };

  const handleExportCsv = () => {
    if (!realtime) return;
    if (activeView === 'search_performance') {
      const queries = searchPerf?.queries ?? [];
      const pages = searchPerf?.pages ?? [];
      if (queries.length > 0) {
        downloadCsv(
          'phonefarm-search-queries.csv',
          ['Query', 'Engine', 'Impressions', 'Clicks', 'CTR (%)', 'Avg Position', 'Top URL'],
          queries.map((row) => [
            row.query,
            row.engine,
            row.impressions,
            row.clicks,
            row.ctr,
            row.avgPosition,
            row.topUrl,
          ])
        );
      } else {
        downloadCsv(
          'phonefarm-search-pages.csv',
          ['URL', 'Domain', 'Impressions', 'Clicks', 'CTR (%)', 'Avg Position', 'Active Browsers'],
          pages.map((row) => [
            row.url,
            row.domain,
            row.impressions,
            row.clicks,
            row.ctr,
            row.avgPosition,
            row.activeBrowsers,
          ])
        );
      }
      return;
    }
    if (activeView === 'live_activity') {
      downloadCsv(
        'phonefarm-live-links.csv',
        ['URL', 'Active Browsers', 'Viewports', 'Browse Time (ms)', 'Opens'],
        realtime.byUrl.map((u) => [u.url, u.activeBrowsers, u.activeDevices, u.totalBrowseMs, u.totalHits])
      );
      return;
    }
    if (!lead) return;
    switch (activeView) {
      case 'overview':
      case 'lead_acquisition':
        downloadCsv(
          'phonefarm-lead-funnel.csv',
          ['Stage', 'Count', 'Rate of Users (%)'],
          lead.leadAcquisition.stages.map((s) => [s.label, s.count, s.rateFromUsers])
        );
        break;
      case 'audiences':
        downloadCsv(
          'phonefarm-audiences.csv',
          ['Audience', 'Users', 'Engaged Sessions', 'Avg Browse (ms)', 'Leads', 'Conversion (%)'],
          lead.audiences.map((a) => [a.name, a.users, a.engagedSessions, a.avgBrowseMs, a.leads, a.conversionRate])
        );
        break;
      case 'user_acquisition':
        downloadCsv(
          'phonefarm-user-acquisition.csv',
          ['Channel', 'Source', 'Medium', 'Campaign', 'Users', 'New Users', 'Engaged', 'Engagement Rate (%)', 'Leads', 'Conv (%)'],
          lead.userAcquisition.map((r) => [r.channel, r.source, r.medium, r.campaign, r.users, r.newUsers, r.engagedSessions, r.engagementRate, r.leads, r.conversionRate])
        );
        break;
      case 'traffic_acquisition':
        downloadCsv(
          'phonefarm-traffic-acquisition.csv',
          ['Channel', 'Source', 'Medium', 'Sessions', 'Active Browsers', 'Engaged', 'Engagement Rate (%)', 'Avg Browse (ms)', 'Leads'],
          lead.trafficAcquisition.map((r) => [r.channel, r.source, r.medium, r.sessions, r.activeBrowsers, r.engagedSessions, r.engagementRate, r.avgBrowseMs, r.leads])
        );
        break;
      case 'landing_page':
        downloadCsv(
          'phonefarm-landing-pages.csv',
          ['Landing Page', 'Sessions', 'New Users', 'Engaged', 'Avg Browse (ms)', 'Avg Scroll (%)', 'Bounce Rate (%)', 'Leads', 'Conv (%)'],
          lead.landingPages.map((p) => [p.url, p.sessions, p.newUsers, p.engagedSessions, p.avgBrowseMs, p.avgScrollPercent, p.bounceRate, p.leads, p.conversionRate])
        );
        break;
      case 'cohorts':
        downloadCsv(
          'phonefarm-cohorts.csv',
          ['Cohort', 'Users', 'Active Now', 'Engaged', 'Retained Multi-Step', 'Retention (%)', 'Leads', 'Lead Rate (%)'],
          lead.cohorts.map((c) => [c.label, c.users, c.activeNow, c.engagedUsers, c.multiStepUsers, c.retentionRate, c.leads, c.leadRate])
        );
        break;
      case 'disqualification_loss':
        downloadCsv(
          'phonefarm-lead-loss.csv',
          ['Category', 'Reason', 'Count', 'Share (%)', 'Top Channel'],
          lead.disqualificationAndLoss.reasons.map((r) => [r.category, r.reason, r.count, r.sharePercent, r.topChannel])
        );
        break;
      case 'leads_acquired':
        downloadCsv(
          'phonefarm-leads-acquired.csv',
          ['Device', 'Stage', 'Contact Name', 'Email', 'Phone', 'Company', 'Channel', 'Campaign', 'Conversion URL', 'Browse (ms)', 'Scroll (%)', 'Score', 'Acquired At'],
          lead.leadsAcquired.items.map((item) => [
            item.deviceName,
            item.stage,
            item.contact?.name || '',
            item.contact?.email || '',
            item.contact?.phone || '',
            item.contact?.company || '',
            item.channel,
            item.campaign,
            item.conversionUrl,
            item.browseMs,
            item.scrollPercent,
            item.engagementScore,
            new Date(item.acquiredAt).toISOString(),
          ])
        );
        break;
      case 'qualified_leads':
        downloadCsv(
          'phonefarm-qualified-leads.csv',
          ['Device', 'Contact Name', 'Email', 'Phone', 'Company', 'Channel', 'Campaign', 'Conversion URL', 'Browse (ms)', 'Scroll (%)', 'Score', 'Qualified At'],
          lead.qualifiedLeads.items.map((item) => [
            item.deviceName,
            item.contact?.name || '',
            item.contact?.email || '',
            item.contact?.phone || '',
            item.contact?.company || '',
            item.channel,
            item.campaign,
            item.conversionUrl,
            item.browseMs,
            item.scrollPercent,
            item.engagementScore,
            item.qualifiedAt ? new Date(item.qualifiedAt).toISOString() : '',
          ])
        );
        break;
    }
  };

  const handleAutoQualify = async () => {
    if (!onAutoQualifyLeads) return;
    setAutoQualifying(true);
    try {
      await onAutoQualifyLeads();
    } finally {
      setAutoQualifying(false);
    }
  };

  const handleTriageLead = async (
    deviceId: string,
    action: 'qualify' | 'disqualify'
  ) => {
    if (!onRecordLeadEvent) return;
    setTriagingId(deviceId);
    try {
      if (action === 'qualify') {
        await onRecordLeadEvent(deviceId, {
          type: 'qualify_lead',
          label: 'Manually qualified',
        });
      } else {
        await onRecordLeadEvent(deviceId, {
          type: 'disqualify_lead',
          reason: 'Disqualified during review',
        });
      }
    } finally {
      setTriagingId(null);
    }
  };

  const renderEmptyState = (message: string) => (
    <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center space-y-3">
      <p className="text-sm text-neutral-600 dark:text-neutral-300">{message}</p>
      {onOpenAddDevice && (
        <button
          type="button"
          onClick={onOpenAddDevice}
          className="min-h-[40px] px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-colors cursor-pointer whitespace-nowrap"
        >
          Launch device session
        </button>
      )}
    </div>
  );

  const overview = lead?.overview;
  const meta = VIEW_DESCRIPTIONS[activeView];

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Left GA4-style Analytics Navigation Sidebar */}
        <aside className="w-full lg:w-[252px] shrink-0 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3">
          <nav aria-label="Analytics reports" className="space-y-1">
            <button
              type="button"
              onClick={() => setActiveView('live_activity')}
              className={`w-full min-h-[40px] px-3 py-2 text-left text-[13px] font-medium rounded-xl transition-colors cursor-pointer flex items-center justify-between ${
                activeView === 'live_activity'
                  ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800/70'
              }`}
            >
              <span className="truncate">Live Link Activity</span>
              <span className="font-mono text-[11px] tabular-nums text-neutral-400 dark:text-neutral-500">
                {activeBrowsersCount}/{openViewportsCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveView('search_performance')}
              className={`w-full min-h-[40px] px-3 py-2 text-left text-[13px] font-medium rounded-xl transition-colors cursor-pointer flex items-center justify-between ${
                activeView === 'search_performance'
                  ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800/70'
              }`}
            >
              <span className="truncate">Search Performance</span>
              <span className="font-mono text-[11px] tabular-nums text-neutral-400 dark:text-neutral-500">
                {searchPerf?.totalClicks ?? 0}/{searchPerf?.totalImpressions ?? 0}
              </span>
            </button>

            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 mt-2">
              <button
                type="button"
                onClick={() => setLeadsExpanded((prev) => !prev)}
                aria-expanded={leadsExpanded}
                className="w-full min-h-[40px] px-2.5 py-2 flex items-center gap-2 text-left text-[13px] font-semibold text-neutral-900 dark:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 rounded-xl transition-colors cursor-pointer"
              >
                {leadsExpanded ? (
                  <ChevronDown className="w-4 h-4 shrink-0 text-neutral-500" />
                ) : (
                  <ChevronRight className="w-4 h-4 shrink-0 text-neutral-500" />
                )}
                <span className="truncate">Generate leads</span>
              </button>

              {leadsExpanded && (
                <div className="mt-1 space-y-0.5 pl-4">
                  {LEAD_NAV_ITEMS.map((item) => {
                    const active = activeView === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveView(item.id)}
                        title={item.label}
                        className={`w-full min-h-[38px] px-3 py-1.5 text-left text-[13px] rounded-xl transition-colors cursor-pointer truncate block ${
                          active
                            ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-medium'
                            : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800/70 hover:text-neutral-900 dark:hover:text-neutral-100'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </nav>
        </aside>

        {/* Main Report Content */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Header + Filter / Export Controls */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
                {meta.title}
              </h1>
              <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
                {meta.subtitle}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter channel, URL, session"
                  aria-label="Filter analytics"
                  className="min-h-[40px] w-56 pl-8 pr-3 text-xs bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={
                  activeView === 'search_performance'
                    ? (searchPerf?.queries.length ?? 0) === 0 && (searchPerf?.pages.length ?? 0) === 0
                    : openViewportsCount === 0
                }
                className="min-h-[40px] px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 disabled:opacity-45 text-neutral-700 dark:text-neutral-200 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download CSV</span>
              </button>
            </div>
          </div>

          {/* 0. SEARCH PERFORMANCE & SEO AUDIT */}
          {activeView === 'search_performance' && (
            <div className="space-y-6">
              <SearchKpiCards searchPerf={searchPerf} sseConnected={sseConnected} />

              {/* Honest scope note + live Audit / Reset controls */}
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-3xl">
                    These counters update in real time as you search websites by name in PhoneFarm and open pages with organic search attribution. External Google Search Console charts update on Google&apos;s servers (24–72h lag) and filter automated traffic—use the live SEO &amp; CTR Audit below to fix title, snippet, and schema issues that raise real-world CTR and rankings.
                  </p>
                  {onResetSearchMetrics && (
                    <button
                      type="button"
                      disabled={resettingSearch}
                      onClick={async () => {
                        setResettingSearch(true);
                        try {
                          await onResetSearchMetrics();
                        } finally {
                          setResettingSearch(false);
                        }
                      }}
                      className="min-h-[36px] px-3 py-1.5 text-xs font-medium border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 rounded-xl text-neutral-700 dark:text-neutral-200 transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-45 self-start lg:self-center"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset metrics</span>
                    </button>
                  )}
                </div>

                {onAuditSeoUrl && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const val = auditUrlInput.trim() || activeSessions[0]?.url || '';
                      if (!val) return;
                      setAuditingUrl(true);
                      try {
                        await onAuditSeoUrl(val);
                      } finally {
                        setAuditingUrl(false);
                      }
                    }}
                    className="flex flex-col sm:flex-row gap-2.5 pt-2 border-t border-neutral-200 dark:border-neutral-800"
                  >
                    <input
                      type="text"
                      value={auditUrlInput}
                      onChange={(e) => setAuditUrlInput(e.target.value)}
                      placeholder={
                        activeSessions[0]?.url
                          ? `Audit URL or site name (e.g. ${activeSessions[0].url})`
                          : 'Enter URL or site name to audit for CTR & ranking...'
                      }
                      aria-label="URL to audit for SEO and CTR"
                      className="flex-1 min-h-[40px] px-3.5 text-xs font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
                    />
                    <button
                      type="submit"
                      disabled={auditingUrl || (!auditUrlInput.trim() && activeSessions.length === 0)}
                      className="min-h-[40px] px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white rounded-xl transition-colors flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{auditingUrl ? 'Auditing...' : 'Audit URL for CTR & Rank'}</span>
                    </button>
                  </form>
                )}
              </div>

              {/* Search Queries Table */}
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                  <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                    Queries
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                    {searchPerf?.queries.length ?? 0} tracked
                  </span>
                </div>
                {!searchPerf || searchPerf.queries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    No website searches recorded yet. Type a website name (not just a URL) in the toolbar search bar to log impressions, clicks, CTR, and position here.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                          <th className="py-3 px-5 font-medium">Top query</th>
                          <th className="py-3 px-4 font-medium">Engine</th>
                          <th className="py-3 px-4 font-medium text-right">Clicks</th>
                          <th className="py-3 px-4 font-medium text-right">Impressions</th>
                          <th className="py-3 px-4 font-medium text-right">CTR</th>
                          <th className="py-3 px-4 font-medium text-right">Position</th>
                          <th className="py-3 px-5 font-medium">Target URL</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {searchPerf.queries
                          .filter(
                            (row) =>
                              !q ||
                              row.query.toLowerCase().includes(q) ||
                              row.topUrl.toLowerCase().includes(q) ||
                              row.engine.toLowerCase().includes(q)
                          )
                          .map((row) => (
                            <tr key={`${row.query}-${row.topUrl}`} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                              <td className="py-3 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                                {row.query}
                              </td>
                              <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300">
                                {row.engine}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                                {row.clicks}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-violet-600 dark:text-violet-400">
                                {row.impressions}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-teal-600 dark:text-teal-400">
                                {formatRate(row.ctr)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                                {row.avgPosition > 0 ? row.avgPosition.toFixed(1) : '—'}
                              </td>
                              <td className="py-3 px-5 font-mono text-neutral-500 dark:text-neutral-400 max-w-xs truncate" title={row.topUrl}>
                                {row.topUrl}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Pages Performance Table */}
              {searchPerf && searchPerf.pages.length > 0 && (
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                    <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                      Pages
                    </h2>
                    <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                      {searchPerf.pages.length} URLs
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                          <th className="py-3 px-5 font-medium">Page</th>
                          <th className="py-3 px-4 font-medium text-right">Clicks</th>
                          <th className="py-3 px-4 font-medium text-right">Impressions</th>
                          <th className="py-3 px-4 font-medium text-right">CTR</th>
                          <th className="py-3 px-4 font-medium text-right">Position</th>
                          <th className="py-3 px-4 font-medium text-right">Active browsers</th>
                          <th className="py-3 px-5 font-medium text-right">Avg browse</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {searchPerf.pages
                          .filter(
                            (p) =>
                              !q ||
                              p.url.toLowerCase().includes(q) ||
                              p.domain.toLowerCase().includes(q)
                          )
                          .map((page) => (
                            <tr key={page.url} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                              <td className="py-3 px-5 font-mono text-neutral-900 dark:text-neutral-100 max-w-xs truncate" title={page.url}>
                                {page.url}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-blue-600 dark:text-blue-400">
                                {page.clicks}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-violet-600 dark:text-violet-400">
                                {page.impressions}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-teal-600 dark:text-teal-400">
                                {formatRate(page.ctr)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                                {page.avgPosition > 0 ? page.avgPosition.toFixed(1) : '—'}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">
                                {page.activeBrowsers}
                              </td>
                              <td className="py-3 px-5 text-right font-mono tabular-nums">
                                {formatDuration(page.avgBrowseMs)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* On-Page SEO & CTR Optimization Audits */}
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                  <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                    On-Page SEO &amp; CTR Audits
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                    {searchPerf?.seoAudits.length ?? 0} audited
                  </span>
                </div>
                {!searchPerf || searchPerf.seoAudits.length === 0 ? (
                  <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    Pages opened in PhoneFarm viewports or audited above are inspected automatically for title length, meta description, canonical tag, viewport, H1, Schema.org, and OpenGraph tags.
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {searchPerf.seoAudits
                      .filter(
                        (a) =>
                          !q ||
                          a.url.toLowerCase().includes(q) ||
                          a.title.toLowerCase().includes(q)
                      )
                      .map((audit) => {
                        const scoreColor =
                          audit.score >= 85
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : audit.score >= 60
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400';
                        const checks = [
                          { label: 'Canonical', ok: audit.hasCanonical },
                          { label: 'Viewport', ok: audit.hasViewport },
                          { label: `H1 (${audit.h1Count})`, ok: audit.hasH1 },
                          { label: 'Schema.org', ok: audit.hasSchemaOrg },
                          { label: 'OpenGraph', ok: audit.hasOpenGraph },
                        ];
                        return (
                          <div key={audit.url} className="p-5 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                                  {audit.title || '(Missing <title> tag)'}
                                </div>
                                <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                                  {audit.url}
                                </div>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span className={`font-display text-xl font-semibold tabular-nums ${scoreColor}`}>
                                  {audit.score}/100
                                </span>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-neutral-600 dark:text-neutral-300">
                              <span className="font-mono">Title: {audit.titleLength} chars</span>
                              <span className="font-mono">Meta desc: {audit.metaDescriptionLength} chars</span>
                              {checks.map((chk) => (
                                <span key={chk.label} className="inline-flex items-center gap-1">
                                  {chk.ok ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                                  ) : (
                                    <XCircle className="w-3.5 h-3.5 text-neutral-400 dark:text-neutral-600" />
                                  )}
                                  <span>{chk.label}</span>
                                </span>
                              ))}
                            </div>

                            {audit.metaDescription && (
                              <p className="text-xs text-neutral-500 dark:text-neutral-400 italic">
                                &ldquo;{audit.metaDescription}&rdquo;
                              </p>
                            )}

                            {audit.recommendations.length > 0 && (
                              <ul className="space-y-1 text-xs text-neutral-700 dark:text-neutral-300 list-disc pl-4">
                                {audit.recommendations.map((rec, idx) => (
                                  <li key={idx}>{rec}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 1. LIVE LINK ACTIVITY */}
          {activeView === 'live_activity' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 xl:divide-x divide-neutral-200 dark:divide-neutral-800">
                <div className="p-5 sm:border-r sm:border-b xl:border-r-0 xl:border-b-0 border-neutral-200 dark:border-neutral-800">
                  <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    {sseConnected && (
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full ${
                          activeBrowsersCount > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-emerald-500'
                        }`}
                      />
                    )}
                    <span>Active online users / viewports</span>
                  </div>
                  <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                    {activeBrowsersCount} / {openViewportsCount}
                  </div>
                  <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1">
                    {openViewportsCount === 0
                      ? 'No phones launched yet'
                      : activeBrowsersCount === 0
                        ? 'Viewports idle or out of focus'
                        : idleViewportsCount === 0
                          ? `All ${activeBrowsersCount} ${activeBrowsersCount === 1 ? 'browser' : 'browsers'} in foreground`
                          : `${activeBrowsersCount} active · ${idleViewportsCount} idle/standby`}
                  </div>
                </div>

                <div
                  ref={showEngagementHelp === 'live' ? helpPopoverRef : null}
                  className="p-5 relative sm:border-b xl:border-b-0 border-neutral-200 dark:border-neutral-800"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span>Avg online active engagement</span>
                    <button
                      type="button"
                      aria-label="About average online active user engagement time"
                      aria-expanded={showEngagementHelp === 'live'}
                      onClick={() =>
                        setShowEngagementHelp((prev) => (prev === 'live' ? null : 'live'))
                      }
                      className="inline-flex items-center justify-center w-5 h-5 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                    {formatDuration(avgOnlineEngagementMs)}
                  </div>
                  <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 tabular-nums">
                    {googleTagActiveCount > 0
                      ? `${googleTagActiveCount} online with Google tag / SDK in focus`
                      : activeBrowsersCount > 0
                        ? `${activeBrowsersCount} online in foreground & focus`
                        : 'Starts when a viewport is in focus'}
                  </div>
                  {showEngagementHelp === 'live' && (
                    <div
                      role="tooltip"
                      className="absolute left-5 right-5 top-12 z-20 p-3 rounded-xl bg-neutral-900 dark:bg-neutral-100 text-neutral-50 dark:text-neutral-900 text-xs leading-relaxed shadow-lg"
                    >
                      <div className="font-semibold mb-1">
                        Average online active user engagement time
                      </div>
                      <p>
                        The average length of time the app was in the foreground or the website was
                        in focus. This data comes from a Google tag or SDK.
                      </p>
                    </div>
                  )}
                </div>

                <div className="p-5 sm:border-r xl:border-r-0 border-neutral-200 dark:border-neutral-800">
                  <div className="text-xs text-neutral-500 dark:text-neutral-400">
                    Total foreground time
                  </div>
                  <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                    {formatDuration(totalBrowseMs)}
                  </div>
                  <div className="text-xs text-neutral-400 dark:text-neutral-500 mt-1 tabular-nums">
                    {totalBrowseMs === 0
                      ? 'Starts counting when a page is in focus'
                      : openViewportsCount > 1
                        ? `Session avg ${formatDuration(avgBrowseMs)} across ${openViewportsCount} viewports`
                        : 'Cumulative foreground focus duration'}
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

              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                  <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                    Live Browser Sessions
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                    {activeBrowsersCount} active · {openViewportsCount} open
                  </span>
                </div>

                {filteredSessions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                    No matching phone browsers are open. Launch one or more phones to time real-time browsing sessions.
                  </div>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-[420px] overflow-y-auto">
                    {filteredSessions.slice(0, 120).map((session) => (
                      <div
                        key={session.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-neutral-50 dark:hover:bg-neutral-900/40 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                              {session.name}
                            </span>
                            <span className="text-xs text-neutral-400 dark:text-neutral-500 font-mono">
                              {session.status === 'browsing'
                                ? 'Browsing live'
                                : session.status === 'loading'
                                  ? 'Loading'
                                  : 'Idle'}
                              {session.status === 'browsing' && session.inFocus !== false
                                ? session.hasGoogleTag
                                  ? ' · Google tag · In focus'
                                  : ' · In focus'
                                : session.inFocus === false
                                  ? ' · Out of focus'
                                  : ''}
                              {session.channel ? ` · ${session.channel}` : ''}
                            </span>
                          </div>
                          <div className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                            {session.pageTitle ? `${session.pageTitle} — ${session.url}` : session.url}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0 text-neutral-700 dark:text-neutral-300">
                          <span className="font-semibold text-neutral-900 dark:text-neutral-100">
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
                    {realtime.byUrl
                      .filter((u) => !q || u.url.toLowerCase().includes(q))
                      .map((item) => (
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
            </div>
          )}

          {/* 2. GENERATE LEADS: OVERVIEW */}
          {activeView === 'overview' && (
            !overview || overview.totalUsers === 0
              ? renderEmptyState('Launch one or more phone viewports to populate Generate Leads overview metrics.')
              : (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 lg:divide-x divide-neutral-200 dark:divide-neutral-800">
                    <div className="p-5 sm:border-r sm:border-b lg:border-r-0 lg:border-b-0 border-neutral-200 dark:border-neutral-800">
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">Total users</div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {overview.totalUsers}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                        {overview.newUsers} new · {overview.returningUsers} multi-page
                      </div>
                    </div>
                    <div className="p-5 sm:border-b lg:border-b-0 border-neutral-200 dark:border-neutral-800">
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">Engaged sessions</div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {overview.engagedSessions}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                        {formatRate(overview.engagementRate)} rate · {activeBrowsersCount} online
                      </div>
                    </div>
                    <div
                      ref={showEngagementHelp === 'overview' ? helpPopoverRef : null}
                      className="p-5 relative sm:border-r sm:border-b lg:border-r-0 lg:border-b-0 border-neutral-200 dark:border-neutral-800"
                    >
                      <div className="flex items-center justify-between gap-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                        <span className="truncate">Avg engagement time</span>
                        <button
                          type="button"
                          aria-label="About average online active user engagement time"
                          aria-expanded={showEngagementHelp === 'overview'}
                          onClick={() =>
                            setShowEngagementHelp((prev) => (prev === 'overview' ? null : 'overview'))
                          }
                          className="inline-flex items-center justify-center w-5 h-5 shrink-0 rounded-full text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {formatDuration(avgOnlineEngagementMs || overview.avgEngagementMs)}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                        {googleTagActiveCount > 0
                          ? `${googleTagActiveCount} Google tag / SDK in focus`
                          : activeBrowsersCount > 0
                            ? `${activeBrowsersCount} in foreground focus`
                            : `Session avg ${formatDuration(overview.avgEngagementMs)}`}
                      </div>
                      {showEngagementHelp === 'overview' && (
                        <div
                          role="tooltip"
                          className="absolute left-4 right-4 sm:left-5 sm:right-auto sm:w-72 top-12 z-20 p-3 rounded-xl bg-neutral-900 dark:bg-neutral-100 text-neutral-50 dark:text-neutral-900 text-xs leading-relaxed shadow-lg"
                        >
                          <div className="font-semibold mb-1">
                            Average online active user engagement time
                          </div>
                          <p>
                            The average length of time the app was in the foreground or the website
                            was in focus. This data comes from a Google tag or SDK.
                          </p>
                        </div>
                      )}
                    </div>
                    <div className="p-5 sm:border-b lg:border-b-0 border-neutral-200 dark:border-neutral-800">
                      <div className="flex items-center justify-between gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                        <span>Leads acquired</span>
                        <button
                          type="button"
                          onClick={() => setActiveView('leads_acquired')}
                          className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                        >
                          Inspect
                        </button>
                      </div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {overview.totalLeads}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums flex items-center gap-1.5 flex-wrap">
                        <span>{formatRate(overview.conversionRate)} conv</span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => setActiveView('qualified_leads')}
                          className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                        >
                          {overview.qualifiedLeads} qualified
                        </button>
                      </div>
                    </div>
                    <div className="p-5 sm:col-span-2 lg:col-span-1">
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">Disqualified &amp; lost</div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {overview.disqualifiedLeads + overview.lostLeads}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                        {overview.disqualifiedLeads} disqualified · {overview.lostLeads} drop-offs
                      </div>
                    </div>
                  </div>

                  {/* Funnel Summary */}
                  <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                        Lead Generation Funnel
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                        {overview.ctaClicks} CTA clicks · {overview.formStarts} form starts
                      </span>
                    </div>
                    <div className="space-y-3">
                      {lead.leadAcquisition.stages.map((stage) => (
                        <div key={stage.stage} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-neutral-800 dark:text-neutral-200">
                              {stage.label}
                            </span>
                            <span className="font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                              {stage.count} ({formatRate(stage.rateFromUsers)})
                            </span>
                          </div>
                          <div className="h-2 bg-neutral-100 dark:bg-neutral-800/80 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-600 dark:bg-blue-500 rounded-full transition-all duration-200"
                              style={{ width: `${Math.max(stage.count > 0 ? 3 : 0, Math.min(100, stage.rateFromUsers))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Top Channels Quick Breakdown */}
                  <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                      <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                        Sessions by Primary Channel Group
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveView('traffic_acquisition')}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        View traffic acquisition
                      </button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                            <th className="py-3 px-5 font-medium">Channel</th>
                            <th className="py-3 px-4 font-medium text-right">Sessions</th>
                            <th className="py-3 px-4 font-medium text-right">Engaged</th>
                            <th className="py-3 px-4 font-medium text-right">Engagement rate</th>
                            <th className="py-3 px-4 font-medium text-right">Leads</th>
                            <th className="py-3 px-5 font-medium text-right">Conv. rate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                          {lead.trafficAcquisition.map((row) => (
                            <tr
                              key={`${row.channel}-${row.source}-${row.medium}-${row.campaign}`}
                              className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40"
                            >
                              <td className="py-3 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                                {row.channel}
                                <span className="text-neutral-400 dark:text-neutral-500 font-normal ml-2">
                                  {row.source} / {row.medium}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">{row.sessions}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">{row.engagedSessions}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRate(row.engagementRate)}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">{row.leads}</td>
                              <td className="py-3 px-5 text-right font-mono tabular-nums">{formatRate(row.conversionRate)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )
          )}

          {/* 3. AUDIENCES */}
          {activeView === 'audiences' && (
            !lead || lead.overview.totalUsers === 0
              ? renderEmptyState('No active audience segments yet. Launch devices to segment users by platform and engagement.')
              : (
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                          <th className="py-3.5 px-5 font-medium">Audience name</th>
                          <th className="py-3.5 px-4 font-medium text-right">Users</th>
                          <th className="py-3.5 px-4 font-medium text-right">Engaged sessions</th>
                          <th className="py-3.5 px-4 font-medium text-right">Avg browse time</th>
                          <th className="py-3.5 px-4 font-medium text-right">Leads</th>
                          <th className="py-3.5 px-5 font-medium text-right">Lead conv. rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {lead.audiences
                          .filter((a) => !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q))
                          .map((aud) => (
                            <tr key={aud.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                              <td className="py-3.5 px-5">
                                <div className="font-medium text-neutral-900 dark:text-neutral-100">{aud.name}</div>
                                <div className="text-neutral-500 dark:text-neutral-400 mt-0.5">{aud.description}</div>
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-neutral-900 dark:text-neutral-100">
                                {aud.users}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{aud.engagedSessions}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatDuration(aud.avgBrowseMs)}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold">{aud.leads}</td>
                              <td className="py-3.5 px-5 text-right font-mono tabular-nums">{formatRate(aud.conversionRate)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
          )}

          {/* 4. USER ACQUISITION */}
          {activeView === 'user_acquisition' && (
            !lead || lead.userAcquisition.length === 0
              ? renderEmptyState('No user acquisition data yet. Launch devices with direct or UTM URLs to track first-touch channels.')
              : (
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                          <th className="py-3.5 px-5 font-medium">First user primary channel</th>
                          <th className="py-3.5 px-4 font-medium">Source / Medium</th>
                          <th className="py-3.5 px-4 font-medium">Campaign</th>
                          <th className="py-3.5 px-4 font-medium text-right">Total users</th>
                          <th className="py-3.5 px-4 font-medium text-right">New users</th>
                          <th className="py-3.5 px-4 font-medium text-right">Engaged</th>
                          <th className="py-3.5 px-4 font-medium text-right">Engagement rate</th>
                          <th className="py-3.5 px-4 font-medium text-right">Leads</th>
                          <th className="py-3.5 px-5 font-medium text-right">Conv. rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {lead.userAcquisition
                          .filter(
                            (r) =>
                              !q ||
                              r.channel.toLowerCase().includes(q) ||
                              r.source.toLowerCase().includes(q) ||
                              r.campaign.toLowerCase().includes(q)
                          )
                          .map((row) => (
                            <tr
                              key={`${row.channel}-${row.source}-${row.medium}-${row.campaign}`}
                              className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40"
                            >
                              <td className="py-3.5 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                                {row.channel}
                              </td>
                              <td className="py-3.5 px-4 font-mono text-neutral-600 dark:text-neutral-300">
                                {row.source} / {row.medium}
                              </td>
                              <td className="py-3.5 px-4 font-mono text-neutral-500 dark:text-neutral-400">
                                {row.campaign}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium">{row.users}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{row.newUsers}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{row.engagedSessions}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatRate(row.engagementRate)}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold">{row.leads}</td>
                              <td className="py-3.5 px-5 text-right font-mono tabular-nums">{formatRate(row.conversionRate)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
          )}

          {/* 5. TRAFFIC ACQUISITION */}
          {activeView === 'traffic_acquisition' && (
            !lead || lead.trafficAcquisition.length === 0
              ? renderEmptyState('No session traffic recorded yet. Launch phones with traffic sources or UTM parameters.')
              : (
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                          <th className="py-3.5 px-5 font-medium">Session primary channel</th>
                          <th className="py-3.5 px-4 font-medium">Source / Medium</th>
                          <th className="py-3.5 px-4 font-medium text-right">Sessions</th>
                          <th className="py-3.5 px-4 font-medium text-right">Active now</th>
                          <th className="py-3.5 px-4 font-medium text-right">Engaged sessions</th>
                          <th className="py-3.5 px-4 font-medium text-right">Engagement rate</th>
                          <th className="py-3.5 px-4 font-medium text-right">Avg engagement</th>
                          <th className="py-3.5 px-4 font-medium text-right">Key lead events</th>
                          <th className="py-3.5 px-5 font-medium text-right">Leads</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {lead.trafficAcquisition
                          .filter(
                            (r) =>
                              !q ||
                              r.channel.toLowerCase().includes(q) ||
                              r.source.toLowerCase().includes(q) ||
                              r.campaign.toLowerCase().includes(q)
                          )
                          .map((row) => (
                            <tr
                              key={`${row.channel}-${row.source}-${row.medium}-${row.campaign}`}
                              className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40"
                            >
                              <td className="py-3.5 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                                {row.channel}
                              </td>
                              <td className="py-3.5 px-4 font-mono text-neutral-600 dark:text-neutral-300">
                                {row.source} / {row.medium}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium">{row.sessions}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{row.activeBrowsers}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{row.engagedSessions}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatRate(row.engagementRate)}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatDuration(row.avgBrowseMs)}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                                {row.ctaClicks + row.formStarts + row.leads}
                              </td>
                              <td className="py-3.5 px-5 text-right font-mono tabular-nums font-semibold">{row.leads}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
          )}

          {/* 6. LEAD ACQUISITION */}
          {activeView === 'lead_acquisition' && (
            !lead || lead.overview.totalUsers === 0
              ? renderEmptyState('No lead funnel activity recorded yet. Open a page with forms/CTAs or record lead events below.')
              : (
                <div className="space-y-6">
                  {/* Lead Funnel Steps */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 dark:divide-neutral-800">
                    {lead.leadAcquisition.stages.map((st) => (
                      <div key={st.stage} className="p-4">
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                          {st.label}
                        </div>
                        <div className="font-display text-2xl font-semibold tabular-nums mt-1 text-neutral-900 dark:text-neutral-50">
                          {st.count}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-neutral-400 dark:text-neutral-500 mt-0.5">
                          {formatRate(st.rateFromUsers)} of users
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Manual / QA Lead Event Dispatcher for active sessions */}
                  {onRecordLeadEvent && activeSessions.length > 0 && (
                    <form
                      onSubmit={handleLogLeadEvent}
                      className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <label
                          htmlFor="lead-session-select"
                          className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1"
                        >
                          Device session
                        </label>
                        <select
                          id="lead-session-select"
                          value={effectiveSessionId}
                          onChange={(e) => setSelectedSessionId(e.target.value)}
                          className="w-full min-h-[38px] px-3 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100"
                        >
                          {activeSessions.slice(0, 100).map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.channel || 'Direct'})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:w-48">
                        <label
                          htmlFor="lead-event-select"
                          className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1"
                        >
                          Lead event
                        </label>
                        <select
                          id="lead-event-select"
                          value={eventActionType}
                          onChange={(e) => setEventActionType(e.target.value as LeadEventType)}
                          className="w-full min-h-[38px] px-3 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100"
                        >
                          <option value="cta_click">cta_click (CTA Clicked)</option>
                          <option value="form_start">form_start (Form Started)</option>
                          <option value="generate_lead">generate_lead (Lead Submitted)</option>
                          <option value="qualify_lead">qualify_lead (Qualified Lead)</option>
                          <option value="close_convert_lead">close_convert_lead (Converted)</option>
                          <option value="disqualify_lead">disqualify_lead (Disqualified)</option>
                          <option value="close_unconvert_lead">close_unconvert_lead (Lost Lead)</option>
                        </select>
                      </div>
                      <div className="sm:w-52">
                        <label
                          htmlFor="lead-reason-input"
                          className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1"
                        >
                          Note / reason (optional)
                        </label>
                        <input
                          id="lead-reason-input"
                          type="text"
                          value={eventReason}
                          onChange={(e) => setEventReason(e.target.value)}
                          placeholder="e.g. Demo request or invalid region"
                          className="w-full min-h-[38px] px-3 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={submittingEvent}
                        className="min-h-[38px] px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {submittingEvent ? 'Saving…' : 'Record event'}
                      </button>
                    </form>
                  )}

                  {/* Recent Lead Events Feed */}
                  <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                      <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                        Captured Lead Events
                      </h2>
                      <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                        {lead.leadAcquisition.recentEvents.length} recent
                      </span>
                    </div>
                    {lead.leadAcquisition.recentEvents.length === 0 ? (
                      <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                        No form starts, CTA clicks, or GA4 lead events captured yet. Interact with a form or CTA inside a device viewport, or record a lead event above.
                      </div>
                    ) : (
                      <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {lead.leadAcquisition.recentEvents.map((ev) => (
                          <div
                            key={ev.id}
                            className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2 flex-wrap">
                              <span className="font-mono text-neutral-400 tabular-nums shrink-0">
                                {new Date(ev.timestamp).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  second: '2-digit',
                                })}
                              </span>
                              <span className="font-medium text-neutral-900 dark:text-neutral-100">
                                {ev.deviceName}
                              </span>
                              <span className="font-mono text-blue-600 dark:text-blue-400">
                                {ev.type}
                              </span>
                              <span className="text-neutral-500 dark:text-neutral-400">
                                {ev.channel}
                              </span>
                            </div>
                            <div className="font-mono text-neutral-500 dark:text-neutral-400 truncate">
                              {ev.reason || ev.label || ev.url}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )
          )}

          {/* 6B. LEADS ACQUIRED */}
          {activeView === 'leads_acquired' && (
            !lead || lead.leadsAcquired.total === 0
              ? renderEmptyState('No leads acquired yet. Submit a form inside any device viewport or log a generate_lead event under Lead acquisition.')
              : (() => {
                  const acquiredItems = lead.leadsAcquired.items.filter(
                    (item) =>
                      !q ||
                      item.deviceName.toLowerCase().includes(q) ||
                      item.channel.toLowerCase().includes(q) ||
                      item.campaign.toLowerCase().includes(q) ||
                      item.conversionUrl.toLowerCase().includes(q) ||
                      (item.contact?.name || '').toLowerCase().includes(q) ||
                      (item.contact?.email || '').toLowerCase().includes(q) ||
                      (item.contact?.phone || '').toLowerCase().includes(q) ||
                      (item.contact?.company || '').toLowerCase().includes(q)
                  );

                  return (
                    <div className="space-y-6">
                      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y lg:divide-y-0 lg:divide-x divide-neutral-200 dark:divide-neutral-800">
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Total leads acquired</div>
                          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                            {lead.leadsAcquired.total}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                            {formatRate(lead.overview.conversionRate)} of total users
                          </div>
                        </div>
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Awaiting qualification</div>
                          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                            {lead.leadsAcquired.awaitingQualification}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                            Pending engagement or manual triage
                          </div>
                        </div>
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Qualified leads</div>
                          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                            {lead.leadsAcquired.qualifiedCount}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                            {formatRate(lead.leadsAcquired.qualificationRate)} qualify rate
                          </div>
                        </div>
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Avg score &amp; dwell</div>
                          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                            {lead.leadsAcquired.avgScore}
                            <span className="text-base font-normal text-neutral-400 dark:text-neutral-500">/100</span>
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                            Avg dwell {formatDuration(lead.leadsAcquired.avgBrowseMs)}
                          </div>
                        </div>
                      </div>

                      {onAutoQualifyLeads && (
                        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                              Engagement-based auto-qualification
                            </div>
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                              Promotes awaiting leads with 10s+ dwell, 30%+ scroll, 2+ interactions, multi-page exploration, or captured email/phone contact info.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleAutoQualify}
                            disabled={autoQualifying || lead.leadsAcquired.awaitingQualification === 0}
                            className="min-h-[40px] px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-45 text-white rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                          >
                            {autoQualifying ? 'Evaluating…' : 'Auto-qualify engaged leads'}
                          </button>
                        </div>
                      )}

                      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                            Acquired Leads Roster
                          </h2>
                          <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                            {acquiredItems.length} {acquiredItems.length === 1 ? 'lead' : 'leads'}
                          </span>
                        </div>
                        {acquiredItems.length === 0 ? (
                          <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                            No acquired leads match your current filter.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                                  <th className="py-3.5 px-5 font-medium">Lead / Device</th>
                                  <th className="py-3.5 px-4 font-medium">Channel &amp; campaign</th>
                                  <th className="py-3.5 px-4 font-medium">Conversion URL</th>
                                  <th className="py-3.5 px-4 font-medium text-right">Engagement</th>
                                  <th className="py-3.5 px-4 font-medium">Status</th>
                                  {onRecordLeadEvent && (
                                    <th className="py-3.5 px-5 font-medium text-right">Actions</th>
                                  )}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                                {acquiredItems.map((item) => {
                                  const contactParts = [
                                    item.contact?.name,
                                    item.contact?.email,
                                    item.contact?.phone,
                                    item.contact?.company,
                                  ].filter(Boolean);
                                  const busy = triagingId === item.deviceId;
                                  return (
                                    <tr key={item.deviceId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                                      <td className="py-3.5 px-5">
                                        <div className="font-medium text-neutral-900 dark:text-neutral-100">
                                          {item.contact?.name || item.deviceName}
                                        </div>
                                        <div className="text-neutral-500 dark:text-neutral-400 mt-0.5 truncate max-w-xs">
                                          {contactParts.length > 0
                                            ? `${item.deviceName} · ${contactParts.join(' · ')}`
                                            : `${item.deviceName} · ${item.model}`}
                                        </div>
                                      </td>
                                      <td className="py-3.5 px-4">
                                        <div className="font-medium text-neutral-800 dark:text-neutral-200">
                                          {item.channel}
                                        </div>
                                        <div className="font-mono text-neutral-500 dark:text-neutral-400 mt-0.5">
                                          {item.source} / {item.medium} · {item.campaign}
                                        </div>
                                      </td>
                                      <td className="py-3.5 px-4 font-mono text-neutral-600 dark:text-neutral-300 max-w-[220px] truncate" title={item.conversionUrl}>
                                        {item.conversionUrl}
                                      </td>
                                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                                        {formatDuration(item.browseMs)} · {item.scrollPercent}% ·{' '}
                                        <span className="font-semibold text-neutral-900 dark:text-neutral-100">
                                          {item.engagementScore}/100
                                        </span>
                                      </td>
                                      <td className="py-3.5 px-4 whitespace-nowrap">
                                        <span
                                          className={`font-medium ${
                                            item.stage === 'qualified'
                                              ? 'text-emerald-700 dark:text-emerald-400'
                                              : 'text-amber-700 dark:text-amber-400'
                                          }`}
                                        >
                                          {item.stage === 'qualified' ? 'Qualified' : 'Awaiting qualification'}
                                        </span>
                                      </td>
                                      {onRecordLeadEvent && (
                                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                                          <div className="inline-flex items-center gap-2">
                                            {item.stage !== 'qualified' && (
                                              <button
                                                type="button"
                                                disabled={busy}
                                                onClick={() => void handleTriageLead(item.deviceId, 'qualify')}
                                                className="px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-800/70 rounded-lg transition-colors cursor-pointer disabled:opacity-45"
                                              >
                                                Qualify
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              disabled={busy}
                                              onClick={() => void handleTriageLead(item.deviceId, 'disqualify')}
                                              className="px-2.5 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45"
                                            >
                                              Disqualify
                                            </button>
                                          </div>
                                        </td>
                                      )}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
          )}

          {/* 6C. QUALIFIED LEADS */}
          {activeView === 'qualified_leads' && (
            !lead || lead.qualifiedLeads.total === 0
              ? renderEmptyState('No qualified leads yet. Qualify acquired leads manually or run auto-qualification from Leads acquired.')
              : (() => {
                  const qualifiedItems = lead.qualifiedLeads.items.filter(
                    (item) =>
                      !q ||
                      item.deviceName.toLowerCase().includes(q) ||
                      item.channel.toLowerCase().includes(q) ||
                      item.campaign.toLowerCase().includes(q) ||
                      item.conversionUrl.toLowerCase().includes(q) ||
                      (item.contact?.name || '').toLowerCase().includes(q) ||
                      (item.contact?.email || '').toLowerCase().includes(q) ||
                      (item.contact?.phone || '').toLowerCase().includes(q) ||
                      (item.contact?.company || '').toLowerCase().includes(q)
                  );

                  return (
                    <div className="space-y-6">
                      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y lg:divide-y-0 lg:divide-x divide-neutral-200 dark:divide-neutral-800">
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Qualified leads</div>
                          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                            {lead.qualifiedLeads.total}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                            Out of {lead.leadsAcquired.total} acquired
                          </div>
                        </div>
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Qualification rate</div>
                          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                            {formatRate(lead.qualifiedLeads.qualificationRate)}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                            Acquired-to-qualified conversion
                          </div>
                        </div>
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Avg score &amp; dwell</div>
                          <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                            {lead.qualifiedLeads.avgScore}
                            <span className="text-base font-normal text-neutral-400 dark:text-neutral-500">/100</span>
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                            Avg dwell {formatDuration(lead.qualifiedLeads.avgBrowseMs)}
                          </div>
                        </div>
                        <div className="p-5">
                          <div className="text-xs text-neutral-500 dark:text-neutral-400">Top qualifying channel</div>
                          <div className="font-display text-2xl font-semibold mt-2 text-neutral-900 dark:text-neutral-50 truncate">
                            {lead.qualifiedLeads.topChannel}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                            Highest qualified volume
                          </div>
                        </div>
                      </div>

                      {lead.qualifiedLeads.byChannel.length > 0 && (
                        <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                          <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
                            <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                              Qualification by Channel
                            </h2>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                                  <th className="py-3.5 px-5 font-medium">Channel</th>
                                  <th className="py-3.5 px-4 font-medium text-right">Acquired</th>
                                  <th className="py-3.5 px-4 font-medium text-right">Qualified</th>
                                  <th className="py-3.5 px-4 font-medium text-right">Qualify rate</th>
                                  <th className="py-3.5 px-4 font-medium text-right">Avg dwell</th>
                                  <th className="py-3.5 px-5 font-medium text-right">Avg score</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                                {lead.qualifiedLeads.byChannel.map((row) => (
                                  <tr key={row.channel} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                                    <td className="py-3.5 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                                      {row.channel}
                                    </td>
                                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">{row.acquired}</td>
                                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                                      {row.qualified}
                                    </td>
                                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                                      {formatRate(row.qualifyRate)}
                                    </td>
                                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                                      {formatDuration(row.avgBrowseMs)}
                                    </td>
                                    <td className="py-3.5 px-5 text-right font-mono tabular-nums font-medium">
                                      {row.avgScore}/100
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                            Qualified Leads Roster
                          </h2>
                          <span className="text-xs font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
                            {qualifiedItems.length} qualified
                          </span>
                        </div>
                        {qualifiedItems.length === 0 ? (
                          <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                            No qualified leads match your current filter.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                                  <th className="py-3.5 px-5 font-medium">Lead / Device</th>
                                  <th className="py-3.5 px-4 font-medium">Channel &amp; campaign</th>
                                  <th className="py-3.5 px-4 font-medium">Conversion URL</th>
                                  <th className="py-3.5 px-4 font-medium text-right">Qualified at</th>
                                  <th className="py-3.5 px-4 font-medium text-right">Engagement &amp; score</th>
                                  {onRecordLeadEvent && (
                                    <th className="py-3.5 px-5 font-medium text-right">Action</th>
                                  )}
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                                {qualifiedItems.map((item) => {
                                  const contactParts = [
                                    item.contact?.name,
                                    item.contact?.email,
                                    item.contact?.phone,
                                    item.contact?.company,
                                  ].filter(Boolean);
                                  const busy = triagingId === item.deviceId;
                                  return (
                                    <tr key={item.deviceId} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                                      <td className="py-3.5 px-5">
                                        <div className="font-medium text-neutral-900 dark:text-neutral-100">
                                          {item.contact?.name || item.deviceName}
                                        </div>
                                        <div className="text-neutral-500 dark:text-neutral-400 mt-0.5 truncate max-w-xs">
                                          {contactParts.length > 0
                                            ? `${item.deviceName} · ${contactParts.join(' · ')}`
                                            : `${item.deviceName} · ${item.model}`}
                                        </div>
                                      </td>
                                      <td className="py-3.5 px-4">
                                        <div className="font-medium text-neutral-800 dark:text-neutral-200">
                                          {item.channel}
                                        </div>
                                        <div className="font-mono text-neutral-500 dark:text-neutral-400 mt-0.5">
                                          {item.source} / {item.medium} · {item.campaign}
                                        </div>
                                      </td>
                                      <td className="py-3.5 px-4 font-mono text-neutral-600 dark:text-neutral-300 max-w-[220px] truncate" title={item.conversionUrl}>
                                        {item.conversionUrl}
                                      </td>
                                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                                        {item.qualifiedAt
                                          ? new Date(item.qualifiedAt).toLocaleTimeString([], {
                                              hour: '2-digit',
                                              minute: '2-digit',
                                              second: '2-digit',
                                            })
                                          : '—'}
                                      </td>
                                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                                        {formatDuration(item.browseMs)} · {item.scrollPercent}% ·{' '}
                                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                          {item.engagementScore}/100
                                        </span>
                                      </td>
                                      {onRecordLeadEvent && (
                                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                                          <button
                                            type="button"
                                            disabled={busy}
                                            onClick={() => void handleTriageLead(item.deviceId, 'disqualify')}
                                            className="px-2.5 py-1.5 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg transition-colors cursor-pointer disabled:opacity-45"
                                          >
                                            Disqualify
                                          </button>
                                        </td>
                                      )}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
          )}

          {/* 7. LANDING PAGE */}
          {activeView === 'landing_page' && (
            !lead || lead.landingPages.length === 0
              ? renderEmptyState('No landing page entries recorded yet. Launch devices to measure entry-page engagement and bounce rates.')
              : (
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                          <th className="py-3.5 px-5 font-medium">Landing page</th>
                          <th className="py-3.5 px-4 font-medium text-right">Sessions</th>
                          <th className="py-3.5 px-4 font-medium text-right">New users</th>
                          <th className="py-3.5 px-4 font-medium text-right">Engaged</th>
                          <th className="py-3.5 px-4 font-medium text-right">Avg browse time</th>
                          <th className="py-3.5 px-4 font-medium text-right">Avg scroll</th>
                          <th className="py-3.5 px-4 font-medium text-right">Bounce rate</th>
                          <th className="py-3.5 px-4 font-medium text-right">Leads</th>
                          <th className="py-3.5 px-5 font-medium text-right">Conv. rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {lead.landingPages
                          .filter((p) => !q || p.url.toLowerCase().includes(q))
                          .map((page) => (
                            <tr key={page.url} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                              <td className="py-3.5 px-5 font-mono text-neutral-900 dark:text-neutral-100 max-w-xs truncate" title={page.url}>
                                {page.url}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium">{page.sessions}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{page.newUsers}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{page.engagedSessions}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatDuration(page.avgBrowseMs)}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{page.avgScrollPercent}%</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatRate(page.bounceRate)}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold">{page.leads}</td>
                              <td className="py-3.5 px-5 text-right font-mono tabular-nums">{formatRate(page.conversionRate)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
          )}

          {/* 8. USER ACQUISITION COHORTS */}
          {activeView === 'cohorts' && (
            !lead || lead.cohorts.length === 0
              ? renderEmptyState('No acquisition cohorts yet. Launch device waves to compare cohort retention and lead conversion.')
              : (
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                          <th className="py-3.5 px-5 font-medium">Acquisition cohort</th>
                          <th className="py-3.5 px-4 font-medium text-right">Cohort size</th>
                          <th className="py-3.5 px-4 font-medium text-right">Active now</th>
                          <th className="py-3.5 px-4 font-medium text-right">Engaged users</th>
                          <th className="py-3.5 px-4 font-medium text-right">Retained (multi-step / 30s+)</th>
                          <th className="py-3.5 px-4 font-medium text-right">Retention rate</th>
                          <th className="py-3.5 px-4 font-medium text-right">Leads</th>
                          <th className="py-3.5 px-5 font-medium text-right">Lead yield</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {lead.cohorts
                          .filter((c) => !q || c.label.toLowerCase().includes(q))
                          .map((cohort) => (
                            <tr key={cohort.id} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                              <td className="py-3.5 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                                {cohort.label}
                              </td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium">{cohort.users}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{cohort.activeNow}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{cohort.engagedUsers}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{cohort.multiStepUsers}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatRate(cohort.retentionRate)}</td>
                              <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold">{cohort.leads}</td>
                              <td className="py-3.5 px-5 text-right font-mono tabular-nums">{formatRate(cohort.leadRate)}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
          )}

          {/* 9. LEAD DISQUALIFICATION AND LOSS */}
          {activeView === 'disqualification_loss' && (
            !lead || lead.overview.totalUsers === 0
              ? renderEmptyState('No session data yet. Launch viewports to monitor lead disqualifications, form abandonments, and bounces.')
              : (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-3 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 dark:divide-neutral-800">
                    <div className="p-5">
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        Disqualified or lost
                      </div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {lead.disqualificationAndLoss.totalLostOrDisqualified}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 tabular-nums">
                        {formatRate(lead.disqualificationAndLoss.lossRate)} of total users
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        Explicit disqualifications
                      </div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {lead.overview.disqualifiedLeads}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                        disqualify_lead &amp; close_unconvert_lead events
                      </div>
                    </div>
                    <div className="p-5">
                      <div className="text-xs text-neutral-500 dark:text-neutral-400">
                        Abandoned / bounced sessions
                      </div>
                      <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                        {lead.overview.lostLeads}
                      </div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                        Form drop-offs, zero-scroll bounces, idle exits
                      </div>
                    </div>
                  </div>

                  {/* Reasons Breakdown */}
                  <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                    <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
                      <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                        Loss &amp; Disqualification Reasons
                      </h2>
                    </div>
                    {lead.disqualificationAndLoss.reasons.length === 0 ? (
                      <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                        No disqualified or lost sessions detected right now.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                              <th className="py-3 px-5 font-medium">Reason</th>
                              <th className="py-3 px-4 font-medium">Category</th>
                              <th className="py-3 px-4 font-medium">Top channel</th>
                              <th className="py-3 px-4 font-medium text-right">Sessions</th>
                              <th className="py-3 px-5 font-medium text-right">Share of loss</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                            {lead.disqualificationAndLoss.reasons.map((r) => (
                              <tr key={`${r.category}-${r.reason}`} className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40">
                                <td className="py-3 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                                  {r.reason}
                                </td>
                                <td className="py-3 px-4 font-mono text-neutral-500 dark:text-neutral-400">
                                  {r.category.replace(/_/g, ' ')}
                                </td>
                                <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300">
                                  {r.topChannel}
                                </td>
                                <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                                  {r.count}
                                </td>
                                <td className="py-3 px-5 text-right font-mono tabular-nums">
                                  {formatRate(r.sharePercent)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  {/* Affected Sessions */}
                  {lead.disqualificationAndLoss.affectedSessions.length > 0 && (
                    <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                      <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
                        <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                          Affected Sessions
                        </h2>
                      </div>
                      <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-[340px] overflow-y-auto">
                        {lead.disqualificationAndLoss.affectedSessions
                          .filter(
                            (s) =>
                              !q ||
                              s.deviceName.toLowerCase().includes(q) ||
                              s.reason.toLowerCase().includes(q) ||
                              s.channel.toLowerCase().includes(q) ||
                              s.url.toLowerCase().includes(q)
                          )
                          .map((item) => (
                            <div
                              key={item.deviceId}
                              className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-medium text-neutral-900 dark:text-neutral-100">
                                  {item.deviceName}
                                  <span className="font-normal text-neutral-500 dark:text-neutral-400 ml-2">
                                    {item.channel} · {item.reason}
                                  </span>
                                </div>
                                <div className="font-mono text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                                  {item.url}
                                </div>
                              </div>
                              <div className="font-mono tabular-nums text-neutral-600 dark:text-neutral-300 shrink-0">
                                {formatDuration(item.browseMs)} · {item.scrollPercent}% scroll
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )
          )}
        </div>
      </div>
    </section>
  );
};
