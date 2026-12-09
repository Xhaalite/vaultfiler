# VaultFiler

VaultFiler is a local-first file organizer that runs as a React web app served by
a small Express server. It keeps an index of files and folders in the browser,
and offers optional file encryption, offline OCR, batch operations, reports,
Gemini chat, and encrypted sync to the server's local data directory.

## What it does

- **Explore and organize:** import files, create folders and text documents,
  search and sort the index, star files, add tags, and inspect or download files.
- **Encrypt selected files:** encrypt or decrypt file contents locally with
  AES-256-GCM. New keys use PBKDF2-SHA256 with 600,000 iterations. Imported
  files are initially stored as plaintext.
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
npm ci
```

The standalone web app can open without a token. To enable its sync and AI
APIs, set `VAULTFILER_API_TOKEN` to a securely generated random value of at least
32 characters, then sign in at the browser prompt with username `vaultfiler`
and that token as the password. This setup is for one local user. Keep the server
on loopback. For web-mode Gemini, configure `GEMINI_API_KEY` in the server
environment or a private `.env.local` and restart the server. Desktop builds
generate their own per-launch API token.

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
5. To use the desktop assistant, copy your Gemini API key, open **Settings >
   Secrets**, and select **Save from clipboard**. Confirm in the system dialog.
   VaultFiler stores the key in encrypted operating-system storage. Chat sends
   the current message to Gemini. To include the focused plaintext file's name
   and excerpt, review the preview and enable sharing for that message.
6. To configure sync, open **Cloud & Security**, enable sync, set a workspace
   ID, and save the settings. Unlock the same master passphrase on each client,
   then run **Sync Encrypted Vault Now**. Sync is manual. Update a standalone
   server before updating clients. An updated client can read an older server,
   and clients must use the updated protocol to write to an updated server.
   A deletion on another client blocks re-upload and leaves local copies for
   review. To restore a copy to sync, re-import it to assign a new record ID.
   The sync view lists older queued deletions whose destination is unknown.
   Those deletions stay local for review.

## Storage, privacy, and security notes

- Data is stored in IndexedDB. Browser builds use the current browser profile
  and origin; clearing that site's browser data removes the local vault.
  Electron uses a stable local origin and stores its browser data in the
  application's user-data directory, which normally survives software
  updates. Keep separate backups of important files.
- Encryption protects file contents after you explicitly encrypt them. Encrypted
  file records exclude OCR text and excerpts. The profile upgrade removes those
  fields from existing encrypted records. File names, tags, checksums, and OCR
  for plaintext files are still stored locally. Older profile backups and
  previously exported files may contain plaintext.
- New encrypted data uses PBKDF2-HMAC-SHA256 at 600,000 iterations. Existing
  310,000-iteration records remain readable. To update local copies, unlock the
  vault and select **Upgrade legacy local encryption** in **Cloud & Security**.
  The upgrade re-encrypts each file in memory and commits its ciphertext and
  encryption metadata together. Failed files are listed for retry. Run the
  upgrade on each device with legacy local copies. For cloud copies, run
  **Sync Encrypted Vault Now** with an updated client and server to upgrade
  legacy envelopes.
  New sync envelopes require updated clients and no longer publish the
  plaintext content digest.
- Vault file and sync encryption use symmetric AES-256-GCM, which
  [NIST continues to recommend for authenticated encryption](https://csrc.nist.gov/projects/post-quantum-cryptography/faqs).
  [ML-KEM](https://csrc.nist.gov/pubs/fips/203/final) establishes keys between
  parties using public-key cryptography. VaultFiler derives its encryption
  keys from the shared passphrase.
- The master passphrase is held in memory while unlocked. If you forget it,
  VaultFiler cannot decrypt files protected by that passphrase.
- For each chat message, you can explicitly share the focused plaintext file's
  name and excerpt. VaultFiler sends the current prompt and any approved context
  to Google's Gemini API. Earlier messages remain in the local conversation.
- Electron stores the Gemini key in OS-backed secure storage and supplies it to
  the local server over process IPC. A standalone browser installation uses the
  local server's configured key.
- The sync server stores encrypted envelopes under `.vault-sync/`. It can see
  identifiers, timestamps, versions, ciphertext digests, and sizes. Older
  envelopes may still expose plaintext digests until rewritten.
- The included API serves a single trusted local user and binds to loopback.
  Desktop authenticates the active app session. The standalone server requires
  its configured token. Workspace IDs identify storage locations within that
  user's authorization. Deploying a shared server requires separate tenant
  authentication, workspace authorization, and TLS.
- The desktop build is available through Electron. Run `npm run electron:dev`
  or `npm run electron:start` to build and launch the local desktop shell. Run
  `npm run electron:build` to create a Windows NSIS installer
  in `release/`.

For the isolated desktop security smoke test, run the frontend and Electron
builds, then run `npm run test:electron`. This test uses a temporary profile,
a synthetic Gemini credential, and loopback networking.
