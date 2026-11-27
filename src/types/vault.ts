export type FileCategory = 'document' | 'image' | 'spreadsheet' | 'code' | 'archive' | 'other';

export type EncryptionStatus = 'plaintext' | 'encrypted';

export type SyncState = 'local-only' | 'pending-push' | 'synced' | 'conflict';

export interface VaultFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: number;
  updatedAt: number;
  customIcon?: string;
  customIconColor?: string;
}

export interface CryptoMetadata {
  algorithm: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  iv: string; // base64
  salt: string; // base64
  encryptedAt: number;
}

export interface VaultFile {
  id: string;
  name: string;
  folderId: string | null; // null = root
  mimeType: string;
  extension: string;
  category: FileCategory;
  size: number; // plaintext byte size
  createdAt: number;
  updatedAt: number;
  tags: string[];
  starred: boolean;
  sha256: string;
  encryptionStatus: EncryptionStatus;
  cryptoMeta?: CryptoMetadata;
  ocrText?: string;
  ocrIndexedAt?: number;
  ocrConfidence?: number;
  textExcerpt?: string;
  customIcon?: string;
  customIconColor?: string;
  syncState: SyncState;
  syncVersion: number;
  lastSyncedAt?: number;
}

export interface VaultBlobRecord {
  id: string; // matches VaultFile.id
  data: ArrayBuffer; // plaintext bytes if plaintext, ciphertext bytes if encrypted
}

export interface VaultCanary {
  salt: string;
  iv: string;
  ciphertext: string;
  iterations: number;
  updatedAt: number;
}

export type ThemeMode = 'light' | 'dark' | 'system';
export type AccentPalette = 'cobalt' | 'emerald' | 'indigo' | 'amber';
export type TableDensity = 'compact' | 'comfortable';
export type ExplorerViewMode = 'table' | 'grid';

export interface UISettings {
  theme: ThemeMode;
  accent: AccentPalette;
  density: TableDensity;
  defaultView: ExplorerViewMode;
  showChecksums: boolean;
  sidebarOpen: boolean;
}

export interface SyncConfig {
  enabled: boolean;
  provider: 'vaultfiler-cloud' | 'webdav-custom';
  workspaceId: string;
  endpointUrl: string;
  autoSyncOnChanges: boolean;
  lastSyncAt: number | null;
}

export interface SyncQueueItem {
  id: string;
  action: 'upsert' | 'delete';
  queuedAt: number;
}

export interface SyncLogEntry {
  id: string;
  timestamp: number;
  direction: 'push' | 'pull' | 'verify';
  status: 'success' | 'error' | 'skipped';
  message: string;
}

export interface EncryptedSyncEnvelope {
  id: string;
  version: number;
  updatedAt: number;
  deleted?: boolean;
  checksum: string;
  iv: string;
  salt: string;
  metadataCiphertext: string;
  metadataIv: string;
  ciphertext?: string;
}

export type SortField = 'name' | 'type' | 'date' | 'size' | 'tags';
export type SortDirection = 'asc' | 'desc';

export type ActiveTab = 'explorer' | 'search-ocr' | 'batch' | 'reports' | 'cloud-security';

export interface ReportColumnsConfig {
  name: boolean;
  folder: boolean;
  type: boolean;
  size: boolean;
  updatedAt: boolean;
  tags: boolean;
  encryptionStatus: boolean;
  sha256: boolean;
  ocrExcerpt: boolean;
}

export interface ElectronAPI {
  getSystemInfo: () => Promise<{
    platform: string;
    arch: string;
    electronVersion: string;
    hostname: string;
    authorizedBaseDir: string | null;
  }>;
  selectDirectory: () => Promise<string | null>;
  listDirectory: (relativeDir?: string) => Promise<
    Array<{
      name: string;
      isDirectory: boolean;
      size: number;
      modifiedAt: number;
    }>
  >;
  readFile: (relativePath: string) => Promise<Uint8Array>;
  writeFile: (relativePath: string, data: Uint8Array) => Promise<boolean>;
  deleteFile: (relativePath: string) => Promise<boolean>;
  getGeminiApiKey: () => Promise<string | null>;
  saveGeminiApiKey: (apiKey: string) => Promise<void>;
  clearGeminiApiKey: () => Promise<void>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
    showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle>;
  }
}
