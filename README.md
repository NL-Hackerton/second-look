# Second Look

**Paste a suspicious message and see, on your own device, which manipulation tactics it uses and where; then practice spotting them on a safe copy of that same message.**

Live app: **https://nl-hackerton.github.io/second-look/** (no account, no install; English, Korean and Spanish)

Demo video (captions, no narration): **https://youtu.be/dfQe_eh1s9M**

This repository holds the compiled static build of the app (repository root), its source code (`source/app/` for the web app, `source/ml/` for training, evaluation and data-building scripts; MIT License) and its documentation: architecture (`docs/ARCHITECTURE.md`), evaluation (`docs/EVALUATION.md` and `docs/eval/`), the list of unit tests (`docs/TESTS.md`), classifier results (`ml/RESULTS.md`, `ml/DATA.md`) and the model card (`models/second-look-classifier/MODEL_CARD.md`). It was built for the AI for Humanity hackathon (Devpost, December 2026).

| Check: evidence, tactics and risk | Practice: graded drill from the same message | Korean, phone width |
|---|---|---|
| ![Check screen with a scam message: highlighted evidence phrases, tactic list, risk level and one safe action](docs/images/check-result.png) | ![Practice screen after grading: per-tactic feedback on which phrases were found or missed](docs/images/practice-feedback.png) | ![Check screen in Korean on a phone-sized screen](docs/images/check-mobile-ko.png) |

## The problem

Older adults carry the heaviest scam losses, and most scams start with a message.

- In 2025, people aged 60 and over filed 201,266 complaints with the FBI's Internet Crime Complaint Center, reporting $7.748 billion in losses, an average of $38,500 per complainant ([FBI IC3 2025 Internet Crime Report](https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf), p. 44).
- Reported fraud losses of people 60 and older to the FTC exceeded $3 billion in 2025, up from about $2.4 billion in 2024 and about five times the 2020 level ([FTC, Protecting Older Consumers 2025-2026](https://www.ftc.gov/system/files/ftc_gov/pdf/2026-older-adults-report-10192026.pdf), pp. 22-23).
- About 74% of older adults' fraud reports to the FTC involved no monetary loss, and 17.0% of reports about people aged 80 and over were filed by someone else, such as a family member (same report, p. 26). Checking before acting, and family involvement, are real parts of how people handle scams.
- In South Korea, police and financial regulators counted 21,588 voice-phishing cases with ₩1.133 trillion in losses from January to November 2025, up from 18,676 cases and ₩725.7 billion a year earlier ([Korean National Police Agency and Financial Services Commission press release, 2025-12-08](https://www.korea.kr/common/download.do?fileId=198290875&tblKey=GMN)). Cases impersonating institutions rose from 3,384 in 2016 to 13,323 in 2025, and cases among people in their 60s from 1,261 to 5,801 ([Korean National Police Agency open data, 15063815](https://www.data.go.kr/data/15063815/fileData.do), [15091221](https://www.data.go.kr/data/15091221/fileData.do)).

Detection tools answer "is this a scam?". They rarely show why, and they do not help the person recognize the next message on their own.

## How it works

![Architecture: input and OCR, rule engine and on-device classifier, fusion, explanation, Scam Gym and family share link, all inside the browser](docs/images/architecture.png)

1. **Check.** Paste a message or upload a screenshot (read on the device by Tesseract.js). A rule engine marks the phrases that carry one of eight manipulation tactics (urgency, authority impersonation, payment request, secrecy, link or app install, credential request, prize or too good to be true, emotional hook) and checks every link and phone number (lookalike domains, punycode, shorteners, APK downloads, premium-rate and unexpected international numbers). A small classifier, fine-tuned for this project and running in a Web Worker, adds its own score. The two are fused into one risk level, shown with the evidence, a plain explanation per tactic, one safe action and where to report.
2. **Practice this.** The same message is defanged (links rewritten to reserved `.invalid` hosts that keep their deceptive shape, numbers zeroed, amounts and names changed) and becomes a drill. You tap the phrases you find suspicious and name the tactic; feedback is per tactic. A bank of annotated drills in three languages, including legitimate messages, fills the rest, and a Leitner schedule brings back the tactics you miss.
3. **Share with family.** Up to five defanged drills can be sent as a link. The drills travel in the URL fragment, which browsers do not send to the server; the receiving app validates and defangs them again.

Everything runs in the browser. The host serves static files only; the message, screenshot, scores and practice progress stay on the device. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What is new

| Existing approach | What it does | What Second Look does differently |
|---|---|---|
| Senior-scam projects on Devpost (at least 8, e.g. Vigil Safety, ScamGuard Senior, Check With Us) | Detect, warn, block | Shows the evidence phrases and names the tactic, then turns the same message into practice so the person's own judgment improves |
| Google Scam Detection, Bitdefender Scamio, Norton Genie | A verdict or warning; Scamio requires an account | No account and no server: the message never leaves the device, and the evidence behind the risk level is shown |
| Prebunking games such as Bad News and Go Viral! | Fixed scenarios that teach general techniques | Builds a drill from the message the user actually received and repeats the tactics the user misses |

## Evaluation summary

Full page with every table and its weak spots: **[docs/EVALUATION.md](docs/EVALUATION.md)**.

- **Classifier** (36.2 MB, vs 641.1 MB for the baseline `Horizon-Labs/phishing-scam-detector-base`): ROC-AUC 0.996 on real English SMS and on held-out English phishing texts (baseline 0.982 and 0.967), 0.925 on real Korean messages (baseline 0.941), 0.978 on a small Mexican Spanish set (baseline 1.000). Vocabulary trimmed from 250,002 to 35,850 pieces with zero tokenization changes on 31,842 texts. Median 37 ms per message in the browser runtime.
- **Combined risk shown to the user** on a fresh hold-out of 240 messages (English and Korean real; Spanish from the SMS Spam Mexico set, partly author-written), disjoint from the test and tuning sets: precision 0.92, recall 0.88, false-positive rate 0.07 over three languages with the current rules and fusion rule. The first fusion rule, measured first, flagged 38% of legitimate Korean messages; the rule was then changed on a separate dev set (the classifier no longer raises Korean risk on its own) and measured once: 23%. The Korean rules were then retuned on an enlarged dev set and measured once on a new 80-message Korean hold-out built afterwards: legitimate messages flagged fell from 7 of 40 to 4 of 40 (10%), recall 0.75 to 0.78; on the first hold-out, 20%. That is still the largest open problem, and the first hold-out is not fully blind for the later rules because its results motivated them.
- **Evidence spans** against two independent annotations (agreement kappa 0.86): rule-engine span precision 0.51, recall 0.68 with the shipped rules. Highlights are candidates, not verdicts.
- **Screenshot OCR**: 1.32% character error rate on 198 synthetic phone screenshots (Korean 4.13%).
- **Accessibility**: axe-core (WCAG 2.2 A/AA) on 6 screens and states × English and Korean × normal and high contrast: 0 violations in 22 of 24 runs, one scroll-position artifact in the other 2 ([docs/eval/A11Y.md](docs/eval/A11Y.md)). Keyboard-only flow, 320 px reflow with the largest text and reduced motion pass. No screen-reader testing yet.
- **Load**: on a fresh visit the first evidence appears about 0.55 s after navigation (331 KB downloaded); the classifier score follows after about 9 s unthrottled or 41 s on a Fast 4G profile. Until then the result is already shown, based on the rules, with the line "AI model check: loading on your device" ([screenshot, live site on Fast 4G with the cache disabled](docs/images/check-model-loading.png)).
- **Tests**: 288 unit tests in 16 files pass; every test name is listed in [docs/TESTS.md](docs/TESTS.md).

## Responsible AI

- **What it is and is not.** Second Look supports a person's judgment. It is not a guarantee and not a substitute for official verification: when a message claims to come from a bank, agency, company or relative, contact them through a number or website you find yourself. The app lists official reporting channels (FTC, FBI IC3, AARP, Korean Police 112, FSS 1332, KISA 118, and others).
- **Known errors.** Legitimate Korean messages, especially advertising and notices with links, are often flagged (10% on the newest Korean hold-out, 20% on the first). Spanish scams are missed more often than English ones (recall 0.88 on native Mexican Spanish). About half of the highlighted phrases are not in the reference annotation. Numbers and intervals are in `docs/EVALUATION.md`.
- **Data and bias.** Korean and Spanish training data is AI-generated; the model has never seen a real Korean or Spanish training message. English training and test SMS date from 2011 (UK). Spanish test messages are partly machine-translated. Labels follow each dataset: UCI counts marketing spam as scam, the Korean dataset counts advertising as legitimate.
- **Over-suspicion.** Prebunking research shows that training can make people distrust everything instead of telling true from false (Modirrousta-Galian & Higham, 2023, *J. Exp. Psychol. Gen.* 152(9), doi:10.1037/xge0001395). The drill bank therefore includes legitimate messages, and grading penalizes flags on harmless phrases.
- **No user study.** The app was not tested with older adults; no claim is made that it reduces losses.
- **Privacy.** No account, no analytics, no upload. Drills never contain working links or real phone numbers. A share link carries defanged drills, never the original message. The only third-party download is the optional rewording model's weights from Hugging Face, and only after the user enables it.
- **Datasets under non-commercial or copyleft licenses** are used for evaluation only and are not redistributed.

## AI disclosure

Generative AI was used substantially in building this project, under the participant's direction:

- **Tools**: AI coding agents (Anthropic Claude models run through a terminal agent harness; GPT-6.3-astra used once as an independent annotator).
- **Code and documentation**: written by the coding agents following the participant's plan; the participant reviewed, tested and integrated the changes.
- **Synthetic training data**: the English, Korean and Spanish synthetic training messages were generated with Claude (Claude Opus 5.5) as templates and rendered by a script; every row is labelled with its generator (`ml/DATA.md`).
- **Practice drills**: the drill bank texts and their span annotations were drafted with Claude and reviewed.
- **Evaluation annotations**: the evidence-span reference set was annotated twice, independently, by two LLM runs (Claude Sonnet and GPT-6.3-astra) that never saw the rule engine or its lexicons; their agreement is reported.
- **In the app**: by default no generative model runs. The classifier is a fine-tuned encoder that outputs a score; explanations are fixed templates. An experimental plain-words rewording with a small open model (Qwen3.5-0.8B through WebLLM, WebGPU only) is included but off by default: it appears only with `?webllm=1`, receives only tactic names and short masked quotes, and its output is discarded when it adds links, numbers or instructions, or contradicts the risk level. It stays off because 5 of 12 test outputs were discarded and several others were unclear, especially in Korean.

Written and decided by the participant: the evaluation protocol (frozen test set, separate dev set for tuning, independent double annotation, fresh hold-outs measured once per engine revision); dataset selection and the separation of non-commercial and copyleft data into evaluation only; the limitation statements, including the weak results; the design of the eight-tactic taxonomy shared by detection, explanation, practice and evaluation, and of the Scam Gym; the problem and target users (older adults and their families, in three languages); the concept of turning the checked message into practice; the privacy architecture (browser only, no server, URL-fragment sharing); and the choice of base model, vocabulary trimming and 8-bit quantization to make the model small enough for static hosting.

## Credits

Built during the hackathon period (December 5-27, 2026); the third-party models and datasets credited below existed before it. Third-party components, with the versions in the build:

**Libraries**

| Name | Version | License | Use |
|---|---|---|---|
| [React](https://react.dev), react-dom | 19.3.1 | MIT | UI |
| [Vite](https://vite.dev), @vitejs/plugin-react | 8.4.4, 6.3.1 | MIT | Build |
| [Transformers.js](https://github.com/huggingface/transformers.js) (@huggingface/transformers) | 4.3.2 | Apache-2.0 | Tokenizer and classifier pipeline in the browser |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | 1.31.0-dev.20260914 | MIT | WebAssembly inference runtime |
| [Tesseract.js](https://github.com/naptha/tesseract.js), tesseract.js-core | 7.0.0 | Apache-2.0 | Screenshot OCR |
| @tesseract.js-data/eng, kor, spa (from [tessdata](https://github.com/tesseract-ocr/tessdata), 4.0.0_best_int) | 1.0.0 | MIT (packages), Apache-2.0 (tessdata) | OCR language data |
| [tldts](https://github.com/remusao/tldts) | 7.6.9 | MIT | Domain parsing |
| [linkifyjs](https://github.com/nfrasser/linkifyjs) | 4.4.0 | MIT | Link detection |
| [libphonenumber-js](https://gitlab.com/catamphetamine/libphonenumber-js) | 1.13.18 | MIT | Phone number analysis |
| [lz-string](https://github.com/pieroxy/lz-string) | 1.5.0 | MIT | Share-link compression |
| [WebLLM](https://github.com/mlc-ai/web-llm) (@mlc-ai/web-llm) | 0.2.89 | Apache-2.0 | Optional plain-words rewording, off by default (WebGPU only) |
| [Vitest](https://vitest.dev), @testing-library/react, jsdom | 5.1.2, 16.3.3, 31.3.0 | MIT | Tests (development only) |
| [axe-core](https://github.com/dequelabs/axe-core), puppeteer-core | 4.14.1, 26.2.0 | MPL-2.0, Apache-2.0 | Accessibility audit and load measurement in headless Chrome (development only) |

**Models**

| Model | License | Use |
|---|---|---|
| [intfloat/multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) | MIT | Base model, fine-tuned by this project for scam classification (shipped) |
| [Horizon-Labs/phishing-scam-detector-base](https://huggingface.co/Horizon-Labs/phishing-scam-detector-base) | Apache-2.0 | Baseline in the evaluation only (not shipped) |
| [Qwen/Qwen3.5-0.8B](https://huggingface.co/Qwen/Qwen3.5-0.8B), MLC build [mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC](https://huggingface.co/mlc-ai/Qwen3.5-0.8B-q4f16_1-MLC) | Apache-2.0 | Optional plain-words rewording, off by default; weights fetched from Hugging Face only when enabled |

**Datasets**

| Dataset | License | Use |
|---|---|---|
| [SMS Spam Collection](https://archive.ics.uci.edu/dataset/228/sms+spam+collection) (Almeida & Hidalgo, 2011, UCI, doi:10.24432/C5CC84) | CC BY 4.0 | Training and evaluation |
| [ealvaradob/phishing-dataset](https://huggingface.co/datasets/ealvaradob/phishing-dataset) (`texts.json`) | Apache-2.0 | Training and evaluation |
| [jmjmjm3/kor-smishing-message](https://huggingface.co/datasets/jmjmjm3/kor-smishing-message) | CC BY-NC-SA 4.0 | Evaluation only |
| [DimensionV/KR-MOB-SMISHING-v1](https://huggingface.co/datasets/DimensionV/KR-MOB-SMISHING-v1) | CC BY-NC 4.0 | Evaluation only |
| [SMS Spam Mexico](https://www.kaggle.com/datasets/aldoivan/sms-spam-mexico-dataset-en-espaol-mexicano) (Kaggle, aldoivan) | CC BY-SA 4.0 | Evaluation only |
| [dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset](https://huggingface.co/datasets/dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset) (`text_es`, machine translation of UCI) | GPL (dataset card) | Evaluation only |

Hosting: GitHub Pages (static files only).

## Run it

The live app needs nothing but a current browser. To serve this build locally:

```sh
git clone https://github.com/NL-Hackerton/second-look.git
cd second-look
python3 -m http.server 8080      # then open http://localhost:8080/
```

From source (Node 22.18 or newer):

```sh
cd source/app
npm install
npm test           # 288 Vitest unit tests
npm run dev        # development server
npm run build      # static build in dist/
```

Training and evaluation scripts are in `source/ml/` (see `ml/DATA.md` and `ml/RESULTS.md`). Datasets under non-commercial or copyleft licenses are not included; their build scripts re-download them at pinned revisions and their committed manifests list only ids and hashes. [docs/TESTS.md](docs/TESTS.md) lists every unit test by name.

## Adding a new tactic

1. **Taxonomy**: add the ID to `TACTIC_IDS` and a full entry (name, definition, why it works, safe action in en, ko, es) in `source/app/src/engine/taxonomy.ts`, and its lead sentence in `source/app/src/engine/explain.ts`.
2. **Lexicons**: add weighted patterns to `source/app/src/engine/lexicon/en.ts`, `ko.ts` and `es.ts`.
3. **Drills**: annotate at least one drill per language in `source/app/src/gym/bank/*.json` (UTF-16 offsets; spans must not start or end on whitespace).
4. **Tests**: add a sample in `source/app/src/engine/samples.ts` that lists the new tactic, then run `npm test`. The suite fails until every language has lexicon coverage and drills for the tactic, every taxonomy field is filled, and the samples detect their listed tactics.

## License

The app source and scripts in `source/` are released under the MIT License (`LICENSE`). Third-party libraries, models and datasets keep their own licenses (see Credits and `ml/DATA.md`); non-commercial and copyleft datasets are used for evaluation only and are not included in this repository.
