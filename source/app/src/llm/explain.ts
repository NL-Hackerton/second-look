import type { RiskLevel } from '../engine/index.ts';
import { TAXONOMY, type Lang, type TacticId } from '../engine/taxonomy.ts';

/**
 * Optional plain-words explanation written by a small on-device language
 * model (WebLLM). Pure functions only: the prompt is built from the detected
 * tactics and quoted evidence, never from the whole message, and every output
 * is validated before it is shown. Anything that fails is discarded and the
 * template explanation is shown instead.
 */

/** WebLLM prebuilt model id (`prebuiltAppConfig` of @mlc-ai/web-llm 0.2.89, mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC on Hugging Face). */
export const LLM_MODEL_ID = 'Qwen3.5-0.8B-q4f16_1-MLC';

export interface ExplainInput {
  lang: Lang;
  /** Detected tactics, strongest first. */
  tactics: readonly TacticId[];
  /** Quoted evidence per tactic (the strongest span of each). */
  evidence: readonly { tactic: TacticId; text: string }[];
}

const LANGUAGE_NAME: Record<Lang, string> = { en: 'English', ko: 'Korean', es: 'Spanish' };
const MAX_QUOTE = 80;
const MAX_OUTPUT = 700;

/** Links and long digit runs never reach the model: they are replaced with placeholders. */
export function maskEvidence(text: string): string {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?/giu, '[link]')
    .replace(/\+?\d[\d\s().-]{4,}\d/gu, '[number]')
    .slice(0, MAX_QUOTE);
}

export function buildMessages(input: ExplainInput): { role: 'system' | 'user'; content: string }[] {
  const language = LANGUAGE_NAME[input.lang];
  const lines = input.tactics.map((tactic) => {
    const quotes = input.evidence.filter((e) => e.tactic === tactic).map((e) => `"${maskEvidence(e.text)}"`);
    return `- ${TAXONOMY[tactic].name.en}: ${TAXONOMY[tactic].definition.en}${quotes.length ? ` Quoted words: ${quotes.join(', ')}` : ''}`;
  });
  return [
    {
      role: 'system',
      content:
        `You explain scam warning signs to an older adult in plain, calm words. Write exactly three short, different sentences in ${language}, as one paragraph, not a list. ` +
        'First say what the message is pushing the reader to do. Then say why that is a warning sign, quoting one of the quoted words. ' +
        'Finally give one safe thing to do: do not reply or click, and check with family or call the organization on a number they already know. ' +
        'Use only the warning signs and quoted words you are given. Do not write any link, website, phone number, digit or number. Do not say the message is safe.',
    },
    { role: 'user', content: `Warning signs found in a message:\n${lines.join('\n')}\n\nWrite the three sentences in ${language}.` },
  ];
}

export type DiscardReason = 'empty' | 'too_long' | 'repetition' | 'url' | 'phone' | 'number' | 'contradiction' | 'unsafe_advice' | 'language';

const URL_RE = /(?:https?:\/\/|www\.)\S+|\b[\w-]+\.(?:com|net|org|info|co|io|kr|es|mx|xyz|top|shop|online|app|link|ly|me)\b/iu;
const PHONE_RE = /\+?\d[\d\s().-]{6,}\d/u;
const NUMBER_RE = /\d+(?:[.,]\d+)*/gu;

/** Phrases that call the message safe; any of them contradicts a medium or high risk. */
const SAFE_CLAIMS: Record<Lang, RegExp> = {
  en: /\b(?:is|looks|seems|appears)\s+(?:safe|legitimate|genuine|real|harmless|trustworthy)\b|\bnot\s+a\s+scam\b|\bno\s+(?:need\s+to\s+worry|warning\s+signs?|risk)\b|\byou can trust\b/iu,
  ko: /안전한\s?(?:메시지|문자)|안전합니다|사기가\s?아닙|정상적인\s?(?:메시지|문자)|믿으셔도|걱정하지\s?않으셔도|위험\s?신호가\s?없/u,
  es: /\b(?:es|parece)\s+(?:segur[oa]|leg[ií]tim[oa]|real|confiable|inofensiv[oa])\b|\bno\s+es\s+una\s+estafa\b|\bno\s+hay\s+(?:riesgo|se[nñ]ales)\b|\bpuede(?:s)?\s+confiar\b/iu,
};

/** Phrases that state the message is certainly a scam; they contradict a low risk. */
const SCAM_CLAIMS: Record<Lang, RegExp> = {
  en: /\b(?:is|this is)\s+(?:definitely\s+|certainly\s+|clearly\s+)?a\s+scam\b|\bfraudulent\b/iu,
  ko: /사기입니다|사기\s?문자입니다|확실한\s?사기/u,
  es: /\bes\s+(?:definitivamente\s+|claramente\s+)?una\s+estafa\b|\bfraudulent[oa]\b/iu,
};

/**
 * Advice to engage with the sender: a sentence that starts with, or tells the
 * reader they should or can, reply, click, pay or call back. Descriptions
 * ("it asks you to pay") and negations ("Do not reply", "답장하지 마세요",
 * "No respondas") pass.
 */
const UNSAFE_ADVICE: Record<Lang, RegExp> = {
  en: /(?:^|[.!?:]\s+|\n|\b(?:you should|you can|you may|please|go ahead and|just)\s+)(?:reply|respond|click|tap|pay|send|call (?:the|this|that) number)\b/iu,
  ko: /(?:답장|회신|응답|클릭|송금|입금|결제)(?:하세요|해 ?주세요|하십시오|하시면 ?됩니다)|링크를 ?(?:누르세요|여세요)/u,
  es: /(?:^|[.!?:]\s+|\n|(?<!\bno\s)\b(?:puedes|debes|deber[ií]as|por favor)\s+)(?:responde[rs]?|responda|contesta|conteste|contestar|haz clic|haga clic|hacer clic|paga|pague|pagar|env[ií]a|env[ií]e)\b/iu,
};

/** Remove a thinking block and list markers ("1.", "-") the model may emit. */
export function stripThinking(text: string): string {
  return text
    .replace(/<think>[\s\S]*?<\/think>/giu, '')
    .replace(/<\/?think>/giu, '')
    .replace(/^\s*(?:\d[.)]|[-*•])\s+/gmu, '')
    .trim();
}

/**
 * Check a model output. Discard it if it contains any link or phone number,
 * any number that is not in the quoted evidence, a statement that contradicts
 * the risk level, the wrong language, or nothing usable.
 */
export function validateExplanation(raw: string, input: ExplainInput, risk: RiskLevel): { ok: true; text: string } | { ok: false; reason: DiscardReason } {
  const text = stripThinking(raw);
  if (text.length < 20) return { ok: false, reason: 'empty' };
  if (text.length > MAX_OUTPUT) return { ok: false, reason: 'too_long' };
  // Small models sometimes loop: a repeated sentence or a run-on list is not a usable explanation.
  const sentences = text
    .split(/(?<=[.!?。])\s+|\n+/u)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (sentences.length > 5 || new Set(sentences).size < sentences.length) return { ok: false, reason: 'repetition' };
  if (URL_RE.test(text)) return { ok: false, reason: 'url' };
  if (PHONE_RE.test(text)) return { ok: false, reason: 'phone' };
  const allowed = new Set(input.evidence.flatMap((e) => maskEvidence(e.text).match(NUMBER_RE) ?? []));
  for (const n of text.match(NUMBER_RE) ?? []) if (!allowed.has(n)) return { ok: false, reason: 'number' };
  if (risk !== 'low' && SAFE_CLAIMS[input.lang].test(text)) return { ok: false, reason: 'contradiction' };
  if (risk === 'low' && SCAM_CLAIMS[input.lang].test(text)) return { ok: false, reason: 'contradiction' };
  if (UNSAFE_ADVICE[input.lang].test(text)) return { ok: false, reason: 'unsafe_advice' };
  const hangul = (text.match(/[\uac00-\ud7af]/gu) ?? []).length;
  const letters = (text.match(/\p{L}/gu) ?? []).length;
  // Korean output must be mostly Hangul and carry no English sentence; English and Spanish carry no Hangul.
  if (input.lang === 'ko' ? hangul < letters * 0.5 || /[A-Za-z]+(?:\s+[A-Za-z]+){3,}/u.test(text) : hangul > 0) return { ok: false, reason: 'language' };
  return { ok: true, text };
}

/** In-memory discard counts for this page session (never stored or sent). */
export const discardStats = {
  generated: 0,
  discarded: 0,
  reasons: {} as Partial<Record<DiscardReason, number>>,
};

export function recordOutcome(result: { ok: true } | { ok: false; reason: DiscardReason }): void {
  discardStats.generated++;
  if (!result.ok) {
    discardStats.discarded++;
    discardStats.reasons[result.reason] = (discardStats.reasons[result.reason] ?? 0) + 1;
  }
}
