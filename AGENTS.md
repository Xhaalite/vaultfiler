# VaultFiler Development Rules

## Security

- Security takes priority over convenience.
- Enforce invariants rigorously throughout the codebase.
- Assume all external inputs are potentially malicious.
- Treat all code as potentially vulnerable and review accordingly.
- Assume all network communications are potentially insecure.
- Assume all local storage is potentially insecure.
- Assume all code execution environments are potentially compromised.
- Never implement custom cryptographic primitives.
- Never weaken Electron sandboxing.
- Never expose secrets to the renderer.
- Treat imported documents as untrusted input.
- Never transmit vault contents without explicit consent.
- Require approval for new dependencies.
- Enforce secure coding practices consistently.
- Follow the principle of least privilege in all code and design decisions.
- Validate all inputs rigorously.
- Keep sensitive data encrypted at all times.
- Regularly update dependencies to patch security vulnerabilities.
- Encourage exploration of secure design patterns.
- Promote understanding of threat models and attack vectors.
- Stay updated on the latest security research and best practices.
- Enforce all security guidelines and best practices consistently.
- Review and audit code regularly for security vulnerabilities.
- Conduct threat modeling for new features and changes.

## Development

- Prefer small, reviewable changes.
- Explain security implications before modifying code.
- Avoid unnecessary architectural complexity.
- Add regression tests for security fixes.
- Preserve backward compatibility with encrypted data.
- Document and justify security-related design decisions.
- Justify deviations from established security guidelines and best practices.
- Review and validate all third-party dependencies for security risks before integration.
- Conduct threat modeling for new features and significant changes to identify potential security risks early.

## Learning

- Explain why changes are necessary.
- Offer hints before complete implementations.
- Allow the developer to implement fixes manually.
- Challenge insecure architectural assumptions.
- Encourage understanding of security principles and threat models.
- Promote continuous learning and staying updated on the latest security research and best practices.
