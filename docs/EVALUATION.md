# Second Look: evaluation

Everything Second Look claims about accuracy, size, speed and accessibility, on one page. Every number below was produced by a script in this repository and is copied from the file named under its table. Weak spots are stated directly under each table.

Measured parts and the files behind them:

| Part | What was measured | Source |
|---|---|---|
| On-device classifier | AUC, recall, false-positive rate per language; baseline; size; latency | `ml/RESULTS.md`, `ml/results/metrics.json` |
| Fused detection | Message-level precision, recall, FPR of rules, classifier and the combined risk (fusion v1, v2, and v3 with Korean rules v4) | `docs/eval/FUSION.md`, `docs/eval/fusion.json`, `docs/eval/fusion_v2.json`, `docs/eval/fusion_v1*.json`, `docs/eval/fusion_holdout2_ko_*.json` |
| Evidence spans | Two independent annotations, agreement, rule-engine span precision and recall | `docs/eval/SPANS.md`, `docs/eval/SPANS_rules_v1.md`, `docs/eval/SPANS_rules_9b91290.md`, `docs/eval/SPANS_rules_02db79d.md`, `docs/eval/spans*.json` |
| Screenshot OCR | Character error rate on synthetic screenshots | `docs/eval/OCR.md`, `docs/eval/ocr.json` |
| Accessibility and load | axe-core, keyboard flow, reflow, reduced motion; first-visit load of the live site | `docs/eval/A11Y.md`, `docs/eval/a11y.json`, `docs/eval/load.json` |
| Optional LLM rewording | Output-guard discard rate on 12 samples | `docs/eval/webllm_check.json` |

Nothing here measures whether people are better protected from scams. No user study was run.

## 1. On-device classifier

`intfloat/multilingual-e5-small` fine-tuned for scam / legitimate, vocabulary trimmed, exported to ONNX with 8-bit weights, run in the browser by transformers.js (onnxruntime-web, WebAssembly). Numbers are for the shipped model in the browser runtime at threshold 0.5, with 95% bootstrap intervals for AUC.

| Eval set | Language | Real or synthetic | n (scam / legit) | ROC-AUC | Recall | FPR | Baseline AUC | Baseline recall / FPR |
|---|---|---|---|---|---|---|---|---|
| `uci_test` | en | real SMS (2011, UK) | 128 / 903 | 0.996 [0.992, 0.999] | 92.2% | 0.4% | 0.982 | 87.5% / 5.2% |
| `en_phish_texts` | en | real emails and SMS | 716 / 1214 | 0.996 [0.992, 0.998] | 96.4% | 1.1% | 0.967 | 93.7% / 13.9% |
| `ko_jm` | ko | real SMS and short texts | 1287 / 2713 | 0.925 [0.917, 0.933] | 82.4% | 14.6% | 0.941 | 93.7% / 14.3% |
| `ko_dv` | ko | third-party synthetic lures | 73 / 0 | n/a | 98.6% | n/a | n/a | 100% / n/a |
| `es_mx` | es | real but partly author-constructed | 165 / 135 | 0.978 [0.960, 0.992] | 66.1% | 2.2% | 1.000 | 100% / 0.7% |
| `es_mt_uci` | es | machine-translated UCI test | 128 / 890 | 0.984 [0.969, 0.994] | 93.0% | 3.9% | 0.980 | 91.4% / 7.1% |

Source: `ml/RESULTS.md` ("Shipped 8-bit ONNX, onnxruntime-web WASM" and "F1 and false-positive rate at threshold 0.5"). Baseline: `Horizon-Labs/phishing-scam-detector-base` (mmBERT-base, 307M parameters), int8 ONNX.

**Weak spots.** Korean: on real Korean messages the model flags 14.6% of legitimate ones and is below the baseline (AUC 0.925 vs 0.941, recall 82.4% vs 93.7%); its Korean training data is entirely AI-generated, and the legitimate class of this dataset includes advertising. Spanish: recall on the small Mexican set is 66.1% (56 of 165 scams missed, mostly one-line notices with a lookalike domain written without `http`), where the baseline scores 1.000; the other Spanish set is machine-translated English. English: both real sets are in-domain (other rows of the same collections were used in training), and the UCI SMS are from 2011, so the English lead over the baseline is optimistic. Training data for Korean and Spanish is synthetic (written by Claude Opus 5.5, `ml/DATA.md`).

| | Shipped model | Baseline |
|---|---|---|
| ONNX file | 36.2 MB (whole model folder 37.7 MB) | 641.1 MB |
| CPU latency, 1 thread, median / p95 (native onnxruntime, shared x86 server) | 7.67 / 21.86 ms | 71.53 / 163.01 ms |
| Browser runtime (onnxruntime-web WASM, 1 thread, Apple M5 Pro, incl. tokenization), median / p95 | 37.11 / 121.24 ms over 11,306 messages | not measured |

Source: `ml/RESULTS.md` ("Size and CPU latency"). The server latency was measured while other jobs ran; the ratio is the useful part.

**Compression without changing tokenization.** The vocabulary was trimmed from 250,002 to 35,850 pieces (fp32 weights 470.6 MB → 141.6 MB, then 36.2 MB at 8 bits). On all 31,842 train, val and eval texts the trimmed tokenizer produces exactly the same tokens (0 mismatches), the trimmed model's logits equal the full model's on a 640-text sample (maximum absolute difference 0.0), and transformers.js produces the same token ids as the Python tokenizer on 562 of 562 texts. 8-bit quantization changes AUC by at most 0.008 on any eval set. Source: `ml/RESULTS.md` ("Vocabulary trimming check", "Reading the results").

## 2. Fused detection (what the user sees)

The Check screen combines the rule score and the classifier score with `fuseRisk` and flags a message at risk medium or higher. Three engine revisions were measured, in this order:

1. **Fusion v1 (measured first):** `0.6·max(rule, model) + 0.4·min(rule, model)` in every language. Measured once on the frozen test set and a fresh hold-out; it let the classifier's Korean false alarms through (38% of legitimate Korean hold-out messages flagged).
2. **Fusion v2 (engine `4e20bf8`):** chosen on the dev set only (`ml/dev/`, disjoint from both evaluation sets) after seeing the v1 Korean false alarms. The classifier counts only when the rule score is at least 0.2, or, in English and Spanish, when P(scam) >= 0.89; in Korean it never raises the risk on its own. When it counts, the score is `0.6·max + 0.4·min` and never lower than the rule score. On dev, Korean fused FPR went from 0.300 to 0.083 (`ml/dev/dev_metrics_fusion.json`). It was then measured once on the same test set and hold-out. Because the v1 hold-out result motivated the change, the hold-out is not fully blind for v2.
3. **Fusion v3 / rules v4 (current, engine `02db79d`):** fusion v2 still flagged 25% (test) and 23% (hold-out) of legitimate Korean messages, mostly through the rules. The Korean dev set was enlarged with 360 disjoint rows (120 smishing, 240 legitimate; `ml/dev/build_dev_ko2.py`) and the Korean lexicon was retuned on the Korean dev rows only; the fusion formula is unchanged (v3 = the v2 formula on rules v4). On the combined Korean dev rows, fused FPR went from 0.147 to 0.063 and fused recall from 0.858 to 0.904 (`ml/dev/dev_metrics_rules_v4.json`). A third Korean sample (hold-out 2, 40 smishing + 40 legitimate) was then built, disjoint from all other sets, and measured once with `4e20bf8` and `02db79d`; the test set and hold-out were re-measured once. Neither the test set nor the first hold-out is blind for rules v4; hold-out 2 is.

Message-level precision / recall / FPR with 95% Wilson intervals for the fused results. Rules: revision `9b91290` for v1 and v2; Korean rules v4 (`02db79d`) for v3, where the rules column shows `9b91290 → v4` when the value changed.

**Frozen test set** (240 messages; English and Korean real, Spanish machine-translated; 60 scam + 20 legitimate per language):

| Language | Rules | Classifier (0.5) | Fused v1 | Fused v2 | **Fused v3 / rules v4 (current)** |
|---|---|---|---|---|---|
| en | 1.00 / 0.92 / 0.00 | 1.00 / 1.00 / 0.00 | 1.00 / 1.00 / 0.00 | 1.00 / 1.00 [0.94, 1.00] / 0.00 [0.00, 0.16] | 1.00 / 1.00 [0.94, 1.00] / 0.00 [0.00, 0.16] |
| ko | 0.91 / 0.82 / 0.25 → 0.94 / 0.83 / 0.15 | 0.91 / 0.82 / 0.25 | 0.89 / 0.85 / 0.30 | 0.91 / 0.83 [0.72, 0.91] / 0.25 [0.11, 0.47] | 0.94 / 0.85 [0.74, 0.92] / 0.15 [0.05, 0.36] |
| es | 1.00 / 0.70 / 0.00 | 0.97 / 1.00 / 0.10 | 0.97 / 1.00 / 0.10 | 0.97 / 1.00 [0.94, 1.00] / 0.10 [0.03, 0.30] | 0.97 / 1.00 [0.94, 1.00] / 0.10 [0.03, 0.30] |
| all | 0.97 / 0.81 / 0.08 → 0.98 / 0.82 / 0.05 | 0.96 / 0.94 / 0.12 | 0.96 / 0.95 / 0.13 | 0.96 / 0.94 [0.90, 0.97] / 0.12 [0.06, 0.22] | 0.97 / 0.95 [0.91, 0.97] / 0.08 [0.04, 0.18] |

**Fresh hold-out** (240 messages built after the rules and fusion v1 were fixed, disjoint from the test and dev sets; 40 scam + 40 legitimate per language):

| Language | Rules | Classifier (0.5) | Fused v1 | Fused v2 | **Fused v3 / rules v4 (current)** |
|---|---|---|---|---|---|
| en | 1.00 / 0.05 / 0.00 → 1.00 / 0.07 / 0.00 | 1.00 / 1.00 / 0.00 | 1.00 / 1.00 / 0.00 | 1.00 / 0.97 [0.87, 1.00] / 0.00 [0.00, 0.09] | 1.00 / 0.97 [0.87, 1.00] / 0.00 [0.00, 0.09] |
| ko | 0.78 / 0.72 / 0.20 → 0.79 / 0.68 / 0.17 | 0.68 / 0.75 / 0.35 | 0.68 / 0.80 / 0.38 | 0.78 / 0.78 [0.63, 0.88] / 0.23 [0.12, 0.38] | 0.79 / 0.78 [0.62, 0.88] / 0.20 [0.10, 0.35] |
| es | 0.96 / 0.63 / 0.03 | 0.96 / 0.60 / 0.03 | 0.97 / 0.78 / 0.03 | 0.97 / 0.88 [0.74, 0.95] / 0.03 [0.00, 0.13] | 0.97 / 0.88 [0.74, 0.95] / 0.03 [0.00, 0.13] |
| all | 0.86 / 0.47 / 0.07 → 0.87 / 0.46 / 0.07 | 0.86 / 0.78 / 0.13 | 0.87 / 0.86 / 0.13 | 0.91 / 0.88 [0.80, 0.92] / 0.08 [0.05, 0.15] | 0.92 / 0.88 [0.80, 0.92] / 0.07 [0.04, 0.14] |

**Hold-out 2** (80 Korean messages, 40 smishing + 40 legitimate, built after rules v4 were committed, disjoint from the test set, both dev parts and the first hold-out; measured once):

| Path | Engine `4e20bf8` (rules `9b91290`, fusion v2) | **Engine `02db79d` (rules v4, fusion v3)** |
|---|---|---|
| Rules | 0.82 / 0.68 [0.52, 0.80] / 0.15 [0.07, 0.29] | 0.90 / 0.70 [0.55, 0.82] / 0.07 [0.03, 0.20] |
| Classifier (0.5) | 0.70 / 0.75 [0.60, 0.86] / 0.33 [0.20, 0.48] | (same model) |
| Fused | 0.81 / 0.75 [0.60, 0.86] / 0.17 [0.09, 0.32] | **0.89 / 0.78 [0.62, 0.88] / 0.10 [0.04, 0.23]** |

Source: `docs/eval/FUSION.md`; fusion v3 `docs/eval/fusion.json`, fusion v2 `docs/eval/fusion_v2.json`, fusion v1 `docs/eval/fusion_v1.json`, hold-out 2 `docs/eval/fusion_holdout2_ko_4e20bf8.json` and `docs/eval/fusion_holdout2_ko_02db79d.json`. Hold-out sources: English, held-out emails and SMS of `ealvaradob/phishing-dataset`; Korean (both hold-outs), unused rows of `jmjmjm3/kor-smishing-message`; Spanish, SMS Spam Mexico (native Mexican Spanish, written at least partly by the dataset author, with fictional 555 numbers).

**Weak spots.** Korean false alarms remain the largest open problem. With rules v4 and fusion v3, 10% of legitimate messages on hold-out 2 (4 of 40; it was 7 of 40 with the previous engine), 15% on the test set (was 25%) and 20% on the first hold-out (was 23%) are flagged, mostly by the rules; with 20 or 40 legitimate messages per sample the intervals overlap. Korean fused recall is 0.78 on both hold-outs, below the 0.90 reached on dev, and rules-only recall on the first hold-out fell from 0.72 to 0.68 (the fused recall did not change). Rules alone fail on the English hold-out (recall 0.07): 28 of its 40 scams are long emails cut at 400 characters, while the lexicons target SMS and chat lures; the classifier, trained on other rows of the same email collection, carries this slice in-domain. Spanish recall on native messages is 0.88 after fusion, on a small, partly author-constructed set. Fusion v2 and rules v4 were tuned after earlier test and hold-out results were known; hold-out 2 is the only Korean sample that was unknown when rules v4 were fixed.

## 3. Evidence spans (why the app highlights what it highlights)

**Reference annotation.** 240 messages (80 per language; English UCI SMS, Korean `kor-smishing-message`, Spanish machine-translated UCI) were annotated twice, independently, following `ml/spans/GUIDELINES.md`, by two separate LLM runs (Claude Sonnet and GPT-6.3-astra) that never saw the rule engine or its lexicons. The reference is the set of spans both annotators marked.

| Agreement between the two annotations | Value |
|---|---|
| Spans A / B / matched | 372 / 572 / 352 |
| Span F1 between annotators | 0.75 |
| Cohen's kappa, message × tactic presence (pooled) | 0.86 |
| Mean of per-tactic kappas | 0.66 |

Source: `docs/eval/SPANS.md` ("Inter-annotator agreement").

**Order of events.** Rules v1 were measured on this frozen test set first (`docs/eval/SPANS_rules_v1.md`). Seeing the weak result, the rules were tuned on a separate dev set (`ml/dev/`, 540 messages from the same sources, disjoint by row and by near-duplicate check), and v2 (engine `47c01b0`) was measured once on the same frozen test set (`docs/eval/SPANS.md`). Rules `9b91290` narrowed the payment and prize patterns, again on the dev set only, and were measured once more on the same test set (`docs/eval/SPANS_rules_9b91290.md`). Korean rules v4 (`02db79d`, section 2) were tuned on the Korean dev rows and an enlarged Korean dev set only, then measured once more (`docs/eval/SPANS_rules_02db79d.md`). Because earlier test results were known before each round of tuning, the later test numbers may be optimistic; the fresh hold-out in section 2 is the check against that.

| Rule engine vs consensus spans (240 messages, 352 spans) | v1 | v2 (`47c01b0`) | `9b91290` | Korean rules v4 (`02db79d`, current) |
|---|---|---|---|---|
| Span precision | 0.55 | 0.49 | 0.51 | 0.51 |
| Span recall | 0.48 | 0.68 | 0.68 | 0.68 |
| Span F1 | 0.51 | 0.57 | 0.58 | 0.58 |
| Span precision en / ko / es | 0.60 / 0.55 / 0.50 | 0.49 / 0.49 / 0.48 | 0.49 / 0.54 / 0.48 | 0.49 / 0.53 / 0.48 |
| Detection recall, all languages (rules only, risk >= medium) | 0.38 [0.32, 0.46] | 0.81 [0.75, 0.86] | 0.81 [0.75, 0.86] | 0.82 [0.75, 0.87] |
| Detection FPR, all languages | 0.17 [0.09, 0.28] | 0.08 [0.04, 0.18] | 0.08 [0.04, 0.18] | 0.05 [0.02, 0.14] |
| Detection recall en / ko / es | 0.35 / 0.58 / 0.22 | 0.92 / 0.82 / 0.70 | 0.92 / 0.82 / 0.70 | 0.92 / 0.83 / 0.70 |
| Detection FPR en / ko / es | 0.00 / 0.50 / 0.00 | 0.00 / 0.25 / 0.00 | 0.00 / 0.25 / 0.00 | 0.00 / 0.15 / 0.00 |

Source: `docs/eval/SPANS_rules_v1.md`, `docs/eval/SPANS.md`, `docs/eval/SPANS_rules_9b91290.md` (+ `spans_rules_9b91290.json`), `docs/eval/SPANS_rules_02db79d.md` (+ `spans_rules_02db79d.json`).

**Fresh hold-out, rules only** (section 2): recall 0.47 [0.38, 0.56], FPR 0.07 [0.04, 0.14] over all languages with rules `9b91290`; with rules v2 (`47c01b0`) recall 0.47, FPR 0.09 [0.05, 0.16]; with Korean rules v4 (`02db79d`) recall 0.46 [0.37, 0.55], FPR 0.07 [0.03, 0.13]. Per language (`9b91290` → v4): English 0.05 / 0.00 → 0.07 / 0.00, Korean 0.72 / 0.20 → 0.68 / 0.17, Spanish 0.63 / 0.03 (unchanged). Source: `docs/eval/fusion_v2.json`, `docs/eval/fusion.json`, `docs/eval/fusion_v1_rules_47c01b0.json`. The drop from the test set (recall 0.81) to the hold-out (0.47) is mostly the English email slice; the Korean and Spanish hold-out recall (0.72, 0.63) is also below the test values (0.82, 0.70).

**Weak spots.** Span precision is 0.51 with the current rules: about half of the highlighted phrases are not in the consensus reference, so highlights are candidates, not verdicts. Rules v4 lowered Korean false alarms mainly by lowering scores, not by removing highlights (Korean span precision 0.54 → 0.53). `payment_request` still has 1 false-positive span and no true positive (10 in v2), and `prize_or_too_good` precision is 0.40 (0.41 with `9b91290`, 0.38 in v2). Small sample: 20 legitimate messages per language. English messages are 2001-2011 UK SMS (premium-rate prize callbacks), Spanish messages are machine translations of the same English collection, and both annotators are LLMs, not people.

## 4. Screenshot OCR

| Language | Images | Character error rate | Same risk level as the clean text |
|---|---:|---:|---:|
| English | 66 | 1.02% | 100% |
| Korean | 66 | 4.13% | 98.5% |
| Spanish | 66 | 0.04% | 100% |
| All | 198 | 1.32% | 99.5% |

Source: `docs/eval/OCR.md`, `docs/eval/ocr.json`. Tesseract.js 7 with the app's binarization and page-segmentation settings, run on every drill-bank message rendered as a phone screenshot in three styles.

**Weak spots.** These are **synthetic screenshots** rendered from clean HTML, not photos or real device captures (no compression artifacts, emoji, link previews or unusual fonts); real-world error rates will be higher. Korean errors are the largest (for example `[Web발신]` read as `[//66발신]`).

## 5. Tests

288 Vitest tests in 16 files pass at commit `02db79d` (`npx vitest run` in `app/`, run 2026-12-17). They cover the rule engine, link and phone analysis, explanations, defanging, grading, mastery scheduling, share-link encoding and validation, the output guards of the optional LLM rewording, OCR preprocessing and cleanup, settings, theme contrast and the app shell. The suite also enforces that every tactic has lexicon coverage and drills in all three languages (the extension procedure in the README).

## 6. Accessibility and first-visit load

axe-core 4.14.1 (WCAG 2.0, 2.1 and 2.2 A and AA rules) was run in headless Chrome on six states (Check with a result, Practice with the chooser open, Practice graded, share panel, received share link, About), each in English and Korean, normal and high contrast: 24 runs on revision `faa1079`.

| Check | Result |
|---|---|
| axe WCAG A/AA violations | 0 in 22 of 24 runs; 1 node in 2 runs (`target-size` on a 840 × 49 px disclosure partly under the sticky tab bar at that scroll position) |
| axe best-practice violations | 0 |
| Keyboard-only flow, Check → result → Practice → graded feedback | completed with Tab, Enter and Space only; visible 3 px focus outline on every stop checked |
| Reflow at 320 and 640 CSS px, also with the largest text setting | no horizontal scrolling in 36 runs |
| Reduced motion | no element animates when `prefers-reduced-motion: reduce` is set |

Source: `docs/eval/A11Y.md`, `docs/eval/a11y.json`. The first audit (revision `9b91290`) found a Label-in-Name failure on the language buttons, horizontal scrolling at 320 px and focus lost after "Practice this"; all three were fixed in `faa1079` and are described in `docs/eval/A11Y.md`.

**Weak spots.** Automated checks in Chrome only; no screen-reader (VoiceOver, TalkBack, NVDA) or voice-control testing, no Spanish UI states, and no testing with older adults.

First visit to the live site, fresh browser profile, cache disabled (median of 3 unthrottled runs; one run with Chrome's "Fast 4G" profile):

| | Unthrottled (median) | Fast 4G |
|---|---:|---:|
| First contentful paint | 200 ms | 752 ms |
| First rule-engine result (navigation to evidence highlights, sample chosen by script) | 554 ms | 1,109 ms |
| Classifier score shown for that message | 9.4 s | 41.1 s |
| Transferred before the first result | 331 KB | 332 KB |
| Transferred in total (36.2 MB model is 29.9 MB compressed in transit) | 37.8 MB | 37.8 MB |

Range over the 3 unthrottled runs: first rule result 545-1,309 ms, classifier score 8.5-13.2 s (the slowest was the first run). Source: `docs/eval/load.json` (`ml/fusion/load_timing.mjs`). The rule result does not wait for the model; the classifier score is added when the model is ready, and the app works without it.

## 7. Optional LLM rewording (off by default)

An experimental plain-words rewording (Qwen3.5-0.8B through WebLLM, WebGPU only, enabled with `?webllm=1`) was checked in headless Chrome with WebGPU on 4 sample messages per language: of 12 outputs, 7 passed the output guards and were shown, 5 were discarded and replaced by the template (English: 1 phone number, 1 too long; Korean: 1 repetition, 1 wrong language; Spanish: 1 repetition). Each explanation took 1.7 to 3.7 s once the model was loaded; the first model load (about 430 MB of weights) took about 3 minutes on this Mac (observed during the run, not recorded in the JSON). The layer stays off by default because several outputs that passed the guards were still unclear, especially in Korean. Source: `docs/eval/webllm_check.json` (12 samples is a smoke test, not an evaluation).

## 8. What is not evaluated

- Effect on people: no user study, no measurement of whether practice changes how anyone handles a real scam.
- Field data: no messages from real users were collected; all evaluation data is public datasets.
- Long-term robustness: scam wording changes quickly; the lexicons and the classifier reflect the training and dev data listed in `ml/DATA.md`.
