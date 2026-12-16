import { quote } from '../engine/explain.ts';
import { TAXONOMY, type Lang, type Localized, type TacticId } from '../engine/taxonomy.ts';
import type { Drill, DrillSpan } from './types.ts';

/** A range the user marked, optionally labeled with the tactic they think it is. */
export interface Selection {
  start: number;
  end: number;
  tactic?: TacticId;
}

export interface GradeOptions {
  /** Overlap needed relative to the shorter of selection and gold span (default 0.5). */
  minOverlapOfShorter?: number;
  /**
   * Overlap needed relative to the longer of the two (default 0.15), so that
   * selecting a whole paragraph does not count as finding every span.
   */
  minOverlapOfLonger?: number;
  /** Weight of the scam/legit verdict in the final score when given (default 0.3). */
  verdictWeight?: number;
}

export type PhraseKind = 'found' | 'missed' | 'wrong_tactic';

/** One annotated phrase of a drill and how the user did on it. */
export interface PhraseResult {
  kind: PhraseKind;
  start: number;
  end: number;
  /** Compact quote of the phrase. */
  text: string;
  /** Tactic the user chose, for wrong_tactic. */
  chosenTactic?: TacticId;
  /** Short message in the drill's language. */
  message: string;
}

/**
 * Tactic-level outcome. `spotted`: at least one of its phrases was marked
 * with the right tactic (or with no label). `partial`: a phrase was located
 * but every located phrase was labeled with another tactic. `missed`: none
 * of its phrases was marked.
 */
export type TacticStatus = 'spotted' | 'partial' | 'missed';

export interface TacticResult {
  tactic: TacticId;
  status: TacticStatus;
  /** The tactic's phrases in text order. */
  phrases: PhraseResult[];
}

/** A marked range that matches no annotated phrase. */
export interface FalseFlag {
  start: number;
  end: number;
  text: string;
  /** The user's label, if any. */
  tactic?: TacticId;
  message: string;
}

export interface GradeResult {
  /** One entry per tactic present in the drill, in order of first appearance. */
  tactics: TacticResult[];
  /** Tactics spotted / partially spotted / present (the headline score line). */
  spotted: number;
  partial: number;
  total: number;
  /** Phrase-level detail. */
  phrasesFound: number;
  phrasesTotal: number;
  falseFlags: FalseFlag[];
  /** Share of the user's marks that hit an annotated phrase with an acceptable label. */
  precision: number;
  /** Tactic-level recall; a partial tactic earns half credit. */
  recall: number;
  /** 0..1 overall score. */
  score: number;
  verdictCorrect: boolean | null;
  /** Verdict feedback in the drill's language, when a verdict was given. */
  verdictMessage: string | null;
}

type MessageKind = PhraseKind | 'false_flag' | 'legit_false_flag' | 'verdict_correct' | 'verdict_wrong';

const MESSAGES: Record<MessageKind, Localized> = {
  found: { en: 'Found: {name} — “{q}”.', ko: '찾았습니다: {name} — “{q}”.', es: 'Encontrado: {name} — “{q}”.' },
  missed: { en: 'Missed: {name} — “{q}”.', ko: '놓쳤습니다: {name} — “{q}”.', es: 'Se te pasó: {name} — “{q}”.' },
  wrong_tactic: {
    en: 'Right spot, but “{q}” is {name}, not {chosen}.',
    ko: '위치는 맞습니다. 다만 “{q}” 부분은 {chosen}보다 {name}에 가깝습니다.',
    es: 'Lugar correcto, pero “{q}” es {name}, no {chosen}.',
  },
  false_flag: {
    en: 'Not a warning sign here: “{q}”.',
    ko: '이 부분은 위험 신호가 아닙니다: “{q}”.',
    es: 'Aquí no hay una señal de alarma: “{q}”.',
  },
  legit_false_flag: {
    en: '“{q}” is normal here. Real messages can look like this too.',
    ko: '“{q}” 부분은 여기서는 평범한 표현입니다. 진짜 메시지도 이렇게 씁니다.',
    es: '“{q}” es normal aquí. Los mensajes reales también se ven así.',
  },
  verdict_correct: {
    en: 'Correct: {verdict}',
    ko: '정답입니다: {verdict}',
    es: 'Correcto: {verdict}',
  },
  verdict_wrong: {
    en: 'Not quite: {verdict}',
    ko: '아쉽습니다: {verdict}',
    es: 'No exactamente: {verdict}',
  },
};

const VERDICT_TEXT: Record<'scam' | 'legit', Localized> = {
  scam: { en: 'this message is a scam.', ko: '이 메시지는 사기입니다.', es: 'este mensaje es una estafa.' },
  legit: { en: 'this message is legitimate.', ko: '이 메시지는 정상입니다.', es: 'este mensaje es legítimo.' },
};

function message(kind: keyof typeof MESSAGES, lang: Lang, values: Record<string, string>): string {
  return MESSAGES[kind][lang].replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');
}

/** Whether a selection and a gold span overlap enough to count as a match. */
export function rangesMatch(
  a: { start: number; end: number },
  b: { start: number; end: number },
  minOverlapOfShorter = 0.5,
  minOverlapOfLonger = 0.15,
): boolean {
  const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  if (overlap <= 0) return false;
  const la = a.end - a.start;
  const lb = b.end - b.start;
  return overlap / Math.min(la, lb) >= minOverlapOfShorter && overlap / Math.max(la, lb) >= minOverlapOfLonger;
}

/**
 * Whitespace-delimited tokens with surrounding punctuation trimmed, so a tap
 * on a word maps to a character range. URLs stay one token.
 */
export function tokenRanges(text: string): { start: number; end: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const m of text.matchAll(/\S+/gu)) {
    let start = m.index;
    let end = start + m[0].length;
    while (start < end && /[“”"'‘’([{¿¡«]/u.test(text[start])) start++;
    while (end > start && /[.,;:!?“”"'‘’)\]}»…]/u.test(text[end - 1])) end--;
    if (end > start) out.push({ start, end, text: text.slice(start, end) });
  }
  return out;
}

/** Grade the user's selections (and optional scam/legit verdict) against a drill. */
export function gradeDrill(drill: Drill, selections: readonly Selection[], verdict?: boolean, options: GradeOptions = {}): GradeResult {
  const { minOverlapOfShorter = 0.5, minOverlapOfLonger = 0.15, verdictWeight = 0.3 } = options;
  const lang = drill.lang;
  const usedSelections = new Set<number>();
  const byTactic = new Map<TacticId, PhraseResult[]>();
  let phrasesFound = 0;

  const gold: DrillSpan[] = [...drill.spans].sort((a, b) => a.start - b.start);
  for (const g of gold) {
    const q = quote(drill.text.slice(g.start, g.end));
    const name = TAXONOMY[g.tactic].name[lang];
    const matching = selections
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => rangesMatch(s, g, minOverlapOfShorter, minOverlapOfLonger));
    for (const { i } of matching) usedSelections.add(i);
    const correct = matching.find(({ s }) => s.tactic === undefined || s.tactic === g.tactic);
    let phrase: PhraseResult;
    if (correct) {
      phrasesFound++;
      phrase = { kind: 'found', start: g.start, end: g.end, text: q, message: message('found', lang, { name, q }) };
    } else if (matching.length > 0) {
      const chosenTactic = matching[0].s.tactic as TacticId;
      phrase = {
        kind: 'wrong_tactic',
        start: g.start,
        end: g.end,
        text: q,
        chosenTactic,
        message: message('wrong_tactic', lang, { name, q, chosen: TAXONOMY[chosenTactic].name[lang] }),
      };
    } else {
      phrase = { kind: 'missed', start: g.start, end: g.end, text: q, message: message('missed', lang, { name, q }) };
    }
    const list = byTactic.get(g.tactic);
    if (list) list.push(phrase);
    else byTactic.set(g.tactic, [phrase]);
  }

  const tactics: TacticResult[] = [...byTactic].map(([tactic, phrases]) => ({
    tactic,
    phrases,
    status: phrases.some((p) => p.kind === 'found') ? 'spotted' : phrases.some((p) => p.kind === 'wrong_tactic') ? 'partial' : 'missed',
  }));
  const spotted = tactics.filter((t) => t.status === 'spotted').length;
  const partial = tactics.filter((t) => t.status === 'partial').length;
  const total = tactics.length;

  const falseFlags: FalseFlag[] = [];
  selections.forEach((s, i) => {
    if (usedSelections.has(i) || s.end <= s.start) return;
    const q = quote(drill.text.slice(s.start, s.end));
    falseFlags.push({
      start: s.start,
      end: s.end,
      text: q,
      ...(s.tactic ? { tactic: s.tactic } : {}),
      message: message(drill.isScam ? 'false_flag' : 'legit_false_flag', lang, { q }),
    });
  });

  // Marks that hit a phrase with an acceptable label count as correct; mislabeled hits are neutral.
  const correctMarks = selections.filter(
    (s) => s.end > s.start && gold.some((g) => (s.tactic === undefined || s.tactic === g.tactic) && rangesMatch(s, g, minOverlapOfShorter, minOverlapOfLonger)),
  ).length;
  const precision = correctMarks + falseFlags.length === 0 ? (total === 0 ? 1 : 0) : correctMarks / (correctMarks + falseFlags.length);
  const recall = total === 0 ? 1 : (spotted + 0.5 * partial) / total;
  const spanScore = total === 0 ? 1 / (1 + falseFlags.length) : precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);

  let verdictCorrect: boolean | null = null;
  let verdictMessage: string | null = null;
  let score = spanScore;
  if (verdict !== undefined) {
    verdictCorrect = verdict === drill.isScam;
    score = (1 - verdictWeight) * spanScore + verdictWeight * (verdictCorrect ? 1 : 0);
    const verdictText = VERDICT_TEXT[drill.isScam ? 'scam' : 'legit'][lang];
    verdictMessage = message(verdictCorrect ? 'verdict_correct' : 'verdict_wrong', lang, { verdict: verdictText });
  }

  return {
    tactics,
    spotted,
    partial,
    total,
    phrasesFound,
    phrasesTotal: gold.length,
    falseFlags,
    precision,
    recall,
    score,
    verdictCorrect,
    verdictMessage,
  };
}
