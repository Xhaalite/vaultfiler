import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActiveTab,
  ExplorerViewMode,
  FileCategory,
  SortDirection,
  SortField,
  SyncConfig,
  SyncLogEntry,
  UISettings,
  VaultFile,
  VaultFolder,
} from './types/vault';
import {
  createVaultCanary,
  PBKDF2_ITERATIONS,
  decryptBytes,
  encryptBytes,
  sha256Hex,
  verifyVaultCanary,
} from './services/cryptoService';
import {
  DEFAULT_SYNC_CONFIG,
  DEFAULT_UI_SETTINGS,
  localVaultDb,
} from './services/localVaultDb';
import { exportBatchZip } from './services/batchService';
import { runOfflineOcr } from './services/ocrService';
import {
  clearGeminiApiKey as clearSavedGeminiApiKey,
  detectRuntimeCapabilities,
  getGeminiKeyStatus,
  importLocalDirectoryFiles,
  saveGeminiApiKey as saveStoredGeminiApiKey,
} from './services/runtimeBridge';
import {
  categorizeFile,
  ensureSeedWorkspace,
  generateId,
  getExtension,
} from './services/seedWorkspace';
import { AssistantSidebar } from './components/AssistantSidebar';
import { BatchStudioView } from './components/BatchStudioView';
import { CustomizeModal } from './components/CustomizeModal';
import { FileExplorer } from './components/FileExplorer';
import { HeaderBar } from './components/HeaderBar';
import { IconPickerModal } from './components/IconPickerModal';
import { InspectorPanel } from './components/InspectorPanel';
import { NewNoteModal } from './components/NewNoteModal';
import { PassphraseModal } from './components/PassphraseModal';
import { ReportsView } from './components/ReportsView';
import { SearchOcrView } from './components/SearchOcrView';
import { SecurityCloudView } from './components/SecurityCloudView';
import { Sidebar, SidebarFilter } from './components/Sidebar';

interface ToastState {
  message: string;
  tone: 'info' | 'error';
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [uiSettings, setUiSettings] = useState<UISettings>(DEFAULT_UI_SETTINGS);
  const [syncConfig, setSyncConfig] = useState<SyncConfig>(DEFAULT_SYNC_CONFIG);
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [hasCanary, setHasCanary] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState(false);

  // Master passphrase held strictly in React memory (never persisted)
  const [passphrase, setPassphrase] = useState<string | null>(null);
  const unlockController = useRef(new AbortController());
  const unlockSignal = unlockController.current.signal;

  // Navigation & Explorer State
  const [activeTab, setActiveTab] = useState<ActiveTab>('explorer');
  const [activeFilter, setActiveFilter] = useState<SidebarFilter>({ kind: 'all' });
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<FileCategory | 'all'>('all');
  const [sortField, setSortField] = useState<SortField>('date');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [viewMode, setViewMode] = useState<ExplorerViewMode>('table');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusedFileId, setFocusedFileId] = useState<string | null>(null);

  // Modals & Operations
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [newNoteOpen, setNewNoteOpen] = useState(false);
  const [filesToDelete, setFilesToDelete] = useState<VaultFile[]>([]);
  const [deletingFiles, setDeletingFiles] = useState(false);
  const [deleteError, setDeleteError] = useState(false);
  const [ocrActiveFileId, setOcrActiveFileId] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<number | null>(null);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [iconTarget, setIconTarget] = useState<
    | { kind: 'file'; file: VaultFile }
    | { kind: 'folder'; folder: VaultFolder }
    | { kind: 'batch'; ids: string[] }
    | null
  >(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runtime = useMemo(() => detectRuntimeCapabilities(), []);

  const notify = useCallback((message: string, tone: 'info' | 'error' = 'info') => {
    setToast({ message, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4000);
  }, []);

  const refreshFromDb = useCallback(async () => {
    const [dbFiles, dbFolders, dbSettings, dbSyncConfig, dbCanary, dbLogs, dbQueue] =
      await Promise.all([
        localVaultDb.getAllFiles(),
        localVaultDb.getAllFolders(),
        localVaultDb.getUISettings(),
        localVaultDb.getSyncConfig(),
        localVaultDb.getVaultCanary(),
        localVaultDb.getSyncLogs(),
        localVaultDb.getSyncQueue(),
      ]);
    setFiles(dbFiles);
    setFolders(dbFolders.sort((a, b) => a.name.localeCompare(b.name)));
    setUiSettings(dbSettings);
    setViewMode(dbSettings.defaultView);
    setSyncConfig(dbSyncConfig);
    setHasCanary(Boolean(dbCanary));
    setSyncLogs(dbLogs);
    setPendingSyncCount(dbQueue.length);
  }, []);

  useEffect(() => {
    async function init() {
      await ensureSeedWorkspace();
      await refreshFromDb();
      try {
        setGeminiConfigured(await getGeminiKeyStatus());
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Unable to load saved Gemini API key.', 'error');
      }
      setLoading(false);
    }
    void init();
  }, [refreshFromDb, notify]);

  const handleSaveGeminiApiKey = async () => {
    if (!(await saveStoredGeminiApiKey())) return;
    setGeminiConfigured(true);
    notify('Gemini API key saved.');
  };

  const handleRemoveGeminiApiKey = async () => {
    if (!(await clearSavedGeminiApiKey())) return;
    setGeminiConfigured(false);
    notify('Gemini API key removed.');
  };

  // Apply Dark/Light theme class on <html>
  useEffect(() => {
    const applyTheme = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark =
        uiSettings.theme === 'dark' || (uiSettings.theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', isDark);
    };
    applyTheme();

    if (uiSettings.theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', applyTheme);
      return () => mq.removeEventListener('change', applyTheme);
    }
  }, [uiSettings.theme]);

  const handleUpdateUiSettings = async (next: UISettings) => {
    setUiSettings(next);
    setViewMode(next.defaultView);
    await localVaultDb.saveUISettings(next);
  };

  const handleToggleTheme = async () => {
    const nextTheme = uiSettings.theme === 'dark' ? 'light' : 'dark';
    await handleUpdateUiSettings({ ...uiSettings, theme: nextTheme });
  };

  const markModifiedForSync = async (fileId: string, action: 'upsert' | 'delete') => {
    if (syncConfig.enabled) {
      await localVaultDb.enqueueSync(fileId, action, syncConfig);
      const q = await localVaultDb.getSyncQueue();
      setPendingSyncCount(q.length);
    }
  };

  // Filtered & Sorted Files for Explorer
  const filteredFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = files.filter((file) => {
      if (activeFilter.kind === 'starred' && !file.starred) return false;
      if (activeFilter.kind === 'encrypted' && file.encryptionStatus !== 'encrypted') return false;
      if (activeFilter.kind === 'folder' && file.folderId !== activeFilter.folderId) return false;
      if (activeFilter.kind === 'tag' && !file.tags.includes(activeFilter.tag)) return false;
      if (categoryFilter !== 'all' && file.category !== categoryFilter) return false;

      if (q) {
        const hay = [
          file.name,
          file.extension,
          ...file.tags,
          file.ocrText || '',
          file.textExcerpt || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'type':
          cmp = a.extension.localeCompare(b.extension) || a.category.localeCompare(b.category);
          break;
        case 'size':
          cmp = a.size - b.size;
          break;
        case 'tags':
          cmp = a.tags.join(',').localeCompare(b.tags.join(','));
          break;
        case 'date':
        default:
          cmp = a.updatedAt - b.updatedAt;
          break;
      }
      return sortDirection === 'asc' ? cmp : -cmp;
    });
  }, [files, activeFilter, categoryFilter, searchQuery, sortField, sortDirection]);

  const focusedFile = useMemo(
    () => files.find((f) => f.id === focusedFileId) || null,
    [files, focusedFileId],
  );

  const handleSortChange = (field: SortField) => {
    if (field === sortField) {
      setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection(field === 'date' || field === 'size' ? 'desc' : 'asc');
    }
  };

  // Import local files into IndexedDB
  const handleImportFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;
    if (incoming.length > 2000 || incoming.some((file) => file.size > 16 * 1024 * 1024) ||
        incoming.reduce((total, file) => total + file.size, 0) > 64 * 1024 * 1024) {
      notify('Import up to 2,000 files, 16 MiB per file, and 64 MiB total.', 'error');
      return;
    }

    const targetFolderId = activeFilter.kind === 'folder' ? activeFilter.folderId : null;
    for (const rawFile of incoming) {
      const bytes = await rawFile.arrayBuffer();
      const sha256 = await sha256Hex(bytes);
      const id = generateId('file');
      const category = categorizeFile(rawFile.name, rawFile.type);

      let textExcerpt: string | undefined;
      if (category === 'document' || category === 'code' || category === 'spreadsheet') {
        if (rawFile.type.startsWith('text/') || ['md', 'txt', 'csv', 'json', 'ts', 'js'].includes(getExtension(rawFile.name))) {
          textExcerpt = new TextDecoder().decode(bytes.slice(0, 600));
        }
      }

      const record: VaultFile = {
        id,
        name: rawFile.name,
        folderId: targetFolderId,
        mimeType: rawFile.type || 'application/octet-stream',
        extension: getExtension(rawFile.name),
        category,
        size: bytes.byteLength,
        createdAt: Date.now(),
        updatedAt: rawFile.lastModified || Date.now(),
        tags: [],
        starred: false,
        sha256,
        encryptionStatus: 'plaintext',
        textExcerpt,
        syncState: syncConfig.enabled ? 'pending-push' : 'local-only',
        syncVersion: 1,
      };

      await localVaultDb.saveFileWithBlob(record, bytes, null);
      await markModifiedForSync(id, 'upsert');
    }

    await refreshFromDb();
    notify(`Imported ${incoming.length} file(s) into local workspace.`);
  };

  const handleImportDirectory = async () => {
    try {
      const picked = await importLocalDirectoryFiles();
      if (picked.length > 0) {
        await handleImportFiles(picked);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Directory import cancelled.', 'error');
    }
  };

  const handleCreateDocument = async (payload: {
    name: string;
    folderId: string | null;
    content: string;
    tags: string[];
    encryptImmediately: boolean;
  }) => {
    if (payload.encryptImmediately && !passphrase) {
      setLockModalOpen(true);
      notify('Unlock or set your master passphrase before encrypting documents.', 'error');
      return;
    }

    const plainBytes = new TextEncoder().encode(payload.content).buffer;
    const sha256 = await sha256Hex(plainBytes);
    const id = generateId('file');

    let storedBytes = plainBytes;
    let cryptoMeta: VaultFile['cryptoMeta'];
    let encryptionStatus: VaultFile['encryptionStatus'] = 'plaintext';

    if (payload.encryptImmediately && passphrase) {
      const enc = await encryptBytes(plainBytes, passphrase);
      storedBytes = enc.ciphertext;
      cryptoMeta = enc.meta;
      encryptionStatus = 'encrypted';
    }

    const record: VaultFile = {
      id,
      name: payload.name,
      folderId: payload.folderId,
      mimeType: 'text/plain',
      extension: getExtension(payload.name),
      category: categorizeFile(payload.name, 'text/plain'),
      size: plainBytes.byteLength,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      tags: payload.tags,
      starred: false,
      sha256,
      encryptionStatus,
      cryptoMeta,
      textExcerpt: payload.content.slice(0, 400),
      syncState: syncConfig.enabled ? 'pending-push' : 'local-only',
      syncVersion: 1,
    };

    await localVaultDb.saveFileWithBlob(record, storedBytes, null, payload.encryptImmediately
      ? { passphrase: passphrase ?? undefined, signal: unlockSignal }
      : undefined);
    await markModifiedForSync(id, 'upsert');
    await refreshFromDb();
    setFocusedFileId(id);
    notify(`Created "${payload.name}".`);
  };

  const handleCreateFolder = async (name: string) => {
    const id = generateId('fld');
    const folder: VaultFolder = {
      id,
      name,
      parentId: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await localVaultDb.saveFolder(folder);
    await markModifiedForSync(id, 'upsert');
    await refreshFromDb();
    notify(`Folder "${name}" created.`);
  };

  const handleDeleteFolder = async (folderId: string) => {
    for (const file of files.filter((f) => f.folderId === folderId)) {
      await localVaultDb.saveFile({
        ...file,
        folderId: null,
        updatedAt: Date.now(),
        syncState: syncConfig.enabled ? 'pending-push' : file.syncState,
        syncVersion: file.syncVersion + 1,
      });
      await markModifiedForSync(file.id, 'upsert');
    }
    await localVaultDb.deleteFolder(folderId, syncConfig);
    if (activeFilter.kind === 'folder' && activeFilter.folderId === folderId) {
      setActiveFilter({ kind: 'all' });
    }
    await refreshFromDb();
  };

  const handlePassphraseSubmit = async (candidate: string): Promise<boolean> => {
    const existing = await localVaultDb.getVaultCanary();
    if (!existing) {
      const canary = await createVaultCanary(candidate);
      await localVaultDb.saveVaultCanary(canary);
      if (unlockSignal.aborted) return false;
      setPassphrase(candidate);
      setHasCanary(true);
      return true;
    }

    const valid = await verifyVaultCanary(candidate, existing);
    if (!valid) return false;
    if (existing.iterations !== PBKDF2_ITERATIONS) {
      await localVaultDb.saveVaultCanary(await createVaultCanary(candidate));
    }
    if (unlockSignal.aborted) return false;
    setPassphrase(candidate);
    notify('Vault key unlocked in memory.');
    return true;
  };

  const lockVault = () => {
    unlockController.current.abort();
    unlockController.current = new AbortController();
    setPassphrase(null);
    notify('Vault locked.');
  };

  const handleEncryptFile = async (fileId: string) => {
    if (!passphrase) {
      setLockModalOpen(true);
      notify('Unlock your master passphrase to encrypt files.', 'error');
      return;
    }
    const target = files.find((f) => f.id === fileId);
    if (!target || target.encryptionStatus === 'encrypted') return;
    const raw = await localVaultDb.getBlob(fileId);
    if (!raw) return;

    try {
      const { ciphertext, meta } = await encryptBytes(raw, passphrase);
      await localVaultDb.saveFileWithBlob({
        ...target,
        encryptionStatus: 'encrypted',
        cryptoMeta: meta,
        updatedAt: Date.now(),
        syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
        syncVersion: target.syncVersion + 1,
      }, ciphertext, target, { passphrase, signal: unlockSignal });
      await markModifiedForSync(fileId, 'upsert');
      await refreshFromDb();
      notify(`Encrypted "${target.name}" with AES-256-GCM.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Unable to encrypt the file.', 'error');
    }
  };

  const handleRunOcr = async (fileId: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target || target.category !== 'image') return;

    const raw = await localVaultDb.getBlob(fileId);
    if (!raw) return;

    if (target.encryptionStatus === 'encrypted') {
      notify('Persistent OCR indexing is unavailable for encrypted images.', 'error');
      return;
    }

    setOcrActiveFileId(fileId);
    setOcrProgress(0);
    try {
      const res = await runOfflineOcr(raw, target.mimeType, (pct) => setOcrProgress(pct));
      await localVaultDb.saveFileWithBlob({
        ...target,
        ocrText: res.text,
        ocrConfidence: res.confidence,
        ocrIndexedAt: Date.now(),
        updatedAt: Date.now(),
        syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
        syncVersion: target.syncVersion + 1,
      }, raw, target);
      await markModifiedForSync(fileId, 'upsert');
      await refreshFromDb();
      notify(`OCR indexed "${target.name}" (${res.confidence}% confidence).`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'OCR scan failed.', 'error');
    } finally {
      setOcrActiveFileId(null);
      setOcrProgress(null);
    }
  };

  const handleBatchOcr = async (fileIds: string[]) => {
    for (const id of fileIds) {
      await handleRunOcr(id);
    }
  };

  const handleDownloadFile = async (fileId: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target) return;
    const raw = await localVaultDb.getBlob(fileId);
    if (!raw) return;

    let bytes = raw;
    if (target.encryptionStatus === 'encrypted') {
      if (!passphrase || !target.cryptoMeta) {
        setLockModalOpen(true);
        notify('Unlock your master passphrase to download decrypted file.', 'error');
        return;
      }
      try {
        bytes = await decryptBytes(raw, passphrase, target.cryptoMeta, undefined, unlockSignal);
        if (unlockSignal.aborted) {
          new Uint8Array(bytes).fill(0);
          return;
        }
      } catch {
        if (!unlockSignal.aborted) notify('Unable to decrypt file with current passphrase.', 'error');
        return;
      }
    }

    const blob = new Blob([bytes], { type: target.mimeType || 'application/octet-stream' });
    if (target.encryptionStatus === 'encrypted') new Uint8Array(bytes).fill(0);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = target.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const requestFileDeletion = (ids: readonly string[]) => {
    const requested = new Set(ids);
    setDeleteError(false);
    setFilesToDelete(files.filter((file) => requested.has(file.id)));
  };

  const handleDeleteConfirmed = async () => {
    if (filesToDelete.length === 0 || deletingFiles) return;
    const ids = filesToDelete.map((file) => file.id);
    setDeleteError(false);
    setDeletingFiles(true);
    try {
      await localVaultDb.deleteFileRecords(ids, syncConfig);
    } catch {
      setDeleteError(true);
      return;
    } finally {
      setDeletingFiles(false);
    }

    const removed = new Set(ids);
    setFiles((prev) => prev.filter((file) => !removed.has(file.id)));
    setFocusedFileId((prev) => prev && removed.has(prev) ? null : prev);
    setSelectedIds((prev) => prev.filter((id) => !removed.has(id)));
    setFilesToDelete([]);
    try {
      await refreshFromDb();
      notify(ids.length === 1 ? 'File deleted from local vault.' : `${ids.length} files deleted from local vault.`);
    } catch {
      notify('Files deleted. Reload to refresh the vault and sync status.', 'error');
    }
  };

  const handleAddTag = async (fileId: string, tag: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target || target.tags.includes(tag)) return;
    await localVaultDb.saveFile({
      ...target,
      tags: [...target.tags, tag],
      updatedAt: Date.now(),
      syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
      syncVersion: target.syncVersion + 1,
    });
    await markModifiedForSync(fileId, 'upsert');
    await refreshFromDb();
  };

  const handleRemoveTag = async (fileId: string, tag: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target) return;
    await localVaultDb.saveFile({
      ...target,
      tags: target.tags.filter((t) => t !== tag),
      updatedAt: Date.now(),
      syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
      syncVersion: target.syncVersion + 1,
    });
    await markModifiedForSync(fileId, 'upsert');
    await refreshFromDb();
  };

  const handleMoveFolder = async (fileId: string, folderId: string | null) => {
    const target = files.find((f) => f.id === fileId);
    if (!target) return;
    await localVaultDb.saveFile({
      ...target,
      folderId,
      updatedAt: Date.now(),
      syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
      syncVersion: target.syncVersion + 1,
    });
    await markModifiedForSync(fileId, 'upsert');
    await refreshFromDb();
  };

  const handleToggleStar = async (fileId: string) => {
    const target = files.find((f) => f.id === fileId);
    if (!target) return;
    await localVaultDb.saveFile({
      ...target,
      starred: !target.starred,
      updatedAt: Date.now(),
      syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
      syncVersion: target.syncVersion + 1,
    });
    await markModifiedForSync(fileId, 'upsert');
    await refreshFromDb();
  };

  // Batch handlers
  const handleBatchRename = async (renames: Array<{ id: string; nextName: string }>) => {
    for (const item of renames) {
      const target = files.find((f) => f.id === item.id);
      if (!target) continue;
      await localVaultDb.saveFile({
        ...target,
        name: item.nextName,
        extension: getExtension(item.nextName),
        updatedAt: Date.now(),
        syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
        syncVersion: target.syncVersion + 1,
      });
      await markModifiedForSync(item.id, 'upsert');
    }
    await refreshFromDb();
  };

  const handleBatchTag = async (ids: string[], tag: string, mode: 'add' | 'remove') => {
    for (const id of ids) {
      const target = files.find((f) => f.id === id);
      if (!target) continue;
      const nextTags =
        mode === 'add'
          ? Array.from(new Set([...target.tags, tag]))
          : target.tags.filter((t) => t !== tag);
      await localVaultDb.saveFile({
        ...target,
        tags: nextTags,
        updatedAt: Date.now(),
        syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
        syncVersion: target.syncVersion + 1,
      });
      await markModifiedForSync(id, 'upsert');
    }
    await refreshFromDb();
  };

  const handleBatchMove = async (ids: string[], folderId: string | null) => {
    for (const id of ids) {
      await handleMoveFolder(id, folderId);
    }
  };

  const handleBatchEncrypt = async (ids: string[]) => {
    if (!passphrase) {
      setLockModalOpen(true);
      notify('Unlock your master passphrase first.', 'error');
      return;
    }
    for (const id of ids) {
      await handleEncryptFile(id);
    }
  };

  const handleBatchDecryptExport = async (ids: string[]) => {
    if (!passphrase) {
      setLockModalOpen(true);
      notify('Unlock your master passphrase first.', 'error');
      return;
    }
    const encryptedFiles = files.filter((file) =>
      ids.includes(file.id) && file.encryptionStatus === 'encrypted',
    );
    if (encryptedFiles.length === 0) {
      notify('Select encrypted files to export decrypted copies.', 'error');
      return;
    }

    try {
      const result = await exportBatchZip(encryptedFiles, passphrase, undefined, unlockSignal);
      if (result.exportedCount === 0) {
        notify('No files exported. Check that the selected files can be decrypted.', 'error');
      } else {
        notify(`Exported ${result.exportedCount} decrypted file(s) in a ZIP. Vault copies remain encrypted.`);
      }
    } catch {
      if (!unlockSignal.aborted) notify('Unable to export decrypted files.', 'error');
    }
  };

  const handleApplyIcon = async (iconId: string | undefined, colorId: string | undefined) => {
    if (!iconTarget) return;
    if (iconTarget.kind === 'folder') {
      await localVaultDb.saveFolder({
        ...iconTarget.folder,
        customIcon: iconId,
        customIconColor: colorId,
        updatedAt: Date.now(),
      });
      await markModifiedForSync(iconTarget.folder.id, 'upsert');
      notify(`Updated icon for folder "${iconTarget.folder.name}".`);
    } else if (iconTarget.kind === 'file') {
      const latest = files.find((f) => f.id === iconTarget.file.id) || iconTarget.file;
      await localVaultDb.saveFile({
        ...latest,
        customIcon: iconId,
        customIconColor: colorId,
        updatedAt: Date.now(),
        syncState: syncConfig.enabled ? 'pending-push' : latest.syncState,
        syncVersion: latest.syncVersion + 1,
      });
      await markModifiedForSync(latest.id, 'upsert');
      notify(`Updated icon for "${latest.name}".`);
    } else if (iconTarget.kind === 'batch') {
      for (const id of iconTarget.ids) {
        const target = files.find((f) => f.id === id);
        if (!target) continue;
        await localVaultDb.saveFile({
          ...target,
          customIcon: iconId,
          customIconColor: colorId,
          updatedAt: Date.now(),
          syncState: syncConfig.enabled ? 'pending-push' : target.syncState,
          syncVersion: target.syncVersion + 1,
        });
        await markModifiedForSync(id, 'upsert');
      }
      notify(`Updated icons for ${iconTarget.ids.length} file(s).`);
    }
    await refreshFromDb();
  };

  return (
    <div className="h-dvh w-full overflow-hidden flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <HeaderBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onImportClick={() => fileInputRef.current?.click()}
        onToggleSidebar={() => setMobileSidebarOpen((open) => !open)}
        accent={uiSettings.accent}
      />

      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {mobileSidebarOpen && (
          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileSidebarOpen(false)}
            className="fixed inset-x-0 top-14 bottom-0 z-30 bg-slate-950/40 md:hidden"
          />
        )}
        <Sidebar
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          folders={folders}
          files={files}
          activeFilter={activeFilter}
          onSelectFilter={(filter) => {
            setActiveFilter(filter);
            setActiveTab('explorer');
            setMobileSidebarOpen(false);
          }}
          onCreateFolder={handleCreateFolder}
          onDeleteFolder={handleDeleteFolder}
          onCustomizeFolderIcon={(folder) => setIconTarget({ kind: 'folder', folder })}
          uiSettings={uiSettings}
          onToggleTheme={handleToggleTheme}
          onOpenCustomize={() => setCustomizeOpen(true)}
          vaultUnlocked={Boolean(passphrase)}
          hasCanary={hasCanary}
          onOpenLockModal={() => setLockModalOpen(true)}
          onLockVault={lockVault}
          syncConfig={syncConfig}
          pendingSyncCount={pendingSyncCount}
          onOpenCloudSettings={() => setActiveTab('cloud-security')}
          assistantOpen={assistantOpen}
          onToggleAssistant={() => setAssistantOpen((v) => !v)}
        />

        {loading ? (
          <div className="flex-1 min-w-0 p-3 sm:p-8 space-y-3">
            <div className="h-7 w-48 rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-10 w-full rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-10 w-full rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-10 w-full rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        ) : activeTab === 'explorer' ? (
          <>
            <FileExplorer
              files={filteredFiles}
              folders={folders}
              activeFilter={activeFilter}
              selectedIds={selectedIds}
              focusedFileId={focusedFileId}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              categoryFilter={categoryFilter}
              onCategoryFilterChange={setCategoryFilter}
              sortField={sortField}
              sortDirection={sortDirection}
              onSortChange={handleSortChange}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              uiSettings={uiSettings}
              onToggleSelect={(id) =>
                setSelectedIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
                )
              }
              onToggleSelectAll={() => {
                const visibleIds = filteredFiles.map((f) => f.id);
                const allSelected =
                  visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));
                setSelectedIds(allSelected ? [] : visibleIds);
              }}
              onFocusFile={(id) => setFocusedFileId(id)}
              onDeleteSelected={() => requestFileDeletion(selectedIds)}
              onToggleStar={handleToggleStar}
              onCustomizeFileIcon={(file) => setIconTarget({ kind: 'file', file })}
              onNewNoteClick={() => setNewNoteOpen(true)}
              onImportFiles={handleImportFiles}
              onImportDirectory={handleImportDirectory}
              supportsDirectoryPicker={runtime.supportsDirectoryPicker}
              onOpenBatchStudio={() => setActiveTab('batch')}
              assistantOpen={assistantOpen}
              onToggleAssistant={() => setAssistantOpen((v) => !v)}
            />

            {focusedFile && (
              <button
                type="button"
                aria-label="Close file inspector"
                onClick={() => setFocusedFileId(null)}
                className="absolute inset-0 z-20 bg-slate-950/30 xl:hidden"
              />
            )}
            <InspectorPanel
              file={focusedFile}
              folders={folders}
              passphrase={passphrase}
              unlockSignal={unlockSignal}
              onClose={() => setFocusedFileId(null)}
              onAddTag={handleAddTag}
              onRemoveTag={handleRemoveTag}
              onMoveFolder={handleMoveFolder}
              onEncryptFile={handleEncryptFile}
              onRunOcr={handleRunOcr}
              onDownloadFile={handleDownloadFile}
              onDeleteFile={(id) => requestFileDeletion([id])}
              onCustomizeIcon={(file) => setIconTarget({ kind: 'file', file })}
              ocrProgress={focusedFile && ocrActiveFileId === focusedFile.id ? ocrProgress : null}
            />
          </>
        ) : activeTab === 'search-ocr' ? (
          <SearchOcrView
            files={files}
            folders={folders}
            onRunOcrForFile={handleRunOcr}
            onRunBatchOcr={handleBatchOcr}
            onOpenInExplorer={(fileId) => {
              setFocusedFileId(fileId);
              setActiveTab('explorer');
            }}
            ocrActiveFileId={ocrActiveFileId}
            ocrProgress={ocrProgress}
          />
        ) : activeTab === 'batch' ? (
          <BatchStudioView
            files={files}
            folders={folders}
            selectedIds={selectedIds}
            passphrase={passphrase}
            unlockSignal={unlockSignal}
            onSetSelectedIds={setSelectedIds}
            onBatchRename={handleBatchRename}
            onBatchTag={handleBatchTag}
            onBatchMove={handleBatchMove}
            onBatchEncrypt={handleBatchEncrypt}
            onBatchDecryptExport={handleBatchDecryptExport}
            onBatchOcr={handleBatchOcr}
            onDeleteSelected={() => requestFileDeletion(selectedIds)}
            onOpenBatchIconPicker={() => setIconTarget({ kind: 'batch', ids: selectedIds })}
            onNotify={notify}
          />
        ) : activeTab === 'reports' ? (
          <ReportsView
            allFiles={files}
            filteredFiles={filteredFiles}
            selectedIds={selectedIds}
            folders={folders}
            onNotify={notify}
          />
        ) : (
          <SecurityCloudView
            passphrase={passphrase}
            unlockSignal={unlockSignal}
            hasCanary={hasCanary}
            onEncryptionMigrated={refreshFromDb}
            onOpenLockModal={() => setLockModalOpen(true)}
            onLockVault={lockVault}
            syncConfig={syncConfig}
            onSaveSyncConfig={async (cfg) => {
              setSyncConfig(cfg);
              await localVaultDb.saveSyncConfig(cfg);
            }}
            syncLogs={syncLogs}
            onSyncCompleted={async (logs) => {
              setSyncLogs(logs);
              await refreshFromDb();
            }}
            pendingSyncCount={pendingSyncCount}
            onNotify={notify}
          />
        )}

        {assistantOpen && (
          <button
            type="button"
            aria-label="Close assistant panel"
            onClick={() => setAssistantOpen(false)}
            className="absolute inset-0 z-30 bg-slate-950/30 2xl:hidden"
          />
        )}
        <AssistantSidebar
          open={assistantOpen}
          focusedFile={focusedFile}
          geminiConfigured={geminiConfigured}
          onOpenSettings={() => setCustomizeOpen(true)}
          onClose={() => setAssistantOpen(false)}
        />
      </div>

      {/* Modals */}
      <PassphraseModal
        open={lockModalOpen}
        hasCanary={hasCanary}
        onClose={() => setLockModalOpen(false)}
        onSubmitPassphrase={handlePassphraseSubmit}
      />

      <CustomizeModal
        open={customizeOpen}
        settings={uiSettings}
        onUpdate={handleUpdateUiSettings}
        hasGeminiApiKey={geminiConfigured}
        secureKeyStorage={runtime.runtime === 'electron'}
        onSaveGeminiApiKey={handleSaveGeminiApiKey}
        onRemoveGeminiApiKey={handleRemoveGeminiApiKey}
        onClose={() => setCustomizeOpen(false)}
      />

      <NewNoteModal
        open={newNoteOpen}
        folders={folders}
        defaultFolderId={activeFilter.kind === 'folder' ? activeFilter.folderId : null}
        onClose={() => setNewNoteOpen(false)}
        onCreateDocument={handleCreateDocument}
      />

      {iconTarget && (
        <IconPickerModal
          open={Boolean(iconTarget)}
          targetLabel={
            iconTarget.kind === 'folder'
              ? `Folder: ${iconTarget.folder.name}`
              : iconTarget.kind === 'file'
                ? iconTarget.file.name
                : `${iconTarget.ids.length} Selected Files`
          }
          currentIcon={
            iconTarget.kind === 'folder'
              ? iconTarget.folder.customIcon
              : iconTarget.kind === 'file'
                ? iconTarget.file.customIcon
                : undefined
          }
          currentColor={
            iconTarget.kind === 'folder'
              ? iconTarget.folder.customIconColor
              : iconTarget.kind === 'file'
                ? iconTarget.file.customIconColor
                : undefined
          }
          onSelect={handleApplyIcon}
          onClose={() => setIconTarget(null)}
        />
      )}

      {filesToDelete.length > 0 && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-file-title" aria-describedby="delete-file-description" className="w-full max-w-sm rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-lg">
            <h3 id="delete-file-title" className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              {filesToDelete.length === 1 ? 'Delete File' : `Delete ${filesToDelete.length} Files`}
            </h3>
            <p id="delete-file-description" className="text-xs text-slate-600 dark:text-slate-400">
              Permanently remove the listed files from your local vault?
              {syncConfig.enabled && ' These deletions will also be queued for the next cloud sync.'}
            </p>
            <ul className="max-h-40 overflow-y-auto space-y-1 text-xs text-slate-600 dark:text-slate-400 break-all">
              {filesToDelete.map((file) => <li key={file.id}>{file.name}</li>)}
            </ul>
            {deleteError && <p role="alert" className="text-xs text-red-600 dark:text-red-400">Deletion failed. Please try again.</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                autoFocus
                disabled={deletingFiles}
                onClick={() => setFilesToDelete([])}
                className="px-3.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirmed}
                disabled={deletingFiles}
                className="px-3.5 py-1.5 text-xs font-semibold rounded-md bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {deletingFiles ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border text-xs font-medium shadow-md ${
            toast.tone === 'error'
              ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
