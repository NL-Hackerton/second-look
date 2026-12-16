// Compares quantized ONNX candidates on onnxruntime-web (WASM, the browser runtime) and
// onnxruntime-node against the fp32 graph, using the token ids in results/tokenizer_reference.json.
//   node ml/eval/wasm_parity.mjs <fp32.onnx> <candidate.onnx> [more candidates...]

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "..", "node_check", "package.json"));
const ortWeb = await import(require.resolve("onnxruntime-web"));
const ortNode = await import(require.resolve("onnxruntime-node"));
ortWeb.env.wasm.numThreads = 1;

const [fp32Path, ...candidates] = process.argv.slice(2);
const refs = JSON.parse(readFileSync(path.join(here, "..", "results", "tokenizer_reference.json"), "utf8"));

function feeds(ort, ids) {
  const n = ids.length;
  const t = (arr) => new ort.Tensor("int64", BigInt64Array.from(arr, BigInt), [1, n]);
  return { input_ids: t(ids), attention_mask: t(ids.map(() => 1)), token_type_ids: t(ids.map(() => 0)) };
}

async function scores(ort, session) {
  const out = [];
  for (const { ids } of refs) {
    const [a, b] = (await session.run(feeds(ort, ids))).logits.data;
    out.push(1 / (1 + Math.exp(a - b)));
  }
  return out;
}

const reference = await scores(ortNode, await ortNode.InferenceSession.create(fp32Path));
const report = { texts: refs.length, candidates: {} };
for (const file of candidates) {
  const row = {};
  for (const [name, ort, session] of [
    ["node", ortNode, await ortNode.InferenceSession.create(file)],
    ["wasm", ortWeb, await ortWeb.InferenceSession.create(readFileSync(file), { executionProviders: ["wasm"] })],
  ]) {
    const s = await scores(ort, session);
    const d = s.map((v, i) => Math.abs(v - reference[i]));
    row[name] = {
      mean_abs_dp: +(d.reduce((x, y) => x + y, 0) / d.length).toFixed(5),
      max_abs_dp: +Math.max(...d).toFixed(4),
      decision_flips_at_0_5: s.filter((v, i) => (v >= 0.5) !== (reference[i] >= 0.5)).length,
    };
  }
  report.candidates[path.basename(file)] = row;
  console.log(path.basename(file), JSON.stringify(row));
}
writeFileSync(path.join(here, "..", "results", "wasm_parity.json"), JSON.stringify(report, null, 2) + "\n");
