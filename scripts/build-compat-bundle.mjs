/**
 * Compatibility build script: bundles the ES module sources with esbuild into a classic script that file:// can load directly.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outfile = path.join(rootDir, 'compat', 'relic-runner.js');

await mkdir(path.dirname(outfile), { recursive: true });
await build({
  absWorkingDir: rootDir,
  entryPoints: ['src/main.js'],
  outfile,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  charset: 'utf8',
  legalComments: 'none',
  banner: {
    js: '/* Compatibility build: loaded when index.html is opened directly via file://. Sources live in src/; run npm run build:compat after changing the source. */',
  },
  logLevel: 'info',
});
