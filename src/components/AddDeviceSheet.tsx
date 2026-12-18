import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type {
  DeviceKind,
  DeviceModel,
  DevicePlatform,
  TrafficAttributionInput,
} from '../types.ts';
import { TRAFFIC_SOURCE_PRESETS } from '../lib/leadAnalytics.ts';
import { looksLikeUrlOrDomain } from '../lib/urlInput.ts';
import { useDialogA11y } from '../lib/focusTrap.ts';

interface AddDeviceSheetProps {
  isOpen: boolean;
  models: DeviceModel[];
  defaultUrl: string;
  onClose: () => void;
  onAdd: (payload: {
    platform: DevicePlatform;
    model: string;
    kind: DeviceKind;
    url: string;
    count?: number;
    mixModels?: boolean;
    wdaBase?: string;
    adbBridge?: string;
    attribution?: TrafficAttributionInput;
    autoBrowse?: boolean;
    startOnHome?: boolean;
    group?: string;
  }) => Promise<void>;
}

export const AddDeviceSheet: React.FC<AddDeviceSheetProps> = ({
  isOpen,
  models,
  defaultUrl,
  onClose,
  onAdd,
}) => {
  const [platform, setPlatform] = useState<DevicePlatform>('ios');
  const [kind, setKind] = useState<DeviceKind>('emulated');
  const [model, setModel] = useState<string>('iPhone 15');
  const [url, setUrl] = useState<string>(defaultUrl);
  const [countText, setCountText] = useState<string>('1');
  const [mixModels, setMixModels] = useState<boolean>(true);
  const [wdaBase, setWdaBase] = useState<string>('http://127.0.0.1:8100');
  const [adbBridge, setAdbBridge] = useState<string>('http://127.0.0.1:5037');
  const [trafficPreset, setTrafficPreset] = useState<string>('direct');
  const [campaign, setCampaign] = useState<string>('');
  const [groupName, setGroupName] = useState<string>('');
  const [autoBrowse, setAutoBrowse] = useState<boolean>(false);
  const [startOnHome, setStartOnHome] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const prevOpenRef = useRef(false);
  const prevPlatformRef = useRef<DevicePlatform>(platform);

  useDialogA11y(isOpen, panelRef, onClose);

  const parsedCount = useMemo(() => {
    const n = parseInt(countText, 10);
    return Number.isFinite(n) ? Math.max(1, Math.min(100_000, n)) : 1;
  }, [countText]);

  const platformModels = useMemo(
    () => models.filter((m) => m.platform === platform),
    [models, platform]
  );

  const groupedModels = useMemo(() => {
    const groups = new Map<string, DeviceModel[]>();
    for (const m of platformModels) {
      const majorMatch = m.osVersion?.match(/^(iOS|Android)\s+\d+/i);
      const groupLabel = majorMatch ? majorMatch[0] : m.osVersion || 'Other';
      const existing = groups.get(groupLabel);
      if (existing) {
        existing.push(m);
      } else {
        groups.set(groupLabel, [m]);
      }
    }
    return Array.from(groups.entries());
  }, [platformModels]);

  useEffect(() => {
    const justOpened = isOpen && !prevOpenRef.current;
    prevOpenRef.current = isOpen;
    if (justOpened) {
      setUrl(defaultUrl);
      const isNameQuery = Boolean(defaultUrl.trim()) && !looksLikeUrlOrDomain(defaultUrl);
      setAutoBrowse(isNameQuery);
      setStartOnHome(!isNameQuery && (!defaultUrl.trim() || defaultUrl.trim() === 'https://example.com'));
      setError(null);
    }
  }, [isOpen, defaultUrl]);

  useEffect(() => {
    const platformChanged = prevPlatformRef.current !== platform;
    prevPlatformRef.current = platform;
    const stillValid = platformModels.some((m) => m.model === model);
    if (!platformChanged && stillValid) {
      return;
    }
    const preferred = platform === 'ios' ? 'iPhone 15' : 'Pixel 8';
    if (platformModels.some((m) => m.model === preferred)) {
      setModel(preferred);
    } else if (platformModels.length > 0) {
      setModel(platformModels[0].model);
    }
  }, [platform, platformModels, model]);

  if (!isOpen) return null;

  const selectedSpec = platformModels.find((m) => m.model === model);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const safeCount = kind === 'emulated' ? parsedCount : 1;
    const selectedPreset = TRAFFIC_SOURCE_PRESETS.find((p) => p.id === trafficPreset);
    const attribution: TrafficAttributionInput | undefined =
      selectedPreset && selectedPreset.id !== 'direct'
        ? {
            preset: selectedPreset.id,
            ...(campaign.trim() ? { campaign: campaign.trim() } : {}),
          }
        : undefined;
    try {
      await onAdd({
        platform,
        model,
        kind,
        url: url.trim() || 'https://example.com',
        count: safeCount,
        mixModels: safeCount > 1 ? mixModels : false,
        wdaBase: wdaBase.trim(),
        adbBridge: adbBridge.trim(),
        ...(attribution ? { attribution } : {}),
        autoBrowse: kind === 'emulated' ? autoBrowse : false,
        startOnHome: kind === 'emulated' && !autoBrowse ? startOnHome : false,
        ...(groupName.trim() ? { group: groupName.trim() } : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to launch device.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-device-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="w-full sm:max-w-md max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#131720] border-t sm:border border-neutral-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-2xl p-6 shadow-xl"
      >
        {/* Mobile sheet drag handle */}
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1.5 bg-neutral-300 dark:bg-neutral-700 rounded-full mx-auto -mt-2 mb-4"
        />

        <div className="flex items-center justify-between gap-4 mb-5">
          <h2
            id="add-device-title"
            className="font-display text-lg font-semibold text-neutral-900 dark:text-neutral-50"
          >
            Add device
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {/* Platform segmented selector */}
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Platform
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl">
              {(['ios', 'android'] as DevicePlatform[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={`min-h-[40px] text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                    platform === p
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {p === 'ios' ? 'iPhone / iOS' : 'Android'}
                </button>
              ))}
            </div>
          </div>

          {/* Model select */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="device-model-select"
                className="text-xs font-medium text-neutral-600 dark:text-neutral-400"
              >
                Model &amp; OS version
              </label>
              {selectedSpec && (
                <span className="text-xs font-mono tabular-nums text-neutral-400 dark:text-neutral-500">
                  {selectedSpec.osVersion ? `${selectedSpec.osVersion} · ` : ''}
                  {Math.round(selectedSpec.screen.width / selectedSpec.screen.scale)}×
                  {Math.round(selectedSpec.screen.height / selectedSpec.screen.scale)} ·{' '}
                  {selectedSpec.screen.scale}x
                </span>
              )}
            </div>
            <select
              id="device-model-select"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full min-h-[44px] px-3 text-sm bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
            >
              {groupedModels.map(([groupLabel, items]) => (
                <optgroup key={groupLabel} label={groupLabel}>
                  {items.map((m) => (
                    <option key={m.model} value={m.model}>
                      {m.osVersion ? `${m.model} (${m.osVersion})` : m.model}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Kind segmented selector */}
          <div>
            <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
              Environment
            </label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl">
              {(['emulated', 'real'] as DeviceKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKind(k)}
                  className={`min-h-[40px] text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                    kind === k
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {k === 'emulated' ? 'Emulated' : 'Real device'}
                </button>
              ))}
            </div>
          </div>

          {kind === 'real' && platform === 'ios' && (
            <div>
              <label
                htmlFor="wda-base-input"
                className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
              >
                WebDriverAgent / Appium URL
              </label>
              <input
                id="wda-base-input"
                type="text"
                value={wdaBase}
                onChange={(e) => setWdaBase(e.target.value)}
                placeholder="http://127.0.0.1:8100"
                className="w-full min-h-[44px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
              />
            </div>
          )}

          {kind === 'real' && platform === 'android' && (
            <div>
              <label
                htmlFor="adb-bridge-input"
                className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
              >
                Local ADB Bridge URL
              </label>
              <input
                id="adb-bridge-input"
                type="text"
                value={adbBridge}
                onChange={(e) => setAdbBridge(e.target.value)}
                placeholder="http://127.0.0.1:5037"
                className="w-full min-h-[44px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
              />
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
                Uses your local or tunneled PhoneFarm ADB bridge (default <span className="font-mono">http://127.0.0.1:5037</span>).{' '}
                <button
                  type="button"
                  onClick={() => setKind('emulated')}
                  className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                >
                  Switch to Emulated
                </button>{' '}
                if no physical device is attached.
              </p>
            </div>
          )}

          {kind === 'emulated' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="device-count-input"
                  className="text-xs font-medium text-neutral-600 dark:text-neutral-400"
                >
                  Devices to launch
                </label>
                <span className="text-[11px] font-mono text-neutral-400 dark:text-neutral-500">
                  1 – 100,000
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <input
                  id="device-count-input"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={countText}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, '');
                    setCountText(digits);
                  }}
                  onBlur={() => {
                    setCountText(String(parsedCount));
                  }}
                  className="w-28 min-h-[38px] px-2.5 text-sm font-mono tabular-nums bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
                />
                {[1, 25, 100, 1000, 10_000, 50_000].map((presetQty) => (
                  <button
                    key={presetQty}
                    type="button"
                    onClick={() => setCountText(String(presetQty))}
                    className={`min-h-[36px] px-2.5 text-xs font-mono tabular-nums rounded-lg border transition-colors cursor-pointer ${
                      parsedCount === presetQty
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-neutral-50 dark:bg-[#0b0e14] border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                    }`}
                  >
                    {presetQty.toLocaleString()}
                  </button>
                ))}
              </div>
              {parsedCount > 1 && (
                <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 pt-0.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={mixModels}
                    onChange={(e) => setMixModels(e.target.checked)}
                    className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600 focus:ring-blue-600"
                  />
                  <span>Mix {platform === 'ios' ? 'iPhone' : 'Android'} models across batch</span>
                </label>
              )}
              <div>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Optional fleet group (e.g. QA Batch)"
                  aria-label="Fleet group"
                  className="w-full min-h-[36px] px-2.5 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
                />
              </div>
            </div>
          )}

          {/* Initial screen & URL */}
          <div className="space-y-2">
            {kind === 'emulated' && (
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Start on
                </label>
                <div className="grid grid-cols-2 gap-1.5 p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setStartOnHome(true);
                      setAutoBrowse(false);
                    }}
                    className={`min-h-[36px] text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      startOnHome && !autoBrowse
                        ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                    }`}
                  >
                    OS Home Screen
                  </button>
                  <button
                    type="button"
                    onClick={() => setStartOnHome(false)}
                    className={`min-h-[36px] text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                      !startOnHome || autoBrowse
                        ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                        : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                    }`}
                  >
                    Browser URL
                  </button>
                </div>
              </div>
            )}
            <div>
              <label
                htmlFor="initial-url-input"
                className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
              >
                Initial URL or website name
              </label>
              <input
                id="initial-url-input"
                type="text"
                value={url}
                onChange={(e) => {
                  const next = e.target.value;
                  setUrl(next);
                  if (next.trim() && next.trim() !== 'https://example.com') {
                    setStartOnHome(false);
                  }
                  if (next.trim() && !looksLikeUrlOrDomain(next)) {
                    setAutoBrowse(true);
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text')?.trim();
                  if (!pasted) return;
                  e.preventDefault();
                  setUrl(pasted);
                  setStartOnHome(false);
                  setAutoBrowse(true);
                }}
                placeholder="https://example.com or website name (e.g. Stripe, BBC News)"
                className="w-full min-h-[44px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
              />
            </div>
            {kind === 'emulated' && (
              <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoBrowse}
                  onChange={(e) => {
                    setAutoBrowse(e.target.checked);
                    if (e.target.checked) setStartOnHome(false);
                  }}
                  className="rounded border-neutral-300 dark:border-neutral-700 text-blue-600 focus:ring-blue-600"
                />
                <span>Start auto-browsing automatically after launch</span>
              </label>
            )}
          </div>

          {/* Traffic attribution & UTM */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="traffic-source-select"
                className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
              >
                Traffic source
              </label>
              <select
                id="traffic-source-select"
                value={trafficPreset}
                onChange={(e) => {
                  const next = e.target.value;
                  setTrafficPreset(next);
                  const found = TRAFFIC_SOURCE_PRESETS.find((p) => p.id === next);
                  setCampaign(found?.campaign || '');
                }}
                className="w-full min-h-[40px] px-3 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
              >
                {TRAFFIC_SOURCE_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="utm-campaign-input"
                className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
              >
                Campaign (optional)
              </label>
              <input
                id="utm-campaign-input"
                type="text"
                value={campaign}
                onChange={(e) => setCampaign(e.target.value)}
                disabled={trafficPreset === 'direct'}
                placeholder={trafficPreset === 'direct' ? 'Auto from URL UTMs' : 'utm_campaign'}
                className="w-full min-h-[40px] px-3 text-xs font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 disabled:opacity-50 focus:outline-none focus:border-blue-600"
              />
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300"
            >
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] px-5 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
            >
              {submitting
                ? url.trim() && !looksLikeUrlOrDomain(url)
                  ? 'Searching & launching…'
                  : 'Launching…'
                : kind === 'emulated' && parsedCount > 1
                  ? `Launch ${parsedCount.toLocaleString()} phones`
                  : 'Launch phone'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
