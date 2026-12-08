import {
  EncryptedSyncEnvelope,
  SyncConfig,
  SyncLogEntry,
  VaultFile,
  VaultFolder,
} from '../types/vault';
import {
  arrayBufferToBase64,
  base64ToArrayBuffer,
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  sha256Hex,
  LEGACY_PBKDF2_ITERATIONS,
  PBKDF2_ITERATIONS,
} from './cryptoService';
import { localVaultDb, protectFileIndex } from './localVaultDb';
import { generateId } from './seedWorkspace';

interface SyncedItemPayload {
  kind: 'file' | 'folder';
  file?: VaultFile;
  folder?: VaultFolder;
}

export async function isEnvelopeConsistentWithPayload(
  envelope: EncryptedSyncEnvelope,
  payload: unknown,
): Promise<boolean> {
  if (!payload || typeof payload !== 'object') return false;
  const item = payload as Partial<SyncedItemPayload>;
  if (envelope.format === 2) {
    const encrypted = envelope.ciphertext ?? envelope.metadataCiphertext;
    if (envelope.checksum !== await sha256Hex(base64ToArrayBuffer(encrypted))) return false;
  }

  if (item.kind === 'file' && item.file) {
    const file = item.file;
    const fileVersion = file.syncVersion || 1;
    return (
      envelope.id === file.id &&
      Number.isSafeInteger(envelope.updatedAt) &&
      envelope.updatedAt === file.updatedAt &&
      Number.isSafeInteger(envelope.version) &&
      Number.isSafeInteger(fileVersion) &&
      fileVersion >= 1 &&
      envelope.version === fileVersion &&
      /^[a-f0-9]{64}$/.test(file.sha256) &&
      (envelope.format === 2 || envelope.checksum === file.sha256)
    );
  }

  if (item.kind === 'folder' && item.folder) {
    const folder = item.folder;
    const checksum = await sha256Hex(
      new TextEncoder().encode(JSON.stringify(folder)).buffer,
    );
    return (
      envelope.id === folder.id &&
      Number.isSafeInteger(envelope.updatedAt) &&
      envelope.updatedAt === folder.updatedAt &&
      envelope.version === 1 &&
      (envelope.format === 2 || envelope.checksum === checksum)
    );
  }

  return false;
}

export function isNewerSyncRevision(
  revision: { updatedAt: number; version: number },
  localUpdatedAt: number,
  localVersion = 0,
): boolean {
  return (
    Number.isSafeInteger(revision.updatedAt) &&
    Number.isSafeInteger(revision.version) &&
    revision.version >= 1 &&
    Number.isSafeInteger(localUpdatedAt) &&
    Number.isSafeInteger(localVersion) &&
    (revision.updatedAt > localUpdatedAt ||
      (revision.updatedAt === localUpdatedAt && revision.version > localVersion))
  );
}

interface ManifestItem {
  format?: 2;
  id: string;
  version: number;
  updatedAt: number;
  checksum: string;
  deleted?: boolean;
  byteLength: number;
}

export async function testSyncConnection(config: SyncConfig): Promise<{
  ok: boolean;
  encryptedRecordCount?: number;
  error?: string;
}> {
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(config.workspaceId)) {
    return { ok: false, error: 'Workspace ID must be 8-64 characters (letters, numbers, - or _).' };
  }
  const base = config.endpointUrl.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/${encodeURIComponent(config.workspaceId)}/test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await res.json();
    if (!res.ok) {
      return { ok: false, error: data.error || 'Sync endpoint rejected connection.' };
    }
    return { ok: true, encryptedRecordCount: data.encryptedRecordCount ?? 0 };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error reaching sync server.',
    };
  }
}

export async function fetchRemoteManifest(config: SyncConfig): Promise<ManifestItem[]> {
  const base = config.endpointUrl.replace(/\/+$/, '');
  const res = await fetch(`${base}/${encodeURIComponent(config.workspaceId)}/manifest`);
  if (!res.ok) {
    throw new Error('Failed to fetch encrypted sync manifest.');
  }
  const data = (await res.json()) as { items: ManifestItem[] };
  return data.items || [];
}

function syncContext(workspace: string, id: string, purpose: 'metadata' | 'content'): string {
  return JSON.stringify(['VaultFiler sync v2', workspace, id, purpose]);
}

async function buildEncryptedFileEnvelope(
  file: VaultFile,
  passphrase: string,
  workspace: string,
): Promise<EncryptedSyncEnvelope> {
  const rawBlob = await localVaultDb.getBlob(file.id);
  let plainBytes: ArrayBuffer;
  if (!rawBlob) {
    throw new Error(`Local file data is missing for ${file.id}.`);
  } else if (file.encryptionStatus === 'encrypted') {
    if (!file.cryptoMeta) throw new Error(`Local encryption metadata is missing for ${file.id}.`);
    plainBytes = await decryptBytes(rawBlob, passphrase, file.cryptoMeta);
  } else {
    plainBytes = rawBlob;
  }

  const encryptedPayload = await encryptBytes(
    plainBytes, passphrase, syncContext(workspace, file.id, 'content'),
  );
  const metadataPayload: SyncedItemPayload = {
    kind: 'file',
    file: {
      ...protectFileIndex(file),
      syncState: 'synced',
      lastSyncedAt: Date.now(),
    },
  };
  const encryptedMeta = await encryptJson(
    metadataPayload, passphrase, undefined, syncContext(workspace, file.id, 'metadata'),
  );

  return {
    format: 2,
    metadataSalt: encryptedMeta.saltB64,
    id: file.id,
    version: file.syncVersion || 1,
    updatedAt: file.updatedAt,
    checksum: await sha256Hex(encryptedPayload.ciphertext),
    iv: encryptedPayload.meta.iv,
    salt: encryptedPayload.meta.salt,
    metadataCiphertext: encryptedMeta.ciphertextB64,
    metadataIv: encryptedMeta.ivB64,
    ciphertext: arrayBufferToBase64(encryptedPayload.ciphertext),
  };
}

async function buildEncryptedFolderEnvelope(
  folder: VaultFolder,
  passphrase: string,
  workspace: string,
): Promise<EncryptedSyncEnvelope> {
  const encryptedMeta = await encryptJson<SyncedItemPayload>(
    { kind: 'folder', folder },
    passphrase,
    undefined,
    syncContext(workspace, folder.id, 'metadata'),
  );
  const checksum = await sha256Hex(base64ToArrayBuffer(encryptedMeta.ciphertextB64));
  return {
    format: 2,
    metadataSalt: encryptedMeta.saltB64,
    id: folder.id,
    version: 1,
    updatedAt: folder.updatedAt,
    checksum,
    iv: encryptedMeta.ivB64,
    salt: encryptedMeta.saltB64,
    metadataCiphertext: encryptedMeta.ciphertextB64,
    metadataIv: encryptedMeta.ivB64,
  };
}

export async function runTwoWayEncryptedSync(
  config: SyncConfig,
  passphrase: string,
): Promise<{
  pushed: number;
  pulled: number;
  deletedRemote: number;
  logs: SyncLogEntry[];
}> {
  if (!config.enabled) {
    throw new Error('Cloud sync is currently disabled.');
  }
  if (!passphrase) {
    throw new Error('Master passphrase is required to encrypt and decrypt sync envelopes.');
  }
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(config.workspaceId)) {
    throw new Error('Workspace ID must be 8-64 characters (letters, numbers, - or _).');
  }

  const base = config.endpointUrl.replace(/\/+$/, '');
  let pushed = 0;
  let pulled = 0;
  let deletedRemote = 0;

  // 1. Flush queued deletions
  const queue = await localVaultDb.getSyncQueue();
  for (const item of queue) {
    if (item.action === 'delete') {
      const delRes = await fetch(
        `${base}/${encodeURIComponent(config.workspaceId)}/items/${encodeURIComponent(item.id)}`,
        { method: 'DELETE' },
      );
      if (delRes.ok) {
        deletedRemote++;
        await localVaultDb.dequeueSync(item.id);
      }
    }
  }

  // 2. Fetch remote manifest
  const remoteManifest = await fetchRemoteManifest(config);
  const remoteMap = new Map(remoteManifest.map((m) => [m.id, m]));

  const localFiles = await localVaultDb.getAllFiles();
  const localFolders = await localVaultDb.getAllFolders();
  const localFileMap = new Map(localFiles.map((f) => [f.id, f]));
  const localFolderMap = new Map(localFolders.map((f) => [f.id, f]));

  // 3. Push newer local folders & files
  for (const folder of localFolders) {
    const remote = remoteMap.get(folder.id);
    if (!remote || folder.updatedAt > remote.updatedAt ||
        (folder.updatedAt === remote.updatedAt && remote.format === undefined)) {
      const envelope = await buildEncryptedFolderEnvelope(folder, passphrase, config.workspaceId);
      const putRes = await fetch(
        `${base}/${encodeURIComponent(config.workspaceId)}/items/${encodeURIComponent(folder.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(envelope),
        },
      );
      if (putRes.ok) {
        pushed++;
        await localVaultDb.dequeueSync(folder.id);
      }
    }
  }

  for (const file of localFiles) {
    const remote = remoteMap.get(file.id);
    if (!remote || isNewerSyncRevision({ updatedAt: file.updatedAt, version: file.syncVersion || 1 }, remote.updatedAt, remote.version) ||
        (remote.format === undefined && remote.checksum === file.sha256 && file.updatedAt === remote.updatedAt &&
          (file.syncVersion || 1) === remote.version)) {
      const envelope = await buildEncryptedFileEnvelope(file, passphrase, config.workspaceId);
      const putRes = await fetch(
        `${base}/${encodeURIComponent(config.workspaceId)}/items/${encodeURIComponent(file.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(envelope),
        },
      );
      if (putRes.ok) {
        await localVaultDb.saveFile({
          ...file,
          syncState: 'synced',
          lastSyncedAt: Date.now(),
        });
        await localVaultDb.dequeueSync(file.id);
        pushed++;
      }
    }
  }

  // 4. Pull newer or missing remote encrypted records
  for (const remote of remoteManifest) {
    if (remote.deleted) continue;
    const localFile = localFileMap.get(remote.id);
    const localFolder = localFolderMap.get(remote.id);
    const localUpdatedAt = localFile?.updatedAt ?? localFolder?.updatedAt ?? 0;

    const localVersion = localFile?.syncVersion ?? (localFolder ? 1 : 0);
    if (
      (!localFile && !localFolder) ||
      isNewerSyncRevision(remote, localUpdatedAt, localVersion)
    ) {
      const res = await fetch(
        `${base}/${encodeURIComponent(config.workspaceId)}/items/${encodeURIComponent(remote.id)}`,
      );
      if (!res.ok) continue;
      const envelope = (await res.json()) as EncryptedSyncEnvelope;
      if (envelope.format !== undefined && envelope.format !== 2) {
        throw new Error('Unsupported sync envelope format.');
      }
      if (envelope.format === 2 && !envelope.metadataSalt) {
        throw new Error('Missing sync metadata salt.');
      }
      const currentFormat = envelope.format === 2;
      const meta = await decryptJson<SyncedItemPayload>(
        envelope.metadataCiphertext,
        passphrase,
        envelope.metadataIv,
        currentFormat ? envelope.metadataSalt! : envelope.salt,
        currentFormat ? PBKDF2_ITERATIONS : LEGACY_PBKDF2_ITERATIONS,
        currentFormat ? syncContext(config.workspaceId, remote.id, 'metadata') : undefined,
      );

      if (
        envelope.id !== remote.id ||
        !(await isEnvelopeConsistentWithPayload(envelope, meta))
      ) {
        throw new Error(`Remote envelope metadata mismatch for ${remote.id}.`);
      }

      if (!isNewerSyncRevision(envelope, localUpdatedAt, localVersion)) {
        continue;
      }

      if (meta.kind === 'folder' && meta.folder) {
        await localVaultDb.saveFolder(meta.folder);
        pulled++;
      } else if (meta.kind === 'file' && meta.file) {
        const cipherBytes = envelope.ciphertext
          ? base64ToArrayBuffer(envelope.ciphertext)
          : new ArrayBuffer(0);
        const plainBytes = await decryptBytes(cipherBytes, passphrase, {
          algorithm: 'AES-256-GCM',
          kdf: 'PBKDF2-SHA256',
          iterations: currentFormat ? PBKDF2_ITERATIONS : LEGACY_PBKDF2_ITERATIONS,
          iv: envelope.iv,
          salt: envelope.salt,
          encryptedAt: envelope.updatedAt,
        }, currentFormat ? syncContext(config.workspaceId, remote.id, 'content') : undefined);
        const actualChecksum = await sha256Hex(plainBytes);
        if (actualChecksum !== meta.file.sha256) {
          throw new Error(`Remote checksum mismatch for ${meta.file.id}.`);
        }

        let storedBytes = plainBytes;
        let cryptoMeta = meta.file.cryptoMeta;
        if (meta.file.encryptionStatus === 'encrypted') {
          const reEncrypted = await encryptBytes(plainBytes, passphrase);
          storedBytes = reEncrypted.ciphertext;
          cryptoMeta = reEncrypted.meta;
        }

        await localVaultDb.saveFileWithBlob({
          ...meta.file,
          cryptoMeta,
          syncState: 'synced',
          lastSyncedAt: Date.now(),
        }, storedBytes, localFile ?? null);
        pulled++;
      }
    }
  }

  const updatedConfig: SyncConfig = {
    ...config,
    lastSyncAt: Date.now(),
  };
  await localVaultDb.saveSyncConfig(updatedConfig);

  const logs = await localVaultDb.appendSyncLog({
    id: generateId('sync'),
    timestamp: Date.now(),
    direction: 'push',
    status: 'success',
    message: `Synced workspace ${config.workspaceId}: ${pushed} pushed, ${pulled} pulled, ${deletedRemote} pruned.`,
  });

  return { pushed, pulled, deletedRemote, logs };
}
