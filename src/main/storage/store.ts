import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AiConfig,
  AiConfigSavePayload,
  MacroShortcut,
  MacroShortcutSavePayload,
  ServerEnvironment,
  ServerProfile,
  ServerProfileSavePayload,
} from '../../shared/types';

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

  constructor() {
    this.dir = path.join(app.getPath('userData'), 'termind-data');
    fs.mkdirSync(this.dir, { recursive: true });
    this.profilesPath = path.join(this.dir, 'profiles.json');
    this.secretsPath = path.join(this.dir, 'secrets.json');
    this.aiConfigPath = path.join(this.dir, 'ai-config.json');
    this.macrosPath = path.join(this.dir, 'macros.json');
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

  // --- Profiles ---
  public listProfiles(): ServerProfile[] {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    return stored.map((p) => ({
      ...p,
      hasPassword: this.hasSecret(`profile:${p.id}:password`),
      hasPassphrase: this.hasSecret(`profile:${p.id}:passphrase`),
    }));
  }

  public getProfileWithSecrets(id: string): (ServerProfile & { password?: string; passphrase?: string }) | null {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const found = stored.find((p) => p.id === id);
    if (!found) return null;
    return {
      ...found,
      hasPassword: this.hasSecret(`profile:${found.id}:password`),
      hasPassphrase: this.hasSecret(`profile:${found.id}:passphrase`),
      password: this.getSecret(`profile:${found.id}:password`),
      passphrase: this.getSecret(`profile:${found.id}:passphrase`),
    };
  }

  public saveProfile(payload: ServerProfileSavePayload): ServerProfile {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const id = payload.id || crypto.randomUUID();
    const existingIdx = stored.findIndex((p) => p.id === id);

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
      : existingIdx >= 0
        ? stored[existingIdx].environments
        : undefined;

    const record: StoredProfile = {
      id,
      name: payload.name.trim() || `${payload.username}@${payload.host}`,
      host: payload.host.trim(),
      port: Number(payload.port) || 22,
      username: payload.username.trim() || 'root',
      authType: payload.authType,
      privateKeyPath: payload.privateKeyPath?.trim() || undefined,
      group: payload.group.trim() || 'Serveurs',
      color: payload.color || '#38bdf8',
      telemetryMode: payload.telemetryMode || 'auto',
      environments: sanitizedEnvs,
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
    }
  }

  public markProfileConnected(id: string): void {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const found = stored.find((p) => p.id === id);
    if (found) {
      found.lastConnectedAt = Date.now();
      this.writeJson(this.profilesPath, stored);
    }
  }

  public deleteProfile(id: string): void {
    const stored = this.readJson<StoredProfile[]>(this.profilesPath, []);
    const filtered = stored.filter((p) => p.id !== id);
    this.writeJson(this.profilesPath, filtered);
    this.deleteSecret(`profile:${id}:password`);
    this.deleteSecret(`profile:${id}:passphrase`);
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
}
