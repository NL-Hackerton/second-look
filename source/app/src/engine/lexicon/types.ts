import type { TacticId } from '../taxonomy.ts';

/**
 * One lexicon entry: a regular expression whose matches are evidence for a
 * tactic. `weight` (0..1) is the strength of a single match as evidence.
 * Patterns are compiled with the global flag by the engine; do not rely on
 * `lastIndex` state here.
 */
export interface LexiconPattern {
  tactic: TacticId;
  weight: number;
  pattern: RegExp;
}

export type Lexicon = readonly LexiconPattern[];

/**
 * A risk signal that is not one of the eight tactics: premium-rate pricing
 * fine print, a call-back or text-back instruction, opt-out footers,
 * deliberately broken-up words. Signals add evidence to the score but
 * produce no highlighted span; each `id` counts once per message.
 */
export interface Signal {
  id: string;
  weight: number;
  pattern: RegExp;
}

/**
 * Message formats that genuine senders use for routine notifications
 * (a card approval with amount and balance, "delivered"). When one matches
 * and the message has no link, the evidence is reduced.
 */
export type BenignFormats = readonly RegExp[];

/** Weight tiers keep lexicons consistent across languages. */
export const W = {
  strong: 0.9,
  high: 0.75,
  medium: 0.55,
  low: 0.35,
  weak: 0.2,
} as const;

const LETTER_OR_DIGIT_BEFORE = '(?<![\\p{L}\\p{N}_])';
const LETTER_OR_DIGIT_AFTER = '(?![\\p{L}\\p{N}_])';

/**
 * Whole-word alternatives for alphabetic languages. JavaScript `\b` is
 * ASCII-only, so Unicode-aware lookarounds are used instead (handles á, ñ, ü).
 * Each alternative is regex source; matching is case-insensitive.
 */
export function words(tactic: TacticId, weight: number, ...alternatives: string[]): LexiconPattern {
  return { tactic, weight, pattern: wordsRegex(alternatives) };
}

/** Case-sensitive whole-word alternatives, for acronyms that collide with common words ("SAT" vs "Sat"). */
export function exactWords(tactic: TacticId, weight: number, ...alternatives: string[]): LexiconPattern {
  return { tactic, weight, pattern: wordsRegex(alternatives, 'u') };
}

/** Whole-word signal (see `words`). */
export function wordSignal(id: string, weight: number, ...alternatives: string[]): Signal {
  return { id, weight, pattern: wordsRegex(alternatives) };
}

/** Substring signal (see `phrases`). */
export function phraseSignal(id: string, weight: number, ...alternatives: string[]): Signal {
  return { id, weight, pattern: new RegExp(`(?:${alternatives.join('|')})`, 'iu') };
}

function wordsRegex(alternatives: string[], flags = 'iu'): RegExp {
  return new RegExp(`${LETTER_OR_DIGIT_BEFORE}(?:${alternatives.join('|')})${LETTER_OR_DIGIT_AFTER}`, flags);
}

/**
 * Substring alternatives without word boundaries. Used for Korean, where
 * particles attach directly to nouns, and for tokens that are distinctive
 * enough on their own.
 */
export function phrases(tactic: TacticId, weight: number, ...alternatives: string[]): LexiconPattern {
  return { tactic, weight, pattern: new RegExp(`(?:${alternatives.join('|')})`, 'iu') };
}
