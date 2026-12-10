import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckSquare,
  FolderInput,
  Lock,
  Palette,
  ScanText,
  Square,
  Tag,
  Trash2,
  Type,
} from 'lucide-react';
import { VaultFile, VaultFolder } from '../types/vault';
import { computeRenamedFilename, exportBatchZip, RenameConfig } from '../services/batchService';
import { formatBytes } from '../services/seedWorkspace';

interface BatchStudioViewProps {
  files: VaultFile[];
  folders: VaultFolder[];
  selectedIds: string[];
  passphrase: string | null;
  unlockSignal: AbortSignal;
  onSetSelectedIds: (ids: string[]) => void;
  onBatchRename: (renames: Array<{ id: string; nextName: string }>) => Promise<void>;
  onBatchTag: (ids: string[], tag: string, mode: 'add' | 'remove') => Promise<void>;
  onBatchMove: (ids: string[], folderId: string | null) => Promise<void>;
  onBatchEncrypt: (ids: string[]) => Promise<void>;
  onBatchDecryptExport: (ids: string[]) => Promise<void>;
  onBatchOcr: (ids: string[]) => Promise<void>;
  onDeleteSelected: () => void;
  onOpenBatchIconPicker: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

type BatchActionTab = 'rename' | 'tag' | 'move' | 'crypto' | 'ocr' | 'icon' | 'zip';

export const BatchStudioView: React.FC<BatchStudioViewProps> = ({
  files,
  folders,
  selectedIds,
  passphrase,
  unlockSignal,
  onSetSelectedIds,
  onBatchRename,
  onBatchTag,
  onBatchMove,
  onBatchEncrypt,
  onBatchDecryptExport,
  onBatchOcr,
  onDeleteSelected,
  onOpenBatchIconPicker,
  onNotify,
}) => {
  const [actionTab, setActionTab] = useState<BatchActionTab>('rename');
  const [busy, setBusy] = useState(false);

  const [renameConfig, setRenameConfig] = useState<RenameConfig>({
    prefix: '',
    suffix: '',
    findText: '',
    replaceText: '',
    useSequential: false,
    startIndex: 1,
  });

  const [batchTag, setBatchTag] = useState('');
  const [tagMode, setTagMode] = useState<'add' | 'remove'>('add');
  const [targetFolderId, setTargetFolderId] = useState<string>('');

  const selectedFiles = useMemo(
    () => files.filter((f) => selectedIds.includes(f.id)),
    [files, selectedIds],
  );
  const selectedEncryptedFiles = selectedFiles.filter((file) => file.encryptionStatus === 'encrypted');

  const toggleId = (id: string) => {
    if (selectedIds.includes(id)) {
      onSetSelectedIds(selectedIds.filter((x) => x !== id));
    } else {
      onSetSelectedIds([...selectedIds, id]);
    }
  };

  const renamePreview = useMemo(
    () =>
      selectedFiles.map((file, idx) => ({
        id: file.id,
        original: file.name,
        nextName: computeRenamedFilename(file.name, idx, renameConfig),
      })),
    [selectedFiles, renameConfig],
  );

  const handleApplyRename = async () => {
    if (selectedFiles.length === 0) return;
    setBusy(true);
    try {
      await onBatchRename(renamePreview.map((r) => ({ id: r.id, nextName: r.nextName })));
      onNotify(`Renamed ${renamePreview.length} file(s).`);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTag = async () => {
    const cleaned = batchTag.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleaned || selectedFiles.length === 0) return;
    setBusy(true);
    try {
      await onBatchTag(selectedIds, cleaned, tagMode);
      setBatchTag('');
      onNotify(`${tagMode === 'add' ? 'Added' : 'Removed'} tag "${cleaned}" across ${selectedFiles.length} file(s).`);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyMove = async () => {
    if (selectedFiles.length === 0) return;
    setBusy(true);
    try {
      await onBatchMove(selectedIds, targetFolderId || null);
      onNotify(`Moved ${selectedFiles.length} file(s).`);
    } finally {
      setBusy(false);
    }
  };

  const handleZipExport = async () => {
    if (selectedFiles.length === 0) return;
    setBusy(true);
    try {
      const res = await exportBatchZip(selectedFiles, passphrase, undefined, unlockSignal);
      if (res.exportedCount === 0) {
        onNotify('No files exported. Unlock your master passphrase to export encrypted files.', 'error');
      } else if (res.skippedEncrypted > 0) {
        onNotify(
          `Exported ${res.exportedCount} file(s) to ZIP. Skipped ${res.skippedEncrypted} locked file(s).`,
        );
      } else {
        onNotify(`Exported ${res.exportedCount} file(s) into ZIP archive.`);
      }
    } catch {
      if (!unlockSignal.aborted) onNotify('Unable to export the selected files.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 min-w-0 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-3 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Batch Processing Studio
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Execute bulk renames, tag updates, folder moves, AES-256-GCM encryption, offline OCR scans, and ZIP exports locally.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Multi-File Selector */}
          <div className="lg:col-span-5 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Target Files ({selectedIds.length} / {files.length})
              </span>
              <div className="flex items-center gap-3 text-xs">
                <button
                  type="button"
                  disabled={selectedFiles.length === 0 || busy}
                  onClick={onDeleteSelected}
                  className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 hover:underline disabled:opacity-50 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Selected
                </button>
                <button
                  type="button"
                  onClick={() => onSetSelectedIds(files.map((f) => f.id))}
                  className="text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={() => onSetSelectedIds([])}
                  className="text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="max-h-[480px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {files.map((file) => {
                const checked = selectedIds.includes(file.id);
                return (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => toggleId(file.id)}
                    className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                      checked
                        ? 'bg-blue-50/50 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-300 dark:text-slate-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {file.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {file.encryptionStatus === 'encrypted' ? 'Encrypted' : 'Plain'} ·{' '}
                          <span className="font-mono tabular-nums">{formatBytes(file.size)}</span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Batch Operation Controls */}
          <div className="lg:col-span-7 border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-1">
              {(
                [
                  { id: 'rename', label: 'Rename', icon: Type },
                  { id: 'tag', label: 'Tags', icon: Tag },
                  { id: 'move', label: 'Move', icon: FolderInput },
                  { id: 'crypto', label: 'Encrypt / Decrypt', icon: Lock },
                  { id: 'ocr', label: 'OCR Scan', icon: ScanText },
                  { id: 'icon', label: 'Set Icon', icon: Palette },
                  { id: 'zip', label: 'ZIP Export', icon: Archive },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActionTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      actionTab === tab.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="p-5 space-y-5">
              {actionTab === 'rename' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Prefix
                      </label>
                      <input
                        type="text"
                        value={renameConfig.prefix}
                        onChange={(e) => setRenameConfig({ ...renameConfig, prefix: e.target.value })}
                        placeholder="e.g. 2026_"
                        className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Suffix (before extension)
                      </label>
                      <input
                        type="text"
                        value={renameConfig.suffix}
                        onChange={(e) => setRenameConfig({ ...renameConfig, suffix: e.target.value })}
                        placeholder="e.g. _verified"
                        className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Find Text
                      </label>
                      <input
                        type="text"
                        value={renameConfig.findText}
                        onChange={(e) => setRenameConfig({ ...renameConfig, findText: e.target.value })}
                        placeholder="Text to replace"
                        className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                        Replace With
                      </label>
                      <input
                        type="text"
                        value={renameConfig.replaceText}
                        onChange={(e) => setRenameConfig({ ...renameConfig, replaceText: e.target.value })}
                        placeholder="Replacement"
                        className="w-full px-3 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={renameConfig.useSequential}
                      onChange={(e) =>
                        setRenameConfig({ ...renameConfig, useSequential: e.target.checked })
                      }
                    />
                    <span>Append sequential index (_001, _002, …)</span>
                  </label>

                  <div className="border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      Live Preview ({renamePreview.length} selected)
                    </div>
                    <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {renamePreview.length === 0 ? (
                        <div className="p-4 text-slate-400">Select files on the left to preview renames.</div>
                      ) : (
                        renamePreview.map((item) => (
                          <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                            <span className="text-slate-500 dark:text-slate-400 truncate">
                              {item.original}
                            </span>
                            <span className="font-mono text-slate-900 dark:text-slate-100 truncate">
                              → {item.nextName}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={selectedFiles.length === 0 || busy}
                    onClick={handleApplyRename}
                    className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    Apply Batch Rename
                  </button>
                </>
              )}

              {actionTab === 'tag' && (
                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTagMode('add')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        tagMode === 'add'
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Add Tag
                    </button>
                    <button
                      type="button"
                      onClick={() => setTagMode('remove')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ${
                        tagMode === 'remove'
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Remove Tag
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Tag Name
                    </label>
                    <input
                      type="text"
                      value={batchTag}
                      onChange={(e) => setBatchTag(e.target.value)}
                      placeholder="e.g. audited-2026"
                      className="w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={selectedFiles.length === 0 || !batchTag.trim() || busy}
                    onClick={handleApplyTag}
                    className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    {tagMode === 'add' ? 'Add Tag to Selected' : 'Remove Tag from Selected'}
                  </button>
                </div>
              )}

              {actionTab === 'move' && (
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Destination Folder
                    </label>
                    <select
                      value={targetFolderId}
                      onChange={(e) => setTargetFolderId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                    >
                      <option value="">/Root</option>
                      {folders.map((folder) => (
                        <option key={folder.id} value={folder.id}>
                          /{folder.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    disabled={selectedFiles.length === 0 || busy}
                    onClick={handleApplyMove}
                    className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    Move {selectedFiles.length} File(s)
                  </button>
                </div>
              )}

              {actionTab === 'crypto' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Encrypt selected files in the vault, or export decrypted copies without changing their encrypted vault data.
                  </p>
                  <div className="flex flex-wrap gap-3">
                    <button
                      type="button"
                      disabled={selectedFiles.length === 0 || busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onBatchEncrypt(selectedIds);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Encrypt Selected ({selectedFiles.length})</span>
                    </button>

                    <button
                      type="button"
                      disabled={selectedEncryptedFiles.length === 0 || busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onBatchDecryptExport(selectedIds);
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Export Decrypted ZIP ({selectedEncryptedFiles.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {actionTab === 'ocr' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Run offline optical character recognition on all selected image files to populate the local search index.
                  </p>
                  <button
                    type="button"
                    disabled={
                      selectedFiles.filter((f) => f.category === 'image').length === 0 || busy
                    }
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onBatchOcr(
                          selectedFiles.filter((f) => f.category === 'image').map((f) => f.id),
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    <ScanText className="w-3.5 h-3.5" />
                    <span>
                      Run OCR on Selected Images (
                      {selectedFiles.filter((f) => f.category === 'image').length})
                    </span>
                  </button>
                </div>
              )}

              {actionTab === 'icon' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Choose a custom vector icon and color accent from the 100+ icon library to apply across all {selectedFiles.length} selected file(s).
                  </p>
                  <button
                    type="button"
                    disabled={selectedFiles.length === 0}
                    onClick={onOpenBatchIconPicker}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    <Palette className="w-3.5 h-3.5" />
                    <span>Choose Icon for {selectedFiles.length} File(s)</span>
                  </button>
                </div>
              )}

              {actionTab === 'zip' && (
                <div className="space-y-4">
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Bundle selected files into a single local ZIP archive. Encrypted files are automatically decrypted into the archive if your vault passphrase is unlocked.
                  </p>
                  <button
                    type="button"
                    disabled={selectedFiles.length === 0 || busy}
                    onClick={handleZipExport}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>Download ZIP Archive ({selectedFiles.length} files)</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
