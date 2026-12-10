import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Copy,
  KeyRound,
  Laptop,
  Lock,
  RefreshCw,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { SyncConfig, SyncLogEntry } from '../types/vault';
import {
  fetchRemoteManifest,
  runTwoWayEncryptedSync,
  testSyncConnection,
} from '../services/cloudSyncService';
import { detectRuntimeCapabilities } from '../services/runtimeBridge';
import { migrateLegacyFiles } from '../services/encryptionMigration';
import { formatBytes, formatDate } from '../services/seedWorkspace';

interface SecurityCloudViewProps {
  passphrase: string | null;
  unlockSignal: AbortSignal;
  hasCanary: boolean;
  onOpenLockModal: () => void;
  onLockVault: () => void;
  onEncryptionMigrated: () => Promise<void>;
  syncConfig: SyncConfig;
  onSaveSyncConfig: (config: SyncConfig) => Promise<void>;
  syncLogs: SyncLogEntry[];
  onSyncCompleted: (logs: SyncLogEntry[]) => Promise<void>;
  pendingSyncCount: number;
  onNotify: (msg: string, tone?: 'info' | 'error') => void;
}

export const SecurityCloudView: React.FC<SecurityCloudViewProps> = ({
  passphrase,
  unlockSignal,
  hasCanary,
  onOpenLockModal,
  onLockVault,
  onEncryptionMigrated,
  syncConfig,
  onSaveSyncConfig,
  syncLogs,
  onSyncCompleted,
  pendingSyncCount,
  onNotify,
}) => {
  const [draftConfig, setDraftConfig] = useState<SyncConfig>(syncConfig);
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [migrationFailures, setMigrationFailures] = useState<string[]>([]);
  const migration = useRef<AbortController | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [unscopedDeletes, setUnscopedDeletes] = useState<string[]>([]);
  const [remoteManifest, setRemoteManifest] = useState<
    Array<{ id: string; updatedAt: number; checksum?: string; byteLength: number; deleted?: boolean }>
  >([]);

  const runtime = detectRuntimeCapabilities();

  useEffect(() => {
    setDraftConfig(syncConfig);
  }, [syncConfig]);

  useEffect(() => () => migration.current?.abort(), [passphrase]);

  const handleEncryptionMigration = async () => {
    if (!passphrase || migration.current) return;
    const controller = new AbortController();
    migration.current = controller;
    setMigrating(true);
    setMigrationFailures([]);
    try {
      const signal = AbortSignal.any([controller.signal, unlockSignal]);
      const { upgraded, failed } = await migrateLegacyFiles(passphrase, signal);
      if (signal.aborted) return;
      await onEncryptionMigrated();
      if (signal.aborted) return;
      setMigrationFailures(failed);
      onNotify(upgraded || failed.length
        ? `Upgraded ${upgraded} local files. ${failed.length} could not be upgraded.`
        : 'No legacy local file encryption to upgrade.', failed.length ? 'error' : 'info');
    } catch {
      if (!controller.signal.aborted && !unlockSignal.aborted) onNotify('Unable to complete the local encryption upgrade.', 'error');
    } finally {
      migration.current = null;
      setMigrating(false);
    }
  };

  const generateWorkspaceId = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    const next = `vf_ws_${hex}`;
    setDraftConfig((prev) => ({ ...prev, workspaceId: next }));
  };

  const handleCopyWorkspaceId = async () => {
    if (!draftConfig.workspaceId) return;
    await navigator.clipboard.writeText(draftConfig.workspaceId);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 1800);
  };

  const handleToggleSync = async (nextEnabled: boolean) => {
    let nextWorkspaceId = draftConfig.workspaceId.trim();
    if (nextEnabled && !nextWorkspaceId) {
      const bytes = crypto.getRandomValues(new Uint8Array(8));
      nextWorkspaceId =
        'vf_ws_' +
        Array.from(bytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
    }
    const updated: SyncConfig = {
      ...draftConfig,
      enabled: nextEnabled,
      workspaceId: nextWorkspaceId,
    };
    setDraftConfig(updated);
    await onSaveSyncConfig(updated);
    onNotify(nextEnabled ? 'Optional cloud sync enabled.' : 'Cloud sync disabled. Running 100% local-first.');
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSyncConfig(draftConfig);
    onNotify('Sync configuration saved locally.');
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await onSaveSyncConfig(draftConfig);
      const result = await testSyncConnection(draftConfig);
      if (!result.ok) {
        onNotify(result.error || 'Connection test failed.', 'error');
      } else {
        onNotify(`Connected. Remote encrypted records: ${result.encryptedRecordCount ?? 0}`);
        const manifest = await fetchRemoteManifest(draftConfig);
        setRemoteManifest(manifest);
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSyncNow = async () => {
    if (!passphrase) {
      onOpenLockModal();
      onNotify('Unlock your master passphrase before syncing encrypted envelopes.', 'error');
      return;
    }
    setSyncing(true);
    try {
      await onSaveSyncConfig(draftConfig);
      const res = await runTwoWayEncryptedSync(draftConfig, passphrase, unlockSignal);
      unlockSignal.throwIfAborted();
      await onSyncCompleted(res.logs);
      setUnscopedDeletes(res.legacyDeletes);
      const manifest = await fetchRemoteManifest(draftConfig);
      setRemoteManifest(manifest);
      if (res.conflicts || res.legacyDeletes.length) {
        onNotify(`Sync needs review. ${res.conflicts} conflicts and ${res.legacyDeletes.length} unscoped deletions.`, 'error');
      } else {
        onNotify(`Encrypted sync complete. ${res.pushed} pushed, ${res.pulled} pulled, ${res.migrated} upgraded.`);
      }
    } catch (err) {
      if (!unlockSignal.aborted) onNotify(err instanceof Error ? err.message : 'Sync failed.', 'error');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="min-h-0 flex-1 min-w-0 overflow-y-auto bg-slate-50 dark:bg-slate-950 p-3 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Security &amp; Optional Cloud Synchronization
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            VaultFiler operates local-first by default. Cloud sync is strictly optional and transmits only client-side AES-256-GCM encrypted envelopes.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* End-to-End Encryption Vault Control */}
          <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Zero-Knowledge Vault Key
                </h2>
              </div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {passphrase ? 'Unlocked in Memory' : hasCanary ? 'Locked' : 'Unconfigured'}
              </span>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2 border-y border-slate-100 dark:border-slate-800 py-3">
              <div className="flex justify-between">
                <span>Payload Cipher</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">AES-256-GCM (96-bit IV)</span>
              </div>
              <div className="flex justify-between">
                <span>Key Derivation</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">PBKDF2-SHA256 (600,000 new / 310,000 legacy)</span>
              </div>
              <div className="flex justify-between">
                <span>Passphrase Storage</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">Never persisted (RAM only)</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {passphrase ? (
                <>
                  <button
                    type="button"
                    onClick={onLockVault}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Lock Vault Key</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenLockModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Switch / Rotate Passphrase</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={onOpenLockModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>{hasCanary ? 'Unlock Master Passphrase' : 'Initialize Master Passphrase'}</span>
                </button>
              )}
            </div>
            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <button
                type="button"
                disabled={!passphrase || migrating}
                onClick={handleEncryptionMigration}
                className="px-3.5 py-2 font-medium rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-50"
              >
                {migrating ? 'Upgrading legacy files…' : 'Upgrade legacy local encryption'}
              </button>
              <p>Unlock the vault to upgrade older files on this device using your current passphrase.</p>
              {migrationFailures.length > 0 && (
                <p role="status">Could not upgrade: {migrationFailures.join(', ')}. You can retry the upgrade.</p>
              )}
            </div>
          </section>

          {/* Runtime & Electron Desktop Bridge */}
          <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-4">
            <div className="flex items-center gap-2.5">
              <Laptop className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Desktop &amp; Offline Runtime
              </h2>
            </div>

            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2 border-y border-slate-100 dark:border-slate-800 py-3">
              <div className="flex justify-between gap-2">
                <span>Active Environment</span>
                <span className="font-mono text-slate-900 dark:text-slate-100 text-right">
                  {runtime.platformLabel}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Electron IPC Isolation</span>
                <span className="font-mono text-slate-900 dark:text-slate-100">
                  contextIsolation + sandbox
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Queued Offline Mutations</span>
                <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {pendingSyncCount}
                </span>
              </div>
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400">
              All file Explorer, OCR indexing, AES-256-GCM encryption, batch processing, and XLSX/PDF exports execute locally offline in IndexedDB or Electron IPC.
            </p>
          </section>
        </div>

        {/* Optional Cloud Sync Settings */}
        <section className="p-5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              {draftConfig.enabled ? (
                <Cloud className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              ) : (
                <CloudOff className="w-5 h-5 text-slate-400" />
              )}
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Optional Encrypted Cloud Sync
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enable to synchronize end-to-end encrypted file envelopes across devices sharing the same Workspace ID and Master Passphrase.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleToggleSync(!draftConfig.enabled)}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                draftConfig.enabled
                  ? 'bg-blue-600 text-white hover:bg-blue-700'
                  : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              {draftConfig.enabled ? 'Cloud Sync: Enabled' : 'Cloud Sync: Disabled (Local-First)'}
            </button>
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Sync Workspace Pairing ID
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={draftConfig.workspaceId}
                    onChange={(e) =>
                      setDraftConfig({ ...draftConfig, workspaceId: e.target.value })
                    }
                    placeholder="vf_ws_..."
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={generateWorkspaceId}
                    className="px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Generate
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyWorkspaceId}
                    title="Copy Workspace ID"
                    className="px-2.5 py-2 text-xs rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    {copiedId ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                  Zero-Knowledge Sync Endpoint
                </label>
                <input
                  type="text"
                  value={draftConfig.endpointUrl}
                  onChange={(e) =>
                    setDraftConfig({ ...draftConfig, endpointUrl: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs font-mono rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Save Settings
                </button>
                <button
                  type="button"
                  disabled={testing || !draftConfig.workspaceId}
                  onClick={handleTest}
                  className="px-3.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                >
                  {testing ? 'Testing...' : 'Verify Remote Manifest'}
                </button>
                <button
                  type="button"
                  disabled={syncing || !draftConfig.enabled}
                  onClick={handleSyncNow}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 disabled:opacity-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Syncing Envelopes...' : 'Sync Encrypted Vault Now'}</span>
                </button>
              </div>

              {syncConfig.lastSyncAt && (
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Last synced: {formatDate(syncConfig.lastSyncAt)}
                </span>
              )}
            </div>
          </form>

          {unscopedDeletes.length > 0 && (
            <details className="text-xs text-slate-600 dark:text-slate-300">
              <summary className="cursor-pointer">Pending deletions with no recorded destination</summary>
              <ul className="max-h-28 overflow-y-auto list-disc pl-5 pt-2 font-mono">
                {unscopedDeletes.map((id) => <li key={id}>{id}</li>)}
              </ul>
            </details>
          )}

          {/* Remote Encrypted Envelope Inspector */}
          {remoteManifest.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Remote server manifest ({remoteManifest.length} records)
              </div>
              <div className="max-h-44 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-md divide-y divide-slate-100 dark:divide-slate-800 text-xs font-mono">
                {remoteManifest.map((item) => (
                  <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-300">{item.id}.enc.json</span>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                      {item.deleted ? 'Deleted' : `${formatBytes(item.byteLength)} · SHA-256 ${item.checksum?.slice(0, 10) ?? 'unknown'}`}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sync Activity Log */}
          {syncLogs.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-2">
                Recent Sync Activity
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto text-xs">
                {syncLogs.slice(0, 6).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-3 text-slate-600 dark:text-slate-400"
                  >
                    <span className="truncate">{log.message}</span>
                    <span className="font-mono tabular-nums shrink-0 text-[11px]">
                      {formatDate(log.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
