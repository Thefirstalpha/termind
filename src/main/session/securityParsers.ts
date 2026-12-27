import type {
  AuthFailureAttacker,
  Fail2banInfo,
  Fail2banJail,
  FirewallInfo,
  ListeningPort,
  RecentLogin,
  SecurityAuditSnapshot,
  SecurityFinding,
  SecurityUpdatesInfo,
  SshAuditRule,
} from '../../shared/types';

/**
 * Single batched read-only Linux security audit probe (agentless over SSH).
 * Works across Debian/Ubuntu, RHEL/Rocky/Fedora, Arch and Alpine gracefully.
 */
export const SECURITY_AUDIT_PROBE_COMMAND = `sh -c '
echo "===PORTS==="
ss -tulnp 2>/dev/null || netstat -tulnp 2>/dev/null || true
echo "===UFW==="
(ufw status verbose 2>/dev/null || sudo -n ufw status verbose 2>/dev/null) || echo "__NO_UFW__"
echo "===FIREWALLD==="
(firewall-cmd --state 2>/dev/null && firewall-cmd --list-all 2>/dev/null) || echo "__NO_FIREWALLD__"
echo "===IPTABLES==="
(iptables -S INPUT 2>/dev/null || sudo -n iptables -S INPUT 2>/dev/null) | head -n 40 || true
echo "===SSHD==="
(sshd -T 2>/dev/null || sudo -n sshd -T 2>/dev/null || grep -hEv "^\\s*(#|$)" /etc/ssh/sshd_config /etc/ssh/sshd_config.d/*.conf 2>/dev/null) || true
echo "===FAIL2BAN==="
if command -v fail2ban-client >/dev/null 2>&1; then
  echo "__F2B_INSTALLED__"
  OUT=$(fail2ban-client status 2>/dev/null || sudo -n fail2ban-client status 2>/dev/null || true)
  echo "$OUT"
  JAILS=$(echo "$OUT" | grep "Jail list:" | cut -d: -f2 | tr "," " ")
  for j in $JAILS; do
    echo "__JAIL__:$j"
    (fail2ban-client status "$j" 2>/dev/null || sudo -n fail2ban-client status "$j" 2>/dev/null || true)
  done
else
  echo "__NO_F2B__"
fi
echo "===LAST==="
last -n 15 -i 2>/dev/null | head -n 15 || true
echo "===AUTHLOG==="
(journalctl -u ssh -u sshd --since "48 hours ago" --no-pager -n 250 2>/dev/null || tail -n 250 /var/log/auth.log 2>/dev/null || tail -n 250 /var/log/secure 2>/dev/null || true)
echo "===UPDATES==="
if command -v apt >/dev/null 2>&1; then
  echo "__MGR__:apt"
  apt list --upgradable 2>/dev/null | tail -n +2 | head -n 100
elif command -v dnf >/dev/null 2>&1; then
  echo "__MGR__:dnf"
  dnf check-update --quiet 2>/dev/null | head -n 100 || true
elif command -v yum >/dev/null 2>&1; then
  echo "__MGR__:yum"
  yum check-update --quiet 2>/dev/null | head -n 100 || true
else
  echo "__MGR__:unknown"
fi
'`;

function splitSections(raw: string): Record<string, string[]> {
  const sections: Record<string, string[]> = {};
  let current = '';
  for (const line of raw.split(/\r?\n/)) {
    const match = line.match(/^===([A-Z0-9]+)===$/);
    if (match) {
      current = match[1];
      sections[current] = [];
    } else if (current) {
      sections[current].push(line);
    }
  }
  return sections;
}

export function parseListeningPorts(lines: string[]): ListeningPort[] {
  const ports: ListeningPort[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^(Netid|Proto|Active)/i.test(trimmed)) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 5) continue;

    const proto = cols[0].toUpperCase();
    if (!/^(TCP|UDP)/.test(proto)) continue;

    // ss output: Netid State Recv-Q Send-Q Local_Address:Port Peer_Address:Port Process
    const isSs = cols[1] === 'LISTEN' || cols[1] === 'UNCONN';
    const localCol = isSs ? cols[4] : cols[3];
    if (!localCol) continue;

    const lastColon = localCol.lastIndexOf(':');
    if (lastColon < 0) continue;
    const rawAddr = localCol.slice(0, lastColon).replace(/^\[|\]$/g, '');
    const portNum = Number.parseInt(localCol.slice(lastColon + 1), 10);
    if (Number.isNaN(portNum)) continue;

    let processName = 'inconnu';
    let pid: number | undefined;
    const procMatch = trimmed.match(/users:\(\("([^"]+)",pid=(\d+)/);
    if (procMatch) {
      processName = procMatch[1];
      pid = Number.parseInt(procMatch[2], 10);
    } else {
      const netstatProc = cols[cols.length - 1]?.match(/^(\d+)\/(.+)$/);
      if (netstatProc) {
        pid = Number.parseInt(netstatProc[1], 10);
        processName = netstatProc[2];
      }
    }

    const isLocalOnly =
      rawAddr === '127.0.0.1' ||
      rawAddr === '::1' ||
      rawAddr.startsWith('127.') ||
      rawAddr.includes('%lo');
    const addrNormalized = rawAddr === '*' ? '0.0.0.0' : rawAddr;
    const key = `${proto}:${addrNormalized}:${portNum}`;
    if (seen.has(key)) continue;
    seen.add(key);

    ports.push({
      protocol: proto,
      address: addrNormalized,
      port: portNum,
      process: processName,
      pid,
      exposed: !isLocalOnly,
    });
  }

  return ports.sort((a, b) => Number(b.exposed) - Number(a.exposed) || a.port - b.port);
}

export function parseFirewall(
  ufwLines: string[],
  fwdLines: string[],
  iptLines: string[]
): FirewallInfo {
  const ufwRaw = ufwLines.join('\n').trim();
  if (ufwRaw && !ufwRaw.includes('__NO_UFW__') && /Status:/i.test(ufwRaw)) {
    const active = /Status:\s*active/i.test(ufwRaw);
    const defaultMatch = ufwRaw.match(/Default:\s*(.+)/i);
    const ruleLines = ufwLines
      .filter((l) => /\b(ALLOW|DENY|REJECT|LIMIT)\b/i.test(l))
      .map((l) => l.trim());
    return {
      engine: 'ufw',
      active,
      defaultPolicy: defaultMatch?.[1]?.trim(),
      rules: ruleLines,
      rawOutput: ufwRaw,
    };
  }

  const fwdRaw = fwdLines.join('\n').trim();
  if (fwdRaw && !fwdRaw.includes('__NO_FIREWALLD__') && /running/i.test(fwdRaw)) {
    const rules = fwdLines
      .filter((l) => /^\s*(services|ports|rich rules|target):/i.test(l))
      .map((l) => l.trim());
    return {
      engine: 'firewalld',
      active: true,
      defaultPolicy: 'firewalld active',
      rules,
      rawOutput: fwdRaw,
    };
  }

  const iptClean = iptLines.filter((l) => l.trim().startsWith('-'));
  if (iptClean.length > 0) {
    const policyLine = iptClean.find((l) => l.startsWith('-P INPUT'));
    const hasCustomRules = iptClean.some((l) => l.startsWith('-A INPUT'));
    const restrictivePolicy = Boolean(policyLine && /(DROP|REJECT)/.test(policyLine));
    return {
      engine: 'iptables',
      active: restrictivePolicy || hasCustomRules,
      defaultPolicy: policyLine || '-P INPUT ACCEPT',
      rules: iptClean,
      rawOutput: iptClean.join('\n'),
    };
  }

  return {
    engine: 'none',
    active: false,
    rules: [],
    rawOutput: 'Aucun pare-feu détecté (ou privilèges insuffisants pour lire ufw/iptables).',
  };
}

export function parseSshConfigAudit(lines: string[]): SshAuditRule[] {
  const values = new Map<string, string>();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^([A-Za-z0-9]+)\s+(.+)$/);
    if (match) {
      const key = match[1].toLowerCase();
      if (!values.has(key)) values.set(key, match[2].trim());
    }
  }

  const rules: SshAuditRule[] = [];

  const rootLogin = (values.get('permitrootlogin') || 'prohibit-password (défaut)').toLowerCase();
  rules.push({
    directive: 'PermitRootLogin',
    value: values.get('permitrootlogin') || 'prohibit-password (défaut)',
    status: rootLogin === 'no' ? 'ok' : rootLogin.includes('prohibit') || rootLogin.includes('without') ? 'warn' : 'crit',
    recommendation:
      rootLogin === 'no'
        ? 'Connexion SSH directe en root désactivée.'
        : 'Définir PermitRootLogin no et utiliser un compte dédié avec sudo.',
  });

  const passAuth = (values.get('passwordauthentication') || 'yes (défaut)').toLowerCase();
  rules.push({
    directive: 'PasswordAuthentication',
    value: values.get('passwordauthentication') || 'yes (défaut)',
    status: passAuth === 'no' ? 'ok' : 'warn',
    recommendation:
      passAuth === 'no'
        ? 'Authentification par clé uniquement activée.'
        : 'Désactiver PasswordAuthentication (no) après avoir vérifié l’accès par clé SSH.',
  });

  const pubkey = (values.get('pubkeyauthentication') || 'yes').toLowerCase();
  rules.push({
    directive: 'PubkeyAuthentication',
    value: values.get('pubkeyauthentication') || 'yes',
    status: pubkey === 'yes' ? 'ok' : 'crit',
    recommendation:
      pubkey === 'yes'
        ? 'Authentification par clé publique activée.'
        : 'Activer PubkeyAuthentication yes.',
  });

  const emptyPass = (values.get('permitemptypasswords') || 'no').toLowerCase();
  rules.push({
    directive: 'PermitEmptyPasswords',
    value: values.get('permitemptypasswords') || 'no',
    status: emptyPass === 'no' ? 'ok' : 'crit',
    recommendation:
      emptyPass === 'no'
        ? 'Mots de passe vides interdits.'
        : 'CRITIQUE : définir PermitEmptyPasswords no immédiatement.',
  });

  const port = values.get('port') || '22';
  rules.push({
    directive: 'Port',
    value: port,
    status: port === '22' ? 'ok' : 'ok',
    recommendation:
      port === '22'
        ? 'Port SSH standard (22) — associer avec Fail2ban et clés SSH.'
        : `Port SSH personnalisé (${port}).`,
  });

  const maxTries = Number.parseInt(values.get('maxauthtries') || '6', 10);
  rules.push({
    directive: 'MaxAuthTries',
    value: String(Number.isNaN(maxTries) ? 6 : maxTries),
    status: maxTries <= 4 ? 'ok' : 'warn',
    recommendation:
      maxTries <= 4
        ? 'Limite de tentatives par connexion stricte.'
        : 'Réduire MaxAuthTries à 3 ou 4 pour ralentir le brute-force.',
  });

  const x11 = (values.get('x11forwarding') || 'no').toLowerCase();
  rules.push({
    directive: 'X11Forwarding',
    value: values.get('x11forwarding') || 'no',
    status: x11 === 'no' ? 'ok' : 'warn',
    recommendation:
      x11 === 'no'
        ? 'Transfert X11 désactivé.'
        : 'Désactiver X11Forwarding no si non utilisé sur ce serveur.',
  });

  return rules;
}

export function parseFail2ban(lines: string[]): Fail2banInfo {
  const raw = lines.join('\n');
  if (raw.includes('__NO_F2B__') || !raw.includes('__F2B_INSTALLED__')) {
    return { installed: false, active: false, jails: [], totalCurrentlyBanned: 0 };
  }

  const jails: Fail2banJail[] = [];
  let currentJail: Fail2banJail | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('__JAIL__:')) {
      if (currentJail) jails.push(currentJail);
      currentJail = {
        name: trimmed.slice('__JAIL__:'.length).trim(),
        currentlyBanned: 0,
        totalBanned: 0,
        currentlyFailed: 0,
      };
      continue;
    }
    if (!currentJail) continue;
    const curFail = trimmed.match(/Currently failed:\s*(\d+)/i);
    if (curFail) currentJail.currentlyFailed = Number.parseInt(curFail[1], 10);
    const curBan = trimmed.match(/Currently banned:\s*(\d+)/i);
    if (curBan) currentJail.currentlyBanned = Number.parseInt(curBan[1], 10);
    const totBan = trimmed.match(/Total banned:\s*(\d+)/i);
    if (totBan) currentJail.totalBanned = Number.parseInt(totBan[1], 10);
  }
  if (currentJail) jails.push(currentJail);

  const active = jails.length > 0 || /Number of jail:\s*[1-9]/i.test(raw);
  const totalCurrentlyBanned = jails.reduce((sum, j) => sum + j.currentlyBanned, 0);
  return { installed: true, active, jails, totalCurrentlyBanned };
}

export function parseAuthLogFailures(lines: string[]): {
  failedLoginsCount: number;
  topAttackers: AuthFailureAttacker[];
  recentAuthErrors: string[];
} {
  const attackers = new Map<string, { attempts: number; users: Set<string>; lastSeen?: string }>();
  const errorLines: string[] = [];
  let total = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!/(Failed password|Invalid user|authentication failure|Connection closed by authenticating user)/i.test(trimmed)) {
      continue;
    }
    total++;
    errorLines.push(trimmed);

    const ipMatch = trimmed.match(/\bfrom\s+([0-9a-fA-F.:]+)\b/);
    const userMatch =
      trimmed.match(/Failed password for (?:invalid user\s+)?(\S+)/i) ||
      trimmed.match(/Invalid user\s+(\S+)/i);
    const tsMatch = trimmed.match(/^([A-Z][a-z]{2}\s+\d+\s+\d{2}:\d{2}:\d{2}|\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2})/);

    if (ipMatch?.[1]) {
      const ip = ipMatch[1];
      const rec = attackers.get(ip) ?? { attempts: 0, users: new Set<string>() };
      rec.attempts++;
      if (userMatch?.[1]) rec.users.add(userMatch[1]);
      if (tsMatch?.[1]) rec.lastSeen = tsMatch[1];
      attackers.set(ip, rec);
    }
  }

  const topAttackers: AuthFailureAttacker[] = [...attackers.entries()]
    .map(([ip, data]) => ({
      ip,
      attempts: data.attempts,
      targetUsers: [...data.users].slice(0, 5),
      lastSeen: data.lastSeen,
    }))
    .sort((a, b) => b.attempts - a.attempts)
    .slice(0, 12);

  return {
    failedLoginsCount: total,
    topAttackers,
    recentAuthErrors: errorLines.slice(-40).reverse(),
  };
}

export function parseRecentLogins(lines: string[]): RecentLogin[] {
  const logins: RecentLogin[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^(wtmp|reboot|btmp)/i.test(trimmed)) continue;
    const cols = trimmed.split(/\s+/);
    if (cols.length < 6) continue;
    logins.push({
      user: cols[0],
      tty: cols[1],
      fromIp: cols[2],
      when: cols.slice(3, 7).join(' '),
      status: cols.slice(7).join(' ') || 'connecté',
    });
  }
  return logins.slice(0, 12);
}

export function parseUpdates(lines: string[]): SecurityUpdatesInfo {
  const mgrLine = lines.find((l) => l.startsWith('__MGR__:'));
  const manager = (mgrLine?.split(':')[1]?.trim() || 'unknown') as SecurityUpdatesInfo['manager'];
  const body = lines.filter((l) => l.trim() && !l.startsWith('__MGR__:'));

  const packages: SecurityUpdatesInfo['packages'] = [];
  for (const line of body) {
    if (manager === 'apt') {
      // pkg/noble-security 1.2.3 amd64 [upgradable from: 1.2.2]
      const m = line.match(/^([^/\s]+)\/(\S+)\s+(\S+)/);
      if (!m) continue;
      const isSec = /security/i.test(m[2]);
      packages.push({ name: m[1], version: m[3], isSecurity: isSec });
    } else if (manager === 'dnf' || manager === 'yum') {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 3 && cols[0].includes('.')) {
        packages.push({
          name: cols[0],
          version: cols[1],
          isSecurity: /sec|updates/i.test(cols[2]),
        });
      }
    }
  }

  return {
    manager,
    totalUpgradable: packages.length,
    securityCount: packages.filter((p) => p.isSecurity).length,
    packages: packages.slice(0, 50),
  };
}

export function buildSecurityScoreAndFindings(
  audit: Omit<SecurityAuditSnapshot, 'score' | 'grade' | 'findings'>
): Pick<SecurityAuditSnapshot, 'score' | 'grade' | 'findings'> {
  let score = 100;
  const findings: SecurityFinding[] = [];

  // 1. Firewall
  if (!audit.firewall.active) {
    score -= 22;
    findings.push({
      id: 'fw-inactive',
      severity: 'crit',
      category: 'firewall',
      title: 'Pare-feu inactif ou non détecté',
      detail: 'Aucun pare-feu actif (UFW/firewalld/iptables restrictif) n’a été détecté sur l’hôte.',
      remediationPrompt:
        'Vérifie l’état du pare-feu sur ce serveur et propose une configuration UFW sécurisée sans couper mon accès SSH actuel.',
    });
  } else {
    findings.push({
      id: 'fw-active',
      severity: 'ok',
      category: 'firewall',
      title: `Pare-feu ${audit.firewall.engine.toUpperCase()} actif`,
      detail: audit.firewall.defaultPolicy || `${audit.firewall.rules.length} règle(s) chargée(s).`,
    });
  }

  // 2. SSH Config
  const rootRule = audit.sshConfig.find((r) => r.directive === 'PermitRootLogin');
  if (rootRule && rootRule.status === 'crit') {
    score -= 18;
    findings.push({
      id: 'ssh-root',
      severity: 'crit',
      category: 'ssh',
      title: 'Connexion SSH directe en root autorisée',
      detail: `PermitRootLogin vaut "${rootRule.value}". ${rootRule.recommendation}`,
      remediationPrompt:
        'Audite /etc/ssh/sshd_config et propose comment désactiver PermitRootLogin en toute sécurité après vérification des comptes sudo.',
    });
  } else if (rootRule && rootRule.status === 'warn') {
    score -= 5;
  }

  const passRule = audit.sshConfig.find((r) => r.directive === 'PasswordAuthentication');
  if (passRule && passRule.status !== 'ok') {
    score -= 12;
    findings.push({
      id: 'ssh-password',
      severity: 'warn',
      category: 'ssh',
      title: 'Authentification SSH par mot de passe active',
      detail: 'Les attaques par force brute sont possibles tant que PasswordAuthentication n’est pas à "no".',
      remediationPrompt:
        'Vérifie si une clé SSH autorisée est bien présente dans ~/.ssh/authorized_keys avant de proposer la désactivation de PasswordAuthentication.',
    });
  }

  const emptyRule = audit.sshConfig.find((r) => r.directive === 'PermitEmptyPasswords');
  if (emptyRule && emptyRule.status === 'crit') {
    score -= 25;
    findings.push({
      id: 'ssh-empty-pass',
      severity: 'crit',
      category: 'ssh',
      title: 'Mots de passe vides autorisés en SSH',
      detail: emptyRule.recommendation,
      remediationPrompt: 'Corrige PermitEmptyPasswords dans /etc/ssh/sshd_config et teste avec sshd -t.',
    });
  }

  // 3. Fail2ban
  if (!audit.fail2ban.active) {
    score -= 10;
    findings.push({
      id: 'f2b-inactive',
      severity: 'warn',
      category: 'fail2ban',
      title: audit.fail2ban.installed ? 'Fail2ban installé mais inactif' : 'Fail2ban non installé',
      detail: 'Un IPS comme Fail2ban protège efficacement SSH et Nginx contre le brute-force automatisé.',
      remediationPrompt: 'Propose l’installation et la configuration d’une jail sshd avec Fail2ban sur ce serveur.',
    });
  }

  // 4. Sensitive exposed ports (databases / redis / docker API)
  const riskyPorts = new Set([23, 3306, 5432, 6379, 27017, 2375, 9200]);
  const exposedRisky = audit.ports.filter((p) => p.exposed && riskyPorts.has(p.port));
  if (exposedRisky.length > 0) {
    score -= Math.min(20, exposedRisky.length * 10);
    findings.push({
      id: 'risky-ports',
      severity: 'crit',
      category: 'ports',
      title: `${exposedRisky.length} port(s) sensible(s) exposé(s) sur toutes les interfaces`,
      detail: exposedRisky.map((p) => `${p.protocol}/${p.port} (${p.process} sur ${p.address})`).join(', '),
      remediationPrompt: `Analyse pourquoi ces ports sensibles sont exposés (${exposedRisky.map((p) => `${p.port}/${p.process}`).join(', ')}) et comment les restreindre à 127.0.0.1 ou au pare-feu.`,
    });
  }

  // 5. Security updates
  if (audit.updates.securityCount > 0) {
    score -= Math.min(15, audit.updates.securityCount * 3);
    findings.push({
      id: 'sec-updates',
      severity: audit.updates.securityCount >= 5 ? 'crit' : 'warn',
      category: 'updates',
      title: `${audit.updates.securityCount} mise(s) à jour de sécurité en attente`,
      detail: `${audit.updates.totalUpgradable} paquet(s) au total peuvent être mis à jour via ${audit.updates.manager}.`,
      remediationPrompt: 'Liste les mises à jour de sécurité en attente et propose la commande de mise à jour appropriée.',
    });
  }

  // 6. Brute-force activity
  if (audit.failedLoginsCount >= 20) {
    score -= 5;
    findings.push({
      id: 'auth-bruteforce',
      severity: 'warn',
      category: 'auth',
      title: `${audit.failedLoginsCount} tentatives d’authentification SSH échouées (48h)`,
      detail:
        audit.topAttackers.length > 0
          ? `Principale IP source : ${audit.topAttackers[0].ip} (${audit.topAttackers[0].attempts} essais).`
          : 'Activité d’échecs SSH détectée dans les journaux.',
      remediationPrompt: 'Analyse les tentatives d’intrusion SSH récentes et vérifie si les IP attaquantes sont bannies.',
    });
  }

  score = Math.max(0, Math.min(100, score));
  const grade: SecurityAuditSnapshot['grade'] =
    score >= 90 ? 'A' : score >= 78 ? 'B' : score >= 64 ? 'C' : score >= 45 ? 'D' : 'F';

  return { score, grade, findings };
}

export function parseSecurityAuditProbe(
  raw: string,
  durationMs: number
): SecurityAuditSnapshot {
  const sections = splitSections(raw);
  const ports = parseListeningPorts(sections.PORTS ?? []);
  const firewall = parseFirewall(sections.UFW ?? [], sections.FIREWALLD ?? [], sections.IPTABLES ?? []);
  const sshConfig = parseSshConfigAudit(sections.SSHD ?? []);
  const fail2ban = parseFail2ban(sections.FAIL2BAN ?? []);
  const recentLogins = parseRecentLogins(sections.LAST ?? []);
  const auth = parseAuthLogFailures(sections.AUTHLOG ?? []);
  const updates = parseUpdates(sections.UPDATES ?? []);

  const partial = {
    timestamp: Date.now(),
    durationMs,
    ports,
    firewall,
    sshConfig,
    fail2ban,
    failedLoginsCount: auth.failedLoginsCount,
    topAttackers: auth.topAttackers,
    recentLogins,
    recentAuthErrors: auth.recentAuthErrors,
    updates,
  };

  return {
    ...partial,
    ...buildSecurityScoreAndFindings(partial),
  };
}
