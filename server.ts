import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({
  path: [path.resolve(__dirname, '.env.local'), path.resolve(__dirname, '.env')],
});

const PORT = Number(process.env.PORT || 3000);
const SYNC_ROOT = path.resolve(__dirname, '.vault-sync');

const SAFE_WORKSPACE_ID = /^[a-zA-Z0-9_-]{8,64}$/;
const SAFE_ITEM_ID = /^[a-zA-Z0-9_-]{4,80}$/;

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
  return (
    typeof obj.id === 'string' &&
    SAFE_ITEM_ID.test(obj.id) &&
    typeof obj.version === 'number' &&
    Number.isFinite(obj.version) &&
    typeof obj.updatedAt === 'number' &&
    Number.isFinite(obj.updatedAt) &&
    typeof obj.checksum === 'string' &&
    obj.checksum.length <= 128 &&
    typeof obj.iv === 'string' &&
    typeof obj.salt === 'string' &&
    typeof obj.metadataCiphertext === 'string' &&
    typeof obj.metadataIv === 'string' &&
    (obj.ciphertext === undefined || typeof obj.ciphertext === 'string')
  );
}

async function startServer(): Promise<void> {
  ensureSyncRoot();

  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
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

      fs.writeFileSync(itemPath, JSON.stringify(payload), {
        encoding: 'utf-8',
        mode: 0o600,
      });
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
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(503).json({
        error:
          'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      messages?: Array<{ role?: unknown; text?: unknown }>;
      workspaceContext?: {
        totalFiles?: unknown;
        encryptedCount?: unknown;
        folders?: unknown;
        files?: unknown;
        focusedFile?: unknown;
      };
    };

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
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const stream = await ai.models.generateContentStream({
        model: 'gemini-4-hydrogen',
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
      const msg = err instanceof Error ? err.message : 'Gemini request failed.';
      if (!res.headersSent) {
        const status =
          msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')
            ? 403
            : msg.includes('RESOURCE_EXHAUSTED')
              ? 429
              : 500;
        res.status(status).json({ error: msg });
      } else {
        res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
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
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`VaultFiler server listening on http://127.0.0.1:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start VaultFiler server:', err);
  process.exit(1);
});
