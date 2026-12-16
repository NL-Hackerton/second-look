import { analyze, type AnalysisResult } from '../engine/analyze.ts';
import { extractEmails, type LinkInfo } from '../engine/links.ts';
import type { Lang } from '../engine/taxonomy.ts';
import { parse as parseDomain } from 'tldts';
import type { Difficulty, Drill, DrillSpan } from './types.ts';

/**
 * Turns a real message into a safe practice drill: every link points to a
 * reserved, non-resolvable `.invalid` name (RFC 2606) that keeps the
 * deceptive look, phone and account numbers are masked, personal names are
 * replaced, and amounts are changed slightly. Tactic spans are remapped to
 * the new text so the drill can be graded.
 */

export type ReplacementKind = 'url' | 'email' | 'phone' | 'number' | 'amount' | 'name';

export interface DefangResult {
  drill: Drill;
  /** How many items of each kind were replaced; never the originals. */
  replaced: Record<ReplacementKind, number>;
}

export interface DefangOptions {
  /** Seed for deterministic replacements; defaults to a hash of the text. */
  seed?: number;
}

interface Edit {
  start: number;
  end: number;
  replacement: string;
  kind: ReplacementKind;
}

/** FNV-1a 32-bit hash over UTF-16 code units. */
export function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 PRNG: small, fast, deterministic. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLACEHOLDER_SUFFIX = 'example.invalid';
const PATH_KEEP = /^(?:log-?in|sign-?in|verify|verification|account|update|secure|security|wallet|confirm|unlock|billing|pay|payment|track|tracking|refund|redeliver|reschedule|validar|verificar|acceso|cuenta|pago|seguridad|addr|address)$/i;

function placeholderUrl(link: LinkInfo, rand: () => number): string {
  const scheme = /^[a-z][a-z0-9+.-]*:\/\//i.exec(link.url)?.[0] ?? '';
  let host: string;
  if (link.flags.includes('ip_host')) {
    // TEST-NET-1 (RFC 5737) keeps the "bare number address" lesson.
    host = `192.0.2.${1 + Math.floor(rand() * 254)}`;
  } else if (link.flags.includes('url_shortener')) {
    host = `short-link.${PLACEHOLDER_SUFFIX}`;
  } else if (link.domain.endsWith('.invalid')) {
    host = link.domain;
  } else {
    const suffix = parseDomain(link.domain).publicSuffix;
    const base = suffix && link.domain.endsWith(`.${suffix}`) ? link.domain.slice(0, -(suffix.length + 1)) : link.domain;
    host = `${base || 'link'}.${PLACEHOLDER_SUFFIX}`;
  }
  // Keep one recognizable path word (login, verify, track) but drop
  // identifiers, queries and fragments that could tie back to the recipient.
  const rawPath = link.url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^[^/?#]*/, '');
  const firstSegment = rawPath.split(/[/?#]/).find((s) => s.length > 0) ?? '';
  let path = '';
  if (link.flags.includes('apk_download')) path = '/app.apk';
  else if (PATH_KEEP.test(firstSegment)) path = `/${firstSegment}`;
  else if (link.flags.includes('url_shortener')) path = `/${Math.floor(rand() * 36 ** 4).toString(36).padStart(4, '0')}`;
  return `${scheme}${host}${path}`;
}

/**
 * Keep the leading prefix that carries the lesson (country code and first
 * group, such as 070, 800 or 1588) and zero the rest except two random
 * trailing digits, preserving separators.
 */
function maskPhone(raw: string, rand: () => number): string {
  const firstGroup = /^\+?\s?\(?\d+\)?/.exec(raw)?.[0] ?? '';
  let keep = firstGroup.replace(/\D/g, '').length;
  if (raw.trim().startsWith('+') || keep <= 1) {
    // After a country code or NANP trunk "1", also keep the next group
    // (area code or prefix such as 800 or 876).
    const second = /^\+?\s?\(?\d+\)?[\s.-]?\(?\d+/.exec(raw)?.[0] ?? firstGroup;
    keep = second.replace(/\D/g, '').length;
  }
  const total = raw.replace(/\D/g, '').length;
  let seen = 0;
  let out = '';
  for (const ch of raw) {
    if (!/\d/.test(ch)) {
      out += ch;
      continue;
    }
    seen++;
    if (seen <= keep && total - keep >= 4) out += ch;
    else if (seen > total - 2) out += String(Math.floor(rand() * 10));
    else out += '0';
  }
  return out;
}

/** Replace every digit with a random one, keeping length and separators. */
function scrambleDigits(raw: string, rand: () => number): string {
  let out = '';
  let first = true;
  for (const ch of raw) {
    if (/\d/.test(ch)) {
      out += String(first ? 1 + Math.floor(rand() * 9) : Math.floor(rand() * 10));
      first = false;
    } else out += ch;
  }
  return out;
}

/** Change an amount by 5-15% up or down, keeping its number format. */
function alterAmount(raw: string, rand: () => number): string {
  const m = /\d[\d.,\s]*\d|\d/.exec(raw);
  if (!m) return raw;
  const num = m[0].replace(/\s/g, '');
  const lastSep = Math.max(num.lastIndexOf('.'), num.lastIndexOf(','));
  const sepCount = (num.match(/[.,]/g) ?? []).length;
  let decimals = 0;
  let decimalSep = '';
  let groupSep = '';
  if (lastSep >= 0) {
    const tail = num.length - lastSep - 1;
    const sep = num[lastSep];
    const otherSep = sep === '.' ? ',' : '.';
    if (tail !== 3 || (sepCount === 1 && num.includes(otherSep))) {
      decimals = tail;
      decimalSep = sep;
      groupSep = num.slice(0, lastSep).includes(otherSep) ? otherSep : '';
    } else {
      groupSep = sep;
    }
  }
  const intPart = (decimalSep ? num.slice(0, lastSep) : num).replace(/[.,]/g, '');
  const fracPart = decimalSep ? num.slice(lastSep + 1) : '';
  const value = Number(`${intPart}.${fracPart || '0'}`);
  const factor = rand() < 0.5 ? 0.85 + rand() * 0.1 : 1.05 + rand() * 0.1;
  let altered = value * factor;
  // Round to the same order of magnitude as the original's trailing zeros.
  const zeros = decimals === 0 ? (/0+$/.exec(intPart)?.[0].length ?? 0) : 0;
  const unit = 10 ** Math.min(zeros, Math.max(0, intPart.length - 2));
  altered = decimals > 0 ? altered : Math.max(unit, Math.round(altered / unit) * unit);
  if (altered === value) altered += decimals > 0 ? 10 ** -decimals : unit;
  const [i, f = ''] = altered.toFixed(decimals).split('.');
  const grouped = groupSep ? i.replace(/\B(?=(\d{3})+(?!\d))/g, groupSep) : i;
  const formatted = decimals > 0 ? `${grouped}${decimalSep}${f}` : grouped;
  return raw.slice(0, m.index) + formatted + raw.slice(m.index + m[0].length);
}

const AMOUNT_PATTERNS: Record<Lang, RegExp> = {
  en: /(?:[$£€]\s?\d[\d,]*(?:\.\d{1,2})?|\d[\d,]*(?:\.\d{1,2})?\s?(?:usd|dollars))/giu,
  ko: /\d[\d,]*(?:\.\d+)?\s?(?:만\s?)?원/gu,
  es: /(?:[$€]\s?\d[\d.,]*\d|\d[\d.,]*\s?(?:€|euros?|pesos|mxn|usd))/giu,
};

/** Runs of at least 6 digits (account, card, tracking or unparsed phone numbers). */
const LONG_NUMBER = /\d(?:[\d\s.-]?\d){5,}/gu;

const NAME_PATTERNS: Record<Lang, { re: RegExp; replacement: string; exclude: readonly string[] }> = {
  en: {
    re: /(?<=(?:Dear|Hi|Hello|Hey|Mr\.?|Mrs\.?|Ms\.?|Dr\.?|Officer|Agent|Detective|Sergeant|Deputy|attn:?) )[A-Z][a-z]+(?: [A-Z][a-z]+| [A-Z]\.)?/gu,
    replacement: 'Alex Morgan',
    exclude: ['Mom', 'Dad', 'Mum', 'Grandma', 'Grandpa', 'Granny', 'Nana', 'Sir', 'Madam', 'Customer', 'There', 'Team', 'Friend', 'Dear', 'Valued', 'User', 'Member', 'Honey', 'Sweetheart'],
  },
  es: {
    re: /(?<=(?:Estimad[oa]|Querid[oa]|Hola|Sr\.?|Sra\.?|Don|Doña|Señor|Señora|agente|oficial|licenciad[oa]) )[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?: [A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?/gu,
    replacement: 'Ana López',
    exclude: ['Mamá', 'Papá', 'Mami', 'Papi', 'Abuela', 'Abuelo', 'Cliente', 'Usuario', 'Amigo', 'Amiga', 'Señor', 'Señora'],
  },
  ko: {
    re: /(?<![가-힣])[김이박최정강조윤장임한오서신권황안송류전홍고문양손배백허유남심노하곽성차주우구민진나지엄채원천방공현함변염여추도소석선설마길연위표명기반왕금옥육인맹제모탁국어은편용][가-힣]{1,2}(?=님|씨|\s(?:수사관|검사|팀장|과장|대리|주임|계장|형사|조사관))/gu,
    replacement: '홍길동',
    exclude: ['고객', '이용', '회원', '부모', '어머', '선생', '조사', '주민', '이모', '고모', '사모', '형수', '제수', '손님', '원장'],
  },
};

function collectEdits(text: string, analysis: AnalysisResult, rand: () => number): Edit[] {
  const candidates: Edit[] = [];
  for (const link of analysis.links) {
    candidates.push({ start: link.start, end: link.end, replacement: placeholderUrl(link, rand), kind: 'url' });
  }
  for (const email of extractEmails(text)) {
    const domain = email.value.split('@')[1] ?? '';
    const base = domain.split('.')[0] || 'mail';
    candidates.push({ start: email.start, end: email.end, replacement: `contact@${base}.${PLACEHOLDER_SUFFIX}`, kind: 'email' });
  }
  for (const phone of analysis.phones) {
    candidates.push({ start: phone.start, end: phone.end, replacement: maskPhone(phone.raw, rand), kind: 'phone' });
  }
  const amountRe = new RegExp(AMOUNT_PATTERNS[analysis.lang].source, AMOUNT_PATTERNS[analysis.lang].flags);
  for (const m of text.matchAll(amountRe)) {
    candidates.push({ start: m.index, end: m.index + m[0].length, replacement: alterAmount(m[0], rand), kind: 'amount' });
  }
  for (const m of text.matchAll(LONG_NUMBER)) {
    candidates.push({ start: m.index, end: m.index + m[0].length, replacement: scrambleDigits(m[0], rand), kind: 'number' });
  }
  const names = NAME_PATTERNS[analysis.lang];
  for (const m of text.matchAll(names.re)) {
    const first = m[0].split(' ')[0];
    if (names.exclude.includes(first) || names.exclude.includes(m[0])) continue;
    candidates.push({ start: m.index, end: m.index + m[0].length, replacement: names.replacement, kind: 'name' });
  }
  // Candidates are pushed in priority order (url > email > phone > amount >
  // number > name); keep the first of any overlapping pair.
  const accepted: Edit[] = [];
  for (const c of candidates) {
    if (accepted.some((a) => c.start < a.end && c.end > a.start)) continue;
    accepted.push(c);
  }
  return accepted.sort((a, b) => a.start - b.start);
}

/**
 * Map an offset in the original text to the edited text. Offsets inside a
 * replaced region snap to the region's new start (for span starts) or new
 * end (for span ends).
 */
function mapOffset(pos: number, edits: readonly Edit[], side: 'start' | 'end'): number {
  let delta = 0;
  for (const e of edits) {
    if (e.end <= pos) {
      // An end offset exactly at a replacement's end lands after the replacement.
      delta += e.replacement.length - (e.end - e.start);
      continue;
    }
    if (e.start < pos) {
      // pos is strictly inside the replaced region.
      return side === 'start' ? e.start + delta : e.start + delta + e.replacement.length;
    }
    break;
  }
  return pos + delta;
}

function difficultyOf(analysis: AnalysisResult): Difficulty {
  if (analysis.risk === 'high' && analysis.tactics.length >= 3) return 1;
  if (analysis.risk !== 'low' && analysis.tactics.length >= 2) return 2;
  return 3;
}

/** Convert a real message into a defanged practice drill. */
export function defang(text: string, analysis: AnalysisResult = analyze(text), options: DefangOptions = {}): DefangResult {
  const rand = seededRandom(options.seed ?? hashText(text));
  const edits = collectEdits(text, analysis, rand);

  let out = '';
  let cursor = 0;
  for (const e of edits) {
    out += text.slice(cursor, e.start) + e.replacement;
    cursor = e.end;
  }
  out += text.slice(cursor);

  const spans: DrillSpan[] = [];
  for (const s of analysis.spans) {
    const start = mapOffset(s.start, edits, 'start');
    const end = mapOffset(s.end, edits, 'end');
    if (end > start) spans.push({ start, end, tactic: s.tactic });
  }
  spans.sort((a, b) => a.start - b.start || a.end - b.end);

  const replaced: Record<ReplacementKind, number> = { url: 0, email: 0, phone: 0, number: 0, amount: 0, name: 0 };
  for (const e of edits) replaced[e.kind]++;

  const isScam = analysis.risk !== 'low';
  return {
    drill: {
      id: `msg-${hashText(out).toString(36)}`,
      lang: analysis.lang,
      text: out,
      spans: isScam ? spans : [],
      isScam,
      source: 'from_message',
      difficulty: difficultyOf(analysis),
    },
    replaced,
  };
}
