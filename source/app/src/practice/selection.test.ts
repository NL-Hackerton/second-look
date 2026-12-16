import { describe, expect, it } from 'vitest';
import { gradeDrill, tokenRanges, type Drill } from '../gym/index.ts';
import type { TacticId } from '../engine/taxonomy.ts';
import { endsRun, inheritedTactic, marksToSelections, runAround } from './selection.ts';

const text = 'Final notice: pay within 24 hours or your account is closed.';
const tokens = tokenRanges(text);
const idx = (word: string) => tokens.findIndex((t) => t.text === word);

describe('tapped words to selections', () => {
  it('joins neighboring words with the same label into one phrase', () => {
    const marks = new Map<number, TacticId | null>([
      [idx('pay'), 'payment_request'],
      [idx('within'), 'urgency'],
      [idx('24'), 'urgency'],
      [idx('hours'), 'urgency'],
      [idx('closed'), null],
    ]);
    expect(marksToSelections(tokens, marks)).toEqual([
      { start: text.indexOf('pay'), end: text.indexOf('pay') + 3, tactic: 'payment_request' },
      { start: text.indexOf('within'), end: text.indexOf('hours') + 5, tactic: 'urgency' },
      { start: text.indexOf('closed'), end: text.indexOf('closed') + 6 },
    ]);
  });

  it('continues a phrase label from a marked neighbor and finds the run', () => {
    const marks = new Map<number, TacticId | null>([
      [idx('24'), 'urgency'],
      [idx('hours'), 'urgency'],
    ]);
    expect(inheritedTactic(idx('within'), marks)).toBe('urgency');
    expect(inheritedTactic(idx('Final'), marks)).toBeNull();
    expect(runAround(idx('hours'), tokens.length, marks)).toEqual([idx('24'), idx('hours')]);
    expect(endsRun(idx('24'), marks)).toBe(false);
    expect(endsRun(idx('hours'), marks)).toBe(true);
  });

  it('a tapped phrase is graded as found', () => {
    const start = text.indexOf('within');
    const drill: Drill = {
      id: 't',
      lang: 'en',
      text,
      spans: [{ start, end: start + 'within 24 hours'.length, tactic: 'urgency' }],
      isScam: true,
      source: 'bank',
      difficulty: 1,
    };
    const marks = new Map<number, TacticId | null>([[idx('hours'), 'urgency']]);
    const result = gradeDrill(drill, marksToSelections(tokens, marks), true, { minOverlapOfLonger: 0.1 });
    expect(result.spotted).toBe(1);
    expect(result.falseFlags).toEqual([]);
  });
});
