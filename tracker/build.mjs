import { build } from 'esbuild';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outfile = resolve(__dirname, 'dist/tracker.js');

await build({
  entryPoints: [resolve(__dirname, 'src/index.ts')],
  outfile,
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2018',
  platform: 'browser',
  legalComments: 'none',
});

const bytes = statSync(outfile).size;
console.log(`Built ${outfile}`);
console.log(`Size: ${bytes} bytes (${(bytes / 1024).toFixed(2)} KB)`);
