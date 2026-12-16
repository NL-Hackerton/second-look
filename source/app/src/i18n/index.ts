import { LANGS, type Lang } from '../engine/taxonomy.ts';
import { STRINGS, type UiKey } from './strings.ts';

export type { UiKey } from './strings.ts';
export type Translate = (key: UiKey, values?: Record<string, string | number>) => string;

/** UI language from a BCP 47 tag list (navigator.languages), defaulting to English. */
export function detectUiLang(tags: readonly string[]): Lang {
  for (const tag of tags) {
    const base = tag.toLowerCase().split('-')[0];
    if ((LANGS as readonly string[]).includes(base)) return base as Lang;
  }
  return 'en';
}

export function translator(lang: Lang): Translate {
  const dict = STRINGS[lang];
  return (key, values) => {
    const template = dict[key];
    return values ? template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? '')) : template;
  };
}

/** Native language names for the language switch. */
export const LANG_NAMES: Record<Lang, { label: string; short: string }> = {
  en: { label: 'English', short: 'EN' },
  ko: { label: '한국어', short: '한국어' },
  es: { label: 'Español', short: 'ES' },
};

/** Speech and number-formatting locale per UI language. */
export const LOCALES: Record<Lang, string> = { en: 'en-US', ko: 'ko-KR', es: 'es-ES' };
