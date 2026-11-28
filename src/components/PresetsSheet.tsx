import React, { useEffect, useState } from 'react';
import { Bookmark, Play, Trash2, X } from 'lucide-react';
import type { DeviceSession, SessionPreset } from '../types.ts';

interface PresetsSheetProps {
  isOpen: boolean;
  presets: SessionPreset[];
  currentDevices: DeviceSession[];
  onClose: () => void;
  onSavePreset: (name: string) => void;
  onRestorePreset: (preset: SessionPreset) => Promise<void>;
  onDeletePreset: (id: string) => void;
}

export const PresetsSheet: React.FC<PresetsSheetProps> = ({
  isOpen,
  presets,
  currentDevices,
  onClose,
  onSavePreset,
  onRestorePreset,
  onDeletePreset,
}) => {
  const [name, setName] = useState('');
  const [restoringId, setRestoringId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setRestoringId(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (currentDevices.length === 0) return;
    const trimmed = name.trim() || `Preset #${presets.length + 1}`;
    onSavePreset(trimmed);
    setName('');
  };

  const handleRestore = async (preset: SessionPreset) => {
    setRestoringId(preset.id);
    try {
      await onRestorePreset(preset);
      onClose();
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="presets-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !restoringId) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[90dvh] overflow-y-auto bg-white dark:bg-[#131720] border-t sm:border border-neutral-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-2xl p-6 shadow-xl">
        {/* Mobile sheet drag handle */}
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1.5 bg-neutral-300 dark:bg-neutral-700 rounded-full mx-auto -mt-2 mb-4"
        />

        <div className="flex items-center justify-between gap-4 mb-5">
          <div>
            <h2
              id="presets-sheet-title"
              className="font-display text-lg font-semibold text-neutral-900 dark:text-neutral-50"
            >
              Session presets
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Save open devices and their URLs to restore your layout anytime.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(restoringId)}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Save current workspace layout */}
        <form
          onSubmit={handleSave}
          className="p-4 rounded-xl bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 space-y-3 mb-5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
              Save current workspace
            </span>
            <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400">
              {currentDevices.length} {currentDevices.length === 1 ? 'device' : 'devices'} open
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={currentDevices.length === 0 || Boolean(restoringId)}
              placeholder={
                currentDevices.length === 0
                  ? 'Launch at least one phone to save'
                  : `Preset #${presets.length + 1} (e.g. Storefront QA)`
              }
              aria-label="Preset name"
              className="flex-1 min-w-0 min-h-[42px] px-3 text-sm bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 disabled:opacity-50 focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={currentDevices.length === 0 || Boolean(restoringId)}
              className="min-h-[42px] px-4 py-2 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Save</span>
            </button>
          </div>
        </form>

        {/* Saved presets list */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
              Saved presets ({presets.length})
            </h3>
          </div>

          {presets.length === 0 ? (
            <div className="py-8 px-4 text-center rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400">
              No session presets saved yet. Save your active phones and URLs above to restore them with one click.
            </div>
          ) : (
            <div className="space-y-2.5">
              {presets.map((preset) => {
                const isRestoring = restoringId === preset.id;
                return (
                  <div
                    key={preset.id}
                    className="p-3.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0b0e14] flex flex-col gap-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                          {preset.name}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 mt-0.5">
                          {preset.devices.length} {preset.devices.length === 1 ? 'device' : 'devices'} ·{' '}
                          {new Date(preset.createdAt).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleRestore(preset)}
                          disabled={Boolean(restoringId)}
                          className="min-h-[36px] px-3 py-1.5 inline-flex items-center gap-1.5 text-xs font-medium text-white bg-neutral-900 dark:bg-neutral-100 dark:text-neutral-900 hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-3 h-3 fill-current" />
                          <span>{isRestoring ? 'Restoring…' : 'Restore'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeletePreset(preset.id)}
                          disabled={Boolean(restoringId)}
                          aria-label={`Delete preset ${preset.name}`}
                          title="Delete preset"
                          className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Preview of devices and URLs in this preset */}
                    <div className="flex flex-col gap-1 pt-1 border-t border-neutral-100 dark:border-neutral-800/80">
                      {preset.devices.slice(0, 4).map((d, idx) => (
                        <div
                          key={`${preset.id}-dev-${idx}`}
                          className="flex items-center justify-between gap-2 text-[11px] font-mono"
                        >
                          <span className="text-neutral-700 dark:text-neutral-300 shrink-0">
                            {d.model}
                          </span>
                          <span className="text-neutral-400 dark:text-neutral-500 truncate">
                            {d.url}
                          </span>
                        </div>
                      ))}
                      {preset.devices.length > 4 && (
                        <div className="text-[11px] font-mono text-neutral-400 dark:text-neutral-500">
                          +{preset.devices.length - 4} more devices
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
