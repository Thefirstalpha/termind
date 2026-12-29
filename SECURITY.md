# Security Policy — Termind

## Built-in Security Architecture

Termind is designed for managing production Linux servers with strong local and operational safeguards by default:

1. **Strict Electron Isolation**: `contextIsolation: true`, `nodeIntegration: false`, with all main-process capabilities exposed exclusively through `contextBridge` (`src/main/preload.ts`).
2. **Encrypted Local Secret Storage**: SSH passwords, private key passphrases, AI API keys, and Terminal Password Vault entries are encrypted locally using Electron `safeStorage` (Windows DPAPI / macOS Keychain / Linux Secret Service) inside `%APPDATA%/termind/termind-data/secrets.json` (never committed to the repository). Vault secrets are decrypted only in the main process and injected directly into the PTY or `sudo -S` stdin without ever reaching the renderer or audit logs.
3. **Zero-Exposed-Port Telemetry Agent**: the optional lightweight daemon `resources/agent/termind-agent.py` binds **exclusively** to `127.0.0.1:47291` and is queried over an encrypted SSH loopback tunnel (`forwardOut`). No inbound firewall ports need to be opened.
4. **AI Copilot Safety Guardrails (`src/shared/safety.ts`)**:
   - **Hybrid Mode (default)**: read-only diagnostic tools run automatically; any command or file write modifying the server requires explicit human approval (with inline command editing, optional `sudo`, and `No limit` timeout control).
   - **Permanent Critical Guardrail**: even in Autopilot mode, destructive or high-impact actions (`rm -rf /`, `mkfs`, `dd of=/dev/...`, `reboot`/`shutdown`, disabling the firewall, modifying `/etc/shadow`, `/etc/sudoers`, or `/etc/ssh/sshd_config`) **always** require manual confirmation.
5. **Audit Log Redaction**: PEM private keys, Bearer tokens, and API keys are automatically redacted before writing to `.jsonl` audit files, and keystrokes entered after `password:` / `passphrase:` prompts are omitted from terminal command logs.

## Reporting a Vulnerability

If you discover a security vulnerability, please **do not open a public issue** with a reproducible exploit. Use **GitHub Security Advisories** (*Security → Report a vulnerability*) or contact the repository maintainer directly.
