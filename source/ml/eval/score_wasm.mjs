// Scores the validation and eval sets with the shipped model exactly as the browser runs it:
// transformers.js tokenizer (truncation to model_max_length) + onnxruntime-web WASM, one thread,
// one message at a time. Output feeds ml/eval/add_wasm.py.
//   node ml/eval/score_wasm.mjs <model folder> <processed data dir> <out.json> [input prefix]

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "..", "node_check", "package.json"));
const { AutoTokenizer, env } = await import(require.resolve("@huggingface/transformers"));
const ort = await import(require.resolve("onnxruntime-web"));

const [modelDir, dataDir, outPath] = process.argv.slice(2, 5).map((p) => path.resolve(p));
const prefix = process.argv[5] ?? "";
env.allowRemoteModels = false;
env.localModelPath = path.dirname(modelDir) + path.sep;
ort.env.wasm.numThreads = 1;

const tokenizer = await AutoTokenizer.from_pretrained(path.basename(modelDir));
const session = await ort.InferenceSession.create(readFileSync(path.join(modelDir, "onnx", "model_quantized.onnx")),
  { executionProviders: ["wasm"] });

async function score(text) {
  const enc = tokenizer(prefix + text, { truncation: true });
  const ids = Array.from(enc.input_ids.data, Number);
  const t = (arr) => new ort.Tensor("int64", BigInt64Array.from(arr, BigInt), [1, arr.length]);
  const out = await session.run({ input_ids: t(ids), attention_mask: t(ids.map(() => 1)), token_type_ids: t(ids.map(() => 0)) });
  const [a, b] = out.logits.data;
  return 1 / (1 + Math.exp(a - b));
}

const files = readdirSync(dataDir).filter((f) => f === "val.jsonl" || f.startsWith("eval_"));
const result = { prefix, runtime: `onnxruntime-web ${ort.env.versions?.web ?? ""} wasm, 1 thread, Node ${process.version}`,
  cpu: os.cpus()[0].model, scores: {}, latency_ms: [] };
for (const file of files.sort()) {
  const rows = readFileSync(path.join(dataDir, file), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const scores = [];
  for (const row of rows) {
    const t0 = performance.now();
    scores.push(await score(row.text));
    result.latency_ms.push(performance.now() - t0);
  }
  result.scores[file.replace(/\.jsonl$/, "")] = scores;
  console.log(file, rows.length);
}
const lat = [...result.latency_ms].sort((x, y) => x - y);
result.latency = { messages: lat.length, median_ms: +lat[Math.floor(lat.length / 2)].toFixed(2),
  p95_ms: +lat[Math.floor(lat.length * 0.95)].toFixed(2) };
delete result.latency_ms;
console.log(result.runtime, result.cpu, result.latency);
writeFileSync(outPath, JSON.stringify(result) + "\n");
