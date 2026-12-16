import type { Lang, TacticId } from '../engine/taxonomy.ts';

export interface DrillSpan {
  /** UTF-16 start offset (inclusive). */
  start: number;
  /** UTF-16 end offset (exclusive). */
  end: number;
  tactic: TacticId;
}

/** `shared`: received through a family share link. */
export type DrillSource = 'bank' | 'from_message' | 'shared';

/** 1 = obvious, 2 = moderate, 3 = subtle. */
export type Difficulty = 1 | 2 | 3;

/** A practice item: a message with annotated tactic spans (AD-1). */
export interface Drill {
  id: string;
  lang: Lang;
  text: string;
  spans: DrillSpan[];
  isScam: boolean;
  source: DrillSource;
  difficulty: Difficulty;
}
