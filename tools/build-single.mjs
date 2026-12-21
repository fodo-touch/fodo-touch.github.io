// Menggabungkan index.html + CSS + JS (IIFE) + pdf.js menjadi satu file: node tools/build-single.mjs
// Memerlukan esbuild: npm i -D esbuild   (hanya untuk build; aplikasi sendiri tanpa dependensi)
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const js = (await build({ entryPoints: [resolve(root, 'js/app.js')], bundle: true, format: 'iife', minify: true, write: false, target: 'es2022' })).outputFiles[0].text;
let html = read('index.html');
const css = [...html.matchAll(/<link rel="stylesheet" href="(css\/[^"]+)">/g)].map((m) => read(m[1])).join('\n');
html = html.replace(/\s*<link rel="stylesheet" href="css\/[^"]+">/g, '');
const safe = (s) => s.replace(/<\/script/gi, '<\\/script');
html = html.replace('</head>', `<style>\n${css}\n</style>\n</head>`);
html = html.replace(/<script type="module" src="js\/app.js"><\/script>/,
  () => `<script>${safe(read('vendor/pdf.min.js'))}</script>\n<script type="text/plain" id="pdf-worker-src">${safe(read('vendor/pdf.worker.min.js'))}</script>\n<script>${safe(js)}</script>`);
writeFileSync(resolve(root, 'fodo-touch-satu-file.html'), html);
console.log('OK', (html.length / 1024 / 1024).toFixed(2), 'MB');
