import { isTacticId, TACTIC_IDS, type Lang, type TacticId } from '../engine/taxonomy.ts';
import type { GradeResult } from './grading.ts';
import type { Drill } from './types.ts';

/**
 * Per-tactic mastery with a Leitner box schedule. Time is counted in
 * practice steps (one graded drill = one step) rather than days, because a
 * session is a handful of drills. Box 1 is "needs work", box 5 is "mastered".
 */

/** Minimal storage contract; `window.localStorage` satisfies it. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const STORAGE_KEY = 'second-look.mastery.v1';
export const MAX_BOX = 5;
/** Steps until a tactic in box N is due again (index = box). */
export const BOX_INTERVALS: readonly number[] = [0, 1, 2, 4, 8, 16];
/** Drills remembered to avoid immediate repeats. */
const RECENT_LIMIT = 5;

export interface TacticMastery {
  box: number;
  /** Step at which the tactic is due for review. */
  due: number;
  attempts: number;
  found: number;
  missed: number;
  falseFlags: number;
}

export interface MasteryState {
  version: 1;
  /** Number of graded drills so far. */
  step: number;
  tactics: Record<TacticId, TacticMastery>;
  /** Legitimate-message drills: tracks over-flagging. */
  legit: { attempts: number; correct: number; falseFlags: number };
  /** Most recent drill IDs, newest first. */
  recent: string[];
}

export function createMastery(): MasteryState {
  const tactics = Object.fromEntries(
    TACTIC_IDS.map((t) => [t, { box: 1, due: 0, attempts: 0, found: 0, missed: 0, falseFlags: 0 }]),
  ) as Record<TacticId, TacticMastery>;
  return { version: 1, step: 0, tactics, legit: { attempts: 0, correct: 0, falseFlags: 0 }, recent: [] };
}

/** Memory-backed store for tests and environments without localStorage. */
export function memoryStore(initial: Record<string, string> = {}): KeyValueStore {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/** Load state, falling back to a fresh state when missing or malformed. */
export function loadMastery(store: KeyValueStore, key = STORAGE_KEY): MasteryState {
  const raw = store.getItem(key);
  if (!raw) return createMastery();
  try {
    const parsed = JSON.parse(raw) as Partial<MasteryState>;
    if (parsed.version !== 1 || typeof parsed.step !== 'number' || !parsed.tactics) return createMastery();
    const fresh = createMastery();
    for (const [t, m] of Object.entries(parsed.tactics)) {
      if (isTacticId(t) && typeof m?.box === 'number') fresh.tactics[t] = { ...fresh.tactics[t], ...m };
    }
    return {
      ...fresh,
      step: parsed.step,
      legit: { ...fresh.legit, ...parsed.legit },
      recent: Array.isArray(parsed.recent) ? parsed.recent.filter((id) => typeof id === 'string') : [],
    };
  } catch {
    return createMastery();
  }
}

export function saveMastery(store: KeyValueStore, state: MasteryState, key = STORAGE_KEY): void {
  store.setItem(key, JSON.stringify(state));
}

/**
 * Return a new state updated with one graded drill. Each tactic in the drill
 * is updated once, however many phrases it has: spotted → up one box;
 * partial (right place, other tactic) → down one box; missed → box 1.
 * `found`/`missed` count drills, not phrases.
 */
export function recordResult(state: MasteryState, drill: Drill, result: GradeResult): MasteryState {
  const step = state.step + 1;
  const tactics = { ...state.tactics };

  for (const { tactic, status } of result.tactics) {
    const prev = tactics[tactic];
    const box = status === 'spotted' ? Math.min(MAX_BOX, prev.box + 1) : status === 'partial' ? Math.max(1, prev.box - 1) : 1;
    tactics[tactic] = {
      ...prev,
      box,
      due: step + BOX_INTERVALS[box],
      attempts: prev.attempts + 1,
      found: prev.found + (status === 'spotted' ? 1 : 0),
      missed: prev.missed + (status === 'spotted' ? 0 : 1),
    };
  }
  // Labeling normal text as a tactic means the concept is not yet clear: one step down per drill.
  const goldTactics = new Set(result.tactics.map((t) => t.tactic));
  const flagged = new Map<TacticId, number>();
  for (const f of result.falseFlags) if (f.tactic) flagged.set(f.tactic, (flagged.get(f.tactic) ?? 0) + 1);
  for (const [t, flags] of flagged) {
    if (goldTactics.has(t)) continue;
    const prev = tactics[t];
    const box = Math.max(1, prev.box - 1);
    tactics[t] = { ...prev, box, due: step + BOX_INTERVALS[box], falseFlags: prev.falseFlags + flags };
  }

  const legit = { ...state.legit };
  if (!drill.isScam) {
    legit.attempts++;
    if (result.falseFlags.length === 0 && result.verdictCorrect !== false) legit.correct++;
    legit.falseFlags += result.falseFlags.length;
  }

  const recent = [drill.id, ...state.recent.filter((id) => id !== drill.id)].slice(0, RECENT_LIMIT);
  return { ...state, step, tactics, legit, recent };
}

/** Mastery 0..1 for display (box 1 → 0, box 5 → 1). */
export function masteryLevel(m: TacticMastery): number {
  return (m.box - 1) / (MAX_BOX - 1);
}

/** Tactics ordered from weakest to strongest (lower box, then earlier due). */
export function weakTactics(state: MasteryState): TacticId[] {
  return [...TACTIC_IDS].sort((a, b) => state.tactics[a].box - state.tactics[b].box || state.tactics[a].due - state.tactics[b].due);
}

export interface NextDrillOptions {
  lang?: Lang;
  /** Random source in [0, 1); inject a seeded one for deterministic tests. */
  random?: () => number;
}

/** Selection weight of one drill given current mastery. */
export function drillWeight(drill: Drill, state: MasteryState): number {
  if (!drill.isScam) {
    // Baseline keeps legit drills in the mix; over-flagging raises it.
    const overFlagRate = state.legit.falseFlags / (state.legit.attempts + 1);
    return 0.6 * (1 + overFlagRate);
  }
  const tactics = [...new Set(drill.spans.map((s) => s.tactic))];
  const needs = tactics.map((t) => {
    const m = state.tactics[t];
    const need = (MAX_BOX + 1 - m.box) / MAX_BOX;
    return m.due <= state.step ? need * 2 : need;
  });
  const meanNeed = needs.reduce((a, b) => a + b, 0) / needs.length;
  const meanBox = tactics.reduce((a, t) => a + state.tactics[t].box, 0) / tactics.length;
  // Start with obvious drills and move to subtle ones as boxes rise.
  const preferred = meanBox < 2 ? 1 : meanBox < 3.5 ? 2 : 3;
  const fit = drill.difficulty === preferred ? 1.5 : 1;
  return meanNeed * (1 + 0.1 * tactics.length) * fit;
}

/**
 * Pick the next drill, favoring due and weak tactics and avoiding the most
 * recent drills. Returns null when no drill matches the language.
 */
export function nextDrill(bank: readonly Drill[], state: MasteryState, options: NextDrillOptions = {}): Drill | null {
  const { lang, random = Math.random } = options;
  const pool = lang ? bank.filter((d) => d.lang === lang) : [...bank];
  if (pool.length === 0) return null;
  const fresh = pool.filter((d) => !state.recent.includes(d.id));
  const candidates = fresh.length > 0 ? fresh : pool;
  const weights = candidates.map((d) => drillWeight(d, state));
  const total = weights.reduce((a, b) => a + b, 0);
  let r = random() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r < 0) return candidates[i];
  }
  return candidates[candidates.length - 1];
}
