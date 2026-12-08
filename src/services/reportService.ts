import { ReportColumnsConfig, VaultFile, VaultFolder } from '../types/vault';
import { formatBytes, formatDate } from './seedWorkspace';

export interface ReportMetadata {
  title: string;
  scopeLabel: string;
  generatedAt: number;
}

function resolveFolderPath(folderId: string | null, folders: VaultFolder[]): string {
  if (!folderId) return '/Root';
  const map = new Map(folders.map((f) => [f.id, f]));
  const parts: string[] = [];
  let current: string | null = folderId;
  let guard = 0;
  while (current && guard < 12) {
    const found = map.get(current);
    if (!found) break;
    parts.unshift(found.name);
    current = found.parentId;
    guard++;
  }
  return parts.length > 0 ? `/${parts.join('/')}` : '/Root';
}

function buildRows(
  files: VaultFile[],
  folders: VaultFolder[],
  columns: ReportColumnsConfig,
): Array<Record<string, string | number>> {
  return files.map((file) => {
    const row: Record<string, string | number> = {};
    if (columns.name) row['File Name'] = file.name;
    if (columns.folder) row['Folder Path'] = resolveFolderPath(file.folderId, folders);
    if (columns.type) row['Type'] = `${file.category} (.${file.extension || 'bin'})`;
    if (columns.size) row['Size'] = formatBytes(file.size);
    if (columns.updatedAt) row['Modified'] = formatDate(file.updatedAt);
    if (columns.tags) row['Tags'] = file.tags.length > 0 ? file.tags.join(', ') : '—';
    if (columns.encryptionStatus) {
      row['Encryption'] = file.encryptionStatus === 'encrypted' ? 'AES-256-GCM Encrypted' : 'Plaintext (Local)';
    }
    if (columns.sha256) row['SHA-256 Digest'] = file.sha256.slice(0, 16) + '…';
    if (columns.ocrExcerpt) {
      const excerpt = file.encryptionStatus === 'plaintext' ? file.ocrText || file.textExcerpt || '' : '';
      row['OCR / Content Excerpt'] = excerpt ? excerpt.slice(0, 140) : '—';
    }
    return row;
  });
}

export async function exportFilesToXlsx(
  files: VaultFile[],
  folders: VaultFolder[],
  columns: ReportColumnsConfig,
  meta: ReportMetadata,
): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const rows = buildRows(files, folders, columns);
  const colKeys = rows.length > 0 ? Object.keys(rows[0]) : ['Notice'];
  const data: Array<Array<{ value: string | number; type: StringConstructor | NumberConstructor }>> = [];
  data.push(colKeys.map((key) => ({ value: key, type: String })));
  if (rows.length === 0) {
    data.push([{ value: 'No files in scope', type: String }]);
  } else {
    for (const row of rows) {
      data.push(colKeys.map((key) => {
        const value = row[key];
        return typeof value === 'number'
          ? { value, type: Number }
          : { value: String(value ?? ''), type: String };
      }));
    }
  }

  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  const encryptedCount = files.filter((f) => f.encryptionStatus === 'encrypted').length;
  const ocrCount = files.filter((f) => Boolean(f.ocrText)).length;
  data.push(
    [{ value: 'Report Title', type: String }, { value: meta.title, type: String }],
    [{ value: 'Scope', type: String }, { value: meta.scopeLabel, type: String }],
    [{ value: 'Generated At', type: String }, { value: formatDate(meta.generatedAt), type: String }],
    [{ value: 'Total Files', type: String }, { value: files.length, type: Number }],
    [{ value: 'Total Size', type: String }, { value: formatBytes(totalBytes), type: String }],
    [{ value: 'Encrypted Files (AES-256-GCM)', type: String }, { value: encryptedCount, type: Number }],
    [{ value: 'OCR Indexed Files', type: String }, { value: ocrCount, type: Number }],
  );

  const safeSlug = meta.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vaultfiler-report';
  await writeXlsxFile(data, {
    sheet: 'VaultFiler Report',
    columns: colKeys.map((key) => ({
      width: Math.max(key.length + 4, key === 'OCR / Content Excerpt' ? 44 : key === 'File Name' ? 32 : 20),
    })),
  }).toFile(`${safeSlug}.xlsx`);
}

export async function exportFilesToPdf(
  files: VaultFile[],
  folders: VaultFolder[],
  columns: ReportColumnsConfig,
  meta: ReportMetadata,
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const activeColCount = Object.values(columns).filter(Boolean).length;
  const orientation = activeColCount > 5 ? 'landscape' : 'portrait';
  const doc = new jsPDF({ orientation, unit: 'pt', format: 'a4' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text(meta.title, 40, 44);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
  const encryptedCount = files.filter((f) => f.encryptionStatus === 'encrypted').length;
  doc.text(
    `Scope: ${meta.scopeLabel}  |  Files: ${files.length}  |  Total Size: ${formatBytes(totalBytes)}  |  Encrypted: ${encryptedCount}`,
    40,
    63,
  );
  doc.text(`Generated: ${formatDate(meta.generatedAt)}  |  VaultFiler Local-First Suite`, 40, 77);

  const rows = buildRows(files, folders, columns);
  const headers = rows.length > 0 ? Object.keys(rows[0]) : ['Notice'];
  const body =
    rows.length > 0 ? rows.map((r) => headers.map((h) => String(r[h] ?? ''))) : [['No files matched the selected scope.']];

  autoTable(doc, {
    startY: 94,
    head: [headers],
    body,
    styles: {
      fontSize: 8,
      cellPadding: 5,
      overflow: 'linebreak',
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [248, 250, 252],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 40, right: 40, bottom: 40 },
    didDrawPage: (data) => {
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(`Page ${data.pageNumber}`, 40, pageHeight - 20);
    },
  });

  const safeSlug = meta.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vaultfiler-report';
  doc.save(`${safeSlug}.pdf`);
}
