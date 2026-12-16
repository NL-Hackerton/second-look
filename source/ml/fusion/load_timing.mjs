#!/usr/bin/env node
// First-visit load timing of the live app in headless Chrome: fresh browser profile per run
// (empty HTTP cache, Cache Storage and IndexedDB), HTTP cache disabled for the page and its
// workers. Per run it records
//   first contentful paint,
//   time from navigation start to the first rule-engine result (sample message chosen by script
//   as soon as the Check screen is interactive),
//   time until the classifier score is shown for that message (model downloaded, compiled, run),
//   bytes transferred (encoded, over the network) by the page and its workers, by phase.
//
// Setup (gitignored):  npm install --prefix ml/fusion/.tools puppeteer-core
// Run:  node ml/fusion/load_timing.mjs [--url https://nl-hackerton.github.io/second-look/] [--runs 3]
//       [--out docs/eval/load.json]
// Runs are unthrottled (this machine's connection) plus one run with Chrome's "Fast 4G" profile.

import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const require = createRequire(path.join(HERE, '.tools', 'package.json'));
const puppeteer = require('puppeteer-core');

const argv = process.argv.slice(2);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const URL_ = opt('--url', 'https://nl-hackerton.github.io/second-look/');
const RUNS = Number(opt('--runs', '3'));
const OUT = path.resolve(ROOT, opt('--out', 'docs/eval/load.json'));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FAST_4G = puppeteer.PredefinedNetworkConditions['Fast 4G'];

async function run(throttle) {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio', '--no-first-run'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  await page.evaluateOnNewDocument(() =>
    localStorage.setItem('second-look.settings.v1', JSON.stringify({ lang: 'en', textSize: 'normal', highContrast: false, country: 'US' })),
  );
  let bytes = 0;
  let requests = 0;
  const byPhase = { until_rule_result: 0, until_model_result: 0 };
  let phase = 'until_rule_result';
  const sizes = [];
  const watch = async (client, who) => {
    const urls = new Map();
    client.on('Network.requestWillBeSent', (e) => urls.set(e.requestId, e.request.url));
    client.on('Network.loadingFinished', (e) => {
      bytes += e.encodedDataLength;
      byPhase[phase] += e.encodedDataLength;
      requests += 1;
      sizes.push({ who, url: urls.get(e.requestId), bytes: e.encodedDataLength });
    });
    await client.send('Network.enable');
    await client.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (throttle) {
      await client.send('Network.emulateNetworkConditions', {
        offline: false,
        downloadThroughput: throttle.download,
        uploadThroughput: throttle.upload,
        latency: throttle.latency,
      });
    }
  };
  page.on('workercreated', (worker) => void watch(worker.client, 'worker').catch(() => {}));
  await watch(await page.createCDPSession(), 'page');

  const t0 = Date.now();
  await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('.check-form button[aria-expanded]', { visible: true, timeout: 120000 });
  const interactive = Date.now() - t0;
  await page.click('.check-form button[aria-expanded]');
  await page.click('.sample');
  await page.waitForSelector('.result', { timeout: 120000 });
  const ruleResult = Date.now() - t0;
  phase = 'until_model_result';
  let modelResult = null;
  let modelLine = null;
  try {
    await page.waitForSelector('.model-line.model-done', { timeout: 300000 });
    modelResult = Date.now() - t0;
    modelLine = await page.$eval('.model-line', (el) => el.textContent.trim());
  } catch (err) {
    modelLine = `not shown: ${String(err).slice(0, 80)}`;
  }
  const fcp = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null);
  await browser.close();
  const big = sizes.sort((a, b) => b.bytes - a.bytes).slice(0, 6).map((s) => ({ ...s, url: s.url?.replace(URL_, '') }));
  return {
    throttle: throttle ? 'Fast 4G (Chrome preset)' : 'none',
    first_contentful_paint_ms: fcp === null ? null : Math.round(fcp),
    check_screen_interactive_ms: interactive,
    first_rule_result_ms: ruleResult,
    model_result_ms: modelResult,
    model_line: modelLine,
    transferred_bytes: bytes,
    transferred_bytes_by_phase: byPhase,
    requests,
    largest_transfers: big,
  };
}

const report = { generated: new Date().toISOString(), script: 'ml/fusion/load_timing.mjs', url: URL_, chrome: null, runs: [] };
{
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
  report.chrome = await b.version();
  await b.close();
}
for (let i = 0; i < RUNS; i++) {
  report.runs.push(await run(null));
  console.log(JSON.stringify(report.runs.at(-1)));
}
report.runs.push(await run(FAST_4G));
console.log(JSON.stringify(report.runs.at(-1)));
report.fast_4g_profile = FAST_4G;
writeFileSync(OUT, `${JSON.stringify(report, null, 2)}\n`);
