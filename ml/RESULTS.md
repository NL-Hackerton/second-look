# Classifier results

Second Look ships a small multilingual scam / legit text classifier that runs in the browser. This page reports
how it was built and how it scores on held-out data. All numbers were produced by the scripts in `ml/` and are
stored in `ml/results/metrics.json`; data sources and licenses are in `ml/DATA.md`.

## Model in one paragraph

`intfloat/multilingual-e5-small` (MIT, 12 layers, hidden size 384, XLM-R Unigram vocabulary of 250,002 pieces)
fine-tuned for binary classification (`legit` / `scam`) with the input embedding matrix frozen, inputs of at most
128 tokens and the e5 input prefix `"query: "`. The vocabulary was then trimmed to the 35,850 pieces needed by the
train, val and eval texts plus every single Hangul, Latin (including accented), digit and punctuation piece, the
model was exported to ONNX, and the weights of all MatMul and embedding (Gather) nodes were quantized to 8 bits
(dynamic quantization, per channel, unsigned). The shipped folder `app/public/models/second-look-classifier/` is
37.7 MB (ONNX file 36.2 MB) and loads with `pipeline("text-classification", ...)` from `@huggingface/transformers`.

| Stage | Vocabulary | Weights file |
|---|---:|---:|
| Base model, fp32 | 250,002 | 470.6 MB (safetensors) |
| Trimmed vocabulary, fp32 | 35,850 | 141.6 MB (safetensors) |
| Trimmed vocabulary, 8-bit ONNX (shipped) | 35,850 | 36.2 MB |

## Training and selection

- Data: UCI SMS Spam (train part), 4,000 rows of `ealvaradob/phishing-dataset` texts, and AI-generated English,
  Korean and Spanish messages (repeated 4 times per epoch); 13,196 training rows per epoch. See `ml/DATA.md`.
- Hardware: CPU only (16-core x86 host shared with other jobs; the GPU had under 1 GB free VRAM and a CUDA
  PyTorch install did not fit the 5 GB disk budget). Batch 32, AdamW, linear schedule with 6% warm-up, 3 epochs,
  about 12 minutes per epoch.
- Selection metric: mean ROC-AUC over the validation sources, checked after every epoch; the best epoch is kept.

| Run | lr | Input prefix | Val macro-AUC by epoch (1 / 2 / 3) | Kept |
|---|---|---|---|---|
| `run_lr5e-5` | 5e-5 | none | 0.9940 / 0.9964 / 0.9948 | epoch 2 |
| `run_lr5e-5_query` | 5e-5 | `"query: "` | 0.9962 / 0.9980 / **0.9986** | epoch 3, shipped |

An earlier comparison on a previous data version (before the English synthetic set was added) ran lr 1e-4 for
one epoch without a clear gain over 5e-5 (0.9935 vs 0.9928 after epoch 1) and was stopped to save CPU time; the
learning rate was fixed at 5e-5. The synthetic validation sources reach AUC 1.0 after one epoch, so selection is
driven mostly by the real English validation data.

## Vocabulary trimming check

`ml/trim_vocab.py` verifies, for every train, val and eval text (31,842 texts), that the trimmed tokenizer
produces exactly the same token strings as the original one (0 mismatches), and that the trimmed model's logits on
a 640-text sample equal the full model's (maximum absolute difference 0.0). `ml/check_transformersjs.mjs` then
checks that transformers.js produces the same token ids as the Python `tokenizers` library on 562 texts
(562/562 identical).

## Quantization choice

Dynamic quantization settings were compared by how far P(scam) moves away from the fp32 ONNX model, without
labels: on the 2,539 validation texts with native onnxruntime (`ml/results/quant_sweep.json`), and on 562
reference texts with both onnxruntime-node and onnxruntime-web WASM, the runtime used in the browser
(`ml/results/wasm_parity.json`).

| Setting | Size | WASM mean abs. change in P(scam) | WASM decision flips at 0.5 (of 562) | Native mean abs. change (val, 2,539) |
|---|---:|---:|---:|---:|
| int8 weights, per tensor | 36.0 MB | 0.0204 | 11 | 0.0098 |
| int8 weights, per channel | 36.2 MB | 0.0101 | 7 | 0.0056 |
| uint8 weights, per channel (**shipped**) | 36.2 MB | 0.0065 | 2 | 0.0049 |
| int8 per channel, reduced range | 36.2 MB | 0.0051 | 2 | 0.0051 |
| int8 per channel, embeddings kept fp32 | 78.1 MB | 0.0084 | 5 | 0.0052 |

Signed 8-bit weights behave differently in the WASM kernels than in native onnxruntime, so the setting was chosen
for the browser runtime. The shipped setting was selected on the previous training run; on the final model the
reduced-range int8 variant is marginally closer on WASM (0.0051 vs 0.0065, same number of flips), a difference
too small to matter. Native onnxruntime and WASM can still disagree on individual messages (largest logit
difference on the 12 check messages: 0.22), which is why the headline table below is measured in the WASM
runtime.

## Evaluation

Eval sets never used for training or selection (licenses and composition in `ml/DATA.md`):

| Set | Language | What it is |
|---|---|---|
| `uci_test` | en | Real SMS, UCI held-out 20% |
| `en_phish_texts` | en | Real emails and SMS, ealvaradob held-out 10% |
| `ko_jm` | ko | Real Korean SMS and short texts, `jmjmjm3/kor-smishing-message`, stratified sample of 4,000 (eval only, CC BY-NC-SA) |
| `ko_dv` | ko | Smishing lures from `DimensionV/KR-MOB-SMISHING-v1`, synthetic third-party data, positives only (eval only, CC BY-NC) |
| `es_mx` | es | SMS Spam Mexico, 300 messages, partly author-constructed (eval only, CC BY-SA) |
| `es_mt_uci` | es | Machine translation of `uci_test` (eval only) |
| `en_synthetic`, `ko_synthetic`, `es_synthetic` | en, ko, es | Held-out AI-generated templates (never seen in training, but written by the same generator) |

Models compared:

- full_fp32: fine-tuned model before trimming (PyTorch);
- trimmed_fp32: trimmed vocabulary, fp32 ONNX;
- shipped 8-bit ONNX scored with native onnxruntime, and with onnxruntime-web WASM through the transformers.js
  tokenizer (the browser path; `ml/eval/score_wasm.mjs`);
- baseline: `Horizon-Labs/phishing-scam-detector-base` (Apache-2.0, mmBERT-base, 307M parameters),
  `onnx/model_quantized.onnx`, scored as P(fraud) + P(spam) = 1 - P(legitimate), the score its model card uses
  for "unwanted".

Every model sees at most 128 tokens. Each model's operating threshold is the one that maximizes mean F1 over the
validation sources (grid 0.05 to 0.95); it is then applied unchanged to the eval sets. Confidence intervals are
95% percentile intervals from 1,000 bootstrap resamples drawn within each class.

## Results

#### Shipped 8-bit ONNX, onnxruntime-web WASM (browser runtime), operating threshold 0.89

| Eval set | n (scam / legit) | ROC-AUC | F1 @ 0.5 | FPR % @ 0.5 | Recall % @ 0.5 | F1 @ 0.89 | FPR % @ 0.89 | Recall % @ 0.89 |
|---|---|---|---|---|---|---|---|---|
| `uci_test` | 128 / 903 | 0.996 [0.992, 0.999] | 0.944 [0.911, 0.972] | 0.4 [0.1, 0.9] | 92.2 [87.5, 96.9] | 0.956 [0.926, 0.980] | 0.1 [0.0, 0.3] | 92.2 [87.5, 96.9] |
| `en_phish_texts` | 716 / 1214 | 0.996 [0.992, 0.998] | 0.972 [0.963, 0.980] | 1.1 [0.6, 1.8] | 96.4 [95.0, 97.8] | 0.962 [0.951, 0.971] | 1.0 [0.5, 1.6] | 94.1 [92.5, 95.8] |
| `ko_jm` | 1287 / 2713 | 0.925 [0.917, 0.933] | 0.773 [0.756, 0.789] | 14.6 [13.3, 16.0] | 82.4 [80.2, 84.4] | 0.772 [0.755, 0.788] | 12.5 [11.3, 13.8] | 79.5 [77.1, 81.6] |
| `ko_dv` | 73 / 0 | n/a | n/a | n/a | 98.6 [95.9, 100.0] | n/a | n/a | 95.9 [90.4, 100.0] |
| `es_mx` | 165 / 135 | 0.978 [0.960, 0.992] | 0.787 [0.731, 0.835] | 2.2 [0.0, 5.2] | 66.1 [58.8, 73.3] | 0.742 [0.680, 0.800] | 2.2 [0.0, 5.2] | 60.0 [52.7, 67.3] |
| `es_mt_uci` | 128 / 890 | 0.984 [0.969, 0.994] | 0.844 [0.804, 0.886] | 3.9 [2.6, 5.3] | 93.0 [89.1, 96.9] | 0.856 [0.817, 0.898] | 3.5 [2.2, 4.7] | 93.0 [89.1, 96.9] |
| `en_synthetic` | 69 / 69 | 0.956 [0.925, 0.980] | 0.840 [0.772, 0.901] | 10.1 [4.3, 17.4] | 79.7 [69.6, 88.4] | 0.853 [0.783, 0.915] | 7.2 [1.5, 14.5] | 79.7 [69.6, 88.4] |
| `ko_synthetic` | 70 / 82 | 0.990 [0.978, 0.998] | 0.917 [0.873, 0.958] | 9.8 [3.7, 17.1] | 94.3 [88.6, 98.6] | 0.923 [0.879, 0.959] | 8.5 [3.7, 14.6] | 94.3 [88.6, 98.6] |
| `es_synthetic` | 66 / 59 | 0.994 [0.985, 1.000] | 0.917 [0.880, 0.957] | 20.3 [10.2, 30.5] | 100.0 [100.0, 100.0] | 0.936 [0.898, 0.971] | 15.2 [6.8, 25.4] | 100.0 [100.0, 100.0] |

Brackets: bootstrap 95% confidence interval (1,000 stratified resamples). FPR = share of legit messages flagged; recall = share of scam messages flagged.

#### ROC-AUC by model

| Eval set | Full vocab, fp32 (PyTorch) | Trimmed vocab, fp32 ONNX | Shipped 8-bit ONNX, native onnxruntime | Shipped 8-bit ONNX, onnxruntime-web WASM (browser runtime) | Baseline: Horizon-Labs base, int8 ONNX |
|---|---|---|---|---|---|
| `uci_test` | 0.997 [0.993, 0.999] | 0.997 [0.993, 0.999] | 0.997 [0.993, 0.999] | 0.996 [0.992, 0.999] | 0.982 [0.974, 0.989] |
| `en_phish_texts` | 0.996 [0.993, 0.998] | 0.996 [0.993, 0.998] | 0.996 [0.993, 0.998] | 0.996 [0.992, 0.998] | 0.967 [0.959, 0.974] |
| `ko_jm` | 0.930 [0.922, 0.937] | 0.932 [0.925, 0.940] | 0.925 [0.916, 0.933] | 0.925 [0.917, 0.933] | 0.941 [0.934, 0.948] |
| `ko_dv` | n/a | n/a | n/a | n/a | n/a |
| `es_mx` | 0.978 [0.960, 0.991] | 0.978 [0.959, 0.991] | 0.979 [0.962, 0.992] | 0.978 [0.960, 0.992] | 1.000 [1.000, 1.000] |
| `es_mt_uci` | 0.983 [0.966, 0.994] | 0.983 [0.968, 0.995] | 0.982 [0.965, 0.994] | 0.984 [0.969, 0.994] | 0.980 [0.970, 0.989] |
| `en_synthetic` | 0.962 [0.933, 0.983] | 0.962 [0.932, 0.984] | 0.954 [0.921, 0.980] | 0.956 [0.925, 0.980] | 1.000 [0.999, 1.000] |
| `ko_synthetic` | 0.993 [0.982, 0.999] | 0.993 [0.983, 0.998] | 0.993 [0.982, 0.999] | 0.990 [0.978, 0.998] | 0.959 [0.932, 0.981] |
| `es_synthetic` | 0.997 [0.992, 1.000] | 0.997 [0.992, 1.000] | 0.998 [0.992, 1.000] | 0.994 [0.985, 1.000] | 0.995 [0.986, 1.000] |

#### F1 and false-positive rate at each model's validation-chosen threshold

| Eval set | Full vocab, fp32 (PyTorch) (t=0.29) F1 / FPR % / recall % | Trimmed vocab, fp32 ONNX (t=0.29) F1 / FPR % / recall % | Shipped 8-bit ONNX, native onnxruntime (t=0.18) F1 / FPR % / recall % | Shipped 8-bit ONNX, onnxruntime-web WASM (browser runtime) (t=0.89) F1 / FPR % / recall % | Baseline: Horizon-Labs base, int8 ONNX (t=0.51) F1 / FPR % / recall % |
|---|---|---|---|---|---|
| `uci_test` | 0.944 / 0.5 / 93.0 | 0.944 / 0.5 / 93.0 | 0.936 / 0.7 / 92.2 | 0.956 / 0.1 / 92.2 | 0.780 / 5.2 / 87.5 |
| `en_phish_texts` | 0.978 / 1.2 / 97.8 | 0.977 / 1.1 / 97.4 | 0.976 / 1.3 / 97.4 | 0.962 / 1.0 / 94.1 | 0.863 / 13.3 / 93.2 |
| `ko_jm` | 0.765 / 18.4 / 86.1 | 0.774 / 17.0 / 85.8 | 0.772 / 16.7 / 85.1 | 0.772 / 12.5 / 79.5 | 0.838 / 14.0 / 93.5 |
| `ko_dv` | n/a / n/a / 100.0 | n/a / n/a / 100.0 | n/a / n/a / 97.3 | n/a / n/a / 95.9 | n/a / n/a / 100.0 |
| `es_mx` | 0.825 / 2.2 / 71.5 | 0.825 / 2.2 / 71.5 | 0.817 / 2.2 / 70.3 | 0.742 / 2.2 / 60.0 | 1.000 / 0.0 / 100.0 |
| `es_mt_uci` | 0.836 / 4.4 / 93.8 | 0.836 / 4.4 / 93.8 | 0.822 / 4.9 / 93.8 | 0.856 / 3.5 / 93.0 | 0.767 / 6.7 / 91.4 |
| `en_synthetic` | 0.851 / 11.6 / 82.6 | 0.851 / 11.6 / 82.6 | 0.844 / 13.0 / 82.6 | 0.853 / 7.2 / 79.7 | 0.965 / 7.2 / 100.0 |
| `ko_synthetic` | 0.917 / 9.8 / 94.3 | 0.917 / 9.8 / 94.3 | 0.917 / 9.8 / 94.3 | 0.923 / 8.5 / 94.3 | 0.878 / 9.8 / 87.1 |
| `es_synthetic` | 0.917 / 20.3 / 100.0 | 0.917 / 20.3 / 100.0 | 0.923 / 18.6 / 100.0 | 0.936 / 15.2 / 100.0 | 0.954 / 3.4 / 93.9 |

#### F1 and false-positive rate at threshold 0.5

| Eval set | Full vocab, fp32 (PyTorch) F1 / FPR % / recall % | Trimmed vocab, fp32 ONNX F1 / FPR % / recall % | Shipped 8-bit ONNX, native onnxruntime F1 / FPR % / recall % | Shipped 8-bit ONNX, onnxruntime-web WASM (browser runtime) F1 / FPR % / recall % | Baseline: Horizon-Labs base, int8 ONNX F1 / FPR % / recall % |
|---|---|---|---|---|---|
| `uci_test` | 0.944 / 0.5 / 93.0 | 0.944 / 0.5 / 93.0 | 0.948 / 0.3 / 92.2 | 0.944 / 0.4 / 92.2 | 0.780 / 5.2 / 87.5 |
| `en_phish_texts` | 0.976 / 1.2 / 97.2 | 0.976 / 1.1 / 97.2 | 0.974 / 1.1 / 96.7 | 0.972 / 1.1 / 96.4 | 0.863 / 13.9 / 93.7 |
| `ko_jm` | 0.768 / 17.4 / 85.2 | 0.776 / 15.9 / 84.7 | 0.770 / 15.2 / 82.5 | 0.773 / 14.6 / 82.4 | 0.837 / 14.3 / 93.7 |
| `ko_dv` | n/a / n/a / 100.0 | n/a / n/a / 100.0 | n/a / n/a / 97.3 | n/a / n/a / 98.6 | n/a / n/a / 100.0 |
| `es_mx` | 0.821 / 2.2 / 70.9 | 0.821 / 2.2 / 70.9 | 0.787 / 2.2 / 66.1 | 0.787 / 2.2 / 66.1 | 0.997 / 0.7 / 100.0 |
| `es_mt_uci` | 0.842 / 4.2 / 93.8 | 0.842 / 4.2 / 93.8 | 0.839 / 4.3 / 93.8 | 0.844 / 3.9 / 93.0 | 0.760 / 7.1 / 91.4 |
| `en_synthetic` | 0.842 / 11.6 / 81.2 | 0.842 / 11.6 / 81.2 | 0.842 / 11.6 / 81.2 | 0.840 / 10.1 / 79.7 | 0.965 / 7.2 / 100.0 |
| `ko_synthetic` | 0.917 / 9.8 / 94.3 | 0.917 / 9.8 / 94.3 | 0.917 / 9.8 / 94.3 | 0.917 / 9.8 / 94.3 | 0.878 / 9.8 / 87.1 |
| `es_synthetic` | 0.917 / 20.3 / 100.0 | 0.917 / 20.3 / 100.0 | 0.923 / 18.6 / 100.0 | 0.917 / 20.3 / 100.0 | 0.954 / 3.4 / 93.9 |

#### Size and CPU latency (batch size 1, onnxruntime 1.32.0, x86_64)

| Model | ONNX file | Latency median / p95 ms, 1 thread | Latency median / p95 ms, 4 threads |
|---|---|---|---|
| Shipped 8-bit ONNX, native onnxruntime | 36.2 MB | 7.67 / 21.86 | 5.02 / 12.95 |
| Baseline: Horizon-Labs base, int8 ONNX | 641.1 MB | 71.53 / 163.01 | 31.03 / 70.68 |

Browser runtime: onnxruntime-web 1.31.0-dev.20260914-8d85527a0 wasm, 1 thread, Node v26.14.0 on Apple M5 Pro, including tokenization: median 37.11 ms, p95 121.24 ms per message over 11306 messages.

Shipped folder total: 37.7 MB.

Server CPU latency was measured on the shared 16-core x86 host while other jobs were running, so absolute values
are noisy; the ratio between the two models is the useful part.

## Reading the results

- **English:** the shipped model matches or beats the baseline, whose ONNX file is about 18 times larger, on both real English sets (AUC 0.996 vs
  0.982 and 0.967). Both English sets are in-domain for this model (different rows of the same collections were
  used in training), so this comparison favours it.
- **Korean (real, `ko_jm`):** AUC 0.925 in the browser runtime vs 0.941 for the baseline. At 0.5 the model flags
  14.6% of legit Korean messages (baseline 14.3%) and catches 82.4% of smishing (baseline 93.7%). The legit class
  of this set includes advertising and online comments, which account for many false alarms. No Korean message
  from a real corpus was used in training.
- **Korean lures (`ko_dv`):** 98.6% of the 73 lures are flagged at 0.5.
- **Spanish:** on the small Mexican set the ranking is good (AUC 0.978) but recall at 0.5 is only 66%: 56 of its
  165 scams are scored below 0.5, almost all of them one-line notices from an institution or shop name with a
  lookalike domain written without `http` (for example `CFE: Tiene un adeudo pendiente. Evite el corte:
  cfe-pagos.net/verificar`). The baseline scores 1.000 there. In the app, the link analysis (lookalike-domain
  check) has to carry these cases. On machine-translated UCI the model is on par with the baseline (AUC 0.984 vs 0.980) with a lower
  false-positive rate.
- **Synthetic held-out sets:** AUC 0.956 to 0.994, but false-positive rates of 7 to 20% on unseen legit
  templates (marketing and notices), showing that the model relies partly on surface style. These sets come from
  the same generator as the training data and are only a sanity check.
- **Effect of each compression step:** trimming changes nothing (identical tokens and logits); 8-bit quantization
  changes AUC by at most 0.008 on any set (`ko_jm` 0.932 to 0.925, `en_synthetic` 0.962 to 0.954), and the WASM
  runtime differs from native onnxruntime by about 0.004 in AUC or less.
- **Threshold:** the validation-chosen threshold is unstable (0.18 to 0.89 for the variants of the same model)
  because validation F1 is nearly flat. For the app, P(scam) is best used as a graded score fused with the rule
  engine; 0.5 is a reasonable "suspicious" cut, and 0.89 (the threshold chosen for the browser runtime) gives
  fewer false alarms (Korean real FPR 12.5%) at lower recall.

## Limitations

- Training data for Korean and Spanish is entirely AI-generated (about 700 and 640 messages from about 100
  templates per class); English synthetic data adds current scam formats. The model has never seen a real Korean
  or Spanish training message.
- Real Korean and Spanish evaluation data is limited: one real Korean corpus (non-commercial license, eval only)
  and a 300-message Spanish set that appears partly constructed; the other Spanish set is machine-translated.
  No large field-collected Spanish set with a usable license was found.
- Eval sets are small for some slices (73 Korean lures, 300 Spanish messages), as the wide intervals show.
- Labels differ between sources: UCI counts marketing spam as `scam`, while `kor-smishing-message` counts
  advertising as normal. The model is trained toward "fraud or unwanted spam" and will flag some lawful
  marketing.
- The model can miss scams that carry no link, payment or prize cue (for example a Spanish message impersonating
  the police and asking for secrecy, P(scam) 0.005 in the check below); the rule engine is expected to cover these
  tactics.
- Inputs are cut at 128 tokens; long emails are judged on their beginning only.
- No user study was run; the scores say nothing about how well people are protected.

## Reproducing

```sh
# on the CPU host, from the directory that contains ml/ and .venv/
.venv/bin/python ml/data/synthetic/build.py      # optional: regenerate synthetic data (already committed)
sh ml/sweep.sh                                    # prepare data, train both runs
sh ml/build_release.sh run_lr5e-5_query "query: " # trim, export, quantize, evaluate, tables
# locally, with node_check/ installed (see check_transformersjs.mjs)
node ml/eval/score_wasm.mjs <model folder> ml/data/processed out.json "query: "
python ml/eval/add_wasm.py --scores out.json && python ml/eval/make_tables.py
node ml/check_transformersjs.mjs
```

## transformers.js check output

```
loaded app/public/models/second-look-classifier in 0.10 s
en  scam   P(scam)=0.997  17 ms  Your parcel could not be delivered. Pay the 1.99 USD redelivery fee within 24 hours: usps-redeliver.top/pay
en  scam   P(scam)=0.997  8 ms  Hi Mom, I lost my phone, this is my new number. Can you send $400 for a bill? Don't tell Dad yet.
en  legit  P(scam)=0.001  5 ms  Running 10 minutes late, see you at the cafe.
en  legit  P(scam)=0.001  5 ms  Your appointment with Dr. Patel is on Monday at 10:30. Reply C to confirm.
ko  scam   P(scam)=0.997  7 ms  [국민건강보험] 미수령 환급금이 있습니다. 기한 내 신청하세요 http://nhis-refund.xyz
ko  scam   P(scam)=0.997  7 ms  엄마 나 폰 액정 깨져서 수리 맡겼어. 급하게 결제할 게 있는데 카드 사진 좀 보내줘
ko  legit  P(scam)=0.001  5 ms  엄마 오늘 저녁 뭐 먹을까? 퇴근하고 장 봐 갈게
ko  legit  P(scam)=0.001  6 ms  [CJ대한통운] 고객님의 상품이 오늘 오후 2시~4시 사이 배송 예정입니다.
es  scam   P(scam)=0.997  9 ms  Correos: su paquete está retenido. Pague 1,99 € para la entrega: correos-envio.info
es  legit  P(scam)=0.005  8 ms  Le habla la Policía Nacional. Su cuenta está bajo investigación, no se lo diga a nadie y llame ya.
es  legit  P(scam)=0.001  4 ms  Mamá, ya salí de clase, voy en el autobús.
es  legit  P(scam)=0.001  5 ms  Centro de Salud: tiene cita con su médico el lunes a las 10:30.
tokenizer parity with Python: 562/562 texts identical
onnxruntime-web (wasm) vs onnxruntime-node logits: max abs difference 2.16e-1 over 12 texts
```
