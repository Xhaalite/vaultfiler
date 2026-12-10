import React, { useLayoutEffect, useState } from 'react';
import {
  Download,
  Lock,
  Palette,
  Plus,
  ScanText,
  Trash2,
  X,
} from 'lucide-react';
import { VaultFile, VaultFolder } from '../types/vault';
import { decryptBytes } from '../services/cryptoService';
import { localVaultDb } from '../services/localVaultDb';
import { formatBytes, formatDate } from '../services/seedWorkspace';
import { VaultIcon } from './VaultIcon';

interface InspectorPanelProps {
  file: VaultFile | null;
  folders: VaultFolder[];
  passphrase: string | null;
  unlockSignal: AbortSignal;
  onClose: () => void;
  onAddTag: (fileId: string, tag: string) => void;
  onRemoveTag: (fileId: string, tag: string) => void;
  onMoveFolder: (fileId: string, folderId: string | null) => void;
  onEncryptFile: (fileId: string) => void;
  onRunOcr: (fileId: string) => Promise<void>;
  onDownloadFile: (fileId: string) => void;
  onDeleteFile: (fileId: string) => void;
  onCustomizeIcon: (file: VaultFile) => void;
  ocrProgress: number | null;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  file,
  folders,
  passphrase,
  unlockSignal,
  onClose,
  onAddTag,
  onRemoveTag,
  onMoveFolder,
  onEncryptFile,
  onRunOcr,
  onDownloadFile,
  onDeleteFile,
  onCustomizeIcon,
  ocrProgress,
}) => {
  const [tagInput, setTagInput] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [previewLocked, setPreviewLocked] = useState(false);

  useLayoutEffect(() => {
    let active = true;
    let createdObjectUrl: string | null = null;

    async function loadPreview() {
      setPreviewUrl(null);
      setTextPreview(null);
      setPreviewLocked(false);

      if (!file) return;
      const raw = await localVaultDb.getBlob(file.id);
      if (!raw || !active) return;

      let plainBytes = raw;
      if (file.encryptionStatus === 'encrypted') {
        if (!passphrase || !file.cryptoMeta) {
          setPreviewLocked(true);
          return;
        }
        try {
          plainBytes = await decryptBytes(raw, passphrase, file.cryptoMeta, undefined, unlockSignal);
        } catch {
          if (active) setPreviewLocked(true);
          return;
        }
      }

      if (!active || (file.encryptionStatus === 'encrypted' && unlockSignal.aborted)) {
        if (plainBytes !== raw) new Uint8Array(plainBytes).fill(0);
        return;
      }

      if (file.category === 'image') {
        const blob = new Blob([plainBytes], { type: file.mimeType || 'image/png' });
        createdObjectUrl = URL.createObjectURL(blob);
        setPreviewUrl(createdObjectUrl);
      } else if (
        file.category === 'document' ||
        file.category === 'code' ||
        file.category === 'spreadsheet'
      ) {
        const decoded = new TextDecoder().decode(plainBytes.slice(0, 6000));
        setTextPreview(decoded);
      }
      if (plainBytes !== raw) new Uint8Array(plainBytes).fill(0);
    }

    void loadPreview();

    const clearPreview = () => {
      active = false;
      if (createdObjectUrl) {
        URL.revokeObjectURL(createdObjectUrl);
      }
    };
    const lockPreview = () => {
      clearPreview();
      setPreviewUrl(null);
      setTextPreview(null);
      setPreviewLocked(true);
    };
    unlockSignal.addEventListener('abort', lockPreview, { once: true });
    return () => {
      unlockSignal.removeEventListener('abort', lockPreview);
      clearPreview();
    };
  }, [file, passphrase, unlockSignal]);

  if (!file) return null;

  const handleTagSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tagInput.trim().toLowerCase().replace(/\s+/g, '-');
    if (!cleaned) return;
    onAddTag(file.id, cleaned);
    setTagInput('');
  };

  return (
    <aside className="absolute inset-y-0 right-0 z-30 w-full max-w-sm shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col overflow-hidden xl:relative xl:inset-auto xl:z-auto xl:w-80 2xl:w-96">
      <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <VaultIcon
            kind="file"
            category={file.category}
            customIcon={file.customIcon}
            customIconColor={file.customIconColor}
          />
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            {file.name}
          </h2>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onCustomizeIcon(file)}
            title="Customize file icon"
            className="p-1 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 rounded cursor-pointer"
          >
            <Palette className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close inspector"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-6">
        {/* File Preview */}
        <div>
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
            Preview
          </div>
          {previewLocked || (file.encryptionStatus === 'encrypted' && (!passphrase || unlockSignal.aborted)) ? (
            <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-center space-y-2">
              <Lock className="w-5 h-5 text-amber-600 dark:text-amber-400 mx-auto" />
              <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Encrypted payload locked
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Unlock your master passphrase to decrypt and preview this file locally.
              </p>
            </div>
          ) : previewUrl ? (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50 dark:bg-slate-950">
              <img
                src={previewUrl}
                alt={file.name}
                referrerPolicy="no-referrer"
                className="w-full max-h-52 object-contain"
              />
            </div>
          ) : textPreview !== null ? (
            <pre className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-700 dark:text-slate-300 whitespace-pre-wrap max-h-52 overflow-y-auto">
              {textPreview}
            </pre>
          ) : (
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-500 dark:text-slate-400">
              Binary file ({file.mimeType || file.extension || 'unknown'}). Use Download to inspect externally.
            </div>
          )}
        </div>

        {/* Encryption Control */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Encryption
            </span>
            <span
              className={`text-xs font-medium ${
                file.encryptionStatus === 'encrypted'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {file.encryptionStatus === 'encrypted' ? 'AES-256-GCM Active' : 'Local Plaintext'}
            </span>
          </div>

          {file.encryptionStatus === 'encrypted' ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              The vault copy stays encrypted. Use Download to export a decrypted copy while unlocked.
            </p>
          ) : (
            <button
              type="button"
              onClick={() => onEncryptFile(file.id)}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Encrypt with AES-256-GCM</span>
            </button>
          )}
        </div>

        {/* OCR Indexing */}
        {file.category === 'image' && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Offline OCR Index
              </span>
              {file.ocrConfidence !== undefined && (
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {file.ocrConfidence}% conf.
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={ocrProgress !== null}
              onClick={() => onRunOcr(file.id)}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <ScanText className="w-3.5 h-3.5" />
              <span>
                {ocrProgress !== null
                  ? `Running OCR (${ocrProgress}%)`
                  : file.ocrText
                    ? 'Re-scan Text (Offline OCR)'
                    : 'Extract Text (Offline OCR)'}
              </span>
            </button>

            {file.ocrText && (
              <div className="p-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs text-slate-600 dark:text-slate-300 max-h-36 overflow-y-auto">
                {file.ocrText}
              </div>
            )}
          </div>
        )}

        {/* Folder & Custom Tags */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
              Folder Location
            </label>
            <select
              value={file.folderId || ''}
              onChange={(e) => onMoveFolder(file.id, e.target.value || null)}
              className="w-full px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">/Root</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  /{folder.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
              Tags
            </label>
            <div className="flex flex-wrap gap-2 mb-2 text-xs">
              {file.tags.length === 0 ? (
                <span className="text-slate-400 dark:text-slate-500">None</span>
              ) : (
                file.tags.map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onRemoveTag(file.id, tag)}
                    title="Click to remove tag"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-red-400 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer"
                  >
                    <span>{tag}</span>
                    <X className="w-3 h-3" />
                  </button>
                ))
              )}
            </div>
            <form onSubmit={handleTagSubmit} className="flex gap-1.5">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                placeholder="Add custom tag..."
                className="flex-1 px-2.5 py-1.5 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>

        {/* File Telemetry / Digest */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Size</span>
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {formatBytes(file.size)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Modified</span>
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {formatDate(file.updatedAt)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span className="text-slate-500 dark:text-slate-400">Sync State</span>
            <span className="font-mono text-slate-800 dark:text-slate-200">{file.syncState}</span>
          </div>
          <div className="space-y-1">
            <span className="text-slate-500 dark:text-slate-400 block">SHA-256 Digest</span>
            <code className="block p-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px] break-all text-slate-600 dark:text-slate-300">
              {file.sha256}
            </code>
          </div>
        </div>

        {/* Actions */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onDownloadFile(file.id)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{file.encryptionStatus === 'encrypted' ? 'Download Decrypted Copy' : 'Download'}</span>
          </button>

          <button
            type="button"
            onClick={() => onDeleteFile(file.id)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md border border-red-200 dark:border-red-900/60 bg-white dark:bg-slate-800 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
