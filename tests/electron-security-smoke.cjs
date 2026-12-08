const assert = require('node:assert/strict');
const path = require('node:path');
const { app, clipboard, dialog, session } = require('electron');
const { buildSync } = require('esbuild');

const root = path.resolve(__dirname, '..');
const profile = process.env.VAULTFILER_SMOKE_PROFILE;
if (!profile) throw new Error('Use npm run test:electron to create an isolated profile.');
app.setPath('userData', profile);
app.setAppPath(root);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-gpu');
let exitCode = 1;
let confirmRemoval = false;
const timeout = setTimeout(() => finish(new Error('Desktop smoke test timed out.')), 20_000);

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
    callback({ cancel: ['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1' });
  });
});

app.on('browser-window-created', (_event, window) => {
  window.hide();
  window.webContents.once('did-finish-load', async () => {
    try {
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
      confirmRemoval = true;
      assert.deepEqual(await window.webContents.executeJavaScript(`(async () => ({
        removed: await window.electronAPI.clearGeminiApiKey(),
        info: await (await fetch('/api/ai/status')).json(),
      }))()`), { removed: true, info: { configured: false } });

      const dbBundle = buildSync({
        entryPoints: [path.join(root, 'src/services/localVaultDb.ts')],
        bundle: true, format: 'iife', globalName: 'smokeDb', write: false,
      }).outputFiles[0].text;
      const result = await window.webContents.executeJavaScript(dbBundle + `
        (async () => {
          const db = smokeDb.localVaultDb;
          const config = { enabled: true, endpointUrl: '/api/sync', workspaceId: 'smoke_workspace' };
          const file = { id: 'smoke_file', name: 'before', updatedAt: 1, syncVersion: 1,
            encryptionStatus: 'plaintext', syncState: 'pending-push' };
          await db.saveFileWithBlob(file, new Uint8Array([5]).buffer);
          await db.enqueueSync(file.id, 'upsert', config);
          const first = (await db.getSyncQueue()).find((entry) => entry.itemId === file.id);
          await db.saveFile({ ...file, name: 'updated', updatedAt: 2, syncVersion: 2 });
          await db.enqueueSync(file.id, 'upsert', config);
          await db.acknowledgeSync(first, file);
          const saved = (await db.getAllFiles()).find((entry) => entry.id === file.id);
          const second = (await db.getSyncQueue()).find((entry) => entry.itemId === file.id);
          await db.deleteFileRecord(file.id, config);
          await db.acknowledgeSync(second, saved);
          const absent = !(await db.getAllFiles()).some((entry) => entry.id === file.id);
          const noBlob = await db.getBlob(file.id) === null;
          const pending = (await db.getSyncQueue()).find((entry) => entry.itemId === file.id);
          return { name: saved.name, revision: saved.syncVersion, unchangedQueue: first.mutationId !== second.mutationId,
            absent, noBlob, pending: pending.action, scope: pending.workspaceId, base: pending.baseRevision.version };
        })()`);
      assert.deepEqual(result, {
        name: 'updated', revision: 2, unchangedQueue: true,
        absent: true, noBlob: true, pending: 'delete', scope: 'smoke_workspace', base: 2,
      });
      console.log('PASS: utility-process authentication, native credential confirmation, and IndexedDB acknowledgment races.');
      finish();
    } catch (error) {
      finish(error);
    }
  });
});

app.on('quit', () => {
  process.exitCode = exitCode;
});

require(path.join(root, 'electron-dist', 'main.cjs'));
