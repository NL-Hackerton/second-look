#!/usr/bin/env node
// OCR quality on synthetic phone screenshots. Renders every drill-bank message
// (en/ko/es) in three messenger styles with headless Chrome, recognizes them
// with Tesseract.js in Node using the app's configuration (src/ocr/config.ts,
// the same traineddata files from public/ocr/lang) and the app's cleanup, then
// reports the character error rate (CER) against the expected text.
//
//   npm run ocr:eval                 # all drills, writes ../docs/eval/ocr.json
//   npm run ocr:eval -- --limit 3    # quick run, does not write results
//   npm run ocr:eval -- --keep-images out/
//   npm run ocr:eval -- --psm 3      # compare another page segmentation mode; does not write results
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createWorker } from 'tesseract.js';
import { analyze } from '../../src/engine/index.ts';
import { cleanOcrText } from '../../src/ocr/cleanup.ts';
import { binarizeLocalContrast } from '../../src/ocr/preprocess.ts';
import { OCR_OEM, OCR_PARAMS, ocrLanguages } from '../../src/ocr/config.ts';
import { findChrome, launch } from './chrome.mjs';
import { decodePng, encodeGrayPng } from './png.mjs';
import { expectedText, screenshotHtml, THEMES } from './template.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const app = resolve(here, '..', '..');
const LANGS = ['en', 'ko', 'es'];
const VIEWPORT = { width: 390, height: 844, scale: 3 }; // 1170 x 2532 px, a common phone screenshot size

const { values: args } = parseArgs({
  options: { limit: { type: 'string' }, 'keep-images': { type: 'string' }, out: { type: 'string' }, psm: { type: 'string' } },
});
const limit = args.limit ? Number(args.limit) : Infinity;
const params = { ...OCR_PARAMS, ...(args.psm ? { tessedit_pageseg_mode: args.psm } : {}) };
// Only the shipped configuration over the full set is written to docs/eval.
const writeResults = !args.limit && !args.psm;

/** NFC, straight quotes, one space between words. */
function normalize(s) {
  return s
    .normalize('NFC')
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Levenshtein distance over code points. */
function editDistance(a, b) {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[y.length];
}

function cer(pairs, transform = (s) => s) {
  let errors = 0;
  let chars = 0;
  for (const { hyp, ref } of pairs) {
    const r = [...transform(ref)];
    errors += editDistance(transform(hyp), r.join(''));
    chars += r.length;
  }
  return chars === 0 ? 0 : errors / chars;
}
const noSpace = (s) => s.replace(/ /g, '');

const round = (n) => Math.round(n * 10000) / 10000;

const chromePath = findChrome();
if (!chromePath) {
  console.error('No installed Chrome or Chromium found (set CHROME_PATH). Skipping: no browser download is attempted.');
  process.exit(2);
}

const drills = Object.fromEntries(LANGS.map((lang) => [lang, JSON.parse(readFileSync(join(app, 'src', 'gym', 'bank', `${lang}.json`), 'utf8')).slice(0, limit)]));
const keepDir = args['keep-images'] ? resolve(args['keep-images']) : null;
if (keepDir) mkdirSync(keepDir, { recursive: true });

const chrome = await launch(chromePath);
const browserVersion = (await chrome.version()).product;
const items = [];
/** Normalized hypothesis and reference per item, kept out of the JSON. */
const texts = new WeakMap();
try {
  for (const lang of LANGS) {
    const langs = ocrLanguages(lang);
    const worker = await createWorker(langs, OCR_OEM, { langPath: join(app, 'public', 'ocr', 'lang'), gzip: true, cacheMethod: 'none' });
    await worker.setParameters(params);
    for (const drill of drills[lang]) {
      for (const theme of THEMES) {
        const png = await chrome.screenshot(screenshotHtml(lang, drill.text, theme), VIEWPORT);
        if (keepDir) writeFileSync(join(keepDir, `${drill.id}-${theme}.png`), png);
        // Same pipeline as the app: binarize (src/ocr/preprocess.ts), recognize, clean up.
        // Screenshots are 1170 px wide, inside the app's size range, so no scaling applies.
        const t0 = performance.now();
        const { width, height, rgba } = decodePng(png);
        const page = encodeGrayPng(binarizeLocalContrast(rgba, width, height), width, height);
        if (keepDir) writeFileSync(join(keepDir, `${drill.id}-${theme}-bw.png`), page);
        const { data } = await worker.recognize(page);
        const ms = performance.now() - t0;
        const cleaned = cleanOcrText(data.text);
        const ref = normalize(expectedText(lang, drill.text));
        const hyp = normalize(cleaned);
        // Ablation: the original screenshot without binarization.
        const plain = normalize(cleanOcrText((await worker.recognize(png)).data.text));
        // Compare with what perfect recognition would give (the sender line included).
        const truth = analyze(expectedText(lang, drill.text), lang);
        const read = analyze(cleaned, lang);
        const item = {
          id: drill.id,
          lang,
          theme,
          isScam: drill.isScam,
          ms: Math.round(ms),
          cer: round(cer([{ hyp, ref }])),
          cerRaw: round(cer([{ hyp: normalize(data.text), ref }])),
          cerNoPreprocess: round(cer([{ hyp: plain, ref }])),
          riskTruth: truth.risk,
          riskOcr: read.risk,
          tacticsTruth: truth.tactics,
          tacticsOcr: read.tactics,
          ...(hyp === ref ? {} : { ocrText: cleaned }),
        };
        items.push(item);
        texts.set(item, { hyp, ref, plain });
        process.stdout.write(`${drill.id} ${theme.padEnd(5)} CER ${(items.at(-1).cer * 100).toFixed(1)}%  ${Math.round(ms)} ms\n`);
      }
    }
    await worker.terminate();
  }
} finally {
  await chrome.close();
}

// Aggregate CER over characters (not the mean of per-image rates).
function aggregate(list) {
  const pairs = list.map((i) => texts.get(i));
  const tacticOverlap = list.map((i) => {
    const a = new Set(i.tacticsTruth);
    const b = new Set(i.tacticsOcr);
    const union = new Set([...a, ...b]);
    return union.size === 0 ? 1 : [...a].filter((t) => b.has(t)).length / union.size;
  });
  return {
    images: list.length,
    cer: round(cer(pairs)),
    cerNoSpaces: round(cer(pairs, noSpace)),
    cerNoPreprocess: round(cer(list.map((i) => ({ hyp: texts.get(i).plain, ref: texts.get(i).ref })))),
    exactMatch: round(list.filter((i) => i.ocrText === undefined).length / list.length),
    riskAgreement: round(list.filter((i) => i.riskTruth === i.riskOcr).length / list.length),
    tacticJaccard: round(tacticOverlap.reduce((a, b) => a + b, 0) / list.length),
    medianMs: [...list.map((i) => i.ms)].sort((a, b) => a - b)[Math.floor(list.length / 2)],
  };
}

const byLang = Object.fromEntries(LANGS.map((lang) => [lang, aggregate(items.filter((i) => i.lang === lang))]));
const byLangTheme = Object.fromEntries(
  LANGS.map((lang) => [lang, Object.fromEntries(THEMES.map((theme) => [theme, aggregate(items.filter((i) => i.lang === lang && i.theme === theme))]))]),
);
const pkg = (name) => JSON.parse(readFileSync(join(app, 'node_modules', name, 'package.json'), 'utf8')).version;

const report = {
  generated: new Date().toISOString(),
  method: {
    source: 'Drill-bank messages (app/src/gym/bank/*.json), all of them, rendered once per theme.',
    rendering: `Headless ${browserVersion} via the DevTools protocol, viewport ${VIEWPORT.width}x${VIEWPORT.height} CSS px at ${VIEWPORT.scale}x (${VIEWPORT.width * VIEWPORT.scale}x${VIEWPORT.height * VIEWPORT.scale} px PNG), macOS system fonts.`,
    themes: {
      light: 'iOS-Messages-like light mode: status bar, avatar and sender header, thread label and date line, gray incoming bubble, compose field.',
      dark: 'The same layout in dark mode (white text on a dark gray bubble).',
      chat: 'Messenger-like: tinted background, white bubble, date pill, time stamp and unread counter beside the bubble.',
    },
    ocr: `tesseract.js ${pkg('tesseract.js')} (core ${pkg('tesseract.js-core')}) in Node, OEM ${OCR_OEM} (LSTM), PSM ${params.tessedit_pageseg_mode}, languages = UI language + eng, traineddata 4.0.0_best_int.`,
    pipeline: 'Same as the app: polarity-aware local-contrast binarization (src/ocr/preprocess.ts), Tesseract recognition, cleanup (src/ocr/cleanup.ts). Time per image (ms) covers binarization and recognition.',
    reference: 'Expected text = sender line + message (everything that is not messenger chrome). Hypothesis = OCR text after the app cleanup (cleanOcrText).',
    normalization: 'NFC, curly quotes and dashes to ASCII, whitespace collapsed to single spaces.',
    metrics: {
      cer: 'Character error rate: Levenshtein distance / reference length, summed over all images of the group.',
      cerNoSpaces: 'CER with spaces removed from both texts (word-spacing errors ignored; relevant for Korean).',
      cerRaw: 'Per image only: CER of the raw OCR text before cleanup.',
      cerNoPreprocess: 'Ablation: CER when the screenshot is recognized without the binarization step (cleanup still applied).',
      exactMatch: 'Share of images whose normalized cleaned text equals the reference.',
      riskAgreement: 'Share of images where analyze() on the OCR text gives the same risk level as on the expected text.',
      tacticJaccard: 'Mean Jaccard overlap of detected tactic sets (OCR text vs expected text).',
    },
    machine: `${cpus()[0]?.model ?? 'unknown CPU'}, ${Math.round(totalmem() / 2 ** 30)} GB RAM, Node ${process.version}`,
  },
  limitations: [
    'Synthetic renders of clean HTML, not photos or real device screenshots: no compression artifacts, emoji, link previews, cropped bubbles or unusual fonts.',
    'Drill texts were written for this project; messages are short and use standard spelling.',
    'Rendering uses macOS system fonts, which differ from Android and other platforms.',
  ],
  overall: aggregate(items),
  byLang,
  byLangTheme,
  items,
};

if (writeResults) {
  const outPath = resolve(args.out ?? join(app, '..', 'docs', 'eval', 'ocr.json'));
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`Wrote ${outPath}`);
}
console.log(JSON.stringify({ overall: report.overall, byLang }, null, 2));
