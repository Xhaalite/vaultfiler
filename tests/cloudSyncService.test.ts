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
} from '../src/services/cloudSyncService';
import { sha256Hex } from '../src/services/cryptoService';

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
  });
});
