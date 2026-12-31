import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type {
  AiConfigSavePayload,
  AiRunEvent,
  AppUpdateInfo,
  LogEntry,
  MacroShortcutSavePayload,
  MetricsEvent,
  RendererLogPayload,
  ServerProfileSavePayload,
  SessionStatusEvent,
  TelemetryPreference,
  TerminalCwdEvent,
  TerminalDataEvent,
  TerminalExitEvent,
  TerminalSecretSavePayload,
  TermindApi,
} from '../shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => cb(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: TermindApi = {
  // Window & Clipboard
  windowMinimize: () => ipcRenderer.invoke('termind:window:minimize'),
  windowMaximize: () => ipcRenderer.invoke('termind:window:maximize'),
  windowClose: () => ipcRenderer.invoke('termind:window:close'),
  windowIsMaximized: () => ipcRenderer.invoke('termind:window:isMaximized'),
  getAppVersion: () => ipcRenderer.invoke('termind:app:version'),
  checkForUpdates: () => ipcRenderer.invoke('termind:update:check'),
  downloadAndInstallUpdate: () => ipcRenderer.invoke('termind:update:install'),
  openUpdateInstallerManual: () => ipcRenderer.invoke('termind:update:openManual'),
  onUpdateStatus: (cb) => subscribe<AppUpdateInfo>('termind:update:status', cb),
  clipboardReadText: () => ipcRenderer.invoke('termind:clipboard:readText'),
  clipboardWriteText: (text: string) => ipcRenderer.invoke('termind:clipboard:writeText', text),

  // Profiles & ~/.ssh/config
  listProfiles: () => ipcRenderer.invoke('termind:profiles:list'),
  saveProfile: (payload: ServerProfileSavePayload) => ipcRenderer.invoke('termind:profiles:save', payload),
  deleteProfile: (id: string) => ipcRenderer.invoke('termind:profiles:delete', id),
  pickKeyFile: () => ipcRenderer.invoke('termind:profiles:pickKeyFile'),
  getSshConfigState: () => ipcRenderer.invoke('termind:sshConfig:get'),
  saveRawSshConfig: (content: string) => ipcRenderer.invoke('termind:sshConfig:saveRaw', content),

  // Sessions
  connectSession: (profileId: string, environmentId?: string) =>
    ipcRenderer.invoke('termind:sessions:connect', profileId, environmentId),
  disconnectSession: (sessionId: string) => ipcRenderer.invoke('termind:sessions:disconnect', sessionId),
  listSessions: () => ipcRenderer.invoke('termind:sessions:list'),

  // Macros & Command Shortcuts
  listMacros: () => ipcRenderer.invoke('termind:macros:list'),
  saveMacro: (payload: MacroShortcutSavePayload) => ipcRenderer.invoke('termind:macros:save', payload),
  deleteMacro: (id: string) => ipcRenderer.invoke('termind:macros:delete', id),
  recordMacroUsage: (id: string) => ipcRenderer.invoke('termind:macros:usage', id),

  // Encrypted Terminal Password Vault
  listTerminalSecrets: () => ipcRenderer.invoke('termind:secrets:list'),
  saveTerminalSecret: (payload: TerminalSecretSavePayload) =>
    ipcRenderer.invoke('termind:secrets:save', payload),
  deleteTerminalSecret: (id: string) => ipcRenderer.invoke('termind:secrets:delete', id),
  injectTerminalSecret: (sessionId: string, terminalId: string, secretId: string) =>
    ipcRenderer.invoke('termind:secrets:inject', sessionId, terminalId, secretId),
  copyTerminalSecret: (secretId: string) =>
    ipcRenderer.invoke('termind:secrets:copy', secretId),

  // Terminals (fire-and-forget IPC on write/resize for minimal keystroke latency)
  openTerminal: (sessionId, cols, rows, initialCommand) =>
    ipcRenderer.invoke('termind:terminal:open', sessionId, cols, rows, initialCommand),
  writeTerminal: (sessionId, terminalId, data) => {
    ipcRenderer.send('termind:terminal:write', sessionId, terminalId, data);
  },
  resizeTerminal: (sessionId, terminalId, cols, rows) => {
    ipcRenderer.send('termind:terminal:resize', sessionId, terminalId, cols, rows);
  },
  closeTerminal: (sessionId, terminalId) =>
    ipcRenderer.invoke('termind:terminal:close', sessionId, terminalId),

  // SFTP
  sftpList: (sessionId, dirPath) => ipcRenderer.invoke('termind:sftp:list', sessionId, dirPath),
  sftpReadFile: (sessionId, filePath) => ipcRenderer.invoke('termind:sftp:readFile', sessionId, filePath),
  sftpWriteFile: (sessionId, filePath, content) =>
    ipcRenderer.invoke('termind:sftp:writeFile', sessionId, filePath, content),
  sftpMkdir: (sessionId, dirPath) => ipcRenderer.invoke('termind:sftp:mkdir', sessionId, dirPath),
  sftpRename: (sessionId, oldPath, newPath) =>
    ipcRenderer.invoke('termind:sftp:rename', sessionId, oldPath, newPath),
  sftpDelete: (sessionId, targetPath, isDirectory) =>
    ipcRenderer.invoke('termind:sftp:delete', sessionId, targetPath, isDirectory),
  sftpChmod: (sessionId, targetPath, mode) =>
    ipcRenderer.invoke('termind:sftp:chmod', sessionId, targetPath, mode),
  sftpUploadDialog: (sessionId, remoteDir) =>
    ipcRenderer.invoke('termind:sftp:uploadDialog', sessionId, remoteDir),
  sftpUploadLocalPaths: (sessionId, localPaths, remoteDir) =>
    ipcRenderer.invoke('termind:sftp:uploadLocalPaths', sessionId, localPaths, remoteDir),
  getLocalFilePath: (file: File) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return (file as File & { path?: string }).path || '';
    }
  },
  sftpDownloadDialog: (sessionId, remotePath, defaultName) =>
    ipcRenderer.invoke('termind:sftp:downloadDialog', sessionId, remotePath, defaultName),

  // Admin & Telemetry
  getMetricsSnapshot: (sessionId) => ipcRenderer.invoke('termind:metrics:snapshot', sessionId),
  listProcesses: (sessionId) => ipcRenderer.invoke('termind:admin:processes', sessionId),
  killProcess: (sessionId, pid, signal) =>
    ipcRenderer.invoke('termind:admin:killProcess', sessionId, pid, signal),
  listServices: (sessionId) => ipcRenderer.invoke('termind:admin:services', sessionId),
  serviceAction: (sessionId, serviceName, action) =>
    ipcRenderer.invoke('termind:admin:serviceAction', sessionId, serviceName, action),
  getServiceLogs: (sessionId, serviceName, lines) =>
    ipcRenderer.invoke('termind:admin:serviceLogs', sessionId, serviceName, lines),
  getDockerStatus: (sessionId) => ipcRenderer.invoke('termind:admin:dockerStatus', sessionId),
  dockerAction: (sessionId, containerId, action) =>
    ipcRenderer.invoke('termind:admin:dockerAction', sessionId, containerId, action),
  getDockerLogs: (sessionId, containerId, lines) =>
    ipcRenderer.invoke('termind:admin:dockerLogs', sessionId, containerId, lines),
  getSecurityAudit: (sessionId) =>
    ipcRenderer.invoke('termind:admin:securityAudit', sessionId),

  // Agent
  getAgentStatus: (sessionId) => ipcRenderer.invoke('termind:agent:status', sessionId),
  setTelemetryMode: (sessionId: string, mode: TelemetryPreference) =>
    ipcRenderer.invoke('termind:agent:setMode', sessionId, mode),
  installAgent: (sessionId) => ipcRenderer.invoke('termind:agent:install', sessionId),
  uninstallAgent: (sessionId) => ipcRenderer.invoke('termind:agent:uninstall', sessionId),

  // AI Copilot (persistent multi-session conversations)
  getAiConfig: () => ipcRenderer.invoke('termind:ai:getConfig'),
  saveAiConfig: (payload: AiConfigSavePayload) => ipcRenderer.invoke('termind:ai:saveConfig', payload),
  listOllamaModels: (baseUrl: string) => ipcRenderer.invoke('termind:ai:listOllamaModels', baseUrl),
  aiListConversations: (profileId: string) =>
    ipcRenderer.invoke('termind:ai:listConversations', profileId),
  aiCreateConversation: (profileId: string, title?: string) =>
    ipcRenderer.invoke('termind:ai:createConversation', profileId, title),
  aiGetConversation: (conversationId: string) =>
    ipcRenderer.invoke('termind:ai:getConversation', conversationId),
  aiRenameConversation: (conversationId: string, title: string) =>
    ipcRenderer.invoke('termind:ai:renameConversation', conversationId, title),
  aiDeleteConversation: (conversationId: string) =>
    ipcRenderer.invoke('termind:ai:deleteConversation', conversationId),
  aiClearConversation: (conversationId: string) =>
    ipcRenderer.invoke('termind:ai:clearConversation', conversationId),
  aiSendPrompt: (sessionId, conversationId, prompt, currentCwd) =>
    ipcRenderer.invoke('termind:ai:sendPrompt', sessionId, conversationId, prompt, currentCwd),
  aiRetry: (sessionId, conversationId, currentCwd) =>
    ipcRenderer.invoke('termind:ai:retry', sessionId, conversationId, currentCwd),
  aiContinue: (sessionId, conversationId, extraSteps, currentCwd) =>
    ipcRenderer.invoke('termind:ai:continue', sessionId, conversationId, extraSteps, currentCwd),
  aiAbort: (runId) => ipcRenderer.invoke('termind:ai:abort', runId),
  aiKillTool: (runId, toolCallId) => ipcRenderer.invoke('termind:ai:killTool', runId, toolCallId),
  aiResolveApproval: (runId, toolCallId, approved, editedCommand, options) =>
    ipcRenderer.invoke('termind:ai:resolveApproval', runId, toolCallId, approved, editedCommand, options),

  // Logs & Audit
  listLogs: () => ipcRenderer.invoke('termind:logs:list'),
  clearLogs: () => ipcRenderer.invoke('termind:logs:clear'),
  exportLogs: (format, sessionId) => ipcRenderer.invoke('termind:logs:export', format, sessionId),
  openLogsFolder: () => ipcRenderer.invoke('termind:logs:openFolder'),
  getLogsDirectory: () => ipcRenderer.invoke('termind:logs:getDir'),
  logFromRenderer: (payload: RendererLogPayload) => ipcRenderer.invoke('termind:logs:add', payload),

  // Events
  onTerminalData: (cb) => subscribe<TerminalDataEvent>('termind:terminal:data', cb),
  onTerminalCwd: (cb) => subscribe<TerminalCwdEvent>('termind:terminal:cwd', cb),
  onTerminalExit: (cb) => subscribe<TerminalExitEvent>('termind:terminal:exit', cb),
  onMetrics: (cb) => subscribe<MetricsEvent>('termind:metrics', cb),
  onSessionStatus: (cb) => subscribe<SessionStatusEvent>('termind:session:status', cb),
  onAiEvent: (cb) => subscribe<AiRunEvent>('termind:ai:event', cb),
  onLogEntry: (cb) => subscribe<LogEntry>('termind:logs:entry', cb),
};

contextBridge.exposeInMainWorld('termind', api);
