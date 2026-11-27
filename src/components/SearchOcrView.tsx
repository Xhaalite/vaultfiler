import React, { useMemo, useState } from 'react';
import { FileImage, FileText, Lock, Play, ScanText, Search } from 'lucide-react';
import { VaultFile, VaultFolder } from '../types/vault';
import { extractTextSnippet } from '../services/ocrService';
import { formatBytes, formatDate } from '../services/seedWorkspace';

interface SearchOcrViewProps {
  files: VaultFile[];
  folders: VaultFolder[];
  onRunOcrForFile: (fileId: string) => Promise<void>;
  onRunBatchOcr: (fileIds: string[]) => Promise<void>;
  onOpenInExplorer: (fileId: string) => void;
  ocrActiveFileId: string | null;
  ocrProgress: number | null;
}

export const SearchOcrView: React.FC<SearchOcrViewProps> = ({
  files,
  folders,
  onRunOcrForFile,
  onRunBatchOcr,
  onOpenInExplorer,
  ocrActiveFileId,
  ocrProgress,
}) => {
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'ocr-only' | 'images-pending'>('all');

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);

  const imageFiles = useMemo(() => files.filter((f) => f.category === 'image'), [files]);
  const pendingImages = useMemo(() => imageFiles.filter((f) => !f.ocrText), [imageFiles]);
  const indexedCount = imageFiles.length - pendingImages.length;

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return files.filter((file) => {
      if (scope === 'ocr-only' && !file.ocrText) return false;
      if (scope === 'images-pending' && !(file.category === 'image' && !file.ocrText)) return false;

      if (!q) return true;
      const haystack = [
        file.name,
        file.extension,
        ...file.tags,
        file.ocrText || '',
        file.textExcerpt || '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [files, query, scope]);

  return (
    <div className="min-h-0 flex-1 min-w-0 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-3 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
              Search &amp; Offline OCR Engine
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Search across filenames, custom tags, document text, and locally extracted OCR text without sending images to external servers.
            </p>
          </div>

          <button
            type="button"
            disabled={pendingImages.length === 0 || ocrActiveFileId !== null}
            onClick={() => onRunBatchOcr(pendingImages.map((f) => f.id))}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>
              {ocrActiveFileId
                ? `Scanning OCR (${ocrProgress ?? 0}%)`
                : `Scan Unindexed Images (${pendingImages.length})`}
            </span>
          </button>
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="text-xs text-slate-500 dark:text-slate-400">Searchable Records</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {files.length}
            </div>
          </div>
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="text-xs text-slate-500 dark:text-slate-400">Images Indexed via OCR</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {indexedCount} / {imageFiles.length}
            </div>
          </div>
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="text-xs text-slate-500 dark:text-slate-400">Pending OCR Queue</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {pendingImages.length}
            </div>
          </div>
        </div>

        {/* Search Input & Filter Tabs */}
        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[260px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search OCR text (e.g. Northwind, Meridian, HSM-CERT-7731, $1,420.00)..."
                className="w-full pl-10 pr-4 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  scope === 'all'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                All Files
              </button>
              <button
                type="button"
                onClick={() => setScope('ocr-only')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  scope === 'ocr-only'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                OCR Indexed
              </button>
              <button
                type="button"
                onClick={() => setScope('images-pending')}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  scope === 'images-pending'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Needs OCR ({pendingImages.length})
              </button>
            </div>
          </div>

          {ocrActiveFileId && (
            <div className="pt-2">
              <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 mb-1">
                <span>Running offline Tesseract.js OCR recognition...</span>
                <span className="font-mono tabular-nums">{ocrProgress ?? 0}%</span>
              </div>
              <div className="w-full h-1.5 rounded bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-150"
                  style={{ width: `${ocrProgress ?? 0}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Results List */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          {results.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching files or OCR text excerpts found for "{query}".
            </div>
          ) : (
            results.map((file) => {
              const folderName = file.folderId ? folderMap.get(file.folderId) || 'Folder' : 'Root';
              const snippetSource = file.ocrText || file.textExcerpt || '';
              const snippet = extractTextSnippet(snippetSource, query);
              const isScanning = ocrActiveFileId === file.id;

              return (
                <div
                  key={file.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      {file.category === 'image' ? (
                        <FileImage className="w-4 h-4 text-slate-500 shrink-0" />
                      ) : (
                        <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                      )}
                      <button
                        type="button"
                        onClick={() => onOpenInExplorer(file.id)}
                        className="font-medium text-sm text-slate-900 dark:text-slate-100 hover:underline text-left cursor-pointer"
                      >
                        {file.name}
                      </button>
                      {file.encryptionStatus === 'encrypted' && (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-400">
                          <Lock className="w-3 h-3" />
                          <span>Encrypted</span>
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 flex-wrap">
                      <span>/{folderName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatBytes(file.size)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{formatDate(file.updatedAt)}</span>
                      {file.tags.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{file.tags.join(', ')}</span>
                        </>
                      )}
                    </div>

                    {snippet && (
                      <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-3 py-2 font-mono">
                        {snippet}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {file.category === 'image' && (
                      <button
                        type="button"
                        disabled={ocrActiveFileId !== null}
                        onClick={() => onRunOcrForFile(file.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                      >
                        <ScanText className="w-3.5 h-3.5" />
                        <span>
                          {isScanning
                            ? `${ocrProgress ?? 0}%`
                            : file.ocrText
                              ? 'Re-scan OCR'
                              : 'Run OCR'}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenInExplorer(file.id)}
                      className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                    >
                      Inspect
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
