import JSZip from 'jszip';
import { VaultFile } from '../types/vault';
import { decryptBytes } from './cryptoService';
import { localVaultDb } from './localVaultDb';

export interface RenameConfig {
  prefix: string;
  suffix: string;
  findText: string;
  replaceText: string;
  useSequential: boolean;
  startIndex: number;
}

export function computeRenamedFilename(
  originalName: string,
  index: number,
  config: RenameConfig,
): string {
  const dotIdx = originalName.lastIndexOf('.');
  const base = dotIdx > 0 ? originalName.slice(0, dotIdx) : originalName;
  const ext = dotIdx > 0 ? originalName.slice(dotIdx) : '';

  let nextBase = base;
  if (config.findText) {
    nextBase = nextBase.split(config.findText).join(config.replaceText);
  }
  const seq = config.useSequential ? `_${String(config.startIndex + index).padStart(3, '0')}` : '';
  return `${config.prefix}${nextBase}${config.suffix}${seq}${ext}`.trim() || originalName;
}

export async function exportBatchZip(
  files: VaultFile[],
  passphrase: string | null,
  onProgress?: (completed: number, total: number) => void,
  signal?: AbortSignal,
): Promise<{ exportedCount: number; skippedEncrypted: number }> {
  const zip = new JSZip();
  let exportedCount = 0;
  let skippedEncrypted = 0;
  const decrypted = new Set<ArrayBuffer>();

  try {
    for (let i = 0; i < files.length; i++) {
      signal?.throwIfAborted();
      const file = files[i];
      const rawBlob = await localVaultDb.getBlob(file.id);
      if (!rawBlob) {
        if (onProgress) onProgress(i + 1, files.length);
        continue;
      }

      if (file.encryptionStatus === 'encrypted') {
        if (!passphrase || !file.cryptoMeta) {
          skippedEncrypted++;
          if (onProgress) onProgress(i + 1, files.length);
          continue;
        }
        try {
          const plain = await decryptBytes(rawBlob, passphrase, file.cryptoMeta, undefined, signal);
          decrypted.add(plain);
          signal?.throwIfAborted();
          zip.file(file.name, plain);
          exportedCount++;
        } catch {
          signal?.throwIfAborted();
          skippedEncrypted++;
        }
      } else {
        zip.file(file.name, rawBlob);
        exportedCount++;
      }
      if (onProgress) onProgress(i + 1, files.length);
    }

    if (exportedCount === 0) {
      return { exportedCount: 0, skippedEncrypted };
    }

    signal?.throwIfAborted();
    const archiveBlob = await zip.generateAsync({ type: 'blob' });
    signal?.throwIfAborted();
    const url = URL.createObjectURL(archiveBlob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `vaultfiler-batch-${new Date().toISOString().slice(0, 10)}.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    return { exportedCount, skippedEncrypted };
  } finally {
    for (const bytes of decrypted) new Uint8Array(bytes).fill(0);
  }
}
