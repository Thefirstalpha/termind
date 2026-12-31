import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AiConfigSavePayload,
  MacroShortcutSavePayload,
  RendererLogPayload,
  ServerProfileSavePayload,
  TelemetryPreference,
  TerminalSecretSavePayload,
} from '../shared/types';
import { TermindStore } from './storage/store';
import { AuditLogger, extractErrorDetail } from './logging/AuditLogger';
import { SessionManager } from './session/SessionManager';
import { AiOrchestrator } from './ai/AiOrchestrator';
import { GitHubUpdater } from './updater/GitHubUpdater';

let mainWindow: BrowserWindow | null = null;
let store: TermindStore;
let auditLogger: AuditLogger;
let sessionManager: SessionManager;
let aiOrchestrator: AiOrchestrator;
let githubUpdater: GitHubUpdater;

function resolveAppIconPath(): string | undefined {
  const fileName = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [
    path.join(app.getAppPath(), 'resources', 'icons', fileName),
    path.join(process.resourcesPath || '', 'icons', fileName),
    path.join(__dirname, '..', 'resources', 'icons', fileName),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#090d14',
    frame: false,
    titleBarStyle: 'hidden',
    title: 'Termind — Linux Server Cockpit',
    icon: resolveAppIconPath(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Native Copy/Cut/Paste/SelectAll context menu on AI bubbles, logs, inputs & editor
  mainWindow.webContents.on('context-menu', (_event, params) => {
    const items: Electron.MenuItemConstructorOptions[] = [];
    if (params.selectionText) {
      items.push({ role: 'copy', label: 'Copier' });
    }
    if (params.isEditable) {
      if (params.selectionText) items.push({ role: 'cut', label: 'Couper' });
      items.push({ role: 'paste', label: 'Coller' });
      items.push({ type: 'separator' });
      items.push({ role: 'selectAll', label: 'Tout sélectionner' });
    } else if (items.length > 0) {
      items.push({ type: 'separator' });
      items.push({ role: 'selectAll', label: 'Tout sélectionner' });
    }
    if (items.length > 0 && mainWindow) {
      Menu.buildFromTemplate(items).popup({ window: mainWindow });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  // Window controls
  ipcMain.handle('termind:window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('termind:window:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('termind:window:close', () => mainWindow?.close());
  ipcMain.handle('termind:window:isMaximized', () => mainWindow?.isMaximized() ?? false);
  ipcMain.handle('termind:app:version', () => githubUpdater.getCurrentVersion());
  ipcMain.handle('termind:update:check', () => githubUpdater.checkForUpdates(false));
  ipcMain.handle('termind:update:install', () => githubUpdater.downloadAndInstall());
  ipcMain.handle('termind:update:openManual', () => githubUpdater.openManualInstaller());
  ipcMain.handle('termind:clipboard:readText', () => clipboard.readText());
  ipcMain.handle('termind:clipboard:writeText', (_e, text: string) => {
    clipboard.writeText(text);
  });

  // Profiles & ~/.ssh/config
  ipcMain.handle('termind:profiles:list', () => store.listProfiles());
  ipcMain.handle('termind:profiles:save', (_e, payload: ServerProfileSavePayload) => {
    const saved = store.saveProfile(payload);
    if (saved.source === 'ssh_config') {
      auditLogger.log({
        level: 'info',
        category: 'ssh',
        source: 'user',
        title: `~/.ssh/config mis à jour : Host ${saved.sshHostAlias}`,
        message: `Hôte "${saved.name}" (${saved.username}@${saved.host}:${saved.port}) synchronisé dans ${saved.sshConfigFile || '~/.ssh/config'}.`,
      });
    }
    return saved;
  });
  ipcMain.handle('termind:profiles:delete', (_e, id: string) => {
    store.deleteProfile(id);
    if (id.startsWith('ssh-config:')) {
      auditLogger.log({
        level: 'info',
        category: 'ssh',
        source: 'user',
        title: `~/.ssh/config : bloc supprimé (${id.slice('ssh-config:'.length)})`,
        message: `Le bloc Host ${id.slice('ssh-config:'.length)} a été retiré de ~/.ssh/config.`,
      });
    }
  });
  ipcMain.handle('termind:profiles:pickKeyFile', async () => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Sélectionner une clé privée SSH',
      properties: ['openFile', 'showHiddenFiles'],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });
  ipcMain.handle('termind:sshConfig:get', () => store.getSshConfigState());
  ipcMain.handle('termind:sshConfig:saveRaw', (_e, content: string) => {
    const res = store.saveRawSshConfig(content);
    auditLogger.log({
      level: 'info',
      category: 'ssh',
      source: 'user',
      title: 'Fichier ~/.ssh/config enregistré manuellement',
      message: `${res.state.hosts.length} hôte(s) détecté(s) dans ${res.state.path} (sauvegarde .termind.bak créée).`,
    });
    return res;
  });

  // Sessions
  ipcMain.handle('termind:sessions:connect', (_e, profileId: string, environmentId?: string) =>
    sessionManager.connect(profileId, environmentId)
  );
  ipcMain.handle('termind:sessions:disconnect', (_e, sessionId: string) =>
    sessionManager.disconnect(sessionId)
  );
  ipcMain.handle('termind:sessions:list', () => sessionManager.listSessions());

  // Macros & Command Shortcuts
  ipcMain.handle('termind:macros:list', () => store.listMacros());
  ipcMain.handle('termind:macros:save', (_e, payload: MacroShortcutSavePayload) => {
    const saved = store.saveMacro(payload);
    auditLogger.log({
      level: 'info',
      category: 'app',
      source: 'user',
      title: `Macro enregistrée : ${saved.name}`,
      message: `Commande : ${saved.command}${saved.shortcut ? ` | Raccourci : ${saved.shortcut}` : ''}`,
    });
    return saved;
  });
  ipcMain.handle('termind:macros:delete', (_e, id: string) => store.deleteMacro(id));
  ipcMain.handle('termind:macros:usage', (_e, id: string) => store.recordMacroUsage(id));

  // Encrypted Terminal Password Vault (plaintext never leaves main process!)
  ipcMain.handle('termind:secrets:list', () => store.listTerminalSecrets());
  ipcMain.handle('termind:secrets:save', (_e, payload: TerminalSecretSavePayload) => {
    const saved = store.saveTerminalSecret(payload);
    auditLogger.log({
      level: 'security',
      category: 'security',
      source: 'user',
      title: `Secret terminal enregistré : ${saved.name}`,
      message: `Entrée "${saved.name}" (${saved.category}) enregistrée chiffrée via DPAPI.${saved.shortcut ? ` Raccourci : ${saved.shortcut}` : ''}`,
    });
    return saved;
  });
  ipcMain.handle('termind:secrets:delete', (_e, id: string) => {
    store.deleteTerminalSecret(id);
    auditLogger.log({
      level: 'security',
      category: 'security',
      source: 'user',
      title: 'Secret terminal supprimé',
      message: `Le secret terminal (${id}) a été supprimé du coffre chiffré.`,
    });
  });
  ipcMain.handle(
    'termind:secrets:inject',
    (_e, sessionId: string, terminalId: string, secretId: string) => {
      const secret = store.getTerminalSecretValue(secretId);
      if (!secret) throw new Error('Mot de passe introuvable dans le coffre.');
      const driver = sessionManager.getDriver(sessionId);
      driver.writeTerminalSecret(terminalId, secret.value, secret.meta.autoSubmit);
      store.recordTerminalSecretUsage(secretId);
      const info = sessionManager.getSessionInfo(sessionId);
      auditLogger.log({
        level: 'security',
        category: 'security',
        source: 'user',
        sessionId,
        serverName: info?.profileName,
        host: info?.host,
        title: `Mot de passe injecté : ${secret.meta.name}`,
        message: `Secret "${secret.meta.name}" injecté dans le terminal (valeur masquée ••••••••, Entrée auto : ${secret.meta.autoSubmit ? 'oui' : 'non'}).`,
      });
    }
  );
  ipcMain.handle('termind:secrets:copy', (_e, secretId: string) => {
    const secret = store.getTerminalSecretValue(secretId);
    if (!secret) throw new Error('Mot de passe introuvable dans le coffre.');
    clipboard.writeText(secret.value);
    store.recordTerminalSecretUsage(secretId);
    auditLogger.log({
      level: 'security',
      category: 'security',
      source: 'user',
      title: `Mot de passe copié : ${secret.meta.name}`,
      message: `Secret "${secret.meta.name}" copié dans le presse-papiers système.`,
    });
  });

  // Terminals
  ipcMain.handle(
    'termind:terminal:open',
    async (_e, sessionId: string, cols: number, rows: number, initialCommand?: string) => {
      const terminalId = await sessionManager
        .getDriver(sessionId)
        .openTerminal(cols, rows, initialCommand);
      return { terminalId };
    }
  );
  ipcMain.on(
    'termind:terminal:write',
    (_e, sessionId: string, terminalId: string, data: string) => {
      try {
        sessionManager.getDriver(sessionId).writeTerminal(terminalId, data);
      } catch {
        // ignore writes to closed/disconnected session
      }
    }
  );
  ipcMain.on(
    'termind:terminal:resize',
    (_e, sessionId: string, terminalId: string, cols: number, rows: number) => {
      try {
        sessionManager.getDriver(sessionId).resizeTerminal(terminalId, cols, rows);
      } catch {
        // ignore resize on closed/disconnected session
      }
    }
  );
  ipcMain.handle('termind:terminal:close', (_e, sessionId: string, terminalId: string) => {
    sessionManager.getDriver(sessionId).closeTerminal(terminalId);
  });

  // SFTP (with full audit & untruncated error logging)
  const auditSftpOp = async <T>(
    sessionId: string,
    title: string,
    detail: string,
    fn: () => Promise<T>,
    logSuccess = true
  ): Promise<T> => {
    const info = sessionManager.getSessionInfo(sessionId);
    try {
      const result = await fn();
      if (logSuccess) {
        auditLogger.log({
          level: 'info',
          category: 'sftp',
          source: 'user',
          sessionId,
          serverName: info?.profileName,
          host: info?.host,
          title,
          message: detail,
        });
      }
      return result;
    } catch (err) {
      auditLogger.log({
        level: 'error',
        category: 'sftp',
        source: 'user',
        sessionId,
        serverName: info?.profileName,
        host: info?.host,
        title: `Erreur SFTP — ${title}`,
        message: `${detail}\n${err instanceof Error ? err.message : String(err)}`,
        errorDetail: extractErrorDetail(err),
      });
      throw err;
    }
  };

  ipcMain.handle('termind:sftp:list', (_e, sessionId: string, dirPath: string) =>
    auditSftpOp(
      sessionId,
      `Lister ${dirPath}`,
      `Lecture SFTP du répertoire ${dirPath}`,
      () => sessionManager.getDriver(sessionId).sftpList(dirPath),
      false
    )
  );
  ipcMain.handle('termind:sftp:readFile', (_e, sessionId: string, filePath: string) =>
    auditSftpOp(
      sessionId,
      `Lire ${filePath}`,
      `Lecture SFTP du fichier ${filePath}`,
      () => sessionManager.getDriver(sessionId).sftpReadFile(filePath),
      false
    )
  );
  ipcMain.handle(
    'termind:sftp:writeFile',
    (_e, sessionId: string, filePath: string, content: string) =>
      auditSftpOp(
        sessionId,
        `Enregistrer ${filePath}`,
        `Écriture SFTP de ${Buffer.byteLength(content, 'utf-8')} octets dans ${filePath}`,
        () => sessionManager.getDriver(sessionId).sftpWriteFile(filePath, content)
      )
  );
  ipcMain.handle('termind:sftp:mkdir', (_e, sessionId: string, dirPath: string) =>
    auditSftpOp(
      sessionId,
      `Créer dossier ${dirPath}`,
      `Création SFTP du dossier ${dirPath}`,
      () => sessionManager.getDriver(sessionId).sftpMkdir(dirPath)
    )
  );
  ipcMain.handle(
    'termind:sftp:rename',
    (_e, sessionId: string, oldPath: string, newPath: string) =>
      auditSftpOp(
        sessionId,
        `Renommer ${oldPath}`,
        `Renommage SFTP : ${oldPath} → ${newPath}`,
        () => sessionManager.getDriver(sessionId).sftpRename(oldPath, newPath)
      )
  );
  ipcMain.handle(
    'termind:sftp:delete',
    (_e, sessionId: string, targetPath: string, isDirectory: boolean) =>
      auditSftpOp(
        sessionId,
        `Supprimer ${targetPath}`,
        `Suppression SFTP (${isDirectory ? 'dossier' : 'fichier'}) : ${targetPath}`,
        () => sessionManager.getDriver(sessionId).sftpDelete(targetPath, isDirectory)
      )
  );
  ipcMain.handle(
    'termind:sftp:chmod',
    (_e, sessionId: string, targetPath: string, mode: string) =>
      auditSftpOp(
        sessionId,
        `chmod ${mode} ${targetPath}`,
        `Modification des permissions SFTP sur ${targetPath} → ${mode}`,
        () => sessionManager.getDriver(sessionId).sftpChmod(targetPath, mode)
      )
  );
  ipcMain.handle('termind:sftp:uploadDialog', async (_e, sessionId: string, remoteDir: string) => {
    const res = await dialog.showOpenDialog(mainWindow!, {
      title: 'Téléverser des fichiers vers le serveur',
      properties: ['openFile', 'multiSelections'],
    });
    if (res.canceled || res.filePaths.length === 0) return { uploaded: [] };
    return auditSftpOp(
      sessionId,
      `Upload vers ${remoteDir}`,
      `Téléversement de ${res.filePaths.length} fichier(s) vers ${remoteDir}`,
      async () => {
        const driver = sessionManager.getDriver(sessionId);
        const uploaded: string[] = [];
        for (const localPath of res.filePaths) {
          const name = path.basename(localPath);
          const remotePath = `${remoteDir.replace(/\/$/, '')}/${name}`;
          await driver.sftpUploadFile(localPath, remotePath);
          uploaded.push(remotePath);
        }
        return { uploaded };
      }
    );
  });
  ipcMain.handle(
    'termind:sftp:uploadLocalPaths',
    async (_e, sessionId: string, localPaths: string[], remoteDir: string) =>
      auditSftpOp(
        sessionId,
        `Drag & Drop vers ${remoteDir}`,
        `Téléversement de ${localPaths.length} fichier(s) vers ${remoteDir}`,
        async () => {
          const driver = sessionManager.getDriver(sessionId);
          const uploaded: string[] = [];
          for (const localPath of localPaths) {
            const name = path.basename(localPath);
            const remotePath = `${remoteDir.replace(/\/$/, '')}/${name}`;
            await driver.sftpUploadFile(localPath, remotePath);
            uploaded.push(remotePath);
          }
          return { uploaded };
        }
      )
  );
  ipcMain.handle(
    'termind:sftp:downloadDialog',
    async (_e, sessionId: string, remotePath: string, defaultName: string) => {
      const res = await dialog.showSaveDialog(mainWindow!, {
        title: 'Télécharger le fichier depuis le serveur',
        defaultPath: defaultName,
      });
      if (res.canceled || !res.filePath) return { savedPath: null };
      return auditSftpOp(
        sessionId,
        `Télécharger ${remotePath}`,
        `Téléchargement SFTP : ${remotePath} → ${res.filePath}`,
        async () => {
          await sessionManager.getDriver(sessionId).sftpDownloadFile(remotePath, res.filePath!);
          return { savedPath: res.filePath! };
        }
      );
    }
  );

  // Admin & Telemetry
  ipcMain.handle('termind:metrics:snapshot', (_e, sessionId: string) =>
    sessionManager.getDriver(sessionId).lastSnapshot
  );
  ipcMain.handle('termind:admin:processes', (_e, sessionId: string) =>
    sessionManager.getDriver(sessionId).listProcesses()
  );
  ipcMain.handle(
    'termind:admin:killProcess',
    (_e, sessionId: string, pid: number, signal: 'SIGTERM' | 'SIGKILL') =>
      sessionManager.getDriver(sessionId).killProcess(pid, signal)
  );
  ipcMain.handle('termind:admin:services', (_e, sessionId: string) =>
    sessionManager.getDriver(sessionId).listServices()
  );
  ipcMain.handle(
    'termind:admin:serviceAction',
    (_e, sessionId: string, serviceName: string, action: 'start' | 'stop' | 'restart' | 'reload') =>
      sessionManager.getDriver(sessionId).serviceAction(serviceName, action)
  );
  ipcMain.handle(
    'termind:admin:serviceLogs',
    (_e, sessionId: string, serviceName: string, lines?: number) =>
      sessionManager.getDriver(sessionId).getServiceLogs(serviceName, lines)
  );
  ipcMain.handle('termind:admin:dockerStatus', (_e, sessionId: string) =>
    sessionManager.getDriver(sessionId).getDockerStatus()
  );
  ipcMain.handle(
    'termind:admin:dockerAction',
    (
      _e,
      sessionId: string,
      containerId: string,
      action: 'start' | 'stop' | 'restart' | 'pause' | 'unpause'
    ) => sessionManager.getDriver(sessionId).dockerAction(containerId, action)
  );
  ipcMain.handle(
    'termind:admin:dockerLogs',
    (_e, sessionId: string, containerId: string, lines?: number) =>
      sessionManager.getDriver(sessionId).getDockerLogs(containerId, lines)
  );
  ipcMain.handle('termind:admin:securityAudit', async (_e, sessionId: string) => {
    try {
      return await sessionManager.getDriver(sessionId).getSecurityAudit();
    } catch (err) {
      const info = sessionManager.getSessionInfo(sessionId);
      auditLogger.log({
        level: 'error',
        category: 'security',
        source: 'user',
        sessionId,
        serverName: info?.profileName,
        host: info?.host,
        title: 'Erreur lors de l’audit de sécurité',
        message: err instanceof Error ? err.message : String(err),
        errorDetail: extractErrorDetail(err),
      });
      throw err;
    }
  });

  // Agent management
  ipcMain.handle('termind:agent:status', (_e, sessionId: string) =>
    sessionManager.getDriver(sessionId).getAgentStatus()
  );
  ipcMain.handle('termind:agent:setMode', async (_e, sessionId: string, mode: TelemetryPreference) => {
    const info = sessionManager.getSessionInfo(sessionId);
    if (info) store.updateProfileTelemetryMode(info.profileId, mode);
    const st = await sessionManager.getDriver(sessionId).setTelemetryMode(mode);
    auditLogger.log({
      level: 'info',
      category: 'telemetry',
      source: 'user',
      sessionId,
      serverName: info?.profileName,
      host: info?.host,
      title: `Mode télémétrie modifié → ${st.activeMode}`,
      message: `Préférence : ${mode}, mode actif : ${st.activeMode}.`,
    });
    return st;
  });
  ipcMain.handle('termind:agent:install', async (_e, sessionId: string) => {
    const info = sessionManager.getSessionInfo(sessionId);
    const res = await sessionManager.getDriver(sessionId).installAgent();
    auditLogger.log({
      level: res.ok ? 'info' : 'error',
      category: 'telemetry',
      source: 'user',
      sessionId,
      serverName: info?.profileName,
      host: info?.host,
      title: res.ok ? 'Agent Termind installé' : 'Échec d’installation de l’agent Termind',
      message: res.log,
    });
    return res;
  });
  ipcMain.handle('termind:agent:uninstall', async (_e, sessionId: string) => {
    const info = sessionManager.getSessionInfo(sessionId);
    const res = await sessionManager.getDriver(sessionId).uninstallAgent();
    auditLogger.log({
      level: 'info',
      category: 'telemetry',
      source: 'user',
      sessionId,
      serverName: info?.profileName,
      host: info?.host,
      title: 'Agent Termind désinstallé',
      message: res.log,
    });
    return res;
  });

  // AI Copilot
  ipcMain.handle('termind:ai:getConfig', () => store.getAiConfig());
  ipcMain.handle('termind:ai:saveConfig', (_e, payload: AiConfigSavePayload) => {
    const saved = store.saveAiConfig(payload);
    aiOrchestrator.onConfigUpdated(saved);
    auditLogger.log({
      level: 'info',
      category: 'ai',
      source: 'user',
      title: `Configuration IA enregistrée (${saved.provider} / ${saved.model})`,
      message: `Endpoint : ${saved.baseUrl} | Mode autonomie : ${saved.autonomyMode}`,
    });
    return saved;
  });
  ipcMain.handle('termind:ai:listOllamaModels', (_e, baseUrl: string) =>
    aiOrchestrator.listOllamaModels(baseUrl)
  );
  ipcMain.handle('termind:ai:listConversations', (_e, profileId: string) =>
    aiOrchestrator.listConversations(profileId)
  );
  ipcMain.handle('termind:ai:createConversation', (_e, profileId: string, title?: string) =>
    aiOrchestrator.createConversation(profileId, title)
  );
  ipcMain.handle('termind:ai:getConversation', (_e, conversationId: string) =>
    aiOrchestrator.getConversationDetail(conversationId)
  );
  ipcMain.handle('termind:ai:renameConversation', (_e, conversationId: string, title: string) =>
    aiOrchestrator.renameConversation(conversationId, title)
  );
  ipcMain.handle('termind:ai:deleteConversation', (_e, conversationId: string) =>
    aiOrchestrator.deleteConversation(conversationId)
  );
  ipcMain.handle('termind:ai:clearConversation', (_e, conversationId: string) =>
    aiOrchestrator.clearConversation(conversationId)
  );
  ipcMain.handle(
    'termind:ai:sendPrompt',
    (_e, sessionId: string, conversationId: string, prompt: string, currentCwd?: string) =>
      aiOrchestrator.sendPrompt(sessionId, conversationId, prompt, currentCwd)
  );
  ipcMain.handle(
    'termind:ai:retry',
    (_e, sessionId: string, conversationId: string, currentCwd?: string) =>
      aiOrchestrator.retryLastTurn(sessionId, conversationId, currentCwd)
  );
  ipcMain.handle(
    'termind:ai:continue',
    (_e, sessionId: string, conversationId: string, extraSteps?: number, currentCwd?: string) =>
      aiOrchestrator.continueMaxSteps(sessionId, conversationId, extraSteps, currentCwd)
  );
  ipcMain.handle('termind:ai:abort', (_e, runId: string) => aiOrchestrator.abortRun(runId));
  ipcMain.handle('termind:ai:killTool', (_e, runId: string, toolCallId: string) =>
    aiOrchestrator.killToolCall(runId, toolCallId)
  );
  ipcMain.handle(
    'termind:ai:resolveApproval',
    (
      _e,
      runId: string,
      toolCallId: string,
      approved: boolean,
      editedCommand?: string,
      options?: { useSudo?: boolean; sudoPassword?: string; noTimeout?: boolean }
    ) => aiOrchestrator.resolveApproval(runId, toolCallId, approved, editedCommand, options)
  );

  // Logs & Audit
  ipcMain.handle('termind:logs:list', () => auditLogger.list());
  ipcMain.handle('termind:logs:clear', () => auditLogger.clearMemory());
  ipcMain.handle('termind:logs:getDir', () => auditLogger.getLogsDir());
  ipcMain.handle('termind:logs:openFolder', async () => {
    const dir = auditLogger.getLogsDir();
    await shell.openPath(dir);
    return dir;
  });
  ipcMain.handle(
    'termind:logs:export',
    async (_e, format: 'jsonl' | 'text', sessionId?: string) => {
      const ext = format === 'jsonl' ? 'jsonl' : 'log';
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const res = await dialog.showSaveDialog(mainWindow!, {
        title: 'Exporter les journaux d’audit Termind',
        defaultPath: `termind-audit-${stamp}.${ext}`,
        filters: [
          { name: format === 'jsonl' ? 'JSON Lines (*.jsonl)' : 'Journal texte (*.log)', extensions: [ext] },
        ],
      });
      if (res.canceled || !res.filePath) return { savedPath: null, count: 0 };
      const { content, count } = auditLogger.formatEntries(format, sessionId);
      fs.writeFileSync(res.filePath, content, 'utf-8');
      return { savedPath: res.filePath, count };
    }
  );
  ipcMain.handle('termind:logs:add', (_e, payload: RendererLogPayload) =>
    auditLogger.log({
      ...payload,
      source: payload.source ?? 'user',
    })
  );
}

app.whenReady().then(() => {
  store = new TermindStore();
  auditLogger = new AuditLogger(() => mainWindow);
  sessionManager = new SessionManager(store, () => mainWindow, app.getAppPath(), auditLogger);
  aiOrchestrator = new AiOrchestrator(store, sessionManager, () => mainWindow, auditLogger);
  githubUpdater = new GitHubUpdater(() => mainWindow, auditLogger);

  process.on('uncaughtException', (err) => {
    auditLogger.log({
      level: 'error',
      category: 'app',
      source: 'system',
      title: `Exception non interceptée (Main) : ${err.name}`,
      message: err.message,
      errorDetail: extractErrorDetail(err),
    });
  });

  process.on('unhandledRejection', (reason) => {
    auditLogger.log({
      level: 'error',
      category: 'app',
      source: 'system',
      title: 'Promesse rejetée non gérée (Main)',
      message: reason instanceof Error ? reason.message : String(reason),
      errorDetail: extractErrorDetail(reason),
    });
  });

  auditLogger.log({
    level: 'info',
    category: 'app',
    source: 'system',
    title: 'Démarrage de Termind',
    message: `Application prête (Electron ${process.versions.electron}, Node ${process.versions.node}). Journaux persistés dans ${auditLogger.getLogsDir()}`,
  });

  registerIpcHandlers();
  createWindow();

  // Check GitHub Releases silently 4s after launch
  setTimeout(() => {
    void githubUpdater.checkForUpdates(true);
  }, 4000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  void sessionManager?.disconnectAll();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
