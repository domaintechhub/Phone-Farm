import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Grid,
  Home,
  Lock,
  Mic,
  RotateCw,
  Search,
  Share,
  Sun,
  Wifi,
} from 'lucide-react';
import type { BrowserStatus, DeviceSession, LoadMode } from '../types.ts';
import {
  AppIconSvg,
  GALAXY_DOCK_APPS,
  GALAXY_HOME_APPS,
  IOS_DOCK_APPS,
  IOS_HOME_APPS,
  PIXEL_DOCK_APPS,
  PIXEL_HOME_APPS,
  type MobileAppDefinition,
} from './AppIcons.tsx';

export type DeviceBrandStyle = 'ios' | 'pixel' | 'galaxy';
export type DeviceOsScreen = 'home' | 'browser' | 'settings';

export function getDeviceBrandStyle(device: Pick<DeviceSession, 'platform' | 'model'>): DeviceBrandStyle {
  if (device.platform === 'ios') return 'ios';
  const m = device.model.toLowerCase();
  if (m.includes('pixel')) return 'pixel';
  return 'galaxy';
}

export function isDynamicIslandModel(model: string): boolean {
  const m = model.toLowerCase();
  if (m.includes('16e') || m.includes('se')) return false;
  return (
    m.includes('14 pro') ||
    m.includes('15') ||
    m.includes('16') ||
    m.includes('17')
  );
}

function extractDisplayDomain(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return u.hostname.replace(/^www\./i, '');
  } catch {
    return rawUrl || 'google.com';
  }
}

interface DeviceOSViewportProps {
  device: DeviceSession;
  cssWidth: number;
  cssHeight: number;
  osScreen: DeviceOsScreen;
  onChangeOsScreen: (screen: DeviceOsScreen) => void;
  frameActive: boolean;
  isListLayout: boolean;
  isLoading: boolean;
  loadMode: LoadMode;
  srcReady: boolean;
  frameSrc: string;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  onFrameLoad: () => void;
  onLaunchUrl: (urlOrQuery: string) => void;
  onBack: () => void;
  onReload: () => void;
  onChangeLoadMode: (mode: LoadMode) => void;
  onWakeFrame?: (id: string) => void;
  showStaticPopupHint: boolean;
  onOpenPhoneWindow: () => void;
  isAiBrowsing?: boolean;
  deviceStatus?: BrowserStatus;
  aiStatusText?: string | null;
  scrollPercent?: number;
  settingsScrollRef?: React.RefObject<HTMLDivElement | null>;
}

export const DeviceOSViewport: React.FC<DeviceOSViewportProps> = ({
  device,
  cssWidth,
  cssHeight,
  osScreen,
  onChangeOsScreen,
  frameActive,
  isListLayout,
  isLoading,
  loadMode,
  srcReady,
  frameSrc,
  iframeRef,
  onFrameLoad,
  onLaunchUrl,
  onBack,
  onReload,
  onChangeLoadMode,
  onWakeFrame,
  showStaticPopupHint,
  onOpenPhoneWindow,
  isAiBrowsing = false,
  deviceStatus,
  aiStatusText,
  scrollPercent = 0,
  settingsScrollRef,
}) => {
  const brand = getDeviceBrandStyle(device);
  const dynamicIsland = brand === 'ios' && isDynamicIslandModel(device.model);
  const [browserAddress, setBrowserAddress] = useState(device.current_url);
  const [homeSearchText, setHomeSearchText] = useState('');
  const [isEditingAddress, setIsEditingAddress] = useState(false);

  useEffect(() => {
    if (!isEditingAddress) {
      setBrowserAddress(device.current_url);
    }
  }, [device.current_url, isEditingAddress]);

  const now = new Date();
  const timeText = `${now.getHours() % 12 || 12}:${String(now.getMinutes()).padStart(2, '0')}`;
  const weekdayShort = now.toLocaleDateString('en-US', { weekday: 'short' });
  const monthDay = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  const handleAppTap = (app: MobileAppDefinition) => {
    if (app.action === 'settings') {
      onChangeOsScreen('settings');
      return;
    }
    if (app.action === 'browser') {
      if (!frameActive && onWakeFrame) onWakeFrame(device.id);
      onChangeOsScreen('browser');
      return;
    }
    if (app.url) {
      if (!frameActive && onWakeFrame) onWakeFrame(device.id);
      onChangeOsScreen('browser');
      onLaunchUrl(app.url);
    }
  };

  const handleAddressSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = browserAddress.trim();
    if (!val) return;
    setIsEditingAddress(false);
    if (!frameActive && onWakeFrame) onWakeFrame(device.id);
    onChangeOsScreen('browser');
    onLaunchUrl(val);
  };

  const handleHomeSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = homeSearchText.trim();
    if (!frameActive && onWakeFrame) onWakeFrame(device.id);
    onChangeOsScreen('browser');
    onLaunchUrl(val || 'https://www.google.com');
    setHomeSearchText('');
  };

  // List-mode mini preview stays ultra-clean and crisp
  if (isListLayout) {
    if (device.kind === 'real' && device.lastFramePng) {
      return (
        <img
          src={`data:image/png;base64,${device.lastFramePng}`}
          alt={`${device.name} screen`}
          className="w-full h-full object-contain bg-white"
          referrerPolicy="no-referrer"
        />
      );
    }
    return (
      <div
        className="w-full h-full relative flex flex-col items-center justify-between p-2 text-white select-none"
        style={{
          background:
            brand === 'ios'
              ? 'linear-gradient(160deg, #1e40af 0%, #7c3aed 55%, #db2777 100%)'
              : brand === 'pixel'
                ? 'linear-gradient(170deg, #7dd3fc 0%, #c084fc 48%, #1e3a8a 100%)'
                : 'linear-gradient(165deg, #4f46e5 0%, #312e81 52%, #1e1b4b 100%)',
        }}
      >
        <div className="w-full flex justify-between text-[7px] font-semibold opacity-90 pt-1">
          <span>{timeText}</span>
          <span>5G</span>
        </div>
        <div className="grid grid-cols-3 gap-1 w-full px-0.5">
          {(['youtube', 'google', 'bing', 'safari', 'instagram', 'tiktok'] as const).map((appId) => (
            <div key={appId} className="flex justify-center">
              <AppIconSvg
                id={appId}
                shape={brand === 'pixel' ? 'pixel' : brand === 'galaxy' ? 'galaxy' : 'ios'}
                size={18}
              />
            </div>
          ))}
        </div>
        <div className="w-8 h-0.5 rounded-full bg-white/75 mb-0.5" />
      </div>
    );
  }

  // Real physical hardware frame still shows live screenshot when available
  if (device.kind === 'real' && device.lastFramePng) {
    return (
      <img
        src={`data:image/png;base64,${device.lastFramePng}`}
        alt={`${device.name} screen`}
        className="w-full h-full object-contain bg-white"
        referrerPolicy="no-referrer"
      />
    );
  }

  const iconShape: 'ios' | 'pixel' | 'galaxy' =
    brand === 'pixel' ? 'pixel' : brand === 'galaxy' ? 'galaxy' : 'ios';

  const statusTextColor = osScreen === 'home' ? 'text-white' : 'text-neutral-900';

  const statusBgClass =
    osScreen === 'browser'
      ? frameActive
        ? 'bg-white border-b border-neutral-200/80'
        : brand === 'ios'
          ? 'bg-neutral-50'
          : 'bg-[#f8f9fa]'
      : osScreen === 'settings'
        ? 'bg-[#f2f2f7] text-neutral-900'
        : 'bg-transparent';

  const topSafePadding = brand === 'ios' ? (dynamicIsland ? 44 : 38) : 32;

  const renderStatusBar = (forceDarkText = false) => (
    <div
      className={`shrink-0 flex items-center justify-between px-5 select-none z-20 ${
        forceDarkText ? 'text-neutral-900' : statusTextColor
      } ${statusBgClass}`}
      style={{ height: `${topSafePadding}px`, paddingTop: brand === 'ios' ? '10px' : '6px' }}
    >
      <div className="flex items-center gap-1.5 text-[12px] font-semibold tracking-tight tabular-nums">
        <span>{timeText}</span>
        {(device.kind === 'emulated' || deviceStatus === 'browsing') && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"
            title="Device active"
            aria-hidden="true"
          />
        )}
        {brand !== 'ios' && (
          <span className="text-[10px] opacity-80 flex items-center gap-1">
            <span>•</span>
            <span>5G</span>
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
        {/* Signal bars */}
        <svg viewBox="0 0 16 12" className="w-3.5 h-2.5 fill-current" aria-hidden="true">
          <rect x="1" y="8" width="2.2" height="3.5" rx="0.6" />
          <rect x="4.8" y="6" width="2.2" height="5.5" rx="0.6" />
          <rect x="8.6" y="3.5" width="2.2" height="8" rx="0.6" />
          <rect x="12.4" y="1" width="2.2" height="10.5" rx="0.6" opacity="0.9" />
        </svg>
        {brand === 'ios' && <span className="text-[10px] font-bold">5G</span>}
        <Wifi className="w-3 h-3 stroke-[2.4]" aria-hidden="true" />
        {/* Battery pill */}
        <div className="flex items-center gap-0.5">
          <div className="w-[21px] h-[11px] rounded-[3.5px] border border-current/70 p-[1.5px] flex items-center">
            <div className="h-full w-[82%] bg-current rounded-[1.5px]" />
          </div>
          <div className="w-[1.5px] h-[4px] bg-current/70 rounded-r-xs" />
        </div>
      </div>
    </div>
  );

  const renderHomeScreen = () => {
    if (brand === 'ios') {
      const topRowApps = IOS_HOME_APPS.slice(0, 4);
      const lowerApps = IOS_HOME_APPS.slice(4, 12);
      return (
        <div
          className="w-full h-full flex flex-col justify-between select-none relative overflow-hidden"
          style={{
            background:
              'radial-gradient(circle at 80% 15%, rgba(251, 191, 36, 0.35), transparent 45%), radial-gradient(circle at 18% 40%, rgba(56, 189, 248, 0.55), transparent 55%), linear-gradient(165deg, #1d4ed8 0%, #6d28d9 48%, #be185d 85%, #881337 100%)',
          }}
        >
          {renderStatusBar()}

          <div className="flex-1 flex flex-col justify-between px-5 pt-2 pb-3">
            {/* Top section: 4 apps left + iOS Weather 2x2 widget right (matches classic iPhone look) */}
            <div className="grid grid-cols-4 gap-x-4 gap-y-3.5 items-start">
              <div className="col-span-2 grid grid-cols-2 gap-x-4 gap-y-3.5">
                {topRowApps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => handleAppTap(app)}
                    className="flex flex-col items-center gap-1 group cursor-pointer focus:outline-none"
                  >
                    <div className="relative transition-transform group-hover:scale-105 group-active:scale-95">
                      <AppIconSvg id={app.id} shape="ios" size={54} />
                      {app.badgeCount && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ff3b30] text-white text-[10px] font-bold flex items-center justify-center shadow">
                          {app.badgeCount}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-white drop-shadow-sm truncate max-w-[60px]">
                      {app.name}
                    </span>
                  </button>
                ))}
              </div>

              {/* Authentic iOS 2x2 Weather Widget */}
              <button
                type="button"
                onClick={() => handleAppTap({ id: 'google', name: 'Weather', url: 'https://www.google.com/search?q=weather' })}
                className="col-span-2 h-[142px] rounded-[22px] p-3.5 text-left text-white flex flex-col justify-between shadow-lg cursor-pointer transition-transform hover:scale-[1.02] active:scale-95"
                style={{
                  background: 'linear-gradient(180deg, #1d64b8 0%, #3b82f6 100%)',
                }}
              >
                <div>
                  <div className="text-[12px] font-semibold tracking-tight flex items-center gap-1">
                    <span>San Francisco</span>
                  </div>
                  <div className="text-[36px] font-light leading-none mt-0.5 tabular-nums">64°</div>
                </div>
                <div>
                  <Sun className="w-4 h-4 text-amber-300 fill-amber-300 mb-0.5" />
                  <div className="text-[11px] font-medium leading-tight">Mostly Sunny</div>
                  <div className="text-[10px] opacity-85 tabular-nums">H:68° L:54°</div>
                </div>
              </button>

              {/* Lower App Grid */}
              {lowerApps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => handleAppTap(app)}
                  className="flex flex-col items-center gap-1 group cursor-pointer focus:outline-none"
                >
                  <div className="relative transition-transform group-hover:scale-105 group-active:scale-95">
                    <AppIconSvg id={app.id} shape="ios" size={54} />
                    {app.badgeCount && (
                      <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ff3b30] text-white text-[10px] font-bold flex items-center justify-center shadow">
                        {app.badgeCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-white drop-shadow-sm truncate max-w-[60px]">
                    {app.name}
                  </span>
                </button>
              ))}
            </div>

            {/* Bottom iOS Search pill + Dock + Home bar */}
            <div className="space-y-2.5">
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    if (!frameActive && onWakeFrame) onWakeFrame(device.id);
                    onChangeOsScreen('browser');
                  }}
                  className="px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-white/95 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer hover:bg-white/30 transition-colors"
                >
                  <Search className="w-3 h-3" />
                  <span>Search</span>
                </button>
              </div>

              <div className="rounded-[26px] bg-white/25 backdrop-blur-xl px-3.5 py-2.5 grid grid-cols-4 gap-3 items-center shadow-lg">
                {IOS_DOCK_APPS.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => handleAppTap(app)}
                    title={app.name}
                    className="flex flex-col items-center cursor-pointer transition-transform hover:scale-105 active:scale-95"
                  >
                    <div className="relative">
                      <AppIconSvg id={app.id} shape="ios" size={54} />
                      {app.badgeCount && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ff3b30] text-white text-[10px] font-bold flex items-center justify-center shadow">
                          {app.badgeCount}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex justify-center pt-0.5">
                <div className="w-32 h-1 rounded-full bg-white/85" />
              </div>
            </div>
          </div>
        </div>
      );
    }

    if (brand === 'pixel') {
      const hourAngle = ((now.getHours() % 12) + now.getMinutes() / 60) * 30;
      const minuteAngle = now.getMinutes() * 6;
      return (
        <div
          className="w-full h-full flex flex-col justify-between select-none relative overflow-hidden"
          style={{
            background:
              'radial-gradient(circle at 25% 22%, rgba(224, 242, 254, 0.5), transparent 50%), radial-gradient(circle at 75% 65%, rgba(244, 114, 182, 0.45), transparent 55%), linear-gradient(175deg, #2563eb 0%, #60a5fa 38%, #c084fc 68%, #1e3a8a 100%)',
          }}
        >
          {renderStatusBar()}

          <div className="flex-1 flex flex-col justify-between px-5 pt-2 pb-3">
            {/* Pixel At a Glance + Scalloped Analog Clock Widget */}
            <div className="space-y-4">
              <div className="text-white drop-shadow-sm">
                <div className="text-[17px] font-medium tracking-tight">
                  {weekdayShort}, {monthDay}
                </div>
                <div className="flex items-center gap-1.5 text-[13px] text-white/90 mt-0.5">
                  <Sun className="w-4 h-4 text-amber-300 fill-amber-300" />
                  <span className="tabular-nums">62°F</span>
                </div>
              </div>

              {/* Signature Pixel Scalloped Analog Clock */}
              <div className="flex items-center justify-start pt-1">
                <div className="relative w-[136px] h-[136px] flex items-center justify-center">
                  <svg viewBox="0 0 120 120" className="w-full h-full drop-shadow-xl">
                    <path
                      d="M60 4c5.5 0 8.8 5.2 13.9 6.6 5.1 1.3 10.6-1.4 14.9 1.7 4.3 3.1 4.2 9.2 7.3 13.5 3.1 4.3 9.2 4.2 12.3 8.5 3.1 4.3.4 9.8 1.7 14.9 1.4 5.1 6.6 8.4 6.6 13.9s-5.2 8.8-6.6 13.9c-1.3 5.1 1.4 10.6-1.7 14.9-3.1 4.3-9.2 4.2-13.5 7.3-4.3 3.1-4.2 9.2-8.5 12.3-4.3 3.1-9.8.4-14.9 1.7-5.1 1.4-8.4 6.6-13.9 6.6s-8.8-5.2-13.9-6.6c-5.1-1.3-10.6 1.4-14.9-1.7-4.3-3.1-4.2-9.2-7.3-13.5-3.1-4.3-9.2-4.2-12.3-8.5-3.1-4.3-.4-9.8-1.7-14.9C9.2 68.8 4 65.5 4 60s5.2-8.8 6.6-13.9c1.3-5.1-1.4-10.6 1.7-14.9 3.1-4.3 9.2-4.2 13.5-7.3 4.3-3.1 4.2-9.2 8.5-12.3 4.3-3.1 9.8-.4 14.9-1.7C54.3 8.5 54.5 4 60 4z"
                      fill="#12141a"
                    />
                    <g transform={`rotate(${hourAngle} 60 60)`}>
                      <line x1="60" y1="60" x2="60" y2="33" stroke="#e2e8f0" strokeWidth="6" strokeLinecap="round" />
                    </g>
                    <g transform={`rotate(${minuteAngle} 60 60)`}>
                      <line x1="60" y1="60" x2="60" y2="21" stroke="#cbd5e1" strokeWidth="4.5" strokeLinecap="round" />
                    </g>
                    <circle cx="60" cy="60" r="4.5" fill="#93c5fd" />
                    <circle cx="31" cy="79" r="4" fill="#f9a8d4" />
                  </svg>
                  <span
                    className="absolute right-4 top-8 text-[10px] font-medium text-white/85 rotate-[28deg]"
                    aria-hidden="true"
                  >
                    {weekdayShort} {now.getDate()}
                  </span>
                </div>
              </div>
            </div>

            {/* Pixel App Icons Grid */}
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-x-4 gap-y-3.5">
                {PIXEL_HOME_APPS.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => handleAppTap(app)}
                    className="flex flex-col items-center gap-1 group cursor-pointer focus:outline-none"
                  >
                    <div className="relative transition-transform group-hover:scale-105 group-active:scale-95">
                      <AppIconSvg id={app.id} shape="pixel" size={50} />
                      {app.badgeCount && (
                        <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center shadow">
                          {app.badgeCount}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium text-white drop-shadow-sm truncate max-w-[60px]">
                      {app.name}
                    </span>
                  </button>
                ))}
              </div>

              {/* Pixel Dock */}
              <div className="grid grid-cols-5 gap-2 items-center pt-1">
                {PIXEL_DOCK_APPS.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => handleAppTap(app)}
                    title={app.name}
                    className="flex flex-col items-center cursor-pointer transition-transform hover:scale-105 active:scale-95"
                  >
                    <AppIconSvg id={app.id} shape="pixel" size={48} />
                  </button>
                ))}
              </div>

              {/* Iconic Pixel Bottom Google Search Pill */}
              <form
                onSubmit={handleHomeSearchSubmit}
                className="flex items-center gap-2.5 bg-neutral-900/85 backdrop-blur-md text-white rounded-full px-3.5 h-11 shadow-lg border border-white/10"
              >
                <AppIconSvg id="google" shape="pixel" size={22} />
                <input
                  type="text"
                  value={homeSearchText}
                  onChange={(e) => setHomeSearchText(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData?.getData('text')?.trim();
                    if (!pasted) return;
                    e.preventDefault();
                    setHomeSearchText('');
                    if (!frameActive && onWakeFrame) onWakeFrame(device.id);
                    onChangeOsScreen('browser');
                    onLaunchUrl(pasted);
                  }}
                  placeholder="Search Google or paste URL"
                  aria-label="Search Google on Pixel"
                  className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-white/60 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Search Google"
                  className="p-1 text-white/80 hover:text-white cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                </button>
              </form>

              <div className="flex justify-center">
                <div className="w-28 h-1 rounded-full bg-white/80" />
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Samsung Galaxy One UI Home Screen
    return (
      <div
        className="w-full h-full flex flex-col justify-between select-none relative overflow-hidden"
        style={{
          background:
            'radial-gradient(circle at 55% 44%, rgba(129, 140, 248, 0.55), rgba(79, 70, 229, 0.25) 38%, transparent 62%), linear-gradient(170deg, #4338ca 0%, #3730a3 45%, #1e1b4b 100%)',
        }}
      >
        {renderStatusBar()}

        <div className="flex-1 flex flex-col justify-between px-4 pt-2 pb-3">
          {/* One UI Clock + Weather header */}
          <div className="flex items-center justify-between px-2 py-2.5 rounded-2xl bg-white/10 backdrop-blur-md text-white border border-white/10">
            <div>
              <div className="text-[28px] font-light leading-none tabular-nums">{timeText}</div>
              <div className="text-[11px] text-white/80 mt-1">
                {weekdayShort}, {monthDay}
              </div>
            </div>
            <div className="text-right">
              <div className="flex items-center justify-end gap-1">
                <Sun className="w-4 h-4 text-amber-300 fill-amber-300" />
                <span className="text-[18px] font-medium tabular-nums">68°</span>
              </div>
              <div className="text-[11px] text-white/80">Sunny · Galaxy</div>
            </div>
          </div>

          {/* One UI Squircle App Grid */}
          <div className="grid grid-cols-4 gap-x-3 gap-y-4 px-1">
            {GALAXY_HOME_APPS.map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => handleAppTap(app)}
                className="flex flex-col items-center gap-1 group cursor-pointer focus:outline-none"
              >
                <div className="relative transition-transform group-hover:scale-105 group-active:scale-95">
                  <AppIconSvg id={app.id} shape="galaxy" size={50} />
                  {app.badgeCount && (
                    <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-[#ef4444] text-white text-[10px] font-bold flex items-center justify-center shadow">
                      {app.badgeCount}
                    </span>
                  )}
                </div>
                <span className="text-[11px] font-medium text-white drop-shadow-sm truncate max-w-[60px]">
                  {app.name}
                </span>
              </button>
            ))}
          </div>

          {/* Galaxy Bottom Dock & Gesture Bar */}
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-3 px-2 items-center">
              {GALAXY_DOCK_APPS.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => handleAppTap(app)}
                  title={app.name}
                  className="flex flex-col items-center cursor-pointer transition-transform hover:scale-105 active:scale-95"
                >
                  <AppIconSvg id={app.id} shape="galaxy" size={50} />
                </button>
              ))}
            </div>
            <div className="flex justify-center">
              <div className="w-28 h-1 rounded-full bg-white/80" />
            </div>
          </div>
        </div>
      </div>
    );
  };

  const renderSettingsScreen = () => (
    <div className="w-full h-full flex flex-col bg-[#f2f2f7] text-neutral-900 select-none">
      {renderStatusBar(true)}
      <div className="px-4 py-2.5 flex items-center justify-between border-b border-neutral-200 bg-white">
        <span className="text-[15px] font-semibold">
          {brand === 'ios' ? 'Settings' : brand === 'pixel' ? 'Pixel Settings' : 'Galaxy Settings'}
        </span>
        <button
          type="button"
          onClick={() => onChangeOsScreen('home')}
          className="text-[13px] font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
        >
          Done
        </button>
      </div>

      <div ref={settingsScrollRef} className="flex-1 overflow-y-auto p-4 space-y-4 text-[13px]">
        <div className="bg-white rounded-2xl border border-neutral-200/80 divide-y divide-neutral-200/70 overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-neutral-500">Device Name</span>
            <span className="font-medium text-neutral-900">{device.name}</span>
          </div>
          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-neutral-500">Model</span>
            <span className="font-medium text-neutral-900">{device.model}</span>
          </div>
          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-neutral-500">OS Version</span>
            <span className="font-medium text-neutral-900">
              {device.osVersion || (brand === 'ios' ? 'iOS 18' : 'Android 15')}
            </span>
          </div>
          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-neutral-500">Display</span>
            <span className="font-mono text-[12px] text-neutral-900">
              {cssWidth}×{cssHeight} ({device.screen.scale}x)
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-neutral-200/80 divide-y divide-neutral-200/70 overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <div>
              <div className="font-medium text-neutral-900">Browser Load Mode</div>
              <div className="text-[11px] text-neutral-500">
                {loadMode === 'proxy'
                  ? 'Proxy (isolated storage & live analytics)'
                  : 'Direct iframe'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onChangeLoadMode(loadMode === 'proxy' ? 'direct' : 'proxy')}
              className="px-3 py-1.5 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-xs font-medium cursor-pointer"
            >
              {loadMode === 'proxy' ? 'Proxy' : 'Direct'}
            </button>
          </div>
          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <span className="text-neutral-500">Active URL</span>
            <span className="font-mono text-[11px] text-neutral-700 truncate max-w-[180px]">
              {device.current_url}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onChangeOsScreen('browser')}
          className="w-full py-3 rounded-xl bg-blue-600 text-white font-semibold text-center hover:bg-blue-700 transition-colors cursor-pointer"
        >
          Open {brand === 'ios' ? 'Safari' : 'Chrome'} Browser
        </button>
      </div>

      {/* Bottom Home Indicator */}
      <button
        type="button"
        onClick={() => onChangeOsScreen('home')}
        aria-label="Return to Home Screen"
        className="shrink-0 py-2.5 flex justify-center cursor-pointer bg-[#f2f2f7]"
      >
        <span className="w-32 h-1 rounded-full bg-neutral-900/35" />
      </button>
    </div>
  );

  // Browser view (Safari on iOS, Chrome on Android/Pixel/Galaxy)
  const displayDomain = extractDisplayDomain(device.current_url);

  return (
    <div className="w-full h-full flex flex-col bg-white overflow-hidden">
      {renderStatusBar(true)}

      {/* Android Chrome Top Omnibox */}
      {brand !== 'ios' && (
        <div className="shrink-0 bg-[#f8f9fa] border-b border-neutral-200 px-2.5 py-2 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeOsScreen('home')}
            title="Home Screen"
            aria-label="Go to phone Home Screen"
            className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 hover:bg-neutral-200/70 transition-colors cursor-pointer shrink-0"
          >
            <Home className="w-4 h-4" />
          </button>
          <form
            onSubmit={handleAddressSubmit}
            className="flex-1 min-w-0 flex items-center gap-1.5 bg-[#eceff3] rounded-full px-3 h-8"
          >
            <Lock className="w-3 h-3 text-neutral-500 shrink-0" />
            <input
              type="text"
              value={isEditingAddress ? browserAddress : displayDomain}
              onFocus={() => {
                setBrowserAddress(device.current_url);
                setIsEditingAddress(true);
              }}
              onBlur={() => setIsEditingAddress(false)}
              onChange={(e) => setBrowserAddress(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text')?.trim();
                if (!pasted) return;
                e.preventDefault();
                setBrowserAddress(pasted);
                setIsEditingAddress(false);
                if (!frameActive && onWakeFrame) onWakeFrame(device.id);
                onChangeOsScreen('browser');
                onLaunchUrl(pasted);
              }}
              aria-label="Chrome address bar"
              className="flex-1 min-w-0 bg-transparent text-[12px] text-neutral-800 focus:outline-none truncate"
            />
          </form>
          <button
            type="button"
            onClick={onReload}
            title="Reload page"
            aria-label="Reload page"
            className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-700 hover:bg-neutral-200/70 transition-colors cursor-pointer shrink-0"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => onChangeOsScreen('home')}
            title="Apps / Home"
            aria-label="Open phone apps"
            className="w-6 h-6 rounded-[5px] border-[1.75px] border-neutral-700 text-[10px] font-bold text-neutral-800 flex items-center justify-center mr-1 cursor-pointer shrink-0"
          >
            1
          </button>
        </div>
      )}

      {/* Main Web Content Area */}
      <div className="flex-1 min-h-0 relative bg-white">
        {!frameActive ? (
          (() => {
            const isOnline =
              isAiBrowsing ||
              device.kind === 'emulated' ||
              deviceStatus === 'browsing' ||
              device.browserStatus === 'browsing';
            return (
              <div className="w-full h-full bg-neutral-50 flex flex-col items-center justify-center p-6 text-center gap-3">
                <AppIconSvg id={brand === 'ios' ? 'safari' : 'chrome'} shape={iconShape} size={52} />
                <div className="text-[13px] font-semibold text-neutral-800 flex items-center gap-1.5">
                  {isOnline && (
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
                  )}
                  <span>
                    {brand === 'ios' ? 'Safari' : 'Chrome'} ·{' '}
                    {isAiBrowsing ? 'Browsing live' : isOnline ? 'Online' : 'Standby'}
                  </span>
                </div>
                <div className="text-[12px] font-mono text-neutral-500 truncate max-w-full px-3">
                  {displayDomain}
                </div>
                {isOnline && (
                  <div className="w-full max-w-[260px] rounded-xl bg-white border border-blue-200 px-3 py-2 text-left space-y-1.5 shadow-xs">
                    <div className="text-[11px] font-mono text-blue-700 truncate">
                      {aiStatusText || 'Active · moving slowly up & down'}
                    </div>
                    <div className="h-1.5 bg-neutral-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 rounded-full transition-all duration-300"
                        style={{ width: `${Math.max(8, Math.min(100, scrollPercent || 12))}%` }}
                      />
                    </div>
                    <div className="text-[10px] font-mono text-neutral-400 tabular-nums">
                      Scroll depth: {scrollPercent}%
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-2 mt-1">
                  {onWakeFrame && (
                    <button
                      type="button"
                      onClick={() => onWakeFrame(device.id)}
                      className="px-4 py-2 text-[12px] font-medium rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition-colors cursor-pointer"
                    >
                      {isOnline ? 'Watch live' : 'Load page'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangeOsScreen('home')}
                    className="px-4 py-2 text-[12px] font-medium rounded-xl bg-neutral-200 text-neutral-800 hover:bg-neutral-300 transition-colors cursor-pointer"
                  >
                    Home Screen
                  </button>
                </div>
              </div>
            );
          })()
        ) : srcReady ? (
          <iframe
            ref={iframeRef}
            src={frameSrc}
            title={`${device.name} viewport`}
            onLoad={onFrameLoad}
            className="w-full h-full border-0 bg-white"
            sandbox="allow-scripts allow-forms allow-same-origin"
          />
        ) : (
          <div className="w-full h-full bg-white" />
        )}

        {showStaticPopupHint && frameActive && (
          <button
            type="button"
            onClick={onOpenPhoneWindow}
            className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-full bg-blue-600 text-white text-[11px] font-medium shadow-lg hover:bg-blue-700 cursor-pointer"
          >
            Blank? Open in phone window
          </button>
        )}

        {isLoading && frameActive && (
          <div
            aria-live="polite"
            className="absolute inset-0 bg-white/85 flex flex-col items-center justify-center gap-2 pointer-events-none z-10"
          >
            <RotateCw className="w-5 h-5 text-blue-600 animate-spin" />
            <span className="text-[12px] font-mono text-neutral-500">Loading page…</span>
          </div>
        )}
      </div>

      {/* Bottom OS Browser Bar */}
      {brand === 'ios' ? (
        <div className="shrink-0 bg-[#f8f9fb]/95 backdrop-blur-md border-t border-neutral-200/80 px-3 pt-2 pb-2 space-y-2">
          {/* Safari Floating URL Capsule */}
          <form
            onSubmit={handleAddressSubmit}
            className="flex items-center gap-2 bg-white rounded-xl px-3 h-9 border border-neutral-200/90 shadow-xs"
          >
            <Lock className="w-3 h-3 text-neutral-500 shrink-0" />
            <input
              type="text"
              value={isEditingAddress ? browserAddress : displayDomain}
              onFocus={() => {
                setBrowserAddress(device.current_url);
                setIsEditingAddress(true);
              }}
              onBlur={() => setIsEditingAddress(false)}
              onChange={(e) => setBrowserAddress(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text')?.trim();
                if (!pasted) return;
                e.preventDefault();
                setBrowserAddress(pasted);
                setIsEditingAddress(false);
                if (!frameActive && onWakeFrame) onWakeFrame(device.id);
                onChangeOsScreen('browser');
                onLaunchUrl(pasted);
              }}
              aria-label="Safari address bar"
              className="flex-1 min-w-0 bg-transparent text-[13px] font-medium text-neutral-900 text-center focus:text-left focus:outline-none truncate"
            />
            <button
              type="button"
              onClick={onReload}
              title="Reload Safari page"
              aria-label="Reload Safari page"
              className="text-neutral-600 hover:text-neutral-900 cursor-pointer shrink-0"
            >
              <RotateCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </form>

          {/* Safari Toolbar Icons */}
          <div className="flex items-center justify-between px-3 text-blue-600">
            <button
              type="button"
              onClick={onBack}
              disabled={device.historyIndex <= 0}
              aria-label="Safari Back"
              className="p-1 disabled:opacity-30 cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              disabled
              aria-label="Safari Forward"
              className="p-1 opacity-30"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={onOpenPhoneWindow}
              aria-label="Open in window"
              title="Open in phone window"
              className="p-1 cursor-pointer"
            >
              <Share className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeOsScreen('home')}
              aria-label="Go to iPhone Home Screen"
              title="iPhone Home Screen"
              className="p-1 cursor-pointer"
            >
              <Grid className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onChangeOsScreen('home')}
            aria-label="iPhone Home Bar"
            title="Tap to go to Home Screen"
            className="w-full flex justify-center py-0.5 cursor-pointer"
          >
            <span className="w-32 h-1 rounded-full bg-neutral-900/80" />
          </button>
        </div>
      ) : (
        <div className="shrink-0 bg-[#f8f9fa] border-t border-neutral-200 px-6 py-2 flex items-center justify-between text-neutral-600">
          <button
            type="button"
            onClick={onBack}
            disabled={device.historyIndex <= 0}
            aria-label="Android Back"
            className="p-1 disabled:opacity-30 hover:text-neutral-900 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onChangeOsScreen('home')}
            aria-label="Android Home Screen"
            title="Tap to return to Home Screen"
            className="px-6 py-1.5 rounded-full hover:bg-neutral-200/70 transition-colors cursor-pointer flex items-center justify-center"
          >
            <span className="w-24 h-1 rounded-full bg-neutral-800/80" />
          </button>
          <button
            type="button"
            onClick={() => onChangeOsScreen('settings')}
            aria-label="Device Settings"
            title="Device Settings"
            className="p-1 hover:text-neutral-900 cursor-pointer"
          >
            <Grid className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
