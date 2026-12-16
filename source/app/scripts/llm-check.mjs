#!/usr/bin/env node
// End-to-end check of the optional WebLLM layer in an installed headless
// Chrome with WebGPU: opens the running build with ?webllm=1, checks sample
// scam messages in each language, presses "Explain in plain words" and
// records whether the model output was shown (passed validation) or
// discarded (template shown), plus timings.
// The model (about 430 MB) is cached in a persistent profile directory.
//
//   npx vite preview --port 4173 --strictPort &
//   node scripts/llm-check.mjs http://localhost:4173/ [out.json] [per-language count]

import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { findChrome, launch } from './ocr-eval/chrome.mjs';
import { SAMPLE_MESSAGES } from '../src/engine/samples.ts';

const base = process.argv[2] ?? 'http://localhost:4173/';
const out = process.argv[3];
const perLang = Number(process.argv[4] ?? 3);

const chrome = await launch(findChrome(), { profileDir: join(tmpdir(), 'second-look-llm-profile') });
const evaluate = async (expression) => {
  const r = await chrome.page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};

// The app logs the raw text of discarded outputs to the console (it never leaves the device).
let lastDiscarded = null;
chrome.on('Runtime.consoleAPICalled', (params) => {
  const [first, second] = params.args ?? [];
  if (typeof first?.value === 'string' && first.value.includes('plain-words output discarded')) lastDiscarded = second?.value ?? null;
});
await chrome.page('Runtime.enable');

const LABELS = { en: 'Try a sample', ko: '예시로 해 보기', es: 'Probar un ejemplo' };
const DONE = /In plain words|쉬운 말로\n|Con palabras sencillas\n|could not be loaded|불러오지 못|No se pudo cargar/;
const results = [];
try {
  console.log('WebGPU:', await (async () => {
    await chrome.page('Page.navigate', { url: `${base}?webllm=1#/check` });
    await sleep(1000);
    return evaluate(`(async () => { const a = await navigator.gpu?.requestAdapter(); return a ? 'adapter, shader-f16=' + a.features.has('shader-f16') : 'none'; })()`);
  })());
  for (const lang of ['en', 'ko', 'es']) {
    const scams = SAMPLE_MESSAGES.filter((s) => s.lang === lang);
    const indices = scams.map((s, i) => (s.isScam ? i : -1)).filter((i) => i >= 0).slice(0, perLang);
    for (const idx of indices) {
      await evaluate(`localStorage.setItem("second-look.settings.v1", JSON.stringify({ lang: "${lang}", textSize: "normal", highContrast: false, country: "US" })); true`);
      await chrome.page('Page.reload');
      await sleep(1500);
      await evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(LABELS[lang])})).click(); true`);
      await evaluate(`document.querySelectorAll('.sample')[${idx}].click(); true`);
      await sleep(300);
      const t0 = Date.now();
      lastDiscarded = null;
      await evaluate(`document.querySelector('.plain-words button').click(); true`);
      let text = '';
      while (Date.now() - t0 < 900000) {
        text = await evaluate(`document.querySelector('.plain-words')?.innerText ?? ''`);
        if (DONE.test(text) && !/\d+%|…$/.test(text)) break;
        await sleep(500);
      }
      const shown = await evaluate(`document.querySelector('.plain-words-result p.muted')?.textContent ?? ''`);
      const explanation = await evaluate(`document.querySelector('.plain-words-result p')?.textContent ?? ''`);
      const reason = await evaluate(`document.querySelector('.plain-words-result')?.dataset.discardReason ?? null`);
      const outcome = /could not be loaded|불러오지 못|No se pudo cargar/.test(text) ? 'load_failed' : /did not pass|통과하지 못|no pasó/.test(shown) ? 'discarded' : 'shown';
      await sleep(200);
      const row = { lang, sample: scams[idx].id, outcome, reason, seconds: Math.round((Date.now() - t0) / 100) / 10, explanation: outcome === 'shown' ? explanation : null, discardedOutput: outcome === 'discarded' ? lastDiscarded : null };
      results.push(row);
      console.log(JSON.stringify(row));
    }
  }
} finally {
  await chrome.close();
}
const summary = { model: 'Qwen3.5-0.8B-q4f16_1-MLC', runs: results.length, shown: results.filter((r) => r.outcome === 'shown').length, discarded: results.filter((r) => r.outcome === 'discarded').length, load_failed: results.filter((r) => r.outcome === 'load_failed').length };
console.log(JSON.stringify(summary));
if (out) writeFileSync(out, `${JSON.stringify({ summary, results }, null, 2)}\n`);
