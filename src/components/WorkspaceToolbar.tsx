import React from 'react';
import {
  Activity,
  Bookmark,
  Compass,
  Globe,
  LayoutGrid,
  List,
  Moon,
  Play,
  Plug,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import type { DevicePlatform, RealtimeSnapshot } from '../types.ts';
import { formatDuration } from '../lib/format.ts';

export type PlatformFilter = 'all' | DevicePlatform;
export type ScaleMode = 'compact' | 'actual';
export type LayoutMode = 'masonry' | 'list';

interface WorkspaceToolbarProps {
  globalUrl: string;
  onGlobalUrlChange: (url: string) => void;
  onOpenAll: () => void;
  platformFilter: PlatformFilter;
  onPlatformFilterChange: (filter: PlatformFilter) => void;
  scaleMode: ScaleMode;
  onScaleModeChange: (scale: ScaleMode) => void;
  layoutMode: LayoutMode;
  onLayoutModeChange: (mode: LayoutMode) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  deviceCount: number;
  liveFrameCount?: number;
  onClearAll?: () => void;
  realtime: RealtimeSnapshot | null;
  sseConnected: boolean;
  aiActive: boolean;
  aiInstruction: string;
  onAiInstructionChange: (instruction: string) => void;
  onToggleAiBrowse: () => void;
  onOpenAnalytics: () => void;
  onOpenBridge: () => void;
  presetCount: number;
  onOpenPresets: () => void;
}

export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  globalUrl,
  onGlobalUrlChange,
  onOpenAll,
  platformFilter,
  onPlatformFilterChange,
  scaleMode,
  onScaleModeChange,
  layoutMode,
  onLayoutModeChange,
  isDark,
  onToggleTheme,
  deviceCount,
  liveFrameCount,
  onClearAll,
  realtime,
  sseConnected,
  aiActive,
  aiInstruction,
  onAiInstructionChange,
  onToggleAiBrowse,
  onOpenAnalytics,
  onOpenBridge,
  presetCount,
  onOpenPresets,
}) => {
  const activeBrowsers = realtime?.activeBrowsers ?? 0;
  const totalBrowseMs = realtime?.totalBrowseMs ?? 0;

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onOpenAll();
  };

  return (
    <div className="border-b border-neutral-200 dark:border-neutral-800/80 bg-white/80 dark:bg-[#0f131b]/80 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
        {/* Top Row: Broadcast URL + Workspace Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-2.5">
          <form onSubmit={handleUrlSubmit} className="flex-1 min-w-0 flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Globe
                className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={globalUrl}
                onChange={(e) => onGlobalUrlChange(e.target.value)}
                aria-label="Broadcast URL to all devices"
                placeholder="https://example.com"
                className="w-full min-h-[40px] pl-9 pr-3 text-xs sm:text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 transition-colors"
              />
            </div>
            <button
              type="submit"
              disabled={deviceCount === 0 || !globalUrl.trim()}
              className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open all
            </button>
          </form>

          <div className="flex items-center flex-wrap gap-2">
            {/* Platform Filter */}
            <div
              role="group"
              aria-label="Filter by platform"
              className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
            >
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'ios', label: 'iOS' },
                  { id: 'android', label: 'Android' },
                ] as Array<{ id: PlatformFilter; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onPlatformFilterChange(item.id)}
                  className={`min-h-[30px] px-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    platformFilter === item.id
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Scale Mode */}
            <div
              role="group"
              aria-label="Viewport scale"
              className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
            >
              {(
                [
                  { id: 'compact', label: 'Compact' },
                  { id: 'actual', label: '1:1' },
                ] as Array<{ id: ScaleMode; label: string }>
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onScaleModeChange(item.id)}
                  className={`min-h-[30px] px-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    scaleMode === item.id
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Layout Mode */}
            <div
              role="group"
              aria-label="Layout mode"
              className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
            >
              <button
                type="button"
                onClick={() => onLayoutModeChange('masonry')}
                aria-label="Grid layout"
                title="Grid layout"
                className={`min-h-[30px] min-w-[32px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  layoutMode === 'masonry'
                    ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onLayoutModeChange('list')}
                aria-label="List layout"
                title="List layout"
                className={`min-h-[30px] min-w-[32px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  layoutMode === 'list'
                    ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Presets */}
            <button
              type="button"
              onClick={onOpenPresets}
              className="min-h-[40px] px-3 text-xs font-medium bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Presets</span>
              {presetCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] text-neutral-500 dark:text-neutral-400">
                  ({presetCount})
                </span>
              )}
            </button>

            {/* Live Analytics shortcut */}
            <button
              type="button"
              onClick={onOpenAnalytics}
              title={
                liveFrameCount !== undefined && deviceCount > liveFrameCount
                  ? `${liveFrameCount} viewports live on screen · ${deviceCount} total devices`
                  : 'View live analytics'
              }
              className="min-h-[40px] px-3 text-xs font-mono tabular-nums bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-xl inline-flex items-center gap-2 transition-colors cursor-pointer"
            >
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${
                  sseConnected
                    ? activeBrowsers > 0
                      ? 'bg-emerald-500 animate-pulse'
                      : 'bg-emerald-500'
                    : 'bg-neutral-400'
                }`}
              />
              <Activity className="w-3.5 h-3.5 text-neutral-500 dark:text-neutral-400" />
              <span>
                {activeBrowsers}/{deviceCount}
              </span>
              {totalBrowseMs > 0 && (
                <span className="hidden sm:inline text-neutral-400 dark:text-neutral-500">
                  {formatDuration(totalBrowseMs)}
                </span>
              )}
            </button>

            {deviceCount > 0 && onClearAll && (
              <button
                type="button"
                onClick={onClearAll}
                aria-label="Clear all devices"
                title="Remove all devices"
                className="min-h-[40px] px-2.5 text-xs font-medium bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:border-red-300 dark:hover:border-red-900 hover:text-red-600 dark:hover:text-red-400 text-neutral-600 dark:text-neutral-300 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}

            {/* Bridge settings shortcut */}
            <button
              type="button"
              onClick={onOpenBridge}
              aria-label="Bridge settings"
              title="Bridge settings"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-xl transition-colors cursor-pointer"
            >
              <Plug className="w-4 h-4" />
            </button>

            {/* Theme toggle */}
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={isDark ? 'Light mode' : 'Dark mode'}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-xl transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Bottom Row: Auto Browse Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-0.5">
          <div className="flex-1 min-w-0 relative">
            <Compass
              className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${
                aiActive ? 'text-blue-600 dark:text-blue-400 animate-spin' : 'text-neutral-400'
              }`}
              aria-hidden="true"
            />
            <input
              type="text"
              value={aiInstruction}
              onChange={(e) => onAiInstructionChange(e.target.value)}
              disabled={aiActive}
              aria-label="Auto browse instruction"
              placeholder="Describe how phones should browse (e.g. read sections, scroll smoothly, explore pages)..."
              className="w-full min-h-[38px] pl-9 pr-3 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-800 dark:text-neutral-200 placeholder:text-neutral-400 disabled:opacity-65 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={onToggleAiBrowse}
            className={`min-h-[38px] px-4 py-1.5 text-xs font-medium rounded-xl inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              aiActive
                ? 'bg-red-600 hover:bg-red-700 text-white'
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {aiActive ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop auto browse</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Auto browse</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
