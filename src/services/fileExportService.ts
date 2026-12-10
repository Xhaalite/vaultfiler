import { VaultFile } from '../types/vault';
import { decryptBytes } from './cryptoService';

export async function exportDecryptedFile(
  file: VaultFile,
  raw: ArrayBuffer,
  passphrase: string,
  signal: AbortSignal,
): Promise<void> {
  if (!file.cryptoMeta) throw new Error('Missing encryption metadata.');

  const bytes = await decryptBytes(raw, passphrase, file.cryptoMeta, undefined, signal);
  try {
    signal.throwIfAborted();
    const blob = new Blob([bytes], { type: file.mimeType || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  } finally {
    new Uint8Array(bytes).fill(0);
  }
}
