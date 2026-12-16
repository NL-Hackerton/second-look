import { describe, expect, it } from 'vitest';
import { gradeDrill, rangesMatch, tokenRanges, type Drill } from './index.ts';

const text = 'URGENT: your account is locked. Buy gift cards and do not tell anyone.';
const at = (phrase: string) => {
  const start = text.indexOf(phrase);
  return { start, end: start + phrase.length };
};

const drill: Drill = {
  id: 't1',
  lang: 'en',
  text,
  isScam: true,
  source: 'bank',
  difficulty: 1,
  spans: [
    { ...at('URGENT'), tactic: 'urgency' },
    { ...at('Buy gift cards'), tactic: 'payment_request' },
    { ...at('do not tell anyone'), tactic: 'secrecy_isolation' },
  ],
};

const legit: Drill = { id: 't2', lang: 'en', text: 'Hi Dad, pick me up at 6?', isScam: false, source: 'bank', difficulty: 1, spans: [] };

describe('rangesMatch', () => {
  it('accepts a tap on one word inside a span', () => {
    expect(rangesMatch(at('gift'), at('Buy gift cards'))).toBe(true);
  });

  it('rejects a selection of the whole message', () => {
    expect(rangesMatch({ start: 0, end: text.length }, at('URGENT'))).toBe(false);
  });

  it('rejects a barely touching selection', () => {
    expect(rangesMatch({ start: at('URGENT').end - 1, end: at('URGENT').end + 20 }, at('URGENT'))).toBe(false);
    expect(rangesMatch({ start: 0, end: 2 }, { start: 2, end: 5 })).toBe(false);
  });
});

describe('gradeDrill', () => {
  it('scores a perfect answer as 1', () => {
    const r = gradeDrill(drill, drill.spans, true);
    expect(r.spotted).toBe(3);
    expect(r.total).toBe(3);
    expect(r.phrasesFound).toBe(3);
    expect(r.falseFlags).toEqual([]);
    expect(r.score).toBe(1);
    expect(r.verdictCorrect).toBe(true);
    expect(r.tactics.map((t) => t.status)).toEqual(['spotted', 'spotted', 'spotted']);
  });

  it('counts spotted tactics, missed tactics and false flags with overlap tolerance', () => {
    const r = gradeDrill(drill, [at('gift cards'), at('account')]);
    expect(r.spotted).toBe(1);
    expect(r.total).toBe(3);
    expect(r.falseFlags.map((f) => f.text)).toEqual(['account']);
    expect(r.precision).toBeCloseTo(0.5);
    expect(r.recall).toBeCloseTo(1 / 3);
    expect(r.score).toBeCloseTo((2 * 0.5 * (1 / 3)) / (0.5 + 1 / 3));
    const status = Object.fromEntries(r.tactics.map((t) => [t.tactic, t.status]));
    expect(status).toEqual({ urgency: 'missed', payment_request: 'spotted', secrecy_isolation: 'missed' });
  });

  it('groups phrases by tactic and counts a tactic once', () => {
    const many: Drill = {
      ...drill,
      spans: [
        { ...at('URGENT'), tactic: 'urgency' },
        { ...at('account is locked'), tactic: 'urgency' },
        { ...at('Buy gift cards'), tactic: 'payment_request' },
      ],
    };
    const r = gradeDrill(many, [at('locked')]);
    expect(r.total).toBe(2);
    expect(r.spotted).toBe(1);
    expect(r.phrasesFound).toBe(1);
    expect(r.phrasesTotal).toBe(3);
    const urgency = r.tactics.find((t) => t.tactic === 'urgency')!;
    expect(urgency.status).toBe('spotted');
    expect(urgency.phrases.map((p) => p.kind)).toEqual(['missed', 'found']);
    expect(r.recall).toBeCloseTo(0.5);
  });

  it('gives half credit for the right spot with the wrong tactic', () => {
    const r = gradeDrill(drill, [{ ...at('URGENT'), tactic: 'authority_impersonation' }]);
    expect(r.spotted).toBe(0);
    expect(r.partial).toBe(1);
    expect(r.falseFlags).toEqual([]);
    expect(r.recall).toBeCloseTo(0.5 / 3);
    const urgency = r.tactics.find((t) => t.tactic === 'urgency')!;
    expect(urgency.status).toBe('partial');
    expect(urgency.phrases[0].chosenTactic).toBe('authority_impersonation');
    expect(urgency.phrases[0].message).toContain('Urgency');
  });

  it('keeps the label of a false flag', () => {
    const r = gradeDrill(drill, [{ ...at('account'), tactic: 'credential_request' }]);
    expect(r.falseFlags[0].tactic).toBe('credential_request');
  });

  it('rewards leaving a legitimate message unflagged', () => {
    expect(gradeDrill(legit, [], false).score).toBe(1);
    const flagged = gradeDrill(legit, [{ start: 0, end: 6 }], true);
    expect(flagged.falseFlags.length).toBe(1);
    expect(flagged.total).toBe(0);
    expect(flagged.verdictCorrect).toBe(false);
    expect(flagged.score).toBeCloseTo(0.7 * 0.5);
    expect(flagged.verdictMessage).toMatch(/^Not quite/);
  });

  it('writes feedback in the drill language', () => {
    const ko: Drill = { ...drill, lang: 'ko' };
    const r = gradeDrill(ko, []);
    expect(r.tactics[0].phrases[0].message).toMatch(/^놓쳤습니다/);
  });
});

describe('tokenRanges', () => {
  it('returns word ranges without surrounding punctuation and keeps URLs whole', () => {
    const t = '“Pay now,” visit https://x.example.invalid/a.';
    const tokens = tokenRanges(t).map((r) => r.text);
    expect(tokens).toEqual(['Pay', 'now', 'visit', 'https://x.example.invalid/a']);
    for (const r of tokenRanges(t)) expect(t.slice(r.start, r.end)).toBe(r.text);
  });
});
