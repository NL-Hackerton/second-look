import { parsePhoneNumberFromString, type CountryCode, type PhoneNumber } from 'libphonenumber-js/max';
import type { Lang } from './taxonomy.ts';

export type PhoneFlag =
  | 'international_premium'
  | 'premium_rate'
  | 'unexpected_country'
  | 'voip'
  | 'kr_internet_phone_070'
  | 'kr_international_prefix';

export interface PhoneInfo {
  /** Number as written in the message. */
  raw: string;
  /** E.164 form, e.g. `+18005550199`. */
  e164?: string;
  /** ISO 3166-1 alpha-2 region of the number. */
  country?: string;
  /** libphonenumber type (MOBILE, VOIP, PREMIUM_RATE, ...). */
  type?: string;
  flags: PhoneFlag[];
  /** UTF-16 offsets of `raw` in the analyzed text. */
  start: number;
  end: number;
}

/** Regions tried in order when a number has no country code. */
const REGIONS_BY_LANG: Record<Lang, CountryCode[]> = {
  en: ['US', 'CA', 'GB', 'AU', 'NZ', 'IE'],
  ko: ['KR'],
  es: ['ES', 'MX', 'US', 'AR', 'CO', 'CL', 'PE', 'VE', 'EC', 'GT', 'CU', 'BO', 'DO', 'HN', 'PY', 'SV', 'NI', 'CR', 'PA', 'UY', 'PR'],
};

/**
 * Satellite / international networks and NANP Caribbean regions commonly used
 * in "one ring" callback scams that bill at international premium rates.
 */
const PREMIUM_CALLING_CODES: Record<string, true> = { '870': true, '881': true, '882': true, '883': true, '979': true };
const NANP_DOMESTIC: Record<string, true> = { US: true, CA: true };

/**
 * Regions tried, after the language's own, for a national-format number that
 * did not parse; only a premium-rate result is kept (a foreign premium line
 * quoted without its country code, e.g. a UK 09 number in a Spanish text).
 */
const PREMIUM_FALLBACK_REGIONS: CountryCode[] = ['GB', 'US', 'ES', 'MX', 'KR', 'AU', 'IE', 'FR', 'DE', 'IT'];

/**
 * Korean international dialing prefixes (carrier codes 001, 002, 005, 006,
 * 008 and the discount 007xx/003xx forms) used to disguise overseas calls.
 */
const KR_IDD = /^(?:00[12568]|007\d{2}|003\d{2})[\s.-]?/;

/**
 * Phone-like candidates: optional + or 00 prefix, digits with single spaces,
 * dots, hyphens or parentheses between groups. Commas end a candidate so
 * lists like "070-1234-5678, 010-..." are split correctly.
 */
const CANDIDATE = /(?<![A-Za-z\p{N}+/@._-])(?:\+\s?)?\(?\d(?:[\d]|[ .\-\u00a0]\(?\d|\)[ .\-\u00a0]?\d|\(\d)*/gu;

function tryParse(candidate: string, regions: CountryCode[]): PhoneNumber | undefined {
  const international = candidate.trim().startsWith('+');
  if (international) {
    const p = parsePhoneNumberFromString(candidate);
    return p?.isValid() ? p : undefined;
  }
  for (const region of regions) {
    const p = parsePhoneNumberFromString(candidate, region);
    if (p?.isValid()) return p;
  }
  return undefined;
}

/**
 * Extract valid phone numbers with offsets and risk flags. `exclude` holds
 * ranges (for example URLs) that must not be scanned for numbers.
 */
export function extractPhones(text: string, lang: Lang, exclude: readonly { start: number; end: number }[] = []): PhoneInfo[] {
  const regions = REGIONS_BY_LANG[lang];
  const out: PhoneInfo[] = [];
  for (const m of text.matchAll(CANDIDATE)) {
    const raw = m[0];
    const start = m.index;
    const end = start + raw.length;
    const digits = raw.replace(/\D/g, '').length;
    if (digits < 7 || digits > 16) continue;
    if (exclude.some((r) => start < r.end && end > r.start)) continue;

    const krIdd = lang === 'ko' && KR_IDD.test(raw);
    const number = tryParse(krIdd ? `+${raw.replace(KR_IDD, '')}` : raw, regions) ?? foreignPremium(raw, regions);
    if (!number) continue;

    const flags: PhoneFlag[] = [];
    const country = number.country;
    const type = number.getType();
    const unexpected = !country || !regions.includes(country);
    if (unexpected) flags.push('unexpected_country');
    if (type === 'PREMIUM_RATE') flags.push('premium_rate');
    const caribbean = number.countryCallingCode === '1' && !!country && !NANP_DOMESTIC[country];
    if ((type === 'PREMIUM_RATE' && unexpected) || caribbean || PREMIUM_CALLING_CODES[number.countryCallingCode]) {
      flags.push('international_premium');
    }
    if (type === 'VOIP') flags.push('voip');
    if (country === 'KR' && number.nationalNumber.startsWith('70')) flags.push('kr_internet_phone_070');
    if (krIdd || (lang === 'ko' && raw.trim().startsWith('+') && country !== 'KR')) flags.push('kr_international_prefix');

    const info: PhoneInfo = { raw, e164: number.number, type, flags, start, end };
    if (country) info.country = country;
    out.push(info);
  }
  return out;
}

function foreignPremium(raw: string, regions: CountryCode[]): PhoneNumber | undefined {
  if (raw.trim().startsWith('+')) return undefined;
  for (const region of PREMIUM_FALLBACK_REGIONS) {
    if (regions.includes(region)) continue;
    const p = parsePhoneNumberFromString(raw, region);
    if (p?.isValid() && p.getType() === 'PREMIUM_RATE') return p;
  }
  return undefined;
}

/** Flags that raise risk on their own. */
export const SUSPICIOUS_PHONE_FLAGS: Readonly<Record<PhoneFlag, boolean>> = {
  international_premium: true,
  premium_rate: true,
  unexpected_country: true,
  voip: false,
  kr_internet_phone_070: true,
  kr_international_prefix: true,
};
