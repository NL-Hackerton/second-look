import { describe, expect, it } from 'vitest';
import { LANGS } from '../engine/taxonomy.ts';
import { defaultSettings, detectCountry } from '../settings.ts';
import { detectUiLang, translator } from './index.ts';
import { STRINGS } from './strings.ts';

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('UI strings', () => {
  it('every language has every key, non-empty, with the same placeholders', () => {
    const keys = Object.keys(STRINGS.en) as (keyof typeof STRINGS.en)[];
    for (const lang of LANGS) {
      expect(Object.keys(STRINGS[lang]).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(STRINGS[lang][key].trim(), `${lang}:${key}`).not.toBe('');
        expect(placeholders(STRINGS[lang][key]), `${lang}:${key}`).toEqual(placeholders(STRINGS.en[key]));
      }
    }
  });

  it('fills placeholders', () => {
    expect(translator('en')('check.truncated', { n: '2,000' })).toBe('This message is very long. Only the first 2,000 characters were checked.');
    expect(translator('ko')('share.count', { n: 2 })).toBe('링크에 담긴 연습 문제: 2개');
  });
});

describe('language and country detection', () => {
  it('picks the first supported browser language', () => {
    expect(detectUiLang(['ko-KR', 'en-US'])).toBe('ko');
    expect(detectUiLang(['fr-FR', 'es-MX'])).toBe('es');
    expect(detectUiLang(['fr-FR'])).toBe('en');
    expect(detectUiLang([])).toBe('en');
  });

  it('uses the region subtag for reporting resources, else the language', () => {
    expect(detectCountry(['es-MX'], 'es')).toBe('MX');
    expect(detectCountry(['es'], 'es')).toBe('ES');
    expect(detectCountry(['en-GB', 'en'], 'en')).toBe('US');
    expect(defaultSettings(['ko-KR'])).toEqual({ lang: 'ko', textSize: 'normal', highContrast: false, country: 'KR' });
  });
});
