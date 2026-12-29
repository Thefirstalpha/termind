<p align="center">
  <img src="resources/icons/icon.png" alt="Termind Logo" width="128" height="128" />
</p>

<h1 align="center">Termind</h1>

<p align="center">
  <strong>All-in-one Linux server administration cockpit: GPU-accelerated SSH Terminal, synced SFTP, Real-time Monitoring, Security Audit, Full Audit Logs, and AI Copilot.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-Desktop-22d3ee?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/i18n-EN%20%7C%20FR-818cf8?style=flat-square" alt="Languages EN FR" />
  <img src="https://img.shields.io/badge/License-MIT-34d399?style=flat-square" alt="MIT License" />
</p>

---

## Overview

**Termind** brings everything a Linux sysadmin or DevOps engineer needs into a single dark desktop cockpit inspired by **Windows Terminal**, **MobaXterm**, and **Grafana** — giving you a live visual dashboard and full server control as if a monitor were plugged directly into your server, while everything runs securely over SSH in the background.

On first launch, an **interactive demo Linux server (`prod-eu-west-01`)** is preconfigured so you can immediately explore the terminal, SFTP explorer, remote editor, real-time metrics, `systemd`, Docker, Linux security audit, and AI Copilot without needing a remote host.

## Key Features

### SSH Terminal, SFTP & Remote Code Editor
- **SSH Connection Manager & Session Environments**: group servers by environment, customize tab colors, and authenticate with password (locally encrypted via OS keychain / DPAPI), private keys (`Ed25519` / `RSA`, with automatic `~/.ssh/id_*` fallback), or OpenSSH Agent. Define multiple **session environments** per server (initial working directory synced with SFTP, `export KEY=VALUE` variables, and startup scripts such as `source .venv/bin/activate`, `conda activate`, or `docker compose ps`).
- **Native `~/.ssh/config` Integration**: automatic discovery of `Host` blocks (including `Host *`, `IdentityFile`, `Include`), OpenSSH-safe custom metadata comments (`# termind:name=...`, `# termind:group=...`, `# termind:color=...`), non-destructive surgical updates with `.termind.bak` backups, and a built-in raw config editor.
- **GPU-Accelerated Terminal, Cross-Server Split & Resizable Panels (`xterm.js` + WebGL)**: persistent multi-tab sessions across view switches, side-by-side **split terminal** (even across **2 distinct servers**), resizable Sidebar / SFTP / Split / AI panels, `TCP_NODELAY`, fire-and-forget IPC, built-in search (`Ctrl+Shift+F`), smart `Ctrl+C`/`V` & right-click copy/paste.
- **Command Macros & Shortcuts (`Ctrl+Shift+M`)**: save single commands or multi-line scripts (global or per-server), bind custom keyboard shortcuts (`Ctrl+Alt+1`…), and choose between auto-execute or editable insertion.
- **Encrypted Terminal Password Vault (`Ctrl+Shift+P`)**: store terminal passwords (`sudo`, databases, SSH passphrases, API tokens) encrypted via OS `safeStorage` / DPAPI. Inject silently into the active PTY directly from the Electron main process (or via custom shortcuts) — plaintext secrets never enter the renderer or audit logs.
- **MobaXterm-style SFTP Explorer & CodeMirror 6 Editor**: bidirectional **Terminal ↔ SFTP** directory sync (OSC 7 / prompt tracking + `cd` to terminal), drag-and-drop upload, download, mkdir/rename/delete, and syntax-highlighted editing (`Ctrl+S` direct SFTP save).

### Hybrid Real-Time Monitoring & Server Administration
- **Dual Telemetry Modes**:
  | Mode | Server Setup | Interval | Transport |
  | :--- | :--- | :--- | :--- |
  | **Agentless (SSH)** *(default)* | None | ~3.5 s | Single batched POSIX probe (`/proc`, `df`, network) multiplexed over SSH |
  | **Termind Agent** *(optional, 1-click)* | `termind-agent.py` (Python 3 stdlib) | 500–750 ms | Listens on `127.0.0.1:47291` only, queried through an SSH loopback tunnel (`forwardOut`, **zero exposed ports**) |
- **Live System Dashboard**: global & per-core CPU, RAM / Cache / Buffers / Swap breakdown, disk partitions & I/O rates, RX/TX network throughput, uptime, and thermal sensors.
- **Processes, `systemd` & Docker**: sortable process table (`SIGTERM`/`SIGKILL`), `systemd` service control (`start`/`stop`/`restart`/`reload` + `journalctl` viewer), and Docker container management (stats, logs, and 1-click `docker exec` terminal tab).

### Linux Security Audit
- Dedicated **Security** tab computing a **0–100 score (Grade A–F)**, severity filters, **Markdown report export**, and 1-click **Fix with AI** remediation:
  - **Listening Ports (`ss -tulnp`)**: distinguishes network-exposed (`0.0.0.0`) vs local (`127.0.0.1`) ports and flags exposed sensitive services (FTP, Telnet, SMB, MySQL, PostgreSQL, Redis, Docker API, Elasticsearch, Memcached, MongoDB).
  - **Firewall**: automatic detection of `UFW`, `firewalld`, `nftables`, and `iptables`.
  - **`sshd_config` Audit**: checks `PermitRootLogin`, `PasswordAuthentication`, `PubkeyAuthentication`, `PermitEmptyPasswords`, `MaxAuthTries`, `X11Forwarding`.
  - **Fail2ban & SSH Intrusion Attempts (48h)**: active jails, banned IPs, top attacking IPs (`journalctl` / `auth.log`), and recent logins (`last`).
  - **Privileged Accounts & Access**: UID 0 accounts, `sudo`/`wheel`/`docker` group members, interactive shells, empty-password accounts, and `authorized_keys` count.
  - **Kernel Hardening (`sysctl`) & MAC**: checks CIS kernel flags (`tcp_syncookies`, ASLR `randomize_va_space`, `accept_redirects`, `rp_filter`, `kptr_restrict`, protected hardlinks/symlinks), **AppArmor / SELinux** status, auto-updates, and pending reboot detection.
  - **TLS / SSL Certificates & File Permissions**: scans Let's Encrypt / Nginx certs for upcoming expiration (`< 21 days`) and audits critical file permissions (`/etc/shadow`, `/etc/sudoers`, `sshd_config`, `~/.ssh`).
  - **Security Updates**: supports `apt`, `dnf`, `yum`, `apk`, and `pacman`.

### Multi-Provider AI Copilot with Human-in-the-Loop Safety
- Works with **Ollama (local)** (with automatic model discovery), **OpenAI & OpenAI-compatible APIs** (OpenRouter, Groq, Mistral, DeepSeek, LM Studio, vLLM), **Anthropic Claude**, and **Google Gemini**.
- **15 Real Administration Tools**: system overview, read/write shell commands, SFTP directory/file ops, **sudo file writing** (`write_file` with `use_sudo`, powered by Vault / approval sudo auth), processes, `systemd`, Docker, and full security audit.
- **Live Execution Transparency**: clear visual distinction between **AI Model Thinking**, **Running on Server** (with **live streaming stdout/stderr**, duration, exit code, `No limit` timeout toggle, and per-command **Kill** button), and **Awaiting Your Approval**, plus **Stop**, **Retry**, and **`+10` / `+25` steps** continuation controls.
- **Multi-Session Persistent History**: create, rename, and switch between multiple AI conversations per server profile.
- **3 Autonomy Modes**: **Hybrid** *(recommended — auto read-only diagnostics, manual approval for changes)*, **Strict** *(approval on every tool)*, and **Autopilot** *(automatic except permanent critical safety guardrails)*.

### Full Untruncated Audit Logs & Language Packs
- **Logs & Audit (`Ctrl+Shift+L`)**: rotating local JSONL logs (`%APPDATA%/termind/termind-data/logs/termind-YYYY-MM-DD.jsonl`) recording commands, exit codes, durations, full `STDOUT`/`STDERR`, raw HTTP errors, and stack traces with automatic secret redaction.
- **Language Packs**: ships with **English (default)** and **French (`EN` / `FR` switcher in the titlebar)** via modular packs in `src/renderer/i18n/locales/`.

## Installation & Quick Start

### Prerequisites
- **Node.js** 22+
- **pnpm** 10+

```bash
git clone https://github.com/Thefirstalpha/termind.git
cd termind
pnpm install

# Development mode (Vite HMR + Electron)
pnpm dev

# Production build + launch desktop app
pnpm start
```

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + A` | Toggle AI Copilot panel |
| `Ctrl + Shift + M` | Open Command Macros & Shortcuts palette |
| `Ctrl + Shift + P` | Open Encrypted Terminal Password Vault |
| `Ctrl + Alt + 1..9` | Trigger bound macros or inject saved terminal passwords |
| `Ctrl + Shift + L` | Open / close Logs & Audit viewer |
| `Ctrl + Shift + F` | Search inside the active terminal |
| `Ctrl + C` / `Ctrl + V` | Smart copy (when selected, else `SIGINT`) / native paste in terminal |
| `Ctrl + S` | Save the active remote file back to the server (SFTP) |

## Security & Contributing

- See [SECURITY.md](SECURITY.md) for the security architecture and vulnerability reporting policy.
- See [CONTRIBUTING.md](CONTRIBUTING.md) for project layout, adding new language packs, and pull request checks.

## License

Distributed under the [MIT](LICENSE) License.
