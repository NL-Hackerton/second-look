#!/usr/bin/env node
// Accessibility audit of a Second Look build in headless Chrome.
//
//   axe-core (WCAG 2.0/2.1/2.2 A and AA rules, plus best-practice rules reported separately) on
//   Check (sample result), Practice (word chooser open, then graded feedback), the family share
//   panel, the screen that receives a share link, and About, in
//   English and Korean, normal and high contrast;
//   scripted keyboard-only flow (Tab / Enter / Space only) through Check -> result -> Practice
//   -> graded feedback, with the focus order and focus-indicator check;
//   reflow at 640 and 320 CSS px wide (200% and 400% zoom of a 1280 px window) and the largest
//   text-size setting: horizontal scrolling and clipped controls;
//   prefers-reduced-motion: elements still animating or transitioning.
//
// Setup (gitignored):  npm install --prefix ml/fusion/.tools puppeteer-core axe-core
// Run:  node ml/fusion/a11y_audit.mjs --url http://localhost:4790/ [--out docs/eval/a11y.json]
// CHROME env var overrides the Chrome binary (default: macOS Google Chrome).

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const require = createRequire(path.join(HERE, '.tools', 'package.json'));
const puppeteer = require('puppeteer-core');
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const axeVersion = require('axe-core/package.json').version;

const argv = process.argv.slice(2);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const BASE = opt('--url', 'http://localhost:4790/');
const OUT = path.resolve(ROOT, opt('--out', 'docs/eval/a11y.json'));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SETTINGS_KEY = 'second-look.settings.v1';
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--mute-audio', '--no-first-run', '--no-default-browser-check'],
});

async function newPage(settings, viewport = { width: 1280, height: 900 }) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(
    (key, value) => localStorage.setItem(key, value),
    SETTINGS_KEY,
    JSON.stringify({ textSize: 'normal', highContrast: false, country: 'US', ...settings }),
  );
  return { page, close: () => context.close() };
}

async function open(page, route) {
  await page.goto(`${BASE}#/${route}`, { waitUntil: 'networkidle0', timeout: 60000 });
  await page.waitForSelector('h1, h2', { timeout: 15000 });
}

async function checkSample(page) {
  await open(page, 'check');
  await page.click('.check-form button[aria-expanded]');
  await page.click('.sample');
  await page.waitForSelector('.result', { timeout: 15000 });
}

async function practiceMarking(page) {
  await open(page, 'practice');
  await page.waitForSelector('.word', { timeout: 15000 });
  await page.click('.word');
  await page.waitForSelector('.chooser', { timeout: 5000 });
}

async function practiceFeedback(page) {
  await practiceMarking(page);
  await page.click('.chooser .btn-chip');
  await page.click('.drill-actions .btn-primary');
  await page.waitForSelector('.feedback', { timeout: 10000 });
}

async function runAxe(page) {
  await page.evaluate(axeSource);
  return page.evaluate(async (tags) => {
    const summarize = (list) =>
      list.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')) }));
    const wcag = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete'] });
    const bp = await window.axe.run(document, { runOnly: { type: 'tag', values: ['best-practice'] }, resultTypes: ['violations'] });
    return {
      wcag_violations: summarize(wcag.violations),
      wcag_needs_review: summarize(wcag.incomplete),
      wcag_rules_passed: wcag.passes.length,
      best_practice_violations: summarize(bp.violations),
    };
  }, WCAG_TAGS);
}

async function shareOpen(page) {
  await practiceFeedback(page);
  await page.click('.share-card > button');
  await page.waitForSelector('.share-link', { visible: true, timeout: 5000 });
}

/** Family-share receive screen, opened from a link made by the share panel. */
async function receive(page) {
  await shareOpen(page);
  const link = await page.$eval('.share-link', (el) => el.value);
  await page.goto('about:blank');
  await page.goto(link, { waitUntil: 'networkidle0' });
  await page.waitForSelector('.receive-card', { timeout: 10000 });
}

const STATES = {
  check_result: checkSample,
  practice_marking: practiceMarking,
  practice_feedback: practiceFeedback,
  share_panel: shareOpen,
  share_receive: receive,
  about: (page) => open(page, 'about'),
};

const report = {
  generated: new Date().toISOString(),
  script: 'ml/fusion/a11y_audit.mjs',
  url: BASE,
  chrome: await browser.version(),
  axe_core: axeVersion,
  axe_tags: WCAG_TAGS,
  axe: [],
};

// 1. axe on every state, language and contrast mode.
for (const lang of ['en', 'ko']) {
  for (const highContrast of [false, true]) {
    for (const [state, setup] of Object.entries(STATES)) {
      const { page, close } = await newPage({ lang, highContrast, country: lang === 'ko' ? 'KR' : 'US' });
      try {
        await setup(page);
        report.axe.push({ state, lang, high_contrast: highContrast, ...(await runAxe(page)) });
      } catch (err) {
        report.axe.push({ state, lang, high_contrast: highContrast, error: String(err) });
      }
      await close();
    }
  }
}

// 2. Keyboard-only flow: only Tab, Shift+Tab, Enter and Space; no clicks.
async function tabTo(page, predicate, max = 80) {
  for (let i = 1; i <= max; i++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(predicate)) return i;
  }
  throw new Error(`focus target not reached in ${max} tabs: ${predicate}`);
}

async function focusInfo(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return {
      element: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''),
      name,
      visible_focus: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2,
      outline: `${cs.outlineWidth} ${cs.outlineStyle}`,
      in_viewport: r.width > 0 && r.height > 0,
    };
  });
}

{
  const { page, close } = await newPage({ lang: 'en' });
  const flow = { steps: [], focus_order_check: [], passed: false };
  try {
    await page.goto(`${BASE}#/check`, { waitUntil: 'networkidle0', timeout: 60000 });
    // Focus order from the top of the page: the first 14 stops.
    await page.evaluate(() => document.activeElement?.blur());
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      flow.focus_order_check.push(await focusInfo(page));
    }
    await page.goto(`${BASE}#/check`, { waitUntil: 'networkidle0' });
    await page.reload({ waitUntil: 'networkidle0' });
    let n = await tabTo(page, () => document.activeElement?.matches('.check-form button[aria-expanded]'));
    await page.keyboard.press('Enter');
    flow.steps.push({ step: 'open samples', tabs: n, key: 'Enter' });
    n = await tabTo(page, () => document.activeElement?.matches('.sample'));
    await page.keyboard.press('Enter');
    await page.waitForSelector('.result', { timeout: 15000 });
    flow.steps.push({ step: 'choose sample, result shown', tabs: n, key: 'Enter' });
    n = await tabTo(page, () => document.activeElement?.matches('.practice-cta button'));
    await page.keyboard.press('Enter');
    await page.waitForSelector('.word', { timeout: 15000 });
    flow.steps.push({ step: '"Practice this" opens the drill', tabs: n, key: 'Enter', focus_after: await focusInfo(page) });
    n = await tabTo(page, () => document.activeElement?.matches('.word'));
    await page.keyboard.press('Space');
    await page.waitForSelector('.chooser', { timeout: 5000 });
    flow.steps.push({ step: 'mark a word', tabs: n, key: 'Space', focus_after: await focusInfo(page) });
    n = await tabTo(page, () => document.activeElement?.matches('.chooser .btn-chip'));
    await page.keyboard.press('Enter');
    flow.steps.push({ step: 'label it with a tactic', tabs: n, key: 'Enter' });
    n = await tabTo(page, () => document.activeElement?.matches('.drill-actions .btn-primary'));
    await page.keyboard.press('Enter');
    await page.waitForSelector('.feedback', { timeout: 10000 });
    flow.steps.push({ step: 'submit, feedback shown', tabs: n, key: 'Enter', focus_after: await focusInfo(page) });
    flow.passed = true;
  } catch (err) {
    flow.error = String(err);
  }
  report.keyboard_flow = flow;
  await close();
}

// 3. Reflow and text size: no horizontal scrolling, no control cut off at the right edge.
async function overflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const width = doc.clientWidth;
    const clipped = [...document.querySelectorAll('button, a, input, select, textarea, h1, h2, p')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.right > width + 1;
      })
      .slice(0, 5)
      .map((el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? `.${el.className.split(' ')[0]}` : ''));
    return { viewport_width: width, scroll_width: doc.scrollWidth, horizontal_scroll: doc.scrollWidth > width + 1, clipped };
  });
}

report.reflow = [];
for (const [label, width, textSize] of [
  ['200% zoom (640 px), normal text', 640, 'normal'],
  ['400% zoom (320 px), normal text', 320, 'normal'],
  ['320 px, largest text setting', 320, 'xlarge'],
]) {
  for (const lang of ['en', 'ko']) {
    for (const [state, setup] of Object.entries(STATES)) {
      const { page, close } = await newPage({ lang, textSize }, { width, height: 800 });
      try {
        await setup(page);
        report.reflow.push({ condition: label, lang, state, ...(await overflow(page)) });
      } catch (err) {
        report.reflow.push({ condition: label, lang, state, error: String(err) });
      }
      await close();
    }
  }
}

// 4. Reduced motion: count elements that still animate or transition.
{
  const out = [];
  for (const [state, setup] of Object.entries(STATES)) {
    const { page, close } = await newPage({ lang: 'en' });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await setup(page);
    out.push({
      state,
      ...(await page.evaluate(() => {
        const moving = [...document.querySelectorAll('*')].filter((el) => {
          const cs = getComputedStyle(el);
          const dur = (v) => Math.max(...v.split(',').map((s) => parseFloat(s) || 0));
          return (cs.animationName !== 'none' && dur(cs.animationDuration) > 0.01) || dur(cs.transitionDuration) > 0.01;
        });
        return { animated_elements: moving.length, examples: moving.slice(0, 3).map((el) => el.tagName.toLowerCase() + '.' + el.className) };
      })),
    });
    await close();
  }
  report.reduced_motion = out;
}

await browser.close();

const violations = report.axe.reduce((s, r) => s + (r.wcag_violations?.length ?? 0), 0);
report.summary = {
  axe_runs: report.axe.length,
  axe_runs_with_errors: report.axe.filter((r) => r.error).length,
  wcag_violations_total: violations,
  best_practice_violations_total: report.axe.reduce((s, r) => s + (r.best_practice_violations?.length ?? 0), 0),
  needs_review_rules: [...new Set(report.axe.flatMap((r) => (r.wcag_needs_review ?? []).map((v) => v.id)))],
  keyboard_flow_passed: report.keyboard_flow.passed,
  focus_indicator_on_all_checked_stops: report.keyboard_flow.focus_order_check.every((f) => f === null || f.visible_focus),
  reflow_runs_with_horizontal_scroll: report.reflow.filter((r) => r.horizontal_scroll || r.error).length,
  reflow_runs: report.reflow.length,
  reduced_motion_animated_elements: report.reduced_motion.reduce((s, r) => s + r.animated_elements, 0),
};
writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report.summary, null, 2));
