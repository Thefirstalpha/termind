# Politique de sécurité — Termind

## Architecture de sécurité intégrée

Termind est conçu pour administrer des serveurs Linux de production avec un niveau de protection élevé par défaut :

1. **Isolation Electron stricte** : `contextIsolation: true`, `nodeIntegration: false`, exposition exclusive via `contextBridge` (`src/main/preload.ts`).
2. **Stockage local chiffré des secrets** : les mots de passe SSH, passphrases de clés privées et clés API IA sont chiffrés localement à l'aide d'Electron `safeStorage` (Windows DPAPI / macOS Keychain / Linux Secret Service) dans `%APPDATA%/termind/termind-data/secrets.json` (jamais enregistrés dans le dépôt).
3. **Agent de télémétrie sans port exposé** : le démon optionnel `resources/agent/termind-agent.py` écoute **exclusivement** sur `127.0.0.1:47291` et est interrogé via un tunnel SSH chiffré (`forwardOut`). Aucune règle pare-feu entrante n'est requise.
4. **Garde-fous du Copilote IA (`src/shared/safety.ts`)** :
   - **Mode Hybride (défaut)** : les outils lecture seule s'exécutent librement pour diagnostiquer ; toute commande ou écriture modifiant le serveur exige une approbation humaine explicite (avec édition possible de la commande avant exécution).
   - **Garde-fou critique permanent** : même en mode Autopilote, les commandes destructrices critiques (`rm -rf /`, `mkfs`, `dd of=/dev/...`, `reboot`/`shutdown`, désactivation pare-feu, écriture dans `/etc/shadow`, `/etc/sudoers`, `/etc/ssh/sshd_config`) requièrent **toujours** une confirmation manuelle.
5. **Audit & masquage dans les journaux** : les clés privées PEM, tokens Bearer et clés API sont automatiquement masqués avant écriture dans les journaux `.jsonl`, et la saisie après un prompt `password:` / `passphrase:` n'est pas enregistrée dans la trace du terminal.

## Signaler une vulnérabilité

Si vous découvrez une faille de sécurité, merci de **ne pas ouvrir d'issue publique** contenant un exploit reproductible. Utilisez les **GitHub Security Advisories** (onglet *Security → Report a vulnerability*) ou contactez directement le mainteneur du dépôt.
