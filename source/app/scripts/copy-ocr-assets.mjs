#!/usr/bin/env node
// Copy the Tesseract.js worker, WASM cores and traineddata from node_modules
// into public/ocr/ so the app serves them itself (no CDN). Runs before
// `npm run dev` and `npm run build`; files that are already current are skipped.
import { copyFileSync, mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(app, 'public', 'ocr');
const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));

const tesseract = pkgDir('tesseract.js');
const core = pkgDir('tesseract.js-core');

/** [source, destination relative to public/ocr]. Only the LSTM-only cores are needed (OEM 1). */
const files = [
  [join(tesseract, 'dist', 'worker.min.js'), 'worker.min.js'],
  [join(tesseract, 'LICENSE.md'), 'LICENSE-tesseract.js.txt'],
  [join(core, 'LICENSE'), 'LICENSE-tesseract.js-core.txt'],
  ...['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm'].map((name) => [
    join(core, `${name}.wasm.js`),
    join('core', `${name}.wasm.js`),
  ]),
  ...['eng', 'kor', 'spa'].map((lang) => [
    join(pkgDir(`@tesseract.js-data/${lang}`), '4.0.0_best_int', `${lang}.traineddata.gz`),
    join('lang', `${lang}.traineddata.gz`),
  ]),
];

let copied = 0;
for (const [src, rel] of files) {
  const dest = join(out, rel);
  const s = statSync(src);
  let current = false;
  try {
    const d = statSync(dest);
    current = d.size === s.size && d.mtimeMs >= s.mtimeMs;
  } catch {
    // Not copied yet.
  }
  if (current) continue;
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied++;
}
console.log(`OCR assets: ${copied} copied, ${files.length - copied} up to date (public/ocr/).`);
