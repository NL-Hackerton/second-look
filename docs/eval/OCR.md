# Screenshot OCR: character error rate on synthetic screenshots

Measured 2026-12-16 with `npm run ocr:eval` (`app/scripts/ocr-eval/`). Full per-image results: [`ocr.json`](ocr.json).

## Method

- **Messages**: every drill-bank message (`app/src/gym/bank/*.json`), 22 per language (en, ko, es), including the legitimate ones.
- **Rendering**: each message is placed in an HTML phone-screen template and captured by an already-installed headless Chrome (159) over the DevTools protocol at 390 x 844 CSS px, 3x scale, giving a 1170 x 2532 px PNG like a phone screenshot. Three styles per message, 198 images in total:
  - `light`: iOS-Messages-like light mode (status bar, avatar and sender header, thread label and date line, gray incoming bubble, compose field);
  - `dark`: the same layout in dark mode (white text on a dark gray bubble);
  - `chat`: messenger-like (tinted background, white bubble, date pill, time stamp and unread counter beside the bubble).
- **Pipeline**: identical to the app. The pixels are binarized with the app's polarity-aware local-contrast threshold (`app/src/ocr/preprocess.ts`), recognized by Tesseract.js 7.0.0 in Node with the app's configuration (`app/src/ocr/config.ts`: OEM 1 LSTM, PSM 4, UI language + English, `4.0.0_best_int` traineddata from the same files the app serves), then cleaned with the app's `cleanOcrText` (`app/src/ocr/cleanup.ts`).
- **Reference**: the text that should survive cleanup, that is the sender line plus the message. Status bar, dates, times, unread counters and labels count as errors if they remain.
- **CER**: Levenshtein distance divided by reference length, summed over all images of a group, after NFC normalization, mapping curly quotes and dashes to ASCII, and collapsing whitespace. `CER without spaces` ignores word-spacing errors.
- **Downstream check**: the rule engine (`analyze`) is run on the OCR text and on the reference; we report how often the risk level is the same.

## Results

| Language | Images | CER | CER without spaces | CER without binarization | Exact match | Same risk level |
|---|---:|---:|---:|---:|---:|---:|
| English | 66 | 1.02% | 0.88% | 22.98% | 65.2% | 100% |
| Korean | 66 | 4.13% | 4.16% | 30.65% | 33.3% | 98.5% |
| Spanish | 66 | 0.04% | 0.00% | 24.83% | 93.9% | 100% |
| All | 198 | 1.32% | 1.25% | 25.31% | 64.1% | 99.5% |

<p>Table 1. Character error rate of the shipped pipeline on synthetic screenshots</p>

| Language | light | dark | chat |
|---|---:|---:|---:|
| English | 0.12% | 0.12% | 2.83% |
| Korean | 2.65% | 3.02% | 6.72% |
| Spanish | 0.03% | 0.03% | 0.08% |

<p>Table 2. CER by screenshot style</p>

- **Binarization matters for colored backgrounds.** Without it, Tesseract skips most of the white bubble on the tinted `chat` background (CER 69-86% for that style) because page layout analysis treats the bubble as a picture. With it, the `chat` style is 0.1-6.7%. On plain light and dark screenshots the step changes little.
- **Page segmentation.** PSM 4 (one column of text of variable sizes) was chosen over the automatic mode (PSM 3) on this set: Korean CER 4.13% vs 10.60%, Spanish 0.04% vs 0.16%, English equal at 1.02%; all languages 1.32% vs 2.74% (`npm run ocr:eval -- --psm 3`). With PSM 3, whole Korean lines were dropped.
- **Remaining errors** are mostly Korean: `[Web발신]` read as `[//66발신]`, single misread syllables (폰, 좀), and, in the `chat` style, an occasional dropped line next to the time stamp. English errors are mostly stray characters from the bubble edge or the back arrow.
- **Risk level**: the one disagreement (`ko-b14`, light) is a legitimate bank notice where misread syllables (어떤 경우에도 → 어떤 … 우에도) broke the safety-advice phrase the rules look for, so the words about passwords and OTP codes raised it to medium.
- **Time**: median 294 ms per image for binarization and recognition (Node 26, Apple M5 Pro). Browsers are slower: Tesseract.js runs single-threaded WebAssembly there because the site cannot send cross-origin isolation headers.

## Limitations

- The screenshots are synthetic renders of clean HTML with macOS system fonts, not photos or real device screenshots. There are no compression artifacts, emoji, link previews, cropped or multi-bubble threads, or unusual fonts, so real-world error rates will be higher.
- The messages were written for this project; they are short and use standard spelling.
- The `chat` style imitates common messenger layouts but is not a copy of any specific app.
- Exact-match and risk-agreement figures depend on the rule engine at the time of measurement.

## In the browser

On `vite preview` (Chromium), uploading renders from this set filled the message box with editable text and produced an analysis:

- `en-b02` (light, grandparent scam): text identical to the message except one dropped "I"; High risk, 8 highlighted phrases.
- `ko-b01` (chat, parcel smishing): text identical except `CJ대한통운` read as `0대한통운`; 위험 높음 (High risk), 6 highlighted phrases.

All requests during recognition went to the same origin: `ocr/worker.min.js`, one core file (`ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js`) and the traineddata in `ocr/lang/` (cached in IndexedDB after the first use).
