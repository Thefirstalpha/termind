<p align="center">
  <img src="resources/icons/icon.png" alt="Logo Termind" width="128" height="128" />
</p>

<h1 align="center">Termind</h1>

<p align="center">
  <strong>Cockpit d'administration serveur Linux tout-en-un : Terminal SSH multi-onglets, SFTP synchronisé, Monitoring temps réel, Audit Sécurité, Journaux complets et Copilote IA.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Electron-Desktop-22d3ee?style=flat-square&logo=electron&logoColor=white" alt="Electron" />
  <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178c6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/License-MIT-34d399?style=flat-square" alt="MIT License" />
</p>

---

## Présentation

**Termind** réunit dans une seule interface desktop sombre, inspirée de **Windows Terminal**, **MobaXterm** et **Grafana**, tout ce dont un administrateur système a besoin pour piloter ses serveurs Linux — comme si un écran était branché directement sur la machine alors que tout transite en arrière-plan par SSH.

Dès le premier lancement, un **serveur Linux de démonstration interactif (`prod-eu-west-01`)** est préconfiguré pour explorer l'ensemble des fonctionnalités (terminal, SFTP, éditeur, métriques temps réel, `systemd`, Docker, audit sécurité et Copilote IA) sans serveur distant requis.

## Fonctionnalités principales

### Terminal SSH, SFTP & Éditeur intégré
- **Gestionnaire de connexions SSH & Environnements** : profils regroupés par environnement, couleurs d'onglets, authentification par mot de passe (chiffré localement via `safeStorage`/DPAPI), clé privée (`Ed25519`/`RSA`) ou agent OpenSSH. Chaque serveur peut définir plusieurs **environnements de session** (dossier initial synchronisé avec SFTP, variables `export KEY=VALUE` et script de démarrage ex. `source .venv/bin/activate`, `conda activate`, `docker compose ps`).
- **Intégration native `~/.ssh/config`** : découverte automatique des blocs `Host` (avec `Host *`, `IdentityFile`, `Include`), noms personnalisés compatibles OpenSSH via commentaires (`# termind:name=...`, `# termind:group=...`, `# termind:color=...`), mise à jour chirurgicale non destructive avec sauvegarde `.termind.bak` et éditeur brut intégré.
- **Macros & Raccourcis de commandes (`Ctrl+Shift+M`)** : enregistrez des commandes simples ou scripts multi-lignes (globaux ou dédiés à un serveur), assignez-leur des raccourcis clavier personnalisés (`Ctrl+Alt+1`…) et choisissez l'exécution automatique ou l'insertion éditable dans le terminal.
- **Coffre de mots de passe terminal (`Ctrl+Shift+P`)** : sauvegardez vos mots de passe (`sudo`, bases de données, passphrases SSH, tokens API) chiffrés localement par le trousseau OS (`safeStorage` / DPAPI), puis injectez-les silencieusement dans le terminal actif (ou via un raccourci clavier dédié) sans jamais exposer le secret en clair dans l'interface ni dans les journaux d'audit.
- **Terminal multi-onglets, split multi-serveurs & redimensionnement (`xterm.js`)** : sessions persistantes entre les changements de vues, affichage de 2 terminaux côte à côte (y compris sur 2 serveurs distincts), panneaux redimensionnables (serveurs, SFTP, split, IA), recherche intégrée (`Ctrl+Shift+F`), copier/coller (`Ctrl+C`/`V` intelligent et clic droit), redimensionnement PTY automatique.
- **Explorateur SFTP façon MobaXterm** : synchronisation bidirectionnelle **Terminal ↔ SFTP** (suivi automatique des `cd` via OSC 7 / prompt, et bouton `cd` vers le terminal), téléversement / glisser-déposer, téléchargement, création et suppression.
- **Éditeur CodeMirror 6 intégré** : coloration syntaxique (Nginx, YAML, Dockerfile, Bash, Python, JSON, JS/TS, `.conf`/`.service`, SQL, Markdown) et sauvegarde directe `Ctrl+S` via SFTP.

### Supervision hybride & Administration
- **Double mode de télémétrie** :
  | Mode | Installation serveur | Cadence | Mécanisme |
  | :--- | :--- | :--- | :--- |
  | **Sans agent (SSH)** *(défaut)* | Aucune | ~2 s | Sonde POSIX unique `/proc`, `df`, réseau multiplexée sur SSH |
  | **Agent Termind** *(optionnel, 1 clic)* | `termind-agent.py` (Python 3 stdlib) | 500–750 ms | Écoute uniquement sur `127.0.0.1:47291`, interrogé via tunnel SSH (`forwardOut`, **zéro port ouvert**) |
- **Tableau de bord temps réel** : charge CPU globale et par cœur, répartition RAM/Cache/Buffers/Swap, partitions disques & débits I/O, interfaces réseau RX/TX, uptime et température.
- **Processus, `systemd` & Docker** : table triable des processus (`SIGTERM`/`SIGKILL`), gestion des services `systemd` (`start`/`stop`/`restart`/`reload` + visionneuse `journalctl`), et gestion Docker (statistiques, logs et ouverture de shell `docker exec` dans un onglet terminal).

### Audit & Sécurité serveur Linux
- Onglet dédié **Sécurité** par serveur calculant un **score sur 100 (A à F)** et des alertes actionnables :
  - **Ports en écoute (`ss -tulnp`)** : distinction immédiate entre ports exposés réseau (`0.0.0.0`) et locaux (`127.0.0.1`), alerte sur les services sensibles (Redis, PostgreSQL, MySQL, etc.).
  - **Pare-feu** : détection automatique `UFW`, `firewalld` ou `iptables`, politique par défaut et règles actives.
  - **Audit `sshd_config`** : vérification de `PermitRootLogin`, `PasswordAuthentication`, `PubkeyAuthentication`, `PermitEmptyPasswords`, `MaxAuthTries`, `X11Forwarding`.
  - **Fail2ban & tentatives SSH (48h)** : état des jails, IP bannies, regroupement des IP attaquantes (`journalctl`/`auth.log`) et dernières connexions (`last`).
  - **Mises à jour de sécurité** : détection `apt` / `dnf` / `yum` des paquets sécurité en attente.
  - Bouton **Corriger / Analyser avec l'IA** sur chaque point de vigilance.

### Copilote IA multi-fournisseurs avec sécurité hybride
- Compatible **Ollama (local)** (avec détection automatique des modèles installés), **OpenAI & endpoints compatibles** (OpenRouter, Groq, Mistral, DeepSeek, LM Studio, vLLM), **Anthropic Claude** et **Google Gemini**.
- **15 outils d'administration réels** (métriques, audit sécurité, commandes, SFTP, fichiers, processus, `systemd`, Docker).
- **Sessions multiples & historique persistant** : créez plusieurs conversations IA par serveur, renommez-les ou basculez de l'une à l'autre ; l'historique complet (messages, résultats d'outils et contexte modèle) est sauvegardé localement et restauré automatiquement à la reconnexion.
- **Contrôle d'autonomie en 3 modes** :
  - **Hybride *(recommandé)*** : diagnostic lecture seule automatique, validation humaine obligatoire (avec édition possible de la commande) pour toute modification.
  - **Strict** : validation sur chaque outil.
  - **Autopilote** : exécution directe avec **garde-fou permanent** bloquant les commandes destructrices critiques (`rm -rf /`, `mkfs`, `dd`, `reboot`, arrêt SSH/pare-feu, fichiers critiques `/etc/shadow`).

### Journaux & Audit complets (sans troncature)
- Vue **Journaux & Audit** (`Ctrl+Shift+L`) et fichiers rotatifs locaux (`%APPDATA%/termind/termind-data/logs/termind-AAAA-MM-JJ.jsonl`).
- Trace complète de toutes les commandes exécutées (`pty`, `exec`, `ai_tool`, `admin`, `security`), avec code retour, durée, `STDOUT`/`STDERR` complets, erreurs HTTP brutes non tronquées et stack traces.
- Filtres multi-critères, copie complète en 1 clic et export `.log` / `.jsonl`.

## Installation & Démarrage

### Prérequis
- **Node.js** 22+
- **pnpm** 10+

```bash
git clone https://github.com/<votre-utilisateur>/termind.git
cd termind
pnpm install

# Mode développement (Vite HMR + Electron)
pnpm dev

# Build production + lancement desktop
pnpm start
```

## Raccourcis clavier

| Raccourci | Action |
| :--- | :--- |
| `Ctrl + Shift + A` | Afficher / masquer le panneau Copilote IA |
| `Ctrl + Shift + M` | Ouvrir la palette de Macros & Raccourcis de commandes |
| `Ctrl + Shift + P` | Ouvrir le Coffre de mots de passe terminal chiffré |
| `Ctrl + Alt + 1..9` | Exécuter directement vos macros ou injecter vos mots de passe assignés à un raccourci |
| `Ctrl + Shift + L` | Ouvrir / fermer la vue Journaux & Audit |
| `Ctrl + Shift + F` | Rechercher dans le terminal actif |
| `Ctrl + Shift + C` / `V` | Copier / coller dans le terminal |
| `Ctrl + S` | Enregistrer le fichier distant actif sur le serveur (SFTP) |

## Sécurité & Contribution

- Consultez [SECURITY.md](SECURITY.md) pour le détail des mécanismes de sécurité.
- Consultez [CONTRIBUTING.md](CONTRIBUTING.md) pour la structure du code et les scripts de vérification.

## Licence

Distribué sous licence [MIT](LICENSE).
