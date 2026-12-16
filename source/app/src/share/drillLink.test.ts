import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import { analyze } from '../engine/index.ts';
import { SAMPLE_MESSAGES } from '../engine/samples.ts';
import { BANK, defang, type Drill } from '../gym/index.ts';
import { decodeDrills, encodeDrills, MAX_DRILLS, MAX_ENCODED_LENGTH, MAX_SPANS, MAX_TEXT_LENGTH, payloadFromHash, sanitizeText, shareUrl } from './drillLink.ts';

/** Encode an arbitrary object the way a hostile sender would. */
const { compressToEncodedURIComponent } = LZString;
const forge = (payload: unknown) => compressToEncodedURIComponent(JSON.stringify(payload));
const validWire = { l: 'en', t: 'Buy gift cards now and read me the codes.', s: [[0, 3, 'payment_request']], k: 1, f: 1 };

function roundTrip(drills: Drill[]): Drill[] {
  const enc = encodeDrills(drills);
  if (!enc.ok) throw new Error(enc.reason);
  const url = shareUrl(enc.encoded, 'https://example.org/second-look/#/practice');
  const dec = decodeDrills(payloadFromHash(new URL(url).hash));
  if (!dec.ok) throw new Error(dec.reason);
  return dec.drills;
}

describe('family share links: round trip', () => {
  it('carries bank drills in every language (re-defanged on receipt, so amounts may shift)', () => {
    for (const lang of ['en', 'ko', 'es'] as const) {
      const drills = BANK[lang].slice(0, 3);
      const out = roundTrip(drills);
      expect(out).toHaveLength(3);
      out.forEach((d, i) => {
        expect(d.spans.map((s) => s.tactic)).toEqual(drills[i].spans.map((s) => s.tactic));
        for (const s of d.spans) expect(d.text.slice(s.start, s.end).trim()).toBe(d.text.slice(s.start, s.end));
        expect(d.isScam).toBe(drills[i].isScam);
        expect(d.lang).toBe(lang);
        expect(d.source).toBe('shared');
      });
    }
  });

  it('carries a drill made from a checked message, still defanged and gradable', () => {
    const sample = SAMPLE_MESSAGES.find((s) => s.id === 'en-toll')!;
    const { drill } = defang(sample.text, analyze(sample.text));
    const [out] = roundTrip([drill]);
    expect(out.text).not.toContain('ezpass-tollservice.example.invalid/pay'.replace('.example.invalid', ''));
    expect(out.isScam).toBe(true);
    expect(out.spans.length).toBeGreaterThan(0);
    for (const s of out.spans) expect(out.text.slice(s.start, s.end).trim()).toBe(out.text.slice(s.start, s.end));
  });

  it('builds the link from origin and path only, with the payload in the fragment', () => {
    const enc = encodeDrills([BANK.en[0]]);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const url = new URL(shareUrl(enc.encoded, 'https://example.org/app/?x=1#/check'));
    expect(url.search).toBe('?x=1');
    expect(url.hash.startsWith('#/drill?d=')).toBe(true);
  });

  it('keeps "+" characters (URLSearchParams would turn them into spaces)', () => {
    expect(payloadFromHash('#/drill?d=ab+c$-1')).toBe('ab+c$-1');
    expect(payloadFromHash('#/practice')).toBeNull();
  });

  it('refuses to build a link that would be too long', () => {
    const long: Drill = { ...BANK.en[0], text: Array.from({ length: MAX_TEXT_LENGTH }, (_, i) => String.fromCharCode(0x4e00 + ((i * 7919) % 20000))).join(''), spans: [], isScam: false };
    const many = Array.from({ length: MAX_DRILLS }, (_, i) => ({ ...long, text: long.text.slice(i) + long.text.slice(0, i) }));
    expect(encodeDrills(many)).toEqual({ ok: false, reason: 'too_long' });
    expect(encodeDrills([])).toEqual({ ok: false, reason: 'empty' });
  });
});

describe('family share links: hostile payloads', () => {
  it('accepts the minimal valid forged payload (control case)', () => {
    expect(decodeDrills(forge({ v: 1, d: [validWire] })).ok).toBe(true);
  });

  const rejected: [string, string | null][] = [
    ['empty', ''],
    ['null', null],
    ['not lz-string', 'not-a-payload'],
    ['characters outside the alphabet', 'abc<script>'],
    ['not JSON', compressToEncodedURIComponent('{v:1,')],
    ['JSON array', forge([validWire])],
    ['wrong version', forge({ v: 2, d: [validWire] })],
    ['missing version', forge({ d: [validWire] })],
    ['extra top-level key', forge({ v: 1, d: [validWire], x: 1 })],
    ['__proto__ key', compressToEncodedURIComponent(`{"v":1,"d":[${JSON.stringify(validWire)}],"__proto__":{"polluted":1}}`)],
    ['no drills', forge({ v: 1, d: [] })],
    ['too many drills', forge({ v: 1, d: Array(MAX_DRILLS + 1).fill(validWire) })],
    ['drill is a string', forge({ v: 1, d: ['hello'] })],
    ['extra drill key', forge({ v: 1, d: [{ ...validWire, html: '<b>x</b>' }] })],
    ['unknown language', forge({ v: 1, d: [{ ...validWire, l: 'fr' }] })],
    ['empty text', forge({ v: 1, d: [{ ...validWire, t: '', s: [], k: 0 }] })],
    ['whitespace text', forge({ v: 1, d: [{ ...validWire, t: '   ', s: [], k: 0 }] })],
    ['text too long', forge({ v: 1, d: [{ ...validWire, t: 'a'.repeat(MAX_TEXT_LENGTH + 1) }] })],
    ['text not a string', forge({ v: 1, d: [{ ...validWire, t: 42 }] })],
    ['bad difficulty', forge({ v: 1, d: [{ ...validWire, f: 9 }] })],
    ['isScam as boolean', forge({ v: 1, d: [{ ...validWire, k: true }] })],
    ['span past the end', forge({ v: 1, d: [{ ...validWire, s: [[0, 500, 'urgency']] }] })],
    ['negative span', forge({ v: 1, d: [{ ...validWire, s: [[-1, 3, 'urgency']] }] })],
    ['reversed span', forge({ v: 1, d: [{ ...validWire, s: [[5, 2, 'urgency']] }] })],
    ['fractional span', forge({ v: 1, d: [{ ...validWire, s: [[0.5, 3, 'urgency']] }] })],
    ['unknown tactic', forge({ v: 1, d: [{ ...validWire, s: [[0, 3, 'mind_control']] }] })],
    ['span as object', forge({ v: 1, d: [{ ...validWire, s: [{ start: 0, end: 3, tactic: 'urgency' }] }] })],
    ['too many spans', forge({ v: 1, d: [{ ...validWire, s: Array(MAX_SPANS + 1).fill([0, 3, 'urgency']) }] })],
    ['scam without spans', forge({ v: 1, d: [{ ...validWire, s: [] }] })],
    ['legitimate with spans', forge({ v: 1, d: [{ ...validWire, k: 0 }] })],
    ['span on whitespace only', forge({ v: 1, d: [{ ...validWire, t: 'Buy  now', s: [[3, 5, 'urgency']] }] })],
  ];
  for (const [name, encoded] of rejected) {
    it(`rejects ${name}`, () => {
      const r = decodeDrills(encoded);
      expect(r.ok).toBe(false);
    });
  }

  it('rejects an oversized link before decompressing it', () => {
    expect(decodeDrills('A'.repeat(MAX_ENCODED_LENGTH + 1))).toEqual({ ok: false, reason: 'too_long' });
  });

  it('rejects a payload that decompresses to more than the JSON limit', () => {
    // Highly repetitive text compresses far below the link limit.
    const bomb = forge({ v: 1, d: [{ ...validWire, t: 'x'.repeat(40000) }] });
    expect(bomb.length).toBeLessThanOrEqual(MAX_ENCODED_LENGTH);
    expect(decodeDrills(bomb)).toEqual({ ok: false, reason: 'too_long' });
  });

  it('defangs real-looking links and numbers again on receipt', () => {
    const t = 'Your account is locked. Log in at https://real-bank-login.com/verify or call +1 415 555 2671 now.';
    const at = t.indexOf('is locked');
    const r = decodeDrills(forge({ v: 1, d: [{ l: 'en', t, s: [[at, at + 9, 'urgency']], k: 1, f: 2 }] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [d] = r.drills;
    expect(d.text).not.toContain('real-bank-login.com/');
    expect(d.text).toContain('.invalid');
    expect(d.text).not.toContain('555 2671');
    expect(d.text.slice(d.spans[0].start, d.spans[0].end)).toBe('is locked');
  });

  it('replaces hidden and reordering characters without moving spans', () => {
    const t = 'Pay\u202e now\u200b with gift cards\u0007.';
    expect(sanitizeText(t)).toHaveLength(t.length);
    // oxlint-disable-next-line no-control-regex -- the test looks for the removed control character
    const hidden = new RegExp('[\\u202e\\u200b\\u0007]');
    expect(sanitizeText(t)).not.toMatch(hidden);
    expect(sanitizeText('a\ud800b')).toBe('a\ufffdb');
    expect(sanitizeText('ok 😀 fine')).toBe('ok 😀 fine');
    const start = t.indexOf('gift');
    const r = decodeDrills(forge({ v: 1, d: [{ l: 'en', t, s: [[start, start + 10, 'payment_request']], k: 1, f: 1 }] }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.drills[0].text).not.toMatch(hidden);
    expect(r.drills[0].text.slice(r.drills[0].spans[0].start, r.drills[0].spans[0].end)).toBe('gift cards');
  });

  it('treats markup as plain text', () => {
    const t = '<img src=x onerror=alert(1)> Send money via Zelle.';
    const r = decodeDrills(forge({ v: 1, d: [{ l: 'en', t, s: [[29, 39, 'payment_request']], k: 1, f: 1 }] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.drills[0].text).toContain('<img');
  });
});
