# Contribuer à Termind

Merci de votre intérêt pour **Termind** ! Voici comment démarrer un environnement de développement local propre.

## Prérequis

- **Node.js** 22+ (testé sur Node 24)
- **pnpm** 10+
- **Python 3** (uniquement pour vérifier la syntaxe de `resources/agent/termind-agent.py`)

## Installation & commandes utiles

```bash
pnpm install
pnpm dev          # Lance Vite (HMR) + Electron en mode développement
pnpm typecheck    # Vérification TypeScript complète (renderer + main)
pnpm build        # Build production Vite + bundles Electron (main & preload)
pnpm start        # Build production + lancement de l'application desktop
```

## Structure du projet

```text
termind/
├── resources/
│   ├── agent/termind-agent.py      # Agent Linux léger (Python 3 stdlib, loopback 127.0.0.1:47291)
│   └── icons/                      # Icônes de l'application (PNG / ICO)
├── scripts/
│   ├── build-electron.mjs          # Build esbuild du processus main & preload
│   └── launch-electron.mjs         # Lanceur Electron sécurisé (nettoie ELECTRON_RUN_AS_NODE)
├── src/
│   ├── shared/                     # Types partagés & classifieur de sécurité IA
│   ├── main/                       # Processus principal Electron (SSH, SFTP, Démo, Logs, IA, Store)
│   └── renderer/                   # Interface React 19 + xterm.js + CodeMirror 6
└── .github/workflows/ci.yml        # Pipeline CI GitHub Actions
```

## Avant d'ouvrir une Pull Request

1. Vérifiez que `pnpm typecheck` et `pnpm build` passent sans erreur.
2. Si vous modifiez `resources/agent/termind-agent.py`, vérifiez avec `python -m py_compile resources/agent/termind-agent.py`.
3. N'incluez jamais de clés SSH, fichiers `.env`, ou journaux `.jsonl` dans vos commits.
