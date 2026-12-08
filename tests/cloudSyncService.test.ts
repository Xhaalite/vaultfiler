import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  EncryptedSyncEnvelope,
  VaultFile,
  VaultFolder,
} from '../src/types/vault';
import {
  isEnvelopeConsistentWithPayload,
  isNewerSyncRevision,
  runTwoWayEncryptedSync,
} from '../src/services/cloudSyncService';
import {
  arrayBufferToBase64,
  encryptBytes,
  encryptJson,
  sha256Hex,
} from '../src/services/cryptoService';
import { localVaultDb } from '../src/services/localVaultDb';

const file: VaultFile = {
  id: 'file_1234',
  name: 'notes.txt',
  folderId: null,
  mimeType: 'text/plain',
  extension: 'txt',
  category: 'document',
  size: 5,
  createdAt: 100,
  updatedAt: 200,
  tags: [],
  starred: false,
  sha256: 'a'.repeat(64),
  encryptionStatus: 'plaintext',
  syncState: 'synced',
  syncVersion: 3,
};

const folder: VaultFolder = {
  id: 'folder_1234',
  name: 'Notes',
  parentId: null,
  createdAt: 100,
  updatedAt: 200,
};

function fileEnvelope(overrides: Partial<EncryptedSyncEnvelope> = {}): EncryptedSyncEnvelope {
  return {
    id: file.id,
    version: file.syncVersion,
    updatedAt: file.updatedAt,
    checksum: file.sha256,
    iv: 'a'.repeat(16),
    salt: 'b'.repeat(24),
    metadataCiphertext: 'c'.repeat(32),
    metadataIv: 'd'.repeat(16),
    ciphertext: 'e'.repeat(32),
    ...overrides,
  };
}

async function folderEnvelope(
  folderValue: VaultFolder = folder,
  overrides: Partial<EncryptedSyncEnvelope> = {},
): Promise<EncryptedSyncEnvelope> {
  const checksum = await sha256Hex(
    new TextEncoder().encode(JSON.stringify(folderValue)).buffer,
  );
  return {
    id: folderValue.id,
    version: 1,
    updatedAt: folderValue.updatedAt,
    checksum,
    iv: 'a'.repeat(16),
    salt: 'b'.repeat(24),
    metadataCiphertext: 'c'.repeat(32),
    metadataIv: 'd'.repeat(16),
    ...overrides,
  };
}

describe('isEnvelopeConsistentWithPayload', () => {
  it('accepts a file envelope whose authenticated metadata matches its outer fields', async () => {
    assert.equal(
      await isEnvelopeConsistentWithPayload(fileEnvelope(), { kind: 'file', file }),
      true,
    );
  });

  it('rejects timestamp, version, identifier, and checksum changes to a file envelope', async () => {
    for (const overrides of [
      { updatedAt: file.updatedAt + 1 },
      { version: file.syncVersion + 1 },
      { id: 'file_other' },
      { checksum: 'f'.repeat(64) },
      { version: 3.5 },
    ]) {
      assert.equal(
        await isEnvelopeConsistentWithPayload(fileEnvelope(overrides), {
          kind: 'file',
          file,
        }),
        false,
      );
    }
  });

  it('rejects invalid file revisions and non-hex digests', async () => {
    assert.equal(
      await isEnvelopeConsistentWithPayload(
        fileEnvelope({ updatedAt: Number.NaN }),
        { kind: 'file', file },
      ),
      false,
    );
    assert.equal(
      await isEnvelopeConsistentWithPayload(
          fileEnvelope({ version: Number.POSITIVE_INFINITY }),
        { kind: 'file', file },
      ),
      false,
    );
    assert.equal(
        await isEnvelopeConsistentWithPayload(
          fileEnvelope({ updatedAt: 200.5 }),
          { kind: 'file', file },
        ),
        false,
    );
    assert.equal(
      await isEnvelopeConsistentWithPayload(
        fileEnvelope(),
        { kind: 'file', file: { ...file, sha256: 'z'.repeat(64) } },
      ),
      false,
    );
  });

  it('accepts a folder envelope with a matching content digest', async () => {
    assert.equal(
      await isEnvelopeConsistentWithPayload(await folderEnvelope(), {
        kind: 'folder',
        folder,
      }),
      true,
    );
  });

  it('rejects modified folder timestamps, identifiers, versions, and checksums', async () => {
    const cases = [
      { overrides: { updatedAt: folder.updatedAt + 1 } },
      { overrides: { id: 'folder_other' } },
      { overrides: { version: 2 } },
      { overrides: { checksum: 'f'.repeat(64) } },
    ];

    for (const { overrides } of cases) {
      assert.equal(
        await isEnvelopeConsistentWithPayload(
          await folderEnvelope(folder, overrides),
          { kind: 'folder', folder },
        ),
        false,
      );
    }
  });

  it('rejects malformed or mismatched decrypted payloads', async () => {
    assert.equal(
      await isEnvelopeConsistentWithPayload(
        fileEnvelope(),
        { kind: 'folder', folder },
      ),
      false,
    );
    assert.equal(
      await isEnvelopeConsistentWithPayload(
        fileEnvelope(),
        { kind: 'file' },
      ),
      false,
    );
  });
});

describe('isNewerSyncRevision', () => {
  it('accepts a later timestamp and a higher version at the same timestamp', () => {
    assert.equal(isNewerSyncRevision({ updatedAt: 201, version: 1 }, 200, 1), true);
    assert.equal(isNewerSyncRevision({ updatedAt: 200, version: 4 }, 200, 3), true);
  });

  it('rejects older/equal revisions, including stale data with an inflated manifest timestamp', () => {
    assert.equal(isNewerSyncRevision({ updatedAt: 199, version: 99 }, 200, 3), false);
    assert.equal(isNewerSyncRevision({ updatedAt: 200, version: 3 }, 200, 3), false);
    assert.equal(isNewerSyncRevision({ updatedAt: Number.NaN, version: 99 }, 200, 3), false);
    assert.equal(isNewerSyncRevision({ updatedAt: 201, version: 3.5 }, 200, 3), false);
    assert.equal(isNewerSyncRevision({ updatedAt: 201.5, version: 99 }, 200, 3), false);
  });
});

describe('runTwoWayEncryptedSync rollback protection', () => {
  async function makeEncryptedFileEnvelope(
    remoteFile: VaultFile,
    content: ArrayBuffer,
  ): Promise<EncryptedSyncEnvelope> {
    const passphrase = 'a sufficiently long test passphrase';
    const fileDigest = await sha256Hex(content);
    const authenticatedFile = { ...remoteFile, sha256: fileDigest };
    const context = (purpose: string) =>
      JSON.stringify(['VaultFiler sync v2', 'workspace_123', remoteFile.id, purpose]);
    const encryptedContent = await encryptBytes(content, passphrase, context('content'));
    const encryptedMetadata = await encryptJson(
      { kind: 'file', file: authenticatedFile },
      passphrase,
      undefined,
      context('metadata'),
    );
    return {
      format: 2,
      id: authenticatedFile.id,
      version: authenticatedFile.syncVersion,
      updatedAt: authenticatedFile.updatedAt,
      checksum: await sha256Hex(encryptedContent.ciphertext),
      iv: encryptedContent.meta.iv,
      salt: encryptedContent.meta.salt,
      metadataSalt: encryptedMetadata.saltB64,
      metadataCiphertext: encryptedMetadata.ciphertextB64,
      metadataIv: encryptedMetadata.ivB64,
      ciphertext: arrayBufferToBase64(encryptedContent.ciphertext),
    };
  }

  async function syncAgainstEnvelope(
    envelope: EncryptedSyncEnvelope,
    manifestUpdatedAt: number,
  ) {
    const originals = {
      getSyncQueue: localVaultDb.getSyncQueue,
      getAllFiles: localVaultDb.getAllFiles,
      getAllFolders: localVaultDb.getAllFolders,
      getBlob: localVaultDb.getBlob,
      saveFile: localVaultDb.saveFile,
      saveFileWithBlob: localVaultDb.saveFileWithBlob,
      saveFolder: localVaultDb.saveFolder,
      acknowledgeSync: localVaultDb.acknowledgeSync,
      recordSyncCompletion: localVaultDb.recordSyncCompletion,
      appendSyncLog: localVaultDb.appendSyncLog,
    };
    const savedFiles: VaultFile[] = [];
    const savedBlobs: string[] = [];
    const localFile = { ...file, updatedAt: 200, syncVersion: 3 };
    localVaultDb.getSyncQueue = async () => [];
    localVaultDb.getAllFiles = async () => [localFile];
    localVaultDb.getAllFolders = async () => [];
    localVaultDb.getBlob = async () => null;
    localVaultDb.saveFile = async (value) => {
      savedFiles.push(value);
    };
    localVaultDb.saveFileWithBlob = async (value) => {
      savedBlobs.push(value.id);
      savedFiles.push(value);
    };
    localVaultDb.saveFolder = async () => {};
    localVaultDb.acknowledgeSync = async () => {};
    localVaultDb.recordSyncCompletion = async () => {};
    localVaultDb.appendSyncLog = async () => [];

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/manifest')) {
        return Response.json({
          items: [{
            id: envelope.id,
            version: envelope.version,
            updatedAt: manifestUpdatedAt,
            checksum: envelope.checksum,
            byteLength: 1,
          }],
        });
      }
      if (url.includes('/items/')) return Response.json(envelope);
      return new Response(null, { status: 404 });
    };

    try {
      const result = await runTwoWayEncryptedSync(
        {
          enabled: true,
          provider: 'vaultfiler-cloud',
          workspaceId: 'workspace_123',
          endpointUrl: 'https://sync.example/api/sync',
          autoSyncOnChanges: false,
          lastSyncAt: null,
        },
        'a sufficiently long test passphrase',
      );
      return { result, savedFiles, savedBlobs };
    } finally {
      globalThis.fetch = originalFetch;
      Object.assign(localVaultDb, originals);
    }
  }

  it('does not pull an old authenticated envelope when the manifest timestamp is inflated', async () => {
    const staleFile = { ...file, updatedAt: 100, syncVersion: 2 };
    const envelope = await makeEncryptedFileEnvelope(
      staleFile,
      new TextEncoder().encode('old content').buffer,
    );

    const { result, savedFiles, savedBlobs } = await syncAgainstEnvelope(envelope, 300);
    assert.equal(result.pulled, 0);
    assert.deepEqual(savedFiles, []);
    assert.deepEqual(savedBlobs, []);
  });

  it('rejects an envelope whose outer timestamp was raised without re-encrypting metadata', async () => {
    const staleFile = { ...file, updatedAt: 100, syncVersion: 2 };
    const envelope = await makeEncryptedFileEnvelope(
      staleFile,
      new TextEncoder().encode('old content').buffer,
    );

    await assert.rejects(
      syncAgainstEnvelope({ ...envelope, updatedAt: 300 }, 300),
      /Remote envelope metadata mismatch/,
    );
  });

  it('pulls a newer authenticated revision and stores its decrypted file', async () => {
    const newerFile = { ...file, updatedAt: 300, syncVersion: 4 };
    const envelope = await makeEncryptedFileEnvelope(
      newerFile,
      new TextEncoder().encode('new content').buffer,
    );

    const { result, savedFiles, savedBlobs } = await syncAgainstEnvelope(envelope, 300);
    assert.equal(result.pulled, 1);
    assert.equal(savedFiles[0]?.id, newerFile.id);
    assert.equal(savedFiles[0]?.updatedAt, newerFile.updatedAt);
    assert.deepEqual(savedBlobs, [newerFile.id]);
  });
});
