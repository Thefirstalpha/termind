import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const testDir = path.resolve('tests');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'termind-tests-'));

const testFiles = fs
  .readdirSync(testDir)
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => path.join(testDir, f));

if (testFiles.length === 0) {
  console.error('[Termind] No test files found in tests/.');
  process.exit(1);
}

try {
  await build({
    entryPoints: testFiles,
    outdir: outDir,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    sourcemap: 'inline',
    external: ['ssh2'],
    plugins: [
      {
        name: 'stub-electron',
        setup(b) {
          b.onResolve({ filter: /^electron$/ }, () => ({
            path: 'electron',
            namespace: 'electron-stub',
          }));
          b.onLoad({ filter: /.*/, namespace: 'electron-stub' }, () => ({
            contents: 'export const app = { getPath: () => "", getVersion: () => "1.0.0", quit: () => {} }; export const shell = { openPath: async () => "", openExternal: async () => {} };',
            loader: 'js',
          }));
        },
      },
    ],
  });

  const builtFiles = fs
    .readdirSync(outDir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(outDir, f));

  const res = spawnSync(process.execPath, ['--test', ...builtFiles], {
    stdio: 'inherit',
  });

  process.exit(res.status ?? 1);
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
