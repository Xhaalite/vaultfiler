import React, { useState } from 'react';
import {
  Bot,
  Cloud,
  CloudOff,
  FolderPlus,
  HardDrive,
  Lock,
  Moon,
  Palette,
  SlidersHorizontal,
  Star,
  Sun,
  Tag,
  Trash2,
  Unlock,
} from 'lucide-react';
import { ActiveTab, SyncConfig, UISettings, VaultFile, VaultFolder } from '../types/vault';
import { formatBytes } from '../services/seedWorkspace';
import { VaultIcon } from './VaultIcon';

export type SidebarFilter =
  | { kind: 'all' }
  | { kind: 'starred' }
  | { kind: 'encrypted' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'tag'; tag: string };

interface SidebarProps {
  folders: VaultFolder[];
  files: VaultFile[];
  activeFilter: SidebarFilter;
  onSelectFilter: (filter: SidebarFilter) => void;
  onCreateFolder: (name: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onCustomizeFolderIcon: (folder: VaultFolder) => void;
  uiSettings: UISettings;
  onToggleTheme: () => void;
  onOpenCustomize: () => void;
  vaultUnlocked: boolean;
  hasCanary: boolean;
  onOpenLockModal: () => void;
  onLockVault: () => void;
  syncConfig: SyncConfig;
  pendingSyncCount: number;
  onOpenCloudSettings: () => void;
  assistantOpen: boolean;
  onToggleAssistant: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
}

const APP_NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'explorer', label: 'Explorer' },
  { id: 'search-ocr', label: 'Search & OCR' },
  { id: 'batch', label: 'Batch Studio' },
  { id: 'reports', label: 'Reports' },
  { id: 'cloud-security', label: 'Cloud & Security' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  folders,
  files,
  activeFilter,
  onSelectFilter,
  onCreateFolder,
  onDeleteFolder,
  onCustomizeFolderIcon,
  uiSettings,
  onToggleTheme,
  onOpenCustomize,
  vaultUnlocked,
  hasCanary,
  onOpenLockModal,
  onLockVault,
  syncConfig,
  pendingSyncCount,
  onOpenCloudSettings,
  assistantOpen,
  onToggleAssistant,
  mobileOpen,
  onCloseMobile,
  activeTab,
  onSelectTab,
}) => {
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const allTags = Array.from(new Set(files.flatMap((f) => f.tags))).sort((a, b) =>
    a.localeCompare(b),
  );
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  const encryptedCount = files.filter((f) => f.encryptionStatus === 'encrypted').length;
  const starredCount = files.filter((f) => f.starred).length;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    onCreateFolder(trimmed);
    setNewFolderName('');
    setCreatingFolder(false);
  };

  return (
    <aside className={`${mobileOpen ? 'fixed top-14 bottom-0 left-0 z-40 flex w-72 shadow-xl' : 'hidden'} md:static md:z-auto md:flex md:w-64 md:shadow-none shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex-col justify-between select-none`}>
      <div className="min-h-0 flex-1 p-4 space-y-6 overflow-y-auto">
        <button
          type="button"
          onClick={onCloseMobile}
          className="md:hidden ml-auto block px-2 py-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
        >
          Close
        </button>
        <nav className="md:hidden" aria-label="Application sections">
          <div className="px-2 mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Navigation
          </div>
          <div className="space-y-0.5">
            {APP_NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                aria-current={activeTab === item.id ? 'page' : undefined}
                className={`w-full px-2.5 py-2 text-left text-sm rounded-md ${
                  activeTab === item.id
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-medium'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>
        {/* Quick Views */}
        <div>
          <div className="px-2 mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Workspace Views
          </div>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => onSelectFilter({ kind: 'all' })}
              className={`w-full flex items-center justify-between px-2.5 py-2 text-sm rounded-md transition-colors cursor-pointer ${
                activeFilter.kind === 'all'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-medium'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <HardDrive className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
                <span className="truncate">All Local Files</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {files.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectFilter({ kind: 'starred' })}
              className={`w-full flex items-center justify-between px-2.5 py-2 text-sm rounded-md transition-colors cursor-pointer ${
                activeFilter.kind === 'starred'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-medium'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Star className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
                <span className="truncate">Starred</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {starredCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onSelectFilter({ kind: 'encrypted' })}
              className={`w-full flex items-center justify-between px-2.5 py-2 text-sm rounded-md transition-colors cursor-pointer ${
                activeFilter.kind === 'encrypted'
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-medium'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Lock className="w-4 h-4 shrink-0 text-slate-500 dark:text-slate-400" />
                <span className="truncate">Encrypted Vault</span>
              </span>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {encryptedCount}
              </span>
            </button>
          </div>
        </div>

        {/* Folders */}
        <div>
          <div className="px-2 mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Folders
            </span>
            <button
              type="button"
              onClick={() => setCreatingFolder((v) => !v)}
              title="New Folder"
              className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded transition-colors cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>

          {creatingFolder && (
            <form onSubmit={handleCreateSubmit} className="mb-2 px-1">
              <input
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Folder name..."
                className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </form>
          )}

          <div className="space-y-0.5">
            {folders.map((folder) => {
              const count = files.filter((f) => f.folderId === folder.id).length;
              const isSelected =
                activeFilter.kind === 'folder' && activeFilter.folderId === folder.id;
              return (
                <div
                  key={folder.id}
                  className={`group flex items-center justify-between px-2.5 py-1.5 text-sm rounded-md transition-colors ${
                    isSelected
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-medium'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectFilter({ kind: 'folder', folderId: folder.id })}
                    className="flex items-center gap-2.5 truncate flex-1 text-left cursor-pointer"
                  >
                    <VaultIcon
                      kind="folder"
                      customIcon={folder.customIcon}
                      customIconColor={folder.customIconColor}
                    />
                    <span className="truncate">{folder.name}</span>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onCustomizeFolderIcon(folder)}
                      title="Customize folder icon"
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 transition-opacity cursor-pointer"
                    >
                      <Palette className="w-3 h-3" />
                    </button>
                    <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                      {count}
                    </span>
                    {count === 0 && (
                      <button
                        type="button"
                        onClick={() => onDeleteFolder(folder.id)}
                        title="Delete empty folder"
                        className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Custom Tags */}
        <div>
          <div className="px-2 mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            Custom Tags
          </div>
          {allTags.length === 0 ? (
            <p className="px-2 text-xs text-slate-400 dark:text-slate-500">No tags assigned yet</p>
          ) : (
            <div className="space-y-0.5">
              {allTags.map((tag) => {
                const count = files.filter((f) => f.tags.includes(tag)).length;
                const isSelected = activeFilter.kind === 'tag' && activeFilter.tag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onSelectFilter({ kind: 'tag', tag })}
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 text-sm rounded-md transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-100 dark:bg-slate-800 text-slate-950 dark:text-white font-medium'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <Tag className="w-3.5 h-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                      <span className="truncate">{tag}</span>
                    </span>
                    <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-slate-500">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Desktop Controls: Vault Status, Cloud Mode, Theme & Customize */}
      <div className="shrink-0 p-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 bg-slate-50/70 dark:bg-slate-900/80">
        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400 px-1">
          <span>Local Storage</span>
          <span className="font-mono tabular-nums font-medium text-slate-800 dark:text-slate-200">
            {formatBytes(totalBytes)}
          </span>
        </div>

        <button
          type="button"
          onClick={vaultUnlocked ? onLockVault : onOpenLockModal}
          className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2">
            {vaultUnlocked ? (
              <Unlock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            )}
            <span>
              {vaultUnlocked
                ? 'Vault Key Unlocked'
                : hasCanary
                  ? 'Unlock Vault Key'
                  : 'Set Master Passphrase'}
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenCloudSettings}
          className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 truncate">
            {syncConfig.enabled ? (
              <Cloud className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
            ) : (
              <CloudOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <span className="truncate">
              {syncConfig.enabled ? 'Cloud Sync On' : 'Local-First Mode'}
            </span>
          </span>
          {pendingSyncCount > 0 && (
            <span className="font-mono tabular-nums text-[11px] text-amber-600 dark:text-amber-400">
              {pendingSyncCount} queued
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleAssistant}
          className={`w-full flex items-center justify-between px-2.5 py-2 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
            assistantOpen
              ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700/70'
          }`}
        >
          <span className="flex items-center gap-2">
            <Bot className="w-3.5 h-3.5" />
            <span>{assistantOpen ? 'Hide AI Assistant' : 'Gemini AI Assistant'}</span>
          </span>
        </button>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            {uiSettings.theme === 'dark' ? (
              <>
                <Sun className="w-3.5 h-3.5" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5" />
                <span>Dark</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenCustomize}
            className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Settings</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
