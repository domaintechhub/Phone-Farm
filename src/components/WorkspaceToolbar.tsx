import React, { useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Bookmark,
  CheckSquare,
  Compass,
  FolderPlus,
  Globe,
  Home,
  LayoutGrid,
  List,
  Loader2,
  Moon,
  Pin,
  Play,
  Plug,
  RotateCcw,
  RotateCw,
  Search,
  Square,
  Sun,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DevicePlatform,
  RealtimeSnapshot,
  SearchEngineOption,
  WebsiteResolveResponse,
} from '../types.ts';
import { formatDuration } from '../lib/format.ts';
import { looksLikeUrlOrDomain } from '../lib/urlInput.ts';

export type PlatformFilter = 'all' | DevicePlatform;
export type ScaleMode = 'compact' | 'actual';
export type LayoutMode = 'masonry' | 'list';
export type UrlInputMode = 'direct' | 'auto_search';
export type DeviceSortKey = 'newest' | 'name' | 'activeTime' | 'pinned';

interface WorkspaceToolbarProps {
  globalUrl: string;
  onGlobalUrlChange: (url: string) => void;
  urlInputMode: UrlInputMode;
  onUrlInputModeChange: (mode: UrlInputMode) => void;
  onOpenAll: (overrideInput?: string) => void;
  searchEngine: SearchEngineOption;
  onSearchEngineChange: (engine: SearchEngineOption) => void;
  isResolving: boolean;
  lastSearchResult: WebsiteResolveResponse | null;
  onSelectSearchCandidate: (url: string) => void;
  onDismissSearchResult: () => void;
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
  workspaceOsMode?: 'home' | 'browser' | null;
  onSetWorkspaceOsMode?: (mode: 'home' | 'browser') => void;
  autoSweep?: boolean;
  onToggleAutoSweep?: () => void;

  // Workspace filtering, sorting & bulk controls
  deviceSearch: string;
  onDeviceSearchChange: (q: string) => void;
  groupFilter: string;
  onGroupFilterChange: (g: string) => void;
  availableGroups: string[];
  sortBy: DeviceSortKey;
  onSortByChange: (sort: DeviceSortKey) => void;
  pinnedOnly: boolean;
  onTogglePinnedOnly: () => void;
  selectedCount: number;
  visibleCount: number;
  onSelectAllVisible: () => void;
  onClearSelection: () => void;
  onBulkAction: (action: 'pin' | 'unpin' | 'group' | 'tag' | 'remove', value?: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
}

export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  globalUrl,
  onGlobalUrlChange,
  urlInputMode,
  onUrlInputModeChange,
  onOpenAll,
  searchEngine,
  onSearchEngineChange,
  isResolving,
  lastSearchResult,
  onSelectSearchCandidate,
  onDismissSearchResult,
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
  workspaceOsMode,
  onSetWorkspaceOsMode,
  autoSweep = true,
  onToggleAutoSweep,
  deviceSearch,
  onDeviceSearchChange,
  groupFilter,
  onGroupFilterChange,
  availableGroups,
  sortBy,
  onSortByChange,
  pinnedOnly,
  onTogglePinnedOnly,
  selectedCount,
  visibleCount,
  onSelectAllVisible,
  onClearSelection,
  onBulkAction,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
}) => {
  const [bulkValue, setBulkValue] = useState('');
  const activeBrowsers = realtime?.activeBrowsers ?? 0;
  const totalBrowseMs = realtime?.totalBrowseMs ?? 0;
  const trimmedInput = globalUrl.trim();
  const isNameSearch =
    urlInputMode === 'auto_search' &&
    Boolean(trimmedInput) &&
    !looksLikeUrlOrDomain(trimmedInput);

  const handleUrlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onOpenAll();
  };

  return (
    <div className="border-b border-neutral-200 dark:border-neutral-800/80 bg-white/80 dark:bg-[#0f131b]/80 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 space-y-2.5">
        {/* Row 1: Broadcast URL / Automatic Search Bar */}
        <form
          onSubmit={handleUrlSubmit}
          className="flex flex-col sm:flex-row sm:items-center gap-2"
        >
          <div className="relative flex-1 min-w-0">
            {isResolving ? (
              <Loader2
                className="w-4 h-4 text-blue-600 dark:text-blue-400 animate-spin absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            ) : isNameSearch ? (
              <Search
                className="w-4 h-4 text-blue-600 dark:text-blue-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            ) : (
              <Globe
                className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
            )}
            <input
              type="text"
              value={globalUrl}
              onChange={(e) => onGlobalUrlChange(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData?.getData('text')?.trim();
                if (!pasted) return;
                e.preventDefault();
                onGlobalUrlChange(pasted);
                onOpenAll(pasted);
              }}
              aria-label={urlInputMode === 'direct' ? 'Direct URL' : 'Broadcast URL or website name'}
              placeholder={
                urlInputMode === 'direct'
                  ? 'Paste or enter direct URL to browse live (e.g. https://stripe.com)'
                  : 'Paste URL or website name to search & browse live (e.g. Stripe, Nike)'
              }
              className="w-full min-h-[40px] pl-9 pr-3 text-xs sm:text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:border-blue-600 dark:focus:border-blue-500 transition-colors"
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="URL input mode"
              className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl shrink-0"
            >
              <button
                type="button"
                onClick={() => onUrlInputModeChange('direct')}
                aria-pressed={urlInputMode === 'direct'}
                className={`min-h-[30px] px-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  urlInputMode === 'direct'
                    ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <Globe className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Direct URL</span>
              </button>
              <button
                type="button"
                onClick={() => onUrlInputModeChange('auto_search')}
                aria-pressed={urlInputMode === 'auto_search'}
                className={`min-h-[30px] px-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  urlInputMode === 'auto_search'
                    ? 'bg-white dark:bg-[#1a202c] text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Automatic Search</span>
              </button>
            </div>

            {urlInputMode === 'auto_search' && (
              <select
                value={searchEngine}
                onChange={(e) => onSearchEngineChange(e.target.value as SearchEngineOption)}
                aria-label="Search engine"
                className="min-h-[40px] px-2.5 text-xs font-medium bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-700 dark:text-neutral-300 focus:outline-none focus:border-blue-600 cursor-pointer shrink-0"
              >
                <option value="all">All engines</option>
                <option value="google">Google</option>
                <option value="bing">Bing</option>
                <option value="safari">Safari</option>
                <option value="duckduckgo">DuckDuckGo</option>
              </select>
            )}

            <button
              type="submit"
              disabled={isResolving || !trimmedInput}
              className={`min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isNameSearch
                  ? 'bg-blue-600 hover:bg-blue-700 text-white'
                  : 'bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-200'
              }`}
            >
              {isResolving
                ? 'Searching…'
                : isNameSearch
                  ? 'Search & browse'
                  : deviceCount === 0
                    ? 'Launch & open'
                    : 'Open all'}
            </button>
          </div>
        </form>

        {/* Row 2: Workspace Filters, Search/Group/Sort & Utility Controls (stacks cleanly on narrow viewports) */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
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
                  className={`min-h-[28px] px-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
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
                  className={`min-h-[28px] px-2.5 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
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
                className={`min-h-[28px] min-w-[30px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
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
                className={`min-h-[28px] min-w-[30px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                  layoutMode === 'list'
                    ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>

            {deviceCount > 0 && (
              <>
                <div className="relative flex-1 sm:flex-none min-w-[150px]">
                  <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={deviceSearch}
                    onChange={(e) => onDeviceSearchChange(e.target.value)}
                    placeholder="Filter devices/tags…"
                    aria-label="Search open devices"
                    className="w-full sm:w-40 min-h-[36px] pl-8 pr-2.5 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
                  />
                </div>

                {availableGroups.length > 0 && (
                  <select
                    value={groupFilter}
                    onChange={(e) => onGroupFilterChange(e.target.value)}
                    aria-label="Filter by group"
                    className="min-h-[36px] px-2.5 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-700 dark:text-neutral-300 cursor-pointer"
                  >
                    <option value="all">All groups</option>
                    {availableGroups.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                )}

                <select
                  value={sortBy}
                  onChange={(e) => onSortByChange(e.target.value as DeviceSortKey)}
                  aria-label="Sort devices"
                  className="min-h-[36px] px-2.5 text-xs bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-700 dark:text-neutral-300 cursor-pointer"
                >
                  <option value="newest">Sort: Default</option>
                  <option value="pinned">Sort: Pinned first</option>
                  <option value="activeTime">Sort: Most engaged</option>
                  <option value="name">Sort: Name A–Z</option>
                </select>

                <button
                  type="button"
                  onClick={onTogglePinnedOnly}
                  aria-pressed={pinnedOnly}
                  title="Show pinned devices only"
                  className={`min-h-[36px] px-2.5 text-xs font-medium rounded-xl border inline-flex items-center gap-1 cursor-pointer ${
                    pinnedOnly
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white dark:bg-[#131720] border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Pin className="w-3.5 h-3.5" />
                  <span>Pinned</span>
                </button>
              </>
            )}

            {deviceCount > 0 && onSetWorkspaceOsMode && (
              <div
                role="group"
                aria-label="Device screen view"
                className="inline-flex items-center p-1 bg-neutral-100 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl"
              >
                <button
                  type="button"
                  onClick={() => onSetWorkspaceOsMode('home')}
                  className={`min-h-[28px] px-2 text-xs font-medium rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    workspaceOsMode === 'home'
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  <Home className="w-3.5 h-3.5" />
                  <span>Apps</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSetWorkspaceOsMode('browser')}
                  className={`min-h-[28px] px-2 text-xs font-medium rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    workspaceOsMode === 'browser'
                      ? 'bg-white dark:bg-[#1a202c] text-neutral-900 dark:text-neutral-50 shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Web</span>
                </button>
              </div>
            )}

            {deviceCount > 0 && onToggleAutoSweep && (
              <button
                type="button"
                onClick={onToggleAutoSweep}
                aria-pressed={autoSweep}
                className={`min-h-[36px] px-2.5 text-xs font-medium rounded-xl border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  autoSweep
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
                    : 'bg-white dark:bg-[#131720] border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                }`}
              >
                <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
                <span>{autoSweep ? 'Auto-scroll' : 'Paused'}</span>
              </button>
            )}
          </div>

          {/* Right Controls: Presets, Live Counter, Undo/Redo, Clear, Bridge, Theme */}
          <div className="flex flex-wrap items-center gap-2">
            {(canUndo || canRedo) && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title="Undo last bulk or clear action (Ctrl/Cmd+Z)"
                  aria-label="Undo"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 disabled:opacity-35 rounded-xl text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  title="Redo (Ctrl/Cmd+Shift+Z)"
                  aria-label="Redo"
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 disabled:opacity-35 rounded-xl text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onOpenPresets}
              className="min-h-[36px] px-3 text-xs font-medium bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Presets</span>
              {presetCount > 0 && (
                <span className="font-mono tabular-nums text-[11px] text-neutral-500">
                  ({presetCount})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onOpenAnalytics}
              title={
                liveFrameCount !== undefined && deviceCount > liveFrameCount
                  ? `${liveFrameCount} viewports live on screen · ${deviceCount} total devices`
                  : 'View live analytics'
              }
              className="min-h-[36px] px-3 text-xs font-mono tabular-nums bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-xl inline-flex items-center gap-2 transition-colors cursor-pointer"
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
                <span className="hidden sm:inline text-neutral-400">
                  {formatDuration(totalBrowseMs)}
                </span>
              )}
            </button>

            {deviceCount > 0 && onClearAll && (
              <button
                type="button"
                onClick={onClearAll}
                aria-label="Clear all devices"
                className="min-h-[36px] px-2.5 text-xs font-medium bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:border-red-300 dark:hover:border-red-900 hover:text-red-600 dark:hover:text-red-400 text-neutral-600 dark:text-neutral-300 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenBridge}
              aria-label="Bridge settings"
              className="min-h-[36px] min-w-[36px] flex items-center justify-center bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-xl transition-colors cursor-pointer"
            >
              <Plug className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="min-h-[36px] min-w-[36px] flex items-center justify-center bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-xl transition-colors cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Bulk Selection Bar (appears when devices are selected or user triggers select) */}
        {(selectedCount > 0 || deviceCount > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={selectedCount >= visibleCount && visibleCount > 0 ? onClearSelection : onSelectAllVisible}
                className="min-h-[30px] px-2.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0b0e14] text-neutral-700 dark:text-neutral-300 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckSquare className="w-3.5 h-3.5 text-blue-500" />
                <span>
                  {selectedCount > 0
                    ? `${selectedCount} selected`
                    : `Select all (${visibleCount})`}
                </span>
              </button>
              {selectedCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onBulkAction('pin')}
                    className="min-h-[30px] px-2 text-xs rounded-lg bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Pin className="w-3 h-3" /> Pin
                  </button>
                  <button
                    type="button"
                    onClick={() => onBulkAction('unpin')}
                    className="min-h-[30px] px-2 text-xs rounded-lg bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 cursor-pointer"
                  >
                    Unpin
                  </button>
                  <input
                    type="text"
                    value={bulkValue}
                    onChange={(e) => setBulkValue(e.target.value)}
                    placeholder="Group or tag…"
                    aria-label="Bulk group or tag label"
                    className="w-32 min-h-[30px] px-2 text-xs bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-lg text-neutral-900 dark:text-neutral-100"
                  />
                  <button
                    type="button"
                    disabled={!bulkValue.trim()}
                    onClick={() => {
                      onBulkAction('group', bulkValue.trim());
                      setBulkValue('');
                    }}
                    className="min-h-[30px] px-2 text-xs rounded-lg bg-blue-600 disabled:opacity-40 text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FolderPlus className="w-3 h-3" /> Group
                  </button>
                  <button
                    type="button"
                    disabled={!bulkValue.trim()}
                    onClick={() => {
                      onBulkAction('tag', bulkValue.trim());
                      setBulkValue('');
                    }}
                    className="min-h-[30px] px-2 text-xs rounded-lg bg-neutral-900 dark:bg-neutral-100 disabled:opacity-40 text-white dark:text-neutral-900 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Tag className="w-3 h-3" /> Tag
                  </button>
                  <button
                    type="button"
                    onClick={() => onBulkAction('remove')}
                    className="min-h-[30px] px-2.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" /> Remove ({selectedCount})
                  </button>
                  <button
                    type="button"
                    onClick={onClearSelection}
                    className="min-h-[30px] px-2 text-xs text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    Cancel
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {/* Located website & alternate search matches */}
        {lastSearchResult && !lastSearchResult.isDirectUrl && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-blue-50/80 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-900/60 text-xs">
            <div className="flex items-center flex-wrap gap-x-2 gap-y-1 min-w-0">
              <span className="font-medium text-blue-900 dark:text-blue-200 shrink-0">
                Searched “{lastSearchResult.query}”
                {lastSearchResult.enginesSearched.length > 0
                  ? ` (${lastSearchResult.enginesSearched.join(', ')})`
                  : ''}
                :
              </span>
              {lastSearchResult.results.slice(0, 4).map((item) => {
                const isSelected = item.url === lastSearchResult.resolvedUrl;
                return (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => onSelectSearchCandidate(item.url)}
                    className={`px-2 py-0.5 rounded-lg font-mono text-[11px] transition-colors cursor-pointer truncate max-w-[220px] ${
                      isSelected
                        ? 'bg-blue-600 text-white font-medium'
                        : 'bg-white/80 dark:bg-[#131720] text-neutral-700 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-800 hover:border-blue-500'
                    }`}
                  >
                    {item.domain}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={onDismissSearchResult}
              aria-label="Dismiss search results"
              className="p-1 rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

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
