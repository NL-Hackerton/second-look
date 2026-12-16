import type { Lang } from '../taxonomy.ts';
import { EN_LEXICON, EN_MITIGATING, EN_SIGNALS } from './en.ts';
import { ES_LEXICON, ES_MITIGATING, ES_SIGNALS } from './es.ts';
import { KO_BENIGN, KO_LEXICON, KO_MITIGATING, KO_SIGNALS } from './ko.ts';
import { SHARED_LEXICON, SHARED_SIGNALS } from './shared.ts';
import type { BenignFormats, Lexicon, Signal } from './types.ts';

export type { BenignFormats, Lexicon, LexiconPattern, Signal } from './types.ts';
export { W, exactWords, phrases, phraseSignal, words, wordSignal } from './types.ts';
export { EN_LEXICON, ES_LEXICON, KO_LEXICON, SHARED_LEXICON };

export const LEXICONS: Record<Lang, Lexicon> = {
  en: [...EN_LEXICON, ...SHARED_LEXICON],
  ko: [...KO_LEXICON, ...SHARED_LEXICON],
  es: [...ES_LEXICON, ...SHARED_LEXICON],
};

/** Non-tactic risk signals per language (no spans; see `Signal`). */
export const SIGNALS: Record<Lang, readonly Signal[]> = {
  en: [...EN_SIGNALS, ...SHARED_SIGNALS],
  ko: [...KO_SIGNALS, ...SHARED_SIGNALS],
  es: [...ES_SIGNALS, ...SHARED_SIGNALS],
};

/** Routine-notification formats per language (see `BenignFormats`). */
export const BENIGN: Record<Lang, BenignFormats> = {
  en: [],
  ko: KO_BENIGN,
  es: [],
};

/** Safety-advice phrases per language that weaken overlapping evidence. */
export const MITIGATING: Record<Lang, readonly RegExp[]> = {
  en: EN_MITIGATING,
  ko: KO_MITIGATING,
  es: ES_MITIGATING,
};

const HANGUL = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/gu;
const LETTER = /\p{L}/gu;
const SPANISH_CHARS = /[ñ¿¡áéíóú]/giu;
const SPANISH_WORDS =
  /(?<![\p{L}])(?:el|la|los|las|que|de|del|tu|su|para|por|con|una|un|es|est[aá]|usted|cuenta|hola|tarjeta|n[uú]mero|pago|env[ií]o|aqu[ií]|mam[aá]|pap[aá]|gracias|hoy|ya|se|no|y|en|al|mi|te|le)(?![\p{L}])/giu;
const ENGLISH_WORDS =
  /(?<![\p{L}])(?:the|you|your|to|and|is|are|of|for|on|this|that|please|account|with|we|it|be|have|has|will|now|call|me|my|hi|in|at|from|our)(?![\p{L}])/giu;

/**
 * Detect the message language: Korean if Hangul makes up at least 20% of
 * letters, Spanish if Spanish markers outweigh English function words,
 * otherwise English.
 */
export function detectLang(text: string): Lang {
  const letters = text.match(LETTER)?.length ?? 0;
  if (letters === 0) return 'en';
  const hangul = text.match(HANGUL)?.length ?? 0;
  if (hangul / letters >= 0.2) return 'ko';
  const es = (text.match(SPANISH_WORDS)?.length ?? 0) + 2 * (text.match(SPANISH_CHARS)?.length ?? 0);
  const en = text.match(ENGLISH_WORDS)?.length ?? 0;
  return es > en ? 'es' : 'en';
}
