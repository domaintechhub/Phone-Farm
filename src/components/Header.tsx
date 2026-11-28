import React from 'react';

export type ActiveSection = 'devices' | 'analytics' | 'scraper' | 'setup';

interface HeaderProps {
  activeSection: ActiveSection;
  onNavigate: (section: ActiveSection) => void;
  onAddPhone: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeSection,
  onNavigate,
  onAddPhone,
}) => {
  const navItems: Array<{ id: ActiveSection; label: string; hideOnMobile?: boolean }> = [
    { id: 'devices', label: 'Devices' },
    { id: 'analytics', label: 'Analytics' },
    { id: 'scraper', label: 'Scraper' },
    { id: 'setup', label: 'Bridge', hideOnMobile: true },
  ];

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-neutral-200 dark:border-neutral-800/80 bg-white/90 dark:bg-[#0b0e14]/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8">
        <a
          href="#devices"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('devices');
          }}
          className="font-display text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-50 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 rounded"
        >
          PhoneFarm
        </a>

        <nav aria-label="Primary" className="flex items-center gap-4 sm:gap-7 overflow-x-auto no-scrollbar">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`${
                item.hideOnMobile ? 'hidden sm:inline-block' : ''
              } text-sm font-medium whitespace-nowrap shrink-0 py-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600 ${
                activeSection === item.id
                  ? 'text-neutral-900 dark:text-neutral-50 underline underline-offset-8 decoration-2 decoration-blue-600'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onAddPhone}
            className="min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 active:scale-[0.98] rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            Add phone
          </button>
        </div>
      </div>
    </header>
  );
};
