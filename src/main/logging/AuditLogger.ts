import { app, type BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  LogCategory,
  LogCommandTrace,
  LogEntry,
  LogErrorDetail,
  LogLevel,
  LogSource,
} from '../../shared/types';

export interface LogInput {
  level: LogLevel;
  category: LogCategory;
  source?: LogSource;
  sessionId?: string;
  serverName?: string;
  host?: string;
  title: string;
  message: string;
  command?: LogCommandTrace;
  errorDetail?: LogErrorDetail;
  meta?: Record<string, unknown>;
}

const MAX_MEMORY_ENTRIES = 2500;
const RETENTION_DAYS = 14;

/**
 * Redacts obvious credentials/keys (API keys, private keys) without ever
 * truncating error messages, stacks, or command outputs.
 */
export function redactSecrets(text: string): string {
  return text
    .replace(/(-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z0-9 ]*PRIVATE KEY-----)/g, '$1\n[REDACTED_PRIVATE_KEY]\n$2')
    .replace(/([?&](?:key|api_key|apikey|token)=)[^&\s"',}]+/gi, '$1[REDACTED]')
    .replace(/(\b(?:sk|sk-ant|AIza)[A-Za-z0-9_-]{16,})\b/g, (m) => `${m.slice(0, 6)}...[REDACTED]`)
    .replace(/\b(AQ\.[A-Za-z0-9._-]{20,})\b/g, (m) => `${m.slice(0, 6)}...[REDACTED]`)
    .replace(/(Authorization["']?\s*[:=]\s*["']?Bearer\s+)[^\s"',}]+/gi, '$1[REDACTED]');
}

function redactMeta(value: unknown): unknown {
  if (typeof value === 'string') return redactSecrets(value);
  if (Array.isArray(value)) return value.map(redactMeta);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (/^(apiKey|password|passphrase|secret|authorization|x-goog-api-key|x-api-key)$/i.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactMeta(v);
      }
    }
    return out;
  }
  return value;
}

export function extractErrorDetail(
  err: unknown,
  extras?: Partial<LogErrorDetail>
): LogErrorDetail {
  if (err instanceof Error) {
    const anyErr = err as Error & { code?: string; status?: number; cause?: unknown };
    const causeText =
      anyErr.cause instanceof Error
        ? `${anyErr.cause.name}: ${anyErr.cause.message}`
        : anyErr.cause
          ? String(anyErr.cause)
          : undefined;
    return {
      name: err.name,
      message: redactSecrets(err.message),
      stack: err.stack ? redactSecrets(err.stack) : undefined,
      code: anyErr.code ? String(anyErr.code) : undefined,
      statusCode: typeof anyErr.status === 'number' ? anyErr.status : undefined,
      ...extras,
      rawResponse: extras?.rawResponse
        ? redactSecrets(extras.rawResponse)
        : causeText
          ? `Cause: ${redactSecrets(causeText)}`
          : undefined,
    };
  }
  return {
    message: redactSecrets(String(err)),
    ...extras,
    rawResponse: extras?.rawResponse ? redactSecrets(extras.rawResponse) : undefined,
  };
}

export class AuditLogger {
  private logsDir: string;
  private entries: LogEntry[] = [];

  constructor(private getWindow: () => BrowserWindow | null) {
    this.logsDir = path.join(app.getPath('userData'), 'termind-data', 'logs');
    fs.mkdirSync(this.logsDir, { recursive: true });
    this.pruneOldFiles();
    this.loadRecentFromDisk();
  }

  public getLogsDir(): string {
    return this.logsDir;
  }

  private getTodayFilePath(): string {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return path.join(this.logsDir, `termind-${yyyy}-${mm}-${dd}.jsonl`);
  }

  private pruneOldFiles(): void {
    try {
      const cutoff = Date.now() - RETENTION_DAYS * 86400 * 1000;
      for (const file of fs.readdirSync(this.logsDir)) {
        if (!file.startsWith('termind-') || !file.endsWith('.jsonl')) continue;
        const full = path.join(this.logsDir, file);
        const st = fs.statSync(full);
        if (st.mtimeMs < cutoff) {
          fs.unlinkSync(full);
        }
      }
    } catch {
      // ignore retention cleanup error
    }
  }

  private loadRecentFromDisk(): void {
    try {
      const files = fs
        .readdirSync(this.logsDir)
        .filter((f) => f.startsWith('termind-') && f.endsWith('.jsonl'))
        .sort()
        .slice(-2);

      const loaded: LogEntry[] = [];
      for (const file of files) {
        const raw = fs.readFileSync(path.join(this.logsDir, file), 'utf-8');
        for (const line of raw.split(/\r?\n/)) {
          if (!line.trim()) continue;
          try {
            loaded.push(JSON.parse(line) as LogEntry);
          } catch {
            // skip corrupt line
          }
        }
      }
      this.entries = loaded.slice(-MAX_MEMORY_ENTRIES);
    } catch {
      this.entries = [];
    }
  }

  public log(input: LogInput): LogEntry {
    const entry: LogEntry = {
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      level: input.level,
      category: input.category,
      source: input.source ?? 'system',
      sessionId: input.sessionId,
      serverName: input.serverName,
      host: input.host,
      title: input.title,
      message: redactSecrets(input.message),
      command: input.command
        ? {
            ...input.command,
            command: redactSecrets(input.command.command),
            stdout: input.command.stdout !== undefined ? redactSecrets(input.command.stdout) : undefined,
            stderr: input.command.stderr !== undefined ? redactSecrets(input.command.stderr) : undefined,
          }
        : undefined,
      errorDetail: input.errorDetail,
      meta: input.meta ? (redactMeta(input.meta) as Record<string, unknown>) : undefined,
    };

    this.entries.push(entry);
    if (this.entries.length > MAX_MEMORY_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_MEMORY_ENTRIES);
    }

    try {
      fs.appendFileSync(this.getTodayFilePath(), `${JSON.stringify(entry)}\n`, 'utf-8');
    } catch {
      // avoid recursive crash if disk is full
    }

    const win = this.getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('termind:logs:entry', entry);
    }

    return entry;
  }

  public list(): LogEntry[] {
    return [...this.entries];
  }

  public clearMemory(): void {
    this.entries = [];
  }

  public formatEntries(format: 'jsonl' | 'text', sessionId?: string): { content: string; count: number } {
    const filtered = sessionId
      ? this.entries.filter((e) => e.sessionId === sessionId)
      : this.entries;

    if (format === 'jsonl') {
      return {
        content: filtered.map((e) => JSON.stringify(e)).join('\n') + (filtered.length ? '\n' : ''),
        count: filtered.length,
      };
    }

    const blocks = filtered.map((e) => {
      const ts = new Date(e.timestamp).toISOString();
      const srv = e.serverName ? ` [${e.serverName}${e.host ? ` @ ${e.host}` : ''}]` : '';
      const lines = [
        `====================================================================`,
        `${ts} [${e.level.toUpperCase()}] [${e.category}/${e.source}]${srv} — ${e.title}`,
        e.message,
      ];
      if (e.command) {
        lines.push(
          `--- COMMANDE (${e.command.channel ?? 'exec'}) ---`,
          `$ ${e.command.command}`,
          `Exit: ${e.command.exitCode ?? 'n/a'} | Durée: ${e.command.durationMs ?? 0}ms${e.command.riskLevel ? ` | Risque: ${e.command.riskLevel}` : ''}`
        );
        if (e.command.stdout) lines.push(`STDOUT:\n${e.command.stdout}`);
        if (e.command.stderr) lines.push(`STDERR:\n${e.command.stderr}`);
      }
      if (e.errorDetail) {
        lines.push(`--- DÉTAIL ERREUR ---`);
        if (e.errorDetail.name) lines.push(`Type: ${e.errorDetail.name}`);
        if (e.errorDetail.statusCode) lines.push(`HTTP Status: ${e.errorDetail.statusCode}`);
        if (e.errorDetail.code) lines.push(`Code: ${e.errorDetail.code}`);
        lines.push(`Message: ${e.errorDetail.message}`);
        if (e.errorDetail.rawResponse) lines.push(`Réponse brute:\n${e.errorDetail.rawResponse}`);
        if (e.errorDetail.stack) lines.push(`Stack:\n${e.errorDetail.stack}`);
      }
      if (e.meta && Object.keys(e.meta).length > 0) {
        lines.push(`--- MÉTADONNÉES ---\n${JSON.stringify(e.meta, null, 2)}`);
      }
      return lines.join('\n');
    });

    return { content: blocks.join('\n\n') + '\n', count: filtered.length };
  }
}
