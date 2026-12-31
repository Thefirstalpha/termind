import crypto from 'node:crypto';
import fs from 'node:fs';
import type {
  ActiveTelemetryMode,
  AgentStatus,
  CommandExecResult,
  DockerContainer,
  DockerStatus,
  ProcessInfo,
  SecurityAuditSnapshot,
  SftpEntry,
  SystemdService,
  SystemMetricsSnapshot,
  TelemetryPreference,
} from '../../shared/types';
import { AuditLogger } from '../logging/AuditLogger';
import type { DriverCallbacks, ExecAuditOptions, ServerSessionDriver } from './types';
import { buildSecurityScoreAndFindings } from './securityParsers';

function demoRandom(): number {
  return crypto.randomBytes(4).readUInt32BE(0) / 0x100000000;
}

interface VNode {
  isDirectory: boolean;
  content?: string;
  mode: number;
  owner: string;
  group: string;
  modifiedAt: number;
}

interface DemoTerminalState {
  cwd: string;
  lineBuffer: string;
  history: string[];
  historyIndex: number;
}

export class DemoSessionDriver implements ServerSessionDriver {
  public readonly sessionId: string;
  public readonly isDemo = true;
  public activeTelemetryMode: ActiveTelemetryMode = 'demo';
  public lastSnapshot: SystemMetricsSnapshot | null = null;

  private preferredMode: TelemetryPreference = 'auto';
  private agentSimulatedInstalled = false;
  private agentSimulatedRunning = false;
  private timer: NodeJS.Timeout | null = null;
  private tickCount = 0;
  private startTime = Date.now();
  private rxTotal = 42_814_209_100;
  private txTotal = 18_420_912_340;
  private terminals = new Map<string, DemoTerminalState>();

  private vfs = new Map<string, VNode>();
  private processes: ProcessInfo[] = [];
  private services: SystemdService[] = [];
  private containers: DockerContainer[] = [];

  constructor(
    sessionId: string,
    private serverName: string,
    private username: string,
    private callbacks: DriverCallbacks,
    private logger: AuditLogger
  ) {
    this.sessionId = sessionId;
    this.seedFilesystem();
    this.seedAdminData();
  }

  private seedFilesystem(): void {
    const now = Date.now() - 3600 * 1000;
    const dirs = [
      '/',
      '/etc',
      '/etc/nginx',
      '/etc/nginx/sites-enabled',
      '/etc/ssh',
      '/var',
      '/var/log',
      '/var/log/nginx',
      '/srv',
      '/srv/api',
      '/home',
      '/home/sysadmin',
      '/home/sysadmin/scripts',
    ];
    for (const d of dirs) {
      this.vfs.set(d, {
        isDirectory: true,
        mode: 0o755,
        owner: d.startsWith('/home/sysadmin') ? 'sysadmin' : 'root',
        group: d.startsWith('/home/sysadmin') ? 'sysadmin' : 'root',
        modifiedAt: now,
      });
    }

    const files: Array<[string, string, number, string]> = [
      [
        '/etc/nginx/nginx.conf',
        `user www-data;
worker_processes auto;
pid /run/nginx.pid;

events {
    worker_connections 2048;
    multi_accept on;
}

http {
    sendfile on;
    tcp_nopush on;
    keepalive_timeout 65;
    gzip on;
    gzip_types text/plain application/json text/css application/javascript;

    include /etc/nginx/mime.types;
    include /etc/nginx/sites-enabled/*;
}
`,
        0o644,
        'root',
      ],
      [
        '/etc/nginx/sites-enabled/termind-api.conf',
        `server {
    listen 443 ssl http2;
    server_name api.prod.internal;

    ssl_certificate     /etc/ssl/certs/api.crt;
    ssl_certificate_key /etc/ssl/private/api.key;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
}
`,
        0o644,
        'root',
      ],
      [
        '/etc/ssh/sshd_config',
        `Port 22
PermitRootLogin prohibit-password
PasswordAuthentication no
PubkeyAuthentication yes
AllowAgentForwarding yes
AllowTcpForwarding yes
X11Forwarding no
ClientAliveInterval 60
ClientAliveCountMax 3
`,
        0o600,
        'root',
      ],
      [
        '/var/log/nginx/error.log',
        `2026/12/27 14:12:04 [notice] 1124#1124: signal process started
2026/12/27 14:28:19 [warn] 1126#1126: *4821 an upstream response is buffered to a temporary file /var/cache/nginx/proxy_temp/4/02/0000000024
2026/12/27 14:41:52 [error] 1126#1126: *5102 connect() failed (111: Connection refused) while connecting to upstream, client: 10.42.0.91, server: api.prod.internal, upstream: "http://127.0.0.1:9121/metrics"
`,
        0o640,
        'www-data',
      ],
      [
        '/srv/api/docker-compose.yml',
        `services:
  api-gateway:
    image: ghcr.io/acme/api-gateway:2.4.1
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      NODE_ENV: production
      REDIS_URL: redis://redis-cache:6379

  postgres-primary:
    image: postgres:16-alpine
    restart: unless-stopped
    ports:
      - "5432:5432"
    volumes:
      - pgdata:/var/lib/postgresql/data

  redis-cache:
    image: redis:7.2-alpine
    restart: unless-stopped
    ports:
      - "6379:6379"
`,
        0o644,
        'sysadmin',
      ],
      [
        '/home/sysadmin/README.md',
        `# prod-eu-west-01 (Mode Démo Interactif)

Bienvenue dans **Termind** ! Ce serveur simulé permet de tester immédiatement :
- Le terminal interactif avec synchronisation automatique du dossier courant vers l'explorateur SFTP (\`cd /etc/nginx\`)
- L'éditeur intégré (cliquez sur un fichier dans l'explorateur SFTP puis \`Ctrl+S\`)
- Le tableau de bord temps réel (CPU multi-cœurs, RAM/Swap, partitions, réseau)
- Les processus, services systemd (essayez de redémarrer \`redis-exporter.service\` qui est en échec !)
- La gestion Docker et le **Copilote IA** pour diagnostiquer et piloter le serveur.
`,
        0o644,
        'sysadmin',
      ],
      [
        '/home/sysadmin/scripts/healthcheck.sh',
        `#!/usr/bin/env bash
set -euo pipefail

echo "=== Host Health Check ==="
uptime
df -h /
systemctl is-active nginx postgresql docker
`,
        0o755,
        'sysadmin',
      ],
    ];

    for (const [filePath, content, mode, owner] of files) {
      this.vfs.set(filePath, {
        isDirectory: false,
        content,
        mode,
        owner,
        group: owner,
        modifiedAt: now - Math.floor(demoRandom() * 5000000),
      });
    }
  }

  private seedAdminData(): void {
    this.processes = [
      { pid: 1, ppid: 0, user: 'root', cpuPercent: 0.1, memPercent: 0.2, rssBytes: 14 * 1024 * 1024, state: 'Ss', started: '14d', command: '/sbin/init splash' },
      { pid: 942, ppid: 1, user: 'root', cpuPercent: 0.8, memPercent: 1.1, rssBytes: 368 * 1024 * 1024, state: 'Ssl', started: '14d', command: '/usr/bin/dockerd -H fd:// --containerd=/run/containerd/containerd.sock' },
      { pid: 1124, ppid: 1, user: 'root', cpuPercent: 0.4, memPercent: 0.3, rssBytes: 98 * 1024 * 1024, state: 'Ss', started: '6d', command: 'nginx: master process /usr/sbin/nginx -g daemon on;' },
      { pid: 1126, ppid: 1124, user: 'www-data', cpuPercent: 3.4, memPercent: 0.8, rssBytes: 262 * 1024 * 1024, state: 'S', started: '6d', command: 'nginx: worker process' },
      { pid: 1480, ppid: 1, user: 'postgres', cpuPercent: 12.6, memPercent: 14.8, rssBytes: 4.7 * 1024 ** 3, state: 'Ss', started: '14d', command: '/usr/lib/postgresql/16/bin/postgres -D /var/lib/postgresql/16/main' },
      { pid: 2218, ppid: 942, user: 'node', cpuPercent: 18.4, memPercent: 6.2, rssBytes: 2.0 * 1024 ** 3, state: 'Sl', started: '2d', command: 'node /app/dist/api-gateway.js --cluster --workers=4' },
      { pid: 2491, ppid: 942, user: 'redis', cpuPercent: 2.1, memPercent: 3.4, rssBytes: 1.1 * 1024 ** 3, state: 'Ssl', started: '14d', command: 'redis-server *:6379 --appendonly yes' },
      { pid: 3104, ppid: 1, user: 'prometheus', cpuPercent: 4.5, memPercent: 2.9, rssBytes: 960 * 1024 * 1024, state: 'Ssl', started: '14d', command: '/usr/bin/prometheus --config.file=/etc/prometheus/prometheus.yml' },
      { pid: 4012, ppid: 1, user: 'sysadmin', cpuPercent: 6.8, memPercent: 1.7, rssBytes: 540 * 1024 * 1024, state: 'Sl', started: '5h', command: 'python3 /srv/workers/queue_consumer.py --concurrency=8' },
      { pid: 4820, ppid: 1, user: 'root', cpuPercent: 0.2, memPercent: 0.1, rssBytes: 28 * 1024 * 1024, state: 'Ss', started: '14d', command: 'sshd: /usr/sbin/sshd -D [listener]' },
    ];

    this.services = [
      { name: 'nginx.service', loadState: 'loaded', activeState: 'active', subState: 'running', description: 'A high performance web server and a reverse proxy server' },
      { name: 'postgresql.service', loadState: 'loaded', activeState: 'active', subState: 'running', description: 'PostgreSQL RDBMS (Cluster 16/main)' },
      { name: 'docker.service', loadState: 'loaded', activeState: 'active', subState: 'running', description: 'Docker Application Container Engine' },
      { name: 'ssh.service', loadState: 'loaded', activeState: 'active', subState: 'running', description: 'OpenBSD Secure Shell server' },
      { name: 'prometheus.service', loadState: 'loaded', activeState: 'active', subState: 'running', description: 'Monitoring system and time series database' },
      { name: 'redis-exporter.service', loadState: 'loaded', activeState: 'failed', subState: 'failed', description: 'Prometheus Redis Metrics Exporter (port 9121)' },
      { name: 'fail2ban.service', loadState: 'loaded', activeState: 'active', subState: 'running', description: 'Fail2Ban Intrusion Prevention Service' },
      { name: 'certbot.service', loadState: 'loaded', activeState: 'inactive', subState: 'dead', description: 'Certbot Let’s Encrypt TLS Auto-Renewal' },
      { name: 'ufw.service', loadState: 'loaded', activeState: 'active', subState: 'exited', description: 'Uncomplicated firewall' },
    ];

    this.containers = [
      {
        id: 'a4f91e02b7c1',
        name: 'api-gateway',
        image: 'ghcr.io/acme/api-gateway:2.4.1',
        status: 'Up 2 days (healthy)',
        state: 'running',
        ports: '0.0.0.0:8080->8080/tcp',
        cpuPercent: 18.4,
        memUsage: '1.92GiB / 4GiB',
        memPercent: 48.0,
        created: '2026-12-25 09:14:22 +0100',
      },
      {
        id: '7d21c84e190b',
        name: 'postgres-primary',
        image: 'postgres:16-alpine',
        status: 'Up 14 days (healthy)',
        state: 'running',
        ports: '127.0.0.1:5432->5432/tcp',
        cpuPercent: 11.9,
        memUsage: '4.68GiB / 16GiB',
        memPercent: 29.2,
        created: '2026-12-13 04:00:11 +0100',
      },
      {
        id: 'c09b5e41aa78',
        name: 'redis-cache',
        image: 'redis:7.2-alpine',
        status: 'Up 14 days',
        state: 'running',
        ports: '127.0.0.1:6379->6379/tcp',
        cpuPercent: 2.1,
        memUsage: '1.08GiB / 4GiB',
        memPercent: 27.0,
        created: '2026-12-13 04:01:02 +0100',
      },
      {
        id: 'e91f0034bd2a',
        name: 'backup-worker',
        image: 'ghcr.io/acme/pg-backup:1.2',
        status: 'Exited (0) 3 hours ago',
        state: 'exited',
        ports: '',
        cpuPercent: 0,
        memUsage: '0B / 0B',
        memPercent: 0,
        created: '2026-12-20 02:30:00 +0100',
      },
    ];
  }

  public async connect(): Promise<void> {
    this.startLoop();
  }

  public async disconnect(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.terminals.clear();
  }

  private startLoop(): void {
    if (this.timer) clearInterval(this.timer);
    const intervalMs = this.agentSimulatedRunning ? 750 : 1600;
    const emit = () => {
      this.tickCount++;
      const t = this.tickCount * 0.35;
      const baseCpu = 31 + Math.sin(t) * 11 + Math.cos(t * 0.43) * 6;
      const cores = Array.from({ length: 8 }, (_, idx) => {
        const v = baseCpu + Math.sin(t + idx * 0.85) * 18 + (demoRandom() - 0.5) * 7;
        return Math.round(Math.max(3, Math.min(98, v)) * 10) / 10;
      });
      const totalCpu = Math.round((cores.reduce((a, b) => a + b, 0) / cores.length) * 10) / 10;
      const userCpu = Math.round(totalCpu * 0.72 * 10) / 10;
      const sysCpu = Math.round(totalCpu * 0.21 * 10) / 10;
      const iowaitCpu = Math.round(Math.max(0.2, totalCpu - userCpu - sysCpu) * 10) / 10;

      const memTotal = 32 * 1024 ** 3;
      const memUsed = Math.round(memTotal * (0.56 + Math.sin(t * 0.2) * 0.03));
      const cached = Math.round(memTotal * 0.22);
      const buffers = Math.round(memTotal * 0.04);
      const swapTotal = 8 * 1024 ** 3;
      const swapUsed = Math.round(swapTotal * 0.14);

      const rxRate = Math.round(14_200_000 + Math.sin(t * 0.7) * 6_500_000 + demoRandom() * 2_400_000);
      const txRate = Math.round(7_800_000 + Math.cos(t * 0.6) * 3_100_000 + demoRandom() * 1_600_000);
      this.rxTotal += Math.round((rxRate * intervalMs) / 1000);
      this.txTotal += Math.round((txRate * intervalMs) / 1000);

      const snap: SystemMetricsSnapshot = {
        timestamp: Date.now(),
        mode: this.agentSimulatedRunning ? 'agent' : 'demo',
        intervalMs,
        host: {
          hostname: 'prod-eu-west-01',
          os: 'Ubuntu 24.04.2 LTS',
          kernel: '6.8.0-51-generic',
          arch: 'x86_64',
          uptimeSeconds: 14 * 86400 + 6 * 3600 + Math.floor((Date.now() - this.startTime) / 1000),
          ip: '10.42.0.18',
          cpuModel: 'AMD EPYC 7763 64-Core Processor (8 vCPU)',
          cpuCount: 8,
        },
        cpu: {
          totalPercent: totalCpu,
          userPercent: userCpu,
          systemPercent: sysCpu,
          iowaitPercent: iowaitCpu,
          cores,
          loadAvg: [
            Math.round((1.42 + Math.sin(t * 0.3) * 0.4) * 100) / 100,
            1.38,
            1.21,
          ],
          temperatureC: Math.round((47.5 + totalCpu * 0.18) * 10) / 10,
        },
        memory: {
          totalBytes: memTotal,
          usedBytes: memUsed,
          availableBytes: memTotal - memUsed,
          cachedBytes: cached,
          buffersBytes: buffers,
          usedPercent: Math.round((memUsed / memTotal) * 1000) / 10,
          swapTotalBytes: swapTotal,
          swapUsedBytes: swapUsed,
          swapPercent: Math.round((swapUsed / swapTotal) * 1000) / 10,
        },
        disks: [
          {
            device: '/dev/nvme0n1p2',
            mountpoint: '/',
            fsType: 'ext4',
            totalBytes: 250 * 1024 ** 3,
            usedBytes: 118 * 1024 ** 3,
            availBytes: 132 * 1024 ** 3,
            usedPercent: 47.2,
          },
          {
            device: '/dev/nvme1n1',
            mountpoint: '/var/lib/docker',
            fsType: 'xfs',
            totalBytes: 500 * 1024 ** 3,
            usedBytes: 416 * 1024 ** 3,
            availBytes: 84 * 1024 ** 3,
            usedPercent: 83.2,
          },
          {
            device: '/dev/sdb1',
            mountpoint: '/mnt/backups',
            fsType: 'ext4',
            totalBytes: 2000 * 1024 ** 3,
            usedBytes: 1240 * 1024 ** 3,
            availBytes: 760 * 1024 ** 3,
            usedPercent: 62.0,
          },
        ],
        diskIo: {
          readBytesPerSec: Math.round(28_000_000 + demoRandom() * 19_000_000),
          writeBytesPerSec: Math.round(14_000_000 + demoRandom() * 11_000_000),
        },
        network: [
          {
            iface: 'eth0',
            ip: '10.42.0.18',
            rxBytesPerSec: rxRate,
            txBytesPerSec: txRate,
            rxTotalBytes: this.rxTotal,
            txTotalBytes: this.txTotal,
            state: 'UP',
          },
          {
            iface: 'docker0',
            ip: '172.17.0.1',
            rxBytesPerSec: Math.round(rxRate * 0.25),
            txBytesPerSec: Math.round(txRate * 0.3),
            rxTotalBytes: Math.round(this.rxTotal * 0.24),
            txTotalBytes: Math.round(this.txTotal * 0.27),
            state: 'UP',
          },
        ],
      };

      // Subtly jitter live process CPU
      for (const p of this.processes) {
        if (p.cpuPercent > 1) {
          p.cpuPercent = Math.round(Math.max(0.5, p.cpuPercent + (demoRandom() - 0.5) * 1.8) * 10) / 10;
        }
      }

      this.lastSnapshot = snap;
      this.callbacks.onMetrics(snap);
    };

    emit();
    this.timer = setInterval(emit, intervalMs);
  }

  // --- Interactive Demo Terminal ---
  private formatPrompt(cwd: string): string {
    const shortCwd = cwd.replace(/^\/home\/sysadmin(?=\/|$)/, '~');
    const osc7 = `\x1b]7;file://prod-eu-west-01${cwd}\x07`;
    return `${osc7}\x1b[1;36m${this.username}@prod-eu-west-01\x1b[0m:\x1b[1;34m${shortCwd}\x1b[0m$ `;
  }

  public async openTerminal(_cols: number, _rows: number, initialCommand?: string): Promise<string> {
    const terminalId = crypto.randomUUID();
    const state: DemoTerminalState = {
      cwd: '/home/sysadmin',
      lineBuffer: '',
      history: [],
      historyIndex: -1,
    };
    this.terminals.set(terminalId, state);

    setTimeout(() => {
      const banner =
        `\x1b[38;5;45mTermind Interactive Linux Sandbox\x1b[0m — Ubuntu 24.04.2 LTS (GNU/Linux 6.8.0-51-generic x86_64)\r\n` +
        `\x1b[90mServeur de démonstration actif. Tapez 'help' pour voir les commandes, ou 'cd /etc/nginx' pour tester la sync SFTP.\x1b[0m\r\n\r\n`;
      this.callbacks.onTerminalData(terminalId, banner);
      this.callbacks.onTerminalCwd(terminalId, state.cwd);

      if (initialCommand) {
        const initLines = initialCommand
          .replace(/\r\n/g, '\n')
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean);
        void (async () => {
          for (let i = 0; i < initLines.length; i++) {
            const line = initLines[i];
            if (i === 0) {
              this.callbacks.onTerminalData(terminalId, this.formatPrompt(state.cwd));
            }
            this.callbacks.onTerminalData(terminalId, line + '\r\n');
            await this.handleDemoShellLine(terminalId, state, line);
          }
        })();
      } else {
        this.callbacks.onTerminalData(terminalId, this.formatPrompt(state.cwd));
      }
    }, 30);

    return terminalId;
  }

  public writeTerminal(terminalId: string, data: string): void {
    const state = this.terminals.get(terminalId);
    if (!state) return;

    // Handle arrow up/down history
    if (data === '\x1b[A') {
      if (state.history.length > 0) {
        const nextIdx = state.historyIndex < 0 ? state.history.length - 1 : Math.max(0, state.historyIndex - 1);
        state.historyIndex = nextIdx;
        const clearLen = state.lineBuffer.length;
        state.lineBuffer = state.history[nextIdx];
        this.callbacks.onTerminalData(terminalId, '\b \b'.repeat(clearLen) + state.lineBuffer);
      }
      return;
    }
    if (data === '\x1b[B') {
      if (state.historyIndex >= 0) {
        const clearLen = state.lineBuffer.length;
        if (state.historyIndex < state.history.length - 1) {
          state.historyIndex++;
          state.lineBuffer = state.history[state.historyIndex];
        } else {
          state.historyIndex = -1;
          state.lineBuffer = '';
        }
        this.callbacks.onTerminalData(terminalId, '\b \b'.repeat(clearLen) + state.lineBuffer);
      }
      return;
    }

    for (const ch of data) {
      if (ch === '\r' || ch === '\n') {
        const line = state.lineBuffer.trim();
        state.lineBuffer = '';
        state.historyIndex = -1;
        this.callbacks.onTerminalData(terminalId, '\r\n');
        if (line) state.history.push(line);
        void this.handleDemoShellLine(terminalId, state, line);
      } else if (ch === '\x7f' || ch === '\b') {
        if (state.lineBuffer.length > 0) {
          state.lineBuffer = state.lineBuffer.slice(0, -1);
          this.callbacks.onTerminalData(terminalId, '\b \b');
        }
      } else if (ch === '\x03') {
        state.lineBuffer = '';
        this.callbacks.onTerminalData(terminalId, '^C\r\n' + this.formatPrompt(state.cwd));
      } else if (ch === '\x0c') {
        this.callbacks.onTerminalData(terminalId, '\x1b[2J\x1b[H' + this.formatPrompt(state.cwd) + state.lineBuffer);
      } else if (ch >= ' ') {
        state.lineBuffer += ch;
        this.callbacks.onTerminalData(terminalId, ch);
      }
    }
  }

  private async handleDemoShellLine(
    terminalId: string,
    state: DemoTerminalState,
    line: string
  ): Promise<void> {
    if (!line) {
      this.callbacks.onTerminalData(terminalId, this.formatPrompt(state.cwd));
      return;
    }

    if (line === 'clear') {
      this.callbacks.onTerminalData(terminalId, '\x1b[2J\x1b[H' + this.formatPrompt(state.cwd));
      return;
    }

    const parts = line.split(/\s+/);
    const cmd = parts[0];

    if (cmd === 'cd') {
      const rawTarget = (parts.slice(1).join(' ') || '/home/sysadmin').replace(/^['"]|['"]$/g, '');
      const target = this.resolvePath(state.cwd, rawTarget);
      const node = this.vfs.get(target);
      if (!node || !node.isDirectory) {
        this.callbacks.onTerminalData(terminalId, `bash: cd: ${rawTarget}: No such file or directory\r\n`);
      } else {
        state.cwd = target;
        this.callbacks.onTerminalCwd(terminalId, target);
      }
      this.callbacks.onTerminalData(terminalId, this.formatPrompt(state.cwd));
      return;
    }

    if (cmd === 'export' || cmd === 'source') {
      this.callbacks.onTerminalData(
        terminalId,
        cmd === 'source' ? `\x1b[32m[env] ${line} chargé.\x1b[0m\r\n` : ''
      );
      this.callbacks.onTerminalData(terminalId, this.formatPrompt(state.cwd));
      return;
    }

    const res = await this.execCommandInCwd(line, state.cwd);
    this.logger.log({
      level: res.exitCode === 0 ? 'info' : 'warn',
      category: 'command',
      source: 'user',
      sessionId: this.sessionId,
      serverName: this.serverName,
      host: '10.42.0.18',
      title: `Terminal : ${line.slice(0, 90)}`,
      message: `Commande exécutée dans le terminal démo (exit ${res.exitCode}, ${res.durationMs}ms).`,
      command: {
        command: line,
        exitCode: res.exitCode,
        durationMs: res.durationMs,
        stdout: res.stdout,
        stderr: res.stderr,
        channel: 'pty',
      },
    });
    if (res.stdout) {
      this.callbacks.onTerminalData(terminalId, res.stdout.replace(/\r?\n/g, '\r\n'));
      if (!res.stdout.endsWith('\n')) this.callbacks.onTerminalData(terminalId, '\r\n');
    }
    if (res.stderr) {
      this.callbacks.onTerminalData(terminalId, `\x1b[31m${res.stderr.replace(/\r?\n/g, '\r\n')}\x1b[0m`);
      if (!res.stderr.endsWith('\n')) this.callbacks.onTerminalData(terminalId, '\r\n');
    }
    this.callbacks.onTerminalData(terminalId, this.formatPrompt(state.cwd));
  }

  public writeTerminalSecret(terminalId: string, _secret: string, autoSubmit: boolean): void {
    const state = this.terminals.get(terminalId);
    if (!state) return;
    // In demo sandbox, confirm masked injection without echoing plaintext
    this.callbacks.onTerminalData(
      terminalId,
      autoSubmit ? `••••••••\r\n${this.formatPrompt(state.cwd)}` : '••••••••'
    );
  }

  public resizeTerminal(): void {
    // no-op for demo
  }

  public closeTerminal(terminalId: string): void {
    this.terminals.delete(terminalId);
  }

  // --- Exec simulator ---
  public async execCommand(
    command: string,
    _timeoutMs?: number,
    audit?: ExecAuditOptions
  ): Promise<CommandExecResult> {
    const res = await this.execCommandInCwd(command, '/home/sysadmin');
    if (res.stdout) audit?.onOutput?.(res.stdout, 'stdout');
    if (res.stderr) audit?.onOutput?.(res.stderr, 'stderr');
    if (!audit?.silent) {
      this.logger.log({
        level: res.exitCode === 0 ? 'info' : 'warn',
        category: audit?.channel === 'security' ? 'security' : audit?.channel === 'admin' ? 'admin' : 'command',
        source: audit?.source ?? 'system',
        sessionId: this.sessionId,
        serverName: this.serverName,
        host: '10.42.0.18',
        title: `${res.exitCode === 0 ? 'Exécution' : 'Échec'} : ${audit?.label || command.slice(0, 90)}`,
        message: `Commande terminée avec le code ${res.exitCode} en ${res.durationMs}ms.`,
        command: {
          command,
          exitCode: res.exitCode,
          durationMs: res.durationMs,
          stdout: res.stdout,
          stderr: res.stderr,
          channel: audit?.channel ?? 'exec',
        },
      });
    }
    return res;
  }

  private async execCommandInCwd(command: string, cwd: string): Promise<CommandExecResult> {
    const start = Date.now();
    const trimmed = command.trim();
    const [cmd, ...args] = trimmed.split(/\s+/);

    const ok = (stdout: string): CommandExecResult => ({
      stdout,
      stderr: '',
      exitCode: 0,
      durationMs: Date.now() - start,
    });
    const fail = (stderr: string, code = 1): CommandExecResult => ({
      stdout: '',
      stderr,
      exitCode: code,
      durationMs: Date.now() - start,
    });

    switch (cmd) {
      case 'help':
        return ok(
          `Commandes disponibles dans la sandbox Termind:\n` +
            `  ls, cd, pwd, cat, mkdir, touch, rm, echo\n` +
            `  uname, hostname, whoami, uptime, free, df, ps\n` +
            `  systemctl [status|list-units|start|stop|restart <service>]\n` +
            `  journalctl -u <service>\n` +
            `  docker [ps|logs|start|stop|restart <container>]\n` +
            `  clear\n`
        );
      case 'pwd':
        return ok(cwd + '\n');
      case 'whoami':
        return ok(this.username + '\n');
      case 'hostname':
        return ok('prod-eu-west-01\n');
      case 'uname':
        return ok(
          args.includes('-a')
            ? 'Linux prod-eu-west-01 6.8.0-51-generic #52-Ubuntu SMP PREEMPT_DYNAMIC x86_64 GNU/Linux\n'
            : 'Linux\n'
        );
      case 'uptime':
        return ok(' 15:36:12 up 14 days,  6:12,  1 user,  load average: 1.42, 1.38, 1.21\n');
      case 'free':
        return ok(
          '               total        used        free      shared  buff/cache   available\n' +
            'Mem:            31Gi        17Gi       6.1Gi       420Mi       8.2Gi        14Gi\n' +
            'Swap:          8.0Gi       1.1Gi       6.9Gi\n'
        );
      case 'df':
        return ok(
          'Filesystem      Size  Used Avail Use% Mounted on\n' +
            '/dev/nvme0n1p2  250G  118G  132G  48% /\n' +
            '/dev/nvme1n1    500G  416G   84G  84% /var/lib/docker\n' +
            '/dev/sdb1       2.0T  1.2T  760G  62% /mnt/backups\n'
        );
      case 'ls': {
        const targetArg = args.find((a) => !a.startsWith('-'));
        const target = this.resolvePath(cwd, targetArg || '.');
        const list = await this.sftpList(target);
        const long = args.some((a) => a.startsWith('-') && a.includes('l'));
        if (long) {
          const lines = list.entries.map(
            (e) =>
              `${e.permissions} 1 ${e.owner.padEnd(8)} ${e.group.padEnd(8)} ${String(e.size).padStart(7)} ${e.name}${e.isDirectory ? '/' : ''}`
          );
          return ok(lines.join('\n') + '\n');
        }
        return ok(
          list.entries.map((e) => (e.isDirectory ? `\x1b[1;34m${e.name}/\x1b[0m` : e.name)).join('  ') + '\n'
        );
      }
      case 'cat': {
        const targetArg = args[0];
        if (!targetArg) return fail('cat: fichier manquant\n');
        const target = this.resolvePath(cwd, targetArg);
        const node = this.vfs.get(target);
        if (!node || node.isDirectory) return fail(`cat: ${targetArg}: No such file\n`);
        return ok(node.content ?? '');
      }
      case 'mkdir': {
        const targetArg = args.find((a) => !a.startsWith('-'));
        if (!targetArg) return fail('mkdir: nom de dossier manquant\n');
        const target = this.resolvePath(cwd, targetArg);
        await this.sftpMkdir(target);
        return ok('');
      }
      case 'touch': {
        const targetArg = args[0];
        if (!targetArg) return fail('touch: fichier manquant\n');
        const target = this.resolvePath(cwd, targetArg);
        if (!this.vfs.has(target)) {
          await this.sftpWriteFile(target, '');
        }
        return ok('');
      }
      case 'rm': {
        const targetArg = args.find((a) => !a.startsWith('-'));
        if (!targetArg) return fail('rm: cible manquante\n');
        const target = this.resolvePath(cwd, targetArg);
        const node = this.vfs.get(target);
        if (!node) return fail(`rm: cannot remove '${targetArg}': No such file or directory\n`);
        await this.sftpDelete(target, node.isDirectory);
        return ok('');
      }
      case 'echo': {
        const msg = args
          .join(' ')
          .replace(/\$\(pwd\)/g, cwd)
          .replace(/^["']|["']$/g, '');
        return ok(msg + '\n');
      }
      case 'ps':
        return ok(
          '  PID USER       %CPU %MEM COMMAND\n' +
            this.processes
              .map((p) => `${String(p.pid).padStart(5)} ${p.user.padEnd(10)} ${p.cpuPercent.toFixed(1).padStart(4)} ${p.memPercent.toFixed(1).padStart(4)} ${p.command}`)
              .join('\n') +
            '\n'
        );
      case 'systemctl': {
        const sub = args[0];
        const svc = args[1];
        if (sub === 'list-units' || !sub) {
          return ok(
            this.services
              .map((s) => `${s.name.padEnd(28)} ${s.loadState.padEnd(8)} ${s.activeState.padEnd(9)} ${s.subState.padEnd(8)} ${s.description}`)
              .join('\n') + '\n'
          );
        }
        if (sub === 'status' && svc) {
          const found = this.services.find((s) => s.name === svc || s.name === `${svc}.service`);
          if (!found) return fail(`Unit ${svc} could not be found.\n`, 4);
          return ok(
            `● ${found.name} - ${found.description}\n` +
              `     Loaded: ${found.loadState}\n` +
              `     Active: ${found.activeState} (${found.subState})\n`
          );
        }
        if ((sub === 'start' || sub === 'stop' || sub === 'restart' || sub === 'reload') && svc) {
          return this.serviceAction(svc, sub);
        }
        return ok('systemctl OK\n');
      }
      case 'journalctl': {
        const uIdx = args.indexOf('-u');
        const svc = uIdx >= 0 ? args[uIdx + 1] : 'system';
        return ok(await this.getServiceLogs(svc || 'nginx.service', 30));
      }
      case 'docker': {
        const sub = args[0];
        if (sub === 'ps') {
          return ok(
            'CONTAINER ID   IMAGE                           STATUS                 NAMES\n' +
              this.containers
                .map((c) => `${c.id}   ${c.image.padEnd(31)} ${c.status.padEnd(22)} ${c.name}`)
                .join('\n') +
              '\n'
          );
        }
        if (sub === 'logs' && args[1]) {
          const target = args[args.length - 1];
          return ok(await this.getDockerLogs(target, 40));
        }
        if ((sub === 'start' || sub === 'stop' || sub === 'restart' || sub === 'pause' || sub === 'unpause') && args[1]) {
          return this.dockerAction(args[1], sub);
        }
        if (sub === 'exec') {
          return ok(`Connecté au conteneur ${args[args.length - 2] || 'container'} (sandbox démo).\n`);
        }
        return ok('Docker Engine 27.3.1 (sandbox démo)\n');
      }
      default:
        return ok(`[demo-exec] Commande exécutée avec succès : ${trimmed}\n`);
    }
  }

  private resolvePath(cwd: string, raw: string): string {
    if (!raw || raw === '.') return cwd;
    if (raw === '~') return '/home/sysadmin';
    const expanded = raw.startsWith('~/') ? `/home/sysadmin/${raw.slice(2)}` : raw;
    const base = expanded.startsWith('/') ? expanded : `${cwd.replace(/\/$/, '')}/${expanded}`;
    const parts: string[] = [];
    for (const seg of base.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    return '/' + parts.join('/');
  }

  // --- SFTP Simulator ---
  public async sftpList(dirPath: string): Promise<{ path: string; entries: SftpEntry[] }> {
    const resolved = this.resolvePath('/home/sysadmin', dirPath || '/home/sysadmin');
    const prefix = resolved === '/' ? '/' : `${resolved}/`;
    const entries: SftpEntry[] = [];

    for (const [p, node] of this.vfs.entries()) {
      if (p === resolved || !p.startsWith(prefix)) continue;
      const rest = p.slice(prefix.length);
      if (rest.includes('/')) continue;
      const perm = `${node.isDirectory ? 'd' : '-'}${node.mode & 0o400 ? 'r' : '-'}${node.mode & 0o200 ? 'w' : '-'}${node.mode & 0o100 ? 'x' : '-'}${node.mode & 0o040 ? 'r' : '-'}${node.mode & 0o020 ? 'w' : '-'}${node.mode & 0o010 ? 'x' : '-'}${node.mode & 0o004 ? 'r' : '-'}${node.mode & 0o002 ? 'w' : '-'}${node.mode & 0o001 ? 'x' : '-'}`;
      entries.push({
        name: rest,
        path: p,
        isDirectory: node.isDirectory,
        isSymlink: false,
        size: node.isDirectory ? 4096 : Buffer.byteLength(node.content || '', 'utf-8'),
        mode: node.mode,
        permissions: perm,
        owner: node.owner,
        group: node.group,
        modifiedAt: node.modifiedAt,
      });
    }

    entries.sort((a, b) => {
      if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
      return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    });

    return { path: resolved, entries };
  }

  public async sftpReadFile(filePath: string): Promise<{ content: string; size: number; encoding: string }> {
    const node = this.vfs.get(filePath);
    if (!node || node.isDirectory) {
      throw new Error(`Fichier introuvable : ${filePath}`);
    }
    const content = node.content ?? '';
    return { content, size: Buffer.byteLength(content, 'utf-8'), encoding: 'utf-8' };
  }

  public async sftpWriteFile(filePath: string, content: string): Promise<void> {
    const existing = this.vfs.get(filePath);
    this.vfs.set(filePath, {
      isDirectory: false,
      content,
      mode: existing?.mode ?? 0o644,
      owner: existing?.owner ?? 'sysadmin',
      group: existing?.group ?? 'sysadmin',
      modifiedAt: Date.now(),
    });
  }

  public async sftpWriteFileSudo(
    filePath: string,
    content: string,
    _sudoPassword?: string
  ): Promise<void> {
    const existing = this.vfs.get(filePath);
    this.vfs.set(filePath, {
      isDirectory: false,
      content,
      mode: existing?.mode ?? 0o644,
      owner: existing?.owner ?? 'root',
      group: existing?.group ?? 'root',
      modifiedAt: Date.now(),
    });
  }

  public async sftpMkdir(dirPath: string): Promise<void> {
    this.vfs.set(dirPath, {
      isDirectory: true,
      mode: 0o755,
      owner: 'sysadmin',
      group: 'sysadmin',
      modifiedAt: Date.now(),
    });
  }

  public async sftpRename(oldPath: string, newPath: string): Promise<void> {
    const node = this.vfs.get(oldPath);
    if (!node) throw new Error('Source introuvable');
    this.vfs.delete(oldPath);
    this.vfs.set(newPath, { ...node, modifiedAt: Date.now() });
  }

  public async sftpDelete(targetPath: string, isDirectory: boolean): Promise<void> {
    this.vfs.delete(targetPath);
    if (isDirectory) {
      const prefix = `${targetPath}/`;
      for (const k of [...this.vfs.keys()]) {
        if (k.startsWith(prefix)) this.vfs.delete(k);
      }
    }
  }

  public async sftpChmod(targetPath: string, mode: string): Promise<void> {
    const node = this.vfs.get(targetPath);
    const parsed = Number.parseInt(mode, 8);
    if (node && !Number.isNaN(parsed)) {
      node.mode = parsed;
    }
  }

  public async sftpUploadFile(localPath: string, remotePath: string): Promise<void> {
    const content = fs.readFileSync(localPath, 'utf-8');
    await this.sftpWriteFile(remotePath, content);
  }

  public async sftpDownloadFile(remotePath: string, localPath: string): Promise<void> {
    const { content } = await this.sftpReadFile(remotePath);
    fs.writeFileSync(localPath, content, 'utf-8');
  }

  // --- Admin ---
  public async listProcesses(): Promise<ProcessInfo[]> {
    return [...this.processes];
  }

  public async killProcess(pid: number, signal: 'SIGTERM' | 'SIGKILL'): Promise<CommandExecResult> {
    const idx = this.processes.findIndex((p) => p.pid === pid);
    if (idx < 0) return { stdout: '', stderr: `kill: (${pid}) - No such process`, exitCode: 1, durationMs: 12 };
    if (pid === 1) return { stdout: '', stderr: 'Refus de tuer PID 1', exitCode: 1, durationMs: 10 };
    this.processes.splice(idx, 1);
    return { stdout: `Signal ${signal} envoyé au PID ${pid}.\n`, stderr: '', exitCode: 0, durationMs: 18 };
  }

  public async listServices(): Promise<SystemdService[]> {
    return [...this.services];
  }

  public async serviceAction(
    serviceName: string,
    action: 'start' | 'stop' | 'restart' | 'reload'
  ): Promise<CommandExecResult> {
    const normalized = serviceName.endsWith('.service') ? serviceName : `${serviceName}.service`;
    const svc = this.services.find((s) => s.name === normalized);
    if (!svc) return { stdout: '', stderr: `Unit ${normalized} not found.`, exitCode: 4, durationMs: 15 };

    if (action === 'stop') {
      svc.activeState = 'inactive';
      svc.subState = 'dead';
    } else {
      svc.activeState = 'active';
      svc.subState = 'running';
    }
    return {
      stdout: `systemctl ${action} ${normalized} — OK (${svc.activeState}/${svc.subState})\n`,
      stderr: '',
      exitCode: 0,
      durationMs: 42,
    };
  }

  public async getServiceLogs(serviceName: string, _lines?: number): Promise<string> {
    const normalized = serviceName.endsWith('.service') ? serviceName : `${serviceName}.service`;
    if (normalized === 'redis-exporter.service') {
      return [
        '2026-12-27T14:38:10+0100 prod-eu-west-01 systemd[1]: Starting Prometheus Redis Metrics Exporter...',
        '2026-12-27T14:38:11+0100 prod-eu-west-01 redis_exporter[3982]: level=info msg="Redis Metrics Exporter v1.58.0"',
        '2026-12-27T14:38:14+0100 prod-eu-west-01 redis_exporter[3982]: level=error msg="Couldn\'t connect to redis instance (redis://localhost:6379): dial timeout"',
        '2026-12-27T14:38:14+0100 prod-eu-west-01 systemd[1]: redis-exporter.service: Main process exited, code=exited, status=1/FAILURE',
        '2026-12-27T14:38:14+0100 prod-eu-west-01 systemd[1]: redis-exporter.service: Failed with result \'exit-code\'.',
      ].join('\n');
    }
    return [
      `2026-12-27T14:01:02+0100 prod-eu-west-01 systemd[1]: Started ${normalized}.`,
      `2026-12-27T14:25:44+0100 prod-eu-west-01 ${normalized.replace('.service', '')}[1124]: Health probe OK — latency=2.4ms`,
      `2026-12-27T15:12:08+0100 prod-eu-west-01 ${normalized.replace('.service', '')}[1124]: Worker pool healthy (active connections: 42)`,
    ].join('\n');
  }

  public async getDockerStatus(): Promise<DockerStatus> {
    return {
      available: true,
      version: '27.3.1',
      containers: [...this.containers],
    };
  }

  public async dockerAction(
    containerId: string,
    action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause'
  ): Promise<CommandExecResult> {
    const c = this.containers.find((x) => x.id === containerId || x.name === containerId);
    if (!c) return { stdout: '', stderr: `Container ${containerId} not found`, exitCode: 1, durationMs: 12 };

    if (action === 'stop') {
      c.state = 'exited';
      c.status = 'Exited (0) just now';
      c.cpuPercent = 0;
    } else if (action === 'pause') {
      c.state = 'paused';
      c.status = 'Up (Paused)';
    } else {
      c.state = 'running';
      c.status = 'Up less than a minute (healthy)';
      c.cpuPercent = Math.round((2 + demoRandom() * 14) * 10) / 10;
    }
    return { stdout: `${c.name}\n`, stderr: '', exitCode: 0, durationMs: 55 };
  }

  public async getDockerLogs(containerId: string, _lines?: number): Promise<string> {
    const c = this.containers.find((x) => x.id === containerId || x.name === containerId);
    const name = c?.name || containerId;
    return [
      `2026-12-27T14:10:02.114Z [${name}] Server initialized in production mode`,
      `2026-12-27T14:24:19.482Z [${name}] Connected to upstream pool (latency=1.8ms)`,
      `2026-12-27T15:02:41.009Z [${name}] GET /healthz 200 1.2ms`,
      `2026-12-27T15:28:11.832Z [${name}] Processed 1,420 requests in last 60s (p99=18ms)`,
    ].join('\n');
  }

  public async getSecurityAudit(): Promise<SecurityAuditSnapshot> {
    const start = Date.now();
    const partial = {
      timestamp: Date.now(),
      durationMs: Math.max(24, Date.now() - start + 38),
      ports: [
        { protocol: 'TCP', address: '0.0.0.0', port: 22, process: 'sshd', pid: 4820, exposed: true },
        { protocol: 'TCP', address: '0.0.0.0', port: 443, process: 'nginx', pid: 1124, exposed: true },
        { protocol: 'TCP', address: '0.0.0.0', port: 8080, process: 'docker-proxy', pid: 2218, exposed: true },
        { protocol: 'TCP', address: '127.0.0.1', port: 5432, process: 'postgres', pid: 1480, exposed: false },
        { protocol: 'TCP', address: '127.0.0.1', port: 6379, process: 'redis-server', pid: 2491, exposed: false },
        { protocol: 'TCP', address: '127.0.0.1', port: 9090, process: 'prometheus', pid: 3104, exposed: false },
      ],
      firewall: {
        engine: 'ufw' as const,
        active: true,
        defaultPolicy: 'deny (incoming), allow (outgoing), disabled (routed)',
        rules: [
          '22/tcp                     LIMIT IN    Anywhere',
          '443/tcp                    ALLOW IN    Anywhere',
          '8080/tcp                   ALLOW IN    10.42.0.0/16',
        ],
        rawOutput:
          'Status: active\nLogging: on (low)\nDefault: deny (incoming), allow (outgoing), disabled (routed)\n\nTo                         Action      From\n--                         ------      ----\n22/tcp                     LIMIT IN    Anywhere\n443/tcp                    ALLOW IN    Anywhere\n8080/tcp                   ALLOW IN    10.42.0.0/16',
      },
      sshConfig: [
        {
          directive: 'PermitRootLogin',
          value: 'prohibit-password',
          status: 'warn' as const,
          recommendation: 'Définir PermitRootLogin no et utiliser un compte dédié avec sudo.',
        },
        {
          directive: 'PasswordAuthentication',
          value: 'no',
          status: 'ok' as const,
          recommendation: 'Authentification par clé uniquement activée.',
        },
        {
          directive: 'PubkeyAuthentication',
          value: 'yes',
          status: 'ok' as const,
          recommendation: 'Authentification par clé publique activée.',
        },
        {
          directive: 'PermitEmptyPasswords',
          value: 'no',
          status: 'ok' as const,
          recommendation: 'Mots de passe vides interdits.',
        },
        {
          directive: 'Port',
          value: '22',
          status: 'ok' as const,
          recommendation: 'Port SSH standard (22) — associer avec Fail2ban et clés SSH.',
        },
        {
          directive: 'MaxAuthTries',
          value: '6',
          status: 'warn' as const,
          recommendation: 'Réduire MaxAuthTries à 3 ou 4 pour ralentir le brute-force.',
        },
        {
          directive: 'X11Forwarding',
          value: 'no',
          status: 'ok' as const,
          recommendation: 'Transfert X11 désactivé.',
        },
      ],
      fail2ban: {
        installed: true,
        active: true,
        totalCurrentlyBanned: 7,
        jails: [
          { name: 'sshd', currentlyBanned: 5, totalBanned: 142, currentlyFailed: 3 },
          { name: 'nginx-http-auth', currentlyBanned: 2, totalBanned: 29, currentlyFailed: 1 },
        ],
      },
      failedLoginsCount: 34,
      topAttackers: [
        { ip: '185.220.101.44', attempts: 19, targetUsers: ['root', 'admin', 'ubuntu'], lastSeen: '2026-12-27 15:18:42' },
        { ip: '91.240.118.212', attempts: 11, targetUsers: ['root', 'postgres'], lastSeen: '2026-12-27 14:49:10' },
        { ip: '45.155.205.93', attempts: 4, targetUsers: ['deploy', 'test'], lastSeen: '2026-12-27 12:11:05' },
      ],
      recentLogins: [
        { user: 'sysadmin', tty: 'pts/0', fromIp: '10.42.0.5', when: 'Sun Dec 27 14:32', status: 'still logged in' },
        { user: 'sysadmin', tty: 'pts/1', fromIp: '10.42.0.5', when: 'Sat Dec 26 19:14', status: '(02:18)' },
        { user: 'ci-deploy', tty: 'pts/0', fromIp: '10.42.0.22', when: 'Fri Dec 25 09:12', status: '(00:04)' },
      ],
      recentAuthErrors: [
        '2026-12-27T15:18:42+0100 prod-eu-west-01 sshd[9412]: Failed password for invalid user admin from 185.220.101.44 port 54102 ssh2',
        '2026-12-27T15:18:39+0100 prod-eu-west-01 sshd[9410]: Failed password for root from 185.220.101.44 port 54098 ssh2',
        '2026-12-27T14:49:10+0100 prod-eu-west-01 sshd[9104]: Invalid user postgres from 91.240.118.212 port 41920',
        '2026-12-27T12:11:05+0100 prod-eu-west-01 sshd[8821]: Failed password for invalid user deploy from 45.155.205.93 port 39110 ssh2',
      ],
      updates: {
        manager: 'apt' as const,
        totalUpgradable: 7,
        securityCount: 3,
        packages: [
          { name: 'openssl', version: '3.0.13-0ubuntu3.5', isSecurity: true },
          { name: 'libssl3t64', version: '3.0.13-0ubuntu3.5', isSecurity: true },
          { name: 'openssh-server', version: '1:9.6p1-3ubuntu13.9', isSecurity: true },
          { name: 'nginx', version: '1.24.0-2ubuntu7.2', isSecurity: false },
          { name: 'containerd.io', version: '1.7.24-1', isSecurity: false },
          { name: 'curl', version: '8.5.0-2ubuntu10.6', isSecurity: false },
          { name: 'tzdata', version: '2026a-0ubuntu0.24.04', isSecurity: false },
        ],
      },
      usersAudit: {
        uidZeroAccounts: ['root'],
        sudoUsers: ['sysadmin'],
        dockerUsers: ['sysadmin', 'ci-deploy'],
        interactiveUsers: ['root', 'sysadmin', 'ci-deploy'],
        emptyPasswordAccounts: [],
        authorizedKeysCount: 2,
      },
      hardening: {
        macEngine: 'apparmor' as const,
        macStatus: 'enabled',
        autoUpdatesEnabled: true,
        rebootRequired: false,
        sysctl: [
          { key: 'net.ipv4.tcp_syncookies', label: 'Protection SYN Flood (tcp_syncookies)', value: '1', expected: '1', status: 'ok' as const },
          { key: 'kernel.randomize_va_space', label: 'ASLR Mémoire (randomize_va_space)', value: '2', expected: '2', status: 'ok' as const },
          { key: 'net.ipv4.conf.all.accept_redirects', label: 'Refus redirections ICMP', value: '0', expected: '0', status: 'ok' as const },
          { key: 'net.ipv4.conf.all.rp_filter', label: 'Anti-spoofing IP (rp_filter)', value: '1', expected: '1', status: 'ok' as const },
          { key: 'kernel.kptr_restrict', label: 'Masquage pointeurs noyau (kptr_restrict)', value: '0', expected: '1 ou 2', status: 'warn' as const },
          { key: 'fs.protected_hardlinks', label: 'Protection hardlinks', value: '1', expected: '1', status: 'ok' as const },
          { key: 'fs.protected_symlinks', label: 'Protection symlinks', value: '1', expected: '1', status: 'ok' as const },
          { key: 'net.ipv4.ip_forward', label: 'Routage IP (ip_forward)', value: '1', expected: '0 (1 si Docker/VPN)', status: 'info' as const },
        ],
      },
      tlsCerts: [
        { domain: 'api.acme.internal', path: '/etc/letsencrypt/live/api.acme.internal/fullchain.pem', expiresAt: '2027-01-11', daysRemaining: 14, status: 'warn' as const },
        { domain: 'status.acme.internal', path: '/etc/letsencrypt/live/status.acme.internal/fullchain.pem', expiresAt: '2027-03-04', daysRemaining: 66, status: 'ok' as const },
      ],
      filePermissions: [
        { path: '/etc/shadow', mode: '640', owner: 'root:shadow', expected: '640 / 600 / 000', status: 'ok' as const, detail: 'Permissions conformes.' },
        { path: '/etc/passwd', mode: '644', owner: 'root:root', expected: '644', status: 'ok' as const, detail: 'Permissions conformes.' },
        { path: '/etc/ssh/sshd_config', mode: '600', owner: 'root:root', expected: '600 / 644', status: 'ok' as const, detail: 'Permissions conformes.' },
        { path: '/etc/sudoers', mode: '440', owner: 'root:root', expected: '440 / 400', status: 'ok' as const, detail: 'Permissions conformes.' },
        { path: '/home/sysadmin/.ssh', mode: '700', owner: 'sysadmin:sysadmin', expected: '700', status: 'ok' as const, detail: 'Permissions conformes.' },
      ],
    };
    const audit: SecurityAuditSnapshot = {
      ...partial,
      ...buildSecurityScoreAndFindings(partial),
    };
    this.logger.log({
      level: 'security',
      category: 'security',
      source: 'user',
      sessionId: this.sessionId,
      serverName: this.serverName,
      host: '10.42.0.18',
      title: `Audit sécurité terminé — Score ${audit.score}/100 (${audit.grade})`,
      message: `${audit.ports.filter((p) => p.exposed).length} ports exposés, UFW actif, Fail2ban actif (${audit.fail2ban.totalCurrentlyBanned} IP bannies), ${audit.updates.securityCount} MAJ de sécurité en attente.`,
      command: {
        command: 'termind-security-audit (ss -tulnp, ufw, sshd -T, fail2ban-client, journalctl, apt)',
        exitCode: 0,
        durationMs: audit.durationMs,
        channel: 'security',
      },
    });
    return audit;
  }

  // --- Agent simulation ---
  public async getAgentStatus(): Promise<AgentStatus> {
    return {
      installed: this.agentSimulatedInstalled,
      running: this.agentSimulatedRunning,
      version: this.agentSimulatedRunning ? '1.0.0' : undefined,
      activeMode: this.agentSimulatedRunning ? 'agent' : 'demo',
      preferredMode: this.preferredMode,
      port: 47291,
      details: this.agentSimulatedRunning
        ? 'Agent simulé actif (échantillonnage haute fréquence 750ms)'
        : 'Serveur de démonstration (mode sans agent simulé)',
    };
  }

  public async setTelemetryMode(mode: TelemetryPreference): Promise<AgentStatus> {
    this.preferredMode = mode;
    if (mode === 'agentless') {
      this.agentSimulatedRunning = false;
      this.activeTelemetryMode = 'demo';
    } else if (this.agentSimulatedInstalled) {
      this.agentSimulatedRunning = true;
      this.activeTelemetryMode = 'agent';
    }
    this.callbacks.onTelemetryModeChange(this.activeTelemetryMode);
    this.startLoop();
    return this.getAgentStatus();
  }

  public async installAgent(): Promise<{ ok: boolean; log: string; status: AgentStatus }> {
    this.agentSimulatedInstalled = true;
    this.agentSimulatedRunning = true;
    this.preferredMode = 'agent';
    this.activeTelemetryMode = 'agent';
    this.callbacks.onTelemetryModeChange('agent');
    this.startLoop();
    return {
      ok: true,
      log: 'Python détecté : /usr/bin/python3\nAgent déployé dans /home/sysadmin/.local/share/termind-agent/termind-agent.py\nService termind-agent.service activé (mode démo).\nTunnel SSH 127.0.0.1:47291 vérifié (v1.0.0).',
      status: await this.getAgentStatus(),
    };
  }

  public async uninstallAgent(): Promise<{ ok: boolean; log: string; status: AgentStatus }> {
    this.agentSimulatedInstalled = false;
    this.agentSimulatedRunning = false;
    this.preferredMode = 'agentless';
    this.activeTelemetryMode = 'demo';
    this.callbacks.onTelemetryModeChange('demo');
    this.startLoop();
    return {
      ok: true,
      log: 'Agent désinstallé (mode démo). Retour à la collecte sans agent.',
      status: await this.getAgentStatus(),
    };
  }
}
