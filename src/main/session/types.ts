import type {
  ActiveTelemetryMode,
  AgentStatus,
  CommandExecResult,
  DockerStatus,
  LogCommandTrace,
  LogSource,
  ProcessInfo,
  SecurityAuditSnapshot,
  SftpEntry,
  SystemdService,
  SystemMetricsSnapshot,
  TelemetryPreference,
} from '../../shared/types';

export interface ExecAuditOptions {
  source?: LogSource;
  channel?: LogCommandTrace['channel'];
  silent?: boolean;
  label?: string;
  onOutput?: (chunk: string, stream: 'stdout' | 'stderr') => void;
  signal?: AbortSignal;
  /** Secret sent to command stdin (e.g. sudo -S password). NEVER logged. */
  stdinSecret?: string;
}

export interface DriverCallbacks {
  onTerminalData: (terminalId: string, data: string) => void;
  onTerminalCwd: (terminalId: string, cwd: string) => void;
  onTerminalExit: (terminalId: string) => void;
  onMetrics: (snapshot: SystemMetricsSnapshot) => void;
  onStatusChange: (status: 'connected' | 'disconnected' | 'error', error?: string) => void;
  onTelemetryModeChange: (mode: ActiveTelemetryMode) => void;
}

export interface ServerSessionDriver {
  readonly sessionId: string;
  readonly isDemo: boolean;
  readonly activeTelemetryMode: ActiveTelemetryMode;
  readonly lastSnapshot: SystemMetricsSnapshot | null;

  connect(): Promise<void>;
  disconnect(): Promise<void>;

  // Terminals
  openTerminal(cols: number, rows: number, initialCommand?: string): Promise<string>;
  writeTerminal(terminalId: string, data: string): void;
  writeTerminalSecret(terminalId: string, secret: string, autoSubmit: boolean): void;
  resizeTerminal(terminalId: string, cols: number, rows: number): void;
  closeTerminal(terminalId: string): void;

  // Command execution (used by Admin views & AI tools)
  execCommand(command: string, timeoutMs?: number, audit?: ExecAuditOptions): Promise<CommandExecResult>;

  // SFTP
  sftpList(dirPath: string): Promise<{ path: string; entries: SftpEntry[] }>;
  sftpReadFile(filePath: string): Promise<{ content: string; size: number; encoding: string }>;
  sftpWriteFile(filePath: string, content: string): Promise<void>;
  sftpWriteFileSudo(filePath: string, content: string, sudoPassword?: string): Promise<void>;
  sftpMkdir(dirPath: string): Promise<void>;
  sftpRename(oldPath: string, newPath: string): Promise<void>;
  sftpDelete(targetPath: string, isDirectory: boolean): Promise<void>;
  sftpChmod(targetPath: string, mode: string): Promise<void>;
  sftpUploadFile(localPath: string, remotePath: string): Promise<void>;
  sftpDownloadFile(remotePath: string, localPath: string): Promise<void>;

  // Admin APIs
  listProcesses(): Promise<ProcessInfo[]>;
  killProcess(pid: number, signal: 'SIGTERM' | 'SIGKILL'): Promise<CommandExecResult>;
  listServices(): Promise<SystemdService[]>;
  serviceAction(serviceName: string, action: 'start' | 'stop' | 'restart' | 'reload'): Promise<CommandExecResult>;
  getServiceLogs(serviceName: string, lines?: number): Promise<string>;
  getDockerStatus(): Promise<DockerStatus>;
  dockerAction(containerId: string, action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause'): Promise<CommandExecResult>;
  getDockerLogs(containerId: string, lines?: number): Promise<string>;
  getSecurityAudit(): Promise<SecurityAuditSnapshot>;

  // Agent management
  getAgentStatus(): Promise<AgentStatus>;
  setTelemetryMode(mode: TelemetryPreference): Promise<AgentStatus>;
  installAgent(): Promise<{ ok: boolean; log: string; status: AgentStatus }>;
  uninstallAgent(): Promise<{ ok: boolean; log: string; status: AgentStatus }>;
}
