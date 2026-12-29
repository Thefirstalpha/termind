# Contributing to Termind

Thank you for your interest in **Termind**! Here is how to set up a clean local development environment.

## Prerequisites

- **Node.js** 22+ (tested on Node 24)
- **pnpm** 10+
- **Python 3** (only needed to syntax-check `resources/agent/termind-agent.py`)

## Setup & Commands

```bash
pnpm install
pnpm dev          # Start Vite (HMR) + Electron in development mode
pnpm typecheck    # Full TypeScript check (renderer + Electron main)
pnpm build        # Production Vite build + Electron main & preload bundles
pnpm start        # Production build + launch desktop app
```

## Project Structure

```text
termind/
├── resources/
│   ├── agent/termind-agent.py      # Lightweight Linux agent (Python 3 stdlib, loopback 127.0.0.1:47291)
│   └── icons/                      # App icons (SVG / PNG / ICO)
├── scripts/
│   ├── build-electron.mjs          # esbuild bundler for Electron main & preload
│   └── launch-electron.mjs         # Safe Electron launcher (strips ELECTRON_RUN_AS_NODE)
├── src/
│   ├── shared/                     # Shared TypeScript types, env helpers & AI safety classifier
│   ├── main/                       # Electron main process (SSH, SFTP, Demo, Logs, AI, Encrypted Store)
│   └── renderer/                   # React 19 UI + xterm.js (WebGL) + CodeMirror 6 + i18n language packs
└── .github/workflows/ci.yml        # GitHub Actions CI workflow
```

## Adding a New Language Pack

1. Copy `src/renderer/i18n/locales/en.ts` to `src/renderer/i18n/locales/<code>.ts` (for example `es.ts` or `de.ts`).
2. Translate the strings while keeping the `TranslationDict` type intact.
3. Register the new pack in `LANGUAGE_PACKS` inside `src/renderer/i18n/index.tsx`.

## Pull Request Checklist

1. Ensure `pnpm typecheck` and `pnpm build` exit with code `0`.
2. If you touch `resources/agent/termind-agent.py`, run `python -m py_compile resources/agent/termind-agent.py`.
3. Never commit SSH keys, `.env` files, `secrets.json`, or `.jsonl` audit logs.
