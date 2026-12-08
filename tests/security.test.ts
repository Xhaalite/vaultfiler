import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
  verifyVaultCanary,
} from '../src/services/cryptoService';
import { protectFileIndex } from '../src/services/localVaultDb';
import {
  ASSISTANT_SYSTEM_INSTRUCTION,
  buildAssistantRequest,
  untrustedDocumentText,
} from '../src/services/assistantContext';
import type { VaultFile } from '../src/types/vault';

const passphrase = 'synthetic vault test passphrase';
const text = (value: string) => new TextEncoder().encode(value);

async function legacyFixture(plaintext: string) {
  const salt = new Uint8Array(16).fill(5);
  const iv = new Uint8Array(12).fill(9);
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
  const metadata = await encryptJson({ name: 'fixture' }, passphrase, undefined, 'metadata');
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
  run: (url: string, child: ChildProcess) => Promise<void>,
) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vaultfiler-test-'));
  const child = spawn(process.execPath, ['server.ts'], {
    env: {
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      TMP: process.env.TMP,
      NODE_ENV: 'production',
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
    await run(url, child);
  } finally {
    child.kill();
    await closed;
    await rm(root, { recursive: true, force: true });
  }
}

const token = 'synthetic-api-token-for-loopback-tests-only';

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
    assert.equal((await fetch(url + item, { method: 'PUT', headers, body: JSON.stringify(envelope) })).status, 200);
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
