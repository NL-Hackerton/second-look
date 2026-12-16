#!/usr/bin/env node
// README screenshots from a local build (e.g. `npx vite preview` in app/), headless Chrome:
//   check-result.png     English, desktop: first sample checked, classifier score shown
//   practice-feedback.png English, desktop: "Practice this" drill, one phrase marked, graded
//   check-mobile-ko.png  Korean, 390 px wide: first sample checked
// Run:  node ml/fusion/screenshots.mjs --url http://localhost:4791/ --out docs/images
import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const require = createRequire(path.join(HERE, '.tools', 'package.json'));
const puppeteer = require('puppeteer-core');
const argv = process.argv.slice(2);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const BASE = opt('--url', 'http://localhost:4791/');
const OUT = path.resolve(ROOT, opt('--out', 'docs/images'));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
mkdirSync(OUT, { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio', '--hide-scrollbars'] });

async function page(lang, viewport) {
  const context = await browser.createBrowserContext();
  const p = await context.newPage();
  await p.setViewport(viewport);
  await p.evaluateOnNewDocument(
    (v) => localStorage.setItem('second-look.settings.v1', v),
    JSON.stringify({ lang, textSize: 'normal', highContrast: false, country: lang === 'ko' ? 'KR' : 'US' }),
  );
  return p;
}

async function checkSample(p) {
  await p.goto(`${BASE}#/check`, { waitUntil: 'networkidle0' });
  await p.click('.check-form button[aria-expanded]');
  await p.click('.sample');
  await p.waitForSelector('.model-line.model-done', { timeout: 120000 });
  await p.evaluate(() => document.activeElement?.blur());
}

/** Viewport screenshot as a user sees it, scrolled so `fromSel` starts just below the sticky tab bar. */
async function shoot(p, fromSel, file) {
  await p.$eval(fromSel, (el) => {
    const bar = document.querySelector('nav.tabs');
    const barBottom = bar ? bar.getBoundingClientRect().height : 0;
    window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - barBottom - 12);
  });
  await new Promise((r) => setTimeout(r, 300));
  await p.screenshot({ path: path.join(OUT, file) });
  console.log(file);
}

{
  const p = await page('en', { width: 1280, height: 1000, deviceScaleFactor: 1.5 });
  await checkSample(p);
  await shoot(p, '.result', 'check-result.png');
  await p.click('.practice-cta button');
  await p.waitForSelector('.word');
  const words = await p.$$('.word');
  await words[Math.min(2, words.length - 1)].click();
  await p.click('.chooser .btn-chip');
  await p.click('.drill-actions .btn-primary');
  await p.waitForSelector('.feedback');
  await p.evaluate(() => document.activeElement?.blur());
  await shoot(p, '.feedback', 'practice-feedback.png');
}
{
  const p = await page('ko', { width: 390, height: 844, deviceScaleFactor: 2 });
  await checkSample(p);
  await shoot(p, '.result', 'check-mobile-ko.png');
}
await browser.close();
