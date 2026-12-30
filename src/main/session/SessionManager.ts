import crypto from 'node:crypto';
import type { BrowserWindow } from 'electron';
import type {
  ActiveSessionInfo,
  ActiveTelemetryMode,
  SessionStatus,
  SystemMetricsSnapshot,
} from '../../shared/types';
import { buildEnvironmentInitScript } from '../../shared/environments';
import { readSshConfigState, resolveProxyJumpChain } from '../storage/sshConfig';
import type { TermindStore } from '../storage/store';
import { AuditLogger, extractErrorDetail } from '../logging/AuditLogger';
import type { ServerSessionDriver } from './types';
import { DemoSessionDriver } from './DemoSessionDriver';
import { resolveAgentScriptPath, SshSessionDriver } from './SshSessionDriver';

interface ManagedSession {
  info: ActiveSessionInfo;
  driver: ServerSessionDriver;
}

export class SessionManager {
  private sessions = new Map<string, ManagedSession>();

  constructor(
    private store: TermindStore,
    private getWindow: () => BrowserWindow | null,
    private appPath: string,
    private logger: AuditLogger
  ) {}

  private emit(channel: string, payload: unknown): void {
    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  }

  public listSessions(): ActiveSessionInfo[] {
    return [...this.sessions.values()].map((s) => ({ ...s.info }));
  }

  public getDriver(sessionId: string): ServerSessionDriver {
    const managed = this.sessions.get(sessionId);
    if (!managed) {
      throw new Error(`Session introuvable (${sessionId}).`);
    }
    return managed.driver;
  }

  public getSessionInfo(sessionId: string): ActiveSessionInfo | undefined {
    return this.sessions.get(sessionId)?.info;
  }

  public async connect(profileId: string, environmentId?: string): Promise<ActiveSessionInfo> {
    const profile = this.store.getProfileWithSecrets(profileId);
    if (!profile) {
      throw new Error('Profil serveur introuvable.');
    }

    const isSftpOnly = !profile.isDemo && profile.connectionMode === 'sftp_only';
    const env =
      isSftpOnly || environmentId === '__base__'
        ? undefined
        : environmentId
          ? profile.environments?.find((e) => e.id === environmentId)
          : profile.environments?.find((e) => e.defaultForProfile);

    const startupCommand = isSftpOnly ? undefined : buildEnvironmentInitScript(env);
    const sessionId = crypto.randomUUID();
    const initialCwd = isSftpOnly
      ? profile.initialPath?.trim() || '/'
      : env?.workingDir?.trim() || (profile.username === 'root' ? '/root' : `/home/${profile.username}`);
    const info: ActiveSessionInfo = {
      sessionId,
      profileId: profile.id,
      profileName: profile.name,
      environmentId: env?.id,
      environmentName: env?.name,
      startupCommand,
      host: profile.host,
      username: profile.username,
      color: env?.color || profile.color,
      status: 'connecting',
      telemetryMode: profile.isDemo ? 'demo' : 'agentless',
      connectionMode: isSftpOnly ? 'sftp_only' : 'ssh',
      isDemo: Boolean(profile.isDemo),
      cwd: initialCwd,
    };

    const callbacks = {
      onTerminalData: (terminalId: string, data: string) => {
        this.emit('termind:terminal:data', { sessionId, terminalId, data });
      },
      onTerminalCwd: (terminalId: string, cwd: string) => {
        info.cwd = cwd;
        this.emit('termind:terminal:cwd', { sessionId, terminalId, cwd });
      },
      onTerminalExit: (terminalId: string) => {
        this.emit('termind:terminal:exit', { sessionId, terminalId });
      },
      onMetrics: (snapshot: SystemMetricsSnapshot) => {
        info.telemetryMode = snapshot.mode;
        this.emit('termind:metrics', { sessionId, snapshot });
      },
      onStatusChange: (status: SessionStatus, error?: string) => {
        info.status = status;
        info.error = error;
        this.emit('termind:session:status', {
          sessionId,
          status,
          telemetryMode: info.telemetryMode,
          error,
        });
      },
      onTelemetryModeChange: (mode: ActiveTelemetryMode) => {
        info.telemetryMode = mode;
        this.emit('termind:session:status', {
          sessionId,
          status: info.status,
          telemetryMode: mode,
        });
      },
    };

    const jumpChain =
      !profile.isDemo && profile.proxyJump
        ? resolveProxyJumpChain(
            profile.proxyJump,
            profile.username,
            readSshConfigState().hosts,
            this.store
              .listProfiles()
              .map((p) => this.store.getProfileWithSecrets(p.id))
              .filter((p): p is NonNullable<typeof p> => p !== null)
          )
        : [];

    const driver: ServerSessionDriver = profile.isDemo
      ? new DemoSessionDriver(sessionId, profile.name, profile.username, callbacks, this.logger)
      : new SshSessionDriver(
          sessionId,
          profile,
          callbacks,
          resolveAgentScriptPath(this.appPath),
          this.logger,
          jumpChain
        );

    this.sessions.set(sessionId, { info, driver });

    this.logger.log({
      level: 'info',
      category: 'ssh',
      source: 'user',
      sessionId,
      serverName: profile.name,
      host: profile.host,
      title: `Connexion à ${profile.name}${env ? ` · ${env.name}` : ''}`,
      message: `Ouverture de session ${profile.isDemo ? 'Démo' : 'SSH'} vers ${profile.username}@${profile.host}:${profile.port} (auth: ${profile.authType})${env ? ` avec l’environnement "${env.name}"` : ''}.`,
      meta: env
        ? {
            environmentId: env.id,
            environmentName: env.name,
            workingDir: env.workingDir,
            startupScript: env.startupScript,
          }
        : undefined,
    });

    try {
      await driver.connect();
      info.status = 'connected';
      info.telemetryMode = driver.activeTelemetryMode;
      this.store.markProfileConnected(profile.id);
      this.logger.log({
        level: 'info',
        category: 'ssh',
        source: 'system',
        sessionId,
        serverName: profile.name,
        host: profile.host,
        title: `Session établie — ${profile.name}`,
        message: `Connecté avec succès à ${profile.username}@${profile.host}:${profile.port} (télémétrie : ${info.telemetryMode}).`,
      });
      this.emit('termind:session:status', {
        sessionId,
        status: 'connected',
        telemetryMode: info.telemetryMode,
      });
      return { ...info };
    } catch (err) {
      this.sessions.delete(sessionId);
      const message = err instanceof Error ? err.message : String(err);
      this.logger.log({
        level: 'error',
        category: 'ssh',
        source: 'system',
        sessionId,
        serverName: profile.name,
        host: profile.host,
        title: `Échec de connexion SSH — ${profile.name}`,
        message: `Impossible de se connecter à ${profile.username}@${profile.host}:${profile.port} : ${message}`,
        errorDetail: extractErrorDetail(err),
        meta: { host: profile.host, port: profile.port, username: profile.username, authType: profile.authType },
      });
      throw new Error(`Échec de connexion à ${profile.host}: ${message}`);
    }
  }

  public async disconnect(sessionId: string): Promise<void> {
    const managed = this.sessions.get(sessionId);
    if (!managed) return;
    this.sessions.delete(sessionId);
    await managed.driver.disconnect();
    this.logger.log({
      level: 'info',
      category: 'ssh',
      source: 'user',
      sessionId,
      serverName: managed.info.profileName,
      host: managed.info.host,
      title: `Déconnexion — ${managed.info.profileName}`,
      message: `Session fermée pour ${managed.info.username}@${managed.info.host}.`,
    });
    this.emit('termind:session:status', {
      sessionId,
      status: 'disconnected',
    });
  }

  public async disconnectAll(): Promise<void> {
    const ids = [...this.sessions.keys()];
    await Promise.all(ids.map((id) => this.disconnect(id)));
  }
}
