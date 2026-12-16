import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TACTIC_IDS } from './engine/taxonomy.ts';

/** Custom properties declared directly in a CSS block whose selector matches exactly. */
function tokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`missing ${selector}`);
  const body = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2.x contrast ratio. */
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const base = tokens(css, ':root');
const themes = { default: base, high: { ...base, ...tokens(css, ":root[data-contrast='high']") } };

/** [foreground, background, minimum ratio]: 4.5 for text (AA), 3 for UI boundaries and underlines. */
function pairs(): [string, string, number][] {
  const list: [string, string, number][] = [];
  for (const bg of ['bg', 'surface', 'surface-2']) {
    for (const fg of ['text', 'muted', 'primary']) list.push([fg, bg, 4.5]);
    list.push(['border-strong', bg, 3], ['focus', bg, 3]);
  }
  list.push(['on-primary', 'primary', 4.5], ['on-primary', 'primary-hover', 4.5], ['surface', 'text', 4.5]);
  list.push(['badge-text', 'badge-bg', 4.5], ['badge-text', 'surface', 4.5]);
  for (const r of ['low', 'medium', 'high']) {
    list.push([`risk-${r}`, `risk-${r}-bg`, 4.5], ['text', `risk-${r}-bg`, 4.5], [`risk-${r}`, 'surface', 4.5], ['#ffffff', `risk-${r}`, 4.5]);
  }
  for (const t of [...TACTIC_IDS, 'unsure']) {
    list.push(['text', `t-${t}-bg`, 4.5], ['#ffffff', `t-${t}`, 4.5], [`t-${t}`, `t-${t}-bg`, 3]);
  }
  return list;
}

describe('color contrast (WCAG 2.2 AA)', () => {
  for (const [name, theme] of Object.entries(themes)) {
    it(`${name} theme meets the minimum ratios`, () => {
      const color = (token: string) => (token.startsWith('#') ? token : theme[token]);
      const failures = pairs()
        .map(([fg, bg, min]) => ({ fg, bg, min, ratio: contrast(color(fg), color(bg)) }))
        .filter((p) => !(p.ratio >= p.min))
        .map((p) => `${p.fg} on ${p.bg}: ${p.ratio.toFixed(2)} < ${p.min}`);
      expect(failures).toEqual([]);
    });
  }
});
