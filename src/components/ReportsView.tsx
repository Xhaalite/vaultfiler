import React, { useMemo, useState } from 'react';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { ReportColumnsConfig, VaultFile, VaultFolder } from '../types/vault';
import { exportFilesToPdf, exportFilesToXlsx } from '../services/reportService';
import { formatBytes, formatDate } from '../services/seedWorkspace';


interface ReportsViewProps {
  allFiles: VaultFile[];
  filteredFiles: VaultFile[];
  selectedIds: string[];
  folders: VaultFolder[];
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  allFiles,
  filteredFiles,
  selectedIds,
  folders,
  onNotify,
}) => {
  const [title, setTitle] = useState('VaultFiler Inventory Audit Report');
  const [scope, setScope] = useState<'all' | 'filtered' | 'selected' | 'encrypted'>('all');
  const [columns, setColumns] = useState<ReportColumnsConfig>({
    name: true,
    folder: true,
    type: true,
    size: true,
    updatedAt: true,
    tags: true,
    encryptionStatus: true,
    sha256: true,
    ocrExcerpt: false,
  });
  const [exporting, setExporting] = useState<'XLSX' | 'PDF' | null>(null);

  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);

  const scopedFiles = useMemo(() => {
    switch (scope) {
      case 'filtered':
        return filteredFiles;
      case 'selected':
        return allFiles.filter((f) => selectedIds.includes(f.id));
      case 'encrypted':
        return allFiles.filter((f) => f.encryptionStatus === 'encrypted');
      default:
        return allFiles;
    }
  }, [scope, allFiles, filteredFiles, selectedIds]);

  const scopeLabel = (() => {
    switch (scope) {
      case 'filtered':
        return 'Current Explorer View';
      case 'selected':
        return 'Selected Files';
      case 'encrypted':
        return 'Encrypted Vault Only';
      default:
        return 'All Local Files';
    }
  })();

  const totalBytes = scopedFiles.reduce((acc, f) => acc + f.size, 0);
  const encryptedCount = scopedFiles.filter((f) => f.encryptionStatus === 'encrypted').length;

  const toggleCol = (key: keyof ReportColumnsConfig) => {
    setColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExportXlsx = async () => {
    setExporting('XLSX');
    try {
      await exportFilesToXlsx(scopedFiles, folders, columns, {
        title: title.trim() || 'VaultFiler Inventory Report',
        scopeLabel,
        generatedAt: Date.now(),
      });
      onNotify(`Exported ${scopedFiles.length} record(s) to XLSX.`);
    } catch (error) {
      onNotify(error instanceof Error ? `XLSX export failed: ${error.message}` : 'XLSX export failed.', 'error');
    } finally {
      setExporting(null);
    }
  };

  const handleExportPdf = async () => {
    setExporting('PDF');
    try {
      await exportFilesToPdf(scopedFiles, folders, columns, {
        title: title.trim() || 'VaultFiler Inventory Report',
        scopeLabel,
        generatedAt: Date.now(),
      });
      onNotify(`Exported ${scopedFiles.length} record(s) to PDF.`);
    } catch (error) {
      onNotify(error instanceof Error ? `PDF export failed: ${error.message}` : 'PDF export failed.', 'error');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="min-h-0 flex-1 min-w-0 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-3 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
              File Inventory Reports (XLSX &amp; PDF)
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
              Generate structured spreadsheet workbooks or formatted PDF audit reports directly offline from your local vault index.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportXlsx}
              disabled={exporting !== null}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{exporting === 'XLSX' ? 'Preparing XLSX…' : 'Export XLSX'}</span>
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exporting !== null}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileText className="w-4 h-4" />
              <span>{exporting === 'PDF' ? 'Preparing PDF…' : 'Export PDF'}</span>
            </button>
          </div>
        </div>

        {/* Configuration Panel */}
        <div className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Report Title
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Dataset Scope
              </label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as typeof scope)}
                className="w-full px-3 py-2 text-sm rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              >
                <option value="all">All Local Files ({allFiles.length})</option>
                <option value="filtered">Current Explorer Filter ({filteredFiles.length})</option>
                <option value="selected">Selected Files ({selectedIds.length})</option>
                <option value="encrypted">
                  Encrypted Files Only ({allFiles.filter((f) => f.encryptionStatus === 'encrypted').length})
                </option>
              </select>
            </div>
          </div>

          <div>
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
              Included Columns
            </div>
            <div className="flex flex-wrap gap-3">
              {(
                [
                  ['name', 'File Name'],
                  ['folder', 'Folder Path'],
                  ['type', 'File Type'],
                  ['size', 'Size'],
                  ['updatedAt', 'Modified Date'],
                  ['tags', 'Tags'],
                  ['encryptionStatus', 'Encryption'],
                  ['sha256', 'SHA-256 Digest'],
                  ['ocrExcerpt', 'OCR / Content Excerpt'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={columns[key]}
                    onChange={() => toggleCol(key)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="text-xs text-slate-500 dark:text-slate-400">Files in Report</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {scopedFiles.length}
            </div>
          </div>
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Inventory Size</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {formatBytes(totalBytes)}
            </div>
          </div>
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <div className="text-xs text-slate-500 dark:text-slate-400">Encrypted Records</div>
            <div className="font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {encryptedCount}
            </div>
          </div>
        </div>

        {/* Live Report Table Preview */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg bg-white dark:bg-slate-900 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 font-semibold">
                {columns.name && <th className="px-3 py-2.5">File Name</th>}
                {columns.folder && <th className="px-3 py-2.5">Folder</th>}
                {columns.type && <th className="px-3 py-2.5">Type</th>}
                {columns.tags && <th className="px-3 py-2.5">Tags</th>}
                {columns.encryptionStatus && <th className="px-3 py-2.5">Encryption</th>}
                {columns.sha256 && <th className="px-3 py-2.5">SHA-256</th>}
                {columns.ocrExcerpt && <th className="px-3 py-2.5">Excerpt</th>}
                {columns.size && <th className="px-3 py-2.5 text-right">Size</th>}
                {columns.updatedAt && <th className="px-3 py-2.5 text-right">Modified</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {scopedFiles.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-400">
                    No files in selected scope.
                  </td>
                </tr>
              ) : (
                scopedFiles.map((file) => (
                  <tr key={file.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                    {columns.name && (
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-slate-100">
                        {file.name}
                      </td>
                    )}
                    {columns.folder && (
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        /{file.folderId ? folderMap.get(file.folderId) || 'Folder' : 'Root'}
                      </td>
                    )}
                    {columns.type && (
                      <td className="px-3 py-2 font-mono uppercase text-slate-600 dark:text-slate-400">
                        {file.extension || file.category}
                      </td>
                    )}
                    {columns.tags && (
                      <td className="px-3 py-2 text-slate-500 dark:text-slate-400">
                        {file.tags.length > 0 ? file.tags.join(', ') : '—'}
                      </td>
                    )}
                    {columns.encryptionStatus && (
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">
                        {file.encryptionStatus === 'encrypted' ? 'AES-256-GCM' : 'Plaintext'}
                      </td>
                    )}
                    {columns.sha256 && (
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {file.sha256.slice(0, 12)}…
                      </td>
                    )}
                    {columns.ocrExcerpt && (
                      <td className="px-3 py-2 text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {file.ocrText || file.textExcerpt || '—'}
                      </td>
                    )}
                    {columns.size && (
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatBytes(file.size)}
                      </td>
                    )}
                    {columns.updatedAt && (
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {formatDate(file.updatedAt)}
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
