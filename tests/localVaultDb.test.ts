import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SyncLogEntry } from '../src/types/vault';
import { localVaultDb } from '../src/services/localVaultDb';

test('concurrent sync log appends do not overwrite each other', async (context) => {
  const rows = new Map<string, { key: string; value: SyncLogEntry[] }>();
  let transactionTail = Promise.resolve();
  const database = {
    onversionchange: null as ((event: Event) => void) | null,
    close() {},
    transaction() {
      const operations: Array<() => void> = [];
      const previous = transactionTail;
      let finish: () => void = () => {};
      transactionTail = new Promise<void>((resolve) => { finish = resolve; });
      const tx = {
        error: null as DOMException | null,
        oncomplete: null as ((event: Event) => void) | null,
        onabort: null as ((event: Event) => void) | null,
        objectStore: () => ({
          get(key: string) {
            const request: {
              result: { key: string; value: SyncLogEntry[] } | undefined;
              onsuccess: ((event: Event) => void) | null;
            } = { result: undefined, onsuccess: null };
            operations.push(() => {
              request.result = rows.get(key);
              request.onsuccess?.(new Event('success'));
            });
            return request;
          },
          put(row: { key: string; value: SyncLogEntry[] }) {
            operations.push(() => rows.set(row.key, row));
          },
        }),
      };

      void previous.then(() => {
        queueMicrotask(() => {
          for (let index = 0; index < operations.length; index++) operations[index]?.();
          tx.oncomplete?.(new Event('complete'));
          finish();
        });
      });
      return tx;
    },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open: () => {
        const request = {
          result: database,
          onupgradeneeded: null as ((event: IDBVersionChangeEvent) => void) | null,
          onsuccess: null as ((event: Event) => void) | null,
          onerror: null as ((event: Event) => void) | null,
        };
        queueMicrotask(() => request.onsuccess?.(new Event('success')));
        return request;
      },
    },
  });
  context.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'indexedDB', descriptor);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  });

  const entries = Array.from({ length: 8 }, (_, index): SyncLogEntry => ({
    id: `sync-${index}`,
    timestamp: index,
    direction: 'push',
    status: 'success',
    message: `Sync ${index}`,
  }));
  await Promise.all(entries.map((entry) => localVaultDb.appendSyncLog(entry)));

  const saved = await localVaultDb.getSyncLogs();
  assert.deepEqual(
    saved.map((entry) => entry.id).sort(),
    entries.map((entry) => entry.id).sort(),
  );
});
