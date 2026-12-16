// Loads the shipped classifier folder with @huggingface/transformers exactly as the web app
// does (text-classification pipeline, local files only) and prints predictions. The model
// expects the e5 input prefix "query: " in front of every message.
//
// Setup (dependency lives in a gitignored folder):
//   npm install --prefix ml/node_check @huggingface/transformers
//   node ml/check_transformersjs.mjs [model folder]

import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "node_check", "package.json"));
const { pipeline, env, AutoTokenizer } = await import(require.resolve("@huggingface/transformers"));

const modelDir = path.resolve(process.argv[2] ?? path.join(here, "..", "app", "public", "models", "second-look-classifier"));
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = path.dirname(modelDir) + path.sep;

const examples = [
  ["en", "Your parcel could not be delivered. Pay the 1.99 USD redelivery fee within 24 hours: usps-redeliver.top/pay"],
  ["en", "Hi Mom, I lost my phone, this is my new number. Can you send $400 for a bill? Don't tell Dad yet."],
  ["en", "Running 10 minutes late, see you at the cafe."],
  ["en", "Your appointment with Dr. Patel is on Monday at 10:30. Reply C to confirm."],
  ["ko", "[국민건강보험] 미수령 환급금이 있습니다. 기한 내 신청하세요 http://nhis-refund.xyz"],
  ["ko", "엄마 나 폰 액정 깨져서 수리 맡겼어. 급하게 결제할 게 있는데 카드 사진 좀 보내줘"],
  ["ko", "엄마 오늘 저녁 뭐 먹을까? 퇴근하고 장 봐 갈게"],
  ["ko", "[CJ대한통운] 고객님의 상품이 오늘 오후 2시~4시 사이 배송 예정입니다."],
  ["es", "Correos: su paquete está retenido. Pague 1,99 € para la entrega: correos-envio.info"],
  ["es", "Le habla la Policía Nacional. Su cuenta está bajo investigación, no se lo diga a nadie y llame ya."],
  ["es", "Mamá, ya salí de clase, voy en el autobús."],
  ["es", "Centro de Salud: tiene cita con su médico el lunes a las 10:30."],
];

const PREFIX = "query: ";
const started = performance.now();
const classify = await pipeline("text-classification", path.basename(modelDir), { dtype: "q8", device: "cpu" });
console.log(`loaded ${modelDir} in ${((performance.now() - started) / 1000).toFixed(2)} s`);

for (const [lang, text] of examples) {
  const t0 = performance.now();
  const [top] = await classify(PREFIX + text, { top_k: 1 });
  const scores = await classify(PREFIX + text, { top_k: null });
  const scam = scores.find((s) => s.label === "scam").score;
  console.log(`${lang}  ${top.label.padEnd(5)}  P(scam)=${scam.toFixed(3)}  ${(performance.now() - t0).toFixed(0)} ms  ${text}`);
}

// Token ids must match the Python reference written by ml/eval/tokenizer_reference.py.
const refPath = path.join(here, "results", "tokenizer_reference.json");
if (existsSync(refPath)) {
  const tokenizer = await AutoTokenizer.from_pretrained(path.basename(modelDir));
  const refs = JSON.parse(readFileSync(refPath, "utf8"));
  let mismatches = 0;
  for (const { text, ids } of refs) {
    const got = Array.from(tokenizer(text, { truncation: true }).input_ids.data, Number);
    if (got.length !== ids.length || got.some((v, i) => v !== ids[i])) {
      mismatches += 1;
      if (mismatches <= 3) console.log(`token mismatch: ${JSON.stringify(text.slice(0, 80))}`);
    }
  }
  console.log(`tokenizer parity with Python: ${refs.length - mismatches}/${refs.length} texts identical`);
  if (mismatches) process.exitCode = 1;
}

// The browser runs the same graph on the onnxruntime-web WASM backend (single thread on
// GitHub Pages). Run it here too and compare with the native result used above.
const ortWeb = await import(require.resolve("onnxruntime-web"));
const ortNode = await import(require.resolve("onnxruntime-node"));
ortWeb.env.wasm.numThreads = 1;
const onnxPath = path.join(modelDir, "onnx", "model_quantized.onnx");
const webSession = await ortWeb.InferenceSession.create(readFileSync(onnxPath), { executionProviders: ["wasm"] });
const nodeSession = await ortNode.InferenceSession.create(onnxPath);
const tokenizer = await AutoTokenizer.from_pretrained(path.basename(modelDir));
let maxDiff = 0;
for (const [, text] of examples) {
  const enc = tokenizer(PREFIX + text, { truncation: true });
  const feeds = (ort) => Object.fromEntries(["input_ids", "attention_mask", "token_type_ids"].map((name) => {
    const t = name === "token_type_ids" ? enc.input_ids.map(() => 0n) : enc[name];
    return [name, new ort.Tensor("int64", BigInt64Array.from(t.data, BigInt), t.dims)];
  }));
  const a = (await webSession.run(feeds(ortWeb))).logits.data;
  const b = (await nodeSession.run(feeds(ortNode))).logits.data;
  for (let i = 0; i < a.length; i++) maxDiff = Math.max(maxDiff, Math.abs(a[i] - b[i]));
}
console.log(`onnxruntime-web (wasm) vs onnxruntime-node logits: max abs difference ${maxDiff.toExponential(2)} over ${examples.length} texts`);
