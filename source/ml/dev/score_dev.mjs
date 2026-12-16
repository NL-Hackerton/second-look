#!/usr/bin/env node
// Classifier scores for the rule-engine development set (ml/dev only; never
// the frozen test set or the fusion hold-out). Runs the shipped 8-bit model
// as the browser does: transformers.js tokenizer, "query: " prefix,
// truncation to 128 tokens, onnxruntime-web WASM, one thread.
//
//   npm install --prefix ml/node_check @huggingface/transformers   (once; gitignored)
//   node ml/dev/score_dev.mjs        # writes ml/dev/.cache/classifier_scores.json (gitignored)
//
// eval_dev.mjs reads the cache to report classifier-only and fused detection.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const require = createRequire(path.join(ROOT, 'ml', 'node_check', 'package.json'));
const { AutoTokenizer, env } = await import(require.resolve('@huggingface/transformers'));
const ort = await import(require.resolve('onnxruntime-web'));

const MODEL_DIR = path.join(ROOT, 'app/public/models/second-look-classifier');
const ONNX = path.join(MODEL_DIR, 'onnx', 'model_quantized.onnx');
const OUT = path.join(HERE, '.cache', 'classifier_scores.json');

env.allowRemoteModels = false;
env.localModelPath = path.dirname(MODEL_DIR) + path.sep;
ort.env.wasm.numThreads = 1;
const tokenizer = await AutoTokenizer.from_pretrained(path.basename(MODEL_DIR));
const onnx = readFileSync(ONNX);
const session = await ort.InferenceSession.create(onnx, { executionProviders: ['wasm'] });
const id2label = JSON.parse(readFileSync(path.join(MODEL_DIR, 'config.json'), 'utf8')).id2label;
const SCAM = Number(Object.keys(id2label).find((k) => id2label[k] === 'scam'));

async function score(text) {
  const enc = tokenizer(`query: ${text}`, { truncation: true });
  const ids = Array.from(enc.input_ids.data, Number);
  const t = (arr) => new ort.Tensor('int64', BigInt64Array.from(arr, BigInt), [1, arr.length]);
  const out = await session.run({ input_ids: t(ids), attention_mask: t(ids.map(() => 1)), token_type_ids: t(ids.map(() => 0)) });
  const logits = Array.from(out.logits.data);
  const max = Math.max(...logits);
  const exp = logits.map((v) => Math.exp(v - max));
  return exp[SCAM] / exp.reduce((a, b) => a + b, 0);
}

const scores = {};
for (const file of ['dev.jsonl', 'dev_synth.jsonl', 'dev_ko2.jsonl']) {
  const p = path.join(HERE, file);
  if (!existsSync(p)) continue;
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const r = JSON.parse(line);
    scores[r.id] = +(await score(r.text)).toFixed(5);
  }
}
mkdirSync(path.dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify({ onnx_sha256: createHash('sha256').update(onnx).digest('hex'), prefix: 'query: ', scores }, null, 1)}\n`);
console.log(`scored ${Object.keys(scores).length} messages -> ${path.relative(ROOT, OUT)}`);
