import type { AiAutonomyMode, CommandRiskLevel } from './types';

export interface CommandClassification {
  level: CommandRiskLevel;
  reason: string;
}

const CRITICAL_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  { regex: /\brm\s+[^\n]*(-[a-zA-Z]*r[a-zA-Z]*f|-[a-zA-Z]*f[a-zA-Z]*r|-r\s+-f|-f\s+-r)\s+['"]?\/(?:\s|$|\*|(?:etc|var|usr|bin|sbin|lib|boot|home|root)(?:\/|\s|$|['"]))/, reason: 'Suppression récursive destructrice sur une partition critique' },
  { regex: /\brm\s+[^\n]*--no-preserve-root/, reason: 'Suppression de la racine système (--no-preserve-root)' },
  { regex: /\bmkfs(\.[a-z0-9]+)?\b/, reason: 'Formatage de système de fichiers (mkfs)' },
  { regex: /\bdd\s+[^\n]*\bof=\/dev\//, reason: 'Écriture bas-niveau directe sur un périphérique disque (dd)' },
  { regex: /\b(wipefs|fdisk|parted|gdisk|shred)\b/, reason: 'Modification ou effacement de table de partitions / disque' },
  { regex: /\b(shutdown|reboot|poweroff|halt)\b/, reason: 'Arrêt ou redémarrage du serveur' },
  { regex: /\binit\s+[06]\b/, reason: 'Changement de runlevel vers arrêt/redémarrage' },
  { regex: /\bsystemctl\s+(poweroff|reboot|halt)\b/, reason: 'Arrêt ou redémarrage via systemd' },
  { regex: /:\(\)\s*\{\s*:\|:\s*&\s*\}\s*;\s*:/, reason: 'Fork bomb détectée' },
  { regex: />\s*\/dev\/(sd[a-z]|nvme|vd[a-z]|hd[a-z])/, reason: 'Redirection destructive vers un périphérique bloc' },
  { regex: /\bchmod\s+-R\s+777\s+\/($|\s)/, reason: 'Modification récursive dangereuse des permissions racine' },
  { regex: /\b(iptables\s+-F|ufw\s+disable|ufw\s+--force\s+reset)\b/, reason: 'Désactivation du pare-feu (risque de perte d’accès SSH)' },
  { regex: /\bkill\s+-9\s+(-1|1)\b/, reason: 'Arrêt forcé du processus init / de tous les processus' },
];

const SAFE_READ_COMMANDS = new Set([
  'ls', 'll', 'la', 'dir', 'pwd', 'cat', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg',
  'wc', 'sort', 'uniq', 'cut', 'tr', 'column', 'nl', 'awk',
  'df', 'du', 'free', 'uptime', 'uname', 'hostname', 'hostnamectl', 'whoami', 'id', 'groups',
  'ps', 'lscpu', 'lsblk', 'lsmem', 'lsusb', 'lspci', 'lsof', 'stat', 'file', 'which', 'whereis',
  'date', 'timedatectl', 'last', 'who', 'w', 'dmesg', 'nproc', 'getent', 'env', 'printenv',
  'ss', 'netstat', 'dig', 'nslookup', 'traceroute', 'mtr', 'journalctl', 'findmnt', 'mount',
  'sensors', 'lsmod', 'sysctl', 'md5sum', 'sha256sum', 'readlink', 'realpath', 'basename', 'dirname',
]);

function isSafeSingleStage(stage: string): boolean {
  const trimmed = stage.trim();
  if (!trimmed) return false;
  // Block subshells, command substitution, redirects, backgrounding
  if (/[><`]|(\$\()|(\beval\b)|(\bexec\b)/.test(trimmed)) return false;

  const tokens = trimmed.split(/\s+/);
  let cmd = tokens[0];
  let rest = tokens.slice(1);

  // Strip optional safe sudo only if checking status (otherwise moderate)
  if (cmd === 'sudo') {
    return false;
  }

  if (cmd === 'systemctl') {
    const sub = rest.find((t) => !t.startsWith('-'));
    return Boolean(sub && ['status', 'list-units', 'list-unit-files', 'is-active', 'is-enabled', 'is-failed', 'show', 'cat', 'list-timers'].includes(sub));
  }

  if (cmd === 'docker') {
    const sub = rest.find((t) => !t.startsWith('-'));
    return Boolean(sub && ['ps', 'logs', 'inspect', 'images', 'info', 'version', 'stats', 'network', 'volume', 'port', 'top'].includes(sub) && !rest.includes('rm') && !rest.includes('prune') && !rest.includes('create'));
  }

  if (cmd === 'ip') {
    const sub = rest.find((t) => !t.startsWith('-'));
    return Boolean(sub && ['a', 'addr', 'address', 'r', 'route', 'l', 'link', 'neigh', 'rule'].includes(sub) && !rest.some((t) => ['add', 'del', 'delete', 'set', 'flush', 'change', 'replace'].includes(t)));
  }

  if (cmd === 'find') {
    return !rest.some((t) => ['-delete', '-exec', '-execdir', '-ok', '-fprint', '-fprintf'].includes(t));
  }

  if (cmd === 'sed') {
    return !rest.some((t) => t === '-i' || t.startsWith('-i'));
  }

  if (cmd === 'top') {
    return rest.some((t) => t.includes('b')) && rest.some((t) => t.includes('n'));
  }

  if (cmd === 'ping') {
    return rest.includes('-c');
  }

  if (cmd === 'sysctl') {
    return !rest.some((t) => t === '-w' || t === '-p' || t.includes('='));
  }

  if (cmd === 'ufw') {
    return rest[0] === 'status';
  }

  if (cmd === 'crontab') {
    return rest.includes('-l') && !rest.includes('-r') && !rest.includes('-e');
  }

  if (cmd === 'nginx' || cmd === 'apache2ctl') {
    return rest.includes('-t') || rest.includes('-v') || rest.includes('-V');
  }

  return SAFE_READ_COMMANDS.has(cmd);
}

export function classifyShellCommand(command: string): CommandClassification {
  const normalized = command.trim();
  if (!normalized) {
    return { level: 'read', reason: 'Commande vide' };
  }

  for (const { regex, reason } of CRITICAL_PATTERNS) {
    if (regex.test(normalized)) {
      return { level: 'critical', reason };
    }
  }

  // Disallow command chaining with ; or && or || or newlines for auto-read classification
  if (/[;\n]|&&|\|\|/.test(normalized)) {
    return { level: 'moderate', reason: 'Enchaînement de commandes — validation recommandée' };
  }

  // Split pipeline stages (single |)
  const stages = normalized.split('|');
  if (stages.every(isSafeSingleStage)) {
    return { level: 'read', reason: 'Commande de diagnostic en lecture seule' };
  }

  return { level: 'moderate', reason: 'Commande pouvant modifier l’état du serveur' };
}

export function classifyAiTool(
  toolName: string,
  args: Record<string, unknown>
): CommandClassification {
  switch (toolName) {
    case 'get_system_overview':
    case 'list_directory':
    case 'read_file':
    case 'list_processes':
    case 'list_services':
    case 'get_service_logs':
    case 'list_docker_containers':
    case 'get_docker_logs':
    case 'get_security_audit':
      return { level: 'read', reason: 'Outil d’inspection en lecture seule' };

    case 'run_read_command':
    case 'run_command': {
      const cmd = String(args.command ?? '');
      return classifyShellCommand(cmd);
    }

    case 'write_file': {
      const filePath = String(args.path ?? '');
      const useSudo = Boolean(args.use_sudo);
      if (/^\/(etc\/(passwd|shadow|sudoers|fstab|ssh\/sshd_config)|boot\/)/.test(filePath)) {
        return {
          level: 'critical',
          reason: `Modification${useSudo ? ' sudo' : ''} d’un fichier système critique (${filePath})`,
        };
      }
      return {
        level: 'moderate',
        reason: useSudo
          ? `Écriture privilégiée (sudo) du fichier ${filePath}`
          : `Écriture du fichier ${filePath}`,
      };
    }

    case 'manage_service': {
      const action = String(args.action ?? '');
      const svc = String(args.service ?? '');
      if (action === 'stop' && /^(ssh|sshd|networking|systemd-networkd|NetworkManager)$/i.test(svc)) {
        return { level: 'critical', reason: `Arrêt du service réseau/SSH critique (${svc})` };
      }
      return { level: 'moderate', reason: `Action systemd (${action}) sur ${svc}` };
    }

    case 'manage_docker':
      return { level: 'moderate', reason: `Action Docker (${String(args.action ?? '')}) sur ${String(args.container ?? '')}` };

    case 'kill_process': {
      const pid = Number(args.pid ?? 0);
      if (pid <= 1) {
        return { level: 'critical', reason: `Signal vers un PID système critique (${pid})` };
      }
      return { level: 'moderate', reason: `Envoi du signal ${String(args.signal ?? 'SIGTERM')} au PID ${pid}` };
    }

    default:
      return { level: 'moderate', reason: 'Action système' };
  }
}

export function requiresUserApproval(
  autonomyMode: AiAutonomyMode,
  riskLevel: CommandRiskLevel
): boolean {
  if (riskLevel === 'critical') return true; // ALWAYS require approval on critical actions!
  if (autonomyMode === 'strict') return true;
  if (autonomyMode === 'hybrid') return riskLevel !== 'read';
  // autopilot
  return false;
}
