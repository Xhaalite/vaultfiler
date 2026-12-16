import { GoogleGenAI } from '@google/genai';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import dotenv from 'dotenv';
import express, { type ErrorRequestHandler, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ASSISTANT_SYSTEM_INSTRUCTION, untrustedDocumentText } from './src/services/assistantContext.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = process.env.VAULTFILER_ROOT_DIR
  ? path.resolve(process.env.VAULTFILER_ROOT_DIR)
  : __dirname;
const DIST_DIR = process.env.VAULTFILER_DIST_DIR
  ? path.resolve(process.env.VAULTFILER_DIST_DIR)
  : path.resolve(ROOT_DIR, 'dist');

const DESKTOP_MODE = process.env.VAULTFILER_DESKTOP === '1';
if (!DESKTOP_MODE) {
  dotenv.config({
    path: [path.resolve(ROOT_DIR, '.env.local'), path.resolve(ROOT_DIR, '.env')],
  });
}

const PORT = Number(process.env.PORT || 3000);
const SYNC_ROOT = process.env.VAULTFILER_SYNC_DIR
  ? path.resolve(process.env.VAULTFILER_SYNC_DIR)
  : path.resolve(ROOT_DIR, '.vault-sync');

const SAFE_WORKSPACE_ID = /^[a-zA-Z0-9_-]{8,64}$/;
const SAFE_ITEM_ID = /^[a-zA-Z0-9_-]{4,80}$/;
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const SERVER_READY_PREFIX = 'VAULTFILER_READY:';
const MAX_WORKSPACES = 32;
const MAX_WORKSPACE_RECORDS = 2000;
const MAX_WORKSPACE_TOMBSTONES = 20_000;
const MAX_WORKSPACE_BYTES = 256 * 1024 * 1024;
const MAX_SYNC_BODY_BYTES = 32 * 1024 * 1024;
// Earlier servers added a deletion flag and normalized revision numbers after parsing.
const MAX_SYNC_RECORD_BYTES = MAX_SYNC_BODY_BYTES + 64;
const TOMBSTONE_FIELDS = ['id', 'version', 'updatedAt', 'deleted'];
const ENVELOPE_FIELDS = new Set<PropertyKey>([
  ...TOMBSTONE_FIELDS, 'checksum', 'iv', 'salt', 'metadataCiphertext', 'metadataIv',
  'format', 'metadataSalt', 'ciphertext',
]);
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

type EncryptedSyncEnvelope = {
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
} & ({ format?: undefined; metadataSalt?: undefined } | { format: 2; metadataSalt: string });

function ensureSyncRoot(): void {
  if (!fs.existsSync(SYNC_ROOT)) {
    fs.mkdirSync(SYNC_ROOT, { recursive: true, mode: 0o700 });
  }
}

function isSafeSyncPath(target: string, kind: 'directory' | 'file'): boolean {
  try {
    const stat = fs.lstatSync(target);
    return !stat.isSymbolicLink() && (kind === 'directory'
      ? stat.isDirectory()
      : stat.isFile() && stat.nlink === 1);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return true;
    throw error;
  }
}

function resolveWorkspaceDir(workspaceId: string): string | null {
  if (!SAFE_WORKSPACE_ID.test(workspaceId)) {
    return null;
  }
  const resolved = path.resolve(SYNC_ROOT, workspaceId);
  if (!resolved.startsWith(SYNC_ROOT + path.sep)) {
    return null;
  }
  return isSafeSyncPath(resolved, 'directory') ? resolved : null;
}

function ensureWorkspace(directory: string): boolean {
  if (fs.existsSync(directory)) return true;
  const count = fs.readdirSync(SYNC_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && SAFE_WORKSPACE_ID.test(entry.name)).length;
  if (count >= MAX_WORKSPACES) return false;
  fs.mkdirSync(directory, { mode: 0o700 });
  return true;
}

function workspaceUsage(directory: string, replacing: string) {
  let count = 0;
  let tombstones = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.enc.json') || entry.name === replacing) continue;
    const itemPath = path.join(directory, entry.name);
    const stat = fs.lstatSync(itemPath);
    if (!stat.isFile() || stat.nlink !== 1) continue;
    bytes += stat.size;
    if (stat.size <= 256 && isStoredTombstone(itemPath)) tombstones++;
    else count++;
  }
  return { count, tombstones, bytes };
}

function isStoredTombstone(itemPath: string): boolean {
  try {
    return readSyncRecord(itemPath)?.record.deleted === true;
  } catch {
    return false;
  }
}

function resolveItemPath(workspaceId: string, itemId: string): string | null {
  const workspaceDir = resolveWorkspaceDir(workspaceId);
  if (!workspaceDir || !SAFE_ITEM_ID.test(itemId)) {
    return null;
  }
  const resolved = path.resolve(workspaceDir, `${itemId}.enc.json`);
  if (!resolved.startsWith(workspaceDir + path.sep)) {
    return null;
  }
  return isSafeSyncPath(resolved, 'file') ? resolved : null;
}

type StoredSyncRecord = EncryptedSyncEnvelope | {
  id: string;
  version: number;
  updatedAt: number;
  deleted: true;
};

function syncRecordTag(raw: string): string {
  return `"${createHash('sha256').update(raw).digest('hex')}"`;
}

function readSyncRecord(itemPath: string): { record: StoredSyncRecord; tag: string; byteLength: number } | null {
  let fd: number;
  try {
    fd = fs.openSync(itemPath, fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = fs.fstatSync(fd);
    const current = fs.lstatSync(itemPath);
    if (!stat.isFile() || stat.nlink !== 1 || !current.isFile() ||
        stat.dev !== current.dev || stat.ino !== current.ino || stat.size > MAX_SYNC_RECORD_BYTES) {
      throw new Error('Invalid stored sync record.');
    }
    const data = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const count = fs.readSync(fd, data, offset, data.length - offset, offset);
      if (count === 0) break;
      offset += count;
    }
    if (offset !== stat.size) throw new Error('Stored sync record changed during read.');
    const raw = data.toString('utf8', 0, offset);
    const itemId = path.basename(itemPath, '.enc.json');
    const record = parseSyncRecord(JSON.parse(raw), itemId);
    if (!record) throw new Error('Invalid stored sync record.');
    return { record, tag: syncRecordTag(raw), byteLength: offset };
  } finally {
    fs.closeSync(fd);
  }
}

function parseBase64(value: unknown, minBytes: number, maxBytes = minBytes): string | null {
  if (typeof value !== 'string' || value.length % 4 !== 0 ||
      value.length < 4 * Math.ceil(minBytes / 3) || value.length > 4 * Math.ceil(maxBytes / 3)) return null;

  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const end = value.length - padding;
  const bytes = value.length / 4 * 3 - padding;
  if (bytes < minBytes || bytes > maxBytes || /[^A-Za-z0-9+/]/.test(value.slice(0, end))) return null;

  // Canonical Base64 has zero unused bits in its final sextet.
  const last = BASE64_ALPHABET.indexOf(value.charAt(end - 1));
  if ((padding === 2 && (last & 15) !== 0) || (padding === 1 && (last & 3) !== 0)) return null;
  return value;
}

function parseSyncRecord(value: unknown, itemId: string): StoredSyncRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !SAFE_ITEM_ID.test(itemId)) return null;

  // Read only own data properties from the parsed JSON.
  const read = (field: string): unknown => {
    const descriptor = Object.getOwnPropertyDescriptor(value, field);
    return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
  };
  const version = read('version');
  const updatedAt = read('updatedAt');
  const deleted = read('deleted');
  if (read('id') !== itemId ||
      typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1 ||
      typeof updatedAt !== 'number' || !Number.isSafeInteger(updatedAt) || updatedAt < 0) return null;

  const revision = { id: itemId, version, updatedAt };
  const fields = Reflect.ownKeys(value);
  if (deleted === true && fields.length === TOMBSTONE_FIELDS.length &&
      TOMBSTONE_FIELDS.every((field) => Object.hasOwn(value, field))) {
    return { ...revision, deleted };
  }
  if (!fields.every((field) => ENVELOPE_FIELDS.has(field)) ||
      (Object.hasOwn(value, 'deleted') && typeof deleted !== 'boolean')) return null;

  const checksum = read('checksum');
  const iv = parseBase64(read('iv'), 12);
  const salt = parseBase64(read('salt'), 16);
  const metadataIv = parseBase64(read('metadataIv'), 12);
  // GCM ciphertext includes a 16-byte authentication tag, even for empty plaintext.
  const metadataCiphertext = parseBase64(read('metadataCiphertext'), 16, MAX_SYNC_BODY_BYTES);
  const ciphertext = parseBase64(read('ciphertext'), 16, MAX_SYNC_BODY_BYTES);
  if (typeof checksum !== 'string' || checksum.length !== 64 || /[^a-f0-9]/.test(checksum) ||
      !iv || !salt || !metadataIv || !metadataCiphertext ||
      (Object.hasOwn(value, 'ciphertext') && !ciphertext)) return null;

  const envelope = {
    ...revision, checksum, iv, salt, metadataIv, metadataCiphertext,
    ...(typeof deleted === 'boolean' ? { deleted } : {}),
    ...(ciphertext ? { ciphertext } : {}),
  };
  const format = read('format');
  if (!Object.hasOwn(value, 'format') && !Object.hasOwn(value, 'metadataSalt')) return envelope;
  if (format !== 2) return null;
  const metadataSalt = parseBase64(read('metadataSalt'), 16);
  return metadataSalt ? { ...envelope, format, metadataSalt } : null;
}

function checkSyncCondition(req: Request, res: Response, current: ReturnType<typeof readSyncRecord>): boolean {
  const match = req.get('If-Match');
  const create = req.get('If-None-Match');
  if ((match && create) || (!match && create !== '*')) {
    res.status(428).json({ error: 'Refresh the sync manifest before writing.' });
    return false;
  }
  if (current ? match !== current.tag : create !== '*') {
    res.status(412).json({ error: 'The stored sync revision changed.' });
    return false;
  }
  return true;
}

function writeSyncRecord(itemPath: string, serialized: string): void {
  const tempPath = `${itemPath}.${randomBytes(12).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tempPath, serialized, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    fs.renameSync(tempPath, itemPath);
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
}

function getGeminiFailure(error: unknown): {
  upstreamStatus?: number;
  responseStatus: number;
  message: string;
} {
  let upstreamStatus: number | undefined;
  if (error && typeof error === 'object') {
    const errorRecord = error as { status?: unknown; statusCode?: unknown };
    const status = errorRecord.status ?? errorRecord.statusCode;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 100 && status <= 599) {
      upstreamStatus = status;
    }
  }

  if (upstreamStatus === 429) {
    return {
      upstreamStatus,
      responseStatus: 429,
      message: 'Gemini quota or rate limit reached. Check your Google AI Studio quota or try again later.',
    };
  }
  if (upstreamStatus === 400 || upstreamStatus === 401 || upstreamStatus === 403) {
    return {
      upstreamStatus,
      responseStatus: 502,
      message: `Google rejected the request (HTTP ${upstreamStatus}). Check that the API key is active and the selected Gemini model is available to your account.`,
    };
  }
  if (upstreamStatus && upstreamStatus >= 500) {
    return {
      upstreamStatus,
      responseStatus: 502,
      message: `Google Gemini is temporarily unavailable (HTTP ${upstreamStatus}). Try again later.`,
    };
  }
  if (upstreamStatus) {
    return {
      upstreamStatus,
      responseStatus: 502,
      message: `Gemini request failed (HTTP ${upstreamStatus}). Check your API settings and try again.`,
    };
  }
  return {
    responseStatus: 502,
    message: 'Unable to reach Google Gemini. Check your internet connection and try again.',
  };
}

async function startServer(): Promise<void> {
  ensureSyncRoot();
  if (!isSafeSyncPath(SYNC_ROOT, 'directory')) throw new Error('Invalid sync storage root.');

  const app = express();
  app.disable('x-powered-by');
  const isDevelopment = process.env.NODE_ENV !== 'production';

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    const scriptSrc = isDevelopment
      ? "'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'"
      : "'self' 'wasm-unsafe-eval'";
    const connectSrc = isDevelopment
      ? "'self' ws://127.0.0.1:* ws://localhost:*"
      : "'self'";
    res.setHeader(
      'Content-Security-Policy',
      `default-src 'self'; script-src ${scriptSrc}; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src ${connectSrc} blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`,
    );
    next();
  });

  const apiToken = process.env.VAULTFILER_API_TOKEN;
  const desktop = DESKTOP_MODE;
  function acceptsToken(value: string | undefined): boolean {
    if (!apiToken || apiToken.length < 32 || !value) return false;
    const expected = Buffer.from(apiToken);
    const supplied = Buffer.from(value);
    return expected.length === supplied.length && timingSafeEqual(expected, supplied);
  }

  // A fixed loopback Host prevents a rebinding hostname from becoming an app origin.
  app.use((req, res, next) => {
    if (!/^127\.0\.0\.1(?::[0-9]+)?$/.test(req.headers.host || '')) {
      res.sendStatus(403);
      return;
    }
    if (req.path === '/api/sync/health') {
      next();
      return;
    }
    if (!desktop && apiToken) {
      const header = req.get('authorization') || '';
      const basic = header.startsWith('Basic ')
        ? Buffer.from(header.slice(6), 'base64').toString('utf8')
        : '';
      if (basic.startsWith('vaultfiler:') && acceptsToken(basic.slice(11))) {
        const origin = req.get('origin');
        if (origin && origin !== `http://${req.headers.host}`) {
          res.sendStatus(403);
          return;
        }
        next();
        return;
      }
      res.setHeader('WWW-Authenticate', 'Basic realm="VaultFiler"');
      res.sendStatus(401);
      return;
    }
    const origin = req.get('origin');
    if (origin && origin !== `http://${req.headers.host}`) {
      res.sendStatus(403);
      return;
    }
    if (!req.path.toLowerCase().startsWith('/api/')) {
      next();
      return;
    }
    if (!desktop || !acceptsToken(req.get('x-vaultfiler-token'))) {
      res.sendStatus(401);
      return;
    }
    next();
  });
  app.use('/api/sync', express.json({ limit: MAX_SYNC_BODY_BYTES }));
  app.use('/api/ai', express.json({ limit: '64kb' }));

  // Zero-knowledge sync health endpoint
  app.get('/api/sync/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      mode: 'zero-knowledge-e2ee',
      timestamp: Date.now(),
    });
  });

  // Verify/initialize workspace sync target
  app.post('/api/sync/:workspaceId/test', (req: Request, res: Response) => {
    const workspaceId = String(req.params.workspaceId || '');
    const workspaceDir = resolveWorkspaceDir(workspaceId);
    if (!workspaceDir) {
      res.status(400).json({
        error:
          'Workspace ID must be 8-64 alphanumeric, dash, or underscore characters.',
      });
      return;
    }
    if (!ensureWorkspace(workspaceDir)) {
      res.status(507).json({ error: 'Sync workspace limit reached.' });
      return;
    }
    const entries = fs.readdirSync(workspaceDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.enc.json'));
    res.json({
      ok: true,
      workspaceId,
      encryptedRecordCount: entries.length,
    });
  });

  // Return manifest of encrypted envelopes (never plaintext)
  app.get('/api/sync/:workspaceId/manifest', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-VaultFiler-Sync-Protocol', '2');
    const workspaceId = String(req.params.workspaceId || '');
    const workspaceDir = resolveWorkspaceDir(workspaceId);
    if (!workspaceDir) {
      res.status(400).json({ error: 'Invalid workspace identifier.' });
      return;
    }
    if (!fs.existsSync(workspaceDir)) {
      res.json({ workspaceId, items: [] });
      return;
    }

    const files = fs.readdirSync(workspaceDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.enc.json'))
      .map((entry) => entry.name);
    const items: Array<{
      format?: 2;
      id: string;
      version: number;
      updatedAt: number;
      checksum?: string;
      mutationTag: string;
      deleted?: boolean;
      byteLength: number;
    }> = [];

    for (const file of files) {
      const fullPath = path.resolve(workspaceDir, file);
      if (!fullPath.startsWith(workspaceDir + path.sep) || !isSafeSyncPath(fullPath, 'file')) continue;
      try {
        const stored = readSyncRecord(fullPath);
        if (!stored) continue;
        const { record: parsed, tag, byteLength } = stored;
        items.push({
          ...('format' in parsed && parsed.format === 2 ? { format: 2 as const } : {}),
          id: parsed.id,
          version: parsed.version,
          updatedAt: parsed.updatedAt,
          ...('checksum' in parsed ? { checksum: parsed.checksum } : {}),
          mutationTag: tag,
          deleted: Boolean(parsed.deleted),
          byteLength,
        });
      } catch {
        // Skip unreadable/corrupt sync envelope
      }
    }

    res.json({ workspaceId, items });
  });

  // Fetch single encrypted envelope
  app.get(
    '/api/sync/:workspaceId/items/:itemId',
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.workspaceId || '');
      const itemId = String(req.params.itemId || '');
      const itemPath = resolveItemPath(workspaceId, itemId);
      if (!itemPath) {
        res
          .status(400)
          .json({ error: 'Invalid workspace or item identifier.' });
        return;
      }
      if (!fs.existsSync(itemPath)) {
        res.status(404).json({ error: 'Encrypted record not found.' });
        return;
      }
      try {
        const current = readSyncRecord(itemPath);
        res.setHeader('Cache-Control', 'no-store');
        if (!current || current.record.deleted) {
          res.status(404).json({ error: 'Encrypted record not found.' });
          return;
        }
        res.json(current.record);
      } catch {
        res.status(500).json({ error: 'Unable to read encrypted record.' });
      }
    },
  );

  // Upload or update single encrypted envelope
  app.put(
    '/api/sync/:workspaceId/items/:itemId',
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.workspaceId || '');
      const itemId = String(req.params.itemId || '');
      const workspaceDir = resolveWorkspaceDir(workspaceId);
      const itemPath = resolveItemPath(workspaceId, itemId);

      if (!workspaceDir || !itemPath) {
        res
          .status(400)
          .json({ error: 'Invalid workspace or item identifier.' });
        return;
      }

      const envelope = parseSyncRecord(req.body, itemId);
      if (!envelope || !('checksum' in envelope)) {
        res.status(400).json({ error: 'Malformed encrypted sync envelope.' });
        return;
      }

      const current = readSyncRecord(itemPath);
      if (!checkSyncCondition(req, res, current)) return;
      if (envelope.format !== 2 || envelope.deleted) {
        res.status(409).json({ error: 'Use an updated client to write sync records.' });
        return;
      }
      if (current) {
        const stored = current.record;
        const newer = envelope.updatedAt > stored.updatedAt ||
          (envelope.updatedAt === stored.updatedAt && envelope.version > stored.version);
        const rewrap = 'checksum' in stored && stored.format === undefined &&
          envelope.updatedAt === stored.updatedAt && envelope.version === stored.version;
        if (stored.deleted || (!newer && !rewrap)) {
          res.status(409).json({ error: 'The stored sync revision cannot be replaced.' });
          return;
        }
      }
      if (!ensureWorkspace(workspaceDir)) {
        res.status(507).json({ error: 'Sync workspace limit reached.' });
        return;
      }

      const payload = { ...envelope, deleted: false };
      const serialized = JSON.stringify(payload);
      const byteLength = Buffer.byteLength(serialized);
      if (byteLength > MAX_SYNC_RECORD_BYTES) {
        res.status(413).json({ error: 'Encrypted sync record exceeds the size limit.' });
        return;
      }
      const usage = workspaceUsage(workspaceDir, path.basename(itemPath));
      if (usage.count >= MAX_WORKSPACE_RECORDS ||
          usage.bytes + byteLength > MAX_WORKSPACE_BYTES) {
        res.status(507).json({ error: 'Sync workspace storage limit reached.' });
        return;
      }
      writeSyncRecord(itemPath, serialized);
      res.json({
        ok: true,
        id: payload.id,
        version: payload.version,
        updatedAt: payload.updatedAt,
      });
    },
  );

  // Delete single encrypted envelope
  app.delete(
    '/api/sync/:workspaceId/items/:itemId',
    (req: Request, res: Response) => {
      const workspaceId = String(req.params.workspaceId || '');
      const itemId = String(req.params.itemId || '');
      const itemPath = resolveItemPath(workspaceId, itemId);
      if (!itemPath) {
        res
          .status(400)
          .json({ error: 'Invalid workspace or item identifier.' });
        return;
      }
      const current = readSyncRecord(itemPath);
      if (!checkSyncCondition(req, res, current)) return;
      if (!current?.record.deleted) {
        const workspaceDir = path.dirname(itemPath);
        if (!ensureWorkspace(workspaceDir)) {
          res.status(507).json({ error: 'Sync workspace limit reached.' });
          return;
        }
        const tombstone = JSON.stringify({
          id: itemId,
          version: current?.record.version ?? 1,
          updatedAt: current?.record.updatedAt ?? Date.now(),
          deleted: true,
        } satisfies StoredSyncRecord);
        const usage = workspaceUsage(workspaceDir, path.basename(itemPath));
        if (usage.tombstones >= MAX_WORKSPACE_TOMBSTONES ||
            usage.bytes + Buffer.byteLength(tombstone) > MAX_WORKSPACE_BYTES) {
          res.status(507).json({ error: 'Sync workspace deletion history limit reached.' });
          return;
        }
        writeSyncRecord(itemPath, tombstone);
      }
      res.json({ ok: true, id: itemId });
    },
  );

  let desktopGeminiKey: string | undefined;
  if (desktop) {
    const port = (process as NodeJS.Process & { parentPort?: Electron.ParentPort }).parentPort;
    const updateCredential = (value: unknown) => {
      if (!value || typeof value !== 'object' || !('type' in value) ||
          value.type !== 'gemini-credential' || !('key' in value) ||
          (value.key !== null && typeof value.key !== 'string')) return;
      desktopGeminiKey = value.key ?? undefined;
      if (port && 'requestId' in value && typeof value.requestId === 'string') {
        port.postMessage({ type: 'gemini-credential-updated', requestId: value.requestId });
      }
    };
    if (port) port.on('message', (event) => updateCredential(event.data));
    else if (process.send) process.on('message', updateCredential);
  }
  const getGeminiKey = () => desktop ? desktopGeminiKey : process.env.GEMINI_API_KEY;
  let activeChats = 0;
  let chatRequests = 0;
  let chatWindowStarted = Date.now();
  app.get('/api/ai/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ configured: Boolean(getGeminiKey()) });
  });

  // Server-side Gemini AI Assistant endpoint (SSE streaming)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const body = req.body as {
      messages?: Array<{ role?: unknown; text?: unknown }>;
      workspaceContext?: { name?: unknown; excerpt?: unknown };
    };
    const apiKey = getGeminiKey();
    if (!apiKey) {
    res.status(503).json({
      error: 'Gemini API key is not configured. Add your key in Settings > Secrets.',
    });
    return;
    }

    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Messages array is required.' });
      return;
    }

    const sanitizedMessages = body.messages
      .slice(-20)
      .filter(
        (m): m is { role: 'user' | 'model'; text: string } =>
          Boolean(m) &&
          (m.role === 'user' || m.role === 'model') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0,
      )
      .map((m) => ({
        role: m.role,
        parts: [{ text: m.text.slice(0, 8000) }],
      }));

    if (sanitizedMessages.length === 0) {
      res
        .status(400)
        .json({ error: 'At least one valid message is required.' });
      return;
    }

    const documentText = untrustedDocumentText(body.workspaceContext);
    if (documentText) {
      sanitizedMessages.push({ role: 'user', parts: [{ text: documentText }] });
    }

    if (Date.now() - chatWindowStarted >= 60_000) {
      chatWindowStarted = Date.now();
      chatRequests = 0;
    }
    if (activeChats >= 2 || chatRequests >= 20) {
      res.status(429).json({ error: 'VaultFiler chat request limit reached.' });
      return;
    }
    activeChats++;
    chatRequests++;
    const upstream = new AbortController();
    res.once('close', () => upstream.abort());
    try {
      const ai = new GoogleGenAI({ apiKey });

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

        const stream = await ai.models.generateContentStream({
          model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
        contents: sanitizedMessages,
        config: {
          systemInstruction: ASSISTANT_SYSTEM_INSTRUCTION,
          abortSignal: upstream.signal,
        },
      });

      for await (const chunk of stream) {
        if (chunk.text) {
          res.write(`data: ${JSON.stringify({ text: chunk.text })}\n\n`);
        }
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const failure = getGeminiFailure(err);
      console.error(
        `[ai] Gemini request failed${failure.upstreamStatus ? ` (HTTP ${failure.upstreamStatus})` : ''}.`,
      );
      if (!res.headersSent) {
        res.status(failure.responseStatus).json({ error: failure.message });
      } else {
        res.write(`data: ${JSON.stringify({ error: failure.message })}\n\n`);
        res.end();
      }
    } finally {
      activeChats--;
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(DIST_DIR));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(DIST_DIR, 'index.html'));
    });
  }

  const handleRequestError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }
    const status = error?.status;
    if (typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500) {
      res.status(status).json({ error: 'Invalid request.' });
      return;
    }
    res.status(500).json({ error: 'Unable to process the request.' });
  };
  app.use(handleRequestError);

  const server = app.listen(PORT, '127.0.0.1', () => {
    const address = server.address();
    if (!address || typeof address === 'string') {
      console.error('VaultFiler server did not report a TCP port.');
      return;
    }
    console.log(`${SERVER_READY_PREFIX}${address.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VaultFiler server:', err);
  process.exit(1);
});
