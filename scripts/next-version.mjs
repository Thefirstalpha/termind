import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const bumpArg = (process.argv[2] || 'auto').toLowerCase();
const dryRun = process.argv.includes('--dry-run');
const pkgPath = path.resolve('package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

function runGit(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function parseSemver(str) {
  const m = str.replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return [1, 0, 0];
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

const latestTag = runGit('git describe --tags --abbrev=0 --match "v[0-9]*.[0-9]*.[0-9]*"');
let [major, minor, patch] = parseSemver(latestTag || pkg.version || '1.0.0');

let nextVersion;
if (!latestTag && bumpArg === 'auto') {
  // First ever release uses package.json version (e.g. 1.0.0)
  nextVersion = `${major}.${minor}.${patch}`;
} else {
  let mode = bumpArg;
  if (mode === 'auto') {
    const range = latestTag ? `${latestTag}..HEAD` : 'HEAD';
    const log = runGit(`git log ${range} --pretty=format:"%s%n%b"`);
    if (/BREAKING CHANGE|^[a-z]+(\([^)]+\))?!:/m.test(log)) {
      mode = 'major';
    } else if (/^feat(\([^)]+\))?:/m.test(log)) {
      mode = 'minor';
    } else {
      mode = 'patch';
    }
  }

  if (mode === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (mode === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }
  nextVersion = `${major}.${minor}.${patch}`;
}

const nextTag = `v${nextVersion}`;

if (!dryRun) {
  pkg.version = nextVersion;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
}

if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(
    process.env.GITHUB_OUTPUT,
    `version=${nextVersion}\ntag=${nextTag}\n`,
    'utf8'
  );
}

console.log(`[Termind] Next release version: ${nextTag} (previous tag: ${latestTag || 'none'})`);
