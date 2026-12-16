#!/usr/bin/env node
/**
 * Score the independent span annotations and the rule engine against them.
 *
 *   node ml/spans/score.mjs [--a annot_A.jsonl] [--b annot_B.jsonl]
 *                           [--corpus corpus.jsonl] [--json out.json] [--md out.md]
 *
 * Defaults: annotations and corpus in ml/spans/, outputs docs/eval/spans.json
 * and docs/eval/SPANS.md. Node 22.18+ runs the TypeScript engine directly
 * (type stripping), so no loader is needed.
 *
 * Steps:
 *  1. Map each annotated quote to offsets (first exact occurrence); log misses.
 *  2. Inter-annotator agreement on messages both annotators submitted:
 *     span F1 per tactic and overall (one-to-one matching, same tactic,
 *     overlap >= 50% of the shorter span) and Cohen's kappa on message-level
 *     tactic presence.
 *  3. Consensus spans: matched A/B pairs, reduced to their intersection.
 *  4. Engine spans from analyze() vs consensus: precision/recall/F1 per
 *     tactic and per language, same matching rule.
 *  5. Message-level detection on the whole corpus: engine risk >= medium
 *     (rule score only) vs dataset label, per language.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const ENGINE = pathToFileURL(path.join(REPO, 'app/src/engine/index.ts')).href;
const LANGS = ['en', 'ko', 'es'];

/** Overlap rule shared by agreement, consensus and engine scoring. */
export const MIN_OVERLAP_OF_SHORTER = 0.5;

export function readJsonl(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((line, i) => ({ line: line.trim(), n: i + 1 }))
    .filter(({ line }) => line.length > 0)
    .map(({ line, n }) => {
      try {
        return JSON.parse(line);
      } catch (err) {
        throw new Error(`${file}:${n}: invalid JSON (${err.message})`);
      }
    });
}

/**
 * Turn an annotation file into offset spans. Returns the per-message spans
 * plus a log of every quote or record that could not be used.
 */
export function mapAnnotations(records, corpus, tacticIds, label) {
  const byId = new Map();
  const log = [];
  for (const rec of records) {
    const msg = corpus.get(rec?.id);
    if (!msg) {
      log.push({ annotator: label, id: rec?.id ?? null, problem: 'unknown_id' });
      continue;
    }
    if (byId.has(rec.id)) log.push({ annotator: label, id: rec.id, problem: 'duplicate_id_last_wins' });
    const spans = [];
    for (const s of Array.isArray(rec.spans) ? rec.spans : []) {
      if (!tacticIds.includes(s?.tactic)) {
        log.push({ annotator: label, id: rec.id, problem: 'unknown_tactic', tactic: s?.tactic ?? null, quote: s?.quote ?? null });
        continue;
      }
      if (typeof s.quote !== 'string' || s.quote.length === 0) {
        log.push({ annotator: label, id: rec.id, problem: 'empty_quote', tactic: s.tactic });
        continue;
      }
      const start = msg.text.indexOf(s.quote);
      if (start < 0) {
        log.push({ annotator: label, id: rec.id, problem: 'quote_not_found', tactic: s.tactic, quote: s.quote });
        continue;
      }
      spans.push({ start, end: start + s.quote.length, tactic: s.tactic });
    }
    byId.set(rec.id, spans);
  }
  return { byId, log };
}

export function overlaps(a, b) {
  const inter = Math.min(a.end, b.end) - Math.max(a.start, b.start);
  return inter > 0 && inter >= MIN_OVERLAP_OF_SHORTER * Math.min(a.end - a.start, b.end - b.start);
}

/**
 * One-to-one matching of same-tactic spans that satisfy the overlap rule,
 * greedily by overlap share of the longer span (tightest pairs first).
 */
export function matchSpans(xs, ys) {
  const pairs = [];
  xs.forEach((x, i) =>
    ys.forEach((y, j) => {
      if (x.tactic !== y.tactic || !overlaps(x, y)) return;
      const inter = Math.min(x.end, y.end) - Math.max(x.start, y.start);
      pairs.push({ i, j, score: inter / Math.max(x.end - x.start, y.end - y.start) });
    }),
  );
  pairs.sort((p, q) => q.score - p.score || p.i - q.i || p.j - q.j);
  const usedX = new Set();
  const usedY = new Set();
  const matches = [];
  for (const p of pairs) {
    if (usedX.has(p.i) || usedY.has(p.j)) continue;
    usedX.add(p.i);
    usedY.add(p.j);
    matches.push([xs[p.i], ys[p.j]]);
  }
  return matches;
}

const ratio = (num, den) => (den === 0 ? null : num / den);

function prf(tp, fp, fn) {
  return { tp, fp, fn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), f1: ratio(2 * tp, 2 * tp + fp + fn) };
}

/** Cohen's kappa for two binary vectors; null when chance agreement is 1 (no variation). */
export function cohenKappa(a, b) {
  const n = a.length;
  if (n === 0) return null;
  let agree = 0;
  let pa = 0;
  let pb = 0;
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) agree++;
    if (a[i]) pa++;
    if (b[i]) pb++;
  }
  const po = agree / n;
  const pe = (pa / n) * (pb / n) + (1 - pa / n) * (1 - pb / n);
  return pe === 1 ? null : (po - pe) / (1 - pe);
}

/** Wilson 95% interval for a proportion k/n. */
export function wilson(k, n, z = 1.96) {
  if (n === 0) return null;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / den;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

export function score({ corpus: corpusRecords, annotA, annotB, analyze, tacticIds }) {
  const corpus = new Map(corpusRecords.map((r) => [r.id, r]));
  const A = mapAnnotations(annotA, corpus, tacticIds, 'A');
  const B = mapAnnotations(annotB, corpus, tacticIds, 'B');
  const shared = corpusRecords.filter((r) => A.byId.has(r.id) && B.byId.has(r.id)).map((r) => r.id);

  // Inter-annotator agreement.
  const agreeCounts = Object.fromEntries(tacticIds.map((t) => [t, { a: 0, b: 0, matched: 0 }]));
  const presence = Object.fromEntries(tacticIds.map((t) => [t, { a: [], b: [] }]));
  const consensus = new Map();
  for (const id of shared) {
    const as = A.byId.get(id);
    const bs = B.byId.get(id);
    const matches = matchSpans(as, bs);
    for (const s of as) agreeCounts[s.tactic].a++;
    for (const s of bs) agreeCounts[s.tactic].b++;
    for (const [x] of matches) agreeCounts[x.tactic].matched++;
    for (const t of tacticIds) {
      presence[t].a.push(as.some((s) => s.tactic === t));
      presence[t].b.push(bs.some((s) => s.tactic === t));
    }
    consensus.set(
      id,
      matches.map(([x, y]) => ({ start: Math.max(x.start, y.start), end: Math.min(x.end, y.end), tactic: x.tactic })),
    );
  }
  const agreementRow = ({ a, b, matched }) => ({
    spans_a: a,
    spans_b: b,
    matched,
    precision_a_vs_b: ratio(matched, a),
    recall_a_vs_b: ratio(matched, b),
    span_f1: ratio(2 * matched, a + b),
  });
  const agreementPerTactic = Object.fromEntries(
    tacticIds.map((t) => [t, { ...agreementRow(agreeCounts[t]), kappa: cohenKappa(presence[t].a, presence[t].b) }]),
  );
  const totals = Object.values(agreeCounts).reduce(
    (acc, c) => ({ a: acc.a + c.a, b: acc.b + c.b, matched: acc.matched + c.matched }),
    { a: 0, b: 0, matched: 0 },
  );
  const agreement = {
    messages: shared.length,
    per_tactic: agreementPerTactic,
    overall: {
      ...agreementRow(totals),
      kappa_pooled: cohenKappa(
        tacticIds.flatMap((t) => presence[t].a),
        tacticIds.flatMap((t) => presence[t].b),
      ),
      kappa_mean_defined: (() => {
        const ks = tacticIds.map((t) => agreementPerTactic[t].kappa).filter((k) => k !== null);
        return ks.length ? ks.reduce((x, y) => x + y, 0) / ks.length : null;
      })(),
    },
  };

  // Engine on every corpus message (spans scored only where consensus exists).
  const engine = new Map(corpusRecords.map((r) => [r.id, analyze(r.text, r.lang)]));

  const zero = () => ({ tp: 0, fp: 0, fn: 0 });
  const byTactic = Object.fromEntries(tacticIds.map((t) => [t, zero()]));
  const byLang = Object.fromEntries(LANGS.map((l) => [l, zero()]));
  const byLangTactic = Object.fromEntries(LANGS.map((l) => [l, Object.fromEntries(tacticIds.map((t) => [t, zero()]))]));
  const all = zero();
  const add = (c, k, v = 1) => (c[k] += v);
  for (const id of shared) {
    const { lang } = corpus.get(id);
    const gold = consensus.get(id);
    const pred = engine.get(id).spans.map(({ start, end, tactic }) => ({ start, end, tactic }));
    const matches = matchSpans(pred, gold);
    const hitPred = new Set(matches.map(([p]) => p));
    const hitGold = new Set(matches.map(([, g]) => g));
    const tally = (span, key) => {
      for (const c of [byTactic[span.tactic], byLang[lang], byLangTactic[lang][span.tactic], all]) add(c, key);
    };
    for (const p of pred) tally(p, hitPred.has(p) ? 'tp' : 'fp');
    for (const g of gold) if (!hitGold.has(g)) tally(g, 'fn');
  }
  const engineSpans = {
    messages: shared.length,
    consensus_spans: [...consensus.values()].reduce((n, s) => n + s.length, 0),
    per_tactic: Object.fromEntries(tacticIds.map((t) => [t, prf(byTactic[t].tp, byTactic[t].fp, byTactic[t].fn)])),
    per_lang: Object.fromEntries(LANGS.map((l) => [l, prf(byLang[l].tp, byLang[l].fp, byLang[l].fn)])),
    per_lang_tactic: Object.fromEntries(
      LANGS.map((l) => [
        l,
        Object.fromEntries(tacticIds.map((t) => [t, prf(byLangTactic[l][t].tp, byLangTactic[l][t].fp, byLangTactic[l][t].fn)])),
      ]),
    ),
    overall: prf(all.tp, all.fp, all.fn),
  };

  // Message-level detection: risk >= medium vs dataset label.
  const detection = {};
  for (const lang of [...LANGS, 'all']) {
    const rows = corpusRecords.filter((r) => lang === 'all' || r.lang === lang);
    if (rows.length === 0) continue;
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let tn = 0;
    for (const r of rows) {
      const flagged = engine.get(r.id).risk !== 'low';
      if (r.label === 'scam') flagged ? tp++ : fn++;
      else flagged ? fp++ : tn++;
    }
    detection[lang] = {
      scam: tp + fn,
      legit: fp + tn,
      tp,
      fp,
      fn,
      tn,
      precision: ratio(tp, tp + fp),
      recall: ratio(tp, tp + fn),
      recall_ci95: wilson(tp, tp + fn),
      fpr: ratio(fp, fp + tn),
      fpr_ci95: wilson(fp, fp + tn),
    };
  }

  const counts = {};
  for (const r of corpusRecords) {
    counts[r.lang] ??= { scam: 0, legit: 0 };
    counts[r.lang][r.label]++;
  }

  return {
    corpus: { messages: corpusRecords.length, counts },
    annotations: {
      A: { messages: A.byId.size, spans: [...A.byId.values()].reduce((n, s) => n + s.length, 0) },
      B: { messages: B.byId.size, spans: [...B.byId.values()].reduce((n, s) => n + s.length, 0) },
      shared_messages: shared.length,
      problems: [...A.log, ...B.log],
    },
    agreement,
    engine_spans: engineSpans,
    detection,
  };
}

const fmt = (x, digits = 2) => (x === null || x === undefined ? 'n/a' : x.toFixed(digits));
const ci = (c) => (c ? `[${fmt(c[0])}, ${fmt(c[1])}]` : 'n/a');

export function renderMarkdown(result, meta) {
  const { corpus, annotations, agreement, engine_spans: es, detection } = result;
  const L = [];
  L.push('# Span evaluation on independent real messages', '');
  L.push(`Generated by \`ml/spans/score.mjs\` on ${meta.generated}. Raw numbers: \`${meta.jsonPath}\`.`, '');
  L.push('## Data', '');
  L.push('| Language | Scam | Legit | Source | License |', '|---|---:|---:|---|---|');
  for (const lang of Object.keys(corpus.counts)) {
    const src = meta.sources[lang] ?? { source: '', license: '' };
    L.push(`| ${lang} | ${corpus.counts[lang].scam} | ${corpus.counts[lang].legit} | ${src.source} | ${src.license} |`);
  }
  L.push('');
  L.push(
    'Assembly (`ml/spans/build_corpus.py`): fixed-seed samples; English scam messages restricted to UCI spam with fraud intent ' +
      '(prize claims, account alerts, callbacks) rather than pure marketing; Korean smishing without report wrappers and Korean normal ' +
      'messages that look like SMS notifications; Spanish rows are machine translations of UCI rows not used for English. Near-duplicates ' +
      'removed (character 4-gram Jaccard >= 0.5 or containment >= 0.8), private mobile numbers, account numbers and personal names ' +
      'replaced by placeholders, texts truncated to 400 characters.',
    '',
  );
  L.push('## Method', '');
  L.push(
    `- Two annotators marked tactic spans independently following \`ml/spans/GUIDELINES.md\` (A: ${annotations.A.messages} messages, ` +
      `${annotations.A.spans} spans; B: ${annotations.B.messages} messages, ${annotations.B.spans} spans; ${annotations.shared_messages} messages annotated by both).`,
    '- Quotes are mapped to the first exact occurrence in the message; quotes that do not occur verbatim, unknown tactics and unknown IDs are dropped and listed under `annotations.problems`.',
    `- Two spans match when they carry the same tactic and overlap by at least ${MIN_OVERLAP_OF_SHORTER * 100}% of the shorter span; matching is one-to-one.`,
    '- Agreement: span F1 = 2·matched / (spans A + spans B); Cohen\'s kappa on whether each message contains each tactic (per tactic, and pooled over all message × tactic pairs).',
    '- Consensus: every matched A/B pair, reduced to the characters both annotators marked.',
    '- Engine spans: `analyze(text, lang)` rule spans (no classifier) against the consensus on the doubly annotated messages. Spans on legitimate messages with no consensus count as false positives.',
    '- Detection: rule-only risk >= medium counts as flagged, compared with the dataset label on the whole corpus. 95% Wilson intervals.',
    '',
  );
  if (annotations.problems.length) {
    L.push(`Annotation problems logged: ${annotations.problems.length} (${countBy(annotations.problems, 'problem')}).`, '');
  }
  L.push('## Inter-annotator agreement', '');
  L.push('| Tactic | Spans A | Spans B | Matched | Span F1 | Kappa |', '|---|---:|---:|---:|---:|---:|');
  for (const [t, r] of Object.entries(agreement.per_tactic)) {
    L.push(`| ${t} | ${r.spans_a} | ${r.spans_b} | ${r.matched} | ${fmt(r.span_f1)} | ${fmt(r.kappa)} |`);
  }
  const o = agreement.overall;
  L.push(`| **all** | ${o.spans_a} | ${o.spans_b} | ${o.matched} | ${fmt(o.span_f1)} | ${fmt(o.kappa_pooled)} (pooled) |`, '');
  L.push(`Mean of defined per-tactic kappas: ${fmt(o.kappa_mean_defined)}. Kappa is n/a when neither annotator used the tactic.`, '');
  L.push('## Engine spans vs consensus', '');
  L.push(`${es.messages} messages, ${es.consensus_spans} consensus spans.`, '');
  L.push('| Tactic | TP | FP | FN | Precision | Recall | F1 |', '|---|---:|---:|---:|---:|---:|---:|');
  for (const [t, r] of Object.entries(es.per_tactic)) {
    L.push(`| ${t} | ${r.tp} | ${r.fp} | ${r.fn} | ${fmt(r.precision)} | ${fmt(r.recall)} | ${fmt(r.f1)} |`);
  }
  L.push(
    `| **all** | ${es.overall.tp} | ${es.overall.fp} | ${es.overall.fn} | ${fmt(es.overall.precision)} | ${fmt(es.overall.recall)} | ${fmt(es.overall.f1)} |`,
    '',
  );
  L.push('| Language | TP | FP | FN | Precision | Recall | F1 |', '|---|---:|---:|---:|---:|---:|---:|');
  for (const [l, r] of Object.entries(es.per_lang)) {
    L.push(`| ${l} | ${r.tp} | ${r.fp} | ${r.fn} | ${fmt(r.precision)} | ${fmt(r.recall)} | ${fmt(r.f1)} |`);
  }
  L.push('', 'Per language and tactic: `engine_spans.per_lang_tactic` in the JSON.', '');
  L.push('## Message-level detection (rule score only, risk >= medium)', '');
  L.push('| Language | Scam | Legit | Precision | Recall [95% CI] | FPR [95% CI] |', '|---|---:|---:|---:|---|---|');
  for (const [l, r] of Object.entries(detection)) {
    L.push(`| ${l} | ${r.scam} | ${r.legit} | ${fmt(r.precision)} | ${fmt(r.recall)} ${ci(r.recall_ci95)} | ${fmt(r.fpr)} ${ci(r.fpr_ci95)} |`);
  }
  L.push('');
  L.push('## Limitations', '');
  L.push(
    '- Small samples: 60 scam and 20 legitimate messages per language; the false-positive rate rests on 20 messages per language, so its interval is wide.',
    '- English messages are UK SMS spam from 2001-2011 (premium-rate prize callbacks); they under-represent current phishing (delivery, bank, government impersonation with links).',
    '- Spanish messages are machine translations (M2M100_418M) of the same UCI collection, not native Spanish scams: translation errors, leftover English and UK phone formats remain, and no Spanish-specific lures appear.',
    '- Korean labels come from the dataset (normal vs smishing); some smishing rows are loan or investment advertising, and normal rows include legitimate advertising, which makes the legit side harder than everyday personal messages.',
    '- The engine is scored without the on-device classifier; fused risk would differ.',
    '- Quotes map to their first occurrence; a quote meant for a later repeat is attributed to the first one.',
    '- Consensus keeps only spans both annotators matched, so it favours tactics with clear wording; tactics with low kappa have a noisy reference.',
    '- The Korean and Spanish texts are under non-commercial or copyleft licenses and are kept out of the repository; `ml/spans/build_corpus.py` re-fetches them at pinned revisions and `ml/spans/corpus_ids.jsonl` records IDs and text hashes.',
    '',
  );
  return L.join('\n');
}

function countBy(items, key) {
  const c = {};
  for (const it of items) c[it[key]] = (c[it[key]] ?? 0) + 1;
  return Object.entries(c)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');
}

function parseArgs(argv) {
  const args = {
    a: path.join(HERE, 'annot_A.jsonl'),
    b: path.join(HERE, 'annot_B.jsonl'),
    corpus: path.join(HERE, 'corpus.jsonl'),
    json: path.join(REPO, 'docs/eval/spans.json'),
    md: path.join(REPO, 'docs/eval/SPANS.md'),
  };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i].replace(/^--/, '');
    if (!(key in args) || argv[i + 1] === undefined) throw new Error(`usage: score.mjs [--a f] [--b f] [--corpus f] [--json f] [--md f]`);
    args[key] = path.resolve(argv[i + 1]);
  }
  return args;
}

if (import.meta.main) {
  const args = parseArgs(process.argv.slice(2));
  const { analyze, TACTIC_IDS } = await import(ENGINE);
  const corpus = readJsonl(args.corpus);
  const result = score({
    corpus,
    annotA: readJsonl(args.a),
    annotB: readJsonl(args.b),
    analyze,
    tacticIds: [...TACTIC_IDS],
  });
  const rel = (p) => path.relative(REPO, p);
  const generated = new Date().toISOString().slice(0, 10);
  const sources = {};
  for (const r of corpus) sources[r.lang] ??= { source: r.source, license: r.license };
  const out = { generated, inputs: { corpus: rel(args.corpus), annot_A: rel(args.a), annot_B: rel(args.b) }, ...result };
  fs.mkdirSync(path.dirname(args.json), { recursive: true });
  fs.mkdirSync(path.dirname(args.md), { recursive: true });
  fs.writeFileSync(args.json, `${JSON.stringify(out, null, 2)}\n`);
  fs.writeFileSync(args.md, renderMarkdown(result, { generated, jsonPath: rel(args.json), sources }));
  for (const p of result.annotations.problems) console.warn(`[${p.annotator}] ${p.id}: ${p.problem}${p.quote ? ` ${JSON.stringify(p.quote)}` : ''}`);
  const o = result.agreement.overall;
  const e = result.engine_spans.overall;
  console.log(
    `shared=${result.annotations.shared_messages} agreement F1=${fmt(o.span_f1)} kappa=${fmt(o.kappa_pooled)} | ` +
      `engine P=${fmt(e.precision)} R=${fmt(e.recall)} F1=${fmt(e.f1)} | wrote ${rel(args.json)}, ${rel(args.md)}`,
  );
}
