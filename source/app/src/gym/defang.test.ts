import { describe, expect, it } from 'vitest';
import { analyze, extractEmails, extractLinks } from '../engine/index.ts';
import { SAMPLE_MESSAGES } from '../engine/samples.ts';
import { defang, validateDrill } from './index.ts';

/** Messages with real-looking identifiers that must not survive defanging. */
const REAL_LOOKING = [
  'Dear John Smith, your PayPal account is limited. Login at http://paypa1-secure.top/login?id=8812 or call +1 876 555 0142. Email support@paypal-help.xyz. Account 1234-5678-9012. Pay $1,249.99 now.',
  '김민수님, 신한은행입니다. 대출 승인 3,000,000원. https://bit.ly/3AbCdE 문의 010-2345-6789, 070-8765-4321 계좌 110-123-456789',
  'Estimado Juan Pérez, su cuenta BBVA será bloqueada. Acceda a https://bbva.es.verificar-cuenta.com/acceso o llame al +34 912 345 678. Importe: 1.250,00 €',
  'USPS: package held. Visit http://203.0.113.7/redeliver?c=US88 within 12 hours or call (202) 555-0147.',
  '[국제발신] 고객님 택배 주소불명. 앱 설치 https://cjlogis-kr.top/app.apk 문의 02-123-4567',
];

const digitsOf = (s: string) => s.replace(/\D/g, '');

describe('defang', () => {
  const inputs = [...SAMPLE_MESSAGES.map((s) => s.text), ...REAL_LOOKING];

  for (const text of inputs) {
    it(`removes every original URL, email and phone: ${text.slice(0, 40)}`, () => {
      const analysis = analyze(text);
      const { drill } = defang(text, analysis);
      for (const link of analysis.links) {
        if (link.domain.endsWith('.invalid')) continue;
        expect(drill.text).not.toContain(link.url);
        expect(drill.text).not.toContain(link.domain);
      }
      for (const link of extractLinks(drill.text)) {
        if (!link.flags.includes('ip_host')) expect(link.domain.endsWith('.invalid'), link.url).toBe(true);
        else expect(link.domain.startsWith('192.0.2.')).toBe(true);
      }
      for (const email of extractEmails(text)) expect(drill.text).not.toContain(email.value);
      const outDigits = digitsOf(drill.text);
      for (const phone of analysis.phones) expect(outDigits).not.toContain(digitsOf(phone.raw));
    });
  }

  it('masks names, account numbers and alters amounts', () => {
    const { drill, replaced } = defang(REAL_LOOKING[0]);
    expect(drill.text).not.toContain('John Smith');
    expect(drill.text).not.toContain('1234-5678-9012');
    expect(drill.text).not.toContain('$1,249.99');
    expect(drill.text).toMatch(/\$\d,\d{3}\.\d{2}/);
    expect(replaced).toMatchObject({ url: 1, email: 1, phone: 1, number: 1, amount: 1, name: 1 });

    const ko = defang(REAL_LOOKING[1]).drill.text;
    expect(ko).not.toContain('김민수');
    expect(ko).toContain('홍길동님');
    expect(ko).not.toContain('110-123-456789');
  });

  it('keeps the deceptive look of links on reserved hosts', () => {
    const { drill } = defang(REAL_LOOKING[0]);
    expect(drill.text).toContain('http://paypa1-secure.example.invalid/login');
    expect(drill.text).not.toContain('id=8812');
    expect(defang(REAL_LOOKING[1]).drill.text).toMatch(/https:\/\/short-link\.example\.invalid\/[0-9a-z]{4}/);
    expect(defang(REAL_LOOKING[4]).drill.text).toContain('cjlogis-kr.example.invalid/app.apk');
    expect(defang(REAL_LOOKING[3]).drill.text).toMatch(/http:\/\/192\.0\.2\.\d+\/redeliver/);
  });

  it('keeps the lesson-bearing phone prefix', () => {
    const ko = defang(REAL_LOOKING[1]).drill.text;
    expect(ko).toMatch(/070-0000-\d{4}/);
    expect(defang(REAL_LOOKING[0]).drill.text).toMatch(/\+1 876 000 \d{4}/);
  });

  it('remaps spans so unchanged evidence still points at the same words', () => {
    for (const text of inputs) {
      const analysis = analyze(text);
      const { drill } = defang(text, analysis);
      expect(() => validateDrill({ ...drill, spans: drill.isScam ? drill.spans : [] })).not.toThrow();
      expect(drill.spans.length).toBe(drill.isScam ? analysis.spans.length : 0);
      if (!drill.isScam) continue;
      const remapped = new Set(drill.spans.map((s) => `${s.tactic}:${drill.text.slice(s.start, s.end)}`));
      // Evidence without digits, links or addresses is never rewritten.
      for (const s of analysis.spans) {
        if (/\d|@/.test(s.text) || s.tactic === 'link_or_app_install') continue;
        expect(remapped.has(`${s.tactic}:${s.text}`), s.text).toBe(true);
      }
    }
  });

  it('remaps a span that follows a length-changing replacement', () => {
    const text = 'Visit https://bit.ly/x then send gift cards immediately.';
    const analysis = analyze(text, 'en');
    const { drill } = defang(text, analysis);
    const gift = drill.spans.find((s) => s.tactic === 'payment_request')!;
    expect(drill.text.slice(gift.start, gift.end)).toBe('gift cards');
    const link = drill.spans.find((s) => s.tactic === 'link_or_app_install')!;
    expect(drill.text.slice(link.start, link.end)).toMatch(/^https:\/\/short-link\.example\.invalid\//);
  });

  it('is deterministic for the same text and seed', () => {
    const text = REAL_LOOKING[2];
    expect(defang(text).drill).toEqual(defang(text).drill);
    expect(defang(text, analyze(text), { seed: 1 }).drill.text).not.toBe(defang(text, analyze(text), { seed: 2 }).drill.text);
  });

  it('marks low-risk messages as legitimate drills without spans', () => {
    const { drill } = defang('Hi Mom, see you at dinner on Sunday.');
    expect(drill.isScam).toBe(false);
    expect(drill.spans).toEqual([]);
    expect(drill.source).toBe('from_message');
  });
});
