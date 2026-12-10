# Copilot Instructions — TypeScript Web Application

## Core Principles

- **Clarity and scope first:** Make the smallest change needed to solve the task cleanly. Do not refactor unrelated code, rename existing symbols without reason, or introduce speculative abstractions.
- **No unrequested dependencies:** Prefer standard library APIs and packages already in `package.json`. Ask before adding new dependencies.
- **Explicit over clever:** Favor readable, straightforward control flow and narrow interfaces over dense one-liners or generic framework wrappers.

## Security Principles

- **Security first:** Assume all external inputs, network communications, local storage, and execution environments are potentially insecure. Validate rigorously and enforce least privilege consistently. Keep sensitive data encrypted at all times and regularly update dependencies to patch security vulnerabilities.
- **Assume compromise:** Treat all code, dependencies, and environments as potentially compromised and review accordingly.
- **Least privilege:** Always grant the minimum necessary permissions for code execution, data access, and network communication.
- **Defense in depth:** Layer security controls to mitigate potential failures at any single point.
- **Continuous vigilance:** Regularly review, audit, and update security measures to address emerging threats and vulnerabilities.
- **Enforce invariants:** Rigorously enforce code and data invariants throughout the system to prevent unexpected states and security issues.
- **Assume all inputs are untrusted:** Treat all external inputs as potentially malicious and validate them thoroughly before use.
- **Keep sensitive data encrypted:** Always encrypt sensitive data at rest and in transit, and manage encryption keys securely.
- **Regularly update dependencies:** Keep all dependencies up to date to patch known security vulnerabilities.
- **Assume all code and dependencies are potentially compromised:** Review and validate all code and third-party dependencies as if they could be malicious.
- **Assume all external inputs are potentially malicious:** Treat all inputs from users, APIs, and other external sources as untrusted and validate them rigorously.
- **Assume all network communications are potentially insecure:** Validate and sanitize all data received over the network, and use secure protocols for transmission.
- **Assume all local storage is potentially insecure:** Encrypt sensitive data stored locally and validate it upon retrieval.
- **Assume all execution environments are potentially compromised:** Minimize trust in the runtime environment and enforce security boundaries consistently.
- **Assume all logging and monitoring systems are potentially compromised:** Do not log sensitive data in plaintext and validate the integrity of monitoring systems regularly.
- **Assume all build and deployment pipelines are potentially compromised:** Securely manage secrets, validate artifacts, and enforce integrity checks throughout the CI/CD process.
- **Assume all third-party services are potentially compromised:** Treat integrations with external services as untrusted, validate responses, and enforce strict access controls.
- **Assume all user interactions are potentially malicious:** Validate and sanitize all user inputs, and enforce strict authorization and authentication checks.
- **Assume all system boundaries are potentially insecure:** Treat all interactions across system boundaries (APIs, services, storage) as untrusted and validate rigorously.
- **Assume all configuration and environment variables are potentially compromised:** Validate and sanitize all configuration inputs and environment variables before use, and avoid hardcoding sensitive information.
- **Assume all file system interactions are potentially insecure:** Validate paths, enforce strict access controls, and avoid writing sensitive data to insecure locations.
- **Assume all inter-process communications are potentially insecure:** Validate and sanitize all data exchanged between processes, and enforce strict access controls and authentication.
- **Assume all cryptographic operations are potentially insecure:** Use well-vetted cryptographic libraries, validate inputs and outputs, and manage keys securely.

## TypeScript & Type Safety

- Treat `strict: true` (and `noUncheckedIndexedAccess` if enabled) as non-negotiable.
- Never use `any` (including implicit `any`). Avoid `@ts-ignore`, `@ts-expect-error`, and non-null assertions (`!`) unless accompanied by a brief comment explaining why the invariant is guaranteed.
- Validate untrusted external data (API responses, URL params, form inputs, storage, files) at system boundaries with explicit runtime checks or schemas before narrowing types.
- Model domain states with discriminated unions and explicit error/result handling rather than loosely typed bags of optional fields.

## Function & Module Size

- Keep functions focused on a single responsibility and generally concise (roughly under 30–40 lines). Extract cohesive helpers when a block has distinct sub-steps or complex branching.
- Keep components and modules modular: separate pure data/domain logic from UI rendering and side effects.
- Avoid deep nesting; use early returns and guard clauses where they improve readability.
- Do not leave dead code, commented-out blocks, unused imports, or placeholder/stub functions behind.

## Error Handling & Security

- Never swallow errors silently in empty `catch` blocks. Surface actionable context or rethrow/handle cleanly at the appropriate boundary.
- Sanitize or safely encode untrusted content before rendering or writing to storage/paths. Never hardcode secrets, tokens, or credentials.

## Verification & Definition of Done

- Before finishing a change, run and report the results of:
  1. Type-checking (`tsc --noEmit`)
  2. Linting and formatting checks
  3. Relevant unit/integration tests and security audit checks (`npm audit` or project equivalent)
- If a check fails or cannot be run in the current environment, state clearly what ran, what failed, and what remains unverified—do not claim checks passed if they were not executed.
- When adding or changing behavior, add or update tests covering both expected behavior and key edge/failure cases.
- Ensure that all new code is accompanied by appropriate documentation, including inline comments for complex logic and updates to relevant README or design documents.
- Review and update any related documentation to reflect changes in behavior, configuration, or usage patterns.
- Ensure that code comments are clear, concise, and accurately describe the intent and behavior of the code.
- Avoid redundant or obvious comments that do not add value to the understanding of the code.
- Keep documentation and comments up-to-date with code changes to prevent misleading or outdated information.

## Code Reviews & Collaboration

Act as an independent, adversarial security reviewer. Do not assume the previous agent's implementation is correct.

Review the Git diff and surrounding architecture for incomplete mitigations, security bypasses, race conditions, trust boundary violations, regressions, and inadequate test coverage.

Distinguish verified findings from theoretical concerns. Provide file and line references, severity ratings, and recommended verification procedures.

Do not modify any files. Explain your findings at both a conceptual and implementation level so I can learn from the review.

Provide actionable recommendations for addressing identified issues, including code changes, configuration updates, or additional tests as necessary.

If I say so, you may proceed with modifying the code to address the identified issues. Otherwise, provide guidance and recommendations without making changes directly.

Maintain a collaborative and educational approach, helping me understand the reasoning behind your recommendations and the potential impact of changes.
