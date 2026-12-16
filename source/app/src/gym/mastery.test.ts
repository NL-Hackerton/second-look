import { describe, expect, it } from 'vitest';
import {
  BANK,
  BOX_INTERVALS,
  createMastery,
  gradeDrill,
  loadMastery,
  memoryStore,
  nextDrill,
  recordResult,
  saveMastery,
  seededRandom,
  STORAGE_KEY,
  weakTactics,
  type Drill,
  type MasteryState,
} from './index.ts';

const drill: Drill = {
  id: 'm1',
  lang: 'en',
  text: 'Act now and buy gift cards.',
  isScam: true,
  source: 'bank',
  difficulty: 1,
  spans: [
    { start: 0, end: 7, tactic: 'urgency' },
    { start: 12, end: 26, tactic: 'payment_request' },
  ],
};

describe('recordResult', () => {
  it('promotes found tactics and resets missed ones to box 1', () => {
    let state = createMastery();
    // Find both twice: urgency and payment move to box 3.
    for (let i = 0; i < 2; i++) state = recordResult(state, drill, gradeDrill(drill, drill.spans));
    expect(state.tactics.urgency.box).toBe(3);
    expect(state.tactics.urgency.due).toBe(2 + BOX_INTERVALS[3]);

    // Miss payment once: back to box 1, due next step.
    state = recordResult(state, drill, gradeDrill(drill, [drill.spans[0]]));
    expect(state.step).toBe(3);
    expect(state.tactics.urgency.box).toBe(4);
    expect(state.tactics.payment_request.box).toBe(1);
    expect(state.tactics.payment_request.due).toBe(4);
    expect(state.tactics.payment_request.missed).toBe(1);
  });

  it('updates a tactic once per drill however many phrases it has', () => {
    const twoUrgency: Drill = {
      ...drill,
      text: 'Act now. Pay today, buy gift cards.',
      spans: [
        { start: 0, end: 7, tactic: 'urgency' },
        { start: 9, end: 18, tactic: 'urgency' },
        { start: 20, end: 34, tactic: 'payment_request' },
      ],
    };
    // One of two urgency phrases is enough to count urgency as spotted.
    const state = recordResult(createMastery(), twoUrgency, gradeDrill(twoUrgency, [twoUrgency.spans[0], twoUrgency.spans[2]]));
    expect(state.tactics.urgency).toMatchObject({ box: 2, attempts: 1, found: 1, missed: 0 });
    expect(state.tactics.payment_request).toMatchObject({ box: 2, attempts: 1, found: 1 });
  });

  it('moves a tactic down one box when the right spot gets another label', () => {
    let state = createMastery();
    state.tactics.urgency = { ...state.tactics.urgency, box: 4 };
    state = recordResult(state, drill, gradeDrill(drill, [{ ...drill.spans[0], tactic: 'payment_request' }, drill.spans[1]]));
    expect(state.tactics.urgency.box).toBe(3);
    expect(state.tactics.urgency.missed).toBe(1);
  });

  it('demotes a tactic the user applied to normal text', () => {
    let state = createMastery();
    state.tactics.credential_request = { ...state.tactics.credential_request, box: 3 };
    const result = gradeDrill(drill, [...drill.spans, { start: 8, end: 11, tactic: 'credential_request' }]);
    state = recordResult(state, drill, result);
    expect(state.tactics.credential_request.box).toBe(2);
    expect(state.tactics.credential_request.falseFlags).toBe(1);
  });

  it('tracks over-flagging on legitimate drills and recent IDs', () => {
    const legit: Drill = { ...drill, id: 'm2', isScam: false, spans: [] };
    const state = recordResult(createMastery(), legit, gradeDrill(legit, [{ start: 0, end: 3 }]));
    expect(state.legit).toEqual({ attempts: 1, correct: 0, falseFlags: 1 });
    expect(state.recent).toEqual(['m2']);
  });

  it('does not mutate the previous state', () => {
    const before = createMastery();
    recordResult(before, drill, gradeDrill(drill, drill.spans));
    expect(before).toEqual(createMastery());
  });
});

describe('persistence', () => {
  it('round-trips through an injected store', () => {
    const store = memoryStore();
    const state = recordResult(createMastery(), drill, gradeDrill(drill, drill.spans));
    saveMastery(store, state);
    expect(loadMastery(store)).toEqual(state);
  });

  it('falls back to a fresh state for missing or corrupt data', () => {
    expect(loadMastery(memoryStore())).toEqual(createMastery());
    expect(loadMastery(memoryStore({ [STORAGE_KEY]: '{not json' }))).toEqual(createMastery());
    expect(loadMastery(memoryStore({ [STORAGE_KEY]: '{"version":9}' }))).toEqual(createMastery());
  });
});

describe('nextDrill', () => {
  /** State where every tactic is mastered except one. */
  function weakOnly(tactic: keyof MasteryState['tactics']): MasteryState {
    const state = createMastery();
    state.step = 10;
    for (const t of Object.keys(state.tactics) as (keyof MasteryState['tactics'])[]) {
      state.tactics[t] = { ...state.tactics[t], box: 5, due: 100 };
    }
    state.tactics[tactic] = { ...state.tactics[tactic], box: 1, due: 0 };
    return state;
  }

  it('emphasizes drills with the weak tactic', () => {
    const state = weakOnly('secrecy_isolation');
    const random = seededRandom(42);
    let hits = 0;
    const n = 400;
    for (let i = 0; i < n; i++) {
      const d = nextDrill(BANK.en, state, { random })!;
      if (d.spans.some((s) => s.tactic === 'secrecy_isolation')) hits++;
    }
    const share = BANK.en.filter((d) => d.spans.some((s) => s.tactic === 'secrecy_isolation')).length / BANK.en.length;
    expect(hits / n).toBeGreaterThan(share * 1.5);
    expect(weakTactics(state)[0]).toBe('secrecy_isolation');
  });

  it('still includes legitimate drills', () => {
    const random = seededRandom(7);
    const picks = Array.from({ length: 300 }, () => nextDrill(BANK.ko, createMastery(), { random })!);
    expect(picks.some((d) => !d.isScam)).toBe(true);
  });

  it('filters by language and avoids recent drills', () => {
    const state = { ...createMastery(), recent: BANK.es.slice(0, BANK.es.length - 1).map((d) => d.id) };
    const d = nextDrill([...BANK.en, ...BANK.es], state, { lang: 'es', random: () => 0.5 });
    expect(d?.id).toBe(BANK.es[BANK.es.length - 1].id);
    expect(nextDrill(BANK.en, createMastery(), { lang: 'ko' })).toBeNull();
  });
});
