import React, { useState } from 'react';
import {
  BarChart2,
  Command,
  Contrast,
  Globe,
  Menu,
  Plug,
  Smartphone,
  SquarePlay,
  Terminal,
  X,
} from 'lucide-react';

export type ActiveSection = 'devices' | 'analytics' | 'search_console' | 'scraper' | 'setup';

interface HeaderProps {
  activeSection: ActiveSection;
  onNavigate: (section: ActiveSection) => void;
  onAddPhone: () => void;
  onOpenCommandPalette: () => void;
  highContrast: boolean;
  onToggleHighContrast: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  onNavigate,
  onAddPhone,
  onOpenCommandPalette,
  highContrast,
  onToggleHighContrast,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: Array<{
    id: ActiveSection;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
  }> = [
    { id: 'devices', label: 'Devices', shortLabel: 'Devices', icon: <Smartphone className="w-4 h-4" /> },
    { id: 'analytics', label: 'Analytics', shortLabel: 'Analytics', icon: <BarChart2 className="w-4 h-4" /> },
    { id: 'search_console', label: 'Search Console', shortLabel: 'Search', icon: <Globe className="w-4 h-4" /> },
    { id: 'scraper', label: 'Scraper', shortLabel: 'Scraper', icon: <Terminal className="w-4 h-4" /> },
    { id: 'setup', label: 'Bridge', shortLabel: 'Bridge', icon: <Plug className="w-4 h-4" /> },
  ];

  const handleNav = (id: ActiveSection) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  return (
    <>
      <header className="sticky top-0 z-30 h-14 border-b border-neutral-200 dark:border-neutral-800/80 bg-white/95 dark:bg-[#0b0e14]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6">
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="md:hidden min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <a
              href="#devices"
              onClick={(e) => {
                e.preventDefault();
                handleNav('devices');
              }}
              className="font-display text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 rounded"
            >
              PhoneFarm
            </a>
          </div>

          {/* Desktop Navigation */}
          <nav aria-label="Primary" className="hidden md:flex items-center gap-6">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 ${
                  activeSection === item.id
                    ? 'text-neutral-900 dark:text-neutral-50 underline underline-offset-8 decoration-2 decoration-blue-600'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title="Command palette (Ctrl/Cmd + K)"
              aria-label="Open command palette"
              className="min-h-[36px] px-2.5 text-xs font-mono bg-neutral-100 dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Command className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ctrl+K</span>
            </button>

            <button
              type="button"
              onClick={onToggleHighContrast}
              aria-pressed={highContrast}
              aria-label="Toggle high contrast accessibility mode"
              title="High contrast mode"
              className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                highContrast
                  ? 'bg-neutral-900 dark:bg-yellow-300 text-white dark:text-black border-neutral-900 dark:border-yellow-300'
                  : 'bg-white dark:bg-[#131720] border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800'
              }`}
            >
              <Contrast className="w-4 h-4" />
            </button>

            <a
              href="/phone-lab"
              title="Open standalone Phone Lab"
              className="hidden sm:inline-flex min-h-[36px] px-3 py-1.5 items-center gap-1.5 text-xs font-medium bg-neutral-100 dark:bg-[#131720] border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <SquarePlay className="w-3.5 h-3.5" />
              <span>Phone Lab</span>
            </a>

            <button
              type="button"
              onClick={onAddPhone}
              className="min-h-[36px] px-3.5 py-1.5 text-xs sm:text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.98] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              Add phone
            </button>
          </div>
        </div>

        {/* Mobile Compact Menu Drawer */}
        {mobileMenuOpen && (
          <nav
            aria-label="Mobile menu"
            className="md:hidden border-b border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0f131b] px-4 py-3 grid grid-cols-2 gap-2 shadow-lg"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`min-h-[42px] px-3 rounded-xl flex items-center gap-2 text-xs font-medium cursor-pointer ${
                  activeSection === item.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-neutral-100 dark:bg-[#131720] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
            <a
              href="/phone-lab"
              className="min-h-[42px] px-3 rounded-xl flex items-center gap-2 text-xs font-medium bg-neutral-100 dark:bg-[#131720] text-neutral-700 dark:text-neutral-200"
            >
              <SquarePlay className="w-4 h-4" />
              <span>Phone Lab</span>
            </a>
          </nav>
        )}
      </header>

      {/* Narrow Screen Bottom Navigation Bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white/95 dark:bg-[#0b0e14]/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-5"
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => handleNav(item.id)}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer ${
              activeSection === item.id
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-neutral-500 dark:text-neutral-400'
            }`}
          >
            {item.icon}
            <span>{item.shortLabel}</span>
          </button>
        ))}
      </nav>
    </>
  );
};
