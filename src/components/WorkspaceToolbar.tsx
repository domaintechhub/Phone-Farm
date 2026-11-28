import React, { useState } from 'react';
import {
  Bookmark,
  Compass,
  Globe,
  LayoutGrid,
  List,
  Moon,
  SlidersHorizontal,
  Square,
  Sun,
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
  onScaleModeChange: (mode: ScaleMode) => void;
  layoutMode: LayoutMode;
  onLayoutModeChange: (mode: LayoutMode) => void;
  isDark: boolean;
  onToggleTheme: () => void;
  deviceCount: number;
  realtime: RealtimeSnapshot | null;
  sseConnected: boolean;
  aiActive: boolean;
  aiInstruction: string;
  onAiInstructionChange: (value: string) => void;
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
  const [aiBarOpen, setAiBarOpen] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onOpenAll();
  };

  const handleAiSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onToggleAiBrowse();
  };

  const openedLinks = realtime?.byUrl.length ?? 0;
  const activeBrowsers = realtime?.activeBrowsers ?? 0;
  const totalBrowseMs = realtime?.totalBrowseMs ?? 0;
  const totalOpens = realtime?.totalOpens ?? 0;

  return (
    <section
      aria-label="Workspace Controls"
      className="border-b border-neutral-200 dark:border-neutral-800/80 bg-white dark:bg-[#0f131b]"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Global URL broadcast input */}
          <form onSubmit={handleSubmit} className="flex items-center gap-2 flex-1 max-w-2xl">
            <div className="relative flex-1 min-w-0">
              <Globe
                className="w-4 h-4 text-neutral-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={globalUrl}
                onChange={(e) => onGlobalUrlChange(e.target.value)}
                placeholder="https://example.com"
                aria-label="Target URL for all devices"
                className="w-full min-h-[44px] sm:min-h-[40px] pl-9 pr-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 transition-colors"
              />
            </div>
            <button
              type="submit"
              disabled={deviceCount === 0}
              className="min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm font-medium bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open on all
            </button>
          </form>

          {/* Filters, AI Browse, Scale & Theme */}
          <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                if (!aiActive) {
                  setAiBarOpen(true);
                }
                onToggleAiBrowse();
              }}
              aria-expanded={aiBarOpen || aiActive}
              className={`min-h-[44px] sm:min-h-[40px] px-3.5 py-2 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                aiActive
                  ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                  : aiBarOpen
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                    : 'bg-neutral-50 dark:bg-[#0b0e14] border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{aiActive ? 'Auto Browsing' : 'Auto Browse'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenPresets}
              title="Save or restore Session Presets"
              className="min-h-[44px] sm:min-h-[40px] px-3 py-2 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0b0e14] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Presets{presetCount > 0 ? ` (${presetCount})` : ''}</span>
            </button>

            <div
              role="group"
              aria-label="Filter by platform"
              className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
            >
              {(['all', 'android', 'ios'] as PlatformFilter[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => onPlatformFilterChange(key)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    platformFilter === key
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {key === 'all' ? 'All' : key === 'android' ? 'Android' : 'iOS'}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="Layout view"
              className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => onLayoutModeChange('masonry')}
                aria-pressed={layoutMode === 'masonry'}
                title="Masonry grid view"
                className={`min-h-[34px] px-2.5 sm:px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  layoutMode === 'masonry'
                    ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Masonry</span>
              </button>
              <button
                type="button"
                onClick={() => onLayoutModeChange('list')}
                aria-pressed={layoutMode === 'list'}
                title="List view"
                className={`min-h-[34px] px-2.5 sm:px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  layoutMode === 'list'
                    ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <List className="w-3.5 h-3.5" aria-hidden="true" />
                <span>List</span>
              </button>
            </div>

            <div
              role="group"
              aria-label="Viewport scale"
              className="hidden md:inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg"
            >
              {(['compact', 'actual'] as ScaleMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onScaleModeChange(mode)}
                  className={`min-h-[34px] px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    scaleMode === mode
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  {mode === 'compact' ? 'Compact' : '1:1 CSS'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onOpenBridge}
                aria-label="Device bridge settings"
                title="Bridge & Real Device Setup"
                className="sm:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0b0e14] text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
                className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0b0e14] text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Auto Browse instruction bar */}
        {(aiBarOpen || aiActive) && (
          <form
            onSubmit={handleAiSubmit}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1"
          >
            <div className="relative flex-1 min-w-0">
              <Compass
                className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={aiInstruction}
                onChange={(e) => onAiInstructionChange(e.target.value)}
                placeholder="Browse naturally across separate pages on this site (e.g. fast, slow, pricing, services)"
                aria-label="Auto browse behavior"
                className="w-full min-h-[44px] sm:min-h-[38px] pl-9 pr-3 text-xs sm:text-sm bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 transition-colors"
              />
            </div>
            <button
              type="submit"
              disabled={!aiActive && deviceCount === 0}
              className={`min-h-[44px] sm:min-h-[38px] px-4 py-2 inline-flex items-center justify-center gap-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                aiActive
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-blue-600 hover:bg-blue-700 text-white'
              }`}
            >
              {aiActive ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop Browse</span>
                </>
              ) : (
                <>
                  <Compass className="w-3.5 h-3.5" />
                  <span>Start Browse ({deviceCount})</span>
                </>
              )}
            </button>
          </form>
        )}

        {/* Live opened links / active browsers / real-time duration readout */}
        <div className="flex items-center justify-between gap-4 text-xs text-neutral-500 dark:text-neutral-400 flex-wrap">
          <button
            type="button"
            onClick={onOpenAnalytics}
            className="flex items-center gap-2 tabular-nums font-mono hover:text-neutral-900 dark:hover:text-neutral-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {sseConnected && (
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full ${
                  activeBrowsers > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-emerald-500'
                }`}
              />
            )}
            <span>
              Opened links / viewports: {openedLinks} / {deviceCount}
            </span>
            {deviceCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-neutral-700 dark:text-neutral-300">
                  {activeBrowsers} {activeBrowsers === 1 ? 'browser' : 'browsers'} active
                </span>
              </>
            )}
          </button>

          <div className="flex items-center gap-2 tabular-nums font-mono">
            <span>Live browse {formatDuration(totalBrowseMs)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {totalOpens} {totalOpens === 1 ? 'open' : 'opens'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
