export {
  analyze,
  fuseRisk,
  MODEL_ALONE_THRESHOLD,
  RULE_SUPPORT,
  mergeSpans,
  toSegments,
  RISK_THRESHOLDS,
  type AnalysisResult,
  type AnalyzeOptions,
  type EvidenceSpan,
  type Explanation,
  type RiskLevel,
  type Segment,
  type SpanSource,
} from './analyze.ts';
export {
  describeLinkFlag,
  describePhoneFlag,
  doThisNow,
  explainTactic,
  quote,
  reportingResources,
  LINK_FLAG_TEXT,
  PHONE_FLAG_TEXT,
  type Country,
  type ReportingResource,
} from './explain.ts';
export { detectLang, LEXICONS, MITIGATING, type Lexicon, type LexiconPattern } from './lexicon/index.ts';
export {
  BRANDS,
  editDistance,
  extractEmails,
  extractLinks,
  inspectUrl,
  skeleton,
  suspiciousFlags,
  SUSPICIOUS_LINK_FLAGS,
  type LinkFlag,
  type LinkInfo,
} from './links.ts';
export { extractPhones, SUSPICIOUS_PHONE_FLAGS, type PhoneFlag, type PhoneInfo } from './phones.ts';
export {
  isLang,
  isTacticId,
  LANGS,
  TACTIC_IDS,
  TAXONOMY,
  type Lang,
  type Localized,
  type TacticId,
  type TacticInfo,
} from './taxonomy.ts';
