import { app, BrowserWindow, clipboard, dialog, ipcMain, safeStorage } from 'electron';
import fs from 'fs';
import { randomBytes } from 'node:crypto';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';

let mainWindow: BrowserWindow | null = null;
const apiToken = randomBytes(32).toString('hex');
let trustedOrigin: string | null = null;
let importing = false;
let serverProcess: ChildProcess | null = null;
let productionServerUrl: string | null = null;
let isQuitting = false;
const GEMINI_KEY_FILE = 'gemini-api-key.bin';
const SERVER_READY_PREFIX = 'VAULTFILER_READY:';
const PERSISTENT_APP_PORT = '43187';

function assertTrustedFrame(event: Electron.IpcMainInvokeEvent): void {
  const frame = event.senderFrame;
  if (!frame || event.sender !== mainWindow?.webContents ||
      frame !== event.sender.mainFrame || new URL(frame.url).origin !== trustedOrigin) {
    throw new Error('Access denied.');
  }
}

function getGeminiKeyPath(): string {
  return path.join(app.getPath('userData'), GEMINI_KEY_FILE);
}

function assertSecureStorageAvailable(): void {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure operating-system storage is unavailable.');
  }
  const storageBackend =
    typeof safeStorage.getSelectedStorageBackend === 'function'
      ? safeStorage.getSelectedStorageBackend()
      : null;
  if (storageBackend === 'basic_text') {
    throw new Error('Secure operating-system storage is not configured.');
  }
}

async function readGeminiKey(): Promise<string | undefined> {
  try {
    const encrypted = await fs.promises.readFile(getGeminiKeyPath());
    assertSecureStorageAvailable();
    return safeStorage.decryptString(encrypted);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function importDirectory(root: string) {
  const files: Array<{ name: string; data: Uint8Array; modifiedAt: number }> = [];
  let remainingBytes = 64 * 1024 * 1024;
  let remainingEntries = 2000;
  async function visit(directory: string, depth: number): Promise<void> {
    if (depth > 16) throw new Error('Folder exceeds the import depth limit.');
    if (await fs.promises.realpath(directory) !== directory) {
      throw new Error('Folder changed during import.');
    }
    const entries = await fs.promises.opendir(directory);
    for await (const entry of entries) {
      if (--remainingEntries < 0) throw new Error('Folder exceeds the import entry limit.');
      const candidate = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        await visit(candidate, depth + 1);
      } else if (entry.isFile()) {
        const before = await fs.promises.lstat(candidate);
        if (!before.isFile() || before.nlink !== 1 ||
            await fs.promises.realpath(candidate) !== candidate) {
          throw new Error('File changed during import or is linked.');
        }
        const file = await fs.promises.open(candidate, 'r');
        try {
          const stat = await file.stat();
          const current = await fs.promises.lstat(candidate);
          if (!stat.isFile() || stat.nlink !== 1 || !current.isFile() ||
              stat.dev !== before.dev || stat.ino !== before.ino ||
              stat.dev !== current.dev || stat.ino !== current.ino ||
              await fs.promises.realpath(candidate) !== candidate) {
            throw new Error('File changed during import.');
          }
          if (stat.size > Math.min(16 * 1024 * 1024, remainingBytes)) {
            throw new Error('Folder exceeds the import size limit.');
          }
          const data = Buffer.alloc(stat.size);
          const { bytesRead } = await file.read(data, 0, data.length, 0);
          if (bytesRead !== stat.size || (await file.stat()).size !== stat.size) {
            throw new Error('File size changed during import.');
          }
          remainingBytes -= bytesRead;
          files.push({
            name: path.relative(root, candidate).split(path.sep).join('/'),
            data: new Uint8Array(data),
            modifiedAt: stat.mtimeMs,
          });
        } finally {
          await file.close();
        }
      }
    }
  }
  await visit(root, 0);
  return files;
}

async function publishGeminiKey(key: string | null): Promise<void> {
  const child = serverProcess;
  if (!child?.connected) throw new Error('Local API connection is unavailable.');
  await new Promise<void>((resolve, reject) => {
    child.send({ type: 'gemini-credential', key }, (error) => error ? reject(error) : resolve());
  });
}

function startProductionServer(): Promise<string> {
  const rootDir = app.getAppPath();
  const serverEntry = path.join(rootDir, 'server-dist', 'server.mjs');
  const distDir = path.join(rootDir, 'dist');
  const syncDir = path.join(app.getPath('userData'), '.vault-sync');
  const child = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      VAULTFILER_DESKTOP: '1',
      VAULTFILER_API_TOKEN: apiToken,
      GEMINI_API_KEY: undefined,
      PORT: PERSISTENT_APP_PORT,
      VAULTFILER_ROOT_DIR: rootDir,
      VAULTFILER_DIST_DIR: distDir,
      VAULTFILER_SYNC_DIR: syncDir,
    },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true,
  });
  serverProcess = child;

  return new Promise((resolve, reject) => {
    let outputBuffer = '';
    let errorBuffer = '';
    let ready = false;
    let settled = false;

    const startupTimeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('VaultFiler local server did not start in time.'));
    }, 15_000);

    const onStartupError = (error: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(startupTimeout);
      reject(error);
    };

    child.stdout?.on('data', (chunk: Buffer | string) => {
      outputBuffer += chunk.toString();
      const lines = outputBuffer.split(/\r?\n/);
      outputBuffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith(SERVER_READY_PREFIX)) continue;
        const port = Number(line.slice(SERVER_READY_PREFIX.length));
        if (!Number.isInteger(port) || port < 1 || port > 65535) continue;

        ready = true;
        settled = true;
        clearTimeout(startupTimeout);
        resolve(`http://127.0.0.1:${port}`);
        return;
      }
    });

    child.stderr?.on('data', (chunk: Buffer | string) => {
      errorBuffer = `${errorBuffer}${chunk.toString()}`.slice(-2000);
    });

    child.once('error', (error) => {
      onStartupError(new Error(`Unable to launch the VaultFiler local server: ${error.message}`));
    });

    child.once('exit', (code, signal) => {
      if (!ready) {
        const details = errorBuffer.trim();
        onStartupError(
          new Error(
            `VaultFiler local server exited before it was ready (${code ?? signal ?? 'unknown'}).${details ? `\n${details}` : ''}`,
          ),
        );
        return;
      }
      if (!isQuitting) {
        console.error('VaultFiler local server exited unexpectedly.');
        dialog.showErrorBox(
          'VaultFiler local server stopped',
          'The local data service stopped unexpectedly. VaultFiler will now close.',
        );
        app.quit();
      }
    });
  });
}

function createWindow(appUrl?: string): void {
  if (!appUrl) return;
  const allowedOrigin = new URL(appUrl).origin;
  trustedOrigin = allowedOrigin;
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'VaultFiler',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  const contents = mainWindow.webContents;
  const preventOutsideNavigation = (event: Electron.Event, url: string) => {
    if (new URL(url).origin !== allowedOrigin) event.preventDefault();
  };
  contents.on('will-navigate', preventOutsideNavigation);
  contents.on('will-redirect', preventOutsideNavigation);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  contents.session.setPermissionCheckHandler(() => false);
  contents.session.webRequest.onBeforeSendHeaders({ urls: [`${allowedOrigin}/api/*`] }, (details, callback) => {
    const headers = details.requestHeaders;
    for (const name of Object.keys(headers)) {
      if (/^x-vaultfiler-token$/i.test(name)) delete headers[name];
    }
    const frame = details.frame;
    if (contents.isDestroyed() || details.webContentsId !== contents.id || !frame ||
        frame !== contents.mainFrame || new URL(frame.url).origin !== allowedOrigin) {
      callback({ requestHeaders: headers });
      return;
    }
    const requestUrl = new URL(details.url);
    if (requestUrl.origin !== allowedOrigin || !requestUrl.pathname.startsWith('/api/')) {
      callback({ requestHeaders: headers });
      return;
    }
    headers['X-VaultFiler-Token'] = apiToken;
    callback({ requestHeaders: headers });
  });
  void mainWindow.loadURL(appUrl);
}

app.whenReady().then(() => {
  ipcMain.handle('secrets:hasGeminiApiKey', async (event) => {
    assertTrustedFrame(event);
    return Boolean(await readGeminiKey());
  });

  ipcMain.handle('secrets:saveGeminiApiKey', async (event) => {
    assertTrustedFrame(event);
    if (!mainWindow) return false;
    const decision = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      title: 'Save Gemini API key',
      message: 'Save the Gemini API key from your clipboard?',
      detail: 'VaultFiler will read the clipboard and save the key using encrypted operating-system storage.',
      buttons: ['Cancel', 'Save key'],
      defaultId: 0,
      cancelId: 0,
    });
    if (decision.response !== 1) return false;
    assertTrustedFrame(event);
    const key = (await clipboard.readText()).trim();
    assertTrustedFrame(event);
    if (key.length < 20 || key.length > 512 || !/^[!-~]+$/.test(key)) {
      throw new Error('Copy a valid Gemini API key (20-512 characters) first.');
    }
    assertSecureStorageAvailable();
    const keyPath = getGeminiKeyPath();
    const tempPath = `${keyPath}.${randomBytes(12).toString('hex')}.tmp`;
    try {
      await fs.promises.writeFile(tempPath, safeStorage.encryptString(key), { mode: 0o600, flag: 'wx' });
      await fs.promises.rename(tempPath, keyPath);
      await publishGeminiKey(key);
      return true;
    } finally {
      await fs.promises.rm(tempPath, { force: true });
    }
  });

  ipcMain.handle('secrets:clearGeminiApiKey', async (event) => {
    assertTrustedFrame(event);
    await fs.promises.rm(getGeminiKeyPath(), { force: true });
    await publishGeminiKey(null);
  });

  ipcMain.handle('vault:importDirectory', async (event) => {
    assertTrustedFrame(event);
    if (!mainWindow || importing) throw new Error('Directory import is already active.');
    importing = true;
    try {
      const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory'],
        title: 'Import files from a local folder',
      });
      if (result.canceled || !result.filePaths[0]) return [];
      assertTrustedFrame(event);
      const files = await importDirectory(await fs.promises.realpath(result.filePaths[0]));
      assertTrustedFrame(event);
      return files;
    } finally {
      importing = false;
    }
  });

  void startProductionServer()
    .then(async (serverUrl) => {
      const key = await readGeminiKey().catch(() => undefined);
      if (key) await publishGeminiKey(key);
      productionServerUrl = serverUrl;
      createWindow(serverUrl);
    })
    .catch((error) => {
      dialog.showErrorBox('VaultFiler failed to start', String(error));
      app.quit();
    });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(productionServerUrl || undefined);
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
