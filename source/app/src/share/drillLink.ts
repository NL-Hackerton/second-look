// Default import: lz-string is CommonJS, and plain Node (used by scripts) has no named exports for it.
import LZString from 'lz-string';
import { analyze, type EvidenceSpan } from '../engine/index.ts';
import { isLang, isTacticId, type Lang, type TacticId } from '../engine/taxonomy.ts';
import { defang, hashText, validateDrill, type Difficulty, type Drill, type DrillSpan } from '../gym/index.ts';

/**
 * Family share links. A link carries one or more practice drills (never the
 * original message: drills from a checked message are already defanged) in
 * the URL fragment, `#/drill?d=<lz-string>`. The fragment is not sent to any
 * server. Everything received is treated as hostile: size limits are checked
 * before and after decompression, the schema is strict, text is sanitized,
 * and the drill is defanged again on this device before it is shown.
 */

export const SHARE_VERSION = 1;
/** Longest accepted `d=` value; longer links are refused unread. */
export const MAX_ENCODED_LENGTH = 8000;
/** Longest accepted JSON after decompression. */
export const MAX_JSON_LENGTH = 16000;
export const MAX_DRILLS = 5;
export const MAX_TEXT_LENGTH = 2000;
export const MAX_SPANS = 24;

/** Wire format: short keys keep links small. */
interface WireDrill {
  /** Language. */
  l: Lang;
  /** Drill text (defanged). */
  t: string;
  /** Spans as [start, end, tactic]. */
  s: [number, number, TacticId][];
  /** 1 = scam, 0 = legitimate. */
  k: 0 | 1;
  /** Difficulty 1-3. */
  f: Difficulty;
}

interface WirePayload {
  v: typeof SHARE_VERSION;
  d: WireDrill[];
}

export type EncodeResult = { ok: true; encoded: string } | { ok: false; reason: 'empty' | 'too_long' };
export type DecodeResult = { ok: true; drills: Drill[] } | { ok: false; reason: 'missing' | 'too_long' | 'malformed' };

const PATH = '#/drill?d=';
const WIRE_DRILL_KEYS: readonly string[] = ['l', 't', 's', 'k', 'f'];

function toWire(d: Drill): WireDrill {
  const text = sanitizeText(d.text).slice(0, MAX_TEXT_LENGTH);
  const spans = d.isScam ? d.spans.filter((s) => s.end <= text.length).slice(0, MAX_SPANS) : [];
  return { l: d.lang, t: text, s: spans.map((s) => [s.start, s.end, s.tactic]), k: d.isScam && spans.length > 0 ? 1 : 0, f: d.difficulty };
}

/** Pack drills (at most `MAX_DRILLS`) into the `d=` value of a share link. */
export function encodeDrills(drills: readonly Drill[]): EncodeResult {
  if (drills.length === 0) return { ok: false, reason: 'empty' };
  const payload: WirePayload = { v: SHARE_VERSION, d: drills.slice(0, MAX_DRILLS).map(toWire) };
  const encoded = LZString.compressToEncodedURIComponent(JSON.stringify(payload));
  return encoded.length > MAX_ENCODED_LENGTH ? { ok: false, reason: 'too_long' } : { ok: true, encoded };
}

/** Full share URL for the current page (origin and path, no other state). */
export function shareUrl(encoded: string, base: string): string {
  return `${base.replace(/#.*$/, '')}${PATH}${encoded}`;
}

/**
 * The raw `d=` value from a location hash such as `#/drill?d=...`.
 * Read by hand: URLSearchParams would turn the `+` of the lz-string
 * alphabet into spaces.
 */
export function payloadFromHash(hash: string): string | null {
  const m = /^#\/?drill\?(?:.*&)?d=([^&]*)/.exec(hash);
  return m ? m[1] : null;
}

/**
 * Replace characters that could hide or reorder text (bidirectional
 * overrides, zero-width marks), control characters and lone surrogates.
 * Every replacement is one UTF-16 unit, so span offsets stay valid.
 */
export function sanitizeText(text: string): string {
  return text
    // oxlint-disable-next-line no-control-regex -- control characters are exactly what is removed
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b\u200c\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/gu, ' ')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd');
}

const isPlainObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x) && Object.getPrototypeOf(x) === Object.prototype;
const isIndex = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

/** Validate one wire drill; returns null when anything is off. */
function readWireDrill(raw: unknown): WireDrill | null {
  if (!isPlainObject(raw) || !Object.keys(raw).every((key) => WIRE_DRILL_KEYS.includes(key))) return null;
  const { l, t, s, k, f } = raw;
  if (!isLang(l)) return null;
  if (typeof t !== 'string' || t.length === 0 || t.length > MAX_TEXT_LENGTH || t.trim().length === 0) return null;
  if (k !== 0 && k !== 1) return null;
  if (f !== 1 && f !== 2 && f !== 3) return null;
  if (!Array.isArray(s) || s.length > MAX_SPANS) return null;
  const spans: [number, number, TacticId][] = [];
  for (const span of s) {
    if (!Array.isArray(span) || span.length !== 3) return null;
    const [start, end, tactic] = span as unknown[];
    if (!isIndex(start) || !isIndex(end) || start >= end || end > t.length || !isTacticId(tactic)) return null;
    spans.push([start, end, tactic]);
  }
  if ((k === 1) !== spans.length > 0) return null;
  return { l, t, s: spans, k, f };
}

/** Shrink a span so it neither starts nor ends on whitespace; null if nothing is left. */
function trimSpan(text: string, span: DrillSpan): DrillSpan | null {
  let { start, end } = span;
  while (start < end && /\s/u.test(text[start])) start++;
  while (end > start && /\s/u.test(text[end - 1])) end--;
  return end > start ? { start, end, tactic: span.tactic } : null;
}

/** Turn a validated wire drill into a drill, sanitized and defanged on this device. */
function toDrill(w: WireDrill): Drill {
  const text = sanitizeText(w.t);
  const analysis = analyze(text, w.l);
  const spans: EvidenceSpan[] = w.s.map(([start, end, tactic]) => ({ start, end, tactic, source: 'rule', weight: 1, text: text.slice(start, end) }));
  // Defang again: a hand-made link could carry a real address or number.
  const { drill } = defang(text, { ...analysis, spans });
  const remapped = w.k === 1 ? drill.spans.map((sp) => trimSpan(drill.text, sp)).filter((sp): sp is DrillSpan => sp !== null) : [];
  return validateDrill({
    id: `shared-${hashText(drill.text).toString(36)}`,
    lang: w.l,
    text: drill.text,
    spans: remapped,
    isScam: w.k === 1,
    source: 'shared',
    difficulty: w.f,
  });
}

/** Decode and validate the `d=` value of a share link. Never throws. */
export function decodeDrills(encoded: string | null): DecodeResult {
  if (!encoded) return { ok: false, reason: 'missing' };
  if (encoded.length > MAX_ENCODED_LENGTH) return { ok: false, reason: 'too_long' };
  if (!/^[A-Za-z0-9+\-$]+$/.test(encoded)) return { ok: false, reason: 'malformed' };
  let json: string | null;
  try {
    json = LZString.decompressFromEncodedURIComponent(encoded);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!json) return { ok: false, reason: 'malformed' };
  if (json.length > MAX_JSON_LENGTH) return { ok: false, reason: 'too_long' };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!isPlainObject(raw) || !Object.keys(raw).every((key) => key === 'v' || key === 'd') || raw.v !== SHARE_VERSION) return { ok: false, reason: 'malformed' };
  if (!Array.isArray(raw.d) || raw.d.length === 0 || raw.d.length > MAX_DRILLS) return { ok: false, reason: 'malformed' };
  const drills: Drill[] = [];
  for (const item of raw.d) {
    const w = readWireDrill(item);
    if (!w) return { ok: false, reason: 'malformed' };
    try {
      drills.push(toDrill(w));
    } catch {
      return { ok: false, reason: 'malformed' };
    }
  }
  return { ok: true, drills };
}
