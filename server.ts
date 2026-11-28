import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = process.env.VAULTFILER_ROOT_DIR
  ? path.resolve(process.env.VAULTFILER_ROOT_DIR)
  : __dirname;
const DIST_DIR = process.env.VAULTFILER_DIST_DIR
  ? path.resolve(process.env.VAULTFILER_DIST_DIR)
  : path.resolve(ROOT_DIR, 'dist');

dotenv.config({
  path: [path.resolve(ROOT_DIR, '.env.local'), path.resolve(ROOT_DIR, '.env')],
});

const PORT = Number(process.env.PORT || 3000);
const SYNC_ROOT = process.env.VAULTFILER_SYNC_DIR
  ? path.resolve(process.env.VAULTFILER_SYNC_DIR)
  : path.resolve(ROOT_DIR, '.vault-sync');

const SAFE_WORKSPACE_ID = /^[a-zA-Z0-9_-]{8,64}$/;
const SAFE_ITEM_ID = /^[a-zA-Z0-9_-]{4,80}$/;
const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const SERVER_READY_PREFIX = 'VAULTFILER_READY:';

interface EncryptedSyncEnvelope {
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

function ensureSyncRoot(): void {
  if (!fs.existsSync(SYNC_ROOT)) {
    fs.mkdirSync(SYNC_ROOT, { recursive: true, mode: 0o700 });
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
  return resolved;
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
  return resolved;
}

function isValidEnvelope(body: unknown): body is EncryptedSyncEnvelope {
  if (!body || typeof body !== 'object') return false;
  const obj = body as Record<string, unknown>;
  const isBase64 = (value: unknown, maxLength: number) =>
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maxLength &&
    /^[A-Za-z0-9+/]*={0,2}$/.test(value);
  return (
    typeof obj.id === 'string' &&
    SAFE_ITEM_ID.test(obj.id) &&
    typeof obj.version === 'number' &&
    Number.isFinite(obj.version) &&
    typeof obj.updatedAt === 'number' &&
    Number.isFinite(obj.updatedAt) &&
    typeof obj.checksum === 'string' &&
    /^[a-f0-9]{64}$/.test(obj.checksum) &&
    isBase64(obj.iv, 128) &&
    isBase64(obj.salt, 128) &&
    isBase64(obj.metadataCiphertext, 32 * 1024 * 1024) &&
    isBase64(obj.metadataIv, 128) &&
    (obj.ciphertext === undefined || isBase64(obj.ciphertext, 32 * 1024 * 1024))
  );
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

  app.use(express.json({ limit: '32mb' }));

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
    if (!fs.existsSync(workspaceDir)) {
      fs.mkdirSync(workspaceDir, { recursive: true, mode: 0o700 });
    }
    const entries = fs
      .readdirSync(workspaceDir)
      .filter((f) => f.endsWith('.enc.json'));
    res.json({
      ok: true,
      workspaceId,
      encryptedRecordCount: entries.length,
    });
  });

  // Return manifest of encrypted envelopes (never plaintext)
  app.get('/api/sync/:workspaceId/manifest', (req: Request, res: Response) => {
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

    const files = fs
      .readdirSync(workspaceDir)
      .filter((f) => f.endsWith('.enc.json'));
    const items: Array<{
      id: string;
      version: number;
      updatedAt: number;
      checksum: string;
      deleted?: boolean;
      byteLength: number;
    }> = [];

    for (const file of files) {
      const fullPath = path.resolve(workspaceDir, file);
      if (!fullPath.startsWith(workspaceDir + path.sep)) continue;
      try {
        const raw = fs.readFileSync(fullPath, 'utf-8');
        const parsed = JSON.parse(raw) as EncryptedSyncEnvelope;
        items.push({
          id: parsed.id,
          version: parsed.version,
          updatedAt: parsed.updatedAt,
          checksum: parsed.checksum,
          deleted: Boolean(parsed.deleted),
          byteLength: Buffer.byteLength(raw, 'utf8'),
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
        const raw = fs.readFileSync(itemPath, 'utf-8');
        res.json(JSON.parse(raw));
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

      if (!isValidEnvelope(req.body) || req.body.id !== itemId) {
        res.status(400).json({ error: 'Malformed encrypted sync envelope.' });
        return;
      }

      if (!fs.existsSync(workspaceDir)) {
        fs.mkdirSync(workspaceDir, { recursive: true, mode: 0o700 });
      }

      const payload: EncryptedSyncEnvelope = {
        id: req.body.id,
        version: req.body.version,
        updatedAt: req.body.updatedAt,
        deleted: Boolean(req.body.deleted),
        checksum: req.body.checksum,
        iv: req.body.iv,
        salt: req.body.salt,
        metadataCiphertext: req.body.metadataCiphertext,
        metadataIv: req.body.metadataIv,
        ...(req.body.ciphertext ? { ciphertext: req.body.ciphertext } : {}),
      };

      const tempPath = `${itemPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify(payload), {
        encoding: 'utf-8',
        mode: 0o600,
      });
      fs.renameSync(tempPath, itemPath);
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
      if (fs.existsSync(itemPath)) {
        fs.unlinkSync(itemPath);
      }
      res.json({ ok: true, id: itemId });
    },
  );

  // Server-side Gemini AI Assistant endpoint (SSE streaming)
  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const body = req.body as {
      apiKey?: unknown;
      messages?: Array<{ role?: unknown; text?: unknown }>;
      workspaceContext?: {
        totalFiles?: unknown;
        encryptedCount?: unknown;
        folders?: unknown;
        files?: unknown;
        focusedFile?: unknown;
      };
    };

    if (
    body?.apiKey !== undefined &&
    (typeof body.apiKey !== 'string' || body.apiKey.trim().length < 20 || body.apiKey.trim().length > 512)
    ) {
    res.status(400).json({ error: 'Gemini API key must be between 20 and 512 characters.' });
    return;
    }
    const apiKey =
    typeof body?.apiKey === 'string' ? body.apiKey.trim() : process.env.GEMINI_API_KEY;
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

    let contextBlock = 'No workspace metadata shared for this turn.';
    if (body.workspaceContext && typeof body.workspaceContext === 'object') {
      const ctx = body.workspaceContext;
      const safeFolders = Array.isArray(ctx.folders)
        ? ctx.folders.slice(0, 40).map((f) => String(f).slice(0, 80))
        : [];
      const safeFiles = Array.isArray(ctx.files)
        ? ctx.files
            .slice(0, 80)
            .map((f) => {
              if (!f || typeof f !== 'object') return null;
              const rec = f as Record<string, unknown>;
              return {
                name: String(rec.name || '').slice(0, 120),
                folder: String(rec.folder || 'Root').slice(0, 80),
                category: String(rec.category || '').slice(0, 24),
                sizeBytes: typeof rec.size === 'number' ? rec.size : 0,
                tags: Array.isArray(rec.tags)
                  ? rec.tags.slice(0, 10).map((t) => String(t).slice(0, 40))
                  : [],
                encrypted: Boolean(rec.encrypted),
                excerpt:
                  !rec.encrypted && typeof rec.excerpt === 'string'
                    ? rec.excerpt.slice(0, 600)
                    : undefined,
              };
            })
            .filter(Boolean)
        : [];

      const safeFocused =
        ctx.focusedFile && typeof ctx.focusedFile === 'object'
          ? (() => {
              const f = ctx.focusedFile as Record<string, unknown>;
              const encrypted = Boolean(f.encrypted);
              return {
                name: String(f.name || '').slice(0, 120),
                category: String(f.category || '').slice(0, 24),
                tags: Array.isArray(f.tags)
                  ? f.tags.slice(0, 10).map((t) => String(t).slice(0, 40))
                  : [],
                encrypted,
                excerpt:
                  !encrypted && typeof f.excerpt === 'string'
                    ? f.excerpt.slice(0, 2400)
                    : encrypted
                      ? '[AES-256-GCM Encrypted locally — content withheld for zero-knowledge privacy]'
                      : undefined,
              };
            })()
          : null;

      contextBlock = JSON.stringify(
        {
          totalFiles:
            typeof ctx.totalFiles === 'number'
              ? ctx.totalFiles
              : safeFiles.length,
          encryptedCount:
            typeof ctx.encryptedCount === 'number' ? ctx.encryptedCount : 0,
          folders: safeFolders,
          focusedFile: safeFocused,
          files: safeFiles,
        },
        null,
        2,
      );
    }

    const systemInstruction = [
      'You are the built-in AI assistant inside VaultFiler, a local-first encrypted file management suite.',
      'You assist the user with two roles:',
      '1) File & Workspace Assistant: help organize folders, suggest tags, locate documents, analyze non-encrypted excerpts or OCR text provided below, and advise on batch operations, XLSX/PDF reporting, or local-first security practices.',
      '2) General Assistant: answer general questions on coding, research, writing, math, or everyday topics accurately and concisely.',
      'Privacy rule: Files marked encrypted=true have their contents withheld locally for zero-knowledge security. Never fabricate contents of encrypted files.',
      'Keep responses clear, structured, and concise.',
      '',
      'Current Workspace Context (sanitized):',
      contextBlock,
    ].join('\n');

    try {
      const ai = new GoogleGenAI({ apiKey });

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

        const stream = await ai.models.generateContentStream({
          model: process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
        contents: sanitizedMessages,
        config: {
          systemInstruction,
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
