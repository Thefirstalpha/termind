<p align="center">
  <img src="resources/icons/icon.png" alt="Termind Logo" width="128" height="128" />
</p>

<h1 align="center">Termind</h1>

<p align="center">
  <strong>Your all-in-one Linux server cockpit — Terminal, File Explorer, Live Monitoring, Security Audit, and AI Assistant in one modern desktop app.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-Desktop-22d3ee?style=flat-square" alt="Desktop" />
  <img src="https://img.shields.io/badge/Languages-EN%20%7C%20FR-818cf8?style=flat-square" alt="Languages EN FR" />
  <img src="https://img.shields.io/badge/License-MIT-34d399?style=flat-square" alt="MIT License" />
</p>

---

## Why Termind?

Managing a Linux server usually means juggling multiple windows: a terminal for commands, a separate tool for file transfers, another window for logs, and manual commands just to check CPU, memory, or security status.

**Termind** brings everything together in a single, clean dark interface — giving you a visual, real-time view of your servers as if a screen were plugged directly into them, while everything runs securely over SSH in the background.

Want to try it right away? Termind includes a **built-in interactive Demo Server** so you can explore every feature on first launch without connecting a real machine.

---

## What You Can Do with Termind

### Fast Multi-Tab Terminal & Split View
- **Multiple Tabs & Side-by-Side Split**: open several shells on the same host or place **two different servers side by side** in resizable panes.
- **Smooth, Responsive Experience**: hardware-accelerated rendering, instant search (`Ctrl+Shift+F`), smart copy/paste (`Ctrl+C`/`V` and right-click).
- **Session Environments**: configure reusable connection profiles that automatically open in the right folder, load environment variables, and run startup commands (such as activating a virtual environment).
- **Native SSH Config Support**: automatically discovers your existing `~/.ssh/config` hosts, lets you assign custom names and colors, and safely updates the file with automatic backups.

### Synced File Explorer & Built-in Editor
- **Effortless File Management**: browse remote folders alongside your terminal with automatic directory sync, drag-and-drop uploads, downloads, rename, and delete.
- **Edit Files Directly**: open config files, scripts, and logs with syntax highlighting and save straight back to your server with `Ctrl+S`.

### Command Macros & Encrypted Password Vault
- **Command Macros (`Ctrl+Shift+M`)**: save frequently used commands or multi-line scripts, assign custom keyboard shortcuts, and run or insert them in one click.
- **Encrypted Password Vault (`Ctrl+Shift+P`)**: securely store terminal passwords (`sudo`, database passwords, API tokens) encrypted using your operating system's native keychain. Inject them silently into the terminal without ever exposing them in plain text or logs.

### Real-Time System Monitoring & Administration
- **Instant Health Overview**: track CPU (overall and per core), memory & swap, disk usage & I/O, network traffic, uptime, and temperature in real time.
- **Works Out of the Box — No Setup Required**: starts monitoring immediately over SSH, with an optional 1-click lightweight agent for ultra-fast 500ms updates over a private SSH tunnel (zero open ports).
- **Visual Server Controls**: inspect and stop processes, start/stop/restart system services with live logs, and manage containers with 1-click shell access.

### Built-in Security Audit
- **One-Click Security Score (0–100, Grade A–F)** with clear, actionable recommendations and Markdown report export:
  - Exposed network ports vs local-only services
  - Firewall status and active rules
  - SSH configuration hardening checks
  - Intrusion attempts & brute-force protection
  - Privileged accounts, kernel hardening, SSL/TLS certificate expiration, sensitive file permissions, and pending security updates

### AI Assistant with Human-in-the-Loop Safety
- **Connect Your Preferred AI**: works with local models as well as major cloud AI providers.
- **Real Diagnostics & Guided Fixes**: ask the assistant to check server health, investigate errors, audit security, or update config files (including `sudo` support).
- **Always Under Your Control**: read-only diagnostics run automatically while every system change waits for your explicit approval — with live command output, editable commands, `No limit` mode for long tasks, per-command **Kill**, **Stop**, and **Retry** controls.
- **Persistent Multi-Session History**: keep separate AI conversations per server and pick up right where you left off.

### Complete Audit Logs, Themes & Multi-Language Interface
- **Full Activity Trace (`Ctrl+Shift+L`)**: inspect complete, untruncated command outputs and errors with automatic secret redaction and one-click export.
- **5 Built-in Color Themes**: switch between Midnight Cyan, Emerald Ops, Solar Amber, Nebula Violet, and Nord Frost — syncing both the UI and terminal palette.
- **English & French Included**: English by default, with a first-launch setup popup to pick your language, theme, and optional Demo Pack.

---

## Getting Started

### Requirements
- **Node.js** 22 or newer
- **pnpm** 10 or newer

```bash
git clone https://github.com/Thefirstalpha/termind.git
cd termind
pnpm install

# Launch in development mode
pnpm dev

# Build and start the desktop app
pnpm start
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + Shift + A` | Toggle AI Assistant panel |
| `Ctrl + Shift + M` | Open Command Macros palette |
| `Ctrl + Shift + P` | Open Encrypted Password Vault |
| `Ctrl + Alt + 1..9` | Trigger custom macro or password shortcuts |
| `Ctrl + Shift + L` | Open / close Logs & Audit viewer |
| `Ctrl + Shift + F` | Search in active terminal |
| `Ctrl + C` / `Ctrl + V` | Smart copy / paste in terminal |
| `Ctrl + S` | Save active remote file |

---

## Security & Contributing

- Read [SECURITY.md](SECURITY.md) for details on encryption, isolation, and reporting vulnerabilities.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) if you would like to contribute code or add a new language pack.

## License

Released under the [MIT](LICENSE) License.
