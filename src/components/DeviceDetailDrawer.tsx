import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BatteryCharging,
  Clock,
  Globe,
  Pin,
  Radio,
  Save,
  Tag,
  Wifi,
  X,
} from 'lucide-react';
import type { ActiveBrowserSummary, ConnectionState, DeviceSession } from '../types.ts';
import { deriveConnectionState } from '../lib/deviceIdentity.ts';
import { formatDuration } from '../lib/format.ts';
import { useDialogA11y } from '../lib/focusTrap.ts';

interface DeviceDetailDrawerProps {
  device: DeviceSession | null;
  liveSummary?: ActiveBrowserSummary;
  onClose: () => void;
  onPatchDevice: (id: string, patch: Partial<DeviceSession>) => Promise<void>;
}

const STATE_BADGE_MAP: Record<ConnectionState, { label: string; dot: string; tone: string }> = {
  online: {
    label: 'Online',
    dot: 'bg-emerald-500',
    tone: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900',
  },
  connecting: {
    label: 'Connecting',
    dot: 'bg-amber-500 animate-pulse',
    tone: 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900',
  },
  idle: {
    label: 'Idle',
    dot: 'bg-neutral-400',
    tone: 'text-neutral-700 dark:text-neutral-300 bg-neutral-100 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700',
  },
  reconnecting: {
    label: 'Reconnecting',
    dot: 'bg-orange-500 animate-pulse',
    tone: 'text-orange-700 dark:text-orange-300 bg-orange-50 dark:bg-orange-950/40 border-orange-200 dark:border-orange-900',
  },
  offline: {
    label: 'Offline',
    dot: 'bg-red-500',
    tone: 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900',
  },
};

export const DeviceDetailDrawer: React.FC<DeviceDetailDrawerProps> = ({
  device,
  liveSummary,
  onClose,
  onPatchDevice,
}) => {
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const [groupInput, setGroupInput] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [saving, setSaving] = useState(false);

  useDialogA11y(Boolean(device), drawerRef, onClose);

  useEffect(() => {
    if (!device) return;
    setGroupInput(device.group || '');
    setTagsInput((device.tags || []).join(', '));
  }, [device]);

  if (!device) return null;

  const connState = liveSummary?.connectionState || deriveConnectionState(device);
  const badge = STATE_BADGE_MAP[connState] || STATE_BADGE_MAP.online;
  const battery = liveSummary?.batteryPercent ?? device.batteryPercent ?? 88;
  const network = liveSummary?.networkType ?? device.networkType ?? '5G';
  const uptimeMs = Math.max(0, Date.now() - device.createdAt);
  const activityEvents = device.activityLog || [];
  const errors = device.errorLog || [];
  const isSimulated = device.isSimulated || device.kind === 'emulated';

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedTags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 10);
      await onPatchDevice(device.id, {
        group: groupInput.trim(),
        tags: parsedTags,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        ref={drawerRef}
        className="w-full max-w-md h-full bg-white dark:bg-[#131720] border-l border-neutral-200 dark:border-neutral-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Top Header */}
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2
                id="device-drawer-title"
                className="font-display text-base font-semibold text-neutral-900 dark:text-neutral-50 truncate"
              >
                {device.name}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono rounded-md border ${badge.tone}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${badge.dot}`} />
                {badge.label}
              </span>
              <span
                className={`px-2 py-0.5 text-[11px] font-mono rounded-md border ${
                  isSimulated
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {isSimulated ? 'Simulated' : 'Live Bridge'}
              </span>
            </div>
            <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate mt-1">
              {device.id}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void onPatchDevice(device.id, { pinned: !device.pinned })}
              aria-label={device.pinned ? 'Unpin device' : 'Pin device'}
              className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border cursor-pointer ${
                device.pinned
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-neutral-200 dark:border-neutral-800 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Pin className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close device details"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Identity & Telemetry Specs */}
          <section aria-label="Device identity and telemetry" className="space-y-2.5">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Identity &amp; Telemetry
            </h3>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800">
                <div className="text-[10px] font-mono text-neutral-400">Locale / Timezone</div>
                <div className="font-mono text-neutral-800 dark:text-neutral-200 mt-0.5 truncate">
                  {device.locale || 'en-US'} · {device.timezone || 'America/New_York'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800">
                <div className="text-[10px] font-mono text-neutral-400">Proxy Region / Carrier</div>
                <div className="font-mono text-neutral-800 dark:text-neutral-200 mt-0.5 truncate">
                  {device.proxyRegion || 'US-East'} · {device.carrier || 'T-Mobile'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                <BatteryCharging className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <div className="text-[10px] font-mono text-neutral-400">Battery</div>
                  <div className="font-mono text-neutral-800 dark:text-neutral-200">{battery}%</div>
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 flex items-center gap-2">
                <Wifi className="w-4 h-4 text-blue-500 shrink-0" />
                <div>
                  <div className="text-[10px] font-mono text-neutral-400">Network / Uptime</div>
                  <div className="font-mono text-neutral-800 dark:text-neutral-200">
                    {network} · {formatDuration(uptimeMs)}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 space-y-1.5 text-xs">
              <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400">
                <span className="inline-flex items-center gap-1">
                  <Radio className="w-3 h-3" /> Last action
                </span>
                <span>{device.osVersion || device.platform}</span>
              </div>
              <div className="text-neutral-800 dark:text-neutral-200 font-medium break-words">
                {liveSummary?.lastAction || device.lastAction || `Viewing ${device.current_url}`}
              </div>
              <div className="pt-1 border-t border-neutral-200 dark:border-neutral-800 text-[10px] font-mono text-neutral-400 break-all">
                UA: {device.userAgent || 'Default mobile Chromium/WebKit'}
              </div>
            </div>
          </section>

          {/* Groups & Tags Form */}
          <form
            onSubmit={handleSaveMeta}
            className="p-3.5 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 inline-flex items-center gap-1.5">
                <Tag className="w-3 h-3" /> Group &amp; Tags
              </h3>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[30px] px-2.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3 h-3" />
                <span>{saving ? 'Saving…' : 'Save'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <input
                type="text"
                value={groupInput}
                onChange={(e) => setGroupInput(e.target.value)}
                placeholder="Group name (e.g. Demo Fleet, Checkout QA)"
                aria-label="Device group"
                className="w-full min-h-[36px] px-2.5 text-xs bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
              />
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Comma-separated tags (e.g. ios, smoke, us-east)"
                aria-label="Device tags"
                className="w-full min-h-[36px] px-2.5 text-xs font-mono bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
              />
            </div>
          </form>

          {/* Per-Device Activity Timeline */}
          <section aria-label="Per-device activity timeline" className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 inline-flex items-center gap-1.5">
                <Activity className="w-3 h-3" /> Activity Timeline ({activityEvents.length})
              </h3>
              <span className="text-[11px] font-mono text-neutral-400 inline-flex items-center gap-1">
                <Globe className="w-3 h-3" /> {device.interactions} inputs
              </span>
            </div>

            {activityEvents.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 text-center">
                No per-device events logged yet. Interactions, scrolls, scrapes, and navigations will appear here.
              </div>
            ) : (
              <ol className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {activityEvents.map((ev) => (
                  <li
                    key={ev.id}
                    className="p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0b0e14] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-neutral-400">
                      <span className="uppercase text-blue-600 dark:text-blue-400">
                        [{ev.source}] {ev.type}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" />
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="text-neutral-800 dark:text-neutral-200 break-words">
                      {ev.message}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>

          {/* Error Log */}
          <section aria-label="Device error log" className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400 inline-flex items-center gap-1.5">
              <AlertCircle className="w-3 h-3" /> Error Log ({errors.length})
            </h3>
            {errors.length === 0 ? (
              <div className="p-3 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
                Zero device errors recorded in this session.
              </div>
            ) : (
              <ul className="space-y-2">
                {errors.map((err) => (
                  <li
                    key={err.id}
                    className="p-2.5 rounded-xl bg-red-50/70 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono opacity-80">
                      <span>{err.source}</span>
                      <span>{new Date(err.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <div>{err.message}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
