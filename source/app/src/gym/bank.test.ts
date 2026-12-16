import { describe, expect, it } from 'vitest';
import { extractLinks, extractPhones } from '../engine/index.ts';
import { LANGS, TACTIC_IDS } from '../engine/taxonomy.ts';
import { ALL_DRILLS, BANK, validateDrill } from './index.ts';

describe('drill bank', () => {
  for (const lang of LANGS) {
    it(`${lang}: has 20+ drills, 4+ legitimate, every tactic in 2+ drills`, () => {
      const drills = BANK[lang];
      expect(drills.length).toBeGreaterThanOrEqual(20);
      expect(drills.filter((d) => !d.isScam).length).toBeGreaterThanOrEqual(4);
      for (const t of TACTIC_IDS) {
        const n = drills.filter((d) => d.spans.some((s) => s.tactic === t)).length;
        expect(n, `${lang} ${t}`).toBeGreaterThanOrEqual(2);
      }
      for (const d of drills) expect(d.lang).toBe(lang);
      for (const level of [1, 2, 3]) expect(drills.some((d) => d.difficulty === level), `${lang} difficulty ${level}`).toBe(true);
    });

    it(`${lang}: annotations do not overlap and cover whole words`, () => {
      for (const d of BANK[lang]) {
        const spans = [...d.spans].sort((a, b) => a.start - b.start);
        spans.forEach((s, i) => {
          if (i > 0) expect(s.start, `${d.id} overlaps at ${s.start}`).toBeGreaterThanOrEqual(spans[i - 1].end);
          // Korean particles attach to the annotated word, so only en/es spans must end at word edges.
          if (lang !== 'ko') {
            expect(/[\p{L}\p{N}]/u.test(d.text[s.start - 1] ?? ' ') && /^[\p{L}\p{N}]/u.test(d.text[s.start]), `${d.id} starts mid-word`).toBe(false);
            expect(/[\p{L}\p{N}]$/u.test(d.text[s.end - 1]) && /[\p{L}\p{N}]/u.test(d.text[s.end] ?? ' '), `${d.id} ends mid-word`).toBe(false);
          }
        });
      }
    });
  }

  it('has unique IDs', () => {
    const ids = ALL_DRILLS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('uses only non-resolvable link hosts', () => {
    for (const d of ALL_DRILLS) {
      for (const link of extractLinks(d.text)) expect(link.domain.endsWith('.invalid'), `${d.id}: ${link.url}`).toBe(true);
    }
  });

  it('uses only fictional phone numbers', () => {
    for (const d of ALL_DRILLS) {
      for (const p of extractPhones(d.text, d.lang)) {
        // US 555-0100..0199 is reserved for fiction; elsewhere a 0000 block is unassigned.
        expect(/555-01\d\d/.test(p.raw) || /0000/.test(p.raw), `${d.id}: ${p.raw}`).toBe(true);
      }
    }
  });

  it('rejects malformed drills', () => {
    const base = { id: 'x', lang: 'en', text: 'Pay now', isScam: true, source: 'bank', difficulty: 1 };
    expect(() => validateDrill({ ...base, spans: [{ start: 0, end: 50, tactic: 'urgency' }] })).toThrow(/out of range/);
    expect(() => validateDrill({ ...base, spans: [{ start: 0, end: 3, tactic: 'bogus' }] })).toThrow(/unknown tactic/);
    expect(() => validateDrill({ ...base, spans: [{ start: 3, end: 7, tactic: 'urgency' }] })).toThrow(/whitespace/);
    expect(() => validateDrill({ ...base, spans: [] })).toThrow(/without spans/);
    expect(validateDrill({ ...base, spans: [{ start: 4, end: 7, tactic: 'urgency' }] }).id).toBe('x');
  });
});
