import { cp, mkdir, rm } from 'node:fs/promises';
import { build } from 'esbuild';

await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await Promise.all(
  ['index.html', 'style.css', 'pricing.js', 'manifest.webmanifest', 'sw.js', 'offline.html', 'assets'].map(name =>
    cp('web/' + name, 'dist/' + name, { recursive: true }))
);
await build({
  entryPoints: ['web/app.js'],
  outfile: 'dist/bundle.js',
  bundle: true,
  minify: true,
  target: ['es2022'],
  define: { 'process.env.NODE_ENV': '"production"' }
});
