import { describe, expect, it } from 'vitest';
import { translator } from '../i18n/index.ts';
import { modelBand } from './band.ts';

describe('model score bands', () => {
  it('uses the 0.5 and 0.89 cut points from ml/RESULTS.md', () => {
    expect(modelBand(0)).toBe('low');
    expect(modelBand(0.4999)).toBe('low');
    expect(modelBand(0.5)).toBe('medium');
    expect(modelBand(0.8899)).toBe('medium');
    expect(modelBand(0.89)).toBe('high');
    expect(modelBand(1)).toBe('high');
  });

  it('never shows a percentage or a certainty', () => {
    for (const lang of ['en', 'ko', 'es'] as const) {
      const t = translator(lang);
      for (const band of ['high', 'medium', 'low'] as const) {
        expect(t(`model.band.${band}`)).not.toMatch(/%|\d/);
      }
    }
  });
});
