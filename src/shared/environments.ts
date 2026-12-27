import type { ServerEnvironment } from './types';

function shellSingleQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

/**
 * Builds the initialization command sequence executed inside the interactive PTY
 * when opening a session or terminal tab for a specific ServerEnvironment.
 */
export function buildEnvironmentInitScript(env?: ServerEnvironment | null): string | undefined {
  if (!env) return undefined;
  const lines: string[] = [];

  const dir = env.workingDir?.trim();
  if (dir) {
    lines.push(`cd ${shellSingleQuote(dir)}`);
  }

  if (env.envVars) {
    for (const [rawKey, rawVal] of Object.entries(env.envVars)) {
      const key = rawKey.trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      lines.push(`export ${key}=${shellSingleQuote(String(rawVal ?? ''))}`);
    }
  }

  const script = env.startupScript?.replace(/\r\n/g, '\n').trim();
  if (script) {
    for (const line of script.split('\n')) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith('#')) {
        lines.push(line);
      }
    }
  }

  return lines.length > 0 ? lines.join('\n') : undefined;
}

/**
 * Parses KEY=VALUE lines into a clean env var map.
 */
export function parseEnvVarsText(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      result[key] = val;
    }
  }
  return result;
}

export function formatEnvVarsText(envVars?: Record<string, string>): string {
  if (!envVars) return '';
  return Object.entries(envVars)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

/**
 * Normalizes a DOM KeyboardEvent into a canonical shortcut string like "Ctrl+Alt+1" or "Ctrl+Shift+M".
 * Returns null if only modifier keys were pressed or no modifier is held.
 */
export function eventToShortcutString(e: {
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  key: string;
  code?: string;
}): string | null {
  const rawKey = e.key;
  if (!rawKey || ['Control', 'Shift', 'Alt', 'Meta', 'Dead', 'Process'].includes(rawKey)) {
    return null;
  }
  if (!e.ctrlKey && !e.altKey && !e.metaKey) {
    // Allow function keys F1..F12 standalone, otherwise require Ctrl/Alt/Meta
    if (!/^F([1-9]|1[0-2])$/.test(rawKey)) return null;
  }

  const parts: string[] = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Meta');

  // Prefer DigitX / KeyX from `code` when Alt/Ctrl produces dead or shifted symbols on AZERTY/QWERTY!
  let keyLabel = rawKey;
  if (e.code?.startsWith('Digit')) {
    keyLabel = e.code.slice(5);
  } else if (e.code?.startsWith('Key')) {
    keyLabel = e.code.slice(3).toUpperCase();
  } else if (rawKey.length === 1) {
    keyLabel = rawKey.toUpperCase();
  } else if (rawKey === ' ') {
    keyLabel = 'Space';
  }

  parts.push(keyLabel);
  return parts.join('+');
}
