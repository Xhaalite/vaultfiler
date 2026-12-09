# VaultFiler

VaultFiler is a local-first file organizer for Windows desktop and modern
browsers. It copies imported files into IndexedDB and provides folders, tags,
search, offline English OCR, and batch operations. You can encrypt selected
files, export files to ZIP, and export inventories to XLSX or PDF. Gemini chat
and encrypted sync are optional. A fresh profile starts with sample content.

**Release status:** 0.2.1 beta candidate. The package declares `UNLICENSED`
and the repository includes no project license. Contact the rights holder for
permission to use, modify, or redistribute the project as FOSS. Third-party
dependencies have their own license terms.

## Download Integrity Verification

VaultFiler releases now include a `SHA256SUMS.txt` file containing SHA-256 checksums for distributed installers.

To verify your download on Windows, open PowerShell in your download directory and run:

```powershell
Get-FileHash ".\VaultFiler-Setup.exe" -Algorithm SHA256
```

Replace the filename with the name of your downloaded installer.

Compare the resulting hash with the corresponding entry in `SHA256SUMS.txt` from the official GitHub release. The values should match exactly, ignoring letter case.

If the checksums do not match, do not execute the installer.

Checksums provide file integrity verification but are not a substitute for digital signatures. VaultFiler currently does not have a certificate from a trusted authority, but a certificate has been made that says who I am and the installer is signed with it.

## Verifying VaultFiler Releases

See [SECURITY.md](SECURITY.md) for the security policy and private reporting guidance.

### Release Authenticity and Integrity

VaultFiler uses SHA-256 checksums and OpenPGP (GPG) digital signatures to allow users to independently verify the authenticity and integrity of distributed release artifacts.

Users are strongly encouraged to verify downloaded installers before executing them.

### 1. Download the Required Files

Download the following files from the official VaultFiler GitHub release:

| File                        | Description                   |
| --------------------------- | ----------------------------- |
| `VaultFiler-Setup.exe`      | VaultFiler installer          |
| `SHA256SUMS.txt`            | SHA-256 checksum manifest     |
| `SHA256SUMS.txt.asc`        | Detached OpenPGP signature    |
| `vaultfiler-public-key.asc` | VaultFiler public signing key |

Save all four files in the same directory.

### 2. Install GnuPG

GnuPG is required to verify the digital signature.

- **Windows:** Download [Gpg4win](https://www.gpg4win.org/).
- **Linux:** Install GnuPG using your distribution's package manager.
- **macOS:** Install GnuPG using Homebrew (`brew install gnupg`).

Windows users are encouraged to verify the integrity of Gpg4win itself by following its [official package integrity instructions](https://gpg4win.org/package-integrity.html).

Confirm that GnuPG is installed by running:

```bash
gpg --version
```

### 3. Verify and Import the Public Key

The official VaultFiler release signing key fingerprint is:

```text
6EFC 30EB A11C A191 801B  F446 4F2C D613 CAAE 312B
```

Before importing the public key, inspect its fingerprint:

```bash
gpg --show-keys --with-fingerprint vaultfiler-public-key.asc
```

Ensure that the complete fingerprint matches the official VaultFiler signing key fingerprint obtained from a trusted source.

Do not rely solely on the key's displayed name or email address to establish authenticity.

If the fingerprint matches, import the public key:

```bash
gpg --import vaultfiler-public-key.asc
```

For maximum security, confirm the fingerprint through an independently trusted source or against a previously verified copy of the signing key.

### 4. Verify the Digital Signature

Verify the authenticity of the checksum manifest using the imported public key:

```bash
gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
```

A successful verification should include a message similar to:

```text
gpg: Good signature from ...
```

Confirm that the signature belongs to the expected VaultFiler signing key.

GnuPG may display a warning indicating that the key is not certified with a trusted signature. This is normal when the public key has not been independently certified through GnuPG's trust system.

A good signature alone does not establish the identity of the signer. You must also verify the signing key's fingerprint.

**If the signature is invalid, the signing key is unexpected, or the key has been revoked, do not proceed with installation.**

### 5. Verify the Installer's SHA-256 Checksum

Once the digital signature has been successfully verified, compare the installer's SHA-256 checksum against the authenticated checksum manifest.

#### Windows (PowerShell)

Open PowerShell in the directory containing the downloaded files.

Run:

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath "VaultFiler-Setup.exe"
```

Display the expected checksum:

```powershell
Get-Content SHA256SUMS.txt
```

Compare the calculated hash with the expected hash corresponding to your installer filename. The hashes must match exactly, ignoring letter case.

Alternatively, use the following automated verification script:

```powershell
$installer = "VaultFiler-Setup.exe"

$pattern = '^([a-fA-F0-9]{64}) [ *]' +
    [regex]::Escape($installer) + '$'

$entries = @(Get-Content SHA256SUMS.txt |
    Where-Object { $_ -match $pattern })

if ($entries.Count -ne 1) {
    throw "Missing or ambiguous checksum entry."
}

$expected = ($entries[0] -split '\s+', 2)[0]

$actual = (Get-FileHash `
    -LiteralPath $installer `
    -Algorithm SHA256).Hash

if ($actual -eq $expected) {
    Write-Host "SHA-256 checksum verified." `
        -ForegroundColor Green
} else {
    throw "CHECKSUM MISMATCH. Do not install."
}
```

Replace the example installer filename with the actual filename provided in the release, if different.

#### Linux

```bash
sha256sum --check SHA256SUMS.txt
```

#### macOS

```bash
shasum -a 256 -c SHA256SUMS.txt
```

Successful verification should produce output similar to:

```text
VaultFiler-Setup.exe: OK
```

If the checksum manifest lists multiple release artifacts, download all listed files or verify the checksum corresponding to your downloaded artifact individually.

### 6. Understanding the Verification Results

| Verification           | Purpose                                            |
| ---------------------- | -------------------------------------------------- |
| Public key fingerprint | Establishes the expected signing identity          |
| OpenPGP signature      | Authenticates the checksum manifest                |
| SHA-256 checksum       | Verifies the integrity of the downloaded installer |

All three checks should succeed before the installer is executed.

### Security Warnings

- Never install VaultFiler if its digital signature or SHA-256 checksum fails verification.
- Download release artifacts only from official distribution channels.
- Never accept an unexpected signing key without independently confirming its authenticity.
- Report unexpected signing key changes, invalid signatures, or checksum mismatches through the project's documented security reporting process.
- Do not assume that a matching checksum alone establishes authenticity. An attacker could replace both an installer and an unsigned checksum.

### Windows SmartScreen and Code Signing

OpenPGP release signatures are independent of Microsoft Authenticode code signing.

Windows may display an unknown publisher or Microsoft Defender SmartScreen warning when launching an installer that does not have a trusted Authenticode signature.

Successful OpenPGP and SHA-256 verification establishes that the downloaded installer matches the artifact authenticated by the trusted VaultFiler release signing key. It does not establish a certificate-authority-verified publisher identity, override Windows security policies, or guarantee that the software is free of vulnerabilities.

Users should exercise appropriate caution when installing any software.

### Commitment to Release Security

VaultFiler provides cryptographically verifiable release artifacts to promote transparency, software integrity, and independent security verification.

The public signing key is intentionally distributed to users. The corresponding private signing key is kept confidential and is never distributed with the application.

Users are encouraged to independently verify every release before installation.

## Build and run from source

Use Node.js 22.18 or newer, npm, and a modern browser with Web Crypto and
IndexedDB. Use Windows for the Electron/NSIS release workflow documented here.
Install the locked dependencies from the checkout root.

```sh
npm ci
```

### Browser development

```sh
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). Use the numeric loopback
address because the server validates the Host header. The Express process
serves the frontend and APIs from the same origin. File imports work without
credentials. Folder import in the browser requires File System Access API
support. Electron offers its own native folder picker.

For a production-mode browser build on PowerShell:

```powershell
npm run build
$env:NODE_ENV = 'production'
npm start
```

On a POSIX shell, use `NODE_ENV=production npm start` after the build.
`npm start` serves the existing build in production mode. `npm run preview`
is Vite's static preview. Use Express to test the product APIs.

### Optional browser API configuration

Without a token, the standalone app opens and protected API requests are
denied. To use sync or Gemini, set a random token of at least 32 characters,
restart the server, and enter username `vaultfiler` and the token at the browser's
Basic Auth prompt. For example, generate a token with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`
and put it in a private `.env.local` as `VAULTFILER_API_TOKEN`. Use the process
environment or `.env.local` for the following settings.

| Setting                | Purpose                                                                                                           |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `PORT`                 | Standalone loopback port. Default `3000`. Changing it changes the browser origin and the IndexedDB vault you see. |
| `VAULTFILER_API_TOKEN` | Standalone Basic Auth password. Use at least 32 random characters.                                                |
| `GEMINI_API_KEY`       | Optional server-side key for browser-mode Gemini.                                                                 |
| `GEMINI_MODEL`         | Optional model override. See `DEFAULT_GEMINI_MODEL` in [server.ts](server.ts) for the built-in default.           |
| `VAULTFILER_SYNC_DIR`  | Optional standalone path for encrypted sync records. Default `.vault-sync/` under the project root.               |

The server loads `.env.local` before `.env` and gives existing process
environment values precedence. Keep tokens and provider keys out of commits.
Desktop manages its own server settings and launch token. To enable desktop
Gemini, copy your key, open **Settings → Secrets**, select **Save from
clipboard**, and approve the native prompt.

### Electron and Windows installer

```sh
npm run electron:start
npm run electron:build
```

Run the first command to build and launch Electron locally. Close that instance
before running the desktop smoke test. `electron:dev` is an alias for
`electron:start`. The second command produces a Windows NSIS installer and an
unpacked app in `release/`. The renderer is built into `dist/`, Electron main
and preload bundles into `electron-dist/`, and the Express utility-process
bundle into `server-dist/`. The app and installer use the folder-and-padlock
assets in [assets/](assets/). Local release builds without a configured
code-signing certificate are unsigned.

## How it works

| Area                     | Implementation                                                                                                                                                                    |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI and local data        | React and TypeScript. [localVaultDb.ts](src/services/localVaultDb.ts) stores file records, blobs, folders, settings, and sync actions in IndexedDB.                               |
| Desktop boundary         | [electron/main.ts](electron/main.ts) launches Express as an Electron utility process. [electron/preload.ts](electron/preload.ts) exposes a narrow IPC bridge for native features. |
| Encryption and migration | [cryptoService.ts](src/services/cryptoService.ts) uses Web Crypto. [encryptionMigration.ts](src/services/encryptionMigration.ts) upgrades legacy local ciphertext.                |
| Sync                     | [cloudSyncService.ts](src/services/cloudSyncService.ts) encrypts and authenticates envelopes in the client. [server.ts](server.ts) validates and stores envelopes and tombstones. |
| OCR and exports          | [ocrService.ts](src/services/ocrService.ts) runs bundled Tesseract.js worker, WASM core, and English model assets locally. ZIP, XLSX, and PDF generation run in the client.       |
| Gemini                   | [assistantContext.ts](src/services/assistantContext.ts) builds the per-message context. Express makes the provider request with the server-side credential.                       |

## Data and security boundaries

### Local vault

- Imports copy data into the local profile and leave the source files in place.
  Imported files start in plaintext. Encrypt files individually or in **Batch
  Studio**. A new text document can be encrypted at creation.
- File-content encryption uses AES-256-GCM with random 96-bit IVs and
  passphrase-derived keys. New records use PBKDF2-HMAC-SHA256 with 600,000
  iterations and random salts. The passphrase is held in renderer memory while
  unlocked. Locking clears the active passphrase from app state. An attacker
  who controls the unlocked renderer or OS is outside this protection, and a
  stolen encrypted profile can be used to guess weak passphrases offline.
- The local index still exposes filenames, tags, sizes, and content checksums.
  Encrypted records discard indexed excerpts and OCR text. Plaintext records
  and prior copies can still contain that material. Decrypting a file changes
  the local stored copy to plaintext. Decrypted downloads and ZIP exports
  write plaintext copies outside IndexedDB.
- The browser vault belongs to a browser profile and origin. Electron uses
  `http://127.0.0.1:43187` in its own application-data profile. Clearing or
  deleting the relevant profile can remove the vault. Keep separate backups.
  VaultFiler cannot recover a forgotten master passphrase.
- Electron uses sandboxed, context-isolated renderers with Node integration
  disabled. Native handlers check their caller. The desktop API uses a
  per-launch token applied by the main process. Gemini keys use OS-backed
  encrypted storage when available and are passed to the utility process over
  IPC. Imported documents should be treated as untrusted input.
- The UI requests fonts from Google Fonts when network access is available.
  It uses system fallbacks offline. OCR uses bundled assets and processes
  images locally.

### Legacy encryption

Records using the older 310,000-iteration work factor remain readable with
their original passphrase. Unlock the vault and choose **Cloud & Security →
Upgrade legacy local encryption** on each device with older local copies.
The upgrade decrypts and re-encrypts one file at a time in memory and commits
its new ciphertext and metadata together. Failed files are listed for retry.
The local upgrade runs without uploading data and uses the existing
passphrase. The **Switch / Rotate Passphrase** button opens the dialog for
unlocking the existing vault with that passphrase.

VaultFiler uses symmetric encryption and passphrase key derivation. NIST
continues to recommend AES-256-GCM for authenticated encryption. ML-KEM
addresses public-key key establishment.
[NIST guidance on AES](https://csrc.nist.gov/projects/post-quantum-cryptography/faqs)
· [FIPS 203](https://csrc.nist.gov/pubs/fips/203/final)

### Encrypted sync

Sync starts disabled. Enable it in **Cloud & Security**, configure the
authorized endpoint and the same workspace ID and passphrase on participating
clients, then click **Sync Encrypted Vault Now**. The included configuration
uses the same-origin `/api/sync` route. This action synchronizes workspace
files and folders, including files stored locally in plaintext. The client
encrypts content and metadata before sending them.

- The server can see record IDs, revisions, timestamps, ciphertext sizes and
  digests, and deletions. Legacy envelopes may expose plaintext digests until
  rewritten. Protocol 2 binds encrypted content and metadata to the workspace,
  record, and purpose. Conditional writes protect against stale updates.
- Update the server before the clients. A current client can read legacy
  envelopes and requires protocol 2 support to write. With an updated client
  and server, explicit sync can upgrade supported legacy cloud envelopes.
  Sync preserves deletion markers. A remote deletion can block re-upload
  while keeping a local copy for review. Re-import a copy to give it a new
  record ID. Old queued deletions with unknown destinations stay local for
  review.
- The included server binds to loopback for one trusted local user. Workspace
  IDs are storage identifiers and grant no separate access rights. Keep the
  server private. A shared deployment would require separate tenant
  authentication, workspace authorization, and TLS.
- The included server caps sync JSON requests at 32 MiB and enforces workspace
  storage and record limits. Leave room for Base64 and envelope overhead when
  testing large files. Sync propagates changes and deletions. Keep independent
  backups of important data.

### Optional Gemini requests

Each chat request sends the current prompt to Google's Gemini API. You can
preview and approve sharing the focused plaintext file's name and a short OCR
or text excerpt for that message. Encrypted files are ineligible for that
context. Earlier messages are kept in the local conversation and omitted from
the request. Approved document text is treated as untrusted reference data in
the prompt. The provider receives the approved text and may handle it under
its own terms.

## Developer verification

From a clean checkout after `npm ci`:

```sh
npm run lint
npm test
npm run build
npm run electron:compile
npm run electron:server
npm run test:electron
```

- `npm run lint` runs the TypeScript compiler with `--noEmit`.
- `npm test` uses Node's test runner through `tsx`. It covers legacy and
  current encryption, envelope validation and rollback checks, sync deletion
  and retry behavior, API authentication, folder-import checks, assistant
  request scoping, and manifest/lockfile version consistency. Test servers use
  loopback and synthetic data without a real Gemini key.
- `npm run test:electron` launches the real Electron shell with an isolated
  temporary profile and synthetic clipboard credential. It exercises native
  credential confirmation, key-store failure and retry, credential persistence
  after restart, API authorization, IndexedDB sync races, and ciphertext
  migration and recovery. Use a desktop session with OS-backed
  credential storage and leave port `43187` free. The runner removes the test
  profile when it exits.
- Windows folder-import tests exercise hard links and junctions using a
  temporary local filesystem. For manual import checks, Electron caps native
  folder imports at 16 MiB per file, 64 MiB total, 2,000 entries, and a
  recursion depth of 16 below the selected folder.
- Use `npm audit` to check the dependency graph against npm's current advisory
  data. This requires registry access.

To exercise a credential written by the synchronous Electron 45 API, set
`VAULTFILER_LEGACY_ELECTRON` to an Electron 45 runtime executable before
running `npm run test:electron`. The runner seeds a dummy credential and
then uses the same temporary profile to verify that the current runtime
loads it, replaces it, and reads the replacement after restart. The legacy
seed step intentionally emits the synchronous API deprecation warnings.

Run a focused Node regression from the checkout root, for example:

```sh
node --import tsx --test --test-name-pattern "legacy|encryption" tests/security.test.ts
```

For manual checks, use a disposable profile and synthetic files. Import a text
file and run OCR on an English image. Encrypt the text file, lock the vault,
then unlock and compare the downloaded bytes with the original. For sync,
serve the same authorized standalone endpoint to two separate browser profiles
on the same machine. Create a disposable workspace, use the same passphrase
in both profiles, and sync explicitly. Check that files and folders arrive,
that an incorrect passphrase cannot open an encrypted envelope, and that a
deletion is not overwritten by a stale client. To validate a release, also
build the installer, check the executable version against `package.json`, and
test install and upgrade in a disposable Windows environment.

See [AGENTS.md](AGENTS.md) for repository guidance. Keep changes small and
reviewable, preserve access to existing encrypted data, obtain approval before
adding dependencies, and include regression coverage for security fixes.
For reproducible reports, include the VaultFiler version, OS, Node version,
browser or Electron mode, the command or steps you ran, and the observed
result. Use synthetic files and redact tokens, credentials, and vault data.
