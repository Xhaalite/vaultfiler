# VaultFiler security policy

## Report a vulnerability

Use **Report a vulnerability** on the repository’s [Security tab](https://github.com/Xhaalite/vaultfiler/security)
if private reporting is available. Otherwise, ask the maintainer for a
private contact channel before sharing technical details. Use the same process
for unexpected signing key changes, invalid release signatures, or installer
checksum mismatches.

Include the VaultFiler version, OS, desktop or browser mode, affected
component, impact, and enough information to reproduce the issue with
synthetic data. For release verification issues, include the release tag,
exact artifact filename, observed SHA-256, and signature or certificate
status. Keep credentials, passphrases, private keys, and real vault contents
out of reports.

The current documented beta candidate is **0.2.1**. Check reports against
the latest official release or the current source revision when practical.

## Verify a Windows installer before running it

1. From the [official GitHub release](https://github.com/Xhaalite/vaultfiler/releases),
   download the installer, `SHA256SUMS.txt`, `SHA256SUMS.txt.asc`, and
   `vaultfiler-public-key.asc` for the same release. Use the installer’s
   exact release filename throughout.
2. With GnuPG installed, inspect the primary key fingerprint before import.
   Confirm it against a previously trusted copy or an independent trusted
   source. The project's documented fingerprint is:

   ```text
   6EFC 30EB A11C A191 801B F446 4F2C D613 CAAE 312B
   ```

   ```sh
   gpg --show-keys --with-fingerprint vaultfiler-public-key.asc
   gpg --import vaultfiler-public-key.asc
   gpg --verify SHA256SUMS.txt.asc SHA256SUMS.txt
   ```

   Run the import and verification only after confirming the fingerprint.
   Require a successful verification and confirm the signature belongs to
   the expected primary key or one of its signing subkeys. GnuPG’s trust
   warning can appear when a key has no local trust certification. Use your
   independent fingerprint check to establish which key to trust.
3. On Windows, run the following from the download directory after verifying
   the signature. Compare the result with the one manifest entry for your
   exact installer filename. The SHA-256 values must match, ignoring letter
   case.

   ```powershell
   Get-FileHash -Algorithm SHA256 -LiteralPath ".\VaultFiler-Setup.exe"
   Get-Content -LiteralPath ".\SHA256SUMS.txt"
   ```

   Replace the example filename with the actual one. The
   [README verification guide](README.md#verifying-vaultfiler-releases)
   includes an automated PowerShell comparison and Linux and macOS commands.

**Stop before installation** if any file needed for verification is missing,
the key is unexpected or revoked, the signature is invalid, or the hash
entry is missing, ambiguous, or mismatched.

### Authenticode and SmartScreen

OpenPGP authenticates the checksum manifest. A matching SHA-256 ties the
downloaded bytes to that authenticated manifest. Windows Authenticode is a
separate signature on the executable. Inspect it in PowerShell:

```powershell
Get-AuthenticodeSignature -LiteralPath ".\VaultFiler-Setup.exe" |
  Format-List Status, StatusMessage, SignerCertificate
```

The project documents a self-signed Authenticode certificate for its installer.
A self-signed certificate provides publisher trust only when you independently
establish and explicitly trust that certificate. Local builds without a
configured certificate are unsigned. Windows or SmartScreen can still warn
about the installer. Keep Windows security policies in place. Successful
release verification establishes artifact integrity and provenance under the
trusted release key. Software safety and publisher trust require separate
assessment.

## Application security

### Local storage and encryption

- Vault data lives in the browser or Electron profile’s IndexedDB. Imports
  start in plaintext. Users opt in to file-content encryption. VaultFiler
  uses Web Crypto AES-256-GCM. Each encryption call draws a fresh 128-bit
  salt for its key derivation and an independent 96-bit IV, including canary,
  file content, and sync metadata writes. Callers cannot supply an encryption
  salt or IV. Uniqueness depends on Web Crypto's random generator.
  Current keys use PBKDF2-HMAC-SHA256 at 600,000 iterations. A weak passphrase
  can still be guessed offline from a stolen encrypted profile.
- The passphrase is held in renderer memory while unlocked. The local index
  retains metadata such as names, tags, sizes, and checksums. Encrypted
  records exclude indexed OCR and text excerpts. Previews and downloads
  decrypt only in memory; decrypted downloads and ZIP exports do not replace
  encrypted vault records. Plaintext files and exported or older copies can
  expose file contents outside the vault's lock.
  Protection assumes a trusted OS and renderer. Keep separate backups and
  retain the passphrase needed to decrypt them.
- Files and backups with the older 310,000-iteration work factor remain
  readable with their existing passphrase. **Cloud & Security → Upgrade
  legacy local encryption** authenticates and re-encrypts local files in
  memory and commits the ciphertext and metadata together. Failed records
  are reported for retry. This local action runs without uploading data.
- Locking revokes the active unlock session. Pending operations check for
  revocation before releasing decrypted content, and lock cancels pending
  content transactions that can still be aborted. Encrypted writes verify
  the AES-GCM tag before committing the file metadata and bytes together.

### Desktop and local server

- Electron uses sandboxed, context-isolated renderers with Node integration
  disabled. The preload exposes limited native commands, and the main
  process validates the calling frame and origin. Navigation, new windows,
  and browser permissions are restricted. Production builds apply a
  restrictive Content Security Policy and disable the configured Electron
  fuses for Node execution and debugging switches.
- The Express API binds to numeric loopback for a single trusted local user.
  Desktop uses a per-launch token injected by the main process. Standalone
  protected APIs require a configured token and use Basic Auth. Host and
  origin checks restrict browser requests. A shared deployment would require
  separate tenant authentication, workspace authorization, and TLS.
- Native folder import checks paths and file identity, rejects hard-linked
  files, skips symlinks and junctions, and bounds file sizes, entry count,
  depth, and total bytes. Treat imported documents as untrusted input.

### Sync, OCR, and assistant privacy

- Sync is disabled by default and runs explicitly. The client encrypts sync
  metadata and contents, including files stored locally in plaintext.
  Protocol 2 authenticates the workspace, record, and purpose and uses
  conditional writes tied to observed revisions. Tombstones preserve deletes,
  and queued deletes are scoped to their destination. Sync exposes record
  identifiers, revisions, timestamps, ciphertext sizes and digests, and
  deletions to the server. Legacy envelopes may expose plaintext digests
  until rewritten through sync with updated clients and server.
- OCR runs locally with bundled assets. The UI may request fonts from Google
  Fonts. Gemini sends the current prompt to Google and adds limited context
  from the focused plaintext file only when approved for that message.
  Electron stores the Gemini credential in OS-backed encrypted storage,
  rejects the plaintext storage backend, and passes the credential to the
  Express utility process over IPC.

For build commands, isolated test setup, and regression coverage, see
[Developer verification](README.md#developer-verification). Application tests
and release signature checks cover different parts of the release process.
