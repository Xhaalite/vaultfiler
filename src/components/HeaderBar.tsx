import React from 'react';
import { Menu, Upload } from 'lucide-react';
import { AccentPalette, ActiveTab } from '../types/vault';

interface HeaderBarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  onImportClick: () => void;
  onToggleSidebar: () => void;
  accent: AccentPalette;
}

const ACCENT_BUTTON: Record<AccentPalette, string> = {
  cobalt: 'bg-blue-600 hover:bg-blue-700 text-white',
  emerald: 'bg-emerald-600 hover:bg-emerald-700 text-white',
  indigo: 'bg-indigo-600 hover:bg-indigo-700 text-white',
  amber: 'bg-amber-600 hover:bg-amber-700 text-white',
};

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'explorer', label: 'Explorer' },
  { id: 'search-ocr', label: 'Search & OCR' },
  { id: 'batch', label: 'Batch Studio' },
  { id: 'reports', label: 'Reports' },
  { id: 'cloud-security', label: 'Cloud & Security' },
];

export const HeaderBar: React.FC<HeaderBarProps> = ({
  activeTab,
  onSelectTab,
  onImportClick,
  onToggleSidebar,
  accent,
}) => {
  return (
    <header className="h-14 shrink-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8">
      <button
        type="button"
        onClick={onToggleSidebar}
        aria-label="Open navigation menu"
        className="md:hidden shrink-0 p-2 -ml-2 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
      >
        <Menu className="w-5 h-5" />
      </button>
      <button
        type="button"
        onClick={() => onSelectTab('explorer')}
        className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 rounded"
      >
        VaultFiler
      </button>

      <nav className="hidden md:flex flex-1 min-w-0 items-center justify-center gap-3 lg:gap-6 overflow-x-auto">
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-blue-600 ${
                isActive
                  ? 'text-slate-950 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
              {isActive && (
                <span className="absolute inset-x-0 bottom-0 h-0.5 bg-slate-900 dark:bg-slate-100" />
              )}
            </button>
          );
        })}
      </nav>

      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onImportClick}
          className={`inline-flex items-center gap-2 px-2.5 sm:px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${ACCENT_BUTTON[accent]}`}
        >
          <Upload className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Import Files</span>
          <span className="sr-only sm:hidden">Import Files</span>
        </button>
      </div>
    </header>
  );
};
