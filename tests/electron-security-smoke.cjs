const assert = require('node:assert/strict');
const path = require('node:path');
const { readFile } = require('node:fs/promises');
const { app, clipboard, dialog, safeStorage, session } = require('electron');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const profile = process.env.VAULTFILER_SMOKE_PROFILE;
if (!profile) throw new Error('Use npm run test:electron to create an isolated profile.');
app.setPath('userData', profile);
const phase = process.env.VAULTFILER_SMOKE_PHASE;
const keyPath = path.join(profile, 'gemini-api-key.bin');
app.setAppPath(root);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-gpu');
let exitCode = 1;
let confirmRemoval = false;
let step = 'starting the desktop app';
const previewProbePath = '/vaultfiler-preview-probe';
let previewRequests = 0;
const timeout = setTimeout(() => finish(new Error(`Desktop smoke test timed out while ${step}.`)), 50_000);

function finish(error) {
  clearTimeout(timeout);
  exitCode = error ? 1 : 0;
  if (error) console.error(error);
  app.quit();
}

dialog.showErrorBox = (title, message) => finish(new Error(title + ': ' + message));
dialog.showMessageBox = async (_window, options) => ({
  response: options.title === 'Remove Gemini API key' && !confirmRemoval ? 0 : 1,
});
clipboard.readText = async () => 'synthetic-gemini-key-never-sent';

app.whenReady().then(() => {
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const url = new URL(details.url);
    if (url.pathname === previewProbePath) {
      previewRequests++;
      callback({ cancel: true });
      return;
    }
    callback({ cancel: ['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1' });
  });
});

app.on('browser-window-created', (_event, window) => {
  // The fixture polls renderer state while its window is hidden.
  window.webContents.setBackgroundThrottling(false);
  window.hide();
  window.webContents.on('console-message', (details) => {
    const prefix = 'VaultFiler smoke: ';
    if (details.message.startsWith(prefix)) step = details.message.slice(prefix.length);
  });
  window.webContents.once('did-finish-load', async () => {
    try {
      if (phase === 'replace-legacy' || phase === 'restart') {
        assert.deepEqual(await window.webContents.executeJavaScript(`(async () => ({
          saved: await window.electronAPI.hasGeminiApiKey(),
          info: await (await fetch('/api/ai/status')).json(),
        }))()`), { saved: true, info: { configured: true } });
        const decrypted = await safeStorage.decryptStringAsync(await readFile(keyPath));
        assert.equal(decrypted.result, phase === 'restart'
          ? 'synthetic-gemini-key-never-sent' : 'synthetic-legacy-key-never-sent');
      }
      if (phase === 'restart') {
        confirmRemoval = true;
        assert.deepEqual(await window.webContents.executeJavaScript(`(async () => ({
          removed: await window.electronAPI.clearGeminiApiKey(),
          info: await (await fetch('/api/ai/status')).json(),
        }))()`), { removed: true, info: { configured: false } });
        console.log('PASS: saved credential survives restart and can be removed.');
        finish();
        return;
      }
      const url = window.webContents.getURL();
      const unauthorized = await fetch(new URL('/api/sync/smoke_workspace/manifest', url));
      assert.equal(unauthorized.status, 401);
      const status = await window.webContents.executeJavaScript(`(async () => {
        const api = window.electronAPI;
        const res = await fetch('/api/sync/smoke_workspace/manifest');
        const saved = await api.saveGeminiApiKey();
        const cancelled = await api.clearGeminiApiKey();
        let info = await (await fetch('/api/ai/status')).json();
        return { sync: res.status, protocol: res.headers.get('X-VaultFiler-Sync-Protocol'),
          saved, cancelled, info, node: typeof window.require, keyGetter: typeof api.getGeminiApiKey };
      })()`);
      assert.deepEqual(status, {
        sync: 200, protocol: '2', saved: true, cancelled: false,
        info: { configured: true }, node: 'undefined', keyGetter: 'undefined',
      });
      const ciphertext = await readFile(keyPath);
      const decrypt = safeStorage.decryptStringAsync;
      safeStorage.decryptStringAsync = async () => { throw new Error('Key store temporarily unavailable'); };
      try {
        await assert.rejects(window.webContents.executeJavaScript('window.electronAPI.hasGeminiApiKey()'), /restart VaultFiler/);
        await assert.rejects(window.webContents.executeJavaScript('window.electronAPI.saveGeminiApiKey()'), /restart VaultFiler/);
        assert.deepEqual(await readFile(keyPath), ciphertext);
      } finally {
        safeStorage.decryptStringAsync = decrypt;
      }
      assert.equal(await window.webContents.executeJavaScript('window.electronAPI.saveGeminiApiKey()'), true);

      let previews;
      let decryptedDownloadCount = 0;
      const cancelDecryptedDownload = (_event, item) => {
        decryptedDownloadCount++;
        item.cancel();
      };
      session.defaultSession.on('will-download', cancelDecryptedDownload);
      try {
        step = 'checking document previews';
        previews = await window.webContents.executeJavaScript(`(async () => {
        const mark = (stage) => console.info('VaultFiler smoke: ' + stage);
        const waitFor = async (find) => {
          for (let tries = 0; tries < 100; tries++) {
            const value = find();
            if (value) return value;
            await new Promise(resolve => setTimeout(resolve, 25));
          }
          throw new Error('Timed out waiting for the imported file preview.');
        };
        const probe = location.origin + ${JSON.stringify(previewProbePath)};
        const html = '<a href="' + probe + '">Example link</a><iframe src="' + probe + '"></iframe>';
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8">' +
          '<rect width="8" height="8" fill="blue"/>' +
          '<image href="' + probe + '" width="4" height="4"/></svg>';
        await waitFor(() => document.querySelector('tbody tr'));
        const chooser = document.querySelector('input[type="file"]');
        const files = new DataTransfer();
        files.items.add(new File([html], 'preview-fixture.html', { type: 'text/html' }));
        files.items.add(new File([svg], 'preview-fixture.svg', { type: 'image/svg+xml' }));
        chooser.files = files.files;
        chooser.dispatchEvent(new Event('change', { bubbles: true }));
        mark('waiting for imported HTML');

        const focusFile = async (name) => {
          const label = await waitFor(() => [...document.querySelectorAll('tbody span')]
            .find(element => element.textContent === name));
          label.click();
        };
        await focusFile('preview-fixture.html');
        const text = await waitFor(() => document.querySelector('aside pre'));
        const literalMarkup = text.textContent === html;
        const liveMarkup = Boolean(text.closest('aside').querySelector('a[href], iframe, embed, object'));
        const button = (label) => [...document.querySelectorAll('button')]
          .find(element => element.textContent.trim() === label);
        mark('initializing the vault key');
        (await waitFor(() => button('Set Master Passphrase'))).click();
        const inputs = await waitFor(() => {
          const fields = document.querySelectorAll('input[type="password"]');
          return fields.length === 2 && fields;
        });
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        for (const input of inputs) {
          setValue.call(input, 'Synthetic test passphrase 123!');
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        button('Initialize Key').click();
        await waitFor(() => button('Vault Key Unlocked'));
        button('Encrypt with AES-256-GCM').click();
        await waitFor(() => [...document.querySelectorAll('aside')]
          .some(panel => panel.textContent.includes('AES-256-GCM Active')));
        await waitFor(() => document.querySelector('aside pre')?.textContent === html);
        mark('checking decrypted export');
        button('Download Decrypted Copy').click();
        await new Promise(resolve => setTimeout(resolve, 250));
        const stored = await new Promise((resolve, reject) => {
          const open = indexedDB.open('vaultfiler_local_v1');
          open.onerror = () => reject(open.error);
          open.onsuccess = () => {
            const storage = open.result;
            const tx = storage.transaction('files', 'readonly');
            const request = tx.objectStore('files').getAll();
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const record = request.result.find(file => file.name === 'preview-fixture.html');
              tx.oncomplete = () => { storage.close(); resolve(record); };
            };
            tx.onabort = () => { storage.close(); reject(tx.error); };
          };
        });
        if (stored?.encryptionStatus !== 'encrypted') {
          throw new Error('Downloading a decrypted copy changed the encrypted vault record.');
        }
        mark('checking the encrypted SVG preview');
        await focusFile('preview-fixture.svg');
        button('Encrypt with AES-256-GCM').click();
        await waitFor(() => [...document.querySelectorAll('aside')]
          .some(panel => panel.textContent.includes('AES-256-GCM Active')));
        const image = await waitFor(() => {
          const element = document.querySelector('aside img[alt="preview-fixture.svg"]');
          return element?.naturalWidth ? element : null;
        });
        await focusFile('preview-fixture.html');
        mark('locking the vault and checking locked previews');
        await waitFor(() => document.querySelector('aside pre')?.textContent === html);
        button('Vault Key Unlocked').click();
        await waitFor(() => [...document.querySelectorAll('aside')]
          .some(panel => panel.textContent.includes('Encrypted payload locked')));
        if (document.querySelector('aside pre')) throw new Error('Lock left the decrypted preview visible.');
        await focusFile('preview-fixture.svg');
        await waitFor(() => [...document.querySelectorAll('aside')]
          .some(panel => panel.textContent.includes('Encrypted payload locked')));
        if (document.querySelector('aside img')) throw new Error('Lock left the decrypted image visible.');
        button('Download Decrypted Copy').click();
        await waitFor(() => [...document.querySelectorAll('h2')]
          .some(heading => heading.textContent === 'Unlock Vault Key'));
        button('Cancel').click();
        await waitFor(() => ![...document.querySelectorAll('h2')]
          .some(heading => heading.textContent === 'Unlock Vault Key'));
        return { literalMarkup, liveMarkup, imageWidth: image.naturalWidth };
      })()`);
      } finally {
        session.defaultSession.removeListener('will-download', cancelDecryptedDownload);
      }
      assert.equal(decryptedDownloadCount, 1, 'Expected one unlocked decrypted-copy download.');
      assert.deepEqual(previews, { literalMarkup: true, liveMarkup: false, imageWidth: 8 });
      assert.equal(previewRequests, 0);
      console.log('PASS: imported HTML remains text and SVG image previews make no embedded requests.');

      step = 'checking IndexedDB writes and migration';
      const dbBundle = buildSync({
        entryPoints: [path.join(root, 'src/services/localVaultDb.ts')],
        bundle: true, format: 'iife', globalName: 'smokeDb', write: false,
      }).outputFiles[0].text;
      const result = await window.webContents.executeJavaScript(dbBundle + `
        (async () => {
          console.info('VaultFiler smoke: reading the previews from IndexedDB');
          const db = smokeDb.localVaultDb;
          const fixtures = (await db.getAllFiles()).filter(file => file.name.startsWith('preview-fixture.'));
          const button = (name, scope = document) => [...scope.querySelectorAll('button')]
            .find(element => element.textContent.trim() === name);
          const dialog = () => document.querySelector('[role="alertdialog"]');
          const waitFor = async (find) => {
            for (let tries = 0; tries < 100; tries++) {
              const result = find();
              if (result) return result;
              await new Promise(resolve => setTimeout(resolve, 25));
            }
            throw new Error('Timed out waiting for batch deletion UI.');
          };
          for (const file of fixtures) {
            const row = [...document.querySelectorAll('tbody tr')].find(row => row.textContent.includes(file.name));
            row.cells[0].click();
          }
          (await waitFor(() => button('Delete Selected'))).click();
          if ((await waitFor(dialog)).querySelectorAll('li').length !== 2) throw new Error('Expected two files in confirmation.');
          button('Cancel', dialog()).click();
          await waitFor(() => !dialog());
          if ((await db.getAllFiles()).filter(file => file.name.startsWith('preview-fixture.')).length !== 2) {
            throw new Error('Cancel changed the selected files.');
          }
          button('Delete Selected').click();
          button('Delete', await waitFor(dialog)).click();
          await waitFor(() => !dialog());
          const remaining = await db.getAllFiles();
          if (dialog() || !remaining.length || remaining.some(file => fixtures.some(target => target.id === file.id)) ||
              (await Promise.all(fixtures.map(file => db.getBlob(file.id)))).some(blob => blob !== null)) {
            throw new Error('Batch deletion did not remove exactly the selected files and their blobs.');
          }

          const config = { enabled: true, endpointUrl: '/api/sync', workspaceId: 'smoke_workspace' };
          console.info('VaultFiler smoke: checking sync acknowledgment and deletion');
          const file = { id: 'smoke_file', name: 'before', updatedAt: 1, syncVersion: 1,
            encryptionStatus: 'plaintext', syncState: 'pending-push' };
          await db.saveFileWithBlob(file, new Uint8Array([5]).buffer, null);
          await db.enqueueSync(file.id, 'upsert', config);
          const first = (await db.getSyncQueue()).find((entry) => entry.itemId === file.id);
          await db.saveFile({ ...file, name: 'updated', updatedAt: 2, syncVersion: 2 });
          await db.enqueueSync(file.id, 'upsert', config);
          await db.acknowledgeSync(first, file);
          const saved = (await db.getAllFiles()).find((entry) => entry.id === file.id);
          const second = (await db.getSyncQueue()).find((entry) => entry.itemId === file.id);
          const other = { ...file, id: 'smoke_second_file', updatedAt: 3, syncVersion: 5 };
          await db.saveFileWithBlob(other, new Uint8Array([9]).buffer, null);
          await db.deleteFileRecords([file.id, other.id, file.id], config);
          await db.acknowledgeSync(second, saved);
          const absent = !(await db.getAllFiles()).some((entry) => entry.id === file.id);
          const noBlob = await db.getBlob(file.id) === null;
          const pending = (await db.getSyncQueue()).find((entry) => entry.itemId === file.id);
          const otherDeletes = (await db.getSyncQueue()).filter(entry => entry.itemId === other.id);
          if (otherDeletes.length !== 1 || otherDeletes[0].action !== 'delete' ||
              otherDeletes[0].workspaceId !== config.workspaceId || otherDeletes[0].baseRevision.version !== 5 ||
              await db.getBlob(other.id) !== null || (await db.getAllFiles()).some(record => record.id === other.id)) {
            throw new Error('Batch delete did not preserve the scoped deletion for the second file.');
          }
          return { name: saved.name, revision: saved.syncVersion, unchangedQueue: first.mutationId !== second.mutationId,
            absent, noBlob, pending: pending.action, scope: pending.workspaceId, base: pending.baseRevision.version };
        })()`);
      assert.deepEqual(result, {
        name: 'updated', revision: 2, unchangedQueue: true,
        absent: true, noBlob: true, pending: 'delete', scope: 'smoke_workspace', base: 2,
      });
      step = 'compiling the migration checks';
      const migrationBundle = buildSync({
        stdin: {
          contents: `export { localVaultDb as db } from './src/services/localVaultDb';
            export { migrateLegacyFiles } from './src/services/encryptionMigration';
            export { decryptBytes, encryptBytes } from './src/services/cryptoService';`,
          resolveDir: root,
        },
        bundle: true, format: 'iife', globalName: 'smokeMigration', write: false,
      }).outputFiles[0].text;
      await window.webContents.executeJavaScript(migrationBundle + `
        (async () => {
          const mark = (stage) => console.info('VaultFiler smoke: ' + stage);
          mark('seeding legacy ciphertext');
          const { db, migrateLegacyFiles, decryptBytes, encryptBytes } = smokeMigration;
          const check = (ok, message) => { if (!ok) throw new Error(message); };
          const pass = 'synthetic migration passphrase';
          const payload = new Uint8Array([0, 255, 12]).buffer;
          const input = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
          const salt = crypto.getRandomValues(new Uint8Array(16));
          const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 310000 },
            input, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
          const legacy = async (id, explicit = true) => {
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const meta = { algorithm: 'AES-256-GCM', kdf: 'PBKDF2-SHA256',
              salt: btoa(String.fromCharCode(...salt)), iv: btoa(String.fromCharCode(...iv)), encryptedAt: 1 };
            if (explicit) meta.iterations = 310000;
            const file = { id, name: id, updatedAt: 1, syncVersion: 4, syncState: 'synced', lastSyncedAt: 2,
              encryptionStatus: 'encrypted', cryptoMeta: meta };
            const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload);
            return { file, bytes };
          };
          const implicit = await legacy('legacy_implicit', false);
          const explicit = await legacy('legacy_explicit');
          const corrupt = await legacy('legacy_corrupt');
          new Uint8Array(corrupt.bytes)[0] ^= 1;
          for (const { file, bytes } of [implicit, explicit]) {
            await db.saveFileWithBlob(file, bytes, null, { passphrase: pass });
          }
          const missing = await legacy('legacy_missing');
          // Seed damaged data through IndexedDB to model records from a previous release.
          await new Promise((resolve, reject) => {
            const open = indexedDB.open('vaultfiler_local_v1');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
              const storage = open.result;
              const tx = storage.transaction(['files', 'blobs'], 'readwrite');
              tx.objectStore('files').put(corrupt.file);
              tx.objectStore('files').put(missing.file);
              tx.objectStore('blobs').put({ id: corrupt.file.id, data: corrupt.bytes });
              tx.oncomplete = () => { storage.close(); resolve(); };
              tx.onabort = () => { storage.close(); reject(tx.error); };
            };
          });
          const current = await encryptBytes(payload, pass);
          mark('checking authenticated IndexedDB writes');
          const currentFile = { ...explicit.file, id: 'current', cryptoMeta: current.meta };
          const altered = current.ciphertext.slice(0);
          new Uint8Array(altered)[0] ^= 1;
          for (const [bytes, password] of [
            [new Uint8Array(64).buffer, pass], [altered, pass], [current.ciphertext, 'wrong passphrase'],
          ]) {
            await db.saveFileWithBlob(currentFile, bytes, null, { passphrase: password }).then(
              () => { throw new Error('Accepted unauthenticated bytes under an encrypted label'); },
              () => {},
            );
          }
          check(await db.getBlob(currentFile.id) === null, 'Rejected write persisted a blob');
          await db.saveFile(currentFile).then(
            () => { throw new Error('Created an encrypted record without a blob'); },
            () => {},
          );
          await db.saveFileWithBlob(currentFile, current.ciphertext, null, { passphrase: pass });
          const plainFile = { ...explicit.file, id: 'plain', encryptionStatus: 'plaintext', cryptoMeta: undefined };
          await db.saveFileWithBlob(plainFile, payload, null);
          const controller = new AbortController();
          const put = IDBObjectStore.prototype.put;
          IDBObjectStore.prototype.put = function (...args) {
            const request = put.apply(this, args);
            if (this.name === 'blobs') controller.abort();
            return request;
          };
          try {
            await db.saveFileWithBlob(
              { ...currentFile, encryptionStatus: 'plaintext', cryptoMeta: undefined },
              payload, currentFile, { signal: controller.signal },
            ).then(
              () => { throw new Error('Committed decrypted bytes after lock'); },
              error => check(error.name === 'AbortError', 'Expected cancellation on lock'),
            );
          } finally {
            IDBObjectStore.prototype.put = put;
          }
          const read = async (id) => (await db.getAllFiles()).find(file => file.id === id);
          const same = (first, second) => String(new Uint8Array(first)) === String(new Uint8Array(second));
          check((await read(currentFile.id)).encryptionStatus === 'encrypted' &&
            same(await db.getBlob(currentFile.id), current.ciphertext), 'Lock failed to roll back the plaintext write');
          const queueBefore = JSON.stringify(await db.getSyncQueue());
          mark('migrating legacy encryption');
          const wrong = await migrateLegacyFiles('wrong passphrase');
          check(wrong.upgraded === 0 && wrong.failed.length === 4, 'Wrong passphrase upgraded a file');
          check(same(await db.getBlob(implicit.file.id), implicit.bytes), 'Wrong passphrase changed legacy bytes');
          const aborted = await migrateLegacyFiles(pass, AbortSignal.abort());
          check(aborted.upgraded === 0 && aborted.failed.length === 0, 'Cancelled upgrade wrote records');
          const result = await migrateLegacyFiles(pass);
          check(result.upgraded === 2 && result.failed.includes('legacy_corrupt') &&
            result.failed.includes('legacy_missing') && result.failed.length === 2, 'Incorrect migration results');
          for (const { file, bytes } of [implicit, explicit]) {
            const saved = await read(file.id);
            const stored = await db.getBlob(file.id);
            check(saved.cryptoMeta.iterations === 600000 && saved.cryptoMeta.iv !== file.cryptoMeta.iv &&
              saved.cryptoMeta.salt !== file.cryptoMeta.salt && !same(stored, bytes), 'Legacy encryption was not refreshed');
            check(saved.updatedAt === file.updatedAt && saved.syncVersion === file.syncVersion &&
              saved.syncState === file.syncState && saved.lastSyncedAt === file.lastSyncedAt,
              'Migration changed sync state');
            check(same(await decryptBytes(stored, pass, saved.cryptoMeta), payload), 'Migrated content changed');
            check(same(await decryptBytes(bytes, pass, file.cryptoMeta), payload), 'Legacy backup no longer decrypts');
            await db.saveFileWithBlob(file, bytes, file, { passphrase: pass }).then(
              () => { throw new Error('Stale transaction replaced migrated ciphertext'); },
              () => {},
            );
            check(same(await db.getBlob(file.id), stored), 'Failed transaction changed ciphertext');
          }
          const retry = await migrateLegacyFiles(pass);
          check(retry.upgraded === 0 && retry.failed.length === 2, 'Retry rewrote upgraded records');
          check(same(await db.getBlob(corrupt.file.id), corrupt.bytes) &&
            (await read(corrupt.file.id)).cryptoMeta.iv === corrupt.file.cryptoMeta.iv &&
            await db.getBlob(missing.file.id) === null &&
            same(await db.getBlob(currentFile.id), current.ciphertext) &&
            same(await db.getBlob(plainFile.id), payload), 'Migration changed an ineligible or failed record');
          check(JSON.stringify(await db.getSyncQueue()) === queueBefore, 'Local migration queued uploads');
        })()`);
      console.log('PASS: legacy encryption migration, rejected writes, and recovery in IndexedDB.');
      console.log('PASS: utility-process authentication, native credential confirmation, and IndexedDB acknowledgment races.');
      finish();
    } catch (error) {
      finish(error);
    }
  });
});

app.on('will-quit', (event) => {
  if (!exitCode) return;
  event.preventDefault();
  app.exit(exitCode);
});

require(path.join(root, 'electron-dist', 'main.cjs'));
