import { Client, type ClientChannel, type ConnectConfig, type SFTPWrapper } from 'ssh2';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  ActiveTelemetryMode,
  AgentStatus,
  CommandExecResult,
  DockerStatus,
  ProcessInfo,
  SecurityAuditSnapshot,
  ServerProfile,
  SftpEntry,
  SystemdService,
  SystemMetricsSnapshot,
  TelemetryPreference,
} from '../../shared/types';
import { AuditLogger, extractErrorDetail } from '../logging/AuditLogger';
import { expandTildePath, findDefaultSshKeyPaths, type JumpHopConfig } from '../storage/sshConfig';
import type { DriverCallbacks, ExecAuditOptions, ServerSessionDriver } from './types';

async function isSshAgentAvailable(agentPath?: string): Promise<boolean> {
  if (!agentPath) return false;
  return new Promise((resolve) => {
    const sock = net.createConnection(agentPath);
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      sock.removeAllListeners();
      sock.destroy();
      resolve(ok);
    };
    sock.setTimeout(250, () => done(false));
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
  });
}
import {
  AGENTLESS_PROBE_COMMAND,
  detectCwdFromTerminalChunk,
  formatPosixPermissions,
  parseAgentlessProbe,
  parseDockerPsAndStats,
  parseProcessList,
  parseSystemdServices,
  type TelemetryDeltaState,
} from './telemetryParsers';
import {
  parseSecurityAuditProbe,
  SECURITY_AUDIT_PROBE_COMMAND,
} from './securityParsers';

const AGENT_PORT = 47291;
const AGENTLESS_INTERVAL_MS = 3500;
const AGENT_INTERVAL_MS = 750;

export class SshSessionDriver implements ServerSessionDriver {
  public readonly sessionId: string;
  public readonly isDemo = false;
  public activeTelemetryMode: ActiveTelemetryMode = 'agentless';
  public lastSnapshot: SystemMetricsSnapshot | null = null;

  private client = new Client();
  private jumpClients: Client[] = [];
  private sftp: SFTPWrapper | null = null;
  private terminals = new Map<string, ClientChannel>();
  private terminalLineBuffers = new Map<string, string>();
  private terminalSecretMode = new Map<string, boolean>();
  private terminalOutputQueues = new Map<string, { buf: string; timer: NodeJS.Timeout | null; lastCwdCheck: number }>();
  private preferredMode: TelemetryPreference;
  private telemetryTimer: NodeJS.Timeout | null = null;
  private telemetryInFlight = false;
  private deltaState: TelemetryDeltaState | null = null;
  private connected = false;
  private agentVersion: string | undefined;
  private agentUseExecFallback = false;
  private lastAgentError: string | undefined;
  private lastTelemetryErrorAt = 0;

  constructor(
    sessionId: string,
    private profile: ServerProfile & { password?: string; passphrase?: string },
    private callbacks: DriverCallbacks,
    private agentScriptPath: string,
    private logger: AuditLogger,
    private jumpChain: JumpHopConfig[] = []
  ) {
    this.sessionId = sessionId;
    this.preferredMode = profile.telemetryMode || 'auto';
  }

  private async buildConnectConfig(
    target: {
      host: string;
      port: number;
      username: string;
      authType: 'password' | 'privateKey' | 'agent';
      privateKeyPath?: string;
      password?: string;
      passphrase?: string;
    },
    sock?: ClientChannel
  ): Promise<ConnectConfig> {
    const config: ConnectConfig = {
      ...(sock ? { sock } : { host: target.host, port: target.port || 22 }),
      username: target.username,
      readyTimeout: 15000,
      keepaliveInterval: 15000,
      keepaliveCountMax: 4,
    };

    const agentPipe =
      process.platform === 'win32'
        ? '\\\\.\\pipe\\openssh-ssh-agent'
        : process.env.SSH_AUTH_SOCK;

    if (target.authType === 'password') {
      config.password = target.password || '';
    } else if (target.authType === 'privateKey') {
      const resolvedKeyPath = target.privateKeyPath
        ? expandTildePath(target.privateKeyPath)
        : findDefaultSshKeyPaths()[0];
      if (!resolvedKeyPath) {
        throw new Error(
          'Aucune clé privée SSH configurée ou trouvée dans ~/.ssh/ (id_ed25519, id_rsa). Modifiez le profil pour sélectionner une clé ou un mot de passe.'
        );
      }
      if (!fs.existsSync(resolvedKeyPath)) {
        throw new Error(`Fichier de clé privée introuvable : ${resolvedKeyPath}`);
      }
      config.privateKey = fs.readFileSync(resolvedKeyPath);
      if (target.passphrase) {
        config.passphrase = target.passphrase;
      }
      if (await isSshAgentAvailable(agentPipe)) {
        config.agent = agentPipe;
      }
    } else if (target.authType === 'agent') {
      const agentOk = await isSshAgentAvailable(agentPipe);
      if (agentOk && agentPipe) {
        config.agent = agentPipe;
      } else {
        const fallbackKey = findDefaultSshKeyPaths()[0];
        if (fallbackKey) {
          config.privateKey = fs.readFileSync(fallbackKey);
          if (target.passphrase) {
            config.passphrase = target.passphrase;
          }
          this.logger.log({
            level: 'info',
            category: 'ssh',
            source: 'system',
            sessionId: this.sessionId,
            serverName: this.profile.name,
            host: target.host,
            title: 'Agent OpenSSH inactif — repli sur clé par défaut',
            message: `Le service ssh-agent n’est pas actif ; utilisation automatique de la clé ${fallbackKey}.`,
          });
        } else {
          throw new Error(
            'Agent OpenSSH inactif sur cette machine et aucune clé par défaut (~/.ssh/id_ed25519 ou id_rsa) trouvée. Modifiez le profil pour choisir une clé privée ou un mot de passe.'
          );
        }
      }
    }

    return config;
  }

  private connectClient(client: Client, config: ConnectConfig, label: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const onReady = () => {
        cleanup();
        try {
          const sock = (client as unknown as { _sock?: net.Socket })._sock;
          sock?.setNoDelay?.(true);
        } catch {
          // ignore
        }
        resolve();
      };
      const onError = (err: Error) => {
        cleanup();
        if (/Encrypted private key detected/i.test(err.message)) {
          reject(
            new Error(
              `Clé privée SSH protégée par passphrase (${label}). Ouvrez les paramètres du serveur pour renseigner la passphrase (ou démarrez ssh-agent).`
            )
          );
        } else {
          reject(err);
        }
      };
      const cleanup = () => {
        client.off('ready', onReady);
        client.off('error', onError);
      };
      client.once('ready', onReady);
      client.once('error', onError);
      client.connect(config);
    });
  }

  private closeJumpClients(): void {
    for (let i = this.jumpClients.length - 1; i >= 0; i--) {
      try {
        this.jumpClients[i].end();
      } catch {
        // ignore
      }
    }
    this.jumpClients = [];
  }

  public async connect(): Promise<void> {
    let tunneledSock: ClientChannel | undefined;

    if (this.jumpChain.length > 0) {
      const chainSummary = [...this.jumpChain.map((h) => `${h.username}@${h.host}:${h.port}`), `${this.profile.username}@${this.profile.host}:${this.profile.port}`].join(' → ');
      this.logger.log({
        level: 'info',
        category: 'ssh',
        source: 'system',
        sessionId: this.sessionId,
        serverName: this.profile.name,
        host: this.profile.host,
        title: `Tunnel ProxyJump (${this.jumpChain.length} saut${this.jumpChain.length > 1 ? 's' : ''})`,
        message: `Chaîne SSH : ${chainSummary}`,
      });

      try {
        for (let i = 0; i < this.jumpChain.length; i++) {
          const hop = this.jumpChain[i];
          const next = this.jumpChain[i + 1];
          const nextHost = next ? next.host : this.profile.host;
          const nextPort = next ? next.port : this.profile.port || 22;

          const hopClient = new Client();
          const hopConfig = await this.buildConnectConfig(hop, tunneledSock);
          await this.connectClient(hopClient, hopConfig, `JumpHost ${hop.label}`);
          this.jumpClients.push(hopClient);

          tunneledSock = await new Promise<ClientChannel>((resolve, reject) => {
            hopClient.forwardOut('127.0.0.1', 0, nextHost, nextPort, (err, stream) => {
              if (err) {
                reject(
                  new Error(
                    `Échec forwardOut depuis JumpHost "${hop.label}" vers ${nextHost}:${nextPort} : ${err.message}`
                  )
                );
              } else {
                resolve(stream);
              }
            });
          });
        }
      } catch (err) {
        this.closeJumpClients();
        throw err;
      }
    }

    try {
      const config = await this.buildConnectConfig(this.profile, tunneledSock);
      await this.connectClient(this.client, config, this.profile.name);
      this.connected = true;
    } catch (err) {
      this.closeJumpClients();
      throw err;
    }

    this.client.on('close', () => {
      if (this.connected) {
        this.connected = false;
        this.stopTelemetryLoop();
        this.closeJumpClients();
        this.callbacks.onStatusChange('disconnected');
      }
    });

    this.client.on('error', (err) => {
      this.logger.log({
        level: 'error',
        category: 'ssh',
        source: 'system',
        sessionId: this.sessionId,
        serverName: this.profile.name,
        host: this.profile.host,
        title: `Erreur transport SSH (${this.profile.name})`,
        message: err.message,
        errorDetail: extractErrorDetail(err),
      });
      this.callbacks.onStatusChange('error', err.message);
    });

    // SFTP-only storage mode: verify SFTP subsystem directly and skip shell/telemetry polling
    if (this.profile.connectionMode === 'sftp_only') {
      await this.getSftp();
      return;
    }

    // Determine initial telemetry mode (check agent if auto or agent)
    await this.evaluateTelemetryMode();
    this.startTelemetryLoop();
  }

  public async disconnect(): Promise<void> {
    this.connected = false;
    this.stopTelemetryLoop();
    for (const [, ch] of this.terminals) {
      try {
        ch.close();
      } catch {
        // ignore
      }
    }
    this.terminals.clear();
    this.sftp = null;
    try {
      this.client.end();
    } catch {
      // ignore
    }
    this.closeJumpClients();
  }

  // --- Terminals ---
  public async openTerminal(
    cols: number,
    rows: number,
    initialCommand?: string
  ): Promise<string> {
    if (!this.connected) throw new Error('Session SSH non connectée.');
    if (this.profile.connectionMode === 'sftp_only') {
      throw new Error('Ce profil est configuré en stockage SFTP uniquement (pas de terminal).');
    }
    const terminalId = crypto.randomUUID();

    const stream = await new Promise<ClientChannel>((resolve, reject) => {
      this.client.shell(
        {
          term: 'xterm-256color',
          cols: Math.max(20, cols || 80),
          rows: Math.max(5, rows || 24),
        },
        (err, ch) => {
          if (err) reject(err);
          else resolve(ch);
        }
      );
    });

    this.terminals.set(terminalId, stream);
    this.terminalLineBuffers.set(terminalId, '');
    this.terminalSecretMode.set(terminalId, false);
    const outQueue = { buf: '', timer: null as NodeJS.Timeout | null, lastCwdCheck: 0 };
    this.terminalOutputQueues.set(terminalId, outQueue);

    const flushOutput = () => {
      if (outQueue.timer) {
        clearTimeout(outQueue.timer);
        outQueue.timer = null;
      }
      if (!outQueue.buf) return;
      const chunk = outQueue.buf;
      outQueue.buf = '';
      this.callbacks.onTerminalData(terminalId, chunk);
    };

    const enqueueOutput = (text: string) => {
      // Fast-path: flush tiny interactive echo immediately (0ms added latency) when idle
      if (!outQueue.buf && !outQueue.timer && text.length <= 128) {
        this.callbacks.onTerminalData(terminalId, text);
      } else {
        outQueue.buf += text;
        if (outQueue.buf.length >= 65536) {
          flushOutput();
        } else if (!outQueue.timer) {
          outQueue.timer = setTimeout(flushOutput, 6);
        }
      }

      if (text.length <= 256 && /(password|passphrase|pin|token)\s*:/i.test(text)) {
        this.terminalSecretMode.set(terminalId, true);
      }
      const now = Date.now();
      if (now - outQueue.lastCwdCheck >= 150) {
        outQueue.lastCwdCheck = now;
        const tail = text.length > 512 ? text.slice(-512) : text;
        const detectedCwd = detectCwdFromTerminalChunk(tail, this.profile.username);
        if (detectedCwd) {
          this.callbacks.onTerminalCwd(terminalId, detectedCwd);
        }
      }
    };

    stream.on('data', (buf: Buffer) => {
      enqueueOutput(buf.toString('utf-8'));
    });

    stream.stderr?.on('data', (buf: Buffer) => {
      enqueueOutput(buf.toString('utf-8'));
    });

    stream.on('close', () => {
      flushOutput();
      this.terminalOutputQueues.delete(terminalId);
      this.terminals.delete(terminalId);
      this.terminalLineBuffers.delete(terminalId);
      this.terminalSecretMode.delete(terminalId);
      this.callbacks.onTerminalExit(terminalId);
    });

    if (initialCommand) {
      const normalized = initialCommand.replace(/\r\n/g, '\n').trim();
      if (normalized) {
        setTimeout(() => {
          if (this.terminals.has(terminalId)) {
            stream.write(`${normalized}\n`);
          }
        }, 180);
        this.logger.log({
          level: 'info',
          category: 'command',
          source: 'system',
          sessionId: this.sessionId,
          serverName: this.profile.name,
          host: this.profile.host,
          title: `Script de connexion : ${normalized.split('\n')[0].slice(0, 80)}`,
          message: `Script d’initialisation envoyé dans le terminal à l’ouverture.`,
          command: { command: normalized, channel: 'pty' },
        });
      }
    }

    return terminalId;
  }

  public writeTerminal(terminalId: string, data: string): void {
    const ch = this.terminals.get(terminalId);
    if (!ch) return;
    ch.write(data);

    // Track typed terminal commands for audit log (never log password prompts!)
    let buf = this.terminalLineBuffers.get(terminalId) ?? '';
    for (const char of data) {
      if (char === '\r' || char === '\n') {
        const cmd = buf.trim();
        buf = '';
        const isSecret = this.terminalSecretMode.get(terminalId) ?? false;
        this.terminalSecretMode.set(terminalId, false);
        if (cmd && !isSecret && !cmd.startsWith('\x1b')) {
          this.logger.log({
            level: 'info',
            category: 'command',
            source: 'user',
            sessionId: this.sessionId,
            serverName: this.profile.name,
            host: this.profile.host,
            title: `Terminal : ${cmd.slice(0, 90)}`,
            message: `Commande exécutée dans le terminal interactif.`,
            command: { command: cmd, channel: 'pty' },
          });
        }
      } else if (char === '\x7f' || char === '\b') {
        buf = buf.slice(0, -1);
      } else if (char === '\x03' || char === '\x15') {
        buf = '';
      } else if (char >= ' ') {
        buf += char;
      }
    }
    this.terminalLineBuffers.set(terminalId, buf);
  }

  public writeTerminalSecret(terminalId: string, secret: string, autoSubmit: boolean): void {
    const ch = this.terminals.get(terminalId);
    if (!ch) return;
    // Write directly to PTY stream bypassing terminalLineBuffers so secret is NEVER logged!
    this.terminalLineBuffers.set(terminalId, '');
    this.terminalSecretMode.set(terminalId, false);
    ch.write(autoSubmit ? `${secret}\r` : secret);
  }

  public resizeTerminal(terminalId: string, cols: number, rows: number): void {
    const ch = this.terminals.get(terminalId);
    if (ch) {
      try {
        ch.setWindow(Math.max(5, rows), Math.max(20, cols), 0, 0);
      } catch {
        // ignore resize errors on closing channels
      }
    }
  }

  public closeTerminal(terminalId: string): void {
    const ch = this.terminals.get(terminalId);
    if (ch) {
      this.terminals.delete(terminalId);
      try {
        ch.end();
      } catch {
        // ignore
      }
    }
  }

  // --- Exec ---
  public async execCommand(
    command: string,
    timeoutMs = 15000,
    audit?: ExecAuditOptions
  ): Promise<CommandExecResult> {
    if (!this.connected) throw new Error('Session SSH non connectée.');
    const start = Date.now();

    try {
      const result = await new Promise<CommandExecResult>((resolve, reject) => {
        let stdout = '';
        let stderr = '';
        let settled = false;

        let activeStream: ClientChannel | null = null;

        const timer =
          timeoutMs > 0 && Number.isFinite(timeoutMs)
            ? setTimeout(() => {
                try {
                  activeStream?.close();
                } catch {
                  // ignore
                }
                if (!settled) {
                  settled = true;
                  resolve({
                    stdout,
                    stderr: stderr + `\n[Termind] Timeout de la commande (${Math.round(timeoutMs / 1000)}s).`,
                    exitCode: 124,
                    durationMs: Date.now() - start,
                  });
                }
              }, timeoutMs)
            : null;

        const clearTimer = () => {
          if (timer) clearTimeout(timer);
        };

        const onAbort = () => {
          clearTimer();
          try {
            activeStream?.signal?.('KILL');
          } catch {
            // ignore
          }
          try {
            activeStream?.close();
          } catch {
            // ignore
          }
          if (!settled) {
            settled = true;
            resolve({
              stdout,
              stderr: stderr + '\n[Termind] Commande arrêtée (Kill) par l’utilisateur.',
              exitCode: 137,
              durationMs: Date.now() - start,
            });
          }
        };
        if (audit?.signal) {
          if (audit.signal.aborted) {
            onAbort();
            return;
          }
          audit.signal.addEventListener('abort', onAbort, { once: true });
        }

        const cleanupAbort = () => {
          audit?.signal?.removeEventListener('abort', onAbort);
        };

        this.client.exec(command, (err, stream) => {
          if (err) {
            clearTimer();
            cleanupAbort();
            if (!settled) {
              settled = true;
              reject(err);
            }
            return;
          }
          activeStream = stream;
          if (audit?.stdinSecret !== undefined) {
            stream.write(audit.stdinSecret);
            stream.end();
          }
          stream.on('data', (chunk: Buffer) => {
            const txt = chunk.toString('utf-8');
            stdout += txt;
            audit?.onOutput?.(txt, 'stdout');
          });
          stream.stderr.on('data', (chunk: Buffer) => {
            const txt = chunk.toString('utf-8');
            stderr += txt;
            audit?.onOutput?.(txt, 'stderr');
          });
          stream.on('close', (code: number | null) => {
            clearTimer();
            cleanupAbort();
            if (!settled) {
              settled = true;
              resolve({
                stdout,
                stderr,
                exitCode: typeof code === 'number' ? code : 0,
                durationMs: Date.now() - start,
              });
            }
          });
        });
      });

      if (!audit?.silent) {
        const failed = result.exitCode !== 0;
        const label = audit?.label || command.split('\n')[0].slice(0, 90);
        this.logger.log({
          level: failed ? 'warn' : 'info',
          category: audit?.channel === 'security' ? 'security' : audit?.channel === 'admin' ? 'admin' : 'command',
          source: audit?.source ?? 'system',
          sessionId: this.sessionId,
          serverName: this.profile.name,
          host: this.profile.host,
          title: `${failed ? 'Échec' : 'Exécution'} : ${label}`,
          message: failed
            ? `Commande terminée avec le code ${result.exitCode} en ${result.durationMs}ms.`
            : `Commande exécutée avec succès en ${result.durationMs}ms.`,
          command: {
            command,
            exitCode: result.exitCode,
            durationMs: result.durationMs,
            stdout: result.stdout,
            stderr: result.stderr,
            channel: audit?.channel ?? 'exec',
          },
        });
      }

      return result;
    } catch (err) {
      if (!audit?.silent) {
        this.logger.log({
          level: 'error',
          category: 'command',
          source: audit?.source ?? 'system',
          sessionId: this.sessionId,
          serverName: this.profile.name,
          host: this.profile.host,
          title: `Erreur exec SSH : ${command.split('\n')[0].slice(0, 80)}`,
          message: err instanceof Error ? err.message : String(err),
          command: { command, durationMs: Date.now() - start, channel: audit?.channel ?? 'exec' },
          errorDetail: extractErrorDetail(err),
        });
      }
      throw err;
    }
  }

  // --- SFTP ---
  private async getSftp(): Promise<SFTPWrapper> {
    if (!this.connected) throw new Error('Session SSH non connectée.');
    if (this.sftp) return this.sftp;
    this.sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
      this.client.sftp((err, sftp) => {
        if (err) reject(err);
        else resolve(sftp);
      });
    });
    this.sftp.once('close', () => {
      this.sftp = null;
    });
    return this.sftp;
  }

  public async sftpList(dirPath: string): Promise<{ path: string; entries: SftpEntry[] }> {
    const sftp = await this.getSftp();
    const resolvedPath = await new Promise<string>((resolve) => {
      const target = dirPath && dirPath !== '~' ? dirPath : '.';
      sftp.realpath(target, (err, absPath) => {
        if (err || !absPath) resolve(dirPath || '/');
        else resolve(absPath);
      });
    });

    const list = await new Promise<Array<{ filename: string; longname: string; attrs: { mode: number; size: number; mtime: number; uid: number; gid: number } }>>((resolve, reject) => {
      sftp.readdir(resolvedPath, (err, items) => {
        if (err) reject(err);
        else resolve(items as never);
      });
    });

    const entries: SftpEntry[] = list
      .filter((item) => item.filename !== '.' && item.filename !== '..')
      .map((item) => {
        const mode = item.attrs.mode ?? 0;
        const typeBits = mode & 0o170000;
        const isDirectory = typeBits === 0o040000 || item.longname?.startsWith('d');
        const isSymlink = typeBits === 0o120000 || item.longname?.startsWith('l');
        const longCols = (item.longname || '').trim().split(/\s+/);
        const owner = longCols[2] || String(item.attrs.uid ?? '');
        const group = longCols[3] || String(item.attrs.gid ?? '');
        const fullPath =
          resolvedPath === '/'
            ? `/${item.filename}`
            : `${resolvedPath.replace(/\/$/, '')}/${item.filename}`;

        return {
          name: item.filename,
          path: fullPath,
          isDirectory,
          isSymlink,
          size: item.attrs.size ?? 0,
          mode: mode & 0o7777,
          permissions: formatPosixPermissions(mode, isDirectory, isSymlink),
          owner,
          group,
          modifiedAt: (item.attrs.mtime ?? 0) * 1000,
        };
      })
      .sort((a, b) => {
        if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      });

    return { path: resolvedPath, entries };
  }

  public async sftpReadFile(filePath: string): Promise<{ content: string; size: number; encoding: string }> {
    const sftp = await this.getSftp();
    const buf = await new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      const MAX_BYTES = 2 * 1024 * 1024; // 2 MB editor cap
      const stream = sftp.createReadStream(filePath);
      stream.on('data', (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BYTES) {
          stream.destroy();
          reject(new Error('Fichier trop volumineux pour l’éditeur intégré (> 2 Mo). Utilisez Télécharger.'));
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
    return { content: buf.toString('utf-8'), size: buf.length, encoding: 'utf-8' };
  }

  public async sftpWriteFile(filePath: string, content: string): Promise<void> {
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      const stream = sftp.createWriteStream(filePath);
      stream.on('error', reject);
      stream.on('close', () => resolve());
      stream.end(Buffer.from(content, 'utf-8'));
    });
  }

  public async sftpWriteFileSudo(
    filePath: string,
    content: string,
    sudoPassword?: string
  ): Promise<void> {
    const tmpPath = `/tmp/.termind-sudo-${crypto.randomUUID()}.tmp`;
    const q = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

    // Stage content into a private 0600 temp file (via SFTP, fallback to base64 over SSH exec)
    try {
      const sftp = await this.getSftp();
      await new Promise<void>((resolve, reject) => {
        const stream = sftp.createWriteStream(tmpPath, { mode: 0o600 });
        stream.on('error', reject);
        stream.on('close', () => resolve());
        stream.end(Buffer.from(content, 'utf-8'));
      });
    } catch {
      const b64 = Buffer.from(content, 'utf-8').toString('base64');
      const stageRes = await this.execCommand(
        `umask 077 && base64 -d > ${q(tmpPath)}`,
        20000,
        { silent: true, stdinSecret: `${b64}\n` }
      );
      if (stageRes.exitCode !== 0) {
        throw new Error(`Impossible de préparer le fichier temporaire : ${stageRes.stderr || stageRes.stdout}`);
      }
    }

    try {
      // Preserve existing file permissions/ownership when overwriting via `cat "$1" > "$2"`
      const copyCmd = `sh -c 'mkdir -p "$(dirname "$2")" && cat "$1" > "$2"' _ ${q(tmpPath)} ${q(filePath)}`;
      const sudoCmd = sudoPassword
        ? `sudo -S -p '' ${copyCmd}`
        : `sudo -n ${copyCmd}`;
      const res = await this.execCommand(sudoCmd, 25000, {
        source: 'ai',
        channel: 'ai_tool',
        label: `sudo write_file ${filePath}`,
        stdinSecret: sudoPassword ? `${sudoPassword}\n` : undefined,
      });

      if (res.exitCode !== 0) {
        const errText = (res.stderr || res.stdout || '').trim();
        if (!sudoPassword && /(password is required|a terminal is required|a password is required)/i.test(errText)) {
          throw new Error(
            'sudo requiert un mot de passe. Enregistrez un mot de passe de catégorie "sudo" dans le Coffre (Ctrl+Shift+P) ou saisissez-le lors de l’approbation.'
          );
        }
        throw new Error(`Échec écriture sudo sur ${filePath} (exit ${res.exitCode}) : ${errText}`);
      }
    } finally {
      await this.execCommand(`rm -f ${q(tmpPath)}`, 5000, { silent: true }).catch(() => undefined);
    }
  }

  public async sftpMkdir(dirPath: string): Promise<void> {
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.mkdir(dirPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  public async sftpRename(oldPath: string, newPath: string): Promise<void> {
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  public async sftpDelete(targetPath: string, isDirectory: boolean): Promise<void> {
    if (isDirectory) {
      // Use rm -rf via exec for non-empty directories safely quoted
      const escaped = `'${targetPath.replace(/'/g, "'\\''")}'`;
      const res = await this.execCommand(`rm -rf -- ${escaped}`);
      if (res.exitCode !== 0) {
        throw new Error(res.stderr.trim() || 'Impossible de supprimer le dossier.');
      }
      return;
    }
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.unlink(targetPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  public async sftpChmod(targetPath: string, mode: string): Promise<void> {
    const numeric = Number.parseInt(mode, 8);
    if (Number.isNaN(numeric)) throw new Error(`Permissions octales invalides: ${mode}`);
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.chmod(targetPath, numeric, (err) => (err ? reject(err) : resolve()));
    });
  }

  public async sftpUploadFile(localPath: string, remotePath: string): Promise<void> {
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.fastPut(localPath, remotePath, (err) => (err ? reject(err) : resolve()));
    });
  }

  public async sftpDownloadFile(remotePath: string, localPath: string): Promise<void> {
    const sftp = await this.getSftp();
    await new Promise<void>((resolve, reject) => {
      sftp.fastGet(remotePath, localPath, (err) => (err ? reject(err) : resolve()));
    });
  }

  // --- Admin views ---
  public async listProcesses(): Promise<ProcessInfo[]> {
    const res = await this.execCommand(
      'ps -eo pid,ppid,user:24,pcpu,pmem,rss,stat,etime,args --sort=-pcpu 2>/dev/null | head -n 160'
    );
    return parseProcessList(res.stdout);
  }

  public async killProcess(pid: number, signal: 'SIGTERM' | 'SIGKILL'): Promise<CommandExecResult> {
    const sigFlag = signal === 'SIGKILL' ? '-9' : '-15';
    return this.execCommand(`kill ${sigFlag} ${Math.floor(pid)}`);
  }

  public async listServices(): Promise<SystemdService[]> {
    const res = await this.execCommand(
      'systemctl list-units --type=service --all --no-pager --no-legend --plain 2>/dev/null'
    );
    return parseSystemdServices(res.stdout);
  }

  public async serviceAction(
    serviceName: string,
    action: 'start' | 'stop' | 'restart' | 'reload'
  ): Promise<CommandExecResult> {
    const safeName = serviceName.replace(/[^a-zA-Z0-9@._:-]/g, '');
    const res = await this.execCommand(`systemctl ${action} ${safeName}`);
    if (res.exitCode !== 0 && /permission|access|interactive authentication|polkit/i.test(res.stderr)) {
      return this.execCommand(`sudo -n systemctl ${action} ${safeName}`);
    }
    return res;
  }

  public async getServiceLogs(serviceName: string, lines = 120): Promise<string> {
    const safeName = serviceName.replace(/[^a-zA-Z0-9@._:-]/g, '');
    const count = Math.max(10, Math.min(1000, Math.floor(lines)));
    const res = await this.execCommand(
      `journalctl -u ${safeName} -n ${count} --no-pager -o short-iso 2>&1`
    );
    return res.stdout || res.stderr || 'Aucun log disponible.';
  }

  public async getDockerStatus(): Promise<DockerStatus> {
    const ver = await this.execCommand('docker version --format "{{.Server.Version}}" 2>&1');
    if (ver.exitCode !== 0) {
      return {
        available: false,
        error: ver.stderr.trim() || ver.stdout.trim() || 'Docker non détecté ou accès refusé.',
        containers: [],
      };
    }

    const psRes = await this.execCommand(
      `docker ps -a --format "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.State}}\t{{.Ports}}\t{{.CreatedAt}}" 2>&1`
    );
    const statsRes = await this.execCommand(
      `docker stats --no-stream --format "{{.ID}}\t{{.CPUPerc}}\t{{.MemUsage}}\t{{.MemPerc}}" 2>/dev/null`
    );

    return {
      available: true,
      version: ver.stdout.trim(),
      containers: parseDockerPsAndStats(psRes.stdout, statsRes.stdout),
    };
  }

  public async dockerAction(
    containerId: string,
    action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause'
  ): Promise<CommandExecResult> {
    const safeId = containerId.replace(/[^a-zA-Z0-9_.-]/g, '');
    return this.execCommand(`docker ${action} ${safeId}`);
  }

  public async getDockerLogs(containerId: string, lines = 150): Promise<string> {
    const safeId = containerId.replace(/[^a-zA-Z0-9_.-]/g, '');
    const count = Math.max(10, Math.min(1000, Math.floor(lines)));
    const res = await this.execCommand(
      `docker logs --tail ${count} --timestamps ${safeId} 2>&1`,
      15000,
      { source: 'user', channel: 'admin', label: `docker logs ${safeId}` }
    );
    return res.stdout || res.stderr || 'Aucun log conteneur.';
  }

  public async getSecurityAudit(): Promise<SecurityAuditSnapshot> {
    const start = Date.now();
    const res = await this.execCommand(SECURITY_AUDIT_PROBE_COMMAND, 25000, {
      source: 'user',
      channel: 'security',
      label: 'Audit de sécurité Linux complet (ports, pare-feu, sshd, fail2ban, auth, MAJ)',
    });
    const audit = parseSecurityAuditProbe(res.stdout, Date.now() - start);
    this.logger.log({
      level: audit.score < 65 ? 'warn' : 'security',
      category: 'security',
      source: 'system',
      sessionId: this.sessionId,
      serverName: this.profile.name,
      host: this.profile.host,
      title: `Audit sécurité terminé — Score ${audit.score}/100 (${audit.grade})`,
      message: `${audit.ports.filter((p) => p.exposed).length} port(s) exposé(s), pare-feu ${audit.firewall.engine} (${audit.firewall.active ? 'actif' : 'inactif'}), ${audit.failedLoginsCount} échec(s) SSH (48h), ${audit.updates.securityCount} MAJ de sécurité.`,
      meta: {
        score: audit.score,
        grade: audit.grade,
        findingsCount: audit.findings.length,
        exposedPorts: audit.ports.filter((p) => p.exposed).map((p) => `${p.protocol}/${p.port}`),
      },
    });
    return audit;
  }

  // --- Dual Telemetry Engine (Agentless SSH <-> Termind Agent via SSH tunnel or loopback exec fallback) ---
  private async agentHttpGetViaTunnel<T>(httpPath: string, timeoutMs = 2500): Promise<T> {
    if (!this.connected) throw new Error('Not connected');
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Agent tunnel timeout'));
        }
      }, timeoutMs);

      this.client.forwardOut('127.0.0.1', 0, '127.0.0.1', AGENT_PORT, (err, stream) => {
        if (err) {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(err);
          }
          return;
        }
        let raw = '';
        stream.on('data', (chunk: Buffer) => {
          raw += chunk.toString('utf-8');
        });
        stream.on('error', (e: Error) => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(e);
          }
        });
        stream.on('close', () => {
          clearTimeout(timer);
          if (settled) return;
          settled = true;
          const sep = raw.indexOf('\r\n\r\n');
          if (sep < 0) {
            reject(new Error('Réponse HTTP invalide de l’agent'));
            return;
          }
          const body = raw.slice(sep + 4);
          try {
            resolve(JSON.parse(body) as T);
          } catch (parseErr) {
            reject(parseErr);
          }
        });

        stream.write(
          `GET ${httpPath} HTTP/1.1\r\nHost: 127.0.0.1:${AGENT_PORT}\r\nConnection: close\r\n\r\n`
        );
      });
    });
  }

  private async agentHttpGetViaExec<T>(httpPath: string, timeoutMs = 2500): Promise<T> {
    const url = `http://127.0.0.1:${AGENT_PORT}${httpPath}`;
    const cmd = `curl -sf --max-time 2 "${url}" 2>/dev/null || python3 -c "import urllib.request; print(urllib.request.urlopen('${url}', timeout=2).read().decode())"`;
    const res = await this.execCommand(cmd, timeoutMs, { silent: true });
    if (res.exitCode !== 0 || !res.stdout.trim()) {
      throw new Error(res.stderr.trim() || `Agent HTTP exec fallback failed (exit ${res.exitCode})`);
    }
    return JSON.parse(res.stdout.trim()) as T;
  }

  private async agentHttpGet<T>(httpPath: string, timeoutMs = 2500): Promise<T> {
    if (this.agentUseExecFallback) {
      return this.agentHttpGetViaExec<T>(httpPath, timeoutMs);
    }
    try {
      return await this.agentHttpGetViaTunnel<T>(httpPath, timeoutMs);
    } catch (tunnelErr) {
      const msg = tunnelErr instanceof Error ? tunnelErr.message : String(tunnelErr);
      // If AllowTcpForwarding is disabled in sshd_config (common on hardened servers), fall back to loopback exec!
      try {
        const res = await this.agentHttpGetViaExec<T>(httpPath, timeoutMs);
        this.agentUseExecFallback = true;
        this.logger.log({
          level: 'info',
          category: 'telemetry',
          source: 'system',
          sessionId: this.sessionId,
          serverName: this.profile.name,
          host: this.profile.host,
          title: 'Agent détecté via repli loopback SSH (AllowTcpForwarding désactivé)',
          message: `Le tunnel forwardOut a échoué (${msg}), bascule transparente sur interrogation locale 127.0.0.1:${AGENT_PORT}.`,
        });
        return res;
      } catch (execErr) {
        this.lastAgentError = `${msg} | loopback: ${execErr instanceof Error ? execErr.message : String(execErr)}`;
        throw tunnelErr;
      }
    }
  }

  private async probeAgentHealth(): Promise<{ running: boolean; version?: string; error?: string }> {
    try {
      const res = await this.agentHttpGet<{ ok: boolean; version?: string }>('/health', 2000);
      if (res?.ok) {
        this.agentVersion = res.version;
        this.lastAgentError = undefined;
        return { running: true, version: res.version };
      }
      return { running: false };
    } catch (err) {
      return { running: false, error: this.lastAgentError || (err instanceof Error ? err.message : String(err)) };
    }
  }

  private async evaluateTelemetryMode(): Promise<void> {
    if (this.preferredMode === 'agentless') {
      this.setActiveMode('agentless');
      return;
    }

    const health = await this.probeAgentHealth();
    if (health.running) {
      this.setActiveMode('agent');
    } else {
      this.setActiveMode('agentless');
    }
  }

  private setActiveMode(mode: ActiveTelemetryMode): void {
    if (this.activeTelemetryMode !== mode) {
      this.activeTelemetryMode = mode;
      this.callbacks.onTelemetryModeChange(mode);
    }
  }

  private startTelemetryLoop(): void {
    this.stopTelemetryLoop();
    const tick = async () => {
      if (!this.connected) return;
      if (!this.telemetryInFlight) {
        this.telemetryInFlight = true;
        try {
          if (this.activeTelemetryMode === 'agent') {
            try {
              const snap = await this.agentHttpGet<SystemMetricsSnapshot>('/metrics', 2200);
              snap.mode = 'agent';
              this.lastSnapshot = snap;
              this.callbacks.onMetrics(snap);
            } catch {
              // Agent disconnected -> graceful fallback to agentless SSH!
              this.setActiveMode('agentless');
            }
          } else {
            const res = await this.execCommand(AGENTLESS_PROBE_COMMAND, 5000, { silent: true });
            if (res.stdout) {
              const { snapshot, nextState } = parseAgentlessProbe(
                res.stdout,
                this.deltaState,
                AGENTLESS_INTERVAL_MS
              );
              this.deltaState = nextState;
              this.lastSnapshot = snapshot;
              this.callbacks.onMetrics(snapshot);
            }
          }
        } catch (err) {
          const now = Date.now();
          if (now - this.lastTelemetryErrorAt > 30000) {
            this.lastTelemetryErrorAt = now;
            this.logger.log({
              level: 'warn',
              category: 'telemetry',
              source: 'system',
              sessionId: this.sessionId,
              serverName: this.profile.name,
              host: this.profile.host,
              title: 'Erreur de sonde télémétrie',
              message: err instanceof Error ? err.message : String(err),
              errorDetail: extractErrorDetail(err),
            });
          }
        } finally {
          this.telemetryInFlight = false;
        }
      }
      if (this.connected) {
        const delay = this.activeTelemetryMode === 'agent' ? AGENT_INTERVAL_MS : AGENTLESS_INTERVAL_MS;
        this.telemetryTimer = setTimeout(tick, delay);
      }
    };
    void tick();
  }

  private stopTelemetryLoop(): void {
    if (this.telemetryTimer) {
      clearTimeout(this.telemetryTimer);
      this.telemetryTimer = null;
    }
  }

  public async getAgentStatus(): Promise<AgentStatus> {
    const health = await this.probeAgentHealth();
    const checkFile = await this.execCommand(
      'test -f "$HOME/.local/share/termind-agent/termind-agent.py" && echo YES || echo NO'
    );
    const installed = checkFile.stdout.trim() === 'YES' || health.running;

    return {
      installed,
      running: health.running,
      version: health.version || this.agentVersion,
      activeMode: this.activeTelemetryMode,
      preferredMode: this.preferredMode,
      port: AGENT_PORT,
      details: health.running
        ? this.agentUseExecFallback
          ? `Agent actif sur 127.0.0.1:${AGENT_PORT} (mode loopback SSH, AllowTcpForwarding désactivé)`
          : `Tunnel SSH actif vers 127.0.0.1:${AGENT_PORT} (échantillonnage 500ms)`
        : 'Collecte sans agent par sondes /proc SSH (3,5s)',
    };
  }

  public async setTelemetryMode(mode: TelemetryPreference): Promise<AgentStatus> {
    this.preferredMode = mode;
    await this.evaluateTelemetryMode();
    this.startTelemetryLoop();
    return this.getAgentStatus();
  }

  public async installAgent(): Promise<{ ok: boolean; log: string; status: AgentStatus }> {
    const logs: string[] = [];
    try {
      const pyCheck = await this.execCommand('command -v python3');
      if (pyCheck.exitCode !== 0) {
        const status = await this.getAgentStatus();
        return {
          ok: false,
          log: 'Python 3 est requis sur le serveur cible pour exécuter termind-agent.',
          status,
        };
      }
      logs.push(`Python détecté : ${pyCheck.stdout.trim()}`);

      const homeRes = await this.execCommand('printf "%s" "$HOME"');
      const homeDir = homeRes.stdout.trim() || '/root';
      const remoteDir = `${homeDir}/.local/share/termind-agent`;
      const remoteScript = `${remoteDir}/termind-agent.py`;

      await this.execCommand(`mkdir -p "${remoteDir}"`);
      const scriptContent = fs.readFileSync(this.agentScriptPath, 'utf-8');
      await this.sftpWriteFile(remoteScript, scriptContent);
      await this.execCommand(`chmod +x "${remoteScript}"`);
      logs.push(`Agent déployé dans ${remoteScript}`);

      // Stop any existing instance
      await this.execCommand('pkill -f "termind-agent.py" 2>/dev/null || true');

      // Try systemd --user first, fallback to nohup background daemon
      const unitInstall = await this.execCommand(`
mkdir -p "$HOME/.config/systemd/user"
cat > "$HOME/.config/systemd/user/termind-agent.service" <<'EOF'
[Unit]
Description=Termind Lightweight Linux Telemetry Agent
After=network.target

[Service]
ExecStart=/usr/bin/env python3 ${remoteScript}
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
EOF
systemctl --user daemon-reload && systemctl --user enable termind-agent.service && systemctl --user restart termind-agent.service
`);

      if (unitInstall.exitCode === 0) {
        logs.push('Service systemd utilisateur (termind-agent.service) activé et démarré.');
      } else {
        logs.push('systemd --user indisponible, démarrage en démon arrière-plan (nohup)...');
        await this.execCommand(
          `nohup python3 "${remoteScript}" > "${remoteDir}/agent.log" 2>&1 < /dev/null &`
        );
      }

      // Retry /health up to 4 times (2.8s total) to let systemd + Python start cleanly
      this.agentUseExecFallback = false;
      let health: { running: boolean; version?: string; error?: string } = { running: false };
      for (let attempt = 0; attempt < 4; attempt++) {
        await new Promise((r) => setTimeout(r, 700));
        health = await this.probeAgentHealth();
        if (health.running) break;
      }

      if (health.running) {
        this.preferredMode = 'agent';
        this.setActiveMode('agent');
        this.startTelemetryLoop();
        logs.push(
          `Agent opérationnel (v${health.version})${this.agentUseExecFallback ? ' via repli loopback SSH' : ' via tunnel SSH'} — bascule automatique en mode haute précision !`
        );
        return { ok: true, log: logs.join('\n'), status: await this.getAgentStatus() };
      }

      const diag = await this.execCommand(
        `(journalctl --user -u termind-agent.service -n 15 --no-pager 2>/dev/null || tail -n 20 "${remoteDir}/agent.log" 2>/dev/null || true)`
      );
      logs.push('L’agent ne répond pas sur 127.0.0.1:47291.');
      if (health.error) logs.push(`Détail sonde : ${health.error}`);
      if (diag.stdout.trim()) logs.push(`Journaux agent :\n${diag.stdout.trim()}`);
      return { ok: false, log: logs.join('\n'), status: await this.getAgentStatus() };
    } catch (err) {
      logs.push(`Erreur : ${err instanceof Error ? err.message : String(err)}`);
      return { ok: false, log: logs.join('\n'), status: await this.getAgentStatus() };
    }
  }

  public async uninstallAgent(): Promise<{ ok: boolean; log: string; status: AgentStatus }> {
    const res = await this.execCommand(`
systemctl --user disable --now termind-agent.service 2>/dev/null || true
rm -f "$HOME/.config/systemd/user/termind-agent.service" 2>/dev/null || true
systemctl --user daemon-reload 2>/dev/null || true
pkill -f "termind-agent.py" 2>/dev/null || true
rm -rf "$HOME/.local/share/termind-agent"
echo "Agent désinstallé."
`);
    this.preferredMode = 'agentless';
    this.setActiveMode('agentless');
    this.startTelemetryLoop();
    return {
      ok: true,
      log: res.stdout.trim() || 'Agent désinstallé.',
      status: await this.getAgentStatus(),
    };
  }
}

export function resolveAgentScriptPath(appPath: string): string {
  const candidates = [
    path.join(appPath, 'resources', 'agent', 'termind-agent.py'),
    path.join(process.resourcesPath || '', 'agent', 'termind-agent.py'),
    path.join(__dirname, '..', '..', 'resources', 'agent', 'termind-agent.py'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}
