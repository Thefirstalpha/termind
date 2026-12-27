import { app, safeStorage } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AiConfig,
  AiConfigSavePayload,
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
    isDemo: true,
    createdAt: Date.now(),
  };
}

export class TermindStore {
  private dir: string;
  private profilesPath: string;
  private secretsPath: string;
  private aiConfigPath: string;

  constructor() {
    this.dir = path.join(app.getPath('userData'), 'termind-data');
    fs.mkdirSync(this.dir, { recursive: true });
    this.profilesPath = path.join(this.dir, 'profiles.json');
    this.secretsPath = path.join(this.dir, 'secrets.json');
    this.aiConfigPath = path.join(this.dir, 'ai-config.json');
    this.ensureInitialized();
  }

  private ensureInitialized(): void {
    if (!fs.existsSync(this.profilesPath)) {
      this.writeJson(this.profilesPath, [createDemoProfile()]);
    }
    if (!fs.existsSync(this.secretsPath)) {
      this.writeJson(this.secretsPath, {});
    }
    if (!fs.existsSync(this.aiConfigPath)) {
      this.writeJson(this.aiConfigPath, DEFAULT_AI_CONFIG);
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
}
