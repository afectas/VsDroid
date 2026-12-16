import { build, context } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const serve = process.argv.includes('--serve');

const options = {
  absWorkingDir: root,
  entryPoints: ['src/main.tsx'],
  bundle: true,
  format: 'iife',
  target: ['es2020', 'chrome80'],
  jsx: 'automatic',
  jsxImportSource: 'preact',
  minify: !serve,
  sourcemap: serve ? 'inline' : false,
  outdir: 'dist',
  entryNames: 'app',
  loader: { '.css': 'css' },
  logLevel: 'info',
};

await mkdir(dist, { recursive: true });
await copyFile(path.join(root, 'index.html'), path.join(dist, 'index.html'));

if (serve) {
  const ctx = await context(options);
  await ctx.watch();
  const { host, port } = await ctx.serve({ servedir: dist, port: 5173 });
  const shown = host === '0.0.0.0' ? 'localhost' : host;
  console.log(`vsdroid frontend (mock): http://${shown}:${port}`);
} else {
  await build(options);
}
