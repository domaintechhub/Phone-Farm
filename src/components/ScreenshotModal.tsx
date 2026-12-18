import React, { useRef } from 'react';
import { Download, X } from 'lucide-react';
import type { DeviceSession } from '../types.ts';
import { api } from '../lib/api.ts';
import { useDialogA11y } from '../lib/focusTrap.ts';

interface ScreenshotModalProps {
  device: DeviceSession | null;
  onClose: () => void;
}

export const ScreenshotModal: React.FC<ScreenshotModalProps> = ({ device, onClose }) => {
  const panelRef = useRef<HTMLDivElement | null>(null);
  useDialogA11y(Boolean(device), panelRef, onClose);

  if (!device) return null;

  const cssWidth = Math.round(device.screen.width / device.screen.scale);
  const cssHeight = Math.round(device.screen.height / device.screen.scale);

  const handleDownloadHtml = async () => {
    try {
      const res = await fetch(api.proxyUrl(device.id, device.current_url));
      const html = await res.text();
      const blob = new Blob([html], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${device.model.toLowerCase().replace(/\s+/g, '-')}-snapshot.html`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore download error
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="snapshot-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="w-full sm:max-w-lg bg-white dark:bg-[#131720] border-t sm:border border-neutral-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-2xl p-6 shadow-xl max-h-[90vh] flex flex-col"
      >
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1.5 bg-neutral-300 dark:bg-neutral-700 rounded-full mx-auto -mt-2 mb-4 shrink-0"
        />

        <div className="flex items-start justify-between gap-4 mb-4 shrink-0">
          <div className="min-w-0">
            <h2
              id="snapshot-title"
              className="font-display text-base font-semibold text-neutral-900 dark:text-neutral-50 truncate"
            >
              {device.name} Snapshot
            </h2>
            <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
              {cssWidth}×{cssHeight} · {device.current_url}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close snapshot"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex justify-center bg-neutral-100 dark:bg-[#0b0e14] rounded-xl p-4 overflow-auto">
          <div
            className="bg-white rounded-xl overflow-hidden border border-neutral-200 dark:border-neutral-800 shadow-xs shrink-0"
            style={{
              width: `${Math.min(cssWidth, 320)}px`,
              aspectRatio: `${cssWidth} / ${cssHeight}`,
            }}
          >
            {device.kind === 'real' && device.lastFramePng ? (
              <img
                src={`data:image/png;base64,${device.lastFramePng}`}
                alt={`${device.name} snapshot`}
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
              />
            ) : (
              <iframe
                src={api.proxyUrl(device.id, device.current_url)}
                title={`${device.name} snapshot preview`}
                className="w-full h-full border-0 bg-white"
                sandbox="allow-scripts allow-same-origin"
              />
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-4 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownloadHtml}
            className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-xl flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Save HTML snapshot</span>
          </button>
        </div>
      </div>
    </div>
  );
};
