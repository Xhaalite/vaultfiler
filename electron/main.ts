import { app, BrowserWindow, dialog, ipcMain, safeStorage, shell } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, ChildProcess } from 'child_process';

let mainWindow: BrowserWindow | null = null;
let authorizedBaseDir: string | null = null;
let serverProcess: ChildProcess | null = null;
let productionServerUrl: string | null = null;
let isQuitting = false;
const GEMINI_KEY_FILE = 'gemini-api-key.bin';
const SERVER_READY_PREFIX = 'VAULTFILER_READY:';
const PERSISTENT_APP_PORT = '43187';

function assertTrustedSecretRequest(event: Electron.IpcMainInvokeEvent): void {
  if (event.sender !== mainWindow?.webContents) {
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

function resolveConfinedPath(relativePath: string): string {
  if (!authorizedBaseDir) {
    throw new Error('No authorized workspace directory selected.');
  }
  if (typeof relativePath !== 'string' || relativePath.includes('\0')) {
    throw new Error('Invalid workspace path.');
  }
  const cleanRel = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(authorizedBaseDir, cleanRel);
  if (!isPathInside(authorizedBaseDir, resolved)) {
    throw new Error('Access denied: path escapes authorized workspace directory.');
  }
  return resolved;
}

function isPathInside(basePath: string, candidatePath: string): boolean {
  const relativePath = path.relative(basePath, candidatePath);
  return (
    relativePath === '' ||
    (!path.isAbsolute(relativePath) &&
      relativePath !== '..' &&
      !relativePath.startsWith(`..${path.sep}`))
  );
}

async function resolveExistingConfinedPath(
  relativePath: string,
  allowWorkspaceRoot = false,
): Promise<string> {
  const target = resolveConfinedPath(relativePath);
  if (target === authorizedBaseDir) {
    if (allowWorkspaceRoot) return target;
    throw new Error('Access denied: workspace root cannot be modified.');
  }
  const realTarget = await fs.promises.realpath(target);
  if (!isPathInside(authorizedBaseDir!, realTarget)) {
    throw new Error('Access denied: path escapes authorized workspace directory.');
  }
  return realTarget;
}

async function ensureConfinedParent(relativePath: string): Promise<string> {
  const target = resolveConfinedPath(relativePath);
  if (target === authorizedBaseDir) {
    throw new Error('Access denied: workspace root cannot be overwritten.');
  }

  const baseDir = authorizedBaseDir!;
  const relativeParent = path.relative(baseDir, path.dirname(target));
  let currentDir = baseDir;
  for (const segment of relativeParent.split(path.sep).filter(Boolean)) {
    const nextDir = path.join(currentDir, segment);
    try {
      const stat = await fs.promises.lstat(nextDir);
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new Error('Access denied: workspace path contains a non-directory link.');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      try {
        await fs.promises.mkdir(nextDir);
      } catch (mkdirError) {
        if ((mkdirError as NodeJS.ErrnoException).code !== 'EEXIST') throw mkdirError;
      }
    }

    const realDir = await fs.promises.realpath(nextDir);
    if (!isPathInside(baseDir, realDir)) {
      throw new Error('Access denied: path escapes authorized workspace directory.');
    }
    currentDir = realDir;
  }

  try {
    const stat = await fs.promises.lstat(target);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      throw new Error('The target path is not a regular file.');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return target;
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
      PORT: PERSISTENT_APP_PORT,
      VAULTFILER_ROOT_DIR: rootDir,
      VAULTFILER_DIST_DIR: distDir,
      VAULTFILER_SYNC_DIR: syncDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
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
  const startUrl = appUrl || process.env.ELECTRON_START_URL;
  const allowedOrigin = new URL(startUrl || 'http://127.0.0.1:3000').origin;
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

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== new URL(allowedOrigin).origin) {
      event.preventDefault();
    }
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (startUrl) {
    void mainWindow.loadURL(startUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  ipcMain.handle('secrets:getGeminiApiKey', async (event) => {
    assertTrustedSecretRequest(event);
    if (!fs.existsSync(getGeminiKeyPath())) return null;
    assertSecureStorageAvailable();
    const encrypted = await fs.promises.readFile(getGeminiKeyPath());
    return safeStorage.decryptString(encrypted);
  });

  ipcMain.handle('secrets:saveGeminiApiKey', async (event, value: unknown) => {
    assertTrustedSecretRequest(event);
    if (typeof value !== 'string' || value.trim().length < 20 || value.trim().length > 512) {
      throw new Error('Enter a valid Gemini API key (20-512 characters).');
    }
    assertSecureStorageAvailable();
    const keyPath = getGeminiKeyPath();
    const tempPath = `${keyPath}.${process.pid}.tmp`;
    await fs.promises.writeFile(tempPath, safeStorage.encryptString(value.trim()), { mode: 0o600 });
    await fs.promises.rename(tempPath, keyPath);
  });

  ipcMain.handle('secrets:clearGeminiApiKey', async (event) => {
    assertTrustedSecretRequest(event);
    await fs.promises.rm(getGeminiKeyPath(), { force: true });
  });

  ipcMain.handle('vault:getSystemInfo', () => ({
    platform: process.platform,
    arch: process.arch,
    electronVersion: process.versions.electron,
    hostname: os.hostname(),
    authorizedBaseDir,
  }));

  ipcMain.handle('vault:selectDirectory', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory', 'createDirectory'],
      title: 'Select Local VaultFiler Workspace Directory',
    });
    if (result.canceled || result.filePaths.length === 0) {
      return null;
    }
    authorizedBaseDir = await fs.promises.realpath(path.resolve(result.filePaths[0]));
    return authorizedBaseDir;
  });

  ipcMain.handle('vault:listDirectory', async (_event, relativeDir = '') => {
    const targetDir = await resolveExistingConfinedPath(relativeDir, true);
    const entries = await fs.promises.readdir(targetDir, { withFileTypes: true });
    const results = await Promise.all(
      entries.map(async (entry) => {
        if (!entry.isDirectory() && !entry.isFile()) return null;
        const entryPath = path.join(targetDir, entry.name);
        const stat = await fs.promises.lstat(entryPath);
        if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) return null;
        return {
          name: entry.name,
          isDirectory: stat.isDirectory(),
          size: stat.size,
          modifiedAt: stat.mtimeMs,
        };
      }),
    );
    return results.filter((entry) => entry !== null);
  });

  ipcMain.handle('vault:readFile', async (_event, relativePath: string) => {
    const target = await resolveExistingConfinedPath(relativePath);
    const stat = await fs.promises.lstat(target);
    if (!stat.isFile()) throw new Error('The selected path is not a file.');
    const buf = await fs.promises.readFile(target);
    return new Uint8Array(buf);
  });

  ipcMain.handle('vault:writeFile', async (_event, relativePath: string, data: Uint8Array) => {
    const target = await ensureConfinedParent(relativePath);
    const tempPath = `${target}.${process.pid}.${Date.now()}.tmp`;
    await fs.promises.writeFile(tempPath, Buffer.from(data), { mode: 0o600 });
    await fs.promises.rename(tempPath, target);
    return true;
  });

  ipcMain.handle('vault:deleteFile', async (_event, relativePath: string) => {
    const target = await resolveExistingConfinedPath(relativePath);
    await fs.promises.rm(target, { recursive: true, force: true });
    return true;
  });

  if (app.isPackaged) {
    void startProductionServer()
      .then((serverUrl) => {
        productionServerUrl = serverUrl;
        createWindow(serverUrl);
      })
      .catch((error) => {
        dialog.showErrorBox('VaultFiler failed to start', String(error));
        app.quit();
      });
  } else {
    createWindow();
  }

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
