import type { Lang } from './engine/taxonomy.ts';
import { LOCALES } from './i18n/index.ts';

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

/** Best installed voice for a language: exact locale first, then any voice of that language. */
export function pickVoice(voices: readonly SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice | undefined {
  const locale = LOCALES[lang].toLowerCase();
  const norm = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-');
  const ofLang = voices.filter((v) => norm(v).split('-')[0] === lang);
  return ofLang.find((v) => norm(v) === locale && v.localService) ?? ofLang.find((v) => norm(v) === locale) ?? ofLang.find((v) => v.localService) ?? ofLang[0];
}

// Holding a reference keeps Chrome from garbage-collecting a long utterance
// mid-speech, which would drop its `end` event.
let current: SpeechSynthesisUtterance | null = null;

/** Speak text in the given language; cancels anything already speaking. */
export function speak(text: string, lang: Lang, onEnd: () => void): void {
  const synth = window.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = LOCALES[lang];
  const voice = pickVoice(synth.getVoices(), lang);
  if (voice) utterance.voice = voice;
  utterance.rate = 0.9;
  utterance.onend = utterance.onerror = () => {
    if (current === utterance) current = null;
    onEnd();
  };
  current = utterance;
  synth.speak(utterance);
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
  current = null;
}
