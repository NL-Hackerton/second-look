# Second Look: architecture

![Second Look architecture: input and OCR, rule engine and on-device classifier, fusion, explanation, Scam Gym and family share link, all inside the browser](images/architecture.png)

Diagram source: `submission/images/architecture.svg`; the PNG (`docs/images/architecture.png`, also `submission/images/architecture.png`) is rendered with headless Chrome by `ml/fusion/render_svg.mjs`.

Second Look is a static web app. The host (GitHub Pages) serves files and runs no code. Everything that touches a message runs in the user's browser: OCR, the rule engine, the classifier, the explanation, the practice drills and the progress store. The only network traffic is downloading the app's own files.

## Components

| # | Component | What it does | Where |
|---|---|---|---|
| 1 | Input | Paste or type a message, or upload / paste / drop a screenshot. OCR text goes into the message box so the user can correct it before checking. | `app/src/screens/CheckScreen.tsx` |
| 1 | Screenshot OCR | Tesseract.js 7 (LSTM, page segmentation mode 4) with English, Korean and Spanish traineddata served from the same site. Loads only when the first image is added. The image is binarized on a canvas first; it is never uploaded or stored. | `app/src/ocr/` |
| 2a | Rule engine | Pure TypeScript, no DOM or network. Weighted lexicons for 8 manipulation tactics in en / ko / es; link analysis (lookalike and brand-impersonating domains, punycode and homographs, shorteners, IP hosts, APK downloads; `tldts`, `linkifyjs`); phone analysis (premium-rate, unexpected country, VoIP, Korean 070; `libphonenumber-js`). Returns evidence spans with a tactic and weight, and a rule score in [0, 1]. | `app/src/engine/` |
| 2b | On-device classifier | `multilingual-e5-small` fine-tuned for scam / legitimate, vocabulary trimmed from 250,002 to 35,850 pieces, 8-bit ONNX (36.2 MB). Runs in a Web Worker with transformers.js and ONNX Runtime Web (WebAssembly, one thread), starts downloading in the background after the first screen is painted, and is cached in Cache Storage. Input: `"query: " + text`, truncated at 128 tokens. Output: P(scam). | `app/src/model/`, `app/public/models/second-look-classifier/`, `ml/` |
| 3 | Fusion | `fuseRisk(rule, model, lang)`: the classifier counts when the rule score is at least 0.2, or, in English and Spanish, when P(scam) >= 0.89; in Korean it never raises the risk on its own. When it counts, the score is `0.6·max(rule, model) + 0.4·min(rule, model)`, never lower than the rule score; otherwise the rule score is used. Low < 0.3 <= Medium < 0.6 <= High. Without a model score (not loaded yet, unsupported, offline) the rule score is used alone. Chosen on the dev set after the first formula let Korean false alarms through (`docs/eval/FUSION.md`). | `app/src/engine/analyze.ts` |
| 4 | Explanation | Highlighted evidence phrases with tactic names, one template explanation per tactic in en / ko / es, flagged links and numbers, one safe action, and reporting contacts for the selected country. Read aloud (Web Speech API), three text sizes, high contrast. | `app/src/engine/explain.ts`, `app/src/screens/CheckScreen.tsx` |
| 4 | Optional plain-words rewording (off by default) | WebLLM with `Qwen3.5-0.8B-q4f16_1-MLC`, in a worker, WebGPU only. The button appears only with `?webllm=1` in the URL and a WebGPU-capable browser, and the model loads only when the user presses "Explain in plain words". Input: the tactic names and definitions, the strongest quoted phrase per tactic with links and long digit runs masked, and the language; never the whole message. The output is discarded, and the template shown instead, if it contains a link, a phone number or a number not in the quoted evidence, contradicts the risk level, tells the reader to reply, click, pay or send, repeats itself, runs past 5 sentences or 700 characters, or is in the wrong language. | `app/src/llm/`, `docs/eval/webllm_check.json` |
| 5 | Scam Gym | "Practice this" defangs the checked message (links rewritten to reserved `.invalid` hosts that keep the deceptive shape, phone numbers zeroed except the prefix that carries the lesson, amounts changed, names replaced) and opens it as a drill. The user taps phrases and names the tactic; grading is per tactic with instant feedback. A bank of annotated drills in three languages fills the rest. Mastery uses Leitner boxes 1-5 per tactic, stored in localStorage, and picks the next drill by the weakest tactics. | `app/src/gym/`, `app/src/screens/PracticeScreen.tsx` |
| 6 | Family share link | Up to 5 defanged drills, compressed with lz-string, in the URL fragment (`#/drill?d=...`). Browsers do not send the fragment to the server. The receiving app treats the payload as hostile: size limits before and after decompression, strict schema, text sanitized, and drills defanged again. | `app/src/share/` |

All four parts share one tactic taxonomy (`urgency`, `authority_impersonation`, `payment_request`, `secrecy_isolation`, `link_or_app_install`, `credential_request`, `prize_or_too_good`, `emotional_hook`), defined once in `app/src/engine/taxonomy.ts`: lexicons, drills, explanations, the classifier's synthetic training data and the evaluation annotations all use these IDs.

## Privacy boundary

- Message text, screenshots, scores and practice progress never leave the browser. There is no account, no analytics and no server-side code.
- Downloads: the app bundle, the classifier (about 30 MB compressed in transit), the ONNX Runtime WASM file, and OCR data only when a screenshot is used. Measured first-visit transfer: 331 KB before the first result, 37.8 MB including the model (`docs/eval/load.json`).
- A share link is created only when the user asks for one, and contains defanged drills, never the original message.

## Progressive capability

| Level | Needs | Works without it |
|---|---|---|
| Rule engine, explanations, Scam Gym | The app bundle (331 KB before the first result) | Always available once the page has loaded |
| Classifier score | WebAssembly and a one-time 37 MB download | Rule score alone decides the risk |
| Screenshot OCR | A screenshot and a one-time OCR download | Paste or type the message |

By default no generative model runs: explanations are templates written for each tactic and language. The optional WebLLM layer stays off because, in a headless WebGPU check of 12 runs (4 per language), 5 outputs were discarded by the guards and several that passed were still unclear, especially in Korean (`docs/eval/webllm_check.json`). When it is enabled, its weights (about 430 MB) are downloaded from the Hugging Face `mlc-ai` repository, the only download from a host other than the app's own; the message itself still stays on the device.

## Extending: adding a tactic

See "Adding a new tactic" in `app/README-engine.md`: add the ID and its texts to the taxonomy, add weighted patterns to the three lexicons, annotate at least one drill per language, add a sample. The test suite fails until every language has lexicon coverage and drills for every tactic.

## Evaluation

Accuracy, size, speed and accessibility numbers: `docs/EVALUATION.md`.
