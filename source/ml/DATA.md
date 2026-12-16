# Classifier data

All splits are built by `ml/data/prepare.py` (seed 42). Raw downloads (`ml/data/raw/`) and processed splits
(`ml/data/processed/`) are not committed; `ml/data/manifest.json` records the per-split counts and the
SHA-256 of every raw and processed file. Label convention: `scam` = spam, phishing, smishing or fraud;
`legit` = ordinary (ham) messages.

## Sources and licenses

| Source | License | Language | Use | Notes |
|---|---|---|---|---|
| [UCI SMS Spam Collection](https://archive.ics.uci.edu/dataset/228/sms+spam+collection) | CC BY 4.0 | en | train / val / test | Real SMS. `spam` → scam, `ham` → legit. Exact duplicates removed, then a stratified 80/20 split; the 20% is a held-out test set, the 80% is split 90/10 into train/val. |
| [ealvaradob/phishing-dataset](https://huggingface.co/datasets/ealvaradob/phishing-dataset), `texts.json` only | Apache-2.0 | en | train / val / test | Email and SMS texts; the URL and HTML subsets are not used. HTML pages and single-token rows dropped, texts capped at 512 characters, duplicates and any text that also appears in an eval set removed, stratified 80/10/10 split. Training uses a random 4,000 of the 15,450 training rows (CPU budget, and to keep SMS-like text from being outweighed by long emails). |
| `ml/data/synthetic_en.jsonl` | MIT (this project) | en | train / val / test | AI-generated, see below. |
| `ml/data/synthetic_ko.jsonl` | MIT (this project) | ko | train / val / test | AI-generated, see below. |
| `ml/data/synthetic_es.jsonl` | MIT (this project) | es | train / val / test | AI-generated, see below. |
| [jmjmjm3/kor-smishing-message](https://huggingface.co/datasets/jmjmjm3/kor-smishing-message) | CC BY-NC-SA 4.0 | ko | **eval only** | 18,270 rows (17,604 after de-duplication); a stratified random sample of 4,000 is used. `정상` → legit, `스미싱` → scam. The legit class mixes real SMS (including advertising) with short online comments. |
| [DimensionV/KR-MOB-SMISHING-v1](https://huggingface.co/datasets/DimensionV/KR-MOB-SMISHING-v1) | CC BY-NC 4.0 | ko | **eval only** | Synthetic SIEM incidents written by a third party. Its `case_type` labels the incident outcome, not the message: the SMS in `malicious` and `benign_lookalike` incidents are smishing lures and are used as positives; the SMS in `benign` incidents are lookalike notices with no message-level label and are excluded. The `[TRAINING]` watermark is stripped. Positives only, so only the detection rate is reported. |
| [SMS Spam Mexico](https://www.kaggle.com/datasets/aldoivan/sms-spam-mexico-dataset-en-espaol-mexicano) (Kaggle, aldoivan) | CC BY-SA 4.0 | es | **eval only** | 300 Mexican Spanish SMS labelled spam/ham, built by the dataset author for a smishing-detection project. Many messages appear author-constructed (placeholder numbers such as 800-555-xxxx), so this is a small, partly constructed set rather than a field sample. |
| [dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset](https://huggingface.co/datasets/dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset), `text_es` | GPL (dataset card) | es | **eval only** | Machine translation (M2M100) of the UCI collection. Only the rows whose English source is in the UCI held-out test split are used, so no translated training message is evaluated. Not redistributed. |

No real labelled Spanish SMS or phishing corpus with a permissive license and field-collected messages was found
(searched Hugging Face, Kaggle and web results on 2026-12-16; `Darito/spanish_spear_phishing` has no license).
Spanish results are therefore reported on three sets: the small CC BY-SA Mexican set, the machine-translated UCI
test split, and the held-out synthetic split; none of them is a large real-world sample.

## Synthetic English, Korean and Spanish messages (AI-generated)

- Written by the model `anthropic/claude-opus-5-5` (Claude Opus 5.5) while building this project, as message
  templates in `ml/data/synthetic/templates_{en,ko,es}.py`; `ml/data/synthetic/build.py` fills the slots (names,
  banks, couriers, amounts, links, phone numbers, dates) and renders 4 variants per template. Every row carries a
  `generator` field naming the model.
- Scam templates cover the 8 tactic IDs of the shared taxonomy (`urgency`, `authority_impersonation`,
  `payment_request`, `secrecy_isolation`, `link_or_app_install`, `credential_request`, `prize_or_too_good`,
  `emotional_hook`); each row lists its tactics. Legit templates cover real delivery notices, family chats,
  appointments, bank and card notifications without requests, one-time codes, utility and school notices, and
  lawful marketing messages (with the Korean `(광고)` tag and opt-out number, or an opt-out instruction), so that
  ordinary advertising is not treated as fraud.
- English synthetic data was added because the real English training sets (SMS published in 2011, Enron-era
  emails) predate current scam formats aimed at the target users, such as family impersonation ("Hi Mum, new
  number"), unpaid-toll texts and government-agent secrecy scams.
- Splits are assigned per template (70/10/20 train/val/test), so variants of one template never cross splits.
- Links and phone numbers are invented. Brand and agency names appear because real scams impersonate them.

## Counts

| Split | Source | legit | scam |
|---|---|---:|---:|
| train | uci_sms | 3,253 | 463 |
| train | ealvaradob_texts (4,000 sampled for training) | 9,717 | 5,733 |
| train | synthetic_en (repeated 4× in training) | 213 | 223 |
| train | synthetic_ko (repeated 4× in training) | 247 | 239 |
| train | synthetic_es (repeated 4× in training) | 217 | 231 |
| val | uci_sms | 361 | 51 |
| val | ealvaradob_texts | 1,215 | 717 |
| val | synthetic_en | 26 | 32 |
| val | synthetic_ko | 34 | 35 |
| val | synthetic_es | 32 | 36 |
| eval | `uci_test` (UCI held-out, real en SMS) | 903 | 128 |
| eval | `en_phish_texts` (ealvaradob held-out) | 1,214 | 716 |
| eval | `ko_jm` (kor-smishing-message sample) | 2,713 | 1,287 |
| eval | `ko_dv` (KR-MOB-SMISHING lures) | 0 | 73 |
| eval | `es_mx` (SMS Spam Mexico) | 135 | 165 |
| eval | `es_mt_uci` (machine-translated UCI test) | 890 | 128 |
| eval | `en_synthetic` (held-out templates) | 69 | 69 |
| eval | `ko_synthetic` (held-out templates) | 82 | 70 |
| eval | `es_synthetic` (held-out templates) | 59 | 66 |

The non-commercial (NC) and GPL datasets are used only to measure the model; they are never used for training
and are not redistributed. The vocabulary-trimming step (see `ml/RESULTS.md`) keeps the tokenizer pieces that
occur in the train, val and eval texts; this uses no labels.
