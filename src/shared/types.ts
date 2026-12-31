export type AuthType = 'password' | 'privateKey' | 'agent';
export type TelemetryPreference = 'auto' | 'agentless' | 'agent';
export type ActiveTelemetryMode = 'agentless' | 'agent' | 'demo';

export interface ServerEnvironment {
  id: string;
  name: string;
  color?: string;
  workingDir?: string;
  envVars?: Record<string, string>;
  startupScript?: string;
  defaultForProfile?: boolean;
}

export type ProfileSource = 'local' | 'ssh_config';
export type ProfileConnectionMode = 'ssh' | 'sftp_only';

export interface ServerProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  privateKeyPath?: string;
  proxyJump?: string;
  connectionMode?: ProfileConnectionMode;
  initialPath?: string;
  group: string;
  color: string;
  telemetryMode: TelemetryPreference;
  environments?: ServerEnvironment[];
  source?: ProfileSource;
  sshHostAlias?: string;
  sshConfigFile?: string;
  isDemo?: boolean;
  hasPassword?: boolean;
  hasPassphrase?: boolean;
  createdAt: number;
  lastConnectedAt?: number;
}

export interface ServerProfileSavePayload {
  id?: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  proxyJump?: string;
  connectionMode?: ProfileConnectionMode;
  initialPath?: string;
  group: string;
  color: string;
  telemetryMode: TelemetryPreference;
  environments?: ServerEnvironment[];
  saveToSshConfig?: boolean;
  sshHostAlias?: string;
  previousSshHostAlias?: string;
  isDemo?: boolean;
}

export interface SshConfigHostEntry {
  alias: string;
  customName?: string;
  customGroup?: string;
  customColor?: string;
  hostName: string;
  user: string;
  port: number;
  identityFile?: string;
  proxyJump?: string;
  sourceFile: string;
  readOnly?: boolean;
}

export interface SshConfigFileState {
  path: string;
  exists: boolean;
  content: string;
  hosts: SshConfigHostEntry[];
}

// --- Macros & Command Shortcuts ---
export interface MacroShortcut {
  id: string;
  name: string;
  category: string;
  description?: string;
  command: string;
  shortcut?: string;
  autoExecute: boolean;
  scopeProfileId?: string;
  createdAt: number;
  usageCount: number;
}

export interface MacroShortcutSavePayload {
  id?: string;
  name: string;
  category: string;
  description?: string;
  command: string;
  shortcut?: string;
  autoExecute: boolean;
  scopeProfileId?: string;
}

// --- Encrypted Terminal Password Vault ---
export interface TerminalSecret {
  id: string;
  name: string;
  category: string;
  username?: string;
  shortcut?: string;
  autoSubmit: boolean;
  scopeProfileId?: string;
  hasSecret: boolean;
  createdAt: number;
  usageCount: number;
}

export interface TerminalSecretSavePayload {
  id?: string;
  name: string;
  category: string;
  username?: string;
  secretValue?: string;
  shortcut?: string;
  autoSubmit: boolean;
  scopeProfileId?: string;
}

export type SessionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface HostInfo {
  hostname: string;
  os: string;
  kernel: string;
  arch: string;
  uptimeSeconds: number;
  ip: string;
  cpuModel: string;
  cpuCount: number;
}

export interface CpuMetrics {
  totalPercent: number;
  userPercent: number;
  systemPercent: number;
  iowaitPercent: number;
  cores: number[];
  loadAvg: [number, number, number];
  temperatureC?: number;
}

export interface MemoryMetrics {
  totalBytes: number;
  usedBytes: number;
  availableBytes: number;
  cachedBytes: number;
  buffersBytes: number;
  usedPercent: number;
  swapTotalBytes: number;
  swapUsedBytes: number;
  swapPercent: number;
}

export interface DiskPartition {
  device: string;
  mountpoint: string;
  fsType: string;
  totalBytes: number;
  usedBytes: number;
  availBytes: number;
  usedPercent: number;
}

export interface DiskIoMetrics {
  readBytesPerSec: number;
  writeBytesPerSec: number;
}

export interface NetworkInterfaceMetrics {
  iface: string;
  ip: string;
  rxBytesPerSec: number;
  txBytesPerSec: number;
  rxTotalBytes: number;
  txTotalBytes: number;
  state: string;
}

export interface SystemMetricsSnapshot {
  timestamp: number;
  mode: ActiveTelemetryMode;
  intervalMs: number;
  host: HostInfo;
  cpu: CpuMetrics;
  memory: MemoryMetrics;
  disks: DiskPartition[];
  diskIo: DiskIoMetrics;
  network: NetworkInterfaceMetrics[];
}

export interface SftpEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  isSymlink: boolean;
  size: number;
  mode: number;
  permissions: string;
  owner: string;
  group: string;
  modifiedAt: number;
}

export interface ProcessInfo {
  pid: number;
  ppid: number;
  user: string;
  cpuPercent: number;
  memPercent: number;
  rssBytes: number;
  state: string;
  command: string;
  started: string;
}

export interface SystemdService {
  name: string;
  loadState: string;
  activeState: string;
  subState: string;
  description: string;
}

export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  status: string;
  state: 'running' | 'exited' | 'paused' | 'restarting' | 'created' | 'other';
  ports: string;
  cpuPercent?: number;
  memUsage?: string;
  memPercent?: number;
  created: string;
}

export interface DockerStatus {
  available: boolean;
  version?: string;
  error?: string;
  containers: DockerContainer[];
}

export interface AgentStatus {
  installed: boolean;
  running: boolean;
  version?: string;
  activeMode: ActiveTelemetryMode;
  preferredMode: TelemetryPreference;
  port: number;
  details?: string;
}

export interface CommandExecResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  durationMs: number;
}

export interface ActiveSessionInfo {
  sessionId: string;
  profileId: string;
  profileName: string;
  environmentId?: string;
  environmentName?: string;
  startupCommand?: string;
  host: string;
  username: string;
  color: string;
  status: SessionStatus;
  telemetryMode: ActiveTelemetryMode;
  connectionMode: ProfileConnectionMode;
  isDemo: boolean;
  cwd: string;
  error?: string;
}

// --- AI Copilot types ---
export type AiProviderType = 'openai' | 'anthropic' | 'gemini' | 'ollama';
export type AiAutonomyMode = 'hybrid' | 'strict' | 'autopilot';
export type CommandRiskLevel = 'read' | 'moderate' | 'critical';

export interface AiConfig {
  provider: AiProviderType;
  baseUrl: string;
  model: string;
  autonomyMode: AiAutonomyMode;
  temperature: number;
  maxSteps: number;
  hasApiKey: boolean;
}

export interface AiConfigSavePayload {
  provider: AiProviderType;
  apiKey?: string;
  clearApiKey?: boolean;
  baseUrl: string;
  model: string;
  autonomyMode: AiAutonomyMode;
  temperature: number;
  maxSteps: number;
}

export type AiRunPhase = 'thinking' | 'awaiting_approval' | 'executing_tool';

export interface AiToolCallRecord {
  id: string;
  name: string;
  args: Record<string, unknown>;
  riskLevel: CommandRiskLevel;
  riskReason?: string;
  status: 'pending_approval' | 'running' | 'completed' | 'rejected' | 'error';
  output?: string;
  error?: string;
  summary: string;
  startedAt?: number;
  durationMs?: number;
  exitCode?: number;
  noTimeout?: boolean;
}

export interface AiMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
  toolCalls?: AiToolCallRecord[];
  isStreaming?: boolean;
  error?: string;
  maxStepsReached?: boolean;
  phase?: AiRunPhase;
  phaseDetail?: string;
  phaseStartedAt?: number;
  currentStep?: number;
  maxSteps?: number;
  thinkingSummary?: string;
}

export interface AiModelHistoryItem {
  role: 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: Array<{ id: string; name: string; args: Record<string, unknown> }>;
  rawGeminiParts?: unknown[];
  toolCallId?: string;
  toolName?: string;
}

export interface AiConversationSummary {
  id: string;
  profileId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  preview?: string;
}

export interface AiConversationDetail extends AiConversationSummary {
  messages: AiMessage[];
}

export interface AiRunEvent {
  sessionId: string;
  conversationId: string;
  conversationSummary?: AiConversationSummary;
  runId: string;
  type:
    | 'message_update'
    | 'tool_pending'
    | 'tool_update'
    | 'run_complete'
    | 'run_error';
  message?: AiMessage;
  toolCall?: AiToolCallRecord;
  error?: string;
}

export interface TerminalDataEvent {
  sessionId: string;
  terminalId: string;
  data: string;
}

export interface TerminalCwdEvent {
  sessionId: string;
  terminalId: string;
  cwd: string;
}

export interface TerminalExitEvent {
  sessionId: string;
  terminalId: string;
}

export interface SessionStatusEvent {
  sessionId: string;
  status: SessionStatus;
  telemetryMode?: ActiveTelemetryMode;
  error?: string;
}

export interface MetricsEvent {
  sessionId: string;
  snapshot: SystemMetricsSnapshot;
}

// --- Application & Audit Logging (Untruncated) ---
export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'security';
export type LogCategory =
  | 'app'
  | 'ssh'
  | 'command'
  | 'sftp'
  | 'ai'
  | 'admin'
  | 'telemetry'
  | 'security';
export type LogSource = 'user' | 'ai' | 'system';

export interface LogCommandTrace {
  command: string;
  exitCode?: number;
  durationMs?: number;
  stdout?: string;
  stderr?: string;
  riskLevel?: CommandRiskLevel;
  approved?: boolean;
  channel?: 'exec' | 'pty' | 'sftp' | 'ai_tool' | 'admin' | 'security';
}

export interface LogErrorDetail {
  name?: string;
  message: string;
  stack?: string;
  rawResponse?: string;
  statusCode?: number;
  code?: string;
}

export interface LogEntry {
  id: string;
  timestamp: number;
  level: LogLevel;
  category: LogCategory;
  source: LogSource;
  sessionId?: string;
  serverName?: string;
  host?: string;
  title: string;
  message: string;
  command?: LogCommandTrace;
  errorDetail?: LogErrorDetail;
  meta?: Record<string, unknown>;
}

export interface RendererLogPayload {
  level: LogLevel;
  category: LogCategory;
  source?: LogSource;
  sessionId?: string;
  serverName?: string;
  title: string;
  message: string;
  errorDetail?: LogErrorDetail;
  meta?: Record<string, unknown>;
}

// --- Linux Server Security Audit ---
export interface ListeningPort {
  protocol: string;
  address: string;
  port: number;
  process: string;
  pid?: number;
  exposed: boolean;
}

export interface FirewallInfo {
  engine: 'ufw' | 'firewalld' | 'nftables' | 'iptables' | 'none' | 'unknown';
  active: boolean;
  defaultPolicy?: string;
  rules: string[];
  rawOutput?: string;
}

export interface SshAuditRule {
  directive: string;
  value: string;
  status: 'ok' | 'warn' | 'crit';
  recommendation: string;
}

export interface Fail2banJail {
  name: string;
  currentlyBanned: number;
  totalBanned: number;
  currentlyFailed: number;
}

export interface Fail2banInfo {
  installed: boolean;
  active: boolean;
  jails: Fail2banJail[];
  totalCurrentlyBanned: number;
}

export interface AuthFailureAttacker {
  ip: string;
  attempts: number;
  targetUsers: string[];
  lastSeen?: string;
}

export interface RecentLogin {
  user: string;
  tty: string;
  fromIp: string;
  when: string;
  status: string;
}

export interface SecurityUpdatesInfo {
  manager: 'apt' | 'dnf' | 'yum' | 'pacman' | 'apk' | 'unknown';
  totalUpgradable: number;
  securityCount: number;
  packages: Array<{ name: string; version: string; isSecurity: boolean }>;
}

export interface UsersSecurityAudit {
  uidZeroAccounts: string[];
  sudoUsers: string[];
  dockerUsers: string[];
  interactiveUsers: string[];
  emptyPasswordAccounts: string[];
  authorizedKeysCount: number;
}

export interface KernelSysctlCheck {
  key: string;
  label: string;
  value: string;
  expected: string;
  status: 'ok' | 'warn' | 'info';
}

export interface SystemHardeningInfo {
  macEngine: 'selinux' | 'apparmor' | 'none';
  macStatus: string;
  autoUpdatesEnabled: boolean;
  rebootRequired: boolean;
  sysctl: KernelSysctlCheck[];
}

export interface TlsCertStatus {
  domain: string;
  path: string;
  expiresAt: string;
  daysRemaining: number;
  status: 'ok' | 'warn' | 'crit';
}

export interface FilePermissionCheck {
  path: string;
  mode: string;
  owner: string;
  expected: string;
  status: 'ok' | 'warn' | 'crit';
  detail: string;
}

export interface SecurityFinding {
  id: string;
  severity: 'crit' | 'warn' | 'info' | 'ok';
  category:
    | 'firewall'
    | 'ssh'
    | 'ports'
    | 'fail2ban'
    | 'updates'
    | 'auth'
    | 'users'
    | 'kernel'
    | 'tls'
    | 'files';
  title: string;
  detail: string;
  remediationPrompt?: string;
}

export interface SecurityAuditSnapshot {
  timestamp: number;
  durationMs: number;
  score: number;
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  ports: ListeningPort[];
  firewall: FirewallInfo;
  sshConfig: SshAuditRule[];
  fail2ban: Fail2banInfo;
  failedLoginsCount: number;
  topAttackers: AuthFailureAttacker[];
  recentLogins: RecentLogin[];
  recentAuthErrors: string[];
  updates: SecurityUpdatesInfo;
  usersAudit?: UsersSecurityAudit;
  hardening?: SystemHardeningInfo;
  tlsCerts?: TlsCertStatus[];
  filePermissions?: FilePermissionCheck[];
  findings: SecurityFinding[];
}

export type UpdateInstallMode = 'silent_nsis' | 'portable_swap' | 'appimage_swap' | 'manual';

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion?: string;
  updateAvailable: boolean;
  releaseName?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  publishedAt?: string;
  assetName?: string;
  assetUrl?: string;
  assetSize?: number;
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'up_to_date'
    | 'downloading'
    | 'installing'
    | 'ready'
    | 'error';
  downloadPercent?: number;
  downloadedBytes?: number;
  totalBytes?: number;
  downloadedPath?: string;
  installDir?: string;
  installMode?: UpdateInstallMode;
  error?: string;
}

export interface TermindApi {
  // Window controls & clipboard
  windowMinimize: () => Promise<void>;
  windowMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  windowIsMaximized: () => Promise<boolean>;
  getAppVersion: () => Promise<string>;
  checkForUpdates: () => Promise<AppUpdateInfo>;
  downloadAndInstallUpdate: () => Promise<AppUpdateInfo>;
  openUpdateInstallerManual: () => Promise<void>;
  onUpdateStatus: (cb: (info: AppUpdateInfo) => void) => () => void;
  clipboardReadText: () => Promise<string>;
  clipboardWriteText: (text: string) => Promise<void>;

  // Profiles & ~/.ssh/config
  listProfiles: () => Promise<ServerProfile[]>;
  saveProfile: (payload: ServerProfileSavePayload) => Promise<ServerProfile>;
  deleteProfile: (id: string) => Promise<void>;
  pickKeyFile: () => Promise<string | null>;
  getSshConfigState: () => Promise<SshConfigFileState>;
  saveRawSshConfig: (content: string) => Promise<{ state: SshConfigFileState; profiles: ServerProfile[] }>;

  // Sessions
  connectSession: (profileId: string, environmentId?: string) => Promise<ActiveSessionInfo>;
  disconnectSession: (sessionId: string) => Promise<void>;
  listSessions: () => Promise<ActiveSessionInfo[]>;

  // Macros & Command Shortcuts
  listMacros: () => Promise<MacroShortcut[]>;
  saveMacro: (payload: MacroShortcutSavePayload) => Promise<MacroShortcut>;
  deleteMacro: (id: string) => Promise<void>;
  recordMacroUsage: (id: string) => Promise<void>;

  // Encrypted Terminal Password Vault (secrets stay encrypted in main process)
  listTerminalSecrets: () => Promise<TerminalSecret[]>;
  saveTerminalSecret: (payload: TerminalSecretSavePayload) => Promise<TerminalSecret>;
  deleteTerminalSecret: (id: string) => Promise<void>;
  injectTerminalSecret: (sessionId: string, terminalId: string, secretId: string) => Promise<void>;
  copyTerminalSecret: (secretId: string) => Promise<void>;

  // Terminals
  openTerminal: (sessionId: string, cols: number, rows: number, initialCommand?: string) => Promise<{ terminalId: string }>;
  writeTerminal: (sessionId: string, terminalId: string, data: string) => void;
  resizeTerminal: (sessionId: string, terminalId: string, cols: number, rows: number) => void;
  closeTerminal: (sessionId: string, terminalId: string) => Promise<void>;

  // SFTP & Remote Files
  sftpList: (sessionId: string, dirPath: string) => Promise<{ path: string; entries: SftpEntry[] }>;
  sftpReadFile: (sessionId: string, filePath: string) => Promise<{ content: string; size: number; encoding: string }>;
  sftpWriteFile: (sessionId: string, filePath: string, content: string) => Promise<void>;
  sftpMkdir: (sessionId: string, dirPath: string) => Promise<void>;
  sftpRename: (sessionId: string, oldPath: string, newPath: string) => Promise<void>;
  sftpDelete: (sessionId: string, targetPath: string, isDirectory: boolean) => Promise<void>;
  sftpChmod: (sessionId: string, targetPath: string, mode: string) => Promise<void>;
  sftpUploadDialog: (sessionId: string, remoteDir: string) => Promise<{ uploaded: string[] }>;
  sftpUploadLocalPaths: (sessionId: string, localPaths: string[], remoteDir: string) => Promise<{ uploaded: string[] }>;
  getLocalFilePath: (file: File) => string;
  sftpDownloadDialog: (sessionId: string, remotePath: string, defaultName: string) => Promise<{ savedPath: string | null }>;

  // Admin & Telemetry
  getMetricsSnapshot: (sessionId: string) => Promise<SystemMetricsSnapshot | null>;
  listProcesses: (sessionId: string) => Promise<ProcessInfo[]>;
  killProcess: (sessionId: string, pid: number, signal: 'SIGTERM' | 'SIGKILL') => Promise<CommandExecResult>;
  listServices: (sessionId: string) => Promise<SystemdService[]>;
  serviceAction: (sessionId: string, serviceName: string, action: 'start' | 'stop' | 'restart' | 'reload') => Promise<CommandExecResult>;
  getServiceLogs: (sessionId: string, serviceName: string, lines?: number) => Promise<string>;
  getDockerStatus: (sessionId: string) => Promise<DockerStatus>;
  dockerAction: (sessionId: string, containerId: string, action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause') => Promise<CommandExecResult>;
  getDockerLogs: (sessionId: string, containerId: string, lines?: number) => Promise<string>;
  getSecurityAudit: (sessionId: string) => Promise<SecurityAuditSnapshot>;

  // Agent management
  getAgentStatus: (sessionId: string) => Promise<AgentStatus>;
  setTelemetryMode: (sessionId: string, mode: TelemetryPreference) => Promise<AgentStatus>;
  installAgent: (sessionId: string) => Promise<{ ok: boolean; log: string; status: AgentStatus }>;
  uninstallAgent: (sessionId: string) => Promise<{ ok: boolean; log: string; status: AgentStatus }>;

  // AI Copilot (persistent multi-session conversations per server profile)
  getAiConfig: () => Promise<AiConfig>;
  saveAiConfig: (payload: AiConfigSavePayload) => Promise<AiConfig>;
  listOllamaModels: (baseUrl: string) => Promise<string[]>;
  aiListConversations: (profileId: string) => Promise<AiConversationSummary[]>;
  aiCreateConversation: (profileId: string, title?: string) => Promise<AiConversationSummary>;
  aiGetConversation: (conversationId: string) => Promise<AiConversationDetail | null>;
  aiRenameConversation: (conversationId: string, title: string) => Promise<AiConversationSummary | null>;
  aiDeleteConversation: (conversationId: string) => Promise<void>;
  aiClearConversation: (conversationId: string) => Promise<AiConversationSummary | null>;
  aiSendPrompt: (
    sessionId: string,
    conversationId: string,
    prompt: string,
    currentCwd?: string
  ) => Promise<{ runId: string; conversationId: string; userMessage: AiMessage; summary: AiConversationSummary }>;
  aiRetry: (
    sessionId: string,
    conversationId: string,
    currentCwd?: string
  ) => Promise<{ runId: string; conversationId: string; summary: AiConversationSummary }>;
  aiContinue: (
    sessionId: string,
    conversationId: string,
    extraSteps?: number,
    currentCwd?: string
  ) => Promise<{ runId: string; conversationId: string; summary: AiConversationSummary }>;
  aiAbort: (runId: string) => Promise<void>;
  aiKillTool: (runId: string, toolCallId: string) => Promise<void>;
  aiResolveApproval: (
    runId: string,
    toolCallId: string,
    approved: boolean,
    editedCommand?: string,
    options?: { useSudo?: boolean; sudoPassword?: string; noTimeout?: boolean }
  ) => Promise<void>;

  // Logs & Audit
  listLogs: () => Promise<LogEntry[]>;
  clearLogs: () => Promise<void>;
  exportLogs: (format: 'jsonl' | 'text', sessionId?: string) => Promise<{ savedPath: string | null; count: number }>;
  openLogsFolder: () => Promise<string>;
  getLogsDirectory: () => Promise<string>;
  logFromRenderer: (payload: RendererLogPayload) => Promise<LogEntry>;

  // Event Subscriptions
  onTerminalData: (cb: (ev: TerminalDataEvent) => void) => () => void;
  onTerminalCwd: (cb: (ev: TerminalCwdEvent) => void) => () => void;
  onTerminalExit: (cb: (ev: TerminalExitEvent) => void) => () => void;
  onMetrics: (cb: (ev: MetricsEvent) => void) => () => void;
  onSessionStatus: (cb: (ev: SessionStatusEvent) => void) => () => void;
  onAiEvent: (cb: (ev: AiRunEvent) => void) => () => void;
  onLogEntry: (cb: (entry: LogEntry) => void) => () => void;
}
