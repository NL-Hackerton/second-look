import { describeLinkFlag, describePhoneFlag, explainTactic } from './explain.ts';
import { BENIGN, detectLang, LEXICONS, MITIGATING, SIGNALS } from './lexicon/index.ts';
import { extractEmails, extractLinks, suspiciousFlags, type LinkInfo } from './links.ts';
import { extractPhones, SUSPICIOUS_PHONE_FLAGS, type PhoneFlag, type PhoneInfo } from './phones.ts';
import { TACTIC_IDS, type Lang, type TacticId } from './taxonomy.ts';

export type SpanSource = 'rule' | 'model';
export type RiskLevel = 'low' | 'medium' | 'high';

export interface EvidenceSpan {
  /** UTF-16 start offset into the original text (inclusive). */
  start: number;
  /** UTF-16 end offset into the original text (exclusive). */
  end: number;
  tactic: TacticId;
  source: SpanSource;
  /** Evidence strength 0..1. */
  weight: number;
  /** `text.slice(start, end)` of the original text. */
  text: string;
}

export interface Explanation {
  tactic: TacticId;
  text: string;
}

/** Analysis result (AD-2). Every UI, drill, and evaluation path uses this shape. */
export interface AnalysisResult {
  lang: Lang;
  spans: EvidenceSpan[];
  links: LinkInfo[];
  phones: PhoneInfo[];
  /** Rule-engine risk 0..1. */
  ruleScore: number;
  /** Classifier probability of `scam`, or null when the model is not loaded. */
  modelScore: number | null;
  risk: RiskLevel;
  /** Tactics present, strongest first. */
  tactics: TacticId[];
  explanations: Explanation[];
}

export interface AnalyzeOptions {
  /** Classifier probability of `scam` to fuse with the rule score. */
  modelScore?: number | null;
}

/** Score cut-offs shared by rule-only and fused risk. */
export const RISK_THRESHOLDS = { medium: 0.3, high: 0.6 } as const;

/**
 * Evidence-to-score curve: a Hill function e² / (e² + K) so that one weak
 * phrase stays low, two clear tactics reach medium, three or more reach high.
 */
const HILL_K = 1.5;
/** Cap on the strength of a single tactic, so one tactic alone cannot dominate. */
const TACTIC_CAP = 0.95;
/** Evidence multiplier when the message contains safety advice. */
const MITIGATION_FACTOR = 0.75;
/**
 * Cap on the summed weight of non-tactic signals, so fine print alone stays
 * low. Negative signals (markers of genuine senders) subtract.
 */
const SIGNAL_CAP = 0.6;
/** Evidence multiplier for a routine-notification format without links. */
const BENIGN_FACTOR = 0.5;
/**
 * Long texts (newsletters, notices) collect incidental keyword hits; beyond
 * this many characters evidence is diluted by `LENGTH_SCALE / (LENGTH_SCALE + excess)`.
 */
const LENGTH_DAMPING_START = 150;
const LENGTH_SCALE = 400;
/**
 * Evidence per suspicious phone flag (default 0.25). A premium-rate line
 * plus an instruction to call it is enough for medium risk.
 */
const PHONE_FLAG_WEIGHT: Partial<Record<PhoneFlag, number>> = { premium_rate: 0.45, international_premium: 0.45 };
/** Cap on the evidence from one phone number. */
const PHONE_CAP = 0.5;
/** Korean carrier tag shown on texts sent from abroad. */
const KO_INTERNATIONAL_TAG = /\[(?:국제발신|해외발신|국외발신)\]/u;

const COMPILED: Record<Lang, { tactic: TacticId; weight: number; re: RegExp }[]> = {
  en: compile('en'),
  ko: compile('ko'),
  es: compile('es'),
};

const COMPILED_SIGNALS: Record<Lang, { id: string; weight: number; re: RegExp }[]> = {
  en: compileSignals('en'),
  ko: compileSignals('ko'),
  es: compileSignals('es'),
};

function compileSignals(lang: Lang) {
  return SIGNALS[lang].map((s) => ({ id: s.id, weight: s.weight, re: new RegExp(s.pattern.source, `${s.pattern.flags.replace('g', '')}g`) }));
}

function compile(lang: Lang) {
  return LEXICONS[lang].map((p) => ({
    tactic: p.tactic,
    weight: p.weight,
    re: new RegExp(p.pattern.source, p.pattern.flags.includes('g') ? p.pattern.flags : `${p.pattern.flags}g`),
  }));
}

function riskLevel(score: number): RiskLevel {
  if (score >= RISK_THRESHOLDS.high) return 'high';
  if (score >= RISK_THRESHOLDS.medium) return 'medium';
  return 'low';
}

/**
 * Classifier score at which the classifier may raise the risk on its own, per
 * language (0.89 is the browser-runtime operating threshold in ml/RESULTS.md).
 * Korean: never. On ml/dev the classifier gives scores above 0.95 to many
 * genuine Korean notices (it was trained partly on synthetic Korean), so in
 * Korean it may only strengthen rule evidence.
 */
export const MODEL_ALONE_THRESHOLD: Record<Lang, number> = { en: 0.89, es: 0.89, ko: Number.POSITIVE_INFINITY };

/** Rule score from which the classifier may add to the rules in every language. */
export const RULE_SUPPORT = 0.2;

/**
 * Fuse rule and model scores (chosen on ml/dev only).
 * - The classifier counts when the rules already see some evidence
 *   (ruleScore >= RULE_SUPPORT) or when it is very confident in a language
 *   where that is reliable (MODEL_ALONE_THRESHOLD).
 * - When it counts, the stronger signal gets 60% of the weight:
 *   `0.6·max + 0.4·min`, so agreement is needed for the highest scores.
 * - It never lowers the rule score: the highlighted warning signs and the
 *   risk level stay consistent.
 * Without a model score the rule score is used alone.
 */
export function fuseRisk(ruleScore: number, modelScore: number | null, lang: Lang): { score: number; risk: RiskLevel } {
  if (modelScore === null) return { score: ruleScore, risk: riskLevel(ruleScore) };
  const counts = ruleScore >= RULE_SUPPORT || modelScore >= MODEL_ALONE_THRESHOLD[lang];
  const blended = 0.6 * Math.max(ruleScore, modelScore) + 0.4 * Math.min(ruleScore, modelScore);
  const score = counts ? Math.max(blended, ruleScore) : ruleScore;
  return { score, risk: riskLevel(score) };
}

/**
 * Merge overlapping or touching spans of the same tactic into one span with
 * the maximum weight. Spans of different tactics may overlap and are kept;
 * use `toSegments` for non-overlapping highlight segments.
 */
export function mergeSpans(text: string, spans: readonly EvidenceSpan[]): EvidenceSpan[] {
  const byTactic = new Map<TacticId, EvidenceSpan[]>();
  for (const s of spans) {
    const list = byTactic.get(s.tactic);
    if (list) list.push(s);
    else byTactic.set(s.tactic, [s]);
  }
  const merged: EvidenceSpan[] = [];
  for (const list of byTactic.values()) {
    list.sort((a, b) => a.start - b.start || b.end - a.end);
    let cur = { ...list[0] };
    for (const s of list.slice(1)) {
      if (s.start <= cur.end) {
        cur.end = Math.max(cur.end, s.end);
        cur.weight = Math.max(cur.weight, s.weight);
        if (s.source === 'rule') cur.source = 'rule';
      } else {
        merged.push(cur);
        cur = { ...s };
      }
    }
    merged.push(cur);
  }
  for (const s of merged) s.text = text.slice(s.start, s.end);
  return merged.sort((a, b) => a.start - b.start || b.end - a.end);
}

export interface Segment {
  start: number;
  end: number;
  text: string;
  /** Tactics covering this segment, strongest first; empty for plain text. */
  tactics: TacticId[];
}

/** Split text into non-overlapping segments annotated with covering tactics. */
export function toSegments(text: string, spans: readonly EvidenceSpan[]): Segment[] {
  const cuts = new Set<number>([0, text.length]);
  for (const s of spans) {
    cuts.add(s.start);
    cuts.add(s.end);
  }
  const points = [...cuts].sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    if (end <= start) continue;
    const covering = spans
      .filter((s) => s.start <= start && s.end >= end)
      .sort((a, b) => b.weight - a.weight)
      .map((s) => s.tactic);
    segments.push({ start, end, text: text.slice(start, end), tactics: [...new Set(covering)] });
  }
  return segments;
}

function ruleSpans(text: string, lang: Lang): EvidenceSpan[] {
  const spans: EvidenceSpan[] = [];
  for (const { tactic, weight, re } of COMPILED[lang]) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) {
      if (m[0].length === 0) continue;
      const start = m.index;
      const end = start + m[0].length;
      spans.push({ start, end, tactic, source: 'rule', weight, text: m[0] });
    }
  }
  return spans;
}

/** Summed weight (capped, may be negative) of the distinct non-tactic signals found outside `exclude` ranges. */
function signalEvidence(text: string, lang: Lang, exclude: readonly { start: number; end: number }[]): number {
  const byId = new Map<string, number>();
  for (const { id, weight, re } of COMPILED_SIGNALS[lang]) {
    if (byId.has(id) && Math.abs(byId.get(id)!) >= Math.abs(weight)) continue;
    for (const m of text.matchAll(re)) {
      const end = m.index + m[0].length;
      if (m[0].length > 0 && !exclude.some((r) => m.index < r.end && end > r.start)) {
        byId.set(id, weight);
        break;
      }
    }
  }
  let sum = 0;
  for (const w of byId.values()) sum += w;
  return Math.min(SIGNAL_CAP, sum);
}

function mitigatingRanges(text: string, lang: Lang): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (const pattern of MITIGATING[lang]) {
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
    for (const m of text.matchAll(re)) ranges.push({ start: m.index, end: m.index + m[0].length });
  }
  return ranges;
}

/**
 * Analyze a message with the rule engine (lexicon, link and phone checks)
 * and, when given, fuse a classifier score. Pure: no DOM, no network.
 */
export function analyze(text: string, lang?: Lang, options: AnalyzeOptions = {}): AnalysisResult {
  const language = lang ?? detectLang(text);
  const links = extractLinks(text);
  const addresses = [...links, ...extractEmails(text)];
  const phones = extractPhones(text, language, addresses);
  // Phrases are matched across line breaks (SMS clients wrap long texts); a
  // one-for-one replacement keeps every offset valid.
  const flat = text.replace(/[\r\n]/g, ' ');

  // Lexicon evidence, minus anything inside a URL or email address (paths and
  // mailboxes often contain "login" or a brand name).
  let spans = ruleSpans(flat, language).filter((s) => !addresses.some((l) => s.start < l.end && s.end > l.start));

  // Safety advice ("never share this code") removes overlapping evidence and
  // weakens credential evidence elsewhere in the same message.
  const mitigating = mitigatingRanges(flat, language);
  if (mitigating.length > 0) {
    spans = spans
      .filter((s) => !mitigating.some((r) => s.start < r.end && s.end > r.start))
      .map((s) => (s.tactic === 'credential_request' || s.tactic === 'secrecy_isolation' ? { ...s, weight: s.weight / 2 } : s));
  }

  // Links: a link the message pushes you toward is evidence; official,
  // flag-free links are not.
  for (const link of links) {
    const flags = suspiciousFlags(link);
    if (flags.length === 0 && link.flags.includes('official_brand_domain')) continue;
    // Each suspicious flag adds 0.2 to a base of 0.35; a direct APK download
    // (the main Korean smishing vector) adds 0.4.
    const apk = flags.includes('apk_download') ? 0.2 : 0;
    const weight = Math.min(TACTIC_CAP, 0.35 + 0.2 * flags.length + apk);
    spans.push({ start: link.start, end: link.end, tactic: 'link_or_app_install', source: 'rule', weight, text: link.url });
  }

  spans = mergeSpans(text, spans);
  // A weaker span nested inside a stronger span of another tactic is part of
  // that phrase ("policía" inside "no le diga nada a la policía"), not
  // separate evidence.
  spans = spans.filter(
    (s) => !spans.some((o) => o !== s && o.tactic !== s.tactic && o.weight > s.weight && o.start <= s.start && o.end >= s.end),
  );

  // Per-tactic strength: noisy-OR with diminishing returns (the i-th
  // strongest piece of evidence counts 1/2^i). Repeating the same phrase
  // ("Correos ... Correos") is one piece of evidence, not two.
  const weightsByTactic = new Map<TacticId, Map<string, number>>();
  for (const s of spans) {
    const byText = weightsByTactic.get(s.tactic) ?? new Map<string, number>();
    const key = s.text.toLowerCase();
    byText.set(key, Math.max(byText.get(key) ?? 0, s.weight));
    weightsByTactic.set(s.tactic, byText);
  }
  const strength = new Map<TacticId, number>();
  for (const [tactic, byText] of weightsByTactic) {
    const sorted = [...byText.values()].sort((a, b) => b - a);
    const miss = sorted.reduce((acc, w, i) => acc * (1 - w / 2 ** i), 1);
    strength.set(tactic, Math.min(TACTIC_CAP, 1 - miss));
  }

  let evidence = 0;
  for (const v of strength.values()) evidence += v;
  for (const p of phones) {
    let w = 0;
    for (const f of p.flags) if (SUSPICIOUS_PHONE_FLAGS[f]) w += PHONE_FLAG_WEIGHT[f] ?? 0.25;
    evidence += Math.min(PHONE_CAP, w);
  }
  if (language === 'ko' && KO_INTERNATIONAL_TAG.test(text)) evidence += 0.2;
  evidence = Math.max(0, evidence + signalEvidence(flat, language, addresses));
  // Pointing the reader to official channels is typical of genuine senders.
  if (mitigating.length > 0) evidence *= MITIGATION_FACTOR;
  // A routine notification (card approval with balance, "delivered") that
  // gives the reader nothing to open is weaker evidence.
  if (links.length === 0 && BENIGN[language].some((re) => re.test(text))) evidence *= BENIGN_FACTOR;
  const excess = Math.max(0, text.length - LENGTH_DAMPING_START);
  evidence *= LENGTH_SCALE / (LENGTH_SCALE + excess);

  const ruleScore = Math.round((1000 * evidence * evidence) / (evidence * evidence + HILL_K)) / 1000;
  const modelScore = options.modelScore ?? null;
  const { risk } = fuseRisk(ruleScore, modelScore, language);

  const tactics = TACTIC_IDS.filter((t) => strength.has(t)).sort((a, b) => (strength.get(b) ?? 0) - (strength.get(a) ?? 0));

  const explanations: Explanation[] = tactics.map((tactic) => {
    const best = spans.filter((s) => s.tactic === tactic).sort((a, b) => b.weight - a.weight || a.start - b.start)[0];
    let explanation = explainTactic(tactic, language, best.text);
    if (tactic === 'link_or_app_install') {
      const details: string[] = [];
      for (const link of links) {
        for (const flag of suspiciousFlags(link)) details.push(describeLinkFlag(flag, language, link.brand));
      }
      for (const phone of phones) {
        for (const flag of phone.flags) if (SUSPICIOUS_PHONE_FLAGS[flag]) details.push(describePhoneFlag(flag, language));
      }
      const unique = [...new Set(details)].slice(0, 3);
      if (unique.length > 0) explanation += ` ${unique.join(' ')}`;
    }
    return { tactic, text: explanation };
  });

  return { lang: language, spans, links, phones, ruleScore, modelScore, risk, tactics, explanations };
}
