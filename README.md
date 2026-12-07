# VaultFiler

VaultFiler is a local-first file organizer that runs as a React web app served by
a small Express server. It keeps an index of files and folders in the browser,
and offers optional file encryption, offline OCR, batch operations, reports,
Gemini chat, and encrypted sync to the server's local data directory.

## What it does

- **Explore and organize:** import files, create folders and text documents,
  search and sort the index, star files, add tags, and inspect or download files.
- **Encrypt selected files:** encrypt or decrypt file contents locally with
  AES-256-GCM. A passphrase-derived key uses PBKDF2-SHA256 with 310,000
  iterations. Encryption is optional; imported files are initially stored as
  plaintext.
- **Search and OCR:** search filenames, tags, text excerpts, and OCR results.
  Tesseract.js recognizes text from images locally; the worker, WASM core, and
  English language model are bundled for offline use.
- **Batch Studio:** rename, tag, move, encrypt/decrypt, OCR, customize icons,
  and export selected files to ZIP.
- **Reports:** export a local file inventory to XLSX or PDF.
- **Gemini Assistant:** chat with Gemini, optionally including a limited amount
  of non-encrypted file metadata and text context.
- **Optional encrypted sync:** manually synchronize file and folder records
  between clients that use the same endpoint, workspace ID, and master
  passphrase.

The app seeds sample folders and files on first launch in a new browser
database. This is demo content stored in the browser, not files imported from
your computer.

The Electron desktop app keeps its IndexedDB vault at a dedicated, stable
localhost origin so vault files, folders, settings, and OCR results remain
available after restart and software updates. The local database is stored
with Electron's application data; uninstalling the app or clearing its local
application data can remove it. Browser builds continue to use the current
browser profile and origin.

## Requirements

- Node.js 22.12 or newer and npm.
- A modern browser. Directory import uses the browser's File System Access API
  where available; ordinary file import is also supported.
- A Gemini API key only if you want to use the AI Assistant.

## Run locally

From the project directory:

```sh
npm install
```

To use Gemini, open **Settings** in the app and add your API key under
**Secrets**. Alternatively, developers may configure `GEMINI_API_KEY` in
`.env.local` or `.env`; a shell environment variable takes precedence. The
environment-variable method is optional and requires restarting the server
after changes.

Start the app:

```sh
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The Express server serves
the app and its `/api/ai/chat` and `/api/sync` endpoints from the same origin.
It binds to `127.0.0.1` by default. Set `PORT` to use a different local port.

Useful project commands:

```sh
npm test       # Run security and regression tests
npm run lint   # TypeScript check
npm run build  # Build the frontend into dist/
```

For production mode, build first and start the Express server with
`NODE_ENV=production`; it serves the built `dist/` directory. For example, in
PowerShell:

```powershell
npm run build
$env:NODE_ENV = "production"
npm start
```

The server uses port `3000` unless `PORT` is set. `npm start` starts the server;
it does not build the frontend.

## Using the app

1. Import files with **Import Files**, or use directory import if your browser
   supports it. Imported file contents are copied into the browser's local
   database; the originals are not moved.
2. Organize files from **Explorer**. Select a file to inspect it, add tags,
   move it, run OCR on an image, download it, or encrypt/decrypt it.
3. Use **Search & OCR**, **Batch Studio**, and **Reports** for local search,
   bulk actions, and exports.
4. To encrypt content, initialize a master passphrase when prompted, then use
   the file's encryption action. The passphrase stays in memory and is cleared
   when you lock the vault or close/reload the app.
5. To use the assistant, open **Settings > Secrets**, save your Gemini API key,
   and open **AI Assistant**. Electron stores this secret using the operating
   system's encrypted storage; in a browser it remains in memory until reload.
   The key is sent through the local server to Google only when you chat. The
   **Share Non-Encrypted File Context**
   option controls whether file context accompanies messages; chat messages
   themselves are sent to Gemini whenever you use chat. The default model is
   `gemini-3.5-flash-lite`; developers can override it with `GEMINI_MODEL`.
   If Google rejects a request, the assistant reports the upstream status and
   whether to check key/model access, quota, or connectivity.
6. To configure sync, open **Cloud & Security**, enable sync, set a workspace
   ID, and save the settings. Unlock the same master passphrase on each client,
   then run **Sync Encrypted Vault Now**. Sync is manual.

## Storage, privacy, and security notes

- Data is stored in IndexedDB. Browser builds use the current browser profile
  and origin; clearing that site's browser data removes the local vault.
  Electron uses a stable local origin and stores its browser data in the
  application's user-data directory, which normally survives software
  updates. Keep separate backups of important files.
- Encryption protects file contents only after you explicitly encrypt them.
  File names, tags, checksums, OCR text, and other index metadata are stored
  locally in the browser database and are not encrypted there.
- The master passphrase is not stored. If you forget it, the app cannot decrypt
  encrypted files. **Create New Key** does not recover data encrypted with an
  earlier passphrase.
- When context sharing is enabled, the assistant sends workspace counts,
  folder names, and limited metadata/text excerpts for non-encrypted files
  along with your prompt to the server, which forwards the request to Google's
  Gemini API. Encrypted file contents and the master passphrase are not included
  in that context. Turn context sharing off to send chat prompts without file
  context.
- Your Gemini API key is not synced or logged. Electron stores it encrypted
  using OS-backed secure storage; browser builds keep it in memory only. Chat
  requests pass the key through the local server to Google.
- Sync encrypts file contents and metadata on the client before sending them.
  The sync server stores envelope files under `.vault-sync/`. It can still see
  envelope identifiers, timestamps, versions, checksums, and sizes.
- The included sync API has no authentication or access control. The local
  server binds to loopback by default; do not expose it to an untrusted network
  or use it as a public sync service without adding appropriate authentication,
  authorization, and deployment protections. A workspace ID is not a password.
- The desktop build is available through Electron. Run `npm run electron:dev`
  for development or `npm run electron:build` to create a Windows NSIS installer
  in `release/`. `npm run electron:start` builds and launches the production
  Electron shell locally.
