# Security review

**Date:** 2026-12-09  
**Scope:** Pending encryption, locking, nonce, sync-authentication, and encrypted-storage changes.

## Finding

| Severity | Confidence | Finding | Resolution |
|---|---:|---|---|
| Medium | 9/10 | “Decrypt Local Copy” replaced an encrypted IndexedDB blob with plaintext and removed its crypto metadata. Locking cleared the in-memory passphrase but did not restore encryption, so the file remained accessible without unlocking. | Removed persistent in-vault decryption. Encrypted files remain encrypted at rest; plaintext copies are produced only through the passphrase-gated single-file download or ZIP export paths. |

Other reviewed invariants had no unresolved findings: encryption derives independent keys using fresh salts, sync mutations are authenticated, and encrypted writes verify ciphertext with AES-GCM before storage.

## Verification

- `npm test` — 29 tests passed.
- `npm run lint` — passed.
- `npm run build` — passed.
- `npm run test:electron` — passed, including encrypted text/image preview locking, passphrase-gated downloads, and checking that a decrypted download does not alter the encrypted vault record.
- `npm audit --omit=dev` — 0 vulnerabilities.

The remediation is present in the working tree and was verified by these checks. This report-only commit does not include the application changes.
