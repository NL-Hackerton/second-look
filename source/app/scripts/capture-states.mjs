#!/usr/bin/env node
// Capture screenshots of edge states of a running build with an installed
// headless Chrome (no browser download):
//   1. Check result with the AI model blocked (offline / rules-only state)
//   2. Family share link receive screen
//   3. Practice screen with the "Send this drill to family" panel open
// and print a few facts read from the page (texts, horizontal overflow at
// 320 CSS px) so the run doubles as a smoke check.
//
//   npm run build && npx vite preview --port 4173 --strictPort &
//   node scripts/capture-states.mjs http://localhost:4173/ ../submission/images/draft

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { findChrome, launch } from './ocr-eval/chrome.mjs';
import { encodeDrills } from '../src/share/drillLink.ts';
import { BANK } from '../src/gym/index.ts';

const base = process.argv[2] ?? 'http://localhost:4173/';
const outDir = process.argv[3] ?? '../submission/images/draft';
mkdirSync(outDir, { recursive: true });

const chromePath = findChrome();
if (!chromePath) {
  console.error('No installed Chrome or Chromium found (set CHROME_PATH).');
  process.exit(1);
}
const chrome = await launch(chromePath);
const page = chrome.page;

async function evaluate(expression) {
  const r = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}

async function waitFor(expression, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await evaluate(`Boolean(${expression})`)) return;
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${expression}`);
}

async function open(url, { width = 420, height = 900, mobile = true } = {}) {
  await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile });
  await page('Page.navigate', { url: 'about:blank' });
  await page('Page.navigate', { url });
  await waitFor('document.querySelector("main h1")');
}

/** Screenshot the whole page, or from the top of `from` to the bottom of `to` (CSS selectors). */
async function shot(name, from, to) {
  // From the top, so the sticky navigation stays in its place in the image.
  await evaluate('scrollTo(0, 0); document.fonts.ready.then(() => true)');
  const { cssContentSize } = await page('Page.getLayoutMetrics');
  let clip = { x: 0, y: 0, width: cssContentSize.width, height: cssContentSize.height, scale: 1 };
  if (from) {
    const [top, bottom] = await evaluate(
      `[document.querySelector(${JSON.stringify(from)}).getBoundingClientRect().top + scrollY - 12, document.querySelector(${JSON.stringify(to ?? from)}).getBoundingClientRect().bottom + scrollY + 12]`,
    );
    clip = { ...clip, y: Math.max(0, top), height: bottom - Math.max(0, top) };
  }
  const { data } = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  const path = join(outDir, name);
  writeFileSync(path, Buffer.from(data, 'base64'));
  console.log(`wrote ${path}`);
}

const clickButton = (label) => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes(${JSON.stringify(label)})); if (!b) throw new Error('no button ' + ${JSON.stringify(label)}); b.click(); return true; })()`);
const overflow = () => evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');

// Block the model files for the page and for every worker it starts (the
// classifier downloads from its worker), as if the network dropped.
const BLOCKED = { urls: ['*/models/*'] };
chrome.on('Target.attachedToTarget', (params) => {
  const session = params.sessionId;
  void (async () => {
    await chrome.send('Network.enable', {}, session);
    await chrome.send('Network.setBlockedURLs', BLOCKED, session);
    await chrome.send('Runtime.runIfWaitingForDebugger', {}, session);
  })().catch(() => {});
});
await page('Network.enable');
await page('Network.setBlockedURLs', BLOCKED);
await page('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });

try {
  // 1. Offline model: rules-only result with the explanation.
  await open(`${base}#/check`);
  await evaluate('localStorage.setItem("second-look.settings.v1", JSON.stringify({ lang: "en", textSize: "normal", highContrast: false, country: "US" })); true');
  await open(`${base}#/check`);
  await clickButton('Try a sample');
  await clickButton('E-ZPass');
  await waitFor('document.querySelector(".model-line")?.textContent.includes("could not be downloaded") || document.querySelector(".model-line")?.textContent.includes("not available")', 30000);
  console.log('model line:', await evaluate('document.querySelector(".model-line").textContent'));
  console.log('caution:', await evaluate('document.querySelector(".caution")?.textContent ?? "(none)"'));
  await evaluate('document.querySelector(".info-tip").open = true; true');
  await shot('check-mobile-offline-rules-only.png', '.result', '.result > .card:nth-of-type(2)');

  // Keyboard focus after "Practice this" moves to the Practice heading.
  await clickButton('Practice this');
  await waitFor('document.activeElement?.tagName === "H1"');
  console.log('focus after Practice this:', await evaluate('document.activeElement.tagName + " " + document.activeElement.textContent'));

  // 2. Receive screen for a family link with two drills.
  const enc = encodeDrills([BANK.en[0], BANK.en[3]]);
  if (!enc.ok) throw new Error(enc.reason);
  await open(`${base}#/drill?d=${enc.encoded}`);
  console.log('receive h1:', await evaluate('document.querySelector("main h1").textContent'));
  await shot('family-receive-mobile.png');
  await clickButton('Open the drill');
  await waitFor('document.querySelector(".drill-meta")');
  console.log('practice badge:', await evaluate('document.querySelector(".drill-meta").textContent'));

  // 3. Send panel on the Practice screen.
  await clickButton('Send this drill to family');
  await waitFor('document.querySelector(".share-link")');
  console.log('share link length:', await evaluate('document.querySelector(".share-link").value.length'));
  await shot('family-send-mobile.png', '.drill', '.share-card');

  // Reflow at 320 CSS px with the largest text size.
  for (const textSize of ['normal', 'xlarge']) {
    await evaluate(`localStorage.setItem("second-look.settings.v1", JSON.stringify({ lang: "en", textSize: "${textSize}", highContrast: false, country: "US" })); true`);
    for (const route of ['check', 'practice', 'about']) {
      await open(`${base}#/${route}`, { width: 320, height: 800 });
      if (route === 'check') {
        await clickButton('Try a sample');
        await clickButton('E-ZPass');
        await waitFor('document.querySelector(".result")');
      }
      if (route === 'practice') {
        await evaluate('document.querySelector("button.word").click(); true');
      }
      console.log(`overflow 320px ${textSize} ${route}:`, await overflow());
      if (process.env.SHOW_OVERFLOW) {
        const wide = await evaluate(
          '[...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).slice(0, 8).map((el) => el.tagName + "." + el.className + " " + Math.round(el.getBoundingClientRect().right))',
        );
        console.log('  ', wide.join(' | '));
      }
    }
  }
} finally {
  await chrome.close();
}
