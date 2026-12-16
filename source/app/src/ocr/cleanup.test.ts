import { describe, expect, it } from 'vitest';
import { cleanOcrText, isNoiseLine } from './cleanup.ts';
import { ocrLanguages } from './config.ts';

describe('isNoiseLine', () => {
  it.each([
    '오후 3:12',
    '오늘 오후 3:12',
    '1 오후 3:12',
    '2026년 12월 16일 수요일',
    '12월 16일 (화)',
    '3:12 PM',
    'Today 3:12 PM',
    'Yesterday',
    'Mon, Dec 15, 3:12 PM',
    'Hoy, 15:12',
    'Ayer 3:12 p. m.',
    '15 de diciembre de 2026',
    'Delivered',
    'Read 3:12 PM',
    'Leído',
    '읽음',
    'Text Message • Today 3:12 PM',
    'Text Message',
    'Mensaje de texto',
    '문자 메시지',
    '9:41 5G 87%',
    '9:41 56 87%',
    '< ©',
    '|',
    'W,',
  ])('drops %s', (line) => {
    expect(isNoiseLine(line)).toBe(true);
  });

  it.each([
    'Pay $3.50 today',
    'Read the attached notice',
    'Delivered to your door at 3:12 PM, signed by J.',
    '오후 3시까지 입금하세요',
    'Hoy vence tu factura',
    'Call 555-0123',
    '12',
    'SMS code: 482913',
    '네',
    'Hi',
  ])('keeps %s', (line) => {
    expect(isNoiseLine(line)).toBe(false);
  });
});

describe('cleanOcrText', () => {
  it('removes messenger chrome and re-flows wrapped bubble lines', () => {
    const raw = [
      '9:41 5G 87%',
      '<',
      'Text Message',
      'Today 3:12 PM',
      '',
      'USPS: Your package could not',
      'be delivered. Update your',
      'address: https://usps.example.invalid',
      '',
      'Delivered',
    ].join('\n');
    expect(cleanOcrText(raw)).toBe('USPS: Your package could not be delivered. Update your address: https://usps.example.invalid');
  });

  it('keeps separate bubbles as paragraphs and strips trailing Korean times', () => {
    const raw = '오늘 오후 3:12\n\n[국제발신] 고객님 계좌가\n정지되었습니다 오후 3:12\n\n지금 확인하세요 1 오후 3:13\n\n읽음';
    expect(cleanOcrText(raw)).toBe('[국제발신] 고객님 계좌가 정지되었습니다\n\n지금 확인하세요');
  });

  it('strips bubble-edge bars and normalizes spaces, leaving message text unchanged', () => {
    expect(cleanOcrText('| Hola,\u00a0mamá  |\nHoy 15:12\n')).toBe('Hola, mamá');
    expect(cleanOcrText('< 010-0000-4821\n\n오늘 오후 3:12')).toBe('010-0000-4821');
    expect(cleanOcrText('아빠한테는 말하지 마. ㅇ')).toBe('아빠한테는 말하지 마.');
    expect(cleanOcrText('ㅋㅋ 알았어')).toBe('ㅋㅋ 알았어');
    const message = 'Your code is 482913. Never share it.';
    expect(cleanOcrText(message)).toBe(message);
  });

  it('rejoins a link wrapped across lines without adding a space', () => {
    const raw = 'Update your address here:\nhttps://usps-\nredeliver.example.invalid/track within\n12 hours';
    expect(cleanOcrText(raw)).toBe('Update your address here: https://usps-redeliver.example.invalid/track within 12 hours');
    expect(cleanOcrText('Call us -\nnow')).toBe('Call us - now');
    // A misread slash still counts as a link.
    expect(cleanOcrText('https:/[usps-\nredeliver.example.invalid')).toBe('https:/[usps-redeliver.example.invalid');
  });

  it('joins blocks split inside a link or a sentence, and reads a lone bar before a word as "I"', () => {
    expect(cleanOcrText('주소를 수정해 주세요 https://cj-\n\ndelivery.example.invalid/kr')).toBe('주소를 수정해 주세요 https://cj-delivery.example.invalid/kr');
    expect(cleanOcrText('or your package will\n\nbe returned to sender.')).toBe('or your package will be returned to sender.');
    expect(cleanOcrText('Hi Mom.\n\nCall me later.')).toBe('Hi Mom.\n\nCall me later.');
    expect(cleanOcrText("I'm in trouble. | was in a car accident and | need help.")).toBe("I'm in trouble. I was in a car accident and I need help.");
  });

  it('returns an empty string for chrome only', () => {
    expect(cleanOcrText('9:41\nDelivered\n\n오후 3:12')).toBe('');
  });
});

describe('ocrLanguages', () => {
  it('puts the UI language first and adds English', () => {
    expect(ocrLanguages('ko')).toEqual(['kor', 'eng']);
    expect(ocrLanguages('es')).toEqual(['spa', 'eng']);
    expect(ocrLanguages('en')).toEqual(['eng']);
  });
});
