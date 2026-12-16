import { describe, expect, it } from 'vitest';
import { editDistance, extractLinks, inspectUrl, skeleton } from './links.ts';
import { extractPhones } from './phones.ts';

describe('inspectUrl flags', () => {
  const cases: [string, string[], string?][] = [
    ['https://bit.ly/3xYz', ['url_shortener']],
    ['https://han.gl/AbCd', ['url_shortener']],
    ['http://192.168.10.4/login', ['ip_host', 'no_tls', 'credential_path']],
    ['https://xn--pypal-4ve.com/', ['punycode', 'idn_homograph', 'lookalike_domain'], 'PayPal'],
    ['https://paypa1.com/signin', ['lookalike_domain', 'credential_path'], 'PayPal'],
    ['https://amaz0n-orders.com/', ['lookalike_domain'], 'Amazon'],
    ['https://wellsfargo.com.secure-login.xyz/', ['brand_impersonation', 'suspicious_tld'], 'Wells Fargo'],
    ['https://usps-redelivery.top/track', ['brand_impersonation', 'suspicious_tld'], 'USPS'],
    ['https://cj-logistics.example.invalid/addr', ['brand_impersonation'], 'CJ Logistics'],
    ['https://nonghyup-app.cc/nh.apk', ['brand_impersonation', 'suspicious_tld', 'apk_download'], 'NongHyup'],
    ['https://correos-aduana.example.invalid/pago', ['brand_impersonation', 'credential_path'], 'Correos'],
  ];
  for (const [url, flags, brand] of cases) {
    it(url, () => {
      const info = inspectUrl(url);
      for (const f of flags) expect(info.flags).toContain(f);
      if (brand) expect(info.brand).toBe(brand);
    });
  }

  it('marks official brand domains without risk flags', () => {
    for (const url of ['https://www.paypal.com/signin', 'https://obank.kbstar.com/quics', 'https://www.correos.es/es/es/herramientas/localizador']) {
      const info = inspectUrl(url);
      expect(info.flags).toEqual(['official_brand_domain']);
    }
  });

  it('reports the registrable domain', () => {
    expect(inspectUrl('https://secure.paypal.com.example-login.top/x').registrable).toBe('example-login.top');
    expect(inspectUrl('http://10.0.0.1/').registrable).toBe('');
  });
});

describe('extractLinks', () => {
  it('finds URLs with offsets and trims trailing punctuation', () => {
    const text = 'Pay at usps-help.top/pay. Or https://bit.ly/abc!';
    const links = extractLinks(text);
    expect(links.map((l) => l.url)).toEqual(['usps-help.top/pay', 'https://bit.ly/abc']);
    for (const l of links) expect(text.slice(l.start, l.end)).toBe(l.url);
  });
});

describe('confusable helpers', () => {
  it('maps look-alike characters to a skeleton', () => {
    expect(skeleton('paypa1')).toBe(skeleton('paypal'));
    expect(skeleton('rnicrosoft')).toBe(skeleton('microsoft'));
    expect(skeleton('аpple')).toBe(skeleton('apple')); // Cyrillic а
  });

  it('computes edit distance', () => {
    expect(editDistance('kbstar', 'kbstra')).toBe(2);
    expect(editDistance('santander', 'santamder')).toBe(1);
    expect(editDistance('', 'abc')).toBe(3);
  });
});

describe('extractPhones', () => {
  it('splits comma-separated Korean numbers and flags 070', () => {
    const text = '문의 070-8765-4321, 010-2345-6789, 1588-1234';
    const phones = extractPhones(text, 'ko');
    expect(phones.map((p) => p.raw)).toEqual(['070-8765-4321', '010-2345-6789', '1588-1234']);
    expect(phones[0].flags).toContain('kr_internet_phone_070');
    expect(phones[1].flags).toEqual([]);
    for (const p of phones) expect(text.slice(p.start, p.end)).toBe(p.raw);
  });

  it('flags Korean international dialing prefixes', () => {
    const [p] = extractPhones('지금 00700-1-876-555-1234 로 전화주세요', 'ko');
    expect(p.flags).toEqual(expect.arrayContaining(['kr_international_prefix', 'unexpected_country']));
  });

  it('flags Caribbean one-ring numbers and premium rate', () => {
    const phones = extractPhones('Call +1 876 555 0142 or 1-900-555-0199 now', 'en');
    expect(phones[0].country).toBe('JM');
    expect(phones[0].flags).toEqual(expect.arrayContaining(['international_premium', 'unexpected_country']));
    expect(phones[1].flags).toContain('premium_rate');
  });

  it('accepts Latin American numbers for Spanish without flags', () => {
    const [p] = extractPhones('Llame al +52 55 1234 5678', 'es');
    expect(p.country).toBe('MX');
    expect(p.flags).toEqual([]);
  });

  it('skips amounts, dates and numbers inside excluded ranges', () => {
    expect(extractPhones('Total $1,299.99 due 2026.12.16', 'en')).toEqual([]);
    const text = 'https://example.invalid/2025550147';
    expect(extractPhones(text, 'en', [{ start: 0, end: text.length }])).toEqual([]);
  });
});
