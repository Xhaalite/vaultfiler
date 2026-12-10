import { decryptBytes, encryptBytes, LEGACY_PBKDF2_ITERATIONS } from './cryptoService';
import { localVaultDb } from './localVaultDb';

export async function migrateLegacyFiles(passphrase: string, signal?: AbortSignal) {
  let upgraded = 0;
  const failed: string[] = [];
  for (const file of await localVaultDb.getAllFiles()) {
    if (signal?.aborted) break;
    const meta = file.cryptoMeta;
    if (file.encryptionStatus !== 'encrypted' || !meta ||
        (meta.iterations ?? LEGACY_PBKDF2_ITERATIONS) !== LEGACY_PBKDF2_ITERATIONS) continue;

    try {
      const ciphertext = await localVaultDb.getBlob(file.id);
      if (!ciphertext) throw new Error('File contents are missing.');
      const plaintext = await decryptBytes(ciphertext, passphrase, meta, undefined, signal);
      try {
        if (signal?.aborted) break;
        const next = await encryptBytes(plaintext, passphrase);
        if (signal?.aborted) break;
        await localVaultDb.saveFileWithBlob({ ...file, cryptoMeta: next.meta }, next.ciphertext, file, {
          passphrase, signal,
        });
        upgraded++;
      } finally {
        new Uint8Array(plaintext).fill(0);
      }
    } catch {
      if (signal?.aborted) break;
      failed.push(file.name);
    }
  }
  return { upgraded, failed };
}
