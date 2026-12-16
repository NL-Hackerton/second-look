import { describe, expect, it } from 'vitest';
import { analyze, doThisNow, explainTactic, LANGS, LEXICONS, reportingResources, TACTIC_IDS, TAXONOMY } from './index.ts';

describe('taxonomy', () => {
  it('defines every text field for every tactic and language', () => {
    for (const t of TACTIC_IDS) {
      const info = TAXONOMY[t];
      expect(info.id).toBe(t);
      for (const lang of LANGS) {
        for (const field of [info.name, info.definition, info.whyItWorks, info.safeAction]) {
          expect(field[lang].trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('has lexicon coverage for every tactic in every language', () => {
    for (const lang of LANGS) {
      const covered = new Set(LEXICONS[lang].map((p) => p.tactic));
      for (const t of TACTIC_IDS) expect(covered.has(t), `${lang}/${t}`).toBe(true);
    }
  });
});

describe('explanations', () => {
  it('quote the evidence span in the message language', () => {
    const r = analyze('엄마 나 폰 액정이 깨졌어. 상품권 좀 사서 보내줘.');
    const payment = r.explanations.find((e) => e.tactic === 'payment_request');
    expect(payment?.text).toContain('상품권');
  });

  it('shortens long evidence', () => {
    const long = 'a'.repeat(200);
    expect(explainTactic('urgency', 'en', long).length).toBeLessThan(200);
  });

  it('describe link flags for suspicious links', () => {
    const r = analyze('Your parcel is on hold. Pay the fee at https://bit.ly/3xYz now.', 'en');
    const link = r.explanations.find((e) => e.tactic === 'link_or_app_install');
    expect(link?.text).toMatch(/shortened/);
  });
});

describe('doThisNow', () => {
  it('prioritizes irreversible actions', () => {
    expect(doThisNow(['urgency', 'payment_request'], 'high', 'en')).toBe(TAXONOMY.payment_request.safeAction.en);
    expect(doThisNow(['emotional_hook', 'credential_request'], 'medium', 'es')).toBe(TAXONOMY.credential_request.safeAction.es);
    expect(doThisNow(['emotional_hook'], 'medium', 'ko')).toBe(TAXONOMY.emotional_hook.safeAction.ko);
  });

  it('gives a general check when risk is low', () => {
    expect(doThisNow(['urgency'], 'low', 'en')).toMatch(/No strong warning signs/);
  });
});

describe('reportingResources', () => {
  it('lists the verified national contacts per country', () => {
    const us = reportingResources('en');
    expect(us.map((r) => r.url)).toEqual(expect.arrayContaining(['https://reportfraud.ftc.gov', 'https://www.ic3.gov']));
    expect(us.map((r) => r.phone)).toContain('877-908-3360');

    expect(reportingResources('ko').map((r) => r.phone)).toEqual(['112', '1332', '118']);
    expect(reportingResources('es').map((r) => r.phone)).toContain('017');
    expect(reportingResources('es', 'MX').map((r) => r.phone)).toEqual(['088', '55 5340 0999']);
  });

  it('localizes descriptions', () => {
    const [first] = reportingResources('es', 'US');
    expect(first.description).toMatch(/Denuncia/);
  });
});
