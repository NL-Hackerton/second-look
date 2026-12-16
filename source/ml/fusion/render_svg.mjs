#!/usr/bin/env node
// Render an SVG to PNG with the installed Chrome (headless), at 2x scale.
//   node ml/fusion/render_svg.mjs submission/images/architecture.svg submission/images/architecture.png
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(HERE, '.tools', 'package.json'));
const puppeteer = require('puppeteer-core');
const [input, output] = process.argv.slice(2).map((p) => path.resolve(p));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
await page.goto(pathToFileURL(input).href);
const { width, height } = await page.evaluate(() => {
  const svg = document.querySelector('svg');
  return { width: svg.width.baseVal.value, height: svg.height.baseVal.value };
});
await page.setViewport({ width: Math.ceil(width), height: Math.ceil(height), deviceScaleFactor: 2 });
await page.screenshot({ path: output, clip: { x: 0, y: 0, width, height } });
await browser.close();
console.log(`${output}: ${width * 2} x ${height * 2}`);
