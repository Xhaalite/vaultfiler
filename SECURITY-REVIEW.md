# Security Review For Transparency

## 2026-12-14 audit

The review covered the Electron renderer and utility-process boundary, loopback
authentication, stored sync data, encryption and lock behavior, document import
and export, and the assistant's document consent flow.

| Finding | Remediation |
| --- | --- |
| Vault filenames can become unsafe ZIP extraction paths or collide in the archive. | Export uses portable leaf names, handles reserved Windows names, and assigns unique names even on case-insensitive filesystems. Folder paths are flattened in the archive. |
| Development asset serving can expose stored sync envelopes outside the authenticated API. | Vite denies the default sync directory and sync record names, including temporary write files. Its existing secret-file restrictions are retained. |
| Sync routes trusted parsed files on disk and could allocate memory for arbitrarily large records. | Reads use a bounded file descriptor, check file identity and record shape, and omit invalid records from manifests. Tombstones must contain exactly their four expected own keys. Envelopes must contain their required own keys, including the metadata salt for format 2. Direct reads fail with a generic error. Valid legacy envelopes, current envelopes, tombstones, and revision tags remain compatible. |

The lockfile upgrades Vite, the Vite React plugin, and tsx within the existing
version ranges. The update adds no package names and requires no new lifecycle
script permissions.

The 36-test suite, TypeScript check, production build, Electron bundle builds,
and Windows Electron smoke tests passed. The smoke fixture disables background
scheduling and timer throttling for its hidden window and reports the active
step if the deadline expires.
Both the full and production-only npm audits reported zero known vulnerabilities.
The unsigned, unpacked Windows build matched the tested bundles, excluded
environment files and vault data, and had all four configured fuses disabled.

The sync service still depends on the operating system to protect the storage
directory and its ancestors from concurrent replacement by other local processes.
This audit used synthetic vault data and exercised the assistant credential and
consent boundaries without sending documents to Gemini.

## 2026-12-16 sync parser follow-up

The server now constructs a fresh record for each validated read or upload.
It checks canonical Base64, the IV and salt sizes used by both supported
formats, and the minimum GCM authentication tag length. Revision tags still
hash the original serialized record. The client authenticates encrypted
contents when it decrypts them.

## 2026-12-09 review

**Date:** 2026-12-09  
**Scope:** Pending encryption, locking, nonce, sync-authentication, and encrypted-storage changes.

**Release Reason:** To be transparent with potential users, I caught a severe vulnerability affecting the handling of decrypted local copies.

**Impact:** Decrypted local copies could persist in IndexedDB, potentially exposing sensitive data even after the vault is locked.

- **Mitigation:** Address the security issue where decrypted local copies could persist in IndexedDB, ensuring that encrypted files remain encrypted at rest and plaintext copies are only available through controlled download or export mechanisms.

## Finding

| Severity | Confidence | Finding                                                                                                                                                                                                                               | Resolution                                                                                                                                                                                  |
| -------- | ---------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Medium   |       9/10 | “Decrypt Local Copy” replaced an encrypted IndexedDB blob with plaintext and removed its crypto metadata. Locking cleared the in-memory passphrase but did not restore encryption, so the file remained accessible without unlocking. | Removed persistent in-vault decryption. Encrypted files remain encrypted at rest; plaintext copies are produced only through the passphrase-gated single-file download or ZIP export paths. |

Other reviewed invariants had no unresolved findings: encryption derives independent keys using fresh salts, sync mutations are authenticated, and encrypted writes verify ciphertext with AES-GCM before storage.

## Verification

- `npm test` — 29 tests passed.
- `npm run lint` — passed.
- `npm run build` — passed.
- `npm run test:electron` — passed, including encrypted text/image preview locking, passphrase-gated downloads, and checking that a decrypted download does not alter the encrypted vault record.
- `npm audit --omit=dev` — 0 vulnerabilities.

The remediation is present in the working tree and was verified by these checks. This report-only commit does not include the application changes.
