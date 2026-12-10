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
      (file.encryptionStatus === 'encrypted' || file.encryptionStatus === 'plaintext') &&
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
  checksum?: string;
  mutationTag?: string;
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

async function readManifest(config: SyncConfig, signal?: AbortSignal): Promise<{ items: ManifestItem[]; conditionalWrites: boolean }> {
  const base = config.endpointUrl.replace(/\/+$/, '');
  const res = await fetch(`${base}/${encodeURIComponent(config.workspaceId)}/manifest`, { cache: 'no-store', signal });
  if (!res.ok) throw new Error('Failed to fetch encrypted sync manifest.');
  const data = (await res.json()) as { items: ManifestItem[] };
  return {
    items: data.items || [],
    conditionalWrites: res.headers.get('X-VaultFiler-Sync-Protocol') === '2',
  };
}

export async function fetchRemoteManifest(config: SyncConfig): Promise<ManifestItem[]> {
  return (await readManifest(config)).items;
}

function syncContext(workspace: string, id: string, purpose: 'metadata' | 'content'): string {
  return JSON.stringify(['VaultFiler sync v2', workspace, id, purpose]);
}

async function readLocalContent(file: VaultFile, passphrase: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const rawBlob = await localVaultDb.getBlob(file.id);
  if (!rawBlob) throw new Error(`Local file data is missing for ${file.id}.`);
  if (file.encryptionStatus !== 'encrypted') return rawBlob;
  if (!file.cryptoMeta) throw new Error(`Local encryption metadata is missing for ${file.id}.`);
  return decryptBytes(rawBlob, passphrase, file.cryptoMeta, undefined, signal);
}

async function buildEncryptedFileEnvelope(
  file: VaultFile,
  plainBytes: ArrayBuffer,
  passphrase: string,
  workspace: string,
  signal?: AbortSignal,
): Promise<EncryptedSyncEnvelope> {
  if (await sha256Hex(plainBytes) !== file.sha256) {
    throw new Error(`File content does not match its metadata for ${file.id}.`);
  }
  signal?.throwIfAborted();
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
    metadataPayload, passphrase, syncContext(workspace, file.id, 'metadata'),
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

async function readRemoteRecord(
  url: string,
  id: string,
  workspace: string,
  passphrase: string,
  signal?: AbortSignal,
) {
  const response = await fetch(url, { cache: 'no-store', signal });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Unable to read sync record ${id}.`);
  const envelope = (await response.json()) as EncryptedSyncEnvelope;
  if (envelope.format !== undefined && envelope.format !== 2) {
    throw new Error('Unsupported sync envelope format.');
  }
  const current = envelope.format === 2;
  const salt = current ? envelope.metadataSalt : envelope.salt;
  if (!salt) throw new Error('Missing sync metadata salt.');
  const meta = await decryptJson<SyncedItemPayload>(
    envelope.metadataCiphertext, passphrase, envelope.metadataIv, salt,
    current ? PBKDF2_ITERATIONS : LEGACY_PBKDF2_ITERATIONS,
    current ? syncContext(workspace, id, 'metadata') : undefined,
    signal,
  );
  if (envelope.id !== id || !(await isEnvelopeConsistentWithPayload(envelope, meta))) {
    throw new Error(`Remote envelope metadata mismatch for ${id}.`);
  }
  return { envelope, meta };
}

async function readRemoteContent(
  envelope: EncryptedSyncEnvelope, file: VaultFile, workspace: string, passphrase: string, signal?: AbortSignal,
): Promise<ArrayBuffer> {
  if (!envelope.ciphertext) throw new Error(`Missing encrypted sync content for ${file.id}.`);
  const current = envelope.format === 2;
  const plain = await decryptBytes(base64ToArrayBuffer(envelope.ciphertext), passphrase, {
    algorithm: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: current ? PBKDF2_ITERATIONS : LEGACY_PBKDF2_ITERATIONS,
    iv: envelope.iv,
    salt: envelope.salt,
    encryptedAt: envelope.updatedAt,
  }, current ? syncContext(workspace, file.id, 'content') : undefined, signal);
  try {
    if (await sha256Hex(plain) !== file.sha256) throw new Error(`Remote checksum mismatch for ${file.id}.`);
    signal?.throwIfAborted();
  } catch (error) {
    new Uint8Array(plain).fill(0);
    throw error;
  }
  return plain;
}

function syncFileContentMetadata(file: VaultFile): string {
  const { cryptoMeta, syncState, lastSyncedAt, ...metadata } = protectFileIndex(file);
  return JSON.stringify(Object.entries(metadata)
    .filter(([, value]) => value !== undefined)
    .sort(([left], [right]) => left.localeCompare(right)));
}

export async function runTwoWayEncryptedSync(config: SyncConfig, passphrase: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (!config.enabled) throw new Error('Cloud sync is currently disabled.');
  if (!passphrase) throw new Error('Master passphrase is required to encrypt and decrypt sync envelopes.');
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(config.workspaceId)) {
    throw new Error('Workspace ID must be 8-64 characters (letters, numbers, - or _).');
  }

  const base = config.endpointUrl.replace(/\/+$/, '');
  const workspace = config.workspaceId;
  const itemUrl = (id: string) => `${base}/${encodeURIComponent(workspace)}/items/${encodeURIComponent(id)}`;
  const { items: manifest, conditionalWrites } = await readManifest(config, signal);
  const remoteMap = new Map(manifest.map((item) => [item.id, item]));
  const queue = await localVaultDb.getSyncQueue();
  const scoped = new Map(queue.filter((item) =>
    item.mutationId && item.itemId && item.workspaceId === workspace && item.endpointUrl === base,
  ).map((item) => [item.itemId!, item]));
  const legacyDeletes = new Set(queue.filter((item) => item.action === 'delete' &&
    (!item.mutationId || !item.itemId || !item.endpointUrl || !item.workspaceId)).map((item) => item.id));
  const blocked = new Set(legacyDeletes);
  let pushed = 0;
  let pulled = 0;
  let deletedRemote = 0;
  let migrated = 0;
  let conflicts = 0;

  async function mutate(method: 'PUT' | 'DELETE', id: string, remote?: ManifestItem, body?: EncryptedSyncEnvelope) {
    signal?.throwIfAborted();
    if (!conditionalWrites) {
      conflicts++;
      return false;
    }
    if (remote && !/^"[a-f0-9]{64}"$/.test(remote.mutationTag || '')) {
      conflicts++;
      return false;
    }
    const headers: Record<string, string> = remote
      ? { 'If-Match': remote.mutationTag! }
      : { 'If-None-Match': '*' };
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(itemUrl(id), { method, headers, body: body && JSON.stringify(body), redirect: 'error', signal });
    if ([409, 412, 428].includes(response.status)) {
      conflicts++;
      return false;
    }
    if (!response.ok) throw new Error(`Sync ${method} failed for ${id} (HTTP ${response.status}).`);
    return true;
  }

  for (const [id, action] of scoped) {
    signal?.throwIfAborted();
    if (action.action !== 'delete') continue;
    blocked.add(id);
    const remote = remoteMap.get(id);
    if (remote?.deleted) {
      await localVaultDb.acknowledgeSync(action);
      continue;
    }
    const baseRevision = action.baseRevision;
    if (remote && (!baseRevision || isNewerSyncRevision(remote, baseRevision.updatedAt, baseRevision.version))) {
      conflicts++;
      continue;
    }
    if (await mutate('DELETE', id, remote)) {
      deletedRemote++;
      await localVaultDb.acknowledgeSync(action);
    }
  }

  const localFiles = await localVaultDb.getAllFiles();
  const localFolders = await localVaultDb.getAllFolders();
  const fileMap = new Map(localFiles.map((file) => [file.id, file]));
  const folderMap = new Map(localFolders.map((folder) => [folder.id, folder]));
  const pushedIds = new Set<string>();

  for (const local of [...localFolders, ...localFiles]) {
    signal?.throwIfAborted();
    if (blocked.has(local.id)) continue;
    const file = 'syncVersion' in local ? local : undefined;
    const remote = remoteMap.get(local.id);
    if (remote?.deleted) {
      conflicts++;
      continue;
    }
    if (remote && !isNewerSyncRevision({ updatedAt: local.updatedAt, version: file?.syncVersion || 1 },
      remote.updatedAt, remote.version)) continue;
    if (!conditionalWrites) {
      conflicts++;
      continue;
    }
    let envelope: EncryptedSyncEnvelope;
    if (file) {
      const plain = await readLocalContent(file, passphrase, signal);
      try {
        envelope = await buildEncryptedFileEnvelope(file, plain, passphrase, workspace, signal);
      } finally {
        if (file.encryptionStatus === 'encrypted') new Uint8Array(plain).fill(0);
      }
    } else {
      envelope = await buildEncryptedFolderEnvelope(local as VaultFolder, passphrase, workspace);
    }
    if (await mutate('PUT', local.id, remote, envelope)) {
      pushedIds.add(local.id);
      const action = scoped.get(local.id);
      await localVaultDb.acknowledgeSync(action?.action === 'upsert' ? action : undefined, file);
      pushed++;
    }
  }

  for (const remote of manifest) {
    signal?.throwIfAborted();
    if (remote.deleted || blocked.has(remote.id) || pushedIds.has(remote.id)) continue;
    const localFile = fileMap.get(remote.id);
    const localFolder = folderMap.get(remote.id);
    const localUpdatedAt = localFile?.updatedAt ?? localFolder?.updatedAt ?? 0;
    const localVersion = localFile?.syncVersion ?? (localFolder ? 1 : 0);
    const shouldPull = (!localFile && !localFolder) || isNewerSyncRevision(remote, localUpdatedAt, localVersion);
    const mayMigrate = conditionalWrites && remote.format === undefined;
    const pending = scoped.get(remote.id);
    const mayAcknowledge = localFile && remote.format === 2 &&
      (pending?.action === 'upsert' || localFile.syncState === 'pending-push') &&
      localFile.updatedAt === remote.updatedAt && (localFile.syncVersion || 1) === remote.version;
    if (!shouldPull && !mayMigrate && !mayAcknowledge) continue;
    const record = await readRemoteRecord(itemUrl(remote.id), remote.id, workspace, passphrase, signal);
    signal?.throwIfAborted();
    if (!record) continue;
    const { envelope, meta } = record;
    const pull = shouldPull && ((!localFile && !localFolder) ||
      isNewerSyncRevision(envelope, localUpdatedAt, localVersion));
    const migrate = mayMigrate && envelope.format === undefined &&
      envelope.updatedAt === remote.updatedAt && envelope.version === remote.version &&
      envelope.checksum === remote.checksum;

    if (meta.kind === 'folder' && meta.folder) {
      if (migrate) {
        const upgraded = await buildEncryptedFolderEnvelope(meta.folder, passphrase, workspace);
        if (await mutate('PUT', envelope.id, remote, upgraded)) migrated++;
      }
      if (pull) {
        signal?.throwIfAborted();
        await localVaultDb.saveFolder(meta.folder);
        pulled++;
      }
    } else if (meta.kind === 'file' && meta.file) {
      const acknowledge = mayAcknowledge && localFile && envelope.format === 2 &&
        syncFileContentMetadata(meta.file) === syncFileContentMetadata(localFile);
      if (!pull && !migrate && !acknowledge) continue;
      const plain = await readRemoteContent(envelope, meta.file, workspace, passphrase, signal);
      try {
        if (migrate) {
          const upgraded = await buildEncryptedFileEnvelope(meta.file, plain, passphrase, workspace, signal);
          if (await mutate('PUT', envelope.id, remote, upgraded)) migrated++;
        }
        if (acknowledge) await localVaultDb.acknowledgeSync(pending, localFile);
        if (pull) {
          const encrypted = meta.file.encryptionStatus === 'encrypted'
            ? await encryptBytes(plain, passphrase)
            : undefined;
          await localVaultDb.saveFileWithBlob({
            ...meta.file,
            cryptoMeta: encrypted?.meta,
            syncState: 'synced',
            lastSyncedAt: Date.now(),
          }, encrypted?.ciphertext ?? plain, localFile ?? null, { passphrase, signal });
          pulled++;
        }
      } finally {
        new Uint8Array(plain).fill(0);
      }
    }
  }

  signal?.throwIfAborted();
  await localVaultDb.recordSyncCompletion(config);
  const review = conflicts > 0 || legacyDeletes.size > 0;
  const protocolMessage = conditionalWrites ? '' : ' The server supports reads only until upgraded.';
  const logs = await localVaultDb.appendSyncLog({
    id: generateId('sync'),
    timestamp: Date.now(),
    direction: 'push',
    status: review ? 'skipped' : 'success',
    message: `Synced workspace ${workspace}. ${pushed} pushed, ${pulled} pulled, ${deletedRemote} deleted, ${migrated} upgraded.` +
      (review ? ` ${conflicts} conflicts and ${legacyDeletes.size} unscoped deletions need review.` : '') + protocolMessage,
  });

  return { pushed, pulled, deletedRemote, migrated, conflicts, legacyDeletes: [...legacyDeletes], logs };
}
