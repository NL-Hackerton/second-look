import { createContext, useContext } from 'react';
import type { Country } from './engine/index.ts';
import { isLang, type Lang } from './engine/taxonomy.ts';
import { detectUiLang, type Translate } from './i18n/index.ts';

export type TextSize = 'normal' | 'large' | 'xlarge';

export interface Settings {
  lang: Lang;
  textSize: TextSize;
  highContrast: boolean;
  /** Country for reporting resources. */
  country: Country;
}

export const SETTINGS_KEY = 'second-look.settings.v1';
const TEXT_SIZES: readonly TextSize[] = ['normal', 'large', 'xlarge'];
const COUNTRIES: readonly Country[] = ['US', 'KR', 'ES', 'MX', 'OTHER'];
const LANG_COUNTRY: Record<Lang, Country> = { en: 'US', ko: 'KR', es: 'ES' };

/** Country from the region subtag of the first language tag that has one (es-MX → MX). */
export function detectCountry(tags: readonly string[], lang: Lang): Country {
  for (const tag of tags) {
    const region = tag.split('-')[1]?.toUpperCase();
    if (region && (COUNTRIES as readonly string[]).includes(region)) return region as Country;
  }
  return LANG_COUNTRY[lang];
}

function browserTags(): readonly string[] {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
}

export function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function defaultSettings(tags: readonly string[] = browserTags()): Settings {
  const lang = detectUiLang(tags);
  return { lang, textSize: 'normal', highContrast: false, country: detectCountry(tags, lang) };
}

export function loadSettings(): Settings {
  const fallback = defaultSettings();
  const raw = storage()?.getItem(SETTINGS_KEY);
  if (!raw) return fallback;
  try {
    const p = JSON.parse(raw) as Partial<Settings>;
    return {
      lang: isLang(p.lang) ? p.lang : fallback.lang,
      textSize: TEXT_SIZES.includes(p.textSize as TextSize) ? (p.textSize as TextSize) : fallback.textSize,
      highContrast: typeof p.highContrast === 'boolean' ? p.highContrast : fallback.highContrast,
      country: COUNTRIES.includes(p.country as Country) ? (p.country as Country) : fallback.country,
    };
  } catch {
    return fallback;
  }
}

export interface SettingsContextValue {
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  t: Translate;
}

export const SettingsContext = createContext<SettingsContextValue | null>(null);

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used inside SettingsProvider');
  return ctx;
}
