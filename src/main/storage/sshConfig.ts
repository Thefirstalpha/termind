import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AuthType, ServerProfile, SshConfigFileState, SshConfigHostEntry } from '../../shared/types';

export interface JumpHopConfig {
  label: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  privateKeyPath?: string;
  password?: string;
  passphrase?: string;
}

export interface SshConfigUpsertInput {
  alias: string;
  previousAlias?: string;
  customName?: string;
  customGroup?: string;
  customColor?: string;
  hostName: string;
  user?: string;
  port?: number;
  identityFile?: string;
  proxyJump?: string;
}

interface ParsedBlock {
  startLine: number; // inclusive, includes leading `# termind:*` comment lines
  hostLine: number; // index of `Host ...` line
  endLine: number; // exclusive
  patterns: string[];
  meta: { name?: string; group?: string; color?: string };
  directives: Map<string, string>;
}

export function getDefaultSshConfigPath(): string {
  return path.join(os.homedir(), '.ssh', 'config');
}

export function findDefaultSshKeyPaths(): string[] {
  const sshDir = path.join(os.homedir(), '.ssh');
  const candidates = ['id_ed25519', 'id_ecdsa', 'id_rsa', 'id_dsa'];
  const found: string[] = [];
  for (const name of candidates) {
    const full = path.join(sshDir, name);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        found.push(full);
      }
    } catch {
      // ignore unreadable file
    }
  }
  return found;
}

export function expandTildePath(rawPath: string): string {
  const cleaned = rawPath.trim().replace(/^["']|["']$/g, '');
  if (cleaned === '~') return os.homedir();
  if (cleaned.startsWith('~/') || cleaned.startsWith('~\\')) {
    return path.join(os.homedir(), cleaned.slice(2));
  }
  return cleaned;
}

export function formatIdentityForConfig(absOrRelPath: string): string {
  const trimmed = absOrRelPath.trim();
  if (!trimmed) return '';
  const home = os.homedir();
  if (trimmed.toLowerCase().startsWith(home.toLowerCase() + path.sep)) {
    const rel = trimmed.slice(home.length + 1).replace(/\\/g, '/');
    return `~/${rel}`;
  }
  const normalized = trimmed.replace(/\\/g, '/');
  return /\s/.test(normalized) ? `"${normalized}"` : normalized;
}

export function sanitizeSshAlias(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'linux-server';
}

function parseDirectiveLine(line: string): { key: string; value: string } | null {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) return null;
  const match = trimmed.match(/^([A-Za-z][A-Za-z0-9]*)(?:\s*=\s*|\s+)(.+)$/);
  if (!match) return null;
  return { key: match[1].toLowerCase(), value: match[2].trim() };
}

function parseTermindComment(line: string): { key: 'name' | 'group' | 'color'; value: string } | null {
  const match = line.trim().match(/^#\s*termind:(name|group|color)\s*=\s*(.+)$/i);
  if (!match) return null;
  return {
    key: match[1].toLowerCase() as 'name' | 'group' | 'color',
    value: match[2].trim(),
  };
}

function parseBlocks(lines: string[]): { blocks: ParsedBlock[]; includes: string[] } {
  const blocks: ParsedBlock[] = [];
  const includes: string[] = [];
  let current: ParsedBlock | null = null;
  let pendingMeta: { name?: string; group?: string; color?: string } = {};
  let pendingMetaStart: number | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Termind metadata comments can appear immediately before a Host block or right inside it
    const tc = parseTermindComment(line);
    if (tc) {
      if (current && current.directives.size === 0 && i === current.hostLine + 1) {
        current.meta[tc.key] = tc.value;
      } else {
        if (pendingMetaStart === null) pendingMetaStart = i;
        pendingMeta[tc.key] = tc.value;
      }
      continue;
    }

    if (!trimmed) {
      // Blank line resets pending leading metadata if it wasn't attached to a Host yet
      if (pendingMetaStart !== null) {
        pendingMeta = {};
        pendingMetaStart = null;
      }
      continue;
    }

    if (trimmed.startsWith('#')) {
      continue;
    }

    const dir = parseDirectiveLine(line);
    if (!dir) continue;

    if (dir.key === 'include') {
      if (!current) {
        for (const pattern of dir.value.split(/\s+/)) {
          if (pattern) includes.push(pattern);
        }
      }
      continue;
    }

    if (dir.key === 'match') {
      if (current) {
        current.endLine = pendingMetaStart ?? i;
        blocks.push(current);
        current = null;
      }
      pendingMeta = {};
      pendingMetaStart = null;
      continue;
    }

    if (dir.key === 'host') {
      const start: number = pendingMetaStart ?? i;
      if (current) {
        current.endLine = start;
        blocks.push(current);
      }
      const patterns = dir.value
        .split(/\s+/)
        .map((p) => p.replace(/^["']|["']$/g, ''))
        .filter(Boolean);
      current = {
        startLine: start,
        hostLine: i,
        endLine: lines.length,
        patterns,
        meta: { ...pendingMeta },
        directives: new Map<string, string>(),
      };
      pendingMeta = {};
      pendingMetaStart = null;
      continue;
    }

    if (current) {
      if (!current.directives.has(dir.key)) {
        current.directives.set(dir.key, dir.value);
      }
    }
  }

  if (current) {
    current.endLine = lines.length;
    blocks.push(current);
  }

  return { blocks, includes };
}

function resolveIncludeFiles(baseFile: string, includePatterns: string[]): string[] {
  const baseDir = path.dirname(baseFile);
  const resolved: string[] = [];

  for (const rawPat of includePatterns) {
    const expanded = rawPat.startsWith('~')
      ? expandTildePath(rawPat)
      : path.isAbsolute(rawPat)
        ? rawPat
        : path.join(baseDir, rawPat);

    if (expanded.includes('*')) {
      const dir = path.dirname(expanded);
      const fileGlob = path.basename(expanded);
      const regex = new RegExp(
        '^' + fileGlob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$'
      );
      try {
        if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
          for (const entry of fs.readdirSync(dir)) {
            if (regex.test(entry)) {
              const full = path.join(dir, entry);
              if (fs.statSync(full).isFile()) resolved.push(full);
            }
          }
        }
      } catch {
        // ignore unreadable include dirs
      }
    } else if (fs.existsSync(expanded) && fs.statSync(expanded).isFile()) {
      resolved.push(expanded);
    }
  }

  return resolved;
}

export function parseSshConfigContent(
  content: string,
  sourceFile: string,
  readOnly = false
): { hosts: SshConfigHostEntry[]; includes: string[] } {
  const lines = content.split(/\r?\n/);
  const { blocks, includes } = parseBlocks(lines);

  // Extract global defaults from `Host *` if present
  const wildcardBlock = blocks.find((b) => b.patterns.includes('*'));
  const defaultUser = wildcardBlock?.directives.get('user') || os.userInfo().username || 'root';
  const defaultPort = Number.parseInt(wildcardBlock?.directives.get('port') || '22', 10) || 22;
  const defaultIdentity = wildcardBlock?.directives.get('identityfile');

  const hosts: SshConfigHostEntry[] = [];
  const seenAliases = new Set<string>();

  for (const block of blocks) {
    // Only concrete host aliases (ignore wildcards `*`, `?` and negations `!`)
    const concreteAliases = block.patterns.filter(
      (p) => !p.includes('*') && !p.includes('?') && !p.startsWith('!')
    );
    if (concreteAliases.length === 0) continue;

    for (const alias of concreteAliases) {
      if (seenAliases.has(alias)) continue;
      seenAliases.add(alias);

      const hostName = (block.directives.get('hostname') || alias).replace(/^["']|["']$/g, '');
      const user = (block.directives.get('user') || defaultUser).replace(/^["']|["']$/g, '');
      const port = Number.parseInt(block.directives.get('port') || String(defaultPort), 10) || 22;
      const rawId = block.directives.get('identityfile') || defaultIdentity;
      const identityFile = rawId ? expandTildePath(rawId) : undefined;
      const proxyJump = block.directives.get('proxyjump');

      hosts.push({
        alias,
        customName: block.meta.name,
        customGroup: block.meta.group,
        customColor: block.meta.color,
        hostName,
        user,
        port,
        identityFile,
        proxyJump,
        sourceFile,
        readOnly,
      });
    }
  }

  return { hosts, includes };
}

export function readSshConfigState(configPath = getDefaultSshConfigPath()): SshConfigFileState {
  if (!fs.existsSync(configPath)) {
    return {
      path: configPath,
      exists: false,
      content: '',
      hosts: [],
    };
  }

  const content = fs.readFileSync(configPath, 'utf-8');
  const mainParsed = parseSshConfigContent(content, configPath, false);
  const allHosts = [...mainParsed.hosts];
  const seen = new Set(allHosts.map((h) => h.alias));

  const includeFiles = resolveIncludeFiles(configPath, mainParsed.includes);
  for (const incFile of includeFiles) {
    try {
      const incContent = fs.readFileSync(incFile, 'utf-8');
      const parsed = parseSshConfigContent(incContent, incFile, true);
      for (const h of parsed.hosts) {
        if (!seen.has(h.alias)) {
          seen.add(h.alias);
          allHosts.push(h);
        }
      }
    } catch {
      // ignore unreadable included file
    }
  }

  return {
    path: configPath,
    exists: true,
    content,
    hosts: allHosts,
  };
}

function buildHostBlockLines(input: SshConfigUpsertInput, preservedExtraLines: string[] = []): string[] {
  const out: string[] = [];
  if (input.customName?.trim()) {
    out.push(`# termind:name=${input.customName.trim()}`);
  }
  if (input.customGroup?.trim()) {
    out.push(`# termind:group=${input.customGroup.trim()}`);
  }
  if (input.customColor?.trim()) {
    out.push(`# termind:color=${input.customColor.trim()}`);
  }
  out.push(`Host ${input.alias}`);
  out.push(`    HostName ${input.hostName.trim()}`);
  if (input.user?.trim()) {
    out.push(`    User ${input.user.trim()}`);
  }
  if (input.port && input.port !== 22) {
    out.push(`    Port ${input.port}`);
  }
  if (input.identityFile?.trim()) {
    out.push(`    IdentityFile ${formatIdentityForConfig(input.identityFile)}`);
  }
  if (input.proxyJump?.trim()) {
    out.push(`    ProxyJump ${input.proxyJump.trim()}`);
  }
  for (const extra of preservedExtraLines) {
    out.push(extra);
  }
  return out;
}

const MANAGED_DIRECTIVES = new Set(['hostname', 'user', 'port', 'identityfile', 'proxyjump']);

/**
 * Surgically inserts or updates a single Host block inside ~/.ssh/config
 * while preserving all other hosts, comments, Host *, ProxyJump, ForwardAgent, etc.
 */
export function upsertSshConfigHostContent(
  originalContent: string,
  input: SshConfigUpsertInput
): string {
  const eol = originalContent.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalContent ? originalContent.split(/\r?\n/) : [];
  const { blocks } = parseBlocks(lines);

  const lookupAlias = input.previousAlias || input.alias;
  const targetBlock = blocks.find(
    (b) => b.patterns.length === 1 && b.patterns[0] === lookupAlias
  );

  if (targetBlock) {
    // Preserve any extra non-managed directives inside this host block (ProxyJump, ForwardAgent, ServerAliveInterval, etc.)
    const preservedExtra: string[] = [];
    let endTrimmed = targetBlock.endLine;
    while (endTrimmed > targetBlock.hostLine + 1 && !lines[endTrimmed - 1].trim()) {
      endTrimmed--;
    }
    for (let i = targetBlock.hostLine + 1; i < endTrimmed; i++) {
      const line = lines[i];
      if (parseTermindComment(line)) continue;
      const dir = parseDirectiveLine(line);
      if (dir && MANAGED_DIRECTIVES.has(dir.key)) continue;
      if (line.trim()) preservedExtra.push(line);
    }

    const replacement = buildHostBlockLines(input, preservedExtra);
    const updated = [
      ...lines.slice(0, targetBlock.startLine),
      ...replacement,
      ...lines.slice(endTrimmed),
    ];
    return updated.join(eol).replace(/\s*$/, '') + eol;
  }

  // Append new Host block cleanly at the end of the file
  const trimmedLines = [...lines];
  while (trimmedLines.length > 0 && !trimmedLines[trimmedLines.length - 1].trim()) {
    trimmedLines.pop();
  }
  const newBlock = buildHostBlockLines(input);
  const combined =
    trimmedLines.length > 0 ? [...trimmedLines, '', ...newBlock] : newBlock;
  return combined.join(eol) + eol;
}

export function deleteSshConfigHostContent(originalContent: string, alias: string): string {
  const eol = originalContent.includes('\r\n') ? '\r\n' : '\n';
  const lines = originalContent.split(/\r?\n/);
  const { blocks } = parseBlocks(lines);
  const target = blocks.find((b) => b.patterns.length === 1 && b.patterns[0] === alias);
  if (!target) return originalContent;

  const updated = [
    ...lines.slice(0, target.startLine),
    ...lines.slice(target.endLine),
  ];
  return updated.join(eol).replace(/\n{3,}/g, `${eol}${eol}`).trim() + (updated.some((l) => l.trim()) ? eol : '');
}

function writeConfigWithBackup(configPath: string, content: string): void {
  const dir = path.dirname(configPath);
  fs.mkdirSync(dir, { recursive: true });
  if (fs.existsSync(configPath)) {
    try {
      fs.copyFileSync(configPath, `${configPath}.termind.bak`);
    } catch {
      // ignore backup permission edge case
    }
  }
  fs.writeFileSync(configPath, content, 'utf-8');
}

export function upsertSshConfigHost(
  input: SshConfigUpsertInput,
  configPath = getDefaultSshConfigPath()
): SshConfigFileState {
  const current = fs.existsSync(configPath) ? fs.readFileSync(configPath, 'utf-8') : '';
  const next = upsertSshConfigHostContent(current, input);
  writeConfigWithBackup(configPath, next);
  return readSshConfigState(configPath);
}

export function deleteSshConfigHost(
  alias: string,
  configPath = getDefaultSshConfigPath()
): SshConfigFileState {
  if (!fs.existsSync(configPath)) {
    return readSshConfigState(configPath);
  }
  const current = fs.readFileSync(configPath, 'utf-8');
  const next = deleteSshConfigHostContent(current, alias);
  writeConfigWithBackup(configPath, next);
  return readSshConfigState(configPath);
}

export function writeRawSshConfig(
  content: string,
  configPath = getDefaultSshConfigPath()
): SshConfigFileState {
  writeConfigWithBackup(configPath, content);
  return readSshConfigState(configPath);
}

/**
 * Parses a single ProxyJump token like:
 * - "bastion"
 * - "admin@bastion"
 * - "admin@10.0.0.5:2222"
 * - "[2001:db8::1]:2222"
 */
export function parseProxyJumpToken(token: string): {
  user?: string;
  hostOrAlias: string;
  port?: number;
} {
  let rest = token.trim().replace(/^["']|["']$/g, '');
  let user: string | undefined;
  const atIdx = rest.indexOf('@');
  if (atIdx > 0) {
    user = rest.slice(0, atIdx);
    rest = rest.slice(atIdx + 1);
  }

  let hostOrAlias = rest;
  let port: number | undefined;
  if (rest.startsWith('[')) {
    const close = rest.indexOf(']');
    if (close > 0) {
      hostOrAlias = rest.slice(1, close);
      const after = rest.slice(close + 1);
      if (after.startsWith(':')) {
        const p = Number.parseInt(after.slice(1), 10);
        if (p > 0 && p <= 65535) port = p;
      }
    }
  } else {
    const lastColon = rest.lastIndexOf(':');
    if (lastColon > 0 && rest.indexOf(':') === lastColon) {
      const p = Number.parseInt(rest.slice(lastColon + 1), 10);
      if (p > 0 && p <= 65535) {
        hostOrAlias = rest.slice(0, lastColon);
        port = p;
      }
    }
  }

  return { user, hostOrAlias, port };
}

/**
 * Resolves a ProxyJump directive (comma-separated hops, with recursive ProxyJump support
 * and cycle protection) into an ordered list of concrete JumpHopConfig entries.
 */
export function resolveProxyJumpChain(
  proxyJump: string | undefined,
  defaultUsername: string,
  sshHosts: SshConfigHostEntry[],
  allProfiles: Array<ServerProfile & { password?: string; passphrase?: string }> = []
): JumpHopConfig[] {
  if (!proxyJump) return [];
  const trimmed = proxyJump.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return [];

  const defaultKeys = findDefaultSshKeyPaths();
  const result: JumpHopConfig[] = [];
  const visited = new Set<string>();

  const expand = (spec: string) => {
    const tokens = spec
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0 && t.toLowerCase() !== 'none');

    for (const tok of tokens) {
      const parsed = parseProxyJumpToken(tok);
      const key = parsed.hostOrAlias.toLowerCase();
      if (visited.has(key)) continue;
      visited.add(key);

      // Look up alias in ~/.ssh/config first, then in saved Termind profiles
      const sshMatch = sshHosts.find(
        (h) => h.alias.toLowerCase() === key || h.hostName.toLowerCase() === key
      );
      const profMatch = allProfiles.find(
        (p) =>
          p.sshHostAlias?.toLowerCase() === key ||
          p.name.toLowerCase() === key ||
          p.host.toLowerCase() === key
      );

      // If the jump host itself defines a ProxyJump, connect through its jumps first
      const nestedJump = sshMatch?.proxyJump || profMatch?.proxyJump;
      if (nestedJump && nestedJump.trim().toLowerCase() !== 'none') {
        expand(nestedJump);
      }

      const host = sshMatch?.hostName || profMatch?.host || parsed.hostOrAlias;
      const port = parsed.port || sshMatch?.port || profMatch?.port || 22;
      const username =
        parsed.user || sshMatch?.user || profMatch?.username || defaultUsername || 'root';
      const privateKeyPath =
        sshMatch?.identityFile || profMatch?.privateKeyPath || defaultKeys[0];
      const password = profMatch?.password;
      const passphrase = profMatch?.passphrase;
      const authType: AuthType = sshMatch?.identityFile
        ? 'privateKey'
        : profMatch?.authType || (password ? 'password' : privateKeyPath ? 'privateKey' : 'agent');

      result.push({
        label: sshMatch?.alias || profMatch?.name || parsed.hostOrAlias,
        host,
        port,
        username,
        authType,
        privateKeyPath,
        password,
        passphrase,
      });
    }
  };

  expand(trimmed);
  return result;
}
