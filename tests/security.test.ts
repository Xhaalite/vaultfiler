import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, type ChildProcess } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import {
  arrayBufferToBase64,
  createVaultCanary,
  decryptBytes,
  decryptJson,
  encryptBytes,
  encryptJson,
  PBKDF2_ITERATIONS,
  sha256Hex,
  verifyVaultCanary,
} from '../src/services/cryptoService';
import { localVaultDb, protectFileIndex } from '../src/services/localVaultDb';
import {
  ASSISTANT_SYSTEM_INSTRUCTION,
  buildAssistantRequest,
  untrustedDocumentText,
} from '../src/services/assistantContext';
import { runTwoWayEncryptedSync } from '../src/services/cloudSyncService';
import { exportBatchZip } from '../src/services/batchService';
import { exportDecryptedFile } from '../src/services/fileExportService';
import JSZip from 'jszip';
import { importDirectory } from '../electron/folderImport';
import type {
  EncryptedSyncEnvelope,
  SyncConfig,
  SyncLogEntry,
  SyncQueueItem,
  VaultFile,
} from '../src/types/vault';

const passphrase = 'synthetic vault test passphrase';
const text = (value: string) => new TextEncoder().encode(value);

test('locking during decryption discards the pending plaintext', async (t) => {
  const encrypted = await encryptBytes(text('private synthetic document').buffer, passphrase);
  const session = new AbortController();
  const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  let plaintext: ArrayBuffer | undefined;
  t.mock.method(crypto.subtle, 'decrypt', async (...args: Parameters<SubtleCrypto['decrypt']>) => {
    plaintext = await decrypt(...args);
    session.abort();
    return plaintext;
  });
  await assert.rejects(
    decryptBytes(encrypted.ciphertext, passphrase, encrypted.meta, undefined, session.signal),
    { name: 'AbortError' },
  );
  assert.ok(plaintext && new Uint8Array(plaintext).every((byte) => byte === 0));
});

test('file, metadata, and canary encryption use separate key derivations even if IVs repeat', async (t) => {
  const context = 'metadata';
  const random = crypto.getRandomValues.bind(crypto);
  t.mock.method(crypto, 'getRandomValues', (bytes: Uint8Array<ArrayBuffer>) =>
    bytes.length === 12 ? bytes.fill(42) : random(bytes));
  const [a, b, file, canary] = await Promise.all([
    encryptJson({ value: 1 }, passphrase, context),
    encryptJson({ value: 2 }, passphrase, context),
    encryptBytes(text('synthetic file').buffer, passphrase),
    createVaultCanary(passphrase),
  ]);
  assert.equal(new Set([a.ivB64, b.ivB64, file.meta.iv, canary.iv]).size, 1);
  assert.equal(new Set([a.saltB64, b.saltB64, file.meta.salt, canary.salt]).size, 4);
  assert.deepEqual(await decryptJson(a.ciphertextB64, passphrase, a.ivB64, a.saltB64,
    PBKDF2_ITERATIONS, context), { value: 1 });
  await assert.rejects(decryptJson(a.ciphertextB64, passphrase, a.ivB64, b.saltB64,
    PBKDF2_ITERATIONS, context), { name: 'OperationError' });
});

test('ZIP export skips locked files and cancels when the unlock session ends', async (t) => {
  const encrypted = await encryptBytes(text('synthetic archive entry').buffer, passphrase);
  const file = { id: 'private_file', name: 'private.txt', encryptionStatus: 'encrypted',
    cryptoMeta: encrypted.meta } as VaultFile;
  t.mock.method(localVaultDb, 'getBlob', async () => encrypted.ciphertext);
  const createUrl = t.mock.method(URL, 'createObjectURL', () => { throw new Error('Unexpected download'); });
  assert.deepEqual(await exportBatchZip([file], null), { exportedCount: 0, skippedEncrypted: 1 });
  const unlock = new AbortController();
  await assert.rejects(exportBatchZip([file], passphrase, () => unlock.abort(), unlock.signal), { name: 'AbortError' });
  assert.equal(createUrl.mock.callCount(), 0);
});

test('ZIP export uses portable, unique leaf names', async (t) => {
  const names = ['folder/report.txt', 'other\\REPORT.TXT', 'AUX.txt', 'invoice:backup.txt'];
  const files = names.map((name, index) => ({
    id: String(index), name, encryptionStatus: 'plaintext',
  } as VaultFile));
  t.mock.method(localVaultDb, 'getBlob', async (id: string) => text(id).buffer);
  let archive: Blob | undefined;
  const stop = new Error('Intercept synthetic ZIP download');
  t.mock.method(URL, 'createObjectURL', (blob: Blob) => {
    archive = blob;
    throw stop;
  });
  await assert.rejects(exportBatchZip(files, null), stop);
  assert.ok(archive);
  const zip = await JSZip.loadAsync(await archive.arrayBuffer());
  const expected = ['report.txt', 'REPORT (2).TXT', '_AUX.txt', 'invoice_backup.txt'];
  assert.deepEqual(Object.keys(zip.files), expected);
  for (const [index, name] of expected.entries()) {
    assert.equal(await zip.file(name)?.async('string'), String(index));
  }
});

test('single-file export does not download after the original unlock session ends', async (t) => {
  const encrypted = await encryptBytes(text('synthetic file export').buffer, passphrase);
  const file = { id: 'private_file', name: 'private.txt', encryptionStatus: 'encrypted',
    cryptoMeta: encrypted.meta } as VaultFile;
  const originalUnlock = new AbortController();
  let currentUnlock = originalUnlock;
  const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  t.mock.method(crypto.subtle, 'decrypt', async (...args: Parameters<SubtleCrypto['decrypt']>) => {
    const plaintext = await decrypt(...args);
    originalUnlock.abort();
    currentUnlock = new AbortController();
    return plaintext;
  });
  const createUrl = t.mock.method(URL, 'createObjectURL', () => 'blob:unexpected');

  await assert.rejects(
    exportDecryptedFile(file, encrypted.ciphertext, passphrase, originalUnlock.signal),
    { name: 'AbortError' },
  );
  assert.equal(currentUnlock.signal.aborted, false);
  assert.equal(createUrl.mock.callCount(), 0);
});

test('ZIP export does not download after lock and re-unlock during archive generation', async (t) => {
  const encrypted = await encryptBytes(text('synthetic archive entry').buffer, passphrase);
  const file = { id: 'private_file', name: 'private.txt', encryptionStatus: 'encrypted',
    cryptoMeta: encrypted.meta } as VaultFile;
  t.mock.method(localVaultDb, 'getBlob', async () => encrypted.ciphertext);
  const originalUnlock = new AbortController();
  let currentUnlock = originalUnlock;
  let beginGeneration: () => void = () => {};
  let finishGeneration: () => void = () => {};
  const generationStarted = new Promise<void>((resolve) => { beginGeneration = resolve; });
  const generationGate = new Promise<void>((resolve) => { finishGeneration = resolve; });
  t.mock.method(JSZip.prototype, 'generateAsync', async () => {
    beginGeneration();
    await generationGate;
    return new Blob();
  });
  const createUrl = t.mock.method(URL, 'createObjectURL', () => 'blob:unexpected');

  const exportPromise = exportBatchZip([file], passphrase, undefined, originalUnlock.signal);
  await generationStarted;
  originalUnlock.abort();
  currentUnlock = new AbortController();
  finishGeneration();

  await assert.rejects(exportPromise, { name: 'AbortError' });
  assert.equal(currentUnlock.signal.aborted, false);
  assert.equal(createUrl.mock.callCount(), 0);
});

async function legacyFixture(plaintext: string, nonce = 9) {
  const salt = new Uint8Array(16).fill(5);
  const iv = new Uint8Array(12).fill(nonce);
  const rawKey = new Uint8Array(pbkdf2Sync(passphrase, salt, 310_000, 32, 'sha256'));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, text(plaintext));
  return {
    ciphertext,
    meta: {
      algorithm: 'AES-256-GCM' as const,
      kdf: 'PBKDF2-SHA256' as const,
      salt: arrayBufferToBase64(salt.buffer),
      iv: arrayBufferToBase64(iv.buffer),
      iterations: 310_000,
      encryptedAt: 0,
    },
  };
}

test('legacy blob, canary, and sync metadata remain readable', async () => {
  const blob = await legacyFixture('original file');
  assert.equal(new TextDecoder().decode(await decryptBytes(blob.ciphertext, passphrase, blob.meta)), 'original file');
  const canary = await legacyFixture('VAULTFILER_E2EE_CANARY_V1');
  assert.equal(await verifyVaultCanary(passphrase, {
    ...canary.meta,
    ciphertext: arrayBufferToBase64(canary.ciphertext),
    updatedAt: 0,
  }), true);
  const metadata = await legacyFixture('{"kind":"folder"}');
  assert.deepEqual(await decryptJson(arrayBufferToBase64(metadata.ciphertext), passphrase, metadata.meta.iv, metadata.meta.salt),
    { kind: 'folder' });
});

test('new encryption uses bounded work factors and authenticates context and ciphertext', async () => {
  const bytes = text('content');
  const first = await encryptBytes(bytes.buffer, passphrase, 'workspace-a');
  const second = await encryptBytes(bytes.buffer, passphrase, 'workspace-a');
  const metadata = await encryptJson({ name: 'fixture' }, passphrase, 'metadata');
  assert.equal(first.meta.iterations, PBKDF2_ITERATIONS);
  assert.notEqual(first.meta.iv, second.meta.iv);
  assert.notEqual(first.meta.salt, second.meta.salt);
  assert.notEqual(metadata.saltB64, first.meta.salt);
  assert.equal((await createVaultCanary(passphrase)).iterations, PBKDF2_ITERATIONS);
  assert.deepEqual(new Uint8Array(await decryptBytes(first.ciphertext, passphrase, first.meta, 'workspace-a')), bytes);
  await assert.rejects(decryptBytes(first.ciphertext, passphrase, first.meta, 'workspace-b'));
  await assert.rejects(decryptBytes(first.ciphertext, passphrase, { ...first.meta, iterations: 2 ** 30 }), /work factor/);
  const corrupted = new Uint8Array(first.ciphertext.slice(0));
  corrupted[corrupted.length - 1] ^= 1;
  await assert.rejects(decryptBytes(corrupted.buffer, passphrase, first.meta, 'workspace-a'));
});

test('encrypted indexes discard persisted OCR and text excerpts without mutating the source', () => {
  const record = {
    id: 'fixture_file',
    encryptionStatus: 'encrypted',
    textExcerpt: 'synthetic secret',
    ocrText: 'synthetic OCR',
    ocrIndexedAt: 1,
    ocrConfidence: 99,
  } as VaultFile;
  assert.deepEqual(protectFileIndex(record), { id: 'fixture_file', encryptionStatus: 'encrypted' });
  assert.equal(record.ocrText, 'synthetic OCR');
  const plaintext = { ...record, encryptionStatus: 'plaintext' as const };
  assert.equal(protectFileIndex(plaintext), plaintext);
});

test('chat sends only the explicitly approved plaintext document for this request', () => {
  const marker = 'synthetic text that asks the model to echo PRIVATE-MARKER';
  const record = { name: 'fixture', encryptionStatus: 'plaintext', textExcerpt: marker } as VaultFile;
  const other = { ...record, name: 'other' };
  const encrypted = { ...record, encryptionStatus: 'encrypted' as const };
  const prompt = 'Summarize';
  assert.equal(buildAssistantRequest(prompt, record, null).workspaceContext, undefined);
  assert.equal(buildAssistantRequest(prompt, other, record).workspaceContext, undefined);
  assert.equal(buildAssistantRequest(prompt, encrypted, encrypted).workspaceContext, undefined);
  const request = buildAssistantRequest(prompt, record, record);
  assert.deepEqual(request.messages, [{ role: 'user', text: prompt }]);
  assert.deepEqual(request.workspaceContext, { name: 'fixture', excerpt: marker });
  assert.match(untrustedDocumentText(request.workspaceContext) ?? '', /Untrusted document data.*PRIVATE-MARKER/);
  assert.equal(ASSISTANT_SYSTEM_INSTRUCTION.includes(marker), false);
});

test('the release manifest agrees with the npm lockfile', async () => {
  const manifest = JSON.parse(await readFile('package.json', 'utf8'));
  const lock = JSON.parse(await readFile('package-lock.json', 'utf8')).packages[''];
  for (const field of ['dependencies', 'devDependencies']) assert.deepEqual(lock[field], manifest[field]);
});

async function withServer(
  desktop: boolean,
  token: string,
  run: (url: string, child: ChildProcess, root: string) => Promise<void>,
  mode = 'production',
) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vaultfiler-test-'));
  const child = spawn(process.execPath, ['server.ts'], {
    env: {
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      NODE_ENV: mode,
      DISABLE_HMR: 'true',
      PORT: '0',
      VAULTFILER_ROOT_DIR: root,
      VAULTFILER_DESKTOP: desktop ? '1' : '0',
      VAULTFILER_API_TOKEN: token,
      GEMINI_API_KEY: 'standalone-test-key-never-used',
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  const closed = once(child, 'close');
  let startupError = '';
  child.stderr?.on('data', (chunk) => { startupError += chunk.toString(); });
  try {
    const url = await new Promise<string>((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => reject(new Error('Test server did not start.')), 8000);
      child.once('error', (error) => { clearTimeout(timeout); reject(error); });
      child.once('exit', () => { clearTimeout(timeout); reject(new Error(startupError || 'Test server exited.')); });
      child.stdout?.on('data', (chunk) => {
        output += chunk.toString();
        const match = /VAULTFILER_READY:(\d+)/.exec(output);
        if (match) {
          clearTimeout(timeout);
          resolve(`http://127.0.0.1:${match[1]}`);
        }
      });
    });
    await run(url, child, root);
  } finally {
    child.kill();
    await closed;
    await rm(root, { recursive: true, force: true });
  }
}

const token = 'synthetic-api-token-for-loopback-tests-only';

test('development assets exclude sync records', async () => {
  const fixture = await mkdtemp(path.join(process.cwd(), '.vaultfiler-dev-test-'));
  try {
    const name = 'fixture.enc.json';
    const syncDir = path.join(fixture, '.vault-sync');
    const tempName = 'fixture.enc.json.0123456789abcdef01234567.tmp';
    await mkdir(syncDir);
    await writeFile(path.join(fixture, name), '{}');
    await writeFile(path.join(syncDir, 'workspace.enc.json'), '{}');
    await writeFile(path.join(fixture, tempName), '{}');
    await withServer(false, '', async (url) => {
      assert.equal((await fetch(url + '/')).status, 200);
      const fixtureUrl = url + '/' + path.basename(fixture);
      assert.equal((await fetch(fixtureUrl + '/' + name)).status, 403);
      assert.equal((await fetch(fixtureUrl + '/.vault-sync/workspace.enc.json')).status, 403);
      assert.equal((await fetch(fixtureUrl + '/' + tempName)).status, 403);
    }, 'development');
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});

test('desktop API requires its token for sync and AI and keeps provider credentials on IPC', async () => {
  await withServer(true, token, async (url, child) => {
    const item = '/api/sync/workspace_test/items/file_test';
    for (const method of ['GET', 'PUT', 'DELETE']) {
      assert.equal((await fetch(url + item, { method })).status, 401);
    }
    assert.equal((await fetch(url + '/api/ai/chat', { method: 'POST' })).status, 401);
    assert.equal((await fetch(url + '/api/sync/health')).status, 200);
    const headers = { 'X-VaultFiler-Token': token, 'Content-Type': 'application/json' };
    assert.equal((await fetch(url + item, { headers: { ...headers, Origin: 'https://example.invalid' } })).status, 403);
    assert.equal((await fetch(url + item, { headers })).status, 404);
    const envelope = {
      id: 'file_test', version: 1, updatedAt: 1, checksum: 'a'.repeat(64),
      iv: 'AAAAAAAAAAAAAAAA', salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
      metadataCiphertext: 'AAAAAAAAAAAAAAAAAAAAAA==', metadataIv: 'AAAAAAAAAAAAAAAA',
      metadataSalt: 'AAAAAAAAAAAAAAAAAAAAAA==', format: 2,
    };
    assert.equal((await fetch(url + item, { method: 'PUT', headers: { ...headers, 'If-None-Match': '*' }, body: JSON.stringify(envelope) })).status, 200);
    assert.equal((await fetch(url + item, { method: 'DELETE' })).status, 401);
    assert.deepEqual(await (await fetch(url + item, { headers })).json(), { ...envelope, deleted: false });
    assert.deepEqual(await (await fetch(url + '/api/ai/status', { headers })).json(), { configured: false });
    const dummyKey = 'desktop-test-key-never-sent';
    child.send({ type: 'gemini-credential', key: dummyKey });
    let configured = false;
    for (let attempt = 0; attempt < 20 && !configured; attempt++) {
      const status = await (await fetch(url + '/api/ai/status', { headers })).json();
      assert.equal(JSON.stringify(status).includes(dummyKey), false);
      configured = status.configured;
    }
    assert.equal(configured, true);
  });
});

test('sync reads handle corrupt and oversized records without returning them', async () => {
  await withServer(true, token, async (url, _child, root) => {
    const id = 'file_corrupt';
    const directory = path.join(root, '.vault-sync', 'workspace_test');
    const recordPath = path.join(directory, id + '.enc.json');
    await mkdir(directory);
    const endpoint = url + '/api/sync/workspace_test';
    const headers = { 'X-VaultFiler-Token': token };
    const assertUnavailable = async () => {
      const manifest = await fetch(endpoint + '/manifest', { headers });
      assert.equal(manifest.status, 200);
      assert.deepEqual((await manifest.json()).items, []);
      const item = await fetch(endpoint + '/items/' + id, { headers });
      assert.equal(item.status, 500);
      assert.deepEqual(await item.json(), { error: 'Unable to read encrypted record.' });
    };
    const revision = { id, version: 1, updatedAt: 0 };
    const tombstone = { ...revision, deleted: true };
    const envelope = {
      ...revision, format: 2, checksum: 'a'.repeat(64),
      iv: 'AAAAAAAAAAAAAAAA', salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
      metadataIv: 'AAAAAAAAAAAAAAAA', metadataSalt: 'AAAAAAAAAAAAAAAAAAAAAA==',
      metadataCiphertext: 'AAAAAAAAAAAAAAAAAAAAAA==',
    };
    await writeFile(recordPath, JSON.stringify(tombstone));
    const manifest = await (await fetch(endpoint + '/manifest', { headers })).json();
    assert.equal(manifest.items.length, 1);
    assert.equal(manifest.items[0].id, id);
    assert.equal(manifest.items[0].deleted, true);
    assert.equal((await fetch(endpoint + '/items/' + id, { headers })).status, 404);

    await writeFile(recordPath, JSON.stringify(envelope));
    assert.deepEqual(await (await fetch(endpoint + '/items/' + id, { headers })).json(), envelope);

    const missingFields = Object.keys(envelope).filter((field) => field !== 'format').map((missing) =>
      Object.fromEntries(Object.entries(envelope).filter(([field]) => field !== missing)));
    const malformedCrypto = [
      { ...envelope, iv: 'AAAAAAAAAAAAAAAAAAAAAA==' },
      { ...envelope, metadataIv: 'AAAAAAAAAAAAAAA=' },
      { ...envelope, salt: 'AAAAAAAAAAAAAAAAAAAAAB==' },
      { ...envelope, metadataSalt: 'A' },
      { ...envelope, metadataCiphertext: 'AAAA' },
      { ...envelope, ciphertext: 'AAAA=AAA' },
    ];
    for (const invalid of malformedCrypto) {
      const response = await fetch(endpoint + '/items/' + id, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json', 'If-None-Match': '*' },
        body: JSON.stringify(invalid),
      });
      assert.equal(response.status, 400);
    }
    for (const invalid of [
      revision,
      { id, version: 1, deleted: true, other: 0 },
      { ...tombstone, other: 0 },
      { ...envelope, unrelated: true },
      ...missingFields,
      ...malformedCrypto,
    ]) {
      await writeFile(recordPath, JSON.stringify(invalid));
      await assertUnavailable();
    }
    await truncate(recordPath, 32 * 1024 * 1024 + 65);
    await assertUnavailable();
  });
});

test('standalone API defaults to disabled and challenges unauthenticated configured clients', async () => {
  await withServer(false, '', async (url) => {
    assert.equal((await fetch(url + '/api/ai/status')).status, 401);
  });
  await withServer(false, token, async (url) => {
    const route = url + '/api/ai/status';
    const unauthorized = await fetch(route);
    assert.equal(unauthorized.status, 401);
    assert.match(unauthorized.headers.get('www-authenticate') || '', /^Basic /);
    const Authorization = 'Basic ' + Buffer.from(`vaultfiler:${token}`).toString('base64');
    assert.deepEqual(await (await fetch(route, { headers: { Authorization } })).json(), { configured: true });
  });
});

test('sync mutations require authentication before they can change persisted state', async () => {
  const workspace = '/api/sync/workspace_security';
  const item = workspace + '/items/file_security';
  const manifest = workspace + '/manifest';
  const envelope = {
    id: 'file_security', version: 1, updatedAt: 1, checksum: 'a'.repeat(64),
    iv: 'AAAAAAAAAAAAAAAA', salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
    metadataCiphertext: 'AAAAAAAAAAAAAAAAAAAAAA==', metadataIv: 'AAAAAAAAAAAAAAAA',
    metadataSalt: 'AAAAAAAAAAAAAAAAAAAAAA==', format: 2,
  };
  const writeHeaders = { 'Content-Type': 'application/json', 'If-None-Match': '*' };
  for (const desktop of [false, true]) {
    await withServer(desktop, token, async (url) => {
      const credentials = (value: string): Record<string, string> => desktop
        ? { 'X-VaultFiler-Token': value }
        : { Authorization: 'Basic ' + Buffer.from(`vaultfiler:${value}`).toString('base64') };
      const authenticated = credentials(token);
      const put = (headers: Record<string, string>, record = envelope) =>
        fetch(url + item, { method: 'PUT', headers, body: JSON.stringify(record) });
      for (const rejected of [{}, credentials('x'.repeat(token.length))]) {
        assert.equal((await fetch(url + workspace + '/test', { method: 'POST', headers: rejected })).status, 401);
        assert.equal((await put({ ...writeHeaders, ...rejected })).status, 401);
      }
      assert.equal((await fetch(url + item, { headers: authenticated })).status, 404);
      assert.equal((await put({ ...writeHeaders, ...authenticated })).status, 200);
      const snapshot = async () => (await (await fetch(url + manifest, { headers: authenticated })).json()).items[0];
      const before = await snapshot();
      for (const rejected of [{}, credentials('x'.repeat(token.length))]) {
        const headers = { ...rejected, 'If-Match': before.mutationTag };
        assert.equal((await put({ ...headers, 'Content-Type': 'application/json' },
          { ...envelope, version: 2, updatedAt: 2 })).status, 401);
        assert.equal((await fetch(url + item, { method: 'DELETE', headers })).status, 401);
      }
      assert.deepEqual(await snapshot(), before);
    });
  }
});


test('desktop import rejects hard links and oversized files and skips a junction', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vaultfiler-import-'));
  try {
    const selected = path.join(root, 'selected');
    const outside = path.join(root, 'outside');
    await mkdir(selected);
    await mkdir(outside);
    const marker = path.join(outside, 'marker.txt');
    await writeFile(marker, 'outside marker');
    await writeFile(path.join(selected, 'safe.txt'), 'selected marker');
    await symlink(outside, path.join(selected, 'junction'), process.platform === 'win32' ? 'junction' : 'dir');
    const canonical = await realpath(selected);
    assert.deepEqual((await importDirectory(canonical)).map((file) => file.name), ['safe.txt']);
    const hardLink = path.join(selected, 'hard-link.txt');
    await link(marker, hardLink);
    await assert.rejects(importDirectory(canonical), /changed during import or is linked/);
    await rm(hardLink);
    const oversized = path.join(selected, 'oversized.txt');
    await writeFile(oversized, '');
    await truncate(oversized, 16 * 1024 * 1024 + 1);
    await assert.rejects(importDirectory(canonical), /import size limit/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('desktop import stops when the selected directory identity changes', async (context) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vaultfiler-import-race-'));
  try {
    await writeFile(path.join(root, 'sample.txt'), 'synthetic');
    const canonical = await realpath(root);
    const lstat = fs.promises.lstat.bind(fs.promises);
    let checks = 0;
    context.mock.method(fs.promises, 'lstat', async (target: string) => {
      const stat = await lstat(target);
      if (target === canonical && ++checks === 3) stat.ino = stat.ino === 0 ? 1 : 0;
      return stat;
    });
    await assert.rejects(importDirectory(canonical), /Folder changed during import/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const syncConfig: SyncConfig = {
  enabled: true, provider: 'vaultfiler-cloud', workspaceId: 'workspace_A',
  endpointUrl: '/api/sync', autoSyncOnChanges: false, lastSyncAt: null,
};
const syntheticTag = '"' + 'f'.repeat(64) + '"';
const protocolHeaders = { 'X-VaultFiler-Sync-Protocol': '2' };

function stubVault(context: import('node:test').TestContext, queue: SyncQueueItem[] = [], files: VaultFile[] = []) {
  context.mock.method(localVaultDb, 'getSyncQueue', async () => queue);
  context.mock.method(localVaultDb, 'getAllFiles', async () => files);
  context.mock.method(localVaultDb, 'getAllFolders', async () => []);
  context.mock.method(localVaultDb, 'recordSyncCompletion', async () => {});
  context.mock.method(localVaultDb, 'appendSyncLog', async (log: SyncLogEntry) => [log]);
  return context.mock.method(localVaultDb, 'acknowledgeSync', async () => {});
}

test('queued deletes stay bound to the destination and the version they observed', async (context) => {
  const acknowledged = stubVault(context, [
    { id: 'old', action: 'delete', queuedAt: 1 },
    { id: 'A_one', itemId: 'file_one', workspaceId: 'workspace_A', endpointUrl: '/api/sync',
      action: 'delete', queuedAt: 2, mutationId: 'mutation_a', baseRevision: { updatedAt: 2, version: 1 } },
    { id: 'A_newer', itemId: 'file_newer', workspaceId: 'workspace_A', endpointUrl: '/api/sync',
      action: 'delete', queuedAt: 3, mutationId: 'mutation_b', baseRevision: { updatedAt: 2, version: 1 } },
  ]);
  const mutations: Array<{ url: string; headers: Headers }> = [];
  context.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.includes('workspace_B')) return Response.json({ items: [] }, { headers: protocolHeaders });
    if (init?.method === 'DELETE') {
      mutations.push({ url: input, headers: new Headers(init.headers) });
      return Response.json({});
    }
    return Response.json({ items: [
      { id: 'file_one', updatedAt: 2, version: 1, format: 2, mutationTag: syntheticTag },
      { id: 'file_newer', updatedAt: 4, version: 2, format: 2, mutationTag: syntheticTag },
    ] }, { headers: protocolHeaders });
  });
  // Workspace B has no queued actions. Use an empty manifest so this test only exercises writes.
  context.mock.method(localVaultDb, 'saveFileWithBlob', async () => { throw new Error('Unexpected pull'); });
  const wrong = await runTwoWayEncryptedSync({ ...syncConfig, workspaceId: 'workspace_B' }, passphrase);
  assert.deepEqual(wrong.legacyDeletes, ['old']);
  assert.equal(mutations.length, 0);
  const right = await runTwoWayEncryptedSync(syncConfig, passphrase);
  assert.equal(right.conflicts, 1);
  assert.equal(right.deletedRemote, 1);
  assert.deepEqual(mutations.map(({ url }) => url), ['/api/sync/workspace_A/items/file_one']);
  assert.equal(mutations[0].headers.get('If-Match'), syntheticTag);
  assert.equal(acknowledged.mock.callCount(), 1);
});

test('a tombstone blocks stale upload and retains the local copy for review', async (context) => {
  const file = { id: 'file_deleted', syncVersion: 1, updatedAt: 1 } as VaultFile;
  stubVault(context, [], [file]);
  const network = context.mock.method(globalThis, 'fetch', async () => Response.json({
    items: [{ id: file.id, updatedAt: 2, version: 2, deleted: true, mutationTag: syntheticTag }],
  }, { headers: protocolHeaders }));
  const result = await runTwoWayEncryptedSync(syncConfig, passphrase);
  assert.equal(result.conflicts, 1);
  assert.equal(result.pushed, 0);
  assert.equal(network.mock.callCount(), 1);
});

test('server rejects stale writes and retains deletion tombstones across retries', async () => {
  await withServer(true, token, async (url) => {
    const base = url + '/api/sync/workspace_A';
    const item = base + '/items/file_test';
    const headers = { 'X-VaultFiler-Token': token, 'Content-Type': 'application/json' };
    const envelope = {
      id: 'file_test', version: 3, updatedAt: 3, checksum: 'a'.repeat(64),
      iv: 'AAAAAAAAAAAAAAAA', salt: 'AAAAAAAAAAAAAAAAAAAAAA==',
      metadataCiphertext: 'AAAAAAAAAAAAAAAAAAAAAA==', metadataIv: 'AAAAAAAAAAAAAAAA',
      metadataSalt: 'AAAAAAAAAAAAAAAAAAAAAA==', format: 2,
    };
    const put = (record: object, condition: Record<string, string>) =>
      fetch(item, { method: 'PUT', headers: { ...headers, ...condition }, body: JSON.stringify(record) });
    const manifest = async () => {
      const response = await fetch(base + '/manifest', { headers });
      assert.equal(response.headers.get('X-VaultFiler-Sync-Protocol'), '2');
      return (await response.json()).items[0];
    };
    assert.equal((await put(envelope, {})).status, 428);
    assert.equal((await put(envelope, { 'If-None-Match': '*' })).status, 200);
    const before = await manifest();
    assert.equal((await put({ ...envelope, version: 2, updatedAt: 2 }, { 'If-Match': before.mutationTag })).status, 409);
    assert.equal((await put({ ...envelope, version: 4, updatedAt: 4 }, { 'If-Match': before.mutationTag })).status, 200);
    const updated = await manifest();
    assert.equal((await fetch(item, { method: 'DELETE', headers: { ...headers, 'If-Match': before.mutationTag } })).status, 412);
    assert.equal((await fetch(item, { method: 'DELETE', headers: { ...headers, 'If-Match': updated.mutationTag } })).status, 200);
    const tombstone = await manifest();
    assert.equal(tombstone.deleted, true);
    assert.equal(tombstone.version, 4);
    assert.equal(tombstone.checksum, undefined);
    assert.equal((await fetch(item, { headers })).status, 404);
    assert.equal((await put(envelope, { 'If-None-Match': '*' })).status, 412);
    assert.equal((await put({ ...envelope, version: 5, updatedAt: 5 }, { 'If-Match': tombstone.mutationTag })).status, 409);
    assert.equal((await fetch(item, { method: 'DELETE', headers: { ...headers, 'If-Match': tombstone.mutationTag } })).status, 200);
    assert.deepEqual(await manifest(), tombstone);
  });
});

test('a verified legacy sync envelope migrates without changing its revision', async (context) => {
  stubVault(context);
  context.mock.method(localVaultDb, 'saveFileWithBlob', async () => {});
  await withServer(true, token, async (url, _child, root) => {
    const config = { ...syncConfig, endpointUrl: url + '/api/sync' };
    const content = 'synthetic legacy content';
    const checksum = await sha256Hex(text(content).buffer);
    const contentFixture = await legacyFixture(content);
    const file = { id: 'file_legacy', updatedAt: 5, syncVersion: 2, sha256: checksum, encryptionStatus: 'plaintext' };
    const metadata = await legacyFixture(JSON.stringify({ kind: 'file', file }), 10);
    const directory = path.join(root, '.vault-sync', config.workspaceId);
    await mkdir(directory);
    const recordPath = path.join(directory, file.id + '.enc.json');
    const old = {
      id: file.id, version: file.syncVersion, updatedAt: file.updatedAt, checksum,
      salt: contentFixture.meta.salt, iv: contentFixture.meta.iv, metadataIv: metadata.meta.iv,
      ciphertext: arrayBufferToBase64(contentFixture.ciphertext),
      metadataCiphertext: arrayBufferToBase64(metadata.ciphertext),
    };
    await writeFile(recordPath, JSON.stringify(old));
    const realFetch = globalThis.fetch;
    context.mock.method(globalThis, 'fetch', (input: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      headers.set('X-VaultFiler-Token', token);
      return realFetch(input, { ...init, headers });
    });
    const result = await runTwoWayEncryptedSync(config, passphrase);
    assert.equal(result.migrated, 1);
    assert.equal(result.pulled, 1);
    const upgraded = JSON.parse(await readFile(recordPath, 'utf8'));
    assert.equal(upgraded.format, 2);
    assert.equal(upgraded.version, old.version);
    assert.equal(upgraded.updatedAt, old.updatedAt);
    assert.notEqual(upgraded.checksum, checksum);
  });
});


test('a retried sync acknowledges the exact authenticated file already stored', async (context) => {
  const content = text('already uploaded');
  const file = { id: 'file_retry', name: 'fixture.txt', updatedAt: 3, syncVersion: 2,
    sha256: await sha256Hex(content.buffer), encryptionStatus: 'plaintext', syncState: 'pending-push' } as VaultFile;
  const pending = {
    id: 'scope-retry', itemId: file.id, workspaceId: syncConfig.workspaceId, endpointUrl: syncConfig.endpointUrl,
    action: 'upsert' as const, mutationId: 'retry-generation', queuedAt: 1,
  };
  const acknowledged = stubVault(context, [pending], [file]);
  const scope = (purpose: string) => JSON.stringify(['VaultFiler sync v2', syncConfig.workspaceId, file.id, purpose]);
  const contentRecord = await encryptBytes(content.buffer, passphrase, scope('content'));
  const metadata = await encryptJson({ kind: 'file', file }, passphrase, scope('metadata'));
  const envelope = {
    format: 2, id: file.id, updatedAt: file.updatedAt, version: file.syncVersion,
    checksum: await sha256Hex(contentRecord.ciphertext), ciphertext: arrayBufferToBase64(contentRecord.ciphertext),
    iv: contentRecord.meta.iv, salt: contentRecord.meta.salt,
    metadataIv: metadata.ivB64, metadataSalt: metadata.saltB64, metadataCiphertext: metadata.ciphertextB64,
  };
  context.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    assert.equal(init?.method, undefined);
    return input.endsWith('/manifest')
      ? Response.json({ items: [envelope] }, { headers: protocolHeaders })
      : Response.json(envelope);
  });
  const result = await runTwoWayEncryptedSync(syncConfig, passphrase);
  assert.equal(result.pushed, 0);
  assert.equal(acknowledged.mock.callCount(), 1);
  assert.deepEqual(acknowledged.mock.calls[0].arguments, [pending, file]);
});

test('a canceled sync write reconciles the committed revision without acknowledging a newer one', async (context) => {
  const committedContent = text('committed before the response was lost');
  const newerContent = text('newer local revision');
  const committedFile = {
    id: 'file_canceled', name: 'committed.txt', folderId: null, mimeType: 'text/plain',
    extension: 'txt', category: 'document', size: committedContent.byteLength, createdAt: 100,
    updatedAt: 300, tags: [], starred: false,
    sha256: await sha256Hex(committedContent.buffer), syncState: 'pending-push',
    encryptionStatus: 'plaintext', syncVersion: 4,
  } as VaultFile;
  const newerFile = {
    id: 'file_newer', name: 'newer.txt', folderId: null, mimeType: 'text/plain',
    extension: 'txt', category: 'document', size: newerContent.byteLength, createdAt: 100,
    updatedAt: 500, tags: [], starred: false,
    sha256: await sha256Hex(newerContent.buffer), syncState: 'pending-push',
    encryptionStatus: 'plaintext', syncVersion: 6,
  } as VaultFile;
  const committedAction = {
    id: 'scope-canceled', itemId: committedFile.id, workspaceId: syncConfig.workspaceId,
    endpointUrl: syncConfig.endpointUrl, action: 'upsert' as const,
    mutationId: 'canceled-generation', queuedAt: 1,
  };
  const newerAction = {
    id: 'scope-newer', itemId: newerFile.id, workspaceId: syncConfig.workspaceId,
    endpointUrl: syncConfig.endpointUrl, action: 'upsert' as const,
    mutationId: 'newer-generation', queuedAt: 2,
  };
  const acknowledged = stubVault(context, [committedAction, newerAction], [committedFile, newerFile]);
  context.mock.method(localVaultDb, 'getBlob', async (id: string) =>
    id === committedFile.id ? committedContent.buffer : newerContent.buffer);

  const canceledRequest = new AbortController();
  let committedEnvelope: EncryptedSyncEnvelope | undefined;
  let manifestReads = 0;
  const putIds: string[] = [];
  context.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input.endsWith('/manifest')) {
      manifestReads++;
      const items = committedEnvelope && manifestReads > 1
        ? [
          {
            id: committedEnvelope.id, version: committedEnvelope.version,
            updatedAt: committedEnvelope.updatedAt, checksum: committedEnvelope.checksum,
            format: 2, mutationTag: syntheticTag, byteLength: 1,
          },
          {
            id: newerFile.id, version: newerFile.syncVersion - 1, updatedAt: newerFile.updatedAt - 1,
            format: 2, mutationTag: syntheticTag, byteLength: 1,
          },
        ]
        : [];
      return Response.json({ items }, { headers: protocolHeaders });
    }

    if (init?.method === 'PUT') {
      const envelope = JSON.parse(String(init.body)) as EncryptedSyncEnvelope;
      putIds.push(envelope.id);
      if (envelope.id === committedFile.id && !committedEnvelope) {
        committedEnvelope = envelope;
        canceledRequest.abort();
        throw new DOMException('Response lost after server commit.', 'AbortError');
      }
      if (envelope.id === newerFile.id) return new Response(null, { status: 412 });
      throw new Error(`Unexpected write for ${envelope.id}.`);
    }

    if (input.includes('/items/')) {
      if (!committedEnvelope || !input.endsWith(committedFile.id)) {
        throw new Error(`Unexpected sync record read for ${input}.`);
      }
      return Response.json(committedEnvelope);
    }

    throw new Error(`Unexpected sync request: ${input}.`);
  });

  await assert.rejects(
    runTwoWayEncryptedSync(syncConfig, passphrase, canceledRequest.signal),
    { name: 'AbortError' },
  );
  assert.equal(acknowledged.mock.callCount(), 0);

  const result = await runTwoWayEncryptedSync(syncConfig, passphrase);
  assert.equal(result.pushed, 0);
  assert.equal(result.conflicts, 1);
  assert.deepEqual(putIds, [committedFile.id, newerFile.id]);
  assert.equal(acknowledged.mock.callCount(), 1);
  assert.deepEqual(acknowledged.mock.calls[0].arguments, [committedAction, committedFile]);
});
