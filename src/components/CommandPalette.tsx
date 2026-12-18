import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BarChart2,
  Bookmark,
  Contrast,
  Globe,
  Moon,
  Play,
  Plug,
  Plus,
  RotateCcw,
  RotateCw,
  Search,
  Smartphone,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type { DeviceSession } from '../types.ts';
import type { ActiveSection } from './Header.tsx';
import { useDialogA11y } from '../lib/focusTrap.ts';

interface CommandAction {
  id: string;
  label: string;
  hint?: string;
  shortcut?: string;
  category: 'Navigation' | 'Workspace' | 'Devices';
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  devices: DeviceSession[];
  onNavigateSection: (sec: ActiveSection) => void;
  onOpenAddDevice: () => void;
  onOpenPresets: () => void;
  onLaunchDemo: () => void;
  onToggleTheme: () => void;
  onToggleHighContrast: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onFocusDevice: (id: string) => void;
  onInspectDevice: (device: DeviceSession) => void;
  onRequestClearAll: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  devices,
  onNavigateSection,
  onOpenAddDevice,
  onOpenPresets,
  onLaunchDemo,
  onToggleTheme,
  onToggleHighContrast,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onFocusDevice,
  onInspectDevice,
  onRequestClearAll,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useDialogA11y(open, panelRef, onClose);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const base: CommandAction[] = [
      {
        id: 'nav-devices',
        label: 'Go to Devices Workspace',
        shortcut: 'G then D',
        category: 'Navigation',
        icon: <Smartphone className="w-4 h-4" />,
        run: () => {
          onNavigateSection('devices');
          onClose();
        },
      },
      {
        id: 'nav-analytics',
        label: 'Go to Analytics Panel',
        shortcut: 'G then A',
        category: 'Navigation',
        icon: <BarChart2 className="w-4 h-4" />,
        run: () => {
          onNavigateSection('analytics');
          onClose();
        },
      },
      {
        id: 'nav-search',
        label: 'Go to Search Console',
        shortcut: 'G then S',
        category: 'Navigation',
        icon: <Globe className="w-4 h-4" />,
        run: () => {
          onNavigateSection('search_console');
          onClose();
        },
      },
      {
        id: 'nav-scraper',
        label: 'Go to Scraper Builder',
        category: 'Navigation',
        icon: <Terminal className="w-4 h-4" />,
        run: () => {
          onNavigateSection('scraper');
          onClose();
        },
      },
      {
        id: 'nav-bridge',
        label: 'Go to Bridge & RBAC Settings',
        category: 'Navigation',
        icon: <Plug className="w-4 h-4" />,
        run: () => {
          onNavigateSection('setup');
          onClose();
        },
      },
      {
        id: 'act-add',
        label: 'Add new phone or batch fleet',
        shortcut: 'N',
        category: 'Workspace',
        icon: <Plus className="w-4 h-4" />,
        run: () => {
          onClose();
          onOpenAddDevice();
        },
      },
      {
        id: 'act-demo',
        label: 'Launch 3 Simulated Demo Devices',
        hint: 'iPhone 16 Pro, Pixel 9 Pro, Galaxy S25',
        category: 'Workspace',
        icon: <Sparkles className="w-4 h-4 text-blue-500" />,
        run: () => {
          onClose();
          onLaunchDemo();
        },
      },
      {
        id: 'act-presets',
        label: 'Open Session Presets & Import',
        category: 'Workspace',
        icon: <Bookmark className="w-4 h-4" />,
        run: () => {
          onClose();
          onOpenPresets();
        },
      },
      {
        id: 'act-theme',
        label: 'Toggle Light / Dark theme',
        category: 'Workspace',
        icon: <Moon className="w-4 h-4" />,
        run: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: 'act-hc',
        label: 'Toggle High-Contrast Accessibility Mode',
        category: 'Workspace',
        icon: <Contrast className="w-4 h-4" />,
        run: () => {
          onToggleHighContrast();
          onClose();
        },
      },
    ];

    if (canUndo) {
      base.push({
        id: 'act-undo',
        label: 'Undo last bulk / clear action',
        shortcut: 'Ctrl/Cmd+Z',
        category: 'Workspace',
        icon: <RotateCcw className="w-4 h-4" />,
        run: () => {
          onUndo();
          onClose();
        },
      });
    }
    if (canRedo) {
      base.push({
        id: 'act-redo',
        label: 'Redo last undone action',
        shortcut: 'Ctrl/Cmd+Shift+Z',
        category: 'Workspace',
        icon: <RotateCw className="w-4 h-4" />,
        run: () => {
          onRedo();
          onClose();
        },
      });
    }
    if (devices.length > 0) {
      base.push({
        id: 'act-clear',
        label: `Clear all devices (${devices.length})`,
        category: 'Workspace',
        icon: <Trash2 className="w-4 h-4 text-red-500" />,
        run: () => {
          onClose();
          onRequestClearAll();
        },
      });
    }

    for (const dev of devices.slice(0, 20)) {
      base.push({
        id: `focus-${dev.id}`,
        label: `Focus: ${dev.name}`,
        hint: dev.current_url,
        category: 'Devices',
        icon: <Play className="w-3.5 h-3.5 text-emerald-500" />,
        run: () => {
          onNavigateSection('devices');
          onFocusDevice(dev.id);
          onClose();
        },
      });
      base.push({
        id: `inspect-${dev.id}`,
        label: `Inspect details: ${dev.name}`,
        hint: `${dev.locale || 'en-US'} · ${dev.proxyRegion || 'Direct'}`,
        category: 'Devices',
        icon: <Activity className="w-3.5 h-3.5 text-blue-500" />,
        run: () => {
          onNavigateSection('devices');
          onInspectDevice(dev);
          onClose();
        },
      });
    }

    return base;
  }, [
    devices,
    canUndo,
    canRedo,
    onNavigateSection,
    onClose,
    onOpenAddDevice,
    onLaunchDemo,
    onOpenPresets,
    onToggleTheme,
    onToggleHighContrast,
    onUndo,
    onRedo,
    onRequestClearAll,
    onFocusDevice,
    onInspectDevice,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions.slice(0, 14);
    return actions
      .filter(
        (a) =>
          a.label.toLowerCase().includes(q) ||
          (a.hint && a.hint.toLowerCase().includes(q)) ||
          a.category.toLowerCase().includes(q)
      )
      .slice(0, 18);
  }, [actions, query]);

  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open || filtered.length === 0) return;
    const target = listRef.current?.querySelector(`[data-cmd-idx="${selectedIdx}"]`);
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ block: 'nearest' });
    }
  }, [open, selectedIdx, filtered.length]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 backdrop-blur-xs pt-16 sm:pt-24 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="w-full max-w-xl bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-neutral-200 dark:border-neutral-800">
          <Search className="w-4 h-4 text-neutral-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (filtered.length === 0) return;
                setSelectedIdx((i) => Math.min(filtered.length - 1, Math.max(0, i) + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (filtered.length === 0) return;
                setSelectedIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter' && filtered[selectedIdx]) {
                e.preventDefault();
                filtered[selectedIdx].run();
              }
            }}
            placeholder="Jump to panel, inspect device, launch demo fleet, or run action..."
            className="flex-1 bg-transparent text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div ref={listRef} className="max-h-80 overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800/70">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-neutral-500">
              No matching commands or devices found.
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                data-cmd-idx={idx}
                onClick={item.run}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                  idx === selectedIdx
                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                    : 'text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800/50'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-neutral-500 dark:text-neutral-400 shrink-0">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-medium truncate">{item.label}</div>
                    {item.hint && (
                      <div className="text-[11px] font-mono text-neutral-400 truncate">
                        {item.hint}
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-400">
                    {item.category}
                  </span>
                  {item.shortcut && (
                    <kbd className="px-1.5 py-0.5 text-[10px] font-mono bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded">
                      {item.shortcut}
                    </kbd>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="px-4 py-2 bg-neutral-50 dark:bg-[#0b0e14] border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-[11px] text-neutral-500 font-mono">
          <span>Use ↑ ↓ and Enter to execute</span>
          <span>Ctrl / Cmd + K · Esc to close</span>
        </div>
      </div>
    </div>
  );
};
