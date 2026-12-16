#!/usr/bin/env node
// Message-level detection on the rule-engine development set (never the frozen
// span test set). A message counts as flagged when the rule-only risk is
// medium or high.
//
//   node ml/dev/eval_dev.mjs                 # dev.jsonl, dev_synth.jsonl and dev_ko2.jsonl
//   node ml/dev/eval_dev.mjs --show fn,fp    # also list misses / false positives
//   node ml/dev/eval_dev.mjs --lang ko --show fp
//   node ml/dev/eval_dev.mjs --json out.json # write the metrics as JSON
//   node ml/dev/eval_dev.mjs --tactic payment_request   # list legit messages where it fires
//   node ml/dev/eval_dev.mjs --engine-rev 4e20bf8       # engine as committed at a revision
//
// dev_ko2.jsonl (build_dev_ko2.py) holds more Korean rows; the report adds
// `ko_combined`, the Korean rows of dev.jsonl and dev_ko2.jsonl together.
//
// The dev set has message labels only, no span annotations. Besides
// detection, the script therefore reports span-free tactic metrics: for each
// tactic, the share of legitimate messages in which it fires (every such
// span is a false highlight) and the share of scam messages in which it fires.
//
// Requires Node 22.18+ (imports the TypeScript engine directly).

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

/** Working-tree engine, or the engine exported from a git revision (shared with ml/fusion/eval_fused.mjs). */
function engineEntry(rev) {
  if (!rev) return join(ROOT, 'app/src/engine/index.ts');
  const commit = execFileSync('git', ['-C', ROOT, 'rev-parse', '--short', rev], { encoding: 'utf8' }).trim();
  const engines = join(ROOT, 'ml/fusion/.engine');
  const root = join(engines, commit);
  if (!existsSync(join(root, 'app/src/engine/index.ts'))) {
    mkdirSync(root, { recursive: true });
    const tar = execFileSync('git', ['-C', ROOT, 'archive', commit, 'app/src/engine'], { maxBuffer: 1 << 28 });
    execFileSync('tar', ['-x', '-C', root], { input: tar });
  }
  if (!existsSync(join(engines, 'node_modules'))) symlinkSync(join(ROOT, 'app', 'node_modules'), join(engines, 'node_modules'), 'dir');
  return join(root, 'app/src/engine/index.ts');
}
const { analyze, fuseRisk } = await import(engineEntry(opt('--engine-rev')));
// Classifier scores from score_dev.mjs (gitignored cache); without it only rule metrics are reported.
const SCORES_PATH = join(HERE, '.cache', 'classifier_scores.json');
const modelScores = existsSync(SCORES_PATH) ? JSON.parse(readFileSync(SCORES_PATH, 'utf8')).scores : null;
const show = new Set((opt('--show') ?? '').split(',').filter(Boolean));
const onlyLang = opt('--lang');
const jsonOut = opt('--json');
const listTactic = opt('--tactic');
const TACTICS = ['urgency', 'authority_impersonation', 'payment_request', 'secrecy_isolation', 'link_or_app_install', 'credential_request', 'prize_or_too_good', 'emotional_hook'];

const readJsonl = (path) =>
  readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

const sets = [
  ['dev', join(HERE, 'dev.jsonl')],
  ['dev_synth', join(HERE, 'dev_synth.jsonl')],
  ['dev_ko2', join(HERE, 'dev_ko2.jsonl')],
];

const ratio = (a, b) => (b === 0 ? null : a / b);
const fmt = (x) => (x === null ? '  n/a' : x.toFixed(2).padStart(5));

function metrics(rows) {
  const tp = rows.filter((r) => r.label === 'scam' && r.flagged).length;
  const fn = rows.filter((r) => r.label === 'scam' && !r.flagged).length;
  const fp = rows.filter((r) => r.label === 'legit' && r.flagged).length;
  const tn = rows.filter((r) => r.label === 'legit' && !r.flagged).length;
  return { scam: tp + fn, legit: fp + tn, tp, fp, fn, tn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), fpr: ratio(fp, fp + tn) };
}

/** Span-free per-tactic rates: messages containing at least one span of the tactic. */
function tacticRates(rows) {
  const out = {};
  const legit = rows.filter((r) => r.label === 'legit');
  const scam = rows.filter((r) => r.label === 'scam');
  for (const t of TACTICS) {
    const fires = (r) => r.spans.some((s) => s.tactic === t);
    const legitHits = legit.filter(fires).length;
    const scamHits = scam.filter(fires).length;
    out[t] = { legitHits, legitRate: ratio(legitHits, legit.length), scamHits, scamRate: ratio(scamHits, scam.length) };
  }
  const legitAny = legit.filter((r) => r.spans.length > 0).length;
  out.any = { legitHits: legitAny, legitRate: ratio(legitAny, legit.length), legitSpans: legit.reduce((n, r) => n + r.spans.length, 0) };
  return out;
}

const report = {};
const koRows = [];
for (const [name, path] of sets) {
  if (!existsSync(path)) {
    console.log(`${name}: ${path} missing (run ml/dev/build_dev.py)`);
    continue;
  }
  const rows = readJsonl(path)
    .filter((r) => !onlyLang || r.lang === onlyLang)
    .map((r) => {
      const a = analyze(r.text, r.lang);
      const p = modelScores?.[r.id] ?? null;
      return {
        ...r,
        flagged: a.risk !== 'low',
        risk: a.risk,
        score: a.ruleScore,
        spans: a.spans,
        model: p,
        classifierFlagged: p !== null && p >= 0.5,
        fusedFlagged: fuseRisk(a.ruleScore, p, r.lang).risk !== 'low',
      };
    });
  if (name === 'dev' || name === 'dev_ko2') koRows.push(...rows.filter((r) => r.lang === 'ko'));
  console.log(`\n${name}`);
  console.log('lang    scam legit  prec  recall   FPR');
  report[name] = {};
  const groups = [...new Set(rows.map((r) => r.lang)), 'all'];
  for (const lang of groups) {
    const sub = rows.filter((r) => lang === 'all' || r.lang === lang);
    const m = metrics(sub);
    report[name][lang] = m;
    console.log(`${lang.padEnd(6)} ${String(m.scam).padStart(5)} ${String(m.legit).padStart(5)} ${fmt(m.precision)} ${fmt(m.recall)} ${fmt(m.fpr)}`);
  }
  if (modelScores && rows.every((r) => r.model !== null)) {
    console.log('\nclassifier (P >= 0.5) and fused (fuseRisk >= medium)');
    console.log('lang   path        prec  recall   FPR');
    report[name].classifier = {};
    report[name].fused = {};
    for (const lang of groups) {
      const sub = rows.filter((r) => lang === 'all' || r.lang === lang);
      for (const [path, key] of [
        ['classifier', 'classifierFlagged'],
        ['fused', 'fusedFlagged'],
      ]) {
        const m = metrics(sub.map((r) => ({ ...r, flagged: r[key] })));
        report[name][path][lang] = m;
        console.log(`${lang.padEnd(6)} ${path.padEnd(10)} ${fmt(m.precision)} ${fmt(m.recall)} ${fmt(m.fpr)}`);
      }
    }
  }
  console.log('\nspan-free tactic rates: share of legit (L) and scam (S) messages with a span of the tactic');
  console.log(`${'tactic'.padEnd(24)} ${groups.map((g) => `${g.padEnd(4)} L     S   `).join(' ')}`);
  const rates = Object.fromEntries(groups.map((lang) => [lang, tacticRates(rows.filter((r) => lang === 'all' || r.lang === lang))]));
  for (const t of TACTICS) {
    console.log(`${t.padEnd(24)} ${groups.map((g) => `     ${fmt(rates[g][t].legitRate)} ${fmt(rates[g][t].scamRate)}`).join(' ')}`);
  }
  console.log(`${'any (legit msgs w/ span)'.padEnd(24)} ${groups.map((g) => `     ${fmt(rates[g].any.legitRate)}      `).join(' ')}`);
  report[name].tacticRates = rates;
  if (listTactic) {
    console.log(`\n--- ${name} legit messages with ${listTactic}`);
    for (const r of rows.filter((x) => x.label === 'legit' && x.spans.some((s) => s.tactic === listTactic))) {
      const tags = r.spans.filter((s) => s.tactic === listTactic).map((s) => `"${s.text}"`).join(' | ');
      console.log(`[${r.id} ${r.score.toFixed(3)}] ${r.text.replace(/\s+/g, ' ').slice(0, 220)}\n    ${tags}`);
    }
  }
  const subsets = [...new Set(rows.filter((r) => r.subset).map((r) => `${r.lang}/${r.subset}`))];
  for (const key of subsets) {
    const [lang, subset] = key.split('/');
    const m = metrics(rows.filter((r) => r.lang === lang && r.subset === subset));
    report[name][key] = m;
    console.log(`  recall ${key}: ${fmt(m.recall)} (${m.tp}/${m.scam})`);
  }
  for (const [kind, label, flagged] of [
    ['fn', 'scam', false],
    ['fp', 'legit', true],
  ]) {
    if (!show.has(kind)) continue;
    console.log(`\n--- ${name} ${kind}`);
    for (const r of rows.filter((x) => x.label === label && x.flagged === flagged)) {
      const tags = r.spans.map((s) => `${s.tactic}:${s.weight.toFixed(2)}:"${s.text}"`).join(' | ');
      console.log(`[${r.id} ${r.score.toFixed(3)}] ${r.text.replace(/\s+/g, ' ')}\n    ${tags}`);
    }
  }
}
if (koRows.length > 0) {
  report.ko_combined = {};
  console.log('\nko_combined (Korean rows of dev + dev_ko2)');
  console.log('path        scam legit  prec  recall   FPR');
  for (const [path, key] of [
    ['rules', 'flagged'],
    ['classifier', 'classifierFlagged'],
    ['fused', 'fusedFlagged'],
  ]) {
    if (path !== 'rules' && !koRows.every((r) => r.model !== null)) continue;
    const m = metrics(koRows.map((r) => ({ ...r, flagged: r[key] })));
    report.ko_combined[path] = m;
    console.log(`${path.padEnd(10)} ${String(m.scam).padStart(5)} ${String(m.legit).padStart(5)} ${fmt(m.precision)} ${fmt(m.recall)} ${fmt(m.fpr)}`);
  }
}
if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify(report, null, 2)}\n`);
