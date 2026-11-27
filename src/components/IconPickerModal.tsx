import React, { useMemo, useState } from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import {
  ICON_CATEGORIES,
  ICON_COLORS,
  ICON_LIBRARY,
  IconCategory,
} from '../services/iconLibrary';

interface IconPickerModalProps {
  open: boolean;
  targetLabel: string;
  currentIcon?: string;
  currentColor?: string;
  onSelect: (iconId: string | undefined, colorId: string | undefined) => void;
  onClose: () => void;
}

export const IconPickerModal: React.FC<IconPickerModalProps> = ({
  open,
  targetLabel,
  currentIcon,
  currentColor,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<IconCategory>('All');
  const [selectedIcon, setSelectedIcon] = useState<string | undefined>(currentIcon);
  const [selectedColor, setSelectedColor] = useState<string>(currentColor || 'default');

  const filteredIcons = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ICON_LIBRARY.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  if (!open) return null;

  const activeColorMeta =
    ICON_COLORS.find((c) => c.id === selectedColor) || ICON_COLORS[0];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              Customize Icon — {targetLabel}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {ICON_LIBRARY.length} vector icons available across {ICON_CATEGORIES.length - 1} categories
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Color Selector */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-950/40">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search icons (e.g. shield, contract, receipt, git, cloud)..."
                className="w-full pl-9 pr-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {ICON_COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  title={c.label}
                  onClick={() => setSelectedColor(c.id)}
                  className={`w-6 h-6 rounded-md flex items-center justify-center border transition-all cursor-pointer ${
                    selectedColor === c.id
                      ? 'border-slate-900 dark:border-white scale-110'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span className={`w-3.5 h-3.5 rounded-sm ${c.swatchClass}`} />
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            {ICON_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors cursor-pointer ${
                  category === cat
                    ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Icon Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {filteredIcons.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No icons match "{query}".
            </div>
          ) : (
            <div className="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-8 gap-2">
              {filteredIcons.map((entry) => {
                const IconComp = entry.component;
                const active = selectedIcon === entry.id;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setSelectedIcon(entry.id)}
                    title={`${entry.label} (${entry.category})`}
                    className={`p-2.5 rounded-md border flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-400'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <IconComp className={`w-5 h-5 ${activeColorMeta.textClass}`} />
                    <span className="text-[10px] text-slate-600 dark:text-slate-400 truncate w-full text-center">
                      {entry.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/40">
          <button
            type="button"
            onClick={() => {
              onSelect(undefined, undefined);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Default</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onSelect(
                  selectedIcon,
                  selectedColor === 'default' ? undefined : selectedColor,
                );
                onClose();
              }}
              className="px-4 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
            >
              Apply Icon
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
