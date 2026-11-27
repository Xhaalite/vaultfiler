import { FileCategory, VaultFile, VaultFolder } from '../types/vault';
import { sha256Hex } from './cryptoService';
import { localVaultDb } from './localVaultDb';

export function generateId(prefix = 'vf'): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return `${prefix}_${hex}`;
}

export function getExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx === -1 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function categorizeFile(filename: string, mimeType = ''): FileCategory {
  const ext = getExtension(filename);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg'].includes(ext) || mimeType.startsWith('image/')) {
    return 'image';
  }
  if (['xlsx', 'xls', 'csv', 'ods', 'tsv'].includes(ext)) {
    return 'spreadsheet';
  }
  if (['ts', 'tsx', 'js', 'jsx', 'json', 'yaml', 'yml', 'py', 'go', 'rs', 'sql', 'html', 'css'].includes(ext)) {
    return 'code';
  }
  if (['zip', 'tar', 'gz', '7z', 'rar'].includes(ext)) {
    return 'archive';
  }
  if (['pdf', 'doc', 'docx', 'txt', 'md', 'rtf', 'odt'].includes(ext) || mimeType.startsWith('text/')) {
    return 'document';
  }
  return 'other';
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const value = bytes / Math.pow(k, i);
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${sizes[i]}`;
}

export function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

async function renderScanImage(title: string, lines: string[]): Promise<ArrayBuffer> {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 820;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new TextEncoder().encode(lines.join('\n')).buffer;
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText(title, 76, 112);

  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(76, 138);
  ctx.lineTo(canvas.width - 76, 138);
  ctx.stroke();

  ctx.fillStyle = '#1E293B';
  ctx.font = '24px monospace';
  let y = 196;
  for (const line of lines) {
    ctx.fillText(line, 76, y);
    y += 44;
  }

  return new Promise<ArrayBuffer>((resolve) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        resolve(new TextEncoder().encode(lines.join('\n')).buffer);
        return;
      }
      resolve(await blob.arrayBuffer());
    }, 'image/png');
  });
}

export async function ensureSeedWorkspace(): Promise<void> {
  const seeded = await localVaultDb.getKv<boolean>('seeded');
  const existingFiles = await localVaultDb.getAllFiles();
  if (seeded || existingFiles.length > 0) {
    return;
  }

  const now = Date.now();
  const day = 86_400_000;

  const folders: VaultFolder[] = [
    { id: 'fld_contracts', name: 'Contracts & Legal', parentId: null, createdAt: now - 14 * day, updatedAt: now - 2 * day },
    { id: 'fld_finance', name: 'Finance & Invoices', parentId: null, createdAt: now - 12 * day, updatedAt: now - 1 * day },
    { id: 'fld_scans', name: 'Research & Scans', parentId: null, createdAt: now - 9 * day, updatedAt: now - 3 * day },
    { id: 'fld_specs', name: 'Engineering Specs', parentId: null, createdAt: now - 7 * day, updatedAt: now - 1 * day },
  ];

  for (const folder of folders) {
    await localVaultDb.saveFolder(folder);
  }

  const textDocs: Array<{
    id: string;
    name: string;
    folderId: string;
    mimeType: string;
    content: string;
    tags: string[];
    starred: boolean;
    updatedOffset: number;
  }> = [
    {
      id: 'file_arch_brief',
      name: 'Security_Architecture_Brief.md',
      folderId: 'fld_specs',
      mimeType: 'text/markdown',
      content: [
        '# Local-First Zero-Knowledge Security Brief',
        '',
        '- Key Derivation: PBKDF2-SHA256 with 310,000 iterations and per-record 16-byte CSPRNG salt.',
        '- Payload Cipher: AES-256-GCM with unique 12-byte initialization vectors.',
        '- Sync Boundary: Plaintext bytes and user passphrases never leave the local device.',
        '- Integrity: Every stored file carries a verified SHA-256 content digest.',
      ].join('\n'),
      tags: ['security', 'architecture', 'e2ee'],
      starred: true,
      updatedOffset: 1 * day,
    },
    {
      id: 'file_expense_csv',
      name: 'Q4_Expense_Ledger.csv',
      folderId: 'fld_finance',
      mimeType: 'text/csv',
      content: [
        'Date,Vendor,Category,AmountUSD,Status',
        '2026-10-04,Northwind Cloud Compute,Infrastructure,1420.00,Reconciled',
        '2026-10-18,Meridian Legal LLP,Compliance Audit,3850.00,Approved',
        '2026-11-02,Helios Colocation,Hardware Rack,940.50,Reconciled',
        '2026-11-15,Pacific Courier,Document Archive,185.25,Pending',
      ].join('\n'),
      tags: ['finance', 'q4', 'ledger'],
      starred: false,
      updatedOffset: 2 * day,
    },
    {
      id: 'file_sync_schema',
      name: 'Vault_Sync_Schema.json',
      folderId: 'fld_specs',
      mimeType: 'application/json',
      content: JSON.stringify(
        {
          schemaVersion: '1.2.0',
          cipherSuite: 'AES-256-GCM',
          kdf: 'PBKDF2-SHA256',
          offlineQueue: true,
          conflictStrategy: 'last-write-wins-verified',
        },
        null,
        2,
      ),
      tags: ['schema', 'sync', 'json'],
      starred: false,
      updatedOffset: 3 * day,
    },
    {
      id: 'file_compliance_txt',
      name: 'Compliance_Checklist_2026.txt',
      folderId: 'fld_contracts',
      mimeType: 'text/plain',
      content: [
        'ANNUAL DATA RETENTION & ENCRYPTION CHECKLIST',
        '1. Confirm all vendor NDAs carry verified SHA-256 digests.',
        '2. Export quarterly XLSX file inventory for external auditors.',
        '3. Run OCR indexing on scanned paper receipts prior to archive.',
        '4. Rotate master vault passphrase every 180 days.',
      ].join('\n'),
      tags: ['compliance', 'audit', 'legal'],
      starred: true,
      updatedOffset: 4 * day,
    },
  ];

  for (const doc of textDocs) {
    const bytes = new TextEncoder().encode(doc.content).buffer;
    const sha256 = await sha256Hex(bytes);
    const fileRecord: VaultFile = {
      id: doc.id,
      name: doc.name,
      folderId: doc.folderId,
      mimeType: doc.mimeType,
      extension: getExtension(doc.name),
      category: categorizeFile(doc.name, doc.mimeType),
      size: bytes.byteLength,
      createdAt: now - doc.updatedOffset - 2 * day,
      updatedAt: now - doc.updatedOffset,
      tags: doc.tags,
      starred: doc.starred,
      sha256,
      encryptionStatus: 'plaintext',
      textExcerpt: doc.content.slice(0, 400),
      syncState: 'local-only',
      syncVersion: 1,
    };
    await localVaultDb.saveBlob(doc.id, bytes);
    await localVaultDb.saveFile(fileRecord);
  }

  const scanSpecs: Array<{
    id: string;
    name: string;
    folderId: string;
    title: string;
    lines: string[];
    tags: string[];
    starred: boolean;
    preIndexedText?: string;
    updatedOffset: number;
  }> = [
    {
      id: 'file_invoice_scan',
      name: 'Invoice_2026_Q4_CloudInfra.png',
      folderId: 'fld_finance',
      title: 'INVOICE #INV-2026-4092',
      lines: [
        'Issuer: Northwind Infrastructure Group',
        'Bill To: VaultFiler Operations Dept',
        'Invoice Date: November 14, 2026',
        'Service: Dedicated Encrypted Backup Nodes',
        'Subtotal: $1,420.00 USD',
        'Tax (0%): $0.00 USD',
        'Total Due: $1,420.00 USD',
        'Reference ID: NW-88421-Q4',
      ],
      tags: ['invoice', 'finance', 'scan'],
      starred: true,
      preIndexedText:
        'INVOICE #INV-2026-4092 Issuer: Northwind Infrastructure Group Bill To: VaultFiler Operations Dept Invoice Date: November 14, 2026 Service: Dedicated Encrypted Backup Nodes Total Due: $1,420.00 USD Reference ID: NW-88421-Q4',
      updatedOffset: 1 * day,
    },
    {
      id: 'file_nda_scan',
      name: 'NDA_Vendor_Agreement_Scan.png',
      folderId: 'fld_contracts',
      title: 'MUTUAL NON-DISCLOSURE AGREEMENT',
      lines: [
        'Agreement Ref: NDA-2026-MERIDIAN-09',
        'Effective Date: October 01, 2026',
        'Party A: Meridian Security Systems Inc.',
        'Party B: VaultFiler Engineering Lab',
        'Confidentiality Term: 5 Years from Execution',
        'Governing Law: State of Delaware',
        'Authorized Signatory: Elena Rostova',
      ],
      tags: ['nda', 'contract', 'legal', 'scan'],
      starred: false,
      updatedOffset: 5 * day,
    },
    {
      id: 'file_lab_scan',
      name: 'Lab_Calibration_Certificate.png',
      folderId: 'fld_scans',
      title: 'HARDWARE HSM CALIBRATION CERTIFICATE',
      lines: [
        'Certificate No: HSM-CERT-7731',
        'Inspection Date: November 08, 2026',
        'Entropy Source: FIPS 140-3 Hardware RNG',
        'Thermal Drift: 0.002 ppm Nominal',
        'Inspector: Marcus Chen, Lead Auditor',
        'Status: PASSED ALL VERIFICATION CHECKS',
      ],
      tags: ['hardware', 'certificate', 'audit', 'scan'],
      starred: false,
      updatedOffset: 6 * day,
    },
  ];

  for (const scan of scanSpecs) {
    const bytes = await renderScanImage(scan.title, scan.lines);
    const sha256 = await sha256Hex(bytes);
    const fileRecord: VaultFile = {
      id: scan.id,
      name: scan.name,
      folderId: scan.folderId,
      mimeType: 'image/png',
      extension: 'png',
      category: 'image',
      size: bytes.byteLength,
      createdAt: now - scan.updatedOffset - day,
      updatedAt: now - scan.updatedOffset,
      tags: scan.tags,
      starred: scan.starred,
      sha256,
      encryptionStatus: 'plaintext',
      ...(scan.preIndexedText
        ? {
            ocrText: scan.preIndexedText,
            ocrIndexedAt: now - scan.updatedOffset,
            ocrConfidence: 96,
          }
        : {}),
      syncState: 'local-only',
      syncVersion: 1,
    };
    await localVaultDb.saveBlob(scan.id, bytes);
    await localVaultDb.saveFile(fileRecord);
  }

  await localVaultDb.setKv('seeded', true);
}
