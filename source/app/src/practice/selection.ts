import type { TacticId } from '../engine/taxonomy.ts';
import type { Selection } from '../gym/index.ts';

export interface Token {
  start: number;
  end: number;
  text: string;
}

/** Marked word tokens: token index → chosen tactic, or null for "not sure which". */
export type Marks = ReadonlyMap<number, TacticId | null>;

/**
 * Turn tapped words into graded selections: neighboring marked words with
 * the same label form one phrase, so tapping "pay", "within", "24", "hours"
 * selects the phrase "pay within 24 hours".
 */
export function marksToSelections(tokens: readonly Token[], marks: Marks): Selection[] {
  const out: Selection[] = [];
  let run: { first: number; last: number; tactic: TacticId | null } | null = null;
  const flush = () => {
    if (!run) return;
    const sel: Selection = { start: tokens[run.first].start, end: tokens[run.last].end };
    if (run.tactic) sel.tactic = run.tactic;
    out.push(sel);
    run = null;
  };
  for (let i = 0; i < tokens.length; i++) {
    if (!marks.has(i)) {
      flush();
      continue;
    }
    const tactic = marks.get(i) ?? null;
    if (run && run.last === i - 1 && run.tactic === tactic) run.last = i;
    else {
      flush();
      run = { first: i, last: i, tactic };
    }
  }
  flush();
  return out;
}

/** Indices of the contiguous marked run around `index` that shares its label. */
export function runAround(index: number, tokenCount: number, marks: Marks): number[] {
  if (!marks.has(index)) return [];
  const tactic = marks.get(index) ?? null;
  const same = (i: number) => i >= 0 && i < tokenCount && marks.has(i) && (marks.get(i) ?? null) === tactic;
  let first = index;
  let last = index;
  while (same(first - 1)) first--;
  while (same(last + 1)) last++;
  return Array.from({ length: last - first + 1 }, (_, k) => first + k);
}

/** Label for a newly tapped word: continue the phrase of a marked neighbor, if any. */
export function inheritedTactic(index: number, marks: Marks): TacticId | null {
  if (marks.has(index - 1)) return marks.get(index - 1) ?? null;
  if (marks.has(index + 1)) return marks.get(index + 1) ?? null;
  return null;
}

/** Whether the marked word at `index` is the last of its phrase (where its label chip goes). */
export function endsRun(index: number, marks: Marks): boolean {
  return marks.has(index) && !(marks.has(index + 1) && (marks.get(index + 1) ?? null) === (marks.get(index) ?? null));
}
