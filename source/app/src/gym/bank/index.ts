import { isLang, isTacticId, type Lang } from '../../engine/taxonomy.ts';
import type { Drill } from '../types.ts';
import en from './en.json' with { type: 'json' };
import es from './es.json' with { type: 'json' };
import ko from './ko.json' with { type: 'json' };

/** Throw if a drill violates the bank format; returns the drill typed. */
export function validateDrill(raw: unknown): Drill {
  const d = raw as Drill;
  const fail = (msg: string): never => {
    throw new Error(`Invalid drill ${d?.id ?? '?'}: ${msg}`);
  };
  if (typeof d?.id !== 'string' || d.id.length === 0) fail('missing id');
  if (!isLang(d.lang)) fail('bad lang');
  if (typeof d.text !== 'string' || d.text.length === 0) fail('empty text');
  if (typeof d.isScam !== 'boolean') fail('isScam must be boolean');
  if (d.source !== 'bank' && d.source !== 'from_message' && d.source !== 'shared') fail('bad source');
  if (d.difficulty !== 1 && d.difficulty !== 2 && d.difficulty !== 3) fail('difficulty must be 1-3');
  if (!Array.isArray(d.spans)) fail('spans must be an array');
  if (d.isScam && d.spans.length === 0) fail('scam drill without spans');
  if (!d.isScam && d.spans.length > 0) fail('legit drill with spans');
  for (const s of d.spans) {
    if (!isTacticId(s.tactic)) fail(`unknown tactic ${String(s.tactic)}`);
    if (!Number.isInteger(s.start) || !Number.isInteger(s.end) || s.start < 0 || s.end > d.text.length || s.start >= s.end) {
      fail(`span ${s.start}-${s.end} out of range`);
    }
    const covered = d.text.slice(s.start, s.end);
    if (covered.trim() !== covered) fail(`span "${covered}" has surrounding whitespace`);
  }
  return d;
}

const load = (list: unknown[]): Drill[] => list.map(validateDrill);

/** Fixed drill bank per language, validated at load. */
export const BANK: Record<Lang, readonly Drill[]> = {
  en: load(en),
  ko: load(ko),
  es: load(es),
};

export const ALL_DRILLS: readonly Drill[] = [...BANK.en, ...BANK.ko, ...BANK.es];
