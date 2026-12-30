import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AiConfig,
  AiConfigSavePayload,
  AiConversationSummary,
  AiMessage,
  AiModelHistoryItem,
  MacroShortcut,
  MacroShortcutSavePayload,
  ServerEnvironment,
  ServerProfile,
  ServerProfileSavePayload,
  SshConfigFileState,
  TerminalSecret,
  TerminalSecretSavePayload,
} from '../../shared/types';
import {
  deleteSshConfigHost,
  findDefaultSshKeyPaths,
  readSshConfigState,
  sanitizeSshAlias,
  upsertSshConfigHost,
  writeRawSshConfig,
} from './sshConfig';

export interface StoredAiConversation {
  id: string;
  profileId: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: AiMessage[];
  modelHistory: AiModelHistoryItem[];
}

interface StoredProfile extends Omit<ServerProfile, 'hasPassword' | 'hasPassphrase'> {}

interface SecretMap {
  [key: string]: {
    encrypted: boolean;
    value: string;
  };
}

interface StoredAiConfig extends Omit<AiConfig, 'hasApiKey'> {}

const DEFAULT_AI_CONFIG: StoredAiConfig = {
  provider: 'ollama',
  baseUrl: 'http://localhost:11434',
  model: 'llama3.1:8b',
  autonomyMode: 'hybrid',
  temperature: 0.2,
  maxSteps: 10,
};

function createDemoProfile(): StoredProfile {
  return {
    id: 'demo-prod-eu-west-01',
    name: 'prod-eu-west-01 (Démo)',
    host: '10.42.0.18',
    port: 22,
    username: 'sysadmin',
    authType: 'password',
    group: 'Environnement Démo',
    color: '#22d3ee',
    telemetryMode: 'auto',
    environments: [
      {
        id: 'demo-env-api',
        name: 'API & Docker (/srv/api)',
        color: '#34d399',
        workingDir: '/srv/api',
        envVars: { APP_ENV: 'production', LOG_LEVEL: 'info' },
        startupScript: 'echo "Environnement API prêt — $(pwd)"\ndocker ps',
      },
      {
        id: 'demo-env-nginx',
        name: 'Admin Nginx (/etc/nginx)',
        color: '#fbbf24',
        workingDir: '/etc/nginx',
        startupScript: 'ls -la\necho "Prêt pour l’administration Nginx"',
      },
    ],
    isDemo: true,
    createdAt: Date.now(),
  };
}

function createDefaultMacros(): MacroShortcut[] {
  const now = Date.now();
  return [
    {
      id: 'macro-disk-ram',
      name: 'Bilan Disque & RAM',
      category: 'Diagnostic',
      description: 'Affiche l’espace disque et la mémoire libre en un coup d’œil.',
      command: 'df -h && echo "---" && free -h',
      shortcut: 'Ctrl+Alt+1',
      autoExecute: true,
      createdAt: now,
      usageCount: 0,
    },
    {
      id: 'macro-failed-services',
      name: 'Services systemd en échec',
      category: 'Systemd',
      description: 'Liste les unités systemd actuellement en état failed.',
      command: 'systemctl list-units --failed --no-pager',
      shortcut: 'Ctrl+Alt+2',
      autoExecute: true,
      createdAt: now,
      usageCount: 0,
    },
    {
      id: 'macro-docker-ps',
      name: 'Conteneurs Docker actifs',
      category: 'Docker',
      description: 'État des conteneurs Docker.',
      command: 'docker ps',
      shortcut: 'Ctrl+Alt+3',
      autoExecute: true,
      createdAt: now,
      usageCount: 0,
    },
    {
      id: 'macro-nginx-err',
      name: 'Logs erreurs Nginx',
      category: 'Diagnostic',
      description: 'Affiche les dernières erreurs Nginx.',
      command: 'cat /var/log/nginx/error.log',
      shortcut: 'Ctrl+Alt+4',
      autoExecute: true,
      createdAt: now,
      usageCount: 0,
    },
    {
      id: 'macro-python-venv',
      name: 'Activer environnement Python (.venv)',
      category: 'Python',
      description: 'Active le virtualenv local et vérifie la version Python (modifiable avant exécution).',
      command: 'source .venv/bin/activate && python --version',
      autoExecute: false,
      createdAt: now,
      usageCount: 0,
    },
  ];
}

export class TermindStore {
  private dir: string;
  private profilesPath: string;
  private secretsPath: string;
  private aiConfigPath: string;
  private macrosPath: string;
  private terminalSecretsPath: string;
  private aiConversationsPath: string;

  constructor() {
    this.dir = path.join(app.getPath('userData'), 'termind-data');
    fs.mkdirSync(this.dir, { recursive: true });
    this.profilesPath = path.join(this.dir, 'profiles.json');
    this.secretsPath = path.join(this.dir, 'secrets.json');
    this.aiConfigPath = path.join(this.dir, 'ai-config.json');
    this.macrosPath = path.join(this.dir, 'macros.json');
    this.terminalSecretsPath = path.join(this.dir, 'terminal-secrets.json');
    this.aiConversationsPath = path.join(this.dir, 'ai-conversations.json');
    this.ensureInitialized();
  }

  private ensureInitialized(): void {
    if (!fs.existsSync(this.profilesPath)) {
      this.writeJson(this.profilesPath, [createDemoProfile()]);
    } else {
      // Seed demo environments if demo profile already existed from earlier version without them
      const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
      const demo = stored.find((p) => p.id === 'demo-prod-eu-west-01');
      if (demo && (!demo.environments || demo.environments.length === 0)) {
        demo.environments = createDemoProfile().environments;
        this.writeJson(this.profilesPath, stored);
      }
    }
    if (!fs.existsSync(this.secretsPath)) {
      this.writeJson(this.secretsPath, {});
    }
    if (!fs.existsSync(this.aiConfigPath)) {
      this.writeJson(this.aiConfigPath, DEFAULT_AI_CONFIG);
    }
    if (!fs.existsSync(this.macrosPath)) {
      this.writeJson(this.macrosPath, createDefaultMacros());
    }
    if (!fs.existsSync(this.terminalSecretsPath)) {
      this.writeJson(this.terminalSecretsPath, []);
    }
    if (!fs.existsSync(this.aiConversationsPath)) {
      this.writeJson(this.aiConversationsPath, []);
    }
  }

  private readJson<T>(filePath: string, fallback: T): T {
    try {
      const raw = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(filePath: string, data: unknown): void {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf-8');
  }

  private setSecret(key: string, plaintext: string): void {
    const secrets = this.readJson<SecretMap>(this.secretsPath, {});
    if (!plaintext) {
      delete secrets[key];
    } else if (safeStorage.isEncryptionAvailable()) {
      const buf = safeStorage.encryptString(plaintext);
      secrets[key] = { encrypted: true, value: buf.toString('base64') };
    } else {
      secrets[key] = { encrypted: false, value: Buffer.from(plaintext, 'utf-8').toString('base64') };
    }
    this.writeJson(this.secretsPath, secrets);
  }

  private getSecret(key: string): string | undefined {
    const secrets = this.readJson<SecretMap>(this.secretsPath, {});
    const entry = secrets[key];
    if (!entry) return undefined;
    try {
      const buf = Buffer.from(entry.value, 'base64');
      if (entry.encrypted && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(buf);
      }
      return buf.toString('utf-8');
    } catch {
      return undefined;
    }
  }

  private hasSecret(key: string): boolean {
    const secrets = this.readJson<SecretMap>(this.secretsPath, {});
    return Boolean(secrets[key]);
  }

  private deleteSecret(key: string): void {
    const secrets = this.readJson<SecretMap>(this.secretsPath, {});
    if (key in secrets) {
      delete secrets[key];
      this.writeJson(this.secretsPath, secrets);
    }
  }

  // --- Profiles (local + live ~/.ssh/config merge) ---
  public getSshConfigState(): SshConfigFileState {
    return readSshConfigState();
  }

  public saveRawSshConfig(content: string): { state: SshConfigFileState; profiles: ServerProfile[] } {
    const state = writeRawSshConfig(content);
    return { state, profiles: this.listProfiles() };
  }

  public listProfiles(): ServerProfile[] {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const overlayById = new Map<string, StoredProfile>();
    const localProfiles: ServerProfile[] = [];

    for (const p of stored) {
      if (p.id.startsWith('ssh-config:')) {
        overlayById.set(p.id, p);
      } else {
        localProfiles.push({
          ...p,
          source: 'local',
          hasPassword: this.hasSecret(`profile:${p.id}:password`),
          hasPassphrase: this.hasSecret(`profile:${p.id}:passphrase`),
        });
      }
    }

    const sshState = readSshConfigState();
    const defaultKeys = findDefaultSshKeyPaths();
    const defaultKeyPath = defaultKeys[0];

    const sshProfiles: ServerProfile[] = sshState.hosts.map((h) => {
      const id = `ssh-config:${h.alias}`;
      const overlay = overlayById.get(id);
      const hasPassword = this.hasSecret(`profile:${id}:password`);
      const hasPassphrase = this.hasSecret(`profile:${id}:passphrase`);
      const effectiveKey = h.identityFile || overlay?.privateKeyPath || defaultKeyPath;
      const inferredAuth = h.identityFile
        ? 'privateKey'
        : overlay?.authType || (hasPassword ? 'password' : effectiveKey ? 'privateKey' : 'agent');

      return {
        id,
        name: h.customName || h.alias,
        host: h.hostName,
        port: h.port,
        username: h.user,
        authType: inferredAuth,
        privateKeyPath: inferredAuth === 'privateKey' ? effectiveKey : overlay?.privateKeyPath,
        proxyJump: h.proxyJump?.trim() || overlay?.proxyJump,
        connectionMode: overlay?.connectionMode || 'ssh',
        initialPath: overlay?.initialPath,
        group: h.customGroup || overlay?.group || '~/.ssh/config',
        color: h.customColor || overlay?.color || '#38bdf8',
        telemetryMode: overlay?.telemetryMode || 'auto',
        environments: overlay?.environments,
        source: 'ssh_config',
        sshHostAlias: h.alias,
        sshConfigFile: h.sourceFile,
        hasPassword,
        hasPassphrase,
        createdAt: overlay?.createdAt || 0,
        lastConnectedAt: overlay?.lastConnectedAt,
      };
    });

    return [...localProfiles, ...sshProfiles];
  }

  public getProfileWithSecrets(id: string): (ServerProfile & { password?: string; passphrase?: string }) | null {
    const found = this.listProfiles().find((p) => p.id === id);
    if (!found) return null;
    return {
      ...found,
      password: this.getSecret(`profile:${found.id}:password`),
      passphrase: this.getSecret(`profile:${found.id}:passphrase`),
    };
  }

  public saveProfile(payload: ServerProfileSavePayload): ServerProfile {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const isSshConfigTarget =
      Boolean(payload.saveToSshConfig) || Boolean(payload.id?.startsWith('ssh-config:'));

    const sanitizedEnvs: ServerEnvironment[] | undefined = Array.isArray(payload.environments)
      ? payload.environments
          .filter((e) => e && e.name.trim().length > 0)
          .map((e) => ({
            id: e.id || crypto.randomUUID(),
            name: e.name.trim(),
            color: e.color || undefined,
            workingDir: e.workingDir?.trim() || undefined,
            envVars: e.envVars && Object.keys(e.envVars).length > 0 ? e.envVars : undefined,
            startupScript: e.startupScript?.trim() || undefined,
            defaultForProfile: Boolean(e.defaultForProfile),
          }))
      : undefined;

    if (isSshConfigTarget) {
      const alias = sanitizeSshAlias(
        payload.sshHostAlias || payload.previousSshHostAlias || payload.name || payload.host
      );
      const prevAlias = payload.previousSshHostAlias
        ? sanitizeSshAlias(payload.previousSshHostAlias)
        : undefined;
      const displayName = payload.name.trim() || alias;

      upsertSshConfigHost({
        alias,
        previousAlias: prevAlias,
        customName: displayName !== alias ? displayName : undefined,
        customGroup:
          payload.group.trim() && payload.group.trim() !== '~/.ssh/config'
            ? payload.group.trim()
            : undefined,
        customColor: payload.color || undefined,
        hostName: payload.host.trim(),
        user: payload.username.trim() || 'root',
        port: Number(payload.port) || 22,
        identityFile:
          payload.authType === 'privateKey' ? payload.privateKeyPath?.trim() : undefined,
        proxyJump: payload.proxyJump?.trim() || undefined,
      });

      const id = `ssh-config:${alias}`;
      const prevId = prevAlias && prevAlias !== alias ? `ssh-config:${prevAlias}` : undefined;

      // Migrate secrets & AI conversations if alias was renamed
      if (prevId) {
        const oldPass = this.getSecret(`profile:${prevId}:password`);
        const oldPhrase = this.getSecret(`profile:${prevId}:passphrase`);
        if (oldPass && !payload.password) this.setSecret(`profile:${id}:password`, oldPass);
        if (oldPhrase && !payload.passphrase) this.setSecret(`profile:${id}:passphrase`, oldPhrase);
        this.deleteSecret(`profile:${prevId}:password`);
        this.deleteSecret(`profile:${prevId}:passphrase`);
        const convs = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
        let convChanged = false;
        for (const c of convs) {
          if (c.profileId === prevId) {
            c.profileId = id;
            convChanged = true;
          }
        }
        if (convChanged) this.writeJson(this.aiConversationsPath, convs);
      }

      // If converting an existing local profile to ~/.ssh/config, clean up the old local record
      const filteredStored = stored.filter(
        (p) => p.id !== id && p.id !== prevId && (!payload.id || p.id !== payload.id)
      );
      const prevOverlay = stored.find((p) => p.id === id || (prevId && p.id === prevId));
      const overlayRecord: StoredProfile = {
        id,
        name: displayName,
        host: payload.host.trim(),
        port: Number(payload.port) || 22,
        username: payload.username.trim() || 'root',
        authType: payload.authType,
        privateKeyPath: payload.privateKeyPath?.trim() || undefined,
        connectionMode: payload.connectionMode || 'ssh',
        initialPath: payload.initialPath?.trim() || undefined,
        group: payload.group.trim() || '~/.ssh/config',
        color: payload.color || '#38bdf8',
        telemetryMode: payload.telemetryMode || prevOverlay?.telemetryMode || 'auto',
        environments: sanitizedEnvs ?? prevOverlay?.environments,
        source: 'ssh_config',
        sshHostAlias: alias,
        createdAt: prevOverlay?.createdAt || Date.now(),
        lastConnectedAt: prevOverlay?.lastConnectedAt,
      };
      filteredStored.push(overlayRecord);
      this.writeJson(this.profilesPath, filteredStored);

      if (typeof payload.password === 'string' && payload.password.length > 0) {
        this.setSecret(`profile:${id}:password`, payload.password);
      }
      if (typeof payload.passphrase === 'string' && payload.passphrase.length > 0) {
        this.setSecret(`profile:${id}:passphrase`, payload.passphrase);
      }

      const fresh = this.listProfiles().find((p) => p.id === id);
      if (fresh) return fresh;
      return {
        ...overlayRecord,
        hasPassword: this.hasSecret(`profile:${id}:password`),
        hasPassphrase: this.hasSecret(`profile:${id}:passphrase`),
      };
    }

    const id = payload.id || crypto.randomUUID();
    const existingIdx = stored.findIndex((p) => p.id === id);
    const record: StoredProfile = {
      id,
      name: payload.name.trim() || `${payload.username}@${payload.host}`,
      host: payload.host.trim(),
      port: Number(payload.port) || 22,
      username: payload.username.trim() || 'root',
      authType: payload.authType,
      privateKeyPath: payload.privateKeyPath?.trim() || undefined,
      proxyJump: payload.proxyJump?.trim() || undefined,
      connectionMode: payload.connectionMode || 'ssh',
      initialPath: payload.initialPath?.trim() || undefined,
      group: payload.group.trim() || 'Serveurs',
      color: payload.color || '#38bdf8',
      telemetryMode: payload.telemetryMode || 'auto',
      environments: sanitizedEnvs ?? (existingIdx >= 0 ? stored[existingIdx].environments : undefined),
      source: 'local',
      isDemo: Boolean(payload.isDemo),
      createdAt: existingIdx >= 0 ? stored[existingIdx].createdAt : Date.now(),
      lastConnectedAt: existingIdx >= 0 ? stored[existingIdx].lastConnectedAt : undefined,
    };

    if (existingIdx >= 0) {
      stored[existingIdx] = record;
    } else {
      stored.push(record);
    }
    this.writeJson(this.profilesPath, stored);

    if (typeof payload.password === 'string' && payload.password.length > 0) {
      this.setSecret(`profile:${id}:password`, payload.password);
    }
    if (typeof payload.passphrase === 'string' && payload.passphrase.length > 0) {
      this.setSecret(`profile:${id}:passphrase`, payload.passphrase);
    }

    return {
      ...record,
      hasPassword: this.hasSecret(`profile:${id}:password`),
      hasPassphrase: this.hasSecret(`profile:${id}:passphrase`),
    };
  }

  public updateProfileTelemetryMode(id: string, mode: ServerProfile['telemetryMode']): void {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const found = stored.find((p) => p.id === id);
    if (found) {
      found.telemetryMode = mode;
      this.writeJson(this.profilesPath, stored);
    } else if (id.startsWith('ssh-config:')) {
      const merged = this.listProfiles().find((p) => p.id === id);
      if (merged) {
        stored.push({ ...merged, telemetryMode: mode });
        this.writeJson(this.profilesPath, stored);
      }
    }
  }

  public markProfileConnected(id: string): void {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const found = stored.find((p) => p.id === id);
    if (found) {
      found.lastConnectedAt = Date.now();
      this.writeJson(this.profilesPath, stored);
    } else if (id.startsWith('ssh-config:')) {
      const merged = this.listProfiles().find((p) => p.id === id);
      if (merged) {
        stored.push({ ...merged, lastConnectedAt: Date.now() });
        this.writeJson(this.profilesPath, stored);
      }
    }
  }

  public deleteProfile(id: string): void {
    if (id.startsWith('ssh-config:')) {
      const alias = id.slice('ssh-config:'.length);
      deleteSshConfigHost(alias);
    }
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const filtered = stored.filter((p) => p.id !== id);
    this.writeJson(this.profilesPath, filtered);
    this.deleteSecret(`profile:${id}:password`);
    this.deleteSecret(`profile:${id}:passphrase`);
    // Also remove persisted AI conversations for the deleted profile
    const convs = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    const kept = convs.filter((c) => c.profileId !== id);
    if (kept.length !== convs.length) {
      this.writeJson(this.aiConversationsPath, kept);
    }
  }

  // --- AI Config ---
  public getAiConfig(): AiConfig {
    const stored = this.readJson<StoredAiConfig>(this.aiConfigPath, DEFAULT_AI_CONFIG);
    return {
      ...DEFAULT_AI_CONFIG,
      ...stored,
      hasApiKey: this.hasSecret(`ai:apiKey:${stored.provider || DEFAULT_AI_CONFIG.provider}`),
    };
  }

  public getAiConfigWithSecret(): AiConfig & { apiKey?: string } {
    const cfg = this.getAiConfig();
    return {
      ...cfg,
      apiKey: this.getSecret(`ai:apiKey:${cfg.provider}`),
    };
  }

  public saveAiConfig(payload: AiConfigSavePayload): AiConfig {
    const record: StoredAiConfig = {
      provider: payload.provider,
      baseUrl: payload.baseUrl.trim(),
      model: payload.model.trim(),
      autonomyMode: payload.autonomyMode,
      temperature: Number.isFinite(payload.temperature) ? payload.temperature : 0.2,
      maxSteps: Math.max(1, Math.min(25, Number(payload.maxSteps) || 10)),
    };
    this.writeJson(this.aiConfigPath, record);

    const keyName = `ai:apiKey:${payload.provider}`;
    if (payload.clearApiKey) {
      this.deleteSecret(keyName);
    } else if (typeof payload.apiKey === 'string' && payload.apiKey.trim().length > 0) {
      this.setSecret(keyName, payload.apiKey.trim());
    }

    return {
      ...record,
      hasApiKey: this.hasSecret(keyName),
    };
  }

  // --- Macros & Command Shortcuts ---
  public listMacros(): MacroShortcut[] {
    return this.readJson<MacroShortcut[]>(this.macrosPath, []);
  }

  public saveMacro(payload: MacroShortcutSavePayload): MacroShortcut {
    const list = this.readJson<MacroShortcut[]>(this.macrosPath, []);
    const id = payload.id || crypto.randomUUID();
    const existingIdx = list.findIndex((m) => m.id === id);

    const record: MacroShortcut = {
      id,
      name: payload.name.trim() || 'Macro sans nom',
      category: payload.category.trim() || 'Général',
      description: payload.description?.trim() || undefined,
      command: payload.command,
      shortcut: payload.shortcut?.trim() || undefined,
      autoExecute: Boolean(payload.autoExecute),
      scopeProfileId: payload.scopeProfileId?.trim() || undefined,
      createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : Date.now(),
      usageCount: existingIdx >= 0 ? list[existingIdx].usageCount : 0,
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.push(record);
    }
    this.writeJson(this.macrosPath, list);
    return record;
  }

  public deleteMacro(id: string): void {
    const list = this.readJson<MacroShortcut[]>(this.macrosPath, []);
    this.writeJson(
      this.macrosPath,
      list.filter((m) => m.id !== id)
    );
  }

  public recordMacroUsage(id: string): void {
    const list = this.readJson<MacroShortcut[]>(this.macrosPath, []);
    const found = list.find((m) => m.id === id);
    if (found) {
      found.usageCount = (found.usageCount || 0) + 1;
      this.writeJson(this.macrosPath, list);
    }
  }

  // --- Encrypted Terminal Password Vault ---
  public listTerminalSecrets(): TerminalSecret[] {
    const list = this.readJson<Omit<TerminalSecret, 'hasSecret'>[]>(this.terminalSecretsPath, []);
    return list.map((item) => ({
      ...item,
      hasSecret: this.hasSecret(`terminal-secret:${item.id}`),
    }));
  }

  public getTerminalSecretValue(id: string): { meta: TerminalSecret; value: string } | null {
    const meta = this.listTerminalSecrets().find((s) => s.id === id);
    if (!meta) return null;
    const value = this.getSecret(`terminal-secret:${id}`);
    if (value === undefined) return null;
    return { meta, value };
  }

  public saveTerminalSecret(payload: TerminalSecretSavePayload): TerminalSecret {
    const list = this.readJson<Omit<TerminalSecret, 'hasSecret'>[]>(this.terminalSecretsPath, []);
    const id = payload.id || crypto.randomUUID();
    const existingIdx = list.findIndex((s) => s.id === id);

    const record: Omit<TerminalSecret, 'hasSecret'> = {
      id,
      name: payload.name.trim() || 'Mot de passe',
      category: payload.category.trim() || 'sudo',
      username: payload.username?.trim() || undefined,
      shortcut: payload.shortcut?.trim() || undefined,
      autoSubmit: Boolean(payload.autoSubmit),
      scopeProfileId: payload.scopeProfileId?.trim() || undefined,
      createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : Date.now(),
      usageCount: existingIdx >= 0 ? list[existingIdx].usageCount : 0,
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.push(record);
    }
    this.writeJson(this.terminalSecretsPath, list);

    if (typeof payload.secretValue === 'string' && payload.secretValue.length > 0) {
      this.setSecret(`terminal-secret:${id}`, payload.secretValue);
    }

    return {
      ...record,
      hasSecret: this.hasSecret(`terminal-secret:${id}`),
    };
  }

  public deleteTerminalSecret(id: string): void {
    const list = this.readJson<Omit<TerminalSecret, 'hasSecret'>[]>(this.terminalSecretsPath, []);
    this.writeJson(
      this.terminalSecretsPath,
      list.filter((s) => s.id !== id)
    );
    this.deleteSecret(`terminal-secret:${id}`);
  }

  public recordTerminalSecretUsage(id: string): void {
    const list = this.readJson<Omit<TerminalSecret, 'hasSecret'>[]>(this.terminalSecretsPath, []);
    const found = list.find((s) => s.id === id);
    if (found) {
      found.usageCount = (found.usageCount || 0) + 1;
      this.writeJson(this.terminalSecretsPath, list);
    }
  }

  // --- Persistent Multi-Session AI Conversations ---
  private toConversationSummary(conv: StoredAiConversation): AiConversationSummary {
    const lastMsg = conv.messages[conv.messages.length - 1];
    const rawPreview = lastMsg?.content?.replace(/\s+/g, ' ').trim();
    return {
      id: conv.id,
      profileId: conv.profileId,
      title: conv.title,
      createdAt: conv.createdAt,
      updatedAt: conv.updatedAt,
      messageCount: conv.messages.length,
      preview: rawPreview ? rawPreview.slice(0, 80) : undefined,
    };
  }

  private sanitizeConversation(conv: StoredAiConversation): StoredAiConversation {
    return {
      ...conv,
      messages: (conv.messages ?? []).map((m) => ({
        ...m,
        isStreaming: false,
        toolCalls: m.toolCalls?.map((tc) =>
          tc.status === 'pending_approval' || tc.status === 'running'
            ? { ...tc, status: 'rejected', error: tc.error || 'Interrompu lors de la fermeture précédente.' }
            : tc
        ),
      })),
      modelHistory: conv.modelHistory ?? [],
    };
  }

  public listAiConversations(profileId: string): AiConversationSummary[] {
    const all = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    return all
      .filter((c) => c.profileId === profileId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((c) => this.toConversationSummary(c));
  }

  public createAiConversation(profileId: string, title?: string): AiConversationSummary {
    const all = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    const now = Date.now();
    const conv: StoredAiConversation = {
      id: crypto.randomUUID(),
      profileId,
      title: title?.trim() || 'Nouvelle session',
      createdAt: now,
      updatedAt: now,
      messages: [],
      modelHistory: [],
    };
    all.push(conv);
    this.writeJson(this.aiConversationsPath, all);
    return this.toConversationSummary(conv);
  }

  public getAiConversation(conversationId: string, sanitize = true): StoredAiConversation | null {
    const all = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    const found = all.find((c) => c.id === conversationId);
    if (!found) return null;
    return sanitize ? this.sanitizeConversation(found) : found;
  }

  public saveAiConversation(conv: StoredAiConversation): AiConversationSummary {
    const all = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    const idx = all.findIndex((c) => c.id === conv.id);
    const updated: StoredAiConversation = {
      ...conv,
      updatedAt: Date.now(),
    };
    if (idx >= 0) {
      all[idx] = updated;
    } else {
      all.push(updated);
    }
    this.writeJson(this.aiConversationsPath, all);
    return this.toConversationSummary(updated);
  }

  public renameAiConversation(conversationId: string, title: string): AiConversationSummary | null {
    const all = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    const found = all.find((c) => c.id === conversationId);
    if (!found) return null;
    found.title = title.trim() || 'Session IA';
    found.updatedAt = Date.now();
    this.writeJson(this.aiConversationsPath, all);
    return this.toConversationSummary(found);
  }

  public clearAiConversation(conversationId: string): AiConversationSummary | null {
    const all = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    const found = all.find((c) => c.id === conversationId);
    if (!found) return null;
    found.messages = [];
    found.modelHistory = [];
    found.title = 'Nouvelle session';
    found.updatedAt = Date.now();
    this.writeJson(this.aiConversationsPath, all);
    return this.toConversationSummary(found);
  }

  public deleteAiConversation(conversationId: string): void {
    const all = this.readJson<StoredAiConversation[]>(this.aiConversationsPath, []);
    this.writeJson(
      this.aiConversationsPath,
      all.filter((c) => c.id !== conversationId)
    );
  }
}
