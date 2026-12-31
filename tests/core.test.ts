import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyAiTool,
  classifyShellCommand,
  requiresUserApproval,
} from '../src/shared/safety';
import {
  buildEnvironmentInitScript,
  eventToShortcutString,
  parseEnvVarsText,
} from '../src/shared/environments';
import {
  buildSecurityScoreAndFindings,
  parseFilePermissions,
  parseFirewall,
  parseHardening,
  parseListeningPorts,
  parseSshConfigAudit,
  parseTlsCerts,
  parseUsersAudit,
} from '../src/main/session/securityParsers';
import { detectCwdFromTerminalChunk } from '../src/main/session/telemetryParsers';
import { redactSecrets } from '../src/main/logging/AuditLogger';
import {
  parseProxyJumpToken,
  parseSshConfigContent,
  resolveProxyJumpChain,
  upsertSshConfigHostContent,
} from '../src/main/storage/sshConfig';
import {
  buildWindowsSilentUpdateScript,
  compareSemver,
  detectInstallContext,
  pickReleaseAsset,
} from '../src/main/updater/GitHubUpdater';

describe('AI Safety Classifier', () => {
  it('flags destructive commands as critical', () => {
    for (const cmd of [
      'rm -rf /',
      'rm -rf /etc/nginx',
      'mkfs.ext4 /dev/sdb1',
      'dd if=/dev/zero of=/dev/sda',
      'reboot',
      'ufw disable',
    ]) {
      const res = classifyShellCommand(cmd);
      assert.equal(res.level, 'critical', `Expected critical for: ${cmd}`);
      assert.equal(requiresUserApproval('autopilot', res.level), true);
    }
  });

  it('allows read-only diagnostic pipelines automatically in hybrid mode', () => {
    const res = classifyShellCommand('ps aux | grep nginx | head -n 10');
    assert.equal(res.level, 'read');
    assert.equal(requiresUserApproval('hybrid', res.level), false);
    assert.equal(requiresUserApproval('strict', res.level), true);
  });

  it('requires approval for sudo and critical system file writes', () => {
    assert.equal(classifyShellCommand('sudo systemctl restart nginx').level, 'moderate');
    assert.equal(
      classifyAiTool('write_file', { path: '/etc/ssh/sshd_config', use_sudo: true }).level,
      'critical'
    );
    assert.equal(
      classifyAiTool('write_file', { path: '/etc/nginx/sites-available/app.conf', use_sudo: true }).level,
      'moderate'
    );
  });
});

describe('Connection Environments & Shortcuts', () => {
  it('builds shell init script with workingDir, envVars, and startupScript', () => {
    const script = buildEnvironmentInitScript({
      id: 'env-1',
      name: 'Python API',
      workingDir: '/srv/my app',
      envVars: { NODE_ENV: 'production', 'BAD-KEY': 'ignored' },
      startupScript: '# activate venv\nsource .venv/bin/activate',
    });
    assert.ok(script?.includes("cd '/srv/my app'"));
    assert.ok(script?.includes("export NODE_ENV='production'"));
    assert.ok(!script?.includes('BAD-KEY'));
    assert.ok(script?.includes('source .venv/bin/activate'));
  });

  it('parses KEY=VALUE lines cleanly', () => {
    const parsed = parseEnvVarsText('FOO=bar\n# comment\nQUOTED="hello world"\n1BAD=no');
    assert.deepEqual(parsed, { FOO: 'bar', QUOTED: 'hello world' });
  });

  it('normalizes keyboard shortcuts consistently', () => {
    assert.equal(
      eventToShortcutString({ ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, key: '&', code: 'Digit1' }),
      'Ctrl+Alt+1'
    );
    assert.equal(
      eventToShortcutString({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, key: 'i', code: 'KeyI' }),
      null
    );
  });
});

describe('Linux Security Audit Parsers', () => {
  it('distinguishes exposed vs local-only listening ports', () => {
    const ports = parseListeningPorts([
      'Netid State Recv-Q Send-Q Local Address:Port Peer Address:Port Process',
      'tcp LISTEN 0 128 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=910,fd=3))',
      'tcp LISTEN 0 128 127.0.0.1:6379 0.0.0.0:* users:(("redis-server",pid=1200,fd=6))',
      'tcp LISTEN 0 128 0.0.0.0:3306 0.0.0.0:* users:(("mysqld",pid=1400,fd=12))',
    ]);
    assert.equal(ports.length, 3);
    const redis = ports.find((p) => p.port === 6379);
    const mysql = ports.find((p) => p.port === 3306);
    assert.equal(redis?.exposed, false);
    assert.equal(mysql?.exposed, true);
  });

  it('detects nftables firewall ruleset when UFW and firewalld are absent', () => {
    const fw = parseFirewall(['__NO_UFW__'], ['__NO_FIREWALLD__'], [], [
      'table inet filter {',
      '  chain input {',
      '    type filter hook input priority 0; policy drop;',
      '    ct state established,related accept',
      '  }',
      '}',
    ]);
    assert.equal(fw.engine, 'nftables');
    assert.equal(fw.active, true);
  });

  it('audits sshd_config, privileged UID 0 users, kernel sysctl, TLS, and file permissions', () => {
    const ssh = parseSshConfigAudit(['PermitRootLogin yes', 'PasswordAuthentication no', 'PermitEmptyPasswords no']);
    assert.equal(ssh.find((r) => r.directive === 'PermitRootLogin')?.status, 'crit');

    const users = parseUsersAudit(['__UID0__:root,backdoor', '__SUDO__:admin', '__AUTHKEYS__:2']);
    assert.deepEqual(users.uidZeroAccounts, ['root', 'backdoor']);

    const hardening = parseHardening([
      '__MAC__:apparmor:enabled',
      '__REBOOT__:1',
      '__AUTOUPDATES__:1',
      '__SYSCTL__:net.ipv4.tcp_syncookies=1',
      '__SYSCTL__:kernel.randomize_va_space=0',
    ]);
    assert.equal(hardening.macEngine, 'apparmor');
    assert.equal(hardening.rebootRequired, true);
    assert.equal(hardening.sysctl.find((s) => s.key === 'kernel.randomize_va_space')?.status, 'warn');

    const soon = new Date(Date.now() + 5 * 86400000).toUTCString();
    const certs = parseTlsCerts([`__CERT__:/etc/letsencrypt/live/app.test/fullchain.pem|app.test|${soon}`]);
    assert.equal(certs[0]?.status, 'crit');

    const perms = parseFilePermissions(['__PERM__:/etc/shadow|644|root:shadow']);
    assert.equal(perms[0]?.status, 'crit');

    const scored = buildSecurityScoreAndFindings({
      timestamp: Date.now(),
      durationMs: 120,
      ports: [],
      firewall: { engine: 'none', active: false, rules: [] },
      sshConfig: ssh,
      fail2ban: { installed: false, active: false, jails: [], totalCurrentlyBanned: 0 },
      failedLoginsCount: 0,
      topAttackers: [],
      recentLogins: [],
      recentAuthErrors: [],
      updates: { manager: 'apt', totalUpgradable: 0, securityCount: 0, packages: [] },
      usersAudit: users,
      hardening,
      tlsCerts: certs,
      filePermissions: perms,
    });
    assert.ok(scored.score < 50);
    assert.ok(scored.findings.some((f) => f.id === 'users-uid0'));
    assert.ok(scored.findings.some((f) => f.id === 'tls-expiring'));
    assert.ok(scored.findings.some((f) => f.id === 'file-perms'));
  });
});

describe('Telemetry CWD Detection & Log Secret Redaction', () => {
  it('extracts CWD from OSC 7 and shell prompts', () => {
    assert.equal(detectCwdFromTerminalChunk('\x1b]7;file://srv/var/www/app\x07', 'root'), '/var/www/app');
    assert.equal(detectCwdFromTerminalChunk('root@prod:/etc/nginx# ', 'root'), '/etc/nginx');
  });

  it('redacts API keys, Bearer tokens, and query keys from logs', () => {
    const out = redactSecrets('Authorization: Bearer sk-1234567890abcdef and ?key=AIzaSySecret12345');
    assert.ok(!out.includes('sk-1234567890abcdef'));
    assert.ok(!out.includes('AIzaSySecret12345'));
  });
});

describe('SSH Config & ProxyJump Resolution', () => {
  it('parses ProxyJump tokens (alias, user@host:port, IPv6)', () => {
    assert.deepEqual(parseProxyJumpToken('bastion'), { user: undefined, hostOrAlias: 'bastion', port: undefined });
    assert.deepEqual(parseProxyJumpToken('admin@10.0.0.1:2222'), { user: 'admin', hostOrAlias: '10.0.0.1', port: 2222 });
    assert.deepEqual(parseProxyJumpToken('root@[2001:db8::1]:2200'), { user: 'root', hostOrAlias: '2001:db8::1', port: 2200 });
  });

  it('resolves single, chained, and recursive ProxyJump hops from ~/.ssh/config', () => {
    const cfg = `
Host bastion
    HostName 203.0.113.10
    User ops
    Port 2222

Host mid
    HostName 10.10.0.5
    User deploy
    ProxyJump bastion

Host private-db
    HostName 10.20.0.12
    User postgres
    ProxyJump mid
`;
    const parsed = parseSshConfigContent(cfg, '/home/user/.ssh/config');
    const target = parsed.hosts.find((h) => h.alias === 'private-db');
    assert.equal(target?.proxyJump, 'mid');

    const chain = resolveProxyJumpChain(target?.proxyJump, 'postgres', parsed.hosts, []);
    assert.equal(chain.length, 2);
    assert.equal(chain[0].host, '203.0.113.10');
    assert.equal(chain[0].port, 2222);
    assert.equal(chain[0].username, 'ops');
    assert.equal(chain[1].host, '10.10.0.5');
    assert.equal(chain[1].username, 'deploy');

    assert.equal(resolveProxyJumpChain('none', 'root', parsed.hosts, []).length, 0);
  });

  it('writes ProxyJump cleanly when upserting a ~/.ssh/config block', () => {
    const updated = upsertSshConfigHostContent('', {
      alias: 'internal',
      hostName: '10.0.1.5',
      user: 'ubuntu',
      port: 22,
      proxyJump: 'bastion',
    });
    assert.ok(updated.includes('Host internal'));
    assert.ok(updated.includes('ProxyJump bastion'));
  });
});

describe('GitHub Auto-Updater Helpers', () => {
  it('compares semantic versions accurately', () => {
    assert.equal(compareSemver('1.0.1', '1.0.0'), 1);
    assert.equal(compareSemver('v1.2.0', '1.1.9'), 1);
    assert.equal(compareSemver('v1.0.0', '1.0.0'), 0);
    assert.equal(compareSemver('1.0.0', '2.0.0'), -1);
  });

  it('picks the matching OS installer asset from GitHub Release (including portable)', () => {
    const assets = [
      { name: 'Termind-1.1.0-win-x64-setup.exe', browser_download_url: 'https://example/win.exe', size: 10 },
      { name: 'Termind-1.1.0-win-x64-portable.exe', browser_download_url: 'https://example/win-p.exe', size: 10 },
      { name: 'Termind-1.1.0-mac-arm64.dmg', browser_download_url: 'https://example/mac-arm.dmg', size: 10 },
      { name: 'Termind-1.1.0-linux-x64.AppImage', browser_download_url: 'https://example/linux.AppImage', size: 10 },
    ];
    assert.equal(pickReleaseAsset(assets, 'win32', 'x64', false)?.name, 'Termind-1.1.0-win-x64-setup.exe');
    assert.equal(pickReleaseAsset(assets, 'win32', 'x64', true)?.name, 'Termind-1.1.0-win-x64-portable.exe');
    assert.equal(pickReleaseAsset(assets, 'darwin', 'arm64')?.name, 'Termind-1.1.0-mac-arm64.dmg');
    assert.equal(pickReleaseAsset(assets, 'linux', 'x64')?.name, 'Termind-1.1.0-linux-x64.AppImage');
  });

  it('detects silent install context for packaged Windows NSIS, portable, Linux AppImage, and dev mode', () => {
    const winNsis = detectInstallContext('win32', 'C:\\Users\\demo\\AppData\\Local\\Programs\\Termind\\Termind.exe', true, {});
    assert.equal(winNsis.installMode, 'silent_nsis');
    assert.equal(winNsis.isPortable, false);

    const winPortable = detectInstallContext('win32', 'C:\\Temp\\Termind.exe', true, {
      PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\Termind-portable.exe',
    });
    assert.equal(winPortable.installMode, 'portable_swap');
    assert.equal(winPortable.targetExecutable, 'D:\\Tools\\Termind-portable.exe');

    const linuxAppImg = detectInstallContext('linux', '/tmp/.mount/termind', true, {
      APPIMAGE: '/home/user/Applications/Termind.AppImage',
    });
    assert.equal(linuxAppImg.installMode, 'appimage_swap');

    const devMode = detectInstallContext('win32', 'D:\\repo\\node_modules\\electron\\dist\\electron.exe', false, {});
    assert.equal(devMode.installMode, 'manual');
  });

  it('builds a Windows silent NSIS update script with unquoted /D= and auto-relaunch', () => {
    const script = buildWindowsSilentUpdateScript({
      pid: 4242,
      installerPath: 'C:\\Temp\\Termind-1.2.0-win-x64-setup.exe',
      installDir: 'C:\\Program Files\\Termind',
      targetExecutable: 'C:\\Program Files\\Termind\\Termind.exe',
      mode: 'silent_nsis',
      needsElevation: false,
    });
    assert.ok(script.includes('PID eq 4242'));
    assert.ok(script.includes('"C:\\Temp\\Termind-1.2.0-win-x64-setup.exe" /S /D=C:\\Program Files\\Termind'));
    assert.ok(script.includes('start "" "C:\\Program Files\\Termind\\Termind.exe"'));

    const elevated = buildWindowsSilentUpdateScript({
      pid: 4242,
      installerPath: 'C:\\Temp\\Termind-1.2.0-win-x64-setup.exe',
      installDir: 'C:\\Program Files\\Termind',
      targetExecutable: 'C:\\Program Files\\Termind\\Termind.exe',
      mode: 'silent_nsis',
      needsElevation: true,
    });
    assert.ok(elevated.includes('-Verb RunAs -Wait'));
    assert.ok(elevated.includes('/S /D=C:\\Program Files\\Termind'));
  });
});
