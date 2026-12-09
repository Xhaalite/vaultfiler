import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  CheckSquare,
  FilePlus,
  FolderOpen,
  LayoutGrid,
  List,
  Lock,
  ScanText,
  Search,
  Square,
  Star,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  AccentPalette,
  ExplorerViewMode,
  FileCategory,
  SortDirection,
  SortField,
  TableDensity,
  UISettings,
  VaultFile,
  VaultFolder,
} from '../types/vault';
import { formatBytes, formatDate } from '../services/seedWorkspace';
import { SidebarFilter } from './Sidebar';
import { VaultIcon } from './VaultIcon';

interface FileExplorerProps {
  files: VaultFile[];
  folders: VaultFolder[];
  activeFilter: SidebarFilter;
  selectedIds: string[];
  focusedFileId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  categoryFilter: FileCategory | 'all';
  onCategoryFilterChange: (c: FileCategory | 'all') => void;
  sortField: SortField;
  sortDirection: SortDirection;
  onSortChange: (field: SortField) => void;
  viewMode: ExplorerViewMode;
  onViewModeChange: (mode: ExplorerViewMode) => void;
  uiSettings: UISettings;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onFocusFile: (id: string) => void;
  onToggleStar: (id: string) => void;
  onCustomizeFileIcon: (file: VaultFile) => void;
  onNewNoteClick: () => void;
  onImportFiles: (files: FileList | File[]) => void;
  onImportDirectory: () => void;
  supportsDirectoryPicker: boolean;
  onOpenBatchStudio: () => void;
  onDeleteSelected: () => void;
  assistantOpen: boolean;
  onToggleAssistant: () => void;
}

const ACCENT_RING: Record<AccentPalette, string> = {
  cobalt: 'text-blue-600 dark:text-blue-400',
  emerald: 'text-emerald-600 dark:text-emerald-400',
  indigo: 'text-indigo-600 dark:text-indigo-400',
  amber: 'text-amber-600 dark:text-amber-400',
};

export const FileExplorer: React.FC<FileExplorerProps> = ({
  files,
  folders,
  activeFilter,
  selectedIds,
  focusedFileId,
  searchQuery,
  onSearchChange,
  categoryFilter,
  onCategoryFilterChange,
  sortField,
  sortDirection,
  onSortChange,
  viewMode,
  onViewModeChange,
  uiSettings,
  onToggleSelect,
  onToggleSelectAll,
  onFocusFile,
  onToggleStar,
  onCustomizeFileIcon,
  onNewNoteClick,
  onImportFiles,
  onImportDirectory,
  supportsDirectoryPicker,
  onOpenBatchStudio,
  onDeleteSelected,
  assistantOpen,
  onToggleAssistant,
}) => {
  const [isDragging, setIsDragging] = useState(false);

  const folderNameMap = new Map(folders.map((f) => [f.id, f.name]));

  const scopeTitle = (() => {
    switch (activeFilter.kind) {
      case 'all':
        return 'All Local Files';
      case 'starred':
        return 'Starred Files';
      case 'encrypted':
        return 'Encrypted Vault';
      case 'folder':
        return folderNameMap.get(activeFilter.folderId) || 'Folder';
      case 'tag':
        return `Tag: ${activeFilter.tag}`;
    }
  })();

  const rowPadding = (density: TableDensity) => (density === 'compact' ? 'py-2' : 'py-3');

  const allSelected = files.length > 0 && files.every((f) => selectedIds.includes(f.id));

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="flex-1 min-w-0 flex flex-col bg-slate-50 dark:bg-slate-950 relative"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {isDragging && (
        <div className="absolute inset-4 z-30 rounded-xl border-2 border-dashed border-blue-500 bg-blue-50/90 dark:bg-slate-900/90 flex flex-col items-center justify-center pointer-events-none">
          <Upload className="w-8 h-8 text-blue-600 dark:text-blue-400 mb-2" />
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Drop files to import into {scopeTitle}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Stored locally in IndexedDB with SHA-256 verification
          </p>
        </div>
      )}

      {/* Explorer Header & Toolbar */}
      <div className="px-3 py-3 sm:px-6 sm:py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <span>VaultFiler</span>
              <span aria-hidden="true">/</span>
              <span>{scopeTitle}</span>
            </div>
            <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
              {scopeTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {selectedIds.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={onOpenBatchStudio}
                  className="px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity whitespace-nowrap cursor-pointer"
                >
                  Batch Actions ({selectedIds.length})
                </button>
                <button
                  type="button"
                  onClick={onDeleteSelected}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected
                </button>
              </>
            )}

            <button
              type="button"
              onClick={onNewNoteClick}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
            >
              <FilePlus className="w-3.5 h-3.5" />
              <span>New Document</span>
            </button>

            {supportsDirectoryPicker && (
              <button
                type="button"
                onClick={onImportDirectory}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Mount Folder</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleAssistant}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer ${
                assistantOpen
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>AI Assistant</span>
            </button>
          </div>
        </div>

        {/* Search, Type Filter, Sort & View Controls */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex w-full min-w-0 flex-col items-stretch gap-2 sm:flex-row sm:flex-1 sm:min-w-[260px]">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Filter by filename, tag, or OCR text..."
                className="w-full pl-9 pr-3 py-1.5 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex max-w-full items-center gap-1 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md overflow-x-auto">
              {(['all', 'document', 'image', 'spreadsheet', 'code'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onCategoryFilterChange(cat)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors capitalize whitespace-nowrap cursor-pointer ${
                    categoryFilter === cat
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {cat === 'all' ? 'All Types' : cat}
                </button>
              ))}
            </div>
          </div>

          <div className="flex w-full sm:w-auto items-center justify-between sm:justify-end gap-2 shrink-0">
            <select
              value={sortField}
              onChange={(e) => onSortChange(e.target.value as SortField)}
              aria-label="Sort files by"
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="date">Sort: Date</option>
              <option value="name">Sort: Name</option>
              <option value="type">Sort: Type</option>
              <option value="size">Sort: Size</option>
              <option value="tags">Sort: Tags</option>
            </select>

            <button
              type="button"
              onClick={() => onSortChange(sortField)}
              title={`Direction: ${sortDirection === 'asc' ? 'Ascending' : 'Descending'}`}
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              {sortDirection === 'asc' ? (
                <ArrowUp className="w-3.5 h-3.5" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5" />
              )}
            </button>

            <div className="flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => onViewModeChange('table')}
                title="Table view"
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  viewMode === 'table'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('grid')}
                title="Grid view"
                className={`p-1.5 rounded transition-colors cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-6">
        {files.length === 0 ? (
          <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 p-12 text-center max-w-lg mx-auto mt-10">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No files match the current view
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
              Drag and drop files here, import from disk, or clear active search filters.
            </p>
            <button
              type="button"
              onClick={onNewNoteClick}
              className="mt-4 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 cursor-pointer"
            >
              Create New Document
            </button>
          </div>
        ) : viewMode === 'table' ? (
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/50">
                  <th className="pl-4 pr-2 py-2.5 w-9">
                    <button
                      type="button"
                      onClick={onToggleSelectAll}
                      aria-label="Select all visible files"
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      {allSelected ? (
                        <CheckSquare className={`w-4 h-4 ${ACCENT_RING[uiSettings.accent]}`} />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="px-3 py-2.5">Name</th>
                  <th className="px-3 py-2.5">Type &amp; Tags</th>
                  <th className="px-3 py-2.5">Security</th>
                  {uiSettings.showChecksums && <th className="px-3 py-2.5">SHA-256</th>}
                  <th className="px-3 py-2.5 text-right">Size</th>
                  <th className="pl-3 pr-4 py-2.5 text-right">Modified</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-sm">
                {files.map((file) => {
                  const isSelected = selectedIds.includes(file.id);
                  const isFocused = focusedFileId === file.id;
                  const folderLabel = file.folderId ? folderNameMap.get(file.folderId) : 'Root';

                  return (
                    <tr
                      key={file.id}
                      onClick={() => onFocusFile(file.id)}
                      className={`cursor-pointer transition-colors ${
                        isFocused
                          ? 'bg-blue-50/60 dark:bg-blue-950/30'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td
                        className={`pl-4 pr-2 ${rowPadding(uiSettings.density)}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleSelect(file.id);
                        }}
                      >
                        {isSelected ? (
                          <CheckSquare className={`w-4 h-4 ${ACCENT_RING[uiSettings.accent]}`} />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 dark:text-slate-600" />
                        )}
                      </td>

                      <td className={`px-3 ${rowPadding(uiSettings.density)} max-w-[280px]`}>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCustomizeFileIcon(file);
                            }}
                            title="Customize file icon"
                            className="p-1 -ml-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                          >
                            <VaultIcon
                              kind="file"
                              category={file.category}
                              customIcon={file.customIcon}
                              customIconColor={file.customIconColor}
                            />
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                {file.name}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleStar(file.id);
                                }}
                                aria-label="Toggle star"
                                className="text-slate-300 hover:text-amber-500 dark:text-slate-600 dark:hover:text-amber-400 cursor-pointer shrink-0"
                              >
                                <Star
                                  className={`w-3.5 h-3.5 ${
                                    file.starred
                                      ? 'fill-amber-400 text-amber-400'
                                      : ''
                                  }`}
                                />
                              </button>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {folderLabel}
                              {file.ocrText ? ' · OCR indexed' : ''}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className={`px-3 ${rowPadding(uiSettings.density)} text-xs text-slate-500 dark:text-slate-400`}>
                        <span className="font-mono uppercase text-slate-600 dark:text-slate-300">
                          {file.extension || 'bin'}
                        </span>
                        {file.tags.length > 0 && (
                          <span className="ml-2 text-slate-500 dark:text-slate-400">
                            · {file.tags.join(' · ')}
                          </span>
                        )}
                      </td>

                      <td className={`px-3 ${rowPadding(uiSettings.density)} text-xs whitespace-nowrap`}>
                        {file.encryptionStatus === 'encrypted' ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                            <Lock className="w-3.5 h-3.5" />
                            <span>AES-256-GCM</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                            <Unlock className="w-3.5 h-3.5" />
                            <span>Local Plain</span>
                          </span>
                        )}
                      </td>

                      {uiSettings.showChecksums && (
                        <td className={`px-3 ${rowPadding(uiSettings.density)} font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400`}>
                          {file.sha256.slice(0, 12)}…
                        </td>
                      )}

                      <td className={`px-3 ${rowPadding(uiSettings.density)} text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap`}>
                        {formatBytes(file.size)}
                      </td>

                      <td className={`pl-3 pr-4 ${rowPadding(uiSettings.density)} text-right font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap`}>
                        {formatDate(file.updatedAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {files.map((file) => {
              const isSelected = selectedIds.includes(file.id);
              const isFocused = focusedFileId === file.id;
              return (
                <div
                  key={file.id}
                  onClick={() => onFocusFile(file.id)}
                  className={`p-4 rounded-lg border transition-colors cursor-pointer bg-white dark:bg-slate-900 flex flex-col justify-between gap-3 ${
                    isFocused
                      ? 'border-blue-500 dark:border-blue-400'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCustomizeFileIcon(file);
                        }}
                        title="Customize file icon"
                        className="p-1 -ml-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                      >
                        <VaultIcon
                          kind="file"
                          category={file.category}
                          customIcon={file.customIcon}
                          customIconColor={file.customIconColor}
                        />
                      </button>
                      <span className="font-medium text-sm text-slate-900 dark:text-slate-100 truncate">
                        {file.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelect(file.id);
                      }}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                    >
                      {isSelected ? (
                        <CheckSquare className={`w-4 h-4 ${ACCENT_RING[uiSettings.accent]}`} />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono uppercase">{file.extension || 'bin'}</span>
                      <span className="font-mono tabular-nums">{formatBytes(file.size)}</span>
                    </div>
                    {file.tags.length > 0 && (
                      <div className="truncate">{file.tags.join(' · ')}</div>
                    )}
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                    {file.encryptionStatus === 'encrypted' ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <Lock className="w-3 h-3" />
                        <span>Encrypted</span>
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">Local Plain</span>
                    )}
                    {file.ocrText && (
                      <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                        <ScanText className="w-3 h-3" />
                        <span>OCR</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
