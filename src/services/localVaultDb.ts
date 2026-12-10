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
import { decryptBytes } from './cryptoService';

const DB_NAME = 'vaultfiler_local_v1';
const DB_VERSION = 2;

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

export function protectFileIndex(file: VaultFile): VaultFile {
  if (file.encryptionStatus !== 'encrypted') return file;
  const { ocrText, ocrConfidence, ocrIndexedAt, textExcerpt, ...protectedFile } = file;
  return protectedFile;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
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
      if (event.oldVersion === 1) {
        const cursorRequest = req.transaction!.objectStore(STORE_FILES).openCursor();
        cursorRequest.onsuccess = () => {
          const cursor = cursorRequest.result;
          if (!cursor) return;
          const file = cursor.value as VaultFile;
          if (file.encryptionStatus === 'encrypted') cursor.update(protectFileIndex(file));
          cursor.continue();
        };
      }
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => req.result.close();
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    tx.oncomplete = () => db.close();
    tx.onabort = () => db.close();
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
    tx.oncomplete = () => db.close();
    tx.onabort = () => db.close();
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
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Transaction aborted.')); };
    req.onerror = () => reject(req.error);
  });
}

async function deleteOne(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Transaction aborted.')); };
    req.onerror = () => reject(req.error);
  });
}

function scopedSyncAction(itemId: string, action: SyncQueueItem['action'], config: SyncConfig): SyncQueueItem {
  const endpointUrl = config.endpointUrl.replace(/\/+$/, '');
  return {
    id: JSON.stringify([endpointUrl, config.workspaceId, itemId]),
    itemId,
    endpointUrl,
    workspaceId: config.workspaceId,
    mutationId: crypto.randomUUID(),
    action,
    queuedAt: Date.now(),
  };
}

async function deleteAndQueue(ids: readonly string[], storeName: string, config?: SyncConfig): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDb();
  const stores = storeName === STORE_FILES ? [storeName, STORE_BLOBS, STORE_SYNC_QUEUE] : [storeName, STORE_SYNC_QUEUE];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    const records = tx.objectStore(storeName);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Deletion aborted.')); };
    for (const id of new Set(ids)) {
      const current = records.get(id);
      current.onsuccess = () => {
        const record = current.result as VaultFile | VaultFolder | undefined;
        if (record && config?.enabled) {
          const item = scopedSyncAction(id, 'delete', config);
          item.baseRevision = {
            updatedAt: record.updatedAt,
            version: 'syncVersion' in record ? record.syncVersion || 1 : 1,
          };
          tx.objectStore(STORE_SYNC_QUEUE).put(item);
        }
        records.delete(id);
        if (storeName === STORE_FILES) tx.objectStore(STORE_BLOBS).delete(id);
      };
    }
  });
}

export const localVaultDb = {
  async getAllFiles(): Promise<VaultFile[]> {
    return getAll<VaultFile>(STORE_FILES);
  },

  async saveFile(file: VaultFile): Promise<void> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_FILES, 'readwrite');
      const files = tx.objectStore(STORE_FILES);
      const current = files.get(file.id);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('File encryption state changed.')); };
      current.onsuccess = () => {
        const stored = current.result as VaultFile | undefined;
        if (!stored || (stored.encryptionStatus !== file.encryptionStatus ||
            stored.cryptoMeta?.salt !== file.cryptoMeta?.salt ||
            stored.cryptoMeta?.iv !== file.cryptoMeta?.iv)) {
          tx.abort();
          return;
        }
        files.put(protectFileIndex({ ...file, cryptoMeta: stored.cryptoMeta }));
      };
    });
  },

  async saveFileWithBlob(
    file: VaultFile, data: ArrayBuffer, expected: VaultFile | null,
    { passphrase, signal }: { passphrase?: string; signal?: AbortSignal } = {},
  ): Promise<void> {
    signal?.throwIfAborted();
    file = structuredClone(file);
    if (file.encryptionStatus === 'encrypted') {
      if (!file.cryptoMeta || !passphrase) throw new Error('Encrypted file writes require authentication.');
      // Verify the same bytes and metadata that will be committed.
      data = data.slice(0);
      const verified = await decryptBytes(data, passphrase, file.cryptoMeta, undefined, signal);
      new Uint8Array(verified).fill(0);
    } else if (file.encryptionStatus !== 'plaintext' || file.cryptoMeta) {
      throw new Error('Invalid file encryption state.');
    }
    const db = await openDb();
    if (signal?.aborted) {
      db.close();
      signal.throwIfAborted();
    }
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_FILES, STORE_BLOBS], 'readwrite');
      const files = tx.objectStore(STORE_FILES);
      const blobs = tx.objectStore(STORE_BLOBS);
      const write = () => {
        files.put(protectFileIndex(file));
        blobs.put({ id: file.id, data } satisfies VaultBlobRecord);
      };
      const cancel = () => {
        try { tx.abort(); } catch { /* The transaction has already finished. */ }
      };
      const close = () => {
        signal?.removeEventListener('abort', cancel);
        db.close();
      };
      signal?.addEventListener('abort', cancel, { once: true });
      tx.oncomplete = () => { close(); resolve(); };
      tx.onabort = () => { close(); reject(signal?.reason ?? tx.error ?? new Error('File changed during the operation.')); };
      const current = files.get(file.id);
      current.onsuccess = () => {
        const stored = current.result as VaultFile | undefined;
        const matches = expected === null
          ? !stored
          : stored && stored.updatedAt === expected.updatedAt &&
            stored.syncVersion === expected.syncVersion &&
            stored.syncState === expected.syncState &&
            stored.lastSyncedAt === expected.lastSyncedAt &&
            stored.encryptionStatus === expected.encryptionStatus &&
            stored.cryptoMeta?.salt === expected.cryptoMeta?.salt &&
            stored.cryptoMeta?.iv === expected.cryptoMeta?.iv;
        if (!matches) {
          tx.abort();
          return;
        }
        write();
      };
    });
  },

  async deleteFileRecord(id: string, config?: SyncConfig): Promise<void> {
    await deleteAndQueue([id], STORE_FILES, config);
  },

  async deleteFileRecords(ids: readonly string[], config?: SyncConfig): Promise<void> {
    await deleteAndQueue(ids, STORE_FILES, config);
  },

  async getBlob(id: string): Promise<ArrayBuffer | null> {
    const record = await getOne<VaultBlobRecord>(STORE_BLOBS, id);
    return record ? record.data : null;
  },

  async getAllFolders(): Promise<VaultFolder[]> {
    return getAll<VaultFolder>(STORE_FOLDERS);
  },

  async saveFolder(folder: VaultFolder): Promise<void> {
    await putOne(STORE_FOLDERS, folder);
  },

  async deleteFolder(id: string, config?: SyncConfig): Promise<void> {
    await deleteAndQueue([id], STORE_FOLDERS, config);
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
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      let updated: SyncLogEntry[] = [];
      tx.oncomplete = () => { db.close(); resolve(updated); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Sync log append aborted.')); };
      const request = store.get('syncLogs');
      request.onsuccess = () => {
        const saved = request.result as { value?: SyncLogEntry[] } | undefined;
        const existing = Array.isArray(saved?.value) ? saved.value : [];
        updated = [entry, ...existing].slice(0, 40);
        store.put({ key: 'syncLogs', value: updated });
      };
    });
  },

  async getSyncQueue(): Promise<SyncQueueItem[]> {
    return getAll<SyncQueueItem>(STORE_SYNC_QUEUE);
  },

  async enqueueSync(itemId: string, action: 'upsert' | 'delete', config: SyncConfig): Promise<void> {
    await putOne(STORE_SYNC_QUEUE, scopedSyncAction(itemId, action, config));
  },

  async acknowledgeSync(item?: SyncQueueItem, file?: VaultFile): Promise<void> {
    if (!item && !file) return;
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_FILES, STORE_SYNC_QUEUE], 'readwrite');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Sync acknowledgment aborted.')); };
      const queue = tx.objectStore(STORE_SYNC_QUEUE);
      const clearMatchingAction = () => {
        if (!item?.mutationId) return;
        const pending = queue.get(item.id);
        pending.onsuccess = () => {
          if (pending.result?.mutationId === item.mutationId) queue.delete(item.id);
        };
      };
      if (!file) {
        clearMatchingAction();
        return;
      }
      const files = tx.objectStore(STORE_FILES);
      const current = files.get(file.id);
      current.onsuccess = () => {
        const stored = current.result as VaultFile | undefined;
        if (!stored || stored.updatedAt !== file.updatedAt || stored.syncVersion !== file.syncVersion ||
            stored.encryptionStatus !== file.encryptionStatus || stored.cryptoMeta?.iv !== file.cryptoMeta?.iv ||
            stored.cryptoMeta?.salt !== file.cryptoMeta?.salt) return;
        files.put({ ...stored, syncState: 'synced', lastSyncedAt: Date.now() });
        clearMatchingAction();
      };
    });
  },

  async recordSyncCompletion(config: SyncConfig): Promise<void> {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      const current = store.get('syncConfig');
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); reject(tx.error ?? new Error('Could not record sync completion.')); };
      current.onsuccess = () => {
        const latest = current.result?.value as SyncConfig | undefined;
        if (latest?.endpointUrl === config.endpointUrl && latest.workspaceId === config.workspaceId &&
            latest.enabled) {
          store.put({ key: 'syncConfig', value: { ...latest, lastSyncAt: Date.now() } });
        }
      };
    });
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
