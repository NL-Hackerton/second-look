#!/usr/bin/env node
// Message-level detection of the three risk paths the app can show:
//   rules      analyze(text, lang).ruleScore, flagged when risk >= medium (score >= 0.3)
//   classifier P(scam) of the shipped 8-bit ONNX model, flagged when >= 0.5
//   fused      fuseRisk(ruleScore, P(scam), lang) from app/src/engine/analyze.ts at the chosen revision
//              (revisions before 4e20bf8 ignore lang), flagged when risk >= medium
// on these sets, each measured once with the engine and fusion formula as committed:
//   test         the frozen 240-message span corpus (ml/spans/corpus.jsonl)
//   holdout      the fresh 240-message hold-out (ml/fusion/holdout.jsonl, built by build_holdout.py)
//   holdout2_ko  the third, Korean-only sample (ml/fusion/holdout2_ko.jsonl, built by
//                build_holdout2_ko.py after the Korean rules v4 were committed)
//
// The classifier runs exactly as in the browser: transformers.js tokenizer with the e5 prefix
// "query: ", truncation to 128 tokens, onnxruntime-web WASM backend, one thread.
//
//   npm install --prefix ml/node_check @huggingface/transformers   (once; gitignored)
//   node ml/fusion/eval_fused.mjs [--engine-rev <git revision>] [--out <json>] [--sets test,holdout]
//   (defaults: HEAD, docs/eval/fusion.json, test and holdout)
//
// The engine is exported from the given git revision into ml/fusion/.engine/<commit>/ (gitignored)
// so that uncommitted edits in app/src/engine never leak into a measurement.
//
// Writes the report and ml/fusion/scores_<commit>.json (per-message ids and scores, no texts;
// scores_<commit>_<sets>.json when --sets is not the default).
// Requires Node 22.18+ (imports the TypeScript engine directly).

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const git = (...args) => execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).trim();

// Export the committed engine; npm dependencies resolve through a node_modules link to app/.
const argv = process.argv.slice(2);
const opt = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback);
const revArg = opt('--engine-rev', 'HEAD');
const outPath = path.resolve(ROOT, opt('--out', 'docs/eval/fusion.json'));
const engineCommit = git('rev-parse', '--short', revArg);
const engineRoot = path.join(HERE, '.engine', engineCommit);
if (!existsSync(path.join(engineRoot, 'app/src/engine/analyze.ts'))) {
  mkdirSync(engineRoot, { recursive: true });
  const tar = execFileSync('git', ['-C', ROOT, 'archive', engineCommit, 'app/src/engine'], { maxBuffer: 1 << 28 });
  execFileSync('tar', ['-x', '-C', engineRoot], { input: tar });
}
const modulesLink = path.join(HERE, '.engine', 'node_modules');
if (!existsSync(modulesLink)) symlinkSync(path.join(ROOT, 'app', 'node_modules'), modulesLink, 'dir');
const { analyze, fuseRisk } = await import(path.join(engineRoot, 'app/src/engine/analyze.ts'));
const require = createRequire(path.join(ROOT, 'ml', 'node_check', 'package.json'));
const { AutoTokenizer, env } = await import(require.resolve('@huggingface/transformers'));
const ort = await import(require.resolve('onnxruntime-web'));

const MODEL_DIR = path.join(ROOT, 'app/public/models/second-look-classifier');
const ONNX = path.join(MODEL_DIR, 'onnx', 'model_quantized.onnx');
const PREFIX = 'query: ';
const MODEL_THRESHOLD = 0.5;
const LANGS = ['en', 'ko', 'es'];
const ALL_SETS = {
  test: path.join(ROOT, 'ml/spans/corpus.jsonl'),
  holdout: path.join(HERE, 'holdout.jsonl'),
  holdout2_ko: path.join(HERE, 'holdout2_ko.jsonl'),
};
const DEFAULT_SETS = 'test,holdout';
const setsArg = opt('--sets', DEFAULT_SETS);
const SETS = Object.fromEntries(
  setsArg.split(',').map((name) => {
    if (!ALL_SETS[name]) throw new Error(`unknown set ${name}`);
    return [name, ALL_SETS[name]];
  }),
);

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const readJsonl = (p) =>
  readFileSync(p, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

// Classifier, browser path.
env.allowRemoteModels = false;
env.localModelPath = path.dirname(MODEL_DIR) + path.sep;
ort.env.wasm.numThreads = 1;
const tokenizer = await AutoTokenizer.from_pretrained(path.basename(MODEL_DIR));
const session = await ort.InferenceSession.create(readFileSync(ONNX), { executionProviders: ['wasm'] });
const id2label = JSON.parse(readFileSync(path.join(MODEL_DIR, 'config.json'), 'utf8')).id2label;
const SCAM = Number(Object.keys(id2label).find((k) => id2label[k] === 'scam'));

async function modelScore(text) {
  const enc = tokenizer(PREFIX + text, { truncation: true });
  const ids = Array.from(enc.input_ids.data, Number);
  const t = (arr) => new ort.Tensor('int64', BigInt64Array.from(arr, BigInt), [1, arr.length]);
  const out = await session.run({ input_ids: t(ids), attention_mask: t(ids.map(() => 1)), token_type_ids: t(ids.map(() => 0)) });
  const logits = Array.from(out.logits.data);
  const max = Math.max(...logits);
  const exp = logits.map((v) => Math.exp(v - max));
  return exp[SCAM] / exp.reduce((a, b) => a + b, 0);
}

// 95% Wilson score interval.
function wilson(k, n) {
  if (n === 0) return null;
  const z = 1.959964;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [+Math.max(0, c - h).toFixed(4), +Math.min(1, c + h).toFixed(4)];
}

function metrics(rows, key) {
  const tp = rows.filter((r) => r.label === 'scam' && r[key]).length;
  const fn = rows.filter((r) => r.label === 'scam' && !r[key]).length;
  const fp = rows.filter((r) => r.label === 'legit' && r[key]).length;
  const tn = rows.filter((r) => r.label === 'legit' && !r[key]).length;
  const rate = (k, n) => (n === 0 ? null : +(k / n).toFixed(4));
  return {
    scam: tp + fn,
    legit: fp + tn,
    tp,
    fp,
    fn,
    tn,
    precision: rate(tp, tp + fp),
    precision_ci95: wilson(tp, tp + fp),
    recall: rate(tp, tp + fn),
    recall_ci95: wilson(tp, tp + fn),
    fpr: rate(fp, fp + tn),
    fpr_ci95: wilson(fp, fp + tn),
  };
}

// How fusion changes the rule-only decision.
function transitions(rows) {
  const count = (label, from, to) => rows.filter((r) => r.label === label && r.rules === from && r.fused === to).length;
  return {
    scam_gained: count('scam', false, true),
    scam_lost: count('scam', true, false),
    legit_newly_flagged: count('legit', false, true),
    legit_cleared: count('legit', true, false),
  };
}

/** Source of fuseRisk plus the exported constants it reads, for the report. */
function fusionSource(src) {
  const fn = src.slice(src.indexOf('export function fuseRisk'));
  const body = fn.slice(0, fn.indexOf('\n}\n') + 2);
  const consts = [...src.matchAll(/^export const (RISK_THRESHOLDS|RULE_SUPPORT|MODEL_ALONE_THRESHOLD)\b.*$/gm)].map((m) => m[0]);
  return [...consts, body].join('\n');
}

const engineFiles = git('ls-tree', '-r', '--name-only', engineCommit, 'app/src/engine')
  .split('\n')
  .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
const engineHash = sha256(engineFiles.map((f) => readFileSync(path.join(engineRoot, f))).join('\0'));

const report = {
  generated: new Date().toISOString(),
  script: 'ml/fusion/eval_fused.mjs',
  engine: {
    revision: engineCommit,
    last_engine_commit: git('log', '-1', '--format=%h %s', engineCommit, '--', 'app/src/engine'),
    files_sha256: engineHash,
    // The fusion rule as written at this revision (source text of fuseRisk and the constants it uses).
    fusion_source: fusionSource(readFileSync(path.join(engineRoot, 'app/src/engine/analyze.ts'), 'utf8')),
  },
  classifier: {
    onnx_sha256: sha256(readFileSync(ONNX)),
    runtime: `onnxruntime-web ${ort.env.versions?.web ?? ''} wasm, 1 thread, Node ${process.version}`,
    cpu: os.cpus()[0].model,
    input_prefix: PREFIX,
    threshold: MODEL_THRESHOLD,
  },
  definitions: {
    rules: 'rule-only risk >= medium (ruleScore >= 0.3)',
    classifier: `P(scam) >= ${MODEL_THRESHOLD}`,
    fused: 'fuseRisk(ruleScore, P(scam), lang).risk >= medium',
    ci: '95% Wilson score interval',
  },
  sets: {},
};
const perMessage = {};

for (const [name, file] of Object.entries(SETS)) {
  const rows = [];
  for (const r of readJsonl(file)) {
    const a = analyze(r.text, r.lang);
    const p = await modelScore(r.text);
    // The language argument is ignored by engine revisions before the language-aware fusion.
    const fused = fuseRisk(a.ruleScore, p, r.lang);
    rows.push({
      id: r.id,
      lang: r.lang,
      label: r.label,
      ruleScore: a.ruleScore,
      modelScore: +p.toFixed(4),
      fusedScore: +fused.score.toFixed(4),
      rules: a.risk !== 'low',
      classifier: p >= MODEL_THRESHOLD,
      fused: fused.risk !== 'low',
    });
  }
  perMessage[name] = rows;
  const out = { file: path.relative(ROOT, file), file_sha256: sha256(readFileSync(file)), messages: rows.length, by_lang: {} };
  for (const lang of [...LANGS, 'all']) {
    const sub = rows.filter((r) => lang === 'all' || r.lang === lang);
    out.by_lang[lang] = {
      rules: metrics(sub, 'rules'),
      classifier: metrics(sub, 'classifier'),
      fused: metrics(sub, 'fused'),
      fusion_vs_rules: transitions(sub),
    };
  }
  report.sets[name] = out;

  console.log(`\n${name} (${rows.length})`);
  console.log('lang  path        prec  recall  FPR    TP  FP  FN  TN');
  for (const lang of [...LANGS, 'all']) {
    for (const key of ['rules', 'classifier', 'fused']) {
      const m = out.by_lang[lang][key];
      const f = (x) => (x === null ? ' n/a' : x.toFixed(2));
      console.log(
        `${lang.padEnd(5)} ${key.padEnd(10)}  ${f(m.precision)}  ${f(m.recall)}   ${f(m.fpr)}  ${String(m.tp).padStart(3)} ${String(m.fp).padStart(3)} ${String(m.fn).padStart(3)} ${String(m.tn).padStart(3)}`,
      );
    }
  }
}

if (SETS.holdout) report.holdout_stats = JSON.parse(readFileSync(path.join(HERE, 'holdout_stats.json'), 'utf8'));
if (SETS.holdout2_ko) report.holdout2_ko_stats = JSON.parse(readFileSync(path.join(HERE, 'holdout2_ko_stats.json'), 'utf8'));
writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`);
const suffix = setsArg === DEFAULT_SETS ? '' : `_${Object.keys(SETS).join('_')}`;
const scoresPath = path.join(HERE, `scores_${engineCommit}${suffix}.json`);
writeFileSync(scoresPath, `${JSON.stringify(perMessage)}\n`);
console.log(`\nwrote ${path.relative(ROOT, outPath)} and ${path.relative(ROOT, scoresPath)}`);
