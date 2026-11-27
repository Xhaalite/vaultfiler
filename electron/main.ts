import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';

let mainWindow: BrowserWindow | null = null;
let authorizedBaseDir: string | null = null;

function resolveConfinedPath(relativePath: string): string {
  if (!authorizedBaseDir) {
    throw new Error('No authorized workspace directory selected.');
  }
  const cleanRel = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(authorizedBaseDir, cleanRel);
  if (resolved !== authorizedBaseDir && !resolved.startsWith(authorizedBaseDir + path.sep)) {
    throw new Error('Access denied: path escapes authorized workspace directory.');
  }
  return resolved;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'VaultFiler',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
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
    authorizedBaseDir = path.resolve(result.filePaths[0]);
    return authorizedBaseDir;
  });

  ipcMain.handle('vault:listDirectory', async (_event, relativeDir = '') => {
    const targetDir = resolveConfinedPath(relativeDir);
    const entries = await fs.promises.readdir(targetDir, { withFileTypes: true });
    return Promise.all(
      entries.map(async (entry) => {
        const entryPath = path.join(targetDir, entry.name);
        const stat = await fs.promises.stat(entryPath);
        return {
          name: entry.name,
          isDirectory: entry.isDirectory(),
          size: stat.size,
          modifiedAt: stat.mtimeMs,
        };
      }),
    );
  });

  ipcMain.handle('vault:readFile', async (_event, relativePath: string) => {
    const target = resolveConfinedPath(relativePath);
    const buf = await fs.promises.readFile(target);
    return new Uint8Array(buf);
  });

  ipcMain.handle('vault:writeFile', async (_event, relativePath: string, data: Uint8Array) => {
    const target = resolveConfinedPath(relativePath);
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, Buffer.from(data));
    return true;
  });

  ipcMain.handle('vault:deleteFile', async (_event, relativePath: string) => {
    const target = resolveConfinedPath(relativePath);
    await fs.promises.rm(target, { recursive: true, force: true });
    return true;
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
