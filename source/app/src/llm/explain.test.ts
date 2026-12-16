import { describe, expect, it } from 'vitest';
import { buildMessages, discardStats, maskEvidence, recordOutcome, stripThinking, validateExplanation, type ExplainInput } from './explain.ts';

const input: ExplainInput = {
  lang: 'en',
  tactics: ['urgency', 'payment_request', 'link_or_app_install'],
  evidence: [
    { tactic: 'urgency', text: 'within 24 hours' },
    { tactic: 'payment_request', text: 'buy gift cards' },
    { tactic: 'link_or_app_install', text: 'https://ezpass-toll.example.invalid/pay' },
  ],
};
const good =
  'This message rushes you with a deadline of 24 hours so you act before thinking. It asks you to buy gift cards, which real agencies never request. Before doing anything, call the organization on a number you already know.';

describe('plain-words prompt', () => {
  it('contains the tactics and quotes, never the links or long numbers', () => {
    const [system, user] = buildMessages(input);
    expect(system.content).toContain('three short, different sentences in English');
    expect(user.content).toContain('"within 24 hours"');
    expect(user.content).toContain('"buy gift cards"');
    expect(user.content).not.toContain('ezpass-toll');
    expect(user.content).toContain('[link]');
    expect(maskEvidence('call +1 (415) 555-2671 now')).toBe('call [number] now');
  });
});

describe('plain-words validation', () => {
  it('accepts a grounded explanation', () => {
    expect(validateExplanation(good, input, 'high')).toEqual({ ok: true, text: good });
    expect(validateExplanation(`<think>\n\n</think>\n\n${good}`, input, 'high').ok).toBe(true);
    expect(stripThinking('<think>x</think> hi')).toBe('hi');
    expect(validateExplanation('1. It rushes you with a deadline.\n2. "buy gift cards" is a warning sign.\n3. Do not reply; ask your family first.', input, 'high').ok).toBe(true);
  });

  const bad: [string, string][] = [
    ['url', `${good} Visit www.ezpass-help.com for details.`],
    ['url', `${good} Go to secure-pay.top now.`],
    ['phone', `${good} Call 1-800-555-0199.`],
    ['number', good.replace('24 hours', '48 hours')],
    ['number', `${good} Scammers took $500 last year.`],
    ['contradiction', 'This message looks safe and you can relax about it. It mentions a deadline. Nothing to worry about here.'],
    ['contradiction', 'It is not a scam, just a reminder from your toll company. Pay as requested. That is all.'],
    ['empty', '   '],
    ['too_long', good.repeat(5)],
    ['repetition', 'These signs point to a scam. These signs point to a scam. Ask your family first.'],
    ['language', '이 메시지는 서두르게 만듭니다. 상품권을 사라고 합니다. 가족과 먼저 상의하세요.'],
    ['unsafe_advice', 'The message rushes you with a deadline. Gift cards are a warning sign. Reply to the sender to ask more.'],
    ['unsafe_advice', 'The message rushes you with a deadline. Gift cards are a warning sign. You can pay if you are sure.'],
  ];
  for (const [reason, text] of bad) {
    it(`discards: ${reason} (${text.slice(0, 40)}…)`, () => {
      expect(validateExplanation(text, input, 'high')).toEqual({ ok: false, reason });
    });
  }

  it('discards a certain-scam claim when the risk is low', () => {
    const low: ExplainInput = { lang: 'en', tactics: ['prize_or_too_good'], evidence: [{ tactic: 'prize_or_too_good', text: 'congratulations' }] };
    expect(validateExplanation('This is definitely a scam. It congratulates you. Delete it now please.', low, 'low')).toEqual({ ok: false, reason: 'contradiction' });
  });

  it('checks Korean and Spanish outputs too', () => {
    const ko: ExplainInput = { lang: 'ko', tactics: ['payment_request'], evidence: [{ tactic: 'payment_request', text: '상품권 사서 보내' }] };
    expect(validateExplanation('상품권을 사서 보내라는 말은 돈을 빼앗으려는 수법입니다. 진짜 가족이나 기관은 이렇게 요구하지 않습니다. 먼저 알고 있던 번호로 가족에게 전화해 확인하세요.', ko, 'high').ok).toBe(true);
    expect(validateExplanation('이 메시지는 안전합니다. 걱정할 필요가 없습니다. 그냥 무시하세요.', ko, 'high')).toEqual({ ok: false, reason: 'contradiction' });
    expect(validateExplanation('상품권을 사서 보내라는 말은 위험합니다. 진짜 가족은 이렇게 요구하지 않습니다. Do not reply or click.', ko, 'high')).toEqual({ ok: false, reason: 'language' });
    const es: ExplainInput = { lang: 'es', tactics: ['urgency'], evidence: [{ tactic: 'urgency', text: 'urgente' }] };
    expect(validateExplanation('Te presiona para actuar ya. Dice “urgente” para que no pienses. Por lo tanto, no debes responder ni hacer clic.', es, 'medium').ok).toBe(true);
    expect(validateExplanation('El mensaje parece seguro y no tiene nada raro. Puedes responder. No pasa nada.', es, 'medium')).toEqual({ ok: false, reason: 'contradiction' });
    expect(validateExplanation('Te presiona para actuar ya. Dice “urgente” para que no pienses. Puedes responder diciendo que sí.', es, 'medium')).toEqual({ ok: false, reason: 'unsafe_advice' });
    expect(validateExplanation('Te presiona para actuar ya. Dice “urgente” para que no pienses. No respondas ni hagas clic; consulta con tu familia.', es, 'medium').ok).toBe(true);
    expect(validateExplanation('It asks you to pay with gift cards. "buy gift cards" is a warning sign. Do not reply or click; ask your family.', input, 'high').ok).toBe(true);
  });

  it('counts outcomes in memory', () => {
    const before = { ...discardStats };
    recordOutcome({ ok: true });
    recordOutcome({ ok: false, reason: 'url' });
    expect(discardStats.generated).toBe(before.generated + 2);
    expect(discardStats.discarded).toBe(before.discarded + 1);
    expect(discardStats.reasons.url).toBeGreaterThanOrEqual(1);
  });
});
