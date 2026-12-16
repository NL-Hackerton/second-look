# Second Look scam classifier

A small multilingual text classifier that scores how likely a short message (SMS, chat or email text) is a scam.
It runs entirely in the browser with transformers.js; the message never leaves the device.

## Usage

```js
import { pipeline } from "@huggingface/transformers";
const classify = await pipeline("text-classification", "second-look-classifier", { dtype: "q8" });
const scores = await classify("query: " + message, { top_k: null });
const pScam = scores.find((s) => s.label === "scam").score;
```

- Every input must start with the prefix `"query: "` (the model was trained that way).
- Labels: `legit` (0) and `scam` (1). Inputs are cut to 128 tokens (`model_max_length` in `tokenizer_config.json`).
- Suggested reading of P(scam): at or above 0.5 "suspicious"; at or above 0.89 (the threshold chosen on validation
  data for the browser runtime) "likely scam". Use it together with the rule-based tactic evidence, not alone.

## Files

| File | Size |
|---|---:|
| `onnx/model_quantized.onnx` | 36.2 MB |
| `tokenizer.json` | 1.5 MB |
| `config.json`, `tokenizer_config.json`, `special_tokens_map.json` | < 1 KB each |

## Intended use

- Second signal, next to an explainable rule engine, for people (especially older adults and their families) who
  want a second look at a suspicious message in English, Korean or Spanish.
- Educational prototype. Not a spam filter, not a fraud-prevention guarantee, and not a basis for blocking
  messages or accusing a sender.

## How it was built

- Base: [`intfloat/multilingual-e5-small`](https://huggingface.co/intfloat/multilingual-e5-small) (MIT).
- Fine-tuned for binary classification on CPU with the input embedding matrix frozen, 128-token inputs, the
  `"query: "` prefix, lr 5e-5, 3 epochs (best validation epoch kept).
- Vocabulary trimmed from 250,002 to 35,850 Unigram pieces (pieces used by the project's train, val and eval texts
  plus every single Hangul, Latin, digit and punctuation piece). Tokenization of all 31,842 project texts is
  identical before and after trimming, and the logits are unchanged.
- Exported to ONNX; MatMul and embedding weights quantized to 8 bits (dynamic, per channel, unsigned), a setting
  chosen for fidelity in the onnxruntime-web WASM runtime.

## Training data

- [UCI SMS Spam Collection](https://archive.ics.uci.edu/dataset/228/sms+spam+collection) (CC BY 4.0), training part.
- [`ealvaradob/phishing-dataset`](https://huggingface.co/datasets/ealvaradob/phishing-dataset) (Apache-2.0),
  email and SMS texts only, 4,000 rows.
- AI-generated English, Korean and Spanish scam and ordinary messages written for this project by Claude Opus 5.5
  (Anthropic), covering eight manipulation tactics; disclosed as synthetic. All Korean and Spanish training data
  is synthetic.

Non-commercial and GPL datasets were used only for evaluation, never for training.

## Evaluation (shipped file, onnxruntime-web WASM, as in the browser)

ROC-AUC with bootstrap 95% intervals; FPR = share of legit messages flagged at 0.5.

| Eval set | n (scam / legit) | ROC-AUC | Recall @ 0.5 | FPR @ 0.5 | Baseline AUC |
|---|---|---|---|---|---|
| English SMS, UCI held-out (real) | 128 / 903 | 0.996 [0.992, 0.999] | 92.2% | 0.4% | 0.982 |
| English email/SMS, ealvaradob held-out (real) | 716 / 1214 | 0.996 [0.992, 0.998] | 96.4% | 1.1% | 0.967 |
| Korean SMS, kor-smishing-message sample (real) | 1287 / 2713 | 0.925 [0.917, 0.933] | 82.4% | 14.6% | 0.941 |
| Korean smishing lures, KR-MOB-SMISHING (synthetic, positives only) | 73 / 0 | n/a | 98.6% | n/a | n/a |
| Spanish SMS, SMS Spam Mexico | 165 / 135 | 0.978 [0.960, 0.992] | 66.1% | 2.2% | 1.000 |
| Spanish, machine-translated UCI held-out | 128 / 890 | 0.984 [0.969, 0.994] | 93.0% | 3.9% | 0.980 |

Baseline: `Horizon-Labs/phishing-scam-detector-base` (307M parameters, 641 MB int8 ONNX), scored on the same
sets. Latency of this model in onnxruntime-web WASM, one thread, Apple M5 Pro, tokenization included: median
37 ms per message. Full tables, the AI-generated held-out sets and the method are in `ml/RESULTS.md` of the
project repository.

## Limitations

- Korean and Spanish ability comes from AI-generated training messages; real-data evaluation in those languages
  is small (one real Korean corpus, a 300-message Spanish set) and false alarms on real Korean messages are high
  (about 15% at 0.5, many of them advertising).
- Misses some scams with no link, payment or prize cue, and short notices with a lookalike domain written without
  `http`; flags some lawful marketing.
- Judges only the first 128 tokens. Scores can shift slightly between runtimes (native vs WASM).
- No user study; no claim that it prevents fraud.

## License and credits

- Weights: MIT, derived from `intfloat/multilingual-e5-small` (MIT, Liang Wang et al., "Multilingual E5 Text
  Embeddings: A Technical Report", 2024).
- Training data credits: UCI SMS Spam Collection by Tiago A. Almeida and José María Gómez Hidalgo (CC BY 4.0);
  phishing-dataset by Esteban Alvarado (`ealvaradob`, Apache-2.0).
- Evaluation-only data: `jmjmjm3/kor-smishing-message` (CC BY-NC-SA 4.0), `DimensionV/KR-MOB-SMISHING-v1`
  (CC BY-NC 4.0), SMS Spam Mexico by Aldo Ivan Becerril Vargas (CC BY-SA 4.0),
  `dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset` (GPL).
- Runtime: transformers.js and onnxruntime-web (Apache-2.0 / MIT).
