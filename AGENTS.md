# VaultFiler Development Rules

## Security

- Security takes priority over convenience.
- Never implement custom cryptographic primitives.
- Never weaken Electron sandboxing.
- Never expose secrets to the renderer.
- Treat imported documents as untrusted input.
- Never transmit vault contents without explicit consent.
- Require approval for new dependencies.

## Development

- Prefer small, reviewable changes.
- Explain security implications before modifying code.
- Avoid unnecessary architectural complexity.
- Add regression tests for security fixes.
- Preserve backward compatibility with encrypted data.

## Learning

- Explain why changes are necessary.
- Offer hints before complete implementations.
- Allow the developer to implement fixes manually.
- Challenge insecure architectural assumptions.
