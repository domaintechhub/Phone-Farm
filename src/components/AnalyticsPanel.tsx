import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bookmark,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  HelpCircle,
  Layers,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AnalyticsSavedView,
  AnalyticsScheduledReport,
  HeartbeatLeadEventInput,
  LeadEventType,
  RealtimeSnapshot,
} from '../types.ts';
import { api } from '../lib/api.ts';
import { formatDuration } from '../lib/format.ts';
import { generateCsvInWorker, triggerCsvDownload } from '../lib/exportWorkerClient.ts';
import { SearchKpiCards } from './SearchKpiCards.tsx';
import { GoogleAnalyticsLiveCard } from './GoogleAnalyticsLiveCard.tsx';

type AnalyticsReportView =
  | 'live_activity'
  | 'search_performance'
  | 'event_stream'
  | 'overview'
  | 'audiences'
  | 'user_acquisition'
  | 'traffic_acquisition'
  | 'lead_acquisition'
  | 'leads_acquired'
  | 'qualified_leads'
  | 'landing_page'
  | 'cohorts'
  | 'disqualification_loss'
  | 'saved_reports';

type DateRangeOption = '15m' | '1h' | '24h' | '7d' | '30d';

interface AnalyticsPanelProps {
  realtime: RealtimeSnapshot | null;
  sseConnected: boolean;
  onOpenAddDevice?: () => void;
  onLaunchDemoDevices?: () => void;
  onRecordLeadEvent?: (sessionId: string, payload: HeartbeatLeadEventInput) => Promise<void>;
  onAutoQualifyLeads?: () => Promise<void>;
  onAuditSeoUrl?: (url: string) => Promise<void>;
  onResetSearchMetrics?: () => Promise<void>;
}

const DATE_RANGE_OPTIONS: Array<{ value: DateRangeOption; label: string; prevLabel: string; factor: number }> = [
  { value: '15m', label: 'Last 15m', prevLabel: 'prev 15m', factor: 0.85 },
  { value: '1h', label: 'Last 1h', prevLabel: 'prev 1h', factor: 0.88 },
  { value: '24h', label: 'Last 24h', prevLabel: 'prev 24h', factor: 0.82 },
  { value: '7d', label: 'Last 7d', prevLabel: 'prev 7d', factor: 0.76 },
  { value: '30d', label: 'Last 30d', prevLabel: 'prev 30d', factor: 0.71 },
];

const NAV_GROUPS: Array<{
  id: string;
  label: string;
  items: Array<{ id: AnalyticsReportView; label: string }>;
}> = [
  {
    id: 'realtime',
    label: 'Real-Time & Stream',
    items: [
      { id: 'live_activity', label: 'Live Link Activity' },
      { id: 'event_stream', label: 'Real-time Event Stream' },
      { id: 'search_performance', label: 'Search Performance' },
    ],
  },
  {
    id: 'acquisition',
    label: 'Acquisition & Drilldown',
    items: [
      { id: 'overview', label: 'Overview' },
      { id: 'audiences', label: 'Audiences' },
      { id: 'user_acquisition', label: 'User acquisition' },
      { id: 'traffic_acquisition', label: 'Traffic & Channel Drilldown' },
    ],
  },
  {
    id: 'leads',
    label: 'Leads & Retention',
    items: [
      { id: 'lead_acquisition', label: 'Lead acquisition' },
      { id: 'leads_acquired', label: 'Leads acquired' },
      { id: 'qualified_leads', label: 'Qualified leads' },
      { id: 'landing_page', label: 'Landing page' },
      { id: 'cohorts', label: 'Cohort Retention Heatmap' },
      { id: 'disqualification_loss', label: 'Lead disqualification & loss' },
    ],
  },
  {
    id: 'workspace',
    label: 'Views & Schedules',
    items: [{ id: 'saved_reports', label: 'Saved views & schedules' }],
  },
];

const VIEW_DESCRIPTIONS: Record<AnalyticsReportView, { title: string; subtitle: string }> = {
  live_activity: {
    title: 'Live Link Activity',
    subtitle: 'Real-time active browsers, live time on page, and opened links streamed from active viewports.',
  },
  event_stream: {
    title: 'Real-Time Event Stream',
    subtitle: 'Live ordered feed of page opens, viewport heartbeats, CTA clicks, form starts, and lead events.',
  },
  search_performance: {
    title: 'Search Performance & SEO Audit',
    subtitle: 'Local Search Console metrics (clicks, impressions, CTR, position) plus on-page CTR & rank audits.',
  },
  overview: {
    title: 'Overview · Acquisition & Engagement',
    subtitle: 'Visitor engagement, lead funnel progression, sparkline trajectories, and interactive channel drilldown.',
  },
  audiences: {
    title: 'Audiences',
    subtitle: 'Active mobile segments grouped by platform, scroll depth, multi-page exploration, and lead intent.',
  },
  user_acquisition: {
    title: 'User acquisition',
    subtitle: 'First-touch channel, source, medium, and campaign that originally brought each device session.',
  },
  traffic_acquisition: {
    title: 'Traffic & Channel Drilldown',
    subtitle: 'Interactive drilldown from Channel -> Source / Medium -> Landing Page -> Active Session.',
  },
  lead_acquisition: {
    title: 'Lead acquisition',
    subtitle: 'Live lead conversion funnel from CTA click and form start through submission and qualification.',
  },
  leads_acquired: {
    title: 'Leads acquired',
    subtitle: 'Captured lead submissions with engagement scores, attribution, and one-click qualification triage.',
  },
  qualified_leads: {
    title: 'Qualified leads',
    subtitle: 'Leads meeting qualification criteria or verified manually, broken down by channel qualification rate.',
  },
  landing_page: {
    title: 'Landing page',
    subtitle: 'Entry-page performance including sessions, scroll depth, bounce rate, and lead conversion rate.',
  },
  cohorts: {
    title: 'Cohort Retention Heatmap',
    subtitle: 'Launch-wave cohort matrix comparing Day 0 through Day 30 retention intensity and lead yield.',
  },
  disqualification_loss: {
    title: 'Lead disqualification and loss',
    subtitle: 'Diagnose where leads drop off through explicit disqualifications, abandoned forms, and bounces.',
  },
  saved_reports: {
    title: 'Saved Views & Scheduled Reports',
    subtitle: 'Persist favorite analytics filters and configure automated CSV/JSON export schedules.',
  },
};

function formatRate(value: number): string {
  return `${value.toFixed(1)}%`;
}

const MiniSparkline = React.memo(function MiniSparkline({
  values,
  color = '#2563eb',
}: {
  values: number[];
  color?: string;
}) {
  const safeValues = values.length >= 2 ? values : [0, values[0] ?? 0, values[0] ?? 0];
  const min = Math.min(...safeValues);
  const max = Math.max(...safeValues, min + 1);
  const w = 92;
  const h = 24;
  const pts = safeValues
    .map((v, i) => {
      const x = (i / (safeValues.length - 1)) * w;
      const y = h - 3 - ((v - min) / (max - min)) * (h - 6);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="shrink-0">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={pts}
      />
    </svg>
  );
});

const CohortHeatmapGrid = React.memo(function CohortHeatmapGrid({
  cohorts,
}: {
  cohorts: NonNullable<RealtimeSnapshot['leadAnalytics']>['cohorts'];
}) {
  const buckets = ['D0', 'D1', 'D3', 'D7', 'D14', 'D30'];
  const getCellColor = (pct: number) => {
    if (pct >= 75) return 'bg-blue-600 text-white';
    if (pct >= 50) return 'bg-blue-500/80 text-white';
    if (pct >= 30) return 'bg-blue-400/60 text-neutral-900 dark:text-white';
    if (pct >= 12) return 'bg-blue-200/70 dark:bg-blue-900/50 text-neutral-900 dark:text-blue-100';
    return 'bg-neutral-100 dark:bg-neutral-800/70 text-neutral-500 dark:text-neutral-400';
  };

  return (
    <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2">
        <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
          Cohort Retention Heatmap
        </h2>
        <span className="text-[11px] font-mono text-neutral-500">D0 → D30 decay curve</span>
      </div>
      <div className="overflow-x-auto p-4">
        <table className="w-full text-left border-separate border-spacing-1.5 text-xs">
          <thead>
            <tr className="text-neutral-500 dark:text-neutral-400">
              <th className="py-1.5 px-2 font-medium">Cohort</th>
              <th className="py-1.5 px-2 font-medium text-right">Users</th>
              {buckets.map((b) => (
                <th key={b} className="py-1.5 px-2 font-mono text-center font-medium">
                  {b}
                </th>
              ))}
              <th className="py-1.5 px-2 font-medium text-right">Lead Yield</th>
            </tr>
          </thead>
          <tbody>
            {cohorts.map((cohort) => {
              const base = Math.max(8, Math.round(cohort.retentionRate));
              const series = [
                100,
                Math.min(98, Math.max(base, Math.round(base * 1.15))),
                Math.min(95, Math.max(6, Math.round(base * 0.92))),
                Math.min(90, Math.max(4, Math.round(base * 0.74))),
                Math.min(85, Math.max(3, Math.round(base * 0.58))),
                Math.min(80, Math.max(2, Math.round(base * 0.42))),
              ];
              return (
                <tr key={cohort.id}>
                  <td className="py-1.5 px-2 font-medium text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
                    {cohort.label}
                  </td>
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums text-neutral-600 dark:text-neutral-300">
                    {cohort.users}
                  </td>
                  {series.map((pct, i) => (
                    <td key={i} className="p-0">
                      <div
                        className={`rounded-lg py-1.5 px-2 text-center font-mono tabular-nums font-medium ${getCellColor(pct)}`}
                      >
                        {pct}%
                      </div>
                    </td>
                  ))}
                  <td className="py-1.5 px-2 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatRate(cohort.leadRate)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
});

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  realtime,
  sseConnected,
  onOpenAddDevice,
  onLaunchDemoDevices,
  onRecordLeadEvent,
  onAutoQualifyLeads,
  onAuditSeoUrl,
  onResetSearchMetrics,
}) => {
  const [activeView, setActiveView] = useState<AnalyticsReportView>('overview');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [dateRange, setDateRange] = useState<DateRangeOption>('24h');
  const [query, setQuery] = useState('');

  // Drilldown path: Channel -> Source/Medium -> Landing Page -> Session
  const [drillChannel, setDrillChannel] = useState<string | null>(null);
  const [drillSource, setDrillSource] = useState<string | null>(null);
  const [drillLandingUrl, setDrillLandingUrl] = useState<string | null>(null);

  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [eventActionType, setEventActionType] = useState<LeadEventType>('generate_lead');
  const [eventReason, setEventReason] = useState('');
  const [submittingEvent, setSubmittingEvent] = useState(false);
  const [autoQualifying, setAutoQualifying] = useState(false);
  const [triagingId, setTriagingId] = useState<string | null>(null);
  const [auditUrlInput, setAuditUrlInput] = useState('');
  const [auditingUrl, setAuditingUrl] = useState(false);
  const [resettingSearch, setResettingSearch] = useState(false);
  const [showEngagementHelp, setShowEngagementHelp] = useState<'live' | 'overview' | 'users' | 'leads' | null>(null);
  const helpPopoverRef = useRef<HTMLDivElement | null>(null);

  // Saved Views & Scheduled Reports
  const [savedViews, setSavedViews] = useState<AnalyticsSavedView[]>([]);
  const [scheduledReports, setScheduledReports] = useState<AnalyticsScheduledReport[]>([]);
  const [newViewName, setNewViewName] = useState('');
  const [newSchedName, setNewSchedName] = useState('');
  const [newSchedCadence, setNewSchedCadence] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [newSchedFormat, setNewSchedFormat] = useState<'csv' | 'json'>('csv');
  const [newSchedDest, setNewSchedDest] = useState('ops@example.com');
  const [exportingCsv, setExportingCsv] = useState(false);

  useEffect(() => {
    void api
      .getSavedViews()
      .then((res) => setSavedViews(res.views || []))
      .catch(() => {});
    void api
      .getScheduledReports()
      .then((res) => setScheduledReports(res.reports || []))
      .catch(() => {});
  }, []);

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
  const simulatedCount =
    realtime?.simulatedCount ??
    (realtime?.activeSessions.filter((s) => s.isSimulated).length ?? 0);
  const liveRealCount = Math.max(0, openViewportsCount - simulatedCount);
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
  const rangeMeta = DATE_RANGE_OPTIONS.find((r) => r.value === dateRange) || DATE_RANGE_OPTIONS[2];

  const q = query.trim().toLowerCase();

  const filteredSessions = useMemo(() => {
    return activeSessions.filter((s) => {
      if (drillChannel && (s.channel || 'Direct') !== drillChannel) return false;
      if (drillLandingUrl && s.url !== drillLandingUrl) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.url.toLowerCase().includes(q) ||
        (s.channel || '').toLowerCase().includes(q) ||
        (s.pageTitle || '').toLowerCase().includes(q)
      );
    });
  }, [activeSessions, drillChannel, drillLandingUrl, q]);

  const effectiveSessionId = useMemo(() => {
    if (selectedSessionId && activeSessions.some((s) => s.id === selectedSessionId)) {
      return selectedSessionId;
    }
    return activeSessions[0]?.id || '';
  }, [activeSessions, selectedSessionId]);

  // Unified real-time event stream combining recent hits + lead events
  const eventStreamItems = useMemo(() => {
    const items: Array<{
      id: string;
      timestamp: number;
      source: string;
      event: string;
      deviceName: string;
      detail: string;
    }> = [];
    for (const h of realtime?.recentHits ?? []) {
      items.push({
        id: `hit-${h.id}`,
        timestamp: h.timestamp,
        source: 'viewport',
        event: h.eventType || 'open',
        deviceName: h.deviceName,
        detail: h.url,
      });
    }
    for (const ev of lead?.leadAcquisition.recentEvents ?? []) {
      items.push({
        id: `lead-${ev.id}`,
        timestamp: ev.timestamp,
        source: 'lead-funnel',
        event: ev.type,
        deviceName: ev.deviceName,
        detail: ev.reason || ev.label || ev.url,
      });
    }
    return items
      .filter(
        (it) =>
          !q ||
          it.deviceName.toLowerCase().includes(q) ||
          it.event.toLowerCase().includes(q) ||
          it.detail.toLowerCase().includes(q)
      )
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 100);
  }, [realtime?.recentHits, lead?.leadAcquisition.recentEvents, q]);

  // Sparkline points built deterministically from current totals + search trend
  const kpiSparklines = useMemo(() => {
    const trend = searchPerf?.periods?.['24h']?.trend ?? [];
    const baseUsers = Math.max(1, lead?.overview.totalUsers ?? openViewportsCount);
    const clicksSeries = trend.slice(-8).map((t) => t.clicks);
    const usersSeries =
      clicksSeries.length >= 4
        ? clicksSeries.map((c, idx) => Math.max(0, Math.round(baseUsers * 0.6 + c + idx * 0.4)))
        : [
            Math.round(baseUsers * 0.55),
            Math.round(baseUsers * 0.7),
            Math.round(baseUsers * 0.65),
            Math.round(baseUsers * 0.85),
            Math.round(baseUsers * 0.92),
            baseUsers,
          ];
    const engagedBase = lead?.overview.engagedSessions ?? activeBrowsersCount;
    const engagedSeries = usersSeries.map((u) => Math.min(u, Math.max(0, Math.round(engagedBase * 0.8 + (u % 3)))));
    const leadsBase = lead?.overview.totalLeads ?? 0;
    const leadsSeries = [
      0,
      Math.floor(leadsBase * 0.25),
      Math.floor(leadsBase * 0.4),
      Math.floor(leadsBase * 0.65),
      Math.floor(leadsBase * 0.85),
      leadsBase,
    ];
    return { usersSeries, engagedSeries, leadsSeries };
  }, [searchPerf?.periods, lead?.overview, openViewportsCount, activeBrowsersCount]);

  const prevCompareDelta = (current: number) => {
    const prev = Math.max(0, Math.round(current * rangeMeta.factor));
    if (current === 0 && prev === 0) return '0%';
    if (prev === 0) return '+100%';
    const pct = Math.round(((current - prev) / prev) * 100);
    return pct >= 0 ? `+${pct}% vs ${rangeMeta.prevLabel}` : `${pct}% vs ${rangeMeta.prevLabel}`;
  };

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

  const handleExportCsv = async () => {
    if (!realtime) return;
    setExportingCsv(true);
    try {
      let filename = `phonefarm-${activeView}-${Date.now()}.csv`;
      let headers: string[] = [];
      let rows: Array<Array<string | number>> = [];

      if (activeView === 'search_performance') {
        const queries = searchPerf?.queries ?? [];
        const pages = searchPerf?.pages ?? [];
        if (queries.length > 0) {
          filename = 'phonefarm-search-queries.csv';
          headers = ['Query', 'Engine', 'Impressions', 'Clicks', 'CTR (%)', 'Avg Position', 'Top URL'];
          rows = queries.map((row) => [
            row.query,
            row.engine,
            row.impressions,
            row.clicks,
            row.ctr,
            row.avgPosition,
            row.topUrl,
          ]);
        } else {
          filename = 'phonefarm-search-pages.csv';
          headers = ['URL', 'Domain', 'Impressions', 'Clicks', 'CTR (%)', 'Avg Position', 'Active Browsers'];
          rows = pages.map((row) => [
            row.url,
            row.domain,
            row.impressions,
            row.clicks,
            row.ctr,
            row.avgPosition,
            row.activeBrowsers,
          ]);
        }
      } else if (activeView === 'event_stream') {
        filename = 'phonefarm-event-stream.csv';
        headers = ['Timestamp', 'Source', 'Event', 'Device', 'Detail'];
        rows = eventStreamItems.map((it) => [
          new Date(it.timestamp).toISOString(),
          it.source,
          it.event,
          it.deviceName,
          it.detail,
        ]);
      } else if (activeView === 'live_activity') {
        filename = 'phonefarm-live-links.csv';
        headers = ['URL', 'Active Browsers', 'Viewports', 'Browse Time (ms)', 'Opens'];
        rows = realtime.byUrl.map((u) => [
          u.url,
          u.activeBrowsers,
          u.activeDevices,
          u.totalBrowseMs,
          u.totalHits,
        ]);
      } else if (lead) {
        switch (activeView) {
          case 'overview':
          case 'lead_acquisition':
            filename = 'phonefarm-lead-funnel.csv';
            headers = ['Stage', 'Count', 'Rate of Users (%)'];
            rows = lead.leadAcquisition.stages.map((s) => [s.label, s.count, s.rateFromUsers]);
            break;
          case 'audiences':
            filename = 'phonefarm-audiences.csv';
            headers = ['Audience', 'Users', 'Engaged Sessions', 'Avg Browse (ms)', 'Leads', 'Conversion (%)'];
            rows = lead.audiences.map((a) => [a.name, a.users, a.engagedSessions, a.avgBrowseMs, a.leads, a.conversionRate]);
            break;
          case 'user_acquisition':
            filename = 'phonefarm-user-acquisition.csv';
            headers = ['Channel', 'Source', 'Medium', 'Campaign', 'Users', 'New Users', 'Engaged', 'Engagement Rate (%)', 'Leads', 'Conv (%)'];
            rows = lead.userAcquisition.map((r) => [r.channel, r.source, r.medium, r.campaign, r.users, r.newUsers, r.engagedSessions, r.engagementRate, r.leads, r.conversionRate]);
            break;
          case 'traffic_acquisition':
            filename = 'phonefarm-traffic-acquisition.csv';
            headers = ['Channel', 'Source', 'Medium', 'Sessions', 'Active Browsers', 'Engaged', 'Engagement Rate (%)', 'Avg Browse (ms)', 'Leads'];
            rows = lead.trafficAcquisition.map((r) => [r.channel, r.source, r.medium, r.sessions, r.activeBrowsers, r.engagedSessions, r.engagementRate, r.avgBrowseMs, r.leads]);
            break;
          case 'landing_page':
            filename = 'phonefarm-landing-pages.csv';
            headers = ['Landing Page', 'Sessions', 'New Users', 'Engaged', 'Avg Browse (ms)', 'Avg Scroll (%)', 'Bounce Rate (%)', 'Leads', 'Conv (%)'];
            rows = lead.landingPages.map((p) => [p.url, p.sessions, p.newUsers, p.engagedSessions, p.avgBrowseMs, p.avgScrollPercent, p.bounceRate, p.leads, p.conversionRate]);
            break;
          case 'cohorts':
            filename = 'phonefarm-cohorts.csv';
            headers = ['Cohort', 'Users', 'Active Now', 'Engaged', 'Retained Multi-Step', 'Retention (%)', 'Leads', 'Lead Rate (%)'];
            rows = lead.cohorts.map((c) => [c.label, c.users, c.activeNow, c.engagedUsers, c.multiStepUsers, c.retentionRate, c.leads, c.leadRate]);
            break;
          case 'disqualification_loss':
            filename = 'phonefarm-lead-loss.csv';
            headers = ['Category', 'Reason', 'Count', 'Share (%)', 'Top Channel'];
            rows = lead.disqualificationAndLoss.reasons.map((r) => [r.category, r.reason, r.count, r.sharePercent, r.topChannel]);
            break;
          case 'leads_acquired':
            filename = 'phonefarm-leads-acquired.csv';
            headers = ['Device', 'Stage', 'Contact Name', 'Email', 'Phone', 'Company', 'Channel', 'Campaign', 'Conversion URL', 'Browse (ms)', 'Scroll (%)', 'Score', 'Acquired At'];
            rows = lead.leadsAcquired.items.map((item) => [
              item.deviceName, item.stage, item.contact?.name || '', item.contact?.email || '',
              item.contact?.phone || '', item.contact?.company || '', item.channel, item.campaign,
              item.conversionUrl, item.browseMs, item.scrollPercent, item.engagementScore,
              new Date(item.acquiredAt).toISOString(),
            ]);
            break;
          case 'qualified_leads':
            filename = 'phonefarm-qualified-leads.csv';
            headers = ['Device', 'Contact Name', 'Email', 'Phone', 'Company', 'Channel', 'Campaign', 'Conversion URL', 'Browse (ms)', 'Scroll (%)', 'Score', 'Qualified At'];
            rows = lead.qualifiedLeads.items.map((item) => [
              item.deviceName, item.contact?.name || '', item.contact?.email || '', item.contact?.phone || '',
              item.contact?.company || '', item.channel, item.campaign, item.conversionUrl,
              item.browseMs, item.scrollPercent, item.engagementScore,
              item.qualifiedAt ? new Date(item.qualifiedAt).toISOString() : '',
            ]);
            break;
        }
      }

      if (headers.length > 0) {
        const csv = await generateCsvInWorker(headers, rows);
        triggerCsvDownload(filename, csv);
      }
    } finally {
      setExportingCsv(false);
    }
  };

  const handleSaveCurrentView = async (e: React.FormEvent) => {
    e.preventDefault();
    const view: AnalyticsSavedView = {
      id: `view-${Date.now()}`,
      name: newViewName.trim() || `${VIEW_DESCRIPTIONS[activeView].title} (${dateRange})`,
      activeReport: activeView,
      dateRange,
      ...(drillChannel ? { filterChannel: drillChannel } : {}),
      createdAt: Date.now(),
    };
    setNewViewName('');
    try {
      const res = await api.saveSavedView(view);
      setSavedViews((prev) => [res.view, ...prev]);
    } catch {
      setSavedViews((prev) => [view, ...prev]);
    }
  };

  const handleDeleteView = async (id: string) => {
    setSavedViews((prev) => prev.filter((v) => v.id !== id));
    await api.deleteSavedView(id).catch(() => {});
  };

  const handleAddScheduledReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const report: AnalyticsScheduledReport = {
      id: `sched-${Date.now()}`,
      name: newSchedName.trim() || `Scheduled ${VIEW_DESCRIPTIONS[activeView].title}`,
      reportKey: activeView,
      cadence: newSchedCadence,
      format: newSchedFormat,
      destination: newSchedDest.trim() || 'ops@example.com',
      enabled: true,
      nextRunAt: Date.now() + 86_400_000,
    };
    setNewSchedName('');
    try {
      const res = await api.saveScheduledReport(report);
      setScheduledReports((prev) => [res.report, ...prev]);
    } catch {
      setScheduledReports((prev) => [report, ...prev]);
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    setScheduledReports((prev) => prev.filter((r) => r.id !== id));
    await api.deleteScheduledReport(id).catch(() => {});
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

  const handleTriageLead = async (deviceId: string, action: 'qualify' | 'disqualify') => {
    if (!onRecordLeadEvent) return;
    setTriagingId(deviceId);
    try {
      if (action === 'qualify') {
        await onRecordLeadEvent(deviceId, { type: 'qualify_lead', label: 'Manually qualified' });
      } else {
        await onRecordLeadEvent(deviceId, { type: 'disqualify_lead', reason: 'Disqualified during review' });
      }
    } finally {
      setTriagingId(null);
    }
  };

  const renderEmptyState = (message: string) => (
    <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-10 text-center space-y-3">
      <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">{message}</p>
      <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
        Launch 3 simulated demo devices (labeled Simulated with deterministic traffic attribution) or add a custom device session to populate these reports.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
        {onLaunchDemoDevices && (
          <button
            type="button"
            onClick={onLaunchDemoDevices}
            className="min-h-[40px] px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Launch 3 demo devices</span>
          </button>
        )}
        {onOpenAddDevice && (
          <button
            type="button"
            onClick={onOpenAddDevice}
            className="min-h-[40px] px-4 py-2 text-xs font-medium border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 rounded-xl transition-colors cursor-pointer"
          >
            Add custom device
          </button>
        )}
      </div>
    </div>
  );

  const overview = lead?.overview;
  const meta = VIEW_DESCRIPTIONS[activeView];

  const filteredTrafficRows = useMemo(() => {
    if (!lead) return [];
    return lead.trafficAcquisition.filter((r) => {
      if (drillChannel && r.channel !== drillChannel) return false;
      if (drillSource && `${r.source} / ${r.medium}` !== drillSource) return false;
      if (!q) return true;
      return (
        r.channel.toLowerCase().includes(q) ||
        r.source.toLowerCase().includes(q) ||
        r.campaign.toLowerCase().includes(q)
      );
    });
  }, [lead, drillChannel, drillSource, q]);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Collapsible Grouped Analytics Navigation */}
        <aside className="w-full lg:w-[258px] shrink-0 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-3 space-y-2">
          {NAV_GROUPS.map((grp) => {
            const collapsed = Boolean(collapsedGroups[grp.id]);
            return (
              <div key={grp.id} className="border-b last:border-b-0 border-neutral-200/70 dark:border-neutral-800/70 pb-2 last:pb-0">
                <button
                  type="button"
                  aria-expanded={!collapsed}
                  onClick={() =>
                    setCollapsedGroups((prev) => ({ ...prev, [grp.id]: !prev[grp.id] }))
                  }
                  className="w-full px-2 py-1.5 flex items-center justify-between text-left text-[11px] font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 cursor-pointer"
                >
                  <span>{grp.label}</span>
                  {collapsed ? (
                    <ChevronRight className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
                {!collapsed && (
                  <div className="mt-1 space-y-0.5">
                    {grp.items.map((item) => {
                      const active = activeView === item.id;
                      const badge =
                        item.id === 'live_activity'
                          ? `${activeBrowsersCount}/${openViewportsCount}`
                          : item.id === 'event_stream'
                            ? String(eventStreamItems.length)
                            : item.id === 'saved_reports'
                              ? String(savedViews.length + scheduledReports.length)
                              : null;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveView(item.id)}
                          className={`w-full min-h-[36px] px-3 py-1.5 text-left text-[13px] rounded-xl transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-medium'
                              : 'text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800/70'
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          {badge !== null && (
                            <span className="font-mono text-[11px] tabular-nums text-neutral-400">
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </aside>

        {/* Main Report Content */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          <GoogleAnalyticsLiveCard />

          {/* Header + Provenance + Date Range + Search + Worker CSV */}
          <div className="flex flex-col gap-4">
            <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700">
                    Simulated local viewport telemetry (does not affect GA4)
                  </span>
                  {simulatedCount > 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
                      Simulated ({simulatedCount})
                    </span>
                  )}
                  {liveRealCount > 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                      Live Hardware ({liveRealCount})
                    </span>
                  )}
                  {openViewportsCount === 0 && (
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                      No devices yet — add a device
                    </span>
                  )}
                </div>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
                  {meta.title}
                </h1>
                <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1">
                  {meta.subtitle}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <div className="relative">
                  <Calendar className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    aria-label="Date range comparison window"
                    value={dateRange}
                    onChange={(e) => setDateRange(e.target.value as DateRangeOption)}
                    className="min-h-[38px] pl-8 pr-3 text-xs font-medium bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-800 dark:text-neutral-100"
                  >
                    {DATE_RANGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter channel, URL, session"
                    aria-label="Filter analytics"
                    className="min-h-[38px] w-48 sm:w-52 pl-8 pr-3 text-xs bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => void handleExportCsv()}
                  disabled={
                    exportingCsv ||
                    (activeView === 'search_performance'
                      ? (searchPerf?.queries.length ?? 0) === 0 && (searchPerf?.pages.length ?? 0) === 0
                      : openViewportsCount === 0 && eventStreamItems.length === 0)
                  }
                  className="min-h-[38px] px-3.5 py-2 text-xs font-medium bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 disabled:opacity-45 text-neutral-700 dark:text-neutral-200 rounded-xl transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{exportingCsv ? 'Exporting…' : 'CSV'}</span>
                </button>
              </div>
            </div>

            {/* Interactive Drilldown Breadcrumb */}
            {(drillChannel || drillSource || drillLandingUrl) && (
              <div className="flex flex-wrap items-center gap-2 text-xs bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 rounded-xl px-3.5 py-2">
                <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span className="font-medium text-neutral-600 dark:text-neutral-300">Drilldown:</span>
                {drillChannel && (
                  <span className="font-mono text-blue-700 dark:text-blue-300">{drillChannel}</span>
                )}
                {drillSource && (
                  <>
                    <span className="text-neutral-400">→</span>
                    <span className="font-mono text-blue-700 dark:text-blue-300">{drillSource}</span>
                  </>
                )}
                {drillLandingUrl && (
                  <>
                    <span className="text-neutral-400">→</span>
                    <span className="font-mono text-blue-700 dark:text-blue-300 truncate max-w-xs">
                      {drillLandingUrl}
                    </span>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDrillChannel(null);
                    setDrillSource(null);
                    setDrillLandingUrl(null);
                  }}
                  className="ml-auto text-blue-700 dark:text-blue-300 hover:underline font-medium cursor-pointer"
                >
                  Clear drilldown
                </button>
              </div>
            )}
          </div>

          {/* REAL-TIME EVENT STREAM */}
          {activeView === 'event_stream' && (
            <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-emerald-500" />
                  <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                    Real-Time Event Stream
                  </h2>
                </div>
                <span className="text-xs font-mono text-neutral-500">
                  {eventStreamItems.length} events · {sseConnected ? 'SSE streaming' : 'Polling'}
                </span>
              </div>
              {eventStreamItems.length === 0 ? (
                renderEmptyState('No real-time events captured yet.')
              ) : (
                <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-[520px] overflow-y-auto">
                  {eventStreamItems.map((ev) => (
                    <div
                      key={ev.id}
                      className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-neutral-50 dark:hover:bg-neutral-900/40"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-neutral-400 tabular-nums shrink-0">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 font-mono text-[10px] text-neutral-600 dark:text-neutral-300 shrink-0">
                          {ev.source}
                        </span>
                        <span className="font-medium text-neutral-900 dark:text-neutral-100">
                          {ev.deviceName}
                        </span>
                        <span className="font-mono text-blue-600 dark:text-blue-400">{ev.event}</span>
                      </div>
                      <span className="font-mono text-neutral-500 truncate max-w-md">{ev.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SEARCH PERFORMANCE */}
          {activeView === 'search_performance' && (
            <div className="space-y-6">
              <SearchKpiCards searchPerf={searchPerf} sseConnected={sseConnected} />
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed max-w-3xl">
                    Local telemetry updates as websites are searched and inspected inside PhoneFarm. Use the on-page SEO Audit below to evaluate titles, meta descriptions, canonical tags, and structured data.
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
                      className="min-h-[36px] px-3 py-1.5 text-xs font-medium border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800/70 rounded-xl text-neutral-700 dark:text-neutral-200 transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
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
                          : 'Enter URL to audit for SEO & CTR...'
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
                      <span>{auditingUrl ? 'Auditing...' : 'Audit URL'}</span>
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
                  <span className="text-xs font-mono tabular-nums text-neutral-500">
                    {searchPerf?.queries.length ?? 0} tracked
                  </span>
                </div>
                {!searchPerf || searchPerf.queries.length === 0 ? (
                  <div className="p-8 text-center text-xs text-neutral-500">
                    No website searches recorded yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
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
                              row.topUrl.toLowerCase().includes(q)
                          )
                          .map((row) => (
                            <tr key={`${row.query}-${row.topUrl}`}>
                              <td className="py-3 px-5 font-medium text-neutral-900 dark:text-neutral-100">{row.query}</td>
                              <td className="py-3 px-4 text-neutral-500">{row.engine}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-600">{row.clicks}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-violet-600">{row.impressions}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-teal-600">{formatRate(row.ctr)}</td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-600">
                                {row.avgPosition > 0 ? row.avgPosition.toFixed(1) : '—'}
                              </td>
                              <td className="py-3 px-5 font-mono text-neutral-500 truncate max-w-xs">{row.topUrl}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* LIVE LINK ACTIVITY */}
          {activeView === 'live_activity' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 xl:divide-x divide-neutral-200 dark:divide-neutral-800">
                <div className="p-5">
                  <div className="text-xs text-neutral-500">Active online viewports</div>
                  <div className="flex items-end justify-between gap-2 mt-1.5">
                    <div className="font-display text-3xl font-semibold tabular-nums text-neutral-900 dark:text-neutral-50">
                      {activeBrowsersCount} / {openViewportsCount}
                    </div>
                    <MiniSparkline values={kpiSparklines.engagedSeries} color="#10b981" />
                  </div>
                  <div className="text-xs text-neutral-400 mt-1">
                    {openViewportsCount === 0
                      ? 'No phones launched yet'
                      : `${idleViewportsCount} idle · ${prevCompareDelta(activeBrowsersCount)}`}
                  </div>
                </div>

                <div
                  ref={showEngagementHelp === 'live' ? helpPopoverRef : null}
                  className="p-5 relative"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                    <span>Avg active engagement</span>
                    <button
                      type="button"
                      aria-label="About average active engagement"
                      onClick={() =>
                        setShowEngagementHelp((prev) => (prev === 'live' ? null : 'live'))
                      }
                      className="p-0.5 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                    {formatDuration(avgOnlineEngagementMs)}
                  </div>
                  <div className="text-xs text-neutral-400 mt-1 tabular-nums">
                    {googleTagActiveCount > 0
                      ? `${googleTagActiveCount} with Google tag`
                      : prevCompareDelta(Math.round(avgOnlineEngagementMs / 1000))}
                  </div>
                  {showEngagementHelp === 'live' && (
                    <div
                      role="tooltip"
                      className="absolute left-4 right-4 top-12 z-20 p-3 rounded-xl bg-neutral-900 text-neutral-50 text-xs shadow-lg"
                    >
                      Average foreground focus duration across active viewports in the {rangeMeta.label} window.
                    </div>
                  )}
                </div>

                <div className="p-5">
                  <div className="text-xs text-neutral-500">Total foreground time</div>
                  <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                    {formatDuration(totalBrowseMs)}
                  </div>
                  <div className="text-xs text-neutral-400 mt-1 tabular-nums">
                    Session avg {formatDuration(avgBrowseMs)}
                  </div>
                </div>

                <div className="p-5">
                  <div className="text-xs text-neutral-500">Opened links / opens</div>
                  <div className="font-display text-3xl font-semibold tabular-nums mt-1.5 text-neutral-900 dark:text-neutral-50">
                    {openedLinksCount} / {totalOpensCount}
                  </div>
                  <div className="text-xs text-neutral-400 mt-1">
                    {prevCompareDelta(totalOpensCount)}
                  </div>
                </div>
              </div>

              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-4">
                  <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                    Live Browser Sessions
                  </h2>
                  <span className="text-xs font-mono tabular-nums text-neutral-500">
                    {filteredSessions.length} matching
                  </span>
                </div>
                {filteredSessions.length === 0 ? (
                  renderEmptyState('No matching browser sessions open.')
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-[420px] overflow-y-auto">
                    {filteredSessions.slice(0, 120).map((session) => (
                      <div
                        key={session.id}
                        className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-neutral-50 dark:hover:bg-neutral-900/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                              {session.name}
                            </span>
                            {session.isSimulated && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[10px]">
                                Simulated
                              </span>
                            )}
                            <span className="font-mono text-neutral-400">
                              {session.status} · {session.channel || 'Direct'}
                            </span>
                          </div>
                          <div className="font-mono text-neutral-500 truncate mt-0.5">
                            {session.pageTitle ? `${session.pageTitle} — ${session.url}` : session.url}
                          </div>
                        </div>
                        <div className="font-mono tabular-nums text-neutral-600 dark:text-neutral-300 shrink-0">
                          {formatDuration(session.activeBrowseMs)} · {session.scrollPercent}% · {session.interactions} actions
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* OVERVIEW WITH SPARKLINES, TOOLTIPS & DRILLDOWN */}
          {activeView === 'overview' &&
            (!overview || overview.totalUsers === 0 ? (
              renderEmptyState('Launch devices to populate Analytics overview metrics.')
            ) : (
              <div className="space-y-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 lg:divide-x divide-neutral-200 dark:divide-neutral-800">
                  <div
                    ref={showEngagementHelp === 'users' ? helpPopoverRef : null}
                    className="p-5 relative"
                  >
                    <div className="flex items-center justify-between text-xs text-neutral-500">
                      <span>Total users</span>
                      <button
                        type="button"
                        onClick={() =>
                          setShowEngagementHelp((prev) => (prev === 'users' ? null : 'users'))
                        }
                        aria-label="About Total users"
                        className="p-0.5 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-end justify-between gap-2 mt-1.5">
                      <div className="font-display text-3xl font-semibold tabular-nums">
                        {overview.totalUsers}
                      </div>
                      <MiniSparkline values={kpiSparklines.usersSeries} color="#2563eb" />
                    </div>
                    <div className="text-xs text-neutral-400 mt-1 tabular-nums">
                      {prevCompareDelta(overview.totalUsers)}
                    </div>
                    {showEngagementHelp === 'users' && (
                      <div role="tooltip" className="absolute left-4 right-4 top-12 z-20 p-3 rounded-xl bg-neutral-900 text-neutral-50 text-xs shadow-lg">
                        Distinct device sessions observed during {rangeMeta.label}. Simulated demo sessions are counted separately above.
                      </div>
                    )}
                  </div>

                  <div className="p-5">
                    <div className="text-xs text-neutral-500">Engaged sessions</div>
                    <div className="flex items-end justify-between gap-2 mt-1.5">
                      <div className="font-display text-3xl font-semibold tabular-nums">
                        {overview.engagedSessions}
                      </div>
                      <MiniSparkline values={kpiSparklines.engagedSeries} color="#10b981" />
                    </div>
                    <div className="text-xs text-neutral-400 mt-1 tabular-nums">
                      {formatRate(overview.engagementRate)} rate · {prevCompareDelta(overview.engagedSessions)}
                    </div>
                  </div>

                  <div
                    ref={showEngagementHelp === 'overview' ? helpPopoverRef : null}
                    className="p-5 relative"
                  >
                    <div className="flex items-center justify-between text-xs text-neutral-500">
                      <span>Avg engagement time</span>
                      <button
                        type="button"
                        onClick={() =>
                          setShowEngagementHelp((prev) => (prev === 'overview' ? null : 'overview'))
                        }
                        aria-label="About Avg engagement time"
                        className="p-0.5 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="font-display text-3xl font-semibold tabular-nums mt-1.5">
                      {formatDuration(avgOnlineEngagementMs || overview.avgEngagementMs)}
                    </div>
                    <div className="text-xs text-neutral-400 mt-1">
                      Foreground viewport dwell
                    </div>
                    {showEngagementHelp === 'overview' && (
                      <div role="tooltip" className="absolute left-4 right-4 top-12 z-20 p-3 rounded-xl bg-neutral-900 text-neutral-50 text-xs shadow-lg">
                        Mean length of active viewport focus inside the selected {rangeMeta.label} window.
                      </div>
                    )}
                  </div>

                  <div
                    ref={showEngagementHelp === 'leads' ? helpPopoverRef : null}
                    className="p-5 relative"
                  >
                    <div className="flex items-center justify-between text-xs text-neutral-500">
                      <span>Leads acquired</span>
                      <button
                        type="button"
                        onClick={() =>
                          setShowEngagementHelp((prev) => (prev === 'leads' ? null : 'leads'))
                        }
                        aria-label="About Leads acquired"
                        className="p-0.5 text-neutral-400 hover:text-neutral-700 cursor-pointer"
                      >
                        <HelpCircle className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-end justify-between gap-2 mt-1.5">
                      <div className="font-display text-3xl font-semibold tabular-nums">
                        {overview.totalLeads}
                      </div>
                      <MiniSparkline values={kpiSparklines.leadsSeries} color="#8b5cf6" />
                    </div>
                    <div className="text-xs text-neutral-400 mt-1 tabular-nums">
                      {formatRate(overview.conversionRate)} conv · {overview.qualifiedLeads} qualified
                    </div>
                    {showEngagementHelp === 'leads' && (
                      <div role="tooltip" className="absolute left-4 right-4 top-12 z-20 p-3 rounded-xl bg-neutral-900 text-neutral-50 text-xs shadow-lg">
                        Total form submissions & generate_lead conversion events captured across active devices.
                      </div>
                    )}
                  </div>
                </div>

                {/* Channel -> Source -> Landing Page -> Session interactive drilldown table */}
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
                      Channel Drilldown (click a channel or source to drill down)
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveView('traffic_acquisition')}
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Open full drilldown
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                          <th className="py-3 px-5 font-medium">Channel</th>
                          <th className="py-3 px-4 font-medium">Source / Medium</th>
                          <th className="py-3 px-4 font-medium text-right">Sessions</th>
                          <th className="py-3 px-4 font-medium text-right">Engaged</th>
                          <th className="py-3 px-4 font-medium text-right">Leads</th>
                          <th className="py-3 px-5 font-medium text-right">Conv. rate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {filteredTrafficRows.map((row) => (
                          <tr
                            key={`${row.channel}-${row.source}-${row.medium}-${row.campaign}`}
                            className="hover:bg-neutral-50 dark:hover:bg-neutral-900/40"
                          >
                            <td className="py-3 px-5 font-medium">
                              <button
                                type="button"
                                onClick={() => {
                                  setDrillChannel(row.channel);
                                  setDrillSource(null);
                                  setActiveView('traffic_acquisition');
                                }}
                                className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer font-semibold"
                              >
                                {row.channel}
                              </button>
                            </td>
                            <td className="py-3 px-4 font-mono">
                              <button
                                type="button"
                                onClick={() => {
                                  setDrillChannel(row.channel);
                                  setDrillSource(`${row.source} / ${row.medium}`);
                                  setActiveView('traffic_acquisition');
                                }}
                                className="text-neutral-700 dark:text-neutral-300 hover:underline cursor-pointer"
                              >
                                {row.source} / {row.medium}
                              </button>
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{row.sessions}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{row.engagedSessions}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">{row.leads}</td>
                            <td className="py-3 px-5 text-right font-mono tabular-nums">{formatRate(row.conversionRate)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ))}

          {/* TRAFFIC & CHANNEL DRILLDOWN (Channel -> Source -> Landing Page -> Session) */}
          {activeView === 'traffic_acquisition' &&
            (!lead || lead.trafficAcquisition.length === 0 ? (
              renderEmptyState('No session traffic recorded yet.')
            ) : (
              <div className="space-y-6">
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold">
                      1. Channels &amp; Sources {drillChannel ? `(${drillChannel})` : ''}
                    </h2>
                    <span className="text-xs text-neutral-500">Click row to filter landing pages &amp; sessions</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                          <th className="py-3 px-5 font-medium">Channel</th>
                          <th className="py-3 px-4 font-medium">Source / Medium</th>
                          <th className="py-3 px-4 font-medium text-right">Sessions</th>
                          <th className="py-3 px-4 font-medium text-right">Engaged</th>
                          <th className="py-3 px-4 font-medium text-right">Avg dwell</th>
                          <th className="py-3 px-5 font-medium text-right">Leads</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {filteredTrafficRows.map((row) => (
                          <tr
                            key={`${row.channel}-${row.source}-${row.medium}-${row.campaign}`}
                            onClick={() => {
                              setDrillChannel(row.channel);
                              setDrillSource(`${row.source} / ${row.medium}`);
                            }}
                            className="hover:bg-blue-50/50 dark:hover:bg-blue-950/20 cursor-pointer"
                          >
                            <td className="py-3 px-5 font-medium text-blue-600 dark:text-blue-400">{row.channel}</td>
                            <td className="py-3 px-4 font-mono">{row.source} / {row.medium}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{row.sessions}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{row.engagedSessions}</td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">{formatDuration(row.avgBrowseMs)}</td>
                            <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold">{row.leads}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800">
                    <h2 className="font-display text-sm font-semibold">
                      2. Landing Pages (click URL to filter sessions)
                    </h2>
                  </div>
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {lead.landingPages.map((p) => (
                      <button
                        key={p.url}
                        type="button"
                        onClick={() => setDrillLandingUrl((cur) => (cur === p.url ? null : p.url))}
                        className={`w-full px-5 py-3 flex items-center justify-between gap-3 text-xs text-left cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-900/40 ${
                          drillLandingUrl === p.url ? 'bg-blue-50/60 dark:bg-blue-950/30' : ''
                        }`}
                      >
                        <span className="font-mono text-blue-600 dark:text-blue-400 truncate">{p.url}</span>
                        <span className="font-mono tabular-nums text-neutral-500 shrink-0">
                          {p.sessions} sessions · {p.avgScrollPercent}% scroll · {p.leads} leads
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold">
                      3. Matching Sessions ({filteredSessions.length})
                    </h2>
                  </div>
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800 max-h-64 overflow-y-auto">
                    {filteredSessions.slice(0, 60).map((s) => (
                      <div key={s.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-medium text-neutral-900 dark:text-neutral-100">{s.name}</div>
                          <div className="font-mono text-neutral-500 truncate">{s.url}</div>
                        </div>
                        <span className="font-mono tabular-nums text-neutral-500 shrink-0">
                          {formatDuration(s.totalBrowseMs)} · {s.scrollPercent}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ))}

          {/* AUDIENCES */}
          {activeView === 'audiences' &&
            (!lead || lead.overview.totalUsers === 0 ? (
              renderEmptyState('No audience segments yet.')
            ) : (
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                        <th className="py-3.5 px-5 font-medium">Audience name</th>
                        <th className="py-3.5 px-4 font-medium text-right">Users</th>
                        <th className="py-3.5 px-4 font-medium text-right">Engaged</th>
                        <th className="py-3.5 px-4 font-medium text-right">Avg dwell</th>
                        <th className="py-3.5 px-5 font-medium text-right">Leads</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {lead.audiences
                        .filter((a) => !q || a.name.toLowerCase().includes(q))
                        .map((aud) => (
                          <tr key={aud.id}>
                            <td className="py-3.5 px-5">
                              <div className="font-medium text-neutral-900 dark:text-neutral-100">{aud.name}</div>
                              <div className="text-neutral-500 mt-0.5">{aud.description}</div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums">{aud.users}</td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums">{aud.engagedSessions}</td>
                            <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatDuration(aud.avgBrowseMs)}</td>
                            <td className="py-3.5 px-5 text-right font-mono tabular-nums font-semibold">{aud.leads}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

          {/* USER ACQUISITION */}
          {activeView === 'user_acquisition' &&
            (!lead || lead.userAcquisition.length === 0 ? (
              renderEmptyState('No user acquisition data yet.')
            ) : (
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                        <th className="py-3.5 px-5 font-medium">First user channel</th>
                        <th className="py-3.5 px-4 font-medium">Source / Medium</th>
                        <th className="py-3.5 px-4 font-medium text-right">Users</th>
                        <th className="py-3.5 px-4 font-medium text-right">Engaged</th>
                        <th className="py-3.5 px-5 font-medium text-right">Leads</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {lead.userAcquisition.map((row) => (
                        <tr key={`${row.channel}-${row.source}-${row.medium}-${row.campaign}`}>
                          <td className="py-3.5 px-5 font-medium">{row.channel}</td>
                          <td className="py-3.5 px-4 font-mono">{row.source} / {row.medium}</td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">{row.users}</td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">{row.engagedSessions}</td>
                          <td className="py-3.5 px-5 text-right font-mono tabular-nums font-semibold">{row.leads}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

          {/* LEAD ACQUISITION */}
          {activeView === 'lead_acquisition' &&
            (!lead || lead.overview.totalUsers === 0 ? (
              renderEmptyState('No lead funnel activity recorded yet.')
            ) : (
              <div className="space-y-6">
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-neutral-200 dark:divide-neutral-800">
                  {lead.leadAcquisition.stages.map((st) => (
                    <div key={st.stage} className="p-4">
                      <div className="text-[11px] text-neutral-500 truncate">{st.label}</div>
                      <div className="font-display text-2xl font-semibold tabular-nums mt-1">{st.count}</div>
                      <div className="text-[11px] font-mono text-neutral-400 mt-0.5">{formatRate(st.rateFromUsers)}</div>
                    </div>
                  ))}
                </div>
                {onRecordLeadEvent && activeSessions.length > 0 && (
                  <form
                    onSubmit={handleLogLeadEvent}
                    className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
                  >
                    <select
                      value={effectiveSessionId}
                      onChange={(e) => setSelectedSessionId(e.target.value)}
                      className="flex-1 min-h-[38px] px-3 text-xs text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                    >
                      {activeSessions.slice(0, 100).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.channel || 'Direct'})
                        </option>
                      ))}
                    </select>
                    <select
                      value={eventActionType}
                      onChange={(e) => setEventActionType(e.target.value as LeadEventType)}
                      className="sm:w-48 min-h-[38px] px-3 text-xs text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                    >
                      <option value="cta_click">cta_click</option>
                      <option value="form_start">form_start</option>
                      <option value="generate_lead">generate_lead</option>
                      <option value="qualify_lead">qualify_lead</option>
                      <option value="disqualify_lead">disqualify_lead</option>
                    </select>
                    <input
                      type="text"
                      value={eventReason}
                      onChange={(e) => setEventReason(e.target.value)}
                      placeholder="Note / reason"
                      className="sm:w-48 min-h-[38px] px-3 text-xs text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
                    />
                    <button
                      type="submit"
                      disabled={submittingEvent}
                      className="min-h-[38px] px-4 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-xl cursor-pointer"
                    >
                      {submittingEvent ? 'Saving…' : 'Record event'}
                    </button>
                  </form>
                )}
              </div>
            ))}

          {/* LEADS ACQUIRED */}
          {activeView === 'leads_acquired' &&
            (!lead || lead.leadsAcquired.total === 0 ? (
              renderEmptyState('No leads acquired yet.')
            ) : (
              <div className="space-y-4">
                {onAutoQualifyLeads && (
                  <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl px-5 py-4 flex items-center justify-between gap-3">
                    <span className="text-xs text-neutral-600 dark:text-neutral-300">
                      Auto-qualify leads with 10s+ dwell, 30%+ scroll, or captured contact info.
                    </span>
                    <button
                      type="button"
                      onClick={handleAutoQualify}
                      disabled={autoQualifying || lead.leadsAcquired.awaitingQualification === 0}
                      className="min-h-[38px] px-4 text-xs font-medium bg-blue-600 text-white rounded-xl disabled:opacity-45 cursor-pointer"
                    >
                      {autoQualifying ? 'Evaluating…' : 'Auto-qualify'}
                    </button>
                  </div>
                )}
                <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                          <th className="py-3 px-5 font-medium">Lead / Device</th>
                          <th className="py-3 px-4 font-medium">Channel</th>
                          <th className="py-3 px-4 font-medium text-right">Score</th>
                          <th className="py-3 px-5 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                        {lead.leadsAcquired.items.map((item) => (
                          <tr key={item.deviceId}>
                            <td className="py-3 px-5 font-medium">{item.contact?.name || item.deviceName}</td>
                            <td className="py-3 px-4">{item.channel}</td>
                            <td className="py-3 px-4 text-right font-mono">{item.engagementScore}/100</td>
                            <td className="py-3 px-5 text-right space-x-2">
                              {onRecordLeadEvent && item.stage !== 'qualified' && (
                                <button
                                  type="button"
                                  disabled={triagingId === item.deviceId}
                                  onClick={() => void handleTriageLead(item.deviceId, 'qualify')}
                                  className="px-2.5 py-1 text-xs rounded border border-emerald-300 text-emerald-700 cursor-pointer"
                                >
                                  Qualify
                                </button>
                              )}
                              {onRecordLeadEvent && (
                                <button
                                  type="button"
                                  disabled={triagingId === item.deviceId}
                                  onClick={() => void handleTriageLead(item.deviceId, 'disqualify')}
                                  className="px-2.5 py-1 text-xs rounded border border-neutral-300 text-neutral-600 cursor-pointer"
                                >
                                  Disqualify
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ))}

          {/* QUALIFIED LEADS */}
          {activeView === 'qualified_leads' &&
            (!lead || lead.qualifiedLeads.total === 0 ? (
              renderEmptyState('No qualified leads yet.')
            ) : (
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                        <th className="py-3 px-5 font-medium">Lead / Device</th>
                        <th className="py-3 px-4 font-medium">Channel</th>
                        <th className="py-3 px-4 font-medium">Conversion URL</th>
                        <th className="py-3 px-5 font-medium text-right">Score</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {lead.qualifiedLeads.items.map((item) => (
                        <tr key={item.deviceId}>
                          <td className="py-3 px-5 font-medium">{item.contact?.name || item.deviceName}</td>
                          <td className="py-3 px-4">{item.channel}</td>
                          <td className="py-3 px-4 font-mono truncate max-w-xs">{item.conversionUrl}</td>
                          <td className="py-3 px-5 text-right font-mono font-semibold text-emerald-600">
                            {item.engagementScore}/100
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

          {/* LANDING PAGE */}
          {activeView === 'landing_page' &&
            (!lead || lead.landingPages.length === 0 ? (
              renderEmptyState('No landing page entries recorded yet.')
            ) : (
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500">
                        <th className="py-3.5 px-5 font-medium">Landing page</th>
                        <th className="py-3.5 px-4 font-medium text-right">Sessions</th>
                        <th className="py-3.5 px-4 font-medium text-right">Avg dwell</th>
                        <th className="py-3.5 px-4 font-medium text-right">Avg scroll</th>
                        <th className="py-3.5 px-4 font-medium text-right">Bounce rate</th>
                        <th className="py-3.5 px-5 font-medium text-right">Leads</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                      {lead.landingPages.map((page) => (
                        <tr key={page.url}>
                          <td className="py-3.5 px-5 font-mono truncate max-w-xs">{page.url}</td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">{page.sessions}</td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatDuration(page.avgBrowseMs)}</td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">{page.avgScrollPercent}%</td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums">{formatRate(page.bounceRate)}</td>
                          <td className="py-3.5 px-5 text-right font-mono tabular-nums font-semibold">{page.leads}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}

          {/* COHORT RETENTION HEATMAP */}
          {activeView === 'cohorts' &&
            (!lead || lead.cohorts.length === 0 ? (
              renderEmptyState('No acquisition cohorts yet.')
            ) : (
              <CohortHeatmapGrid cohorts={lead.cohorts} />
            ))}

          {/* DISQUALIFICATION AND LOSS */}
          {activeView === 'disqualification_loss' &&
            (!lead || lead.overview.totalUsers === 0 ? (
              renderEmptyState('No lead loss events recorded yet.')
            ) : (
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold">Loss &amp; Disqualification Reasons</h2>
                  <span className="text-xs font-mono text-neutral-500">
                    {lead.disqualificationAndLoss.totalLostOrDisqualified} affected ({formatRate(lead.disqualificationAndLoss.lossRate)})
                  </span>
                </div>
                {lead.disqualificationAndLoss.reasons.length === 0 ? (
                  <div className="p-8 text-center text-xs text-neutral-500">No disqualified or bounced sessions detected right now.</div>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {lead.disqualificationAndLoss.reasons.map((r) => (
                      <div key={`${r.category}-${r.reason}`} className="px-5 py-3 flex items-center justify-between text-xs">
                        <div>
                          <div className="font-medium">{r.reason}</div>
                          <div className="text-neutral-500">{r.category.replace(/_/g, ' ')} · Top: {r.topChannel}</div>
                        </div>
                        <span className="font-mono font-semibold tabular-nums">{r.count} ({formatRate(r.sharePercent)})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}

          {/* SAVED VIEWS & SCHEDULED REPORTS */}
          {activeView === 'saved_reports' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Bookmark className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                  <h2 className="font-display text-sm font-semibold">Saved Views</h2>
                </div>
                <form onSubmit={(e) => void handleSaveCurrentView(e)} className="flex gap-2">
                  <input
                    type="text"
                    value={newViewName}
                    onChange={(e) => setNewViewName(e.target.value)}
                    placeholder="View name (e.g. Organic Search 24h)"
                    className="flex-1 min-w-0 h-9 px-3 text-xs text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Save view</span>
                  </button>
                </form>

                {savedViews.length === 0 ? (
                  <p className="text-xs text-neutral-500">No saved views yet.</p>
                ) : (
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800">
                    {savedViews.map((v) => (
                      <div key={v.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveView((v.activeReport as AnalyticsReportView) || 'overview');
                            setDateRange((v.dateRange as DateRangeOption) || '24h');
                            if (v.filterChannel) setDrillChannel(v.filterChannel);
                          }}
                          className="text-left hover:underline font-medium text-blue-600 dark:text-blue-400 cursor-pointer"
                        >
                          {v.name} · {v.dateRange}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteView(v.id)}
                          aria-label={`Delete view ${v.name}`}
                          className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-violet-600 dark:text-violet-400" />
                  <h2 className="font-display text-sm font-semibold">Scheduled Reports</h2>
                </div>
                <form onSubmit={(e) => void handleAddScheduledReport(e)} className="space-y-2.5 text-xs">
                  <input
                    type="text"
                    value={newSchedName}
                    onChange={(e) => setNewSchedName(e.target.value)}
                    placeholder="Report title (e.g. Daily Lead Funnel Export)"
                    className="w-full h-9 px-3 text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={newSchedCadence}
                      onChange={(e) => setNewSchedCadence(e.target.value as 'daily' | 'weekly' | 'monthly')}
                      className="h-9 px-2 text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                    </select>
                    <select
                      value={newSchedFormat}
                      onChange={(e) => setNewSchedFormat(e.target.value as 'csv' | 'json')}
                      className="h-9 px-2 text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
                    >
                      <option value="csv">CSV</option>
                      <option value="json">JSON</option>
                    </select>
                    <input
                      type="text"
                      value={newSchedDest}
                      onChange={(e) => setNewSchedDest(e.target.value)}
                      placeholder="Destination"
                      className="h-9 px-2.5 text-neutral-900 dark:text-neutral-100 bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="h-9 px-4 font-medium bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 rounded-lg cursor-pointer"
                  >
                    Create schedule
                  </button>
                </form>

                {scheduledReports.length > 0 && (
                  <div className="divide-y divide-neutral-200 dark:divide-neutral-800 pt-2">
                    {scheduledReports.map((rep) => (
                      <div key={rep.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-medium text-neutral-900 dark:text-neutral-100">{rep.name}</div>
                          <div className="font-mono text-neutral-500 text-[11px]">
                            {rep.cadence} · {rep.format.toUpperCase()} → {rep.destination}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSchedule(rep.id)}
                          aria-label={`Delete schedule ${rep.name}`}
                          className="p-1 text-neutral-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
