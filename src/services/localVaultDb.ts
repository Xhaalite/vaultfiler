import {
  SyncConfig,
  SyncLogEntry,
  SyncQueueItem,
  UISettings,
  VaultBlobRecord,
  VaultCanary,
  VaultFile,
  VaultFolder,
} from '../types/vault';

const DB_NAME = 'vaultfiler_local_v1';
const DB_VERSION = 1;

const STORE_FILES = 'files';
const STORE_FOLDERS = 'folders';
const STORE_BLOBS = 'blobs';
const STORE_KV = 'kv';
const STORE_SYNC_QUEUE = 'syncQueue';

export const DEFAULT_UI_SETTINGS: UISettings = {
  theme: 'light',
  accent: 'cobalt',
  density: 'compact',
  defaultView: 'table',
  showChecksums: true,
  sidebarOpen: true,
};

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  enabled: false,
  provider: 'vaultfiler-cloud',
  workspaceId: '',
  endpointUrl: '/api/sync',
  autoSyncOnChanges: false,
  lastSyncAt: null,
};

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_KV)) {
        db.createObjectStore(STORE_KV, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
        db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve((req.result as T[]) || []);
    req.onerror = () => reject(req.error);
  });
}

async function getOne<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function putOne<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function deleteOne(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export const localVaultDb = {
  async getAllFiles(): Promise<VaultFile[]> {
    return getAll<VaultFile>(STORE_FILES);
  },

  async saveFile(file: VaultFile): Promise<void> {
    await putOne(STORE_FILES, file);
  },

  async deleteFileRecord(id: string): Promise<void> {
    await deleteOne(STORE_FILES, id);
    await deleteOne(STORE_BLOBS, id);
  },

  async getBlob(id: string): Promise<ArrayBuffer | null> {
    const record = await getOne<VaultBlobRecord>(STORE_BLOBS, id);
    return record ? record.data : null;
  },

  async saveBlob(id: string, data: ArrayBuffer): Promise<void> {
    await putOne<VaultBlobRecord>(STORE_BLOBS, { id, data });
  },

  async getAllFolders(): Promise<VaultFolder[]> {
    return getAll<VaultFolder>(STORE_FOLDERS);
  },

  async saveFolder(folder: VaultFolder): Promise<void> {
    await putOne(STORE_FOLDERS, folder);
  },

  async deleteFolder(id: string): Promise<void> {
    await deleteOne(STORE_FOLDERS, id);
  },

  async getKv<T>(key: string): Promise<T | null> {
    const row = await getOne<{ key: string; value: T }>(STORE_KV, key);
    return row ? row.value : null;
  },

  async setKv<T>(key: string, value: T): Promise<void> {
    await putOne(STORE_KV, { key, value });
  },

  async getUISettings(): Promise<UISettings> {
    const saved = await this.getKv<Partial<UISettings>>('uiSettings');
    return { ...DEFAULT_UI_SETTINGS, ...(saved || {}) };
  },

  async saveUISettings(settings: UISettings): Promise<void> {
    await this.setKv('uiSettings', settings);
  },

  async getSyncConfig(): Promise<SyncConfig> {
    const saved = await this.getKv<Partial<SyncConfig>>('syncConfig');
    return { ...DEFAULT_SYNC_CONFIG, ...(saved || {}) };
  },

  async saveSyncConfig(config: SyncConfig): Promise<void> {
    await this.setKv('syncConfig', config);
  },

  async getVaultCanary(): Promise<VaultCanary | null> {
    return this.getKv<VaultCanary>('vaultCanary');
  },

  async saveVaultCanary(canary: VaultCanary): Promise<void> {
    await this.setKv('vaultCanary', canary);
  },

  async getSyncLogs(): Promise<SyncLogEntry[]> {
    return (await this.getKv<SyncLogEntry[]>('syncLogs')) || [];
  },

  async appendSyncLog(entry: SyncLogEntry): Promise<SyncLogEntry[]> {
    const existing = await this.getSyncLogs();
    const updated = [entry, ...existing].slice(0, 40);
    await this.setKv('syncLogs', updated);
    return updated;
  },

  async getSyncQueue(): Promise<SyncQueueItem[]> {
    return getAll<SyncQueueItem>(STORE_SYNC_QUEUE);
  },

  async enqueueSync(id: string, action: 'upsert' | 'delete'): Promise<void> {
    await putOne<SyncQueueItem>(STORE_SYNC_QUEUE, {
      id,
      action,
      queuedAt: Date.now(),
    });
  },

  async dequeueSync(id: string): Promise<void> {
    await deleteOne(STORE_SYNC_QUEUE, id);
  },

  async clearAll(): Promise<void> {
    const db = await openDb();
    await Promise.all(
      [STORE_FILES, STORE_FOLDERS, STORE_BLOBS, STORE_KV, STORE_SYNC_QUEUE].map(
        (storeName) =>
          new Promise<void>((resolve, reject) => {
            const tx = db.transaction(storeName, 'readwrite');
            const req = tx.objectStore(storeName).clear();
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
          }),
      ),
    );
  },
};
