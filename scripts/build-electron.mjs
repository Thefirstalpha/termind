import { build } from 'esbuild';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-electron');

fs.mkdirSync(outDir, { recursive: true });

const common = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: ['electron', 'ssh2', 'cpu-features'],
  alias: {
    '@shared': path.join(rootDir, 'src', 'shared'),
  },
};

await Promise.all([
  build({
    ...common,
    entryPoints: [path.join(rootDir, 'src', 'main', 'index.ts')],
    outfile: path.join(outDir, 'main.js'),
  }),
  build({
    ...common,
    entryPoints: [path.join(rootDir, 'src', 'main', 'preload.ts')],
    outfile: path.join(outDir, 'preload.js'),
  }),
]);

console.log('[Termind] Electron main & preload built successfully.');
