import { describe, expect, it } from 'vitest';
import { analyze, detectLang, fuseRisk, LANGS, mergeSpans, toSegments, type EvidenceSpan } from './index.ts';
import { ALL_DRILLS } from '../gym/bank/index.ts';
import { SAMPLE_MESSAGES } from './samples.ts';

describe('analyze on realistic samples', () => {
  for (const lang of LANGS) {
    const samples = SAMPLE_MESSAGES.filter((s) => s.lang === lang);

    it(`has at least 5 ${lang} samples including a legitimate one`, () => {
      expect(samples.length).toBeGreaterThanOrEqual(5);
      expect(samples.some((s) => !s.isScam)).toBe(true);
    });

    for (const sample of samples) {
      it(`${sample.id}: ${sample.isScam ? 'flags the scam' : 'stays low for a legitimate message'}`, () => {
        const r = analyze(sample.text);
        expect(r.lang).toBe(lang);
        if (sample.isScam) {
          expect(r.risk).not.toBe('low');
          for (const t of sample.tactics) expect(r.tactics).toContain(t);
          expect(r.explanations.length).toBe(r.tactics.length);
        } else {
          expect(r.risk).toBe('low');
          expect(r.ruleScore).toBeLessThan(0.3);
        }
      });
    }
  }
});

describe('lexicon coverage of common scripts', () => {
  const cases: [string, 'en' | 'ko' | 'es', string, string][] = [
    ['Go to the store and buy three prepaid Visa cards.', 'en', 'payment_request', 'prepaid'],
    ['Your grandson needs you to post his bond today.', 'en', 'payment_request', 'bond'],
    ['Deposit the cash at the nearest Bitcoin ATM.', 'en', 'payment_request', 'Bitcoin ATM'],
    ['Do not discuss this with your family or your bank.', 'en', 'secrecy_isolation', 'Do not discuss'],
    ['This call is strictly confidential.', 'en', 'secrecy_isolation', 'confidential'],
    ['Please remain on the line while we connect you.', 'en', 'secrecy_isolation', 'on the line'],
    ['Install ScreenConnect so we can fix it.', 'en', 'link_or_app_install', 'ScreenConnect'],
    ['편의점에서 구글플레이 카드 사서 핀번호 찍어 보내줘', 'ko', 'payment_request', '카드'],
    ['보석금 500만원을 오늘 안에 입금하셔야 합니다', 'ko', 'payment_request', '입금'],
    ['가까운 비트코인 ATM에 현금을 넣으세요', 'ko', 'payment_request', 'ATM'],
    ['가족이나 은행과 상의하지 마세요', 'ko', 'secrecy_isolation', '상의하지'],
    ['통화를 계속 유지하세요', 'ko', 'secrecy_isolation', '유지'],
    ['팀뷰어를 받아 주세요', 'ko', 'link_or_app_install', '팀뷰어'],
    ['Compre dos tarjetas de prepago y envíeme los códigos.', 'es', 'payment_request', 'prepago'],
    ['Debe pagar la fianza hoy para que su hijo salga.', 'es', 'payment_request', 'fianza'],
    ['Ingrese el efectivo en un cajero de bitcoin.', 'es', 'payment_request', 'bitcoin'],
    ['No hable de esto con nadie.', 'es', 'secrecy_isolation', 'nadie'],
    ['Permanezca en la línea, por favor.', 'es', 'secrecy_isolation', 'línea'],
  ];
  for (const [text, lang, tactic, word] of cases) {
    it(`${lang}: ${tactic} in "${text}"`, () => {
      const span = analyze(text, lang).spans.find((s) => s.tactic === tactic);
      expect(span?.text).toContain(word);
    });
  }

  it('does not treat routine nouns as payment demands or prizes', () => {
    const quiet: [string, 'en' | 'ko' | 'es', string][] = [
      ['설문 참여 감사 표시로 모바일 상품권을 전달드립니다.', 'ko', 'payment_request'],
      ['충전 수수료 3.3%, 연회비 없음', 'ko', 'payment_request'],
      ['정기예금 금리 안내 및 고객 감사 이벤트', 'ko', 'prize_or_too_good'],
      ['요기요 2천원 추가 쿠폰 당첨!', 'ko', 'prize_or_too_good'],
      ['He tenido que pagar el cargo del alquiler.', 'es', 'payment_request'],
      ['El Tribunal Supremo publicó la sentencia.', 'es', 'link_or_app_install'],
    ];
    for (const [text, lang, tactic] of quiet) {
      expect(analyze(text, lang).spans.filter((s) => s.tactic === tactic), text).toEqual([]);
    }
  });
});

describe('analyze on the hand-annotated drill bank', () => {
  it('raises risk for every scam drill and stays low for every legitimate drill', () => {
    for (const d of ALL_DRILLS) {
      const r = analyze(d.text);
      expect(r.lang, d.id).toBe(d.lang);
      expect(r.risk === 'low', d.id).toBe(!d.isScam);
    }
  });
});

describe('evidence spans', () => {
  it('are UTF-16 offsets into the original text', () => {
    for (const sample of SAMPLE_MESSAGES) {
      const r = analyze(sample.text);
      for (const s of r.spans) {
        expect(s.start).toBeGreaterThanOrEqual(0);
        expect(s.end).toBeLessThanOrEqual(sample.text.length);
        expect(s.end).toBeGreaterThan(s.start);
        expect(sample.text.slice(s.start, s.end)).toBe(s.text);
      }
    }
  });

  it('stay correct after astral characters (emoji take two UTF-16 units)', () => {
    const text = '🚨📦 USPS: your package will be returned to sender. Pay the redelivery fee immediately.';
    const r = analyze(text, 'en');
    const urgent = r.spans.find((s) => s.text.toLowerCase() === 'immediately');
    expect(urgent).toBeDefined();
    expect(urgent!.start).toBe(text.indexOf('immediately'));
    for (const s of r.spans) expect(text.slice(s.start, s.end)).toBe(s.text);
  });

  it('never overlap within the same tactic after merging', () => {
    for (const sample of SAMPLE_MESSAGES) {
      const spans = analyze(sample.text).spans;
      for (const a of spans) {
        for (const b of spans) {
          if (a === b || a.tactic !== b.tactic) continue;
          expect(a.end <= b.start || b.end <= a.start).toBe(true);
        }
      }
    }
  });

  it('mergeSpans unions overlapping spans of one tactic and keeps the max weight', () => {
    const text = 'act now act now';
    const spans: EvidenceSpan[] = [
      { start: 0, end: 7, tactic: 'urgency', source: 'rule', weight: 0.5, text: '' },
      { start: 4, end: 11, tactic: 'urgency', source: 'rule', weight: 0.8, text: '' },
      { start: 4, end: 7, tactic: 'payment_request', source: 'rule', weight: 0.3, text: '' },
    ];
    const merged = mergeSpans(text, spans);
    const urgency = merged.filter((s) => s.tactic === 'urgency');
    expect(urgency).toEqual([{ start: 0, end: 11, tactic: 'urgency', source: 'rule', weight: 0.8, text: 'act now act' }]);
    expect(merged.some((s) => s.tactic === 'payment_request')).toBe(true);
  });

  it('toSegments covers the whole text without gaps', () => {
    const sample = SAMPLE_MESSAGES.find((s) => s.id === 'ko-prosecutor')!;
    const r = analyze(sample.text);
    const segments = toSegments(sample.text, r.spans);
    expect(segments.map((s) => s.text).join('')).toBe(sample.text);
    expect(segments.some((s) => s.tactics.includes('payment_request'))).toBe(true);
  });

  it('excludes lexicon hits inside URLs and email addresses', () => {
    const text = 'Write to help@paypal-support.example.invalid or open https://example.invalid/login/verify';
    const r = analyze(text, 'en');
    expect(r.spans.filter((s) => s.tactic === 'authority_impersonation')).toEqual([]);
    expect(r.spans.filter((s) => s.tactic === 'credential_request')).toEqual([]);
  });
});

describe('safety advice in legitimate messages', () => {
  it('drops "never share this code" from evidence', () => {
    const r = analyze('Your code is 123456. Never share this code with anyone.', 'en');
    expect(r.tactics).not.toContain('secrecy_isolation');
    expect(r.risk).toBe('low');
  });

  it('still flags a request to read the code back', () => {
    const r = analyze('This is your bank. We sent you a code, read me the code now so we can cancel the fraudulent charge.', 'en');
    expect(r.tactics).toContain('credential_request');
    expect(r.risk).not.toBe('low');
  });
});

describe('scoring refinements', () => {
  it('does not treat a prize value as a request for money', () => {
    const r = analyze('Congratulations! You have won a guaranteed £1000 cash prize. To claim call 09098790123 now.', 'en');
    expect(r.tactics).toContain('prize_or_too_good');
    expect(r.tactics).not.toContain('payment_request');
    expect(r.risk).not.toBe('low');
  });

  it('flags a foreign premium-rate number quoted without its country code', () => {
    const r = analyze('Ha ganado un premio. Llame al 09098790123 para reclamarlo.', 'es');
    expect(r.phones[0]?.flags).toContain('premium_rate');
    expect(r.risk).not.toBe('low');
  });

  it('does not read "sin embargo" (however) as a seizure threat', () => {
    expect(analyze('Sin embargo, mañana no puedo ir a la reunión.', 'es').tactics).not.toContain('urgency');
  });

  it('keeps a routine Korean card approval notice low', () => {
    const r = analyze('[Web발신] 신한카드(1234)승인 홍*동님 45,000원 일시불 03/14 12:31 스타벅스 누적 312,000원', 'ko');
    expect(r.risk).toBe('low');
    expect(r.tactics).not.toContain('payment_request');
  });

  it('matches a phrase that an SMS client wrapped onto two lines', () => {
    const r = analyze('아빠 지금 상품권이 필요한데 대신\n먼저 구매해줄 수 있어?', 'ko');
    const span = r.spans.find((s) => s.tactic === 'payment_request');
    expect(span?.text).toBe('대신\n먼저 구매');
  });

  it('keeps a Korean one-time code delivery low, also with a confident classifier', () => {
    const r = analyze('[Web발신] [본인확인] 인증번호 [885183]를 입력해 주세요.', 'ko');
    expect(r.risk).toBe('low');
    expect(fuseRisk(r.ruleScore, 0.99, 'ko').risk).toBe('low');
  });
});

describe('detectLang', () => {
  it('detects Korean, Spanish and English', () => {
    expect(detectLang('엄마 나 폰 고장났어 이 번호로 연락해')).toBe('ko');
    expect(detectLang('Hola mamá, cambié de número. ¿Me haces un Bizum?')).toBe('es');
    expect(detectLang('Hi Grandma, it is me. I need help.')).toBe('en');
    expect(detectLang('12345')).toBe('en');
  });

  it('treats a Korean text with an English brand name as Korean', () => {
    expect(detectLang('[Web발신] Amazon 해외결제 승인 879,000원')).toBe('ko');
  });
});

describe('fuseRisk', () => {
  it('uses the rule score alone when no model score is available', () => {
    for (const lang of LANGS) {
      expect(fuseRisk(0.2, null, lang)).toEqual({ score: 0.2, risk: 'low' });
      expect(fuseRisk(0.7, null, lang).risk).toBe('high');
    }
  });

  it('weights the stronger signal more when the classifier counts', () => {
    expect(fuseRisk(0.9, 0.9, 'en').risk).toBe('high');
    expect(fuseRisk(0.3, 0.8, 'ko').score).toBeCloseTo(0.6 * 0.8 + 0.4 * 0.3);
    expect(fuseRisk(0.05, 0.1, 'en').risk).toBe('low');
  });

  it('lets a very confident classifier raise risk alone in English and Spanish only', () => {
    expect(fuseRisk(0.05, 0.95, 'en').risk).toBe('medium');
    expect(fuseRisk(0, 0.95, 'es').risk).toBe('medium');
    // Below the operating threshold, a classifier without rule support cannot raise risk.
    expect(fuseRisk(0.05, 0.85, 'en')).toEqual({ score: 0.05, risk: 'low' });
    // Korean: the classifier is too often confident on genuine notices to act alone.
    expect(fuseRisk(0.05, 0.999, 'ko')).toEqual({ score: 0.05, risk: 'low' });
  });

  it('lets the classifier strengthen rule evidence in every language', () => {
    for (const lang of LANGS) {
      expect(fuseRisk(0.25, 0.6, lang).risk).toBe('medium');
      expect(fuseRisk(0.25, 0.99, lang).score).toBeCloseTo(0.6 * 0.99 + 0.4 * 0.25);
      expect(fuseRisk(0.5, 0.99, lang).risk).toBe('high');
    }
  });

  it('never lowers the rule risk', () => {
    for (const lang of LANGS) {
      expect(fuseRisk(0.65, 0.01, lang)).toEqual({ score: 0.65, risk: 'high' });
      expect(fuseRisk(0.35, 0.2, lang).risk).toBe('medium');
    }
  });

  it('is applied by analyze when a model score is passed', () => {
    const r = analyze('Hello, how are you?', 'en', { modelScore: 0.95 });
    expect(r.modelScore).toBe(0.95);
    expect(r.risk).toBe('medium');
  });
});
