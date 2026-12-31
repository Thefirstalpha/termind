import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TAG_REGEX = /^v\d+\.\d+\.\d+$/;
const rawTag = (process.argv[2] || '').trim();
const currentTag = TAG_REGEX.test(rawTag) ? rawTag : '';

const safeOutName = path.basename((process.argv[3] || 'release-notes.md').trim()) || 'release-notes.md';
const outPath = path.resolve(process.cwd(), safeOutName);

const GIT_CANDIDATES =
  process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files (x86)\\Git\\cmd\\git.exe']
    : ['/usr/bin/git', '/usr/local/bin/git'];
const GIT_BIN = GIT_CANDIDATES.find((p) => fs.existsSync(p)) || '/usr/bin/git';

function runGit(args) {
  try {
    return execFileSync(GIT_BIN, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

function getPreviousTag(tag) {
  const tagsRaw = runGit(['tag', '--sort=-v:refname', '--list', 'v[0-9]*.[0-9]*.[0-9]*']);
  const tags = tagsRaw
    .split(/\r?\n/)
    .map((t) => t.trim())
    .filter((t) => TAG_REGEX.test(t));
  if (!tag) return tags[1] || '';
  const idx = tags.indexOf(tag);
  if (idx >= 0 && idx + 1 < tags.length) return tags[idx + 1];
  return tags.find((t) => t !== tag) || '';
}

function formatCommitLine(subject) {
  const m = subject.match(/^([a-z]+)(?:\(([^)]+)\))?!?:\s*(.+)$/i);
  if (!m) {
    const clean = subject.replace(/\s*\[skip ci\]\s*/gi, '').trim();
    return {
      kind: 'other',
      line: `- ${clean.charAt(0).toUpperCase()}${clean.slice(1)}`,
    };
  }
  const type = m[1].toLowerCase();
  const scope = m[2]?.trim();
  const desc = m[3].replace(/\s*\[skip ci\]\s*/gi, '').trim();
  const capDesc = `${desc.charAt(0).toUpperCase()}${desc.slice(1)}`;
  const line = scope ? `- **${scope}** — ${capDesc}` : `- ${capDesc}`;
  if (type === 'feat') return { kind: 'feat', line };
  if (type === 'fix') return { kind: 'fix', line };
  return { kind: 'other', line };
}

const prevTag = getPreviousTag(currentTag);
const range = prevTag && currentTag ? `${prevTag}..${currentTag}` : currentTag || 'HEAD';
const rawCommits = runGit(['log', range, '--no-merges', '--pretty=format:%s'])
  .split(/\r?\n/)
  .map((s) => s.trim())
  .filter((s) => s && !/^chore\(release\):/i.test(s));

const features = [];
const fixes = [];
const improvements = [];

for (const subject of rawCommits) {
  const { kind, line } = formatCommitLine(subject);
  if (kind === 'feat') features.push(line);
  else if (kind === 'fix') fixes.push(line);
  else improvements.push(line);
}

const sections = [];
if (features.length > 0) {
  sections.push(`### ✨ New Features\n${features.join('\n')}`);
}
if (fixes.length > 0) {
  sections.push(`### 🐛 Bug Fixes\n${fixes.join('\n')}`);
}
if (improvements.length > 0) {
  sections.push(`### ⚡ Improvements\n${improvements.join('\n')}`);
}

if (sections.length === 0) {
  sections.push('### ⚡ Improvements\n- General stability and performance improvements.');
}

if (prevTag && currentTag) {
  sections.push(
    `[View full diff (${prevTag}...${currentTag})](https://github.com/Thefirstalpha/termind/compare/${prevTag}...${currentTag})`
  );
}

const body = `${sections.join('\n\n')}\n`;
fs.writeFileSync(outPath, body, 'utf8');
console.log(`[Termind] Generated release notes (${rawCommits.length} commit(s)) -> ${safeOutName}`);
