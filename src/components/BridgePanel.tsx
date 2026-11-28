import React, { useState } from 'react';
import { getApiBase, setApiBase } from '../lib/api.ts';

interface BridgePanelProps {
  onEndpointChanged: () => void;
}

export const BridgePanel: React.FC<BridgePanelProps> = ({ onEndpointChanged }) => {
  const [endpoint, setEndpoint] = useState(() => getApiBase());
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setApiBase(endpoint);
    setSavedMsg(endpoint.trim() ? 'Connected to custom bridge endpoint.' : 'Using built-in Cloud Sandbox backend.');
    onEndpointChanged();
  };

  const handleReset = () => {
    setEndpoint('');
    setApiBase('');
    setSavedMsg('Reset to built-in Cloud Sandbox backend.');
    onEndpointChanged();
  };

  return (
    <section className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-50">
          Device Bridge &amp; Real Hardware
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mt-1 leading-relaxed">
          By default, PhoneFarm runs with its built-in Cloud Sandbox emulator and live server-side scraper. You can also connect a local PhoneFarm host for physical USB Android or Mac WebDriverAgent devices.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 space-y-4"
      >
        <div>
          <label
            htmlFor="bridge-url-input"
            className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5"
          >
            External PhoneFarm API Base URL (optional)
          </label>
          <input
            id="bridge-url-input"
            type="text"
            value={endpoint}
            onChange={(e) => setEndpoint(e.target.value)}
            placeholder="Leave empty for built-in emulator, or enter http://localhost:8000"
            className="w-full min-h-[44px] px-3 text-sm font-mono bg-neutral-50 dark:bg-[#0b0e14] border border-neutral-200 dark:border-neutral-800 rounded-xl text-neutral-900 dark:text-neutral-100 focus:outline-none focus:border-blue-600"
          />
        </div>

        {savedMsg && (
          <p className="text-xs text-blue-600 dark:text-blue-400">{savedMsg}</p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleReset}
            className="min-h-[40px] px-4 py-2 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            Use built-in
          </button>
          <button
            type="submit"
            className="min-h-[40px] px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors cursor-pointer"
          >
            Save endpoint
          </button>
        </div>
      </form>

      <div className="bg-white dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y divide-neutral-200 dark:divide-neutral-800">
        <div className="p-5">
          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
            Real Android Devices
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
            Enable Developer Options and USB Debugging on your Android device, connect via USB with Chrome open, and expose your local ADB bridge or PhoneFarm daemon URL when adding a real device.
          </p>
        </div>

        <div className="p-5">
          <h2 className="font-display text-sm font-semibold text-neutral-900 dark:text-neutral-50">
            Real iPhone / iOS Devices
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
            Start WebDriverAgent or Appium on a paired Mac host (typically listening on{' '}
            <code className="font-mono text-neutral-800 dark:text-neutral-200">
              http://127.0.0.1:8100
            </code>
            ) and provide that URL in the Add device sheet.
          </p>
        </div>
      </div>
    </section>
  );
};
