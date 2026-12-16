# Second Look engine and Scam Gym

Pure TypeScript modules with no DOM or network access. They run in the browser, in Vitest, and directly in Node (Node 22.18+ strips types natively; all imports use explicit `.ts` extensions, and the drill bank uses JSON import attributes).

```sh
npm test            # Vitest, all engine and gym tests
npm run build       # type-check and Vite production build (base './')
node -e "import('./src/engine/index.ts').then(e => console.log(e.analyze('Pay with gift cards now').risk))"
```

## Layout

| Path | Purpose |
|---|---|
| `src/engine/taxonomy.ts` | The 8 tactic IDs (AD-1) with en/ko/es name, definition, why-it-works note and safe action. Single source of truth. |
| `src/engine/lexicon/{en,ko,es}.ts` | Weighted regex patterns per tactic, plus `*_MITIGATING` safety-advice phrases. `shared.ts` holds language-independent tokens (AnyDesk, USDT, `.apk`). `index.ts` has `detectLang`. |
| `src/engine/links.ts` | URL extraction (linkifyjs), registrable domain (tldts), link flags, brand list. |
| `src/engine/phones.ts` | Phone extraction and flags (libphonenumber-js, `max` metadata for number types). |
| `src/engine/analyze.ts` | `analyze`, `fuseRisk`, span merging, highlight segments. |
| `src/engine/explain.ts` | Explanation templates, "Do this now", reporting resources. |
| `src/engine/samples.ts` | Fictional sample messages used by tests and the UI. |
| `src/gym/bank/{en,ko,es}.json` | Hand-annotated drill bank, validated at load by `bank/index.ts`. |
| `src/gym/defang.ts` | Real message to safe drill. |
| `src/gym/grading.ts` | Grade user selections against drill spans. |
| `src/gym/mastery.ts` | Per-tactic Leitner boxes and drill scheduling. |
| `src/ocr/config.ts` | Tesseract settings shared by the app and the OCR evaluation (languages, OEM, PSM, asset paths). |
| `src/ocr/preprocess.ts` | Polarity-aware local-contrast binarization of screenshot pixels. |
| `src/ocr/cleanup.ts` | Conservative removal of messenger chrome (times, receipts, status bar) from OCR text. |
| `src/ocr/client.ts` | Browser-only: lazy Tesseract.js worker, image scaling and recognition. |
| `src/share/drillLink.ts` | Family share links: pack drills into `#/drill?d=<lz-string>`, strict decoding of received links. |
| `src/model/band.ts` | Classifier score to wording band (cut points 0.5 and 0.89). |

Public entry points: `src/engine/index.ts` and `src/gym/index.ts`.

## Engine API

```ts
analyze(text: string, lang?: Lang, options?: { modelScore?: number | null }): AnalysisResult

interface AnalysisResult {
  lang: 'en' | 'ko' | 'es';
  spans: { start; end; tactic; source: 'rule' | 'model'; weight; text }[]; // UTF-16 offsets
  links: { url; domain; registrable; flags: LinkFlag[]; brand?; start; end }[];
  phones: { raw; e164?; country?; type?; flags: PhoneFlag[]; start; end }[];
  ruleScore: number;          // 0..1
  modelScore: number | null;  // classifier P(scam), null until the model loads
  risk: 'low' | 'medium' | 'high';
  tactics: TacticId[];        // strongest first
  explanations: { tactic; text }[];
}

fuseRisk(ruleScore, modelScore | null, lang): { score; risk }
toSegments(text, spans): { start; end; text; tactics }[]   // non-overlapping, for highlighting
doThisNow(tactics, risk, lang): string
reportingResources(lang, country?: 'US' | 'KR' | 'ES' | 'MX' | 'OTHER'): { name; phone?; url?; description }[]
describeLinkFlag(flag, lang, brand?) / describePhoneFlag(flag, lang): string
```

How the rule score is computed:

1. Lexicon matches become spans (`weight` 0.2 to 0.9 by tier). Phrases match across line breaks. Matches inside URLs or email addresses are ignored.
2. Safety advice ("never share this code", "call the number on the back of your card") removes overlapping spans, halves credential and secrecy evidence, and multiplies total evidence by 0.75.
3. Every link that is not a flag-free official brand domain becomes a `link_or_app_install` span weighted 0.35 + 0.2 per suspicious flag (+0.2 more for a direct `.apk`).
4. Same-tactic spans that overlap are merged; a weaker span nested inside a stronger span of another tactic is dropped.
5. Per tactic, distinct phrases combine by noisy-OR with diminishing returns (the i-th strongest counts 1/2^i), capped at 0.95.
6. Evidence = sum of tactic strengths + suspicious phone flags (`premium_rate` and `international_premium` 0.45, others 0.25; max 0.5 per number) + 0.2 for the Korean `[국제발신]` tag + non-tactic signals.
7. Signals (`*_SIGNALS` in the lexicons) add evidence without a span: call-back and text-back instructions (a number to call is not a link), premium-rate fine print ("150p/msg"), opt-out footers, words broken up with punctuation ("정*부*지원"), charge notices and bare amounts (English and Spanish). Each signal counts once; the sum is capped at 0.6, so fine print alone stays low. Korean has three negative signals: the legally required ad opt-out footer (수신거부), retail promotion words (쿠폰, 할인, 혜택, 특가) and a business representative number (15xx/16xx/18xx-xxxx).
8. Multipliers: safety advice ×0.75; a routine-notification format (`*_BENIGN`: card approval with amount and balance, "배송완료", a delivered one-time code "인증번호 [123456]") in a message without links ×0.5; long texts ×400 / (400 + characters beyond 150), because newsletters and notices collect incidental keyword hits.
9. `ruleScore = e² / (e² + 1.5)`. Risk: `high` ≥ 0.6, `medium` ≥ 0.3.

Money amounts are never `payment_request` on their own: that tactic needs an instruction to pay, transfer or buy.

`ml/dev/` holds the tuning set for these rules, disjoint from the frozen span test set (`python3 ml/dev/build_dev.py`, then `node ml/dev/eval_dev.mjs [--lang ko] [--show fn,fp] [--tactic payment_request] [--engine-rev <rev>]`). `python3 ml/dev/build_dev_ko2.py` adds 360 more Korean rows (`dev_ko2`, 120 smishing and 240 legitimate), disjoint from the test set, the dev set and the fusion hold-out; the Korean rules v4 were tuned on both. The dev set has message labels only, so besides detection the script reports span-free tactic rates: the share of legitimate messages in which each tactic fires (each such span is a false highlight) and the share of scam messages in which it fires.

`fuseRisk` (chosen on `ml/dev` only): the classifier counts when the rules already see some evidence (rule score ≥ 0.2) or, in English and Spanish, when it is very confident on its own (P(scam) ≥ 0.89). In Korean it never raises risk on its own: on `ml/dev` it scores many genuine Korean notices above 0.95. When it counts, the stronger signal gets 60% of the weight (`0.6·max + 0.4·min`); it never lowers the rule score, so the risk level stays consistent with the highlighted warning signs. Without a model score the rule score is used alone. `node ml/dev/score_dev.mjs` caches classifier scores for `ml/dev` (gitignored), and `eval_dev.mjs` then also reports classifier-only and fused detection; before/after numbers are in `ml/dev/dev_metrics_fusion.json`.

Classifier input contract (from `ml/`): load `models/second-look-classifier/` with `pipeline('text-classification', path, { dtype: 'q8' })` and classify `"query: " + text` (exact prefix, one space). The score of label `scam` is `modelScore`. The tokenizer truncates at 128 tokens; the operating threshold is documented in `ml/RESULTS.md` and the model card.

Link flags: `url_shortener`, `punycode`, `idn_homograph`, `lookalike_domain` (confusable skeleton or edit distance to a brand), `brand_impersonation` (brand token on someone else's domain), `ip_host`, `suspicious_tld`, `no_tls`, `credential_path`, `apk_download`, and the informational `official_brand_domain`.

Phone flags: `international_premium`, `premium_rate`, `unexpected_country` (vs. the regions expected for the message language), `voip`, `kr_internet_phone_070`, `kr_international_prefix`.

## Gym API

```ts
interface Drill { id; lang; text; spans: { start; end; tactic }[]; isScam; source: 'bank' | 'from_message'; difficulty: 1 | 2 | 3 }

defang(text, analysis?, { seed? }): { drill: Drill; replaced: Record<'url'|'email'|'phone'|'number'|'amount'|'name', number> }
gradeDrill(drill, selections: { start; end; tactic? }[], verdict?: boolean, options?): GradeResult
// GradeResult: tactics[] (one entry per tactic: status 'spotted' | 'partial' | 'missed', phrases[]),
// spotted / partial / total (tactic counts), phrasesFound / phrasesTotal, falseFlags[], precision, recall, score, verdictCorrect, verdictMessage
tokenRanges(text): { start; end; text }[]     // map a tapped word to a range
loadMastery(store) / saveMastery(store, state) // store = localStorage or memoryStore()
recordResult(state, drill, gradeResult): MasteryState
nextDrill(bank, state, { lang?, random? }): Drill | null
```

- **Defang** rewrites links to reserved `.invalid` hosts (RFC 2606) that keep the deceptive shape (`kbstar-secure.example.invalid/login`), IP hosts to TEST-NET-1 (`192.0.2.x`), shorteners to `short-link.example.invalid`; keeps the phone prefix that carries the lesson (070, 800, +1 876) and zeroes the rest; scrambles other long digit runs; changes amounts by 5-15%; replaces greeting-position names. Spans are remapped to the new offsets. Replacements are deterministic per text unless a seed is given.
- **Grading**: a selection matches a gold span when the overlap is at least 50% of the shorter range and 15% of the longer one (so selecting the whole message does not count). Unlabeled selections only need the right place. Success is counted per tactic, not per phrase: a tactic is *spotted* when at least one of its phrases is marked with that tactic (or unlabeled), *partial* when its phrases were located but only labeled with other tactics, otherwise *missed*. Recall is tactic-level (partial = half credit); precision is the share of the user's marks that hit an annotated phrase. Scam drills are scored by F1; legitimate drills by `1 / (1 + false flags)`; an optional scam/legit verdict is 30% of the score. The Practice screen shows one feedback card per tactic with the phrases collapsed.
- **Mastery**: boxes 1-5 per tactic, review interval `[1, 2, 4, 8, 16]` graded drills. Each tactic in a drill updates once per drill: spotted → up one box; partial → down one box; missed → box 1; a false flag labeled with a tactic that is not in the drill → down one box. `nextDrill` weights drills by the need of their tactics (doubled when due), prefers a difficulty matching the average box, avoids the last 5 drills, and keeps legitimate drills in the mix (more often for users who over-flag).

## Screenshot OCR

The Check screen accepts a screenshot (file picker, drag and drop, or paste). Nothing loads until the first image: then the Tesseract.js chunk, its worker, one WASM core (relaxed-SIMD, SIMD or plain, LSTM-only) and the traineddata for the UI language plus English (`kor+eng`, `spa+eng`, `eng`; `4.0.0_best_int`, 1.6-3.0 MB each, cached in IndexedDB by Tesseract.js) are fetched from `public/ocr/` on the same site. `scripts/copy-ocr-assets.mjs` copies them from `node_modules` before `dev` and `build`; `public/ocr/` is not committed.

The image is decoded into a canvas, scaled into a useful range (narrow images up to 2x, at most 8 MP), binarized (`preprocess.ts`) and recognized with PSM 4 (one column of variable-size text). The cleaned text goes into the message box for the user to correct, then the normal analysis runs. The image is never uploaded or stored; its preview is an in-memory object URL that is released when replaced or cleared.

`npm run ocr:eval` renders every drill-bank message as a synthetic phone screenshot in three messenger styles with an installed headless Chrome, runs the same preprocessing, Tesseract configuration and cleanup in Node, and writes the character error rate to `docs/eval/ocr.json` (summary in `docs/eval/OCR.md`).

## Family share links

"Send this drill to family" on the Practice screen packs the drill on screen (a built-in drill or one made from a checked message, which is already defanged) and, optionally, up to four other drills made from checked messages in this session into the URL fragment: `#/drill?d=<lz-string>`. The original message is never in the link, and the fragment is never sent to a server. Wire format (version 1): `{ v: 1, d: [{ l: lang, t: text, s: [[start, end, tactic]], k: 0|1, f: 1|2|3 }] }`.

A received link is treated as hostile: the `d=` value is refused above 8,000 characters or outside the lz-string URI alphabet, the decompressed JSON is refused above 16,000 characters, the schema is strict (no extra keys, version 1 only, 1-5 drills, text 1-2,000 characters, at most 24 integer spans inside the text with known tactics, scam drills need spans and legitimate drills have none), bidirectional overrides, zero-width marks, control characters and lone surrogates are replaced one-for-one (offsets stay valid), and the text is defanged again on this device before it is shown, so a hand-made link cannot carry a working address or number. Nothing opens until the user presses "Open the drill". Tests: `src/share/drillLink.test.ts`.

## Optional plain-words explanation (WebLLM, off by default)

`src/llm/` adds an "Explain in plain words (downloads about 430 MB, needs WebGPU)" button under the tactic explanations. It is **off by default** and appears only when the page is opened with `?webllm=1` and `navigator.gpu` exists. Nothing loads before the click; then `@mlc-ai/web-llm` 0.2.89 runs `Qwen3.5-0.8B-q4f16_1-MLC` (from the WebLLM prebuilt list, weights from `mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC` on Hugging Face) in a dedicated worker.

- Input: only the detected tactic list (names and definitions), the strongest quoted span per tactic with links and long digit runs masked, and the target language. Never the whole message.
- Output check (`validateExplanation`): discarded if it is empty, longer than 700 characters or cut at the token limit, repeats a sentence or runs past five sentences, contains a link, a phone number or any number not in the quoted evidence, calls a medium or high risk message safe (or a low risk message certainly a scam), tells the reader to reply, click, pay or send, or is in the wrong language. A discarded output is replaced by the template explanation, and discards are counted in memory only.
- `node scripts/llm-check.mjs <preview URL> <out.json> <n>` runs the real model in an installed headless Chrome with WebGPU on `n` sample scams per language and records shown/discarded outcomes and timings.

Why it stays off: the end-to-end run works (first load about 3 minutes for the download, then 2-4 s per explanation), but a large share of outputs is discarded and several outputs that pass the checks are still unclear or partly wrong, especially in Korean. That is not good enough to show older adults by default.

## Edge states

- Classifier download blocked or offline: the result stays rules-only and says so (`model.offline`); a browser without workers or WebAssembly gets `model.unavailable`.
- Classifier score: shown as a band, never a percentage: "very similar to known scams" (≥ 0.89), "somewhat similar" (≥ 0.5), "not similar", with a note that it is a pattern match that can be wrong.
- Input longer than 2,000 characters: only the first 2,000 are analyzed, with a notice.
- Screenshot reading: a failure before recognition starts (assets not loaded, often offline) and a failure while reading have different messages.

`npm run capture:states -- <preview URL> <output dir>` drives an installed headless Chrome against a running build: it blocks `*/models/*` for the page and its workers, captures the rules-only result, the family receive screen and the send panel, and prints horizontal overflow at 320 CSS px for normal and extra-large text.

## Adding a new tactic

1. **Taxonomy**: add the ID to `TACTIC_IDS` and a full `TAXONOMY` entry (name, definition, whyItWorks, safeAction in en/ko/es) in `src/engine/taxonomy.ts`. Add its lead sentence to `LEADS` in `src/engine/explain.ts`.
2. **Lexicons**: add weighted patterns in `lexicon/en.ts`, `ko.ts` and `es.ts` (use `words()` for en/es, `phrases()` for ko; pick a tier from `W`).
3. **Drills**: annotate at least one drill per language in `src/gym/bank/*.json`. Offsets are UTF-16 indices; spans must not start or end on whitespace.
4. **Tests**: add a sample in `src/engine/samples.ts` that lists the new tactic, then run `npm test`. The suite fails until every language has lexicon coverage and bank drills for every tactic, every taxonomy field is filled, and the samples detect their listed tactics.

The ML classifier in `ml/` mirrors the same tactic IDs; update its copy in the same change.

## Reporting resources

Verified on 2026-12-16 against official pages: FTC ReportFraud (reportfraud.ftc.gov), FBI IC3 (ic3.gov), AARP Fraud Watch Network Helpline 877-908-3360, National Elder Fraud Hotline 833-372-8311 (justice.gov), Korean Police 112 and FSS 1332 (fss.or.kr), KISA 118 (kisa.or.kr/118), INCIBE 017 (incibe.es), Mexico SSPC 088 (gob.mx/sspc), CONDUSEF 55 5340 0999 (condusef.gob.mx). Spain's Policía Nacional 091 is marked `// unverified` in `explain.ts`.
