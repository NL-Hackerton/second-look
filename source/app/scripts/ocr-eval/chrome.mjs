// Minimal headless Chrome driver over the DevTools protocol (Node's built-in
// WebSocket, no npm packages, no browser download). Uses a Chrome or Chromium
// that is already installed: $CHROME_PATH, Google Chrome, or a Playwright cache.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  const pw = join(homedir(), 'Library', 'Caches', 'ms-playwright');
  if (existsSync(pw)) {
    for (const dir of readdirSync(pw).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
      candidates.push(join(pw, dir, 'chrome-mac-arm64', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'));
      candidates.push(join(pw, dir, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'));
    }
  }
  return candidates.find((p) => p && existsSync(p)) ?? null;
}

/**
 * Launch headless Chrome and return a page that can render HTML to PNG.
 * `profileDir` keeps the browser profile (and its caches) between runs;
 * without it a temporary profile is used and removed on close.
 */
export async function launch(executable, { profileDir } = {}) {
  const profile = profileDir ?? mkdtempSync(join(tmpdir(), 'ocr-eval-chrome-'));
  rmSync(join(profile, 'DevToolsActivePort'), { force: true });
  const proc = spawn(
    executable,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--mute-audio',
      '--hide-scrollbars',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.method) for (const listener of listeners.get(msg.method) ?? []) listener(msg.params, msg.sessionId);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => send(method, params, sessionId);
  await page('Page.enable');

  return {
    /** Send a DevTools command to the page target. */
    page,
    /** Send a DevTools command to any session (for example an auto-attached worker). */
    send,
    /** Listen to a DevTools event: `listener(params, sessionId)`. */
    on(method, listener) {
      listeners.set(method, [...(listeners.get(method) ?? []), listener]);
    },
    /** Render an HTML document at a phone viewport and return PNG bytes. */
    async screenshot(html, { width, height, scale }) {
      await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: true });
      const frameId = (await page('Page.getFrameTree')).frameTree.frame.id;
      await page('Page.setDocumentContent', { frameId, html });
      await page('Runtime.evaluate', { expression: 'document.fonts.ready.then(() => true)', awaitPromise: true });
      const { data } = await page('Page.captureScreenshot', { format: 'png' });
      return Buffer.from(data, 'base64');
    },
    version: () => send('Browser.getVersion'),
    async close() {
      try {
        await send('Browser.close');
      } catch {
        proc.kill();
      }
      ws.close();
      await sleep(200);
      if (!profileDir) rmSync(profile, { recursive: true, force: true });
    },
  };
}
