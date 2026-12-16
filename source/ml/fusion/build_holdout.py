#!/usr/bin/env python3
"""Assemble a fresh detection hold-out set, disjoint from the frozen span test
set (ml/spans/corpus_ids.jsonl) and the rule-engine dev set (ml/dev/dev_ids.jsonl).

Built once, after the rule engine (v2) and the fusion formula were frozen, and
measured once by ml/fusion/eval_fused.mjs. Nothing is tuned on it.

Per language 40 scam + 40 legitimate messages, sampled with a fixed seed:

  en  ealvaradob/phishing-dataset `texts.json`, the held-out 10% eval split built by
      ml/data/prepare.py (ml/data/processed/eval_en_phish_texts.jsonl; never used for
      classifier training or selection). Apache-2.0.
  ko  jmjmjm3/kor-smishing-message (pinned revision), rows not in the test or dev set,
      with the same filters as ml/spans/build_corpus.py. CC BY-NC-SA 4.0, eval only.
  es  SMS Spam Mexico (Kaggle, aldoivan). CC BY-SA 4.0, eval only. This set was also
      a classifier eval set (`es_mx` in ml/RESULTS.md), never a training set.

Cleaning, masking, 400-character truncation, the 15-character minimum and the
near-duplicate rule are those of ml/spans/build_corpus.py. A candidate is
rejected when its cleaned text has the SHA-256 of a test or dev record or is a
near-duplicate of one (for English also of the English source of a Spanish
test or dev row, since those are machine translations of UCI SMS).

Writes:
  holdout.jsonl      texts (gitignored: Korean and Spanish licenses)
  holdout_ids.jsonl  committed manifest: id, lang, label, source, text SHA-256;
                     `text` only for the Apache-2.0 English rows
  holdout_stats.json counts and overlap notes

Run:  python3 ml/fusion/build_holdout.py
Requires the raw files fetched by ml/spans/build_corpus.py and ml/dev/build_dev.py,
ml/spans/corpus.jsonl and ml/dev/dev.jsonl (only to compute the exclusion), and the
processed classifier eval split.
"""

from __future__ import annotations

import csv
import hashlib
import json
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ML = HERE.parent
sys.path.insert(0, str(ML / "spans"))

import build_corpus as bc  # noqa: E402

SEED = 20261218
PER_CLASS = 40
MX_CSV = ML / "spans" / "raw" / "mx" / "dataset.csv"
EN_EVAL = ML / "data" / "processed" / "eval_en_phish_texts.jsonl"
KO_EVAL = ML / "data" / "processed" / "eval_ko_jm.jsonl"

SOURCES = {
    "en": {
        "name": "ealvaradob/phishing-dataset texts.json, held-out eval split of ml/data/prepare.py (seed 42)",
        "license": "Apache-2.0",
        "redistributable": True,
    },
    "ko": {"name": bc.SOURCES["kor"]["name"], "license": bc.SOURCES["kor"]["license"], "redistributable": False},
    "es": {
        "name": "SMS Spam Mexico (Kaggle, aldoivan), dataset.csv",
        "license": "CC BY-SA 4.0",
        "redistributable": False,
    },
}


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read_jsonl(path: Path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def take(pool: list[dict], n: int, rng: random.Random, seen: list[frozenset[str]]) -> list[dict]:
    pool = pool[:]
    rng.shuffle(pool)
    out = []
    for rec in pool:
        rec = {**rec, "text": bc.clean(rec["text"])}
        sh = bc.shingles(bc.dedup_key(rec["text"]))
        if len(rec["text"]) < 15 or bc.is_near_duplicate(sh, seen):
            continue
        seen.append(sh)
        out.append(rec)
        if len(out) == n:
            return out
    sys.exit(f"pool too small: needed {n}, got {len(out)}")


def main() -> None:
    rng = random.Random(SEED)

    # Excluded texts: frozen test and dev, checked against their manifests.
    test = read_jsonl(ML / "spans" / "corpus.jsonl")
    test_ids = {r["id"]: r for r in read_jsonl(ML / "spans" / "corpus_ids.jsonl")}
    dev = read_jsonl(ML / "dev" / "dev.jsonl")
    dev_ids = {r["id"]: r for r in read_jsonl(ML / "dev" / "dev_ids.jsonl")}
    for rows, manifest in ((test, test_ids), (dev, dev_ids)):
        if len(rows) != len(manifest) or any(sha(r["text"]) != manifest[r["id"]]["text_sha256"] for r in rows):
            sys.exit("test or dev texts do not match their manifests")
    excluded_hash = {r["text_sha256"] for r in [*test_ids.values(), *dev_ids.values()]}
    excluded_text = {"en": [], "ko": [], "es": []}
    for r in [*test, *dev]:
        excluded_text[r["lang"]].append(r["text"])

    # Spanish test/dev rows are translations of UCI SMS: block their English sources for English too.
    with open(bc.fetch("mls"), encoding="utf-8", newline="") as f:
        mls_by_row = {int(r[""]): r for r in csv.DictReader(f)}
    for r in [*test_ids.values(), *dev_ids.values()]:
        if r["lang"] == "es":
            excluded_text["en"].append(bc.clean(mls_by_row[r["source_row"]]["text"]))
    blocked = {k: [bc.shingles(bc.dedup_key(t)) for t in v] for k, v in excluded_text.items()}

    def clear(text: str, lang: str) -> bool:
        cleaned = bc.clean(text)
        return sha(cleaned) not in excluded_hash and not bc.is_near_duplicate(bc.shingles(bc.dedup_key(cleaned)), blocked[lang])

    rejected = {"en": 0, "ko": 0, "es": 0}

    def admit(rows: list[dict], lang: str) -> list[dict]:
        kept = [r for r in rows if clear(r["text"], lang)]
        rejected[lang] += len(rows) - len(kept)
        return kept

    # English: ealvaradob held-out eval split.
    en_rows = [
        {"id": r["id"], "label": "scam" if r["label"] == 1 else "legit", "text": r["text"]} for r in read_jsonl(EN_EVAL)
    ]
    en_rows = admit(en_rows, "en")
    seen: list[frozenset[str]] = []
    en = take([r for r in en_rows if r["label"] == "scam"], PER_CLASS, rng, seen) + take(
        [r for r in en_rows if r["label"] == "legit"], PER_CLASS, rng, seen
    )

    # Korean: same filters as the test and dev sets, rows used by neither.
    used_ko_rows = {r["source_row"] for r in [*test_ids.values(), *dev_ids.values()] if r["lang"] == "ko"}
    with open(bc.fetch("kor"), encoding="utf-8-sig", newline="") as f:
        kor = list(csv.DictReader(f))
    smishing = [
        {"id": f"ko-ksm-{i}", "label": "scam", "text": r["content"]}
        for i, r in enumerate(kor)
        if i not in used_ko_rows and r["label"] == "스미싱" and not bc.KO_NOISE.search(r["content"])
    ]
    normal = [
        {"id": f"ko-ksm-{i}", "label": "legit", "text": r["content"]}
        for i, r in enumerate(kor)
        if i not in used_ko_rows and r["label"] == "정상" and bc.KO_SMS_LIKE.search(r["content"])
    ]
    seen = []
    ko = take(admit(smishing, "ko"), PER_CLASS, rng, seen) + take(admit(normal, "ko"), PER_CLASS, rng, seen)

    # Spanish: SMS Spam Mexico.
    with open(MX_CSV, encoding="utf-8", newline="") as f:
        mx = list(csv.DictReader(f))
    mx_rows = [
        {"id": f"es-mx-{i}", "label": "scam" if r["etiqueta"] == "spam" else "legit", "text": r["texto"]}
        for i, r in enumerate(mx)
        if r["etiqueta"] in ("spam", "ham")
    ]
    mx_rows = admit(mx_rows, "es")
    seen = []
    es = take([r for r in mx_rows if r["label"] == "scam"], PER_CLASS, rng, seen) + take(
        [r for r in mx_rows if r["label"] == "legit"], PER_CLASS, rng, seen
    )

    # Overlap with the classifier's eval sets (not its training data): report, do not exclude.
    ko_eval_keys = {bc.dedup_key(bc.clean(r["text"])) for r in read_jsonl(KO_EVAL)}
    overlap = {
        "en": "all 80 rows come from the classifier eval split en_phish_texts (held out from training and selection)",
        "ko": sum(bc.dedup_key(r["text"]) in ko_eval_keys for r in ko),
        "es": "all 80 rows come from the classifier eval set es_mx (300 messages; never used for training)",
    }

    parts = {"en": en, "ko": ko, "es": es}
    with open(HERE / "holdout.jsonl", "w", encoding="utf-8") as full, open(HERE / "holdout_ids.jsonl", "w", encoding="utf-8") as ids:
        for lang, records in parts.items():
            src = SOURCES[lang]
            rng.shuffle(records)
            for rec in records:
                full.write(json.dumps({"id": rec["id"], "lang": lang, "label": rec["label"], "text": rec["text"]}, ensure_ascii=False) + "\n")
                ids.write(
                    json.dumps(
                        {
                            "id": rec["id"],
                            "lang": lang,
                            "source": src["name"],
                            "license": src["license"],
                            "label": rec["label"],
                            "text_sha256": sha(rec["text"]),
                            "text": rec["text"] if src["redistributable"] else None,
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )
    stats = {
        "seed": SEED,
        "per_class": PER_CLASS,
        "counts": {lang: {lab: sum(r["label"] == lab for r in recs) for lab in ("scam", "legit")} for lang, recs in parts.items()},
        "candidates_rejected_as_test_or_dev_duplicates": rejected,
        "inputs_sha256": {
            "sms_spam_mexico_dataset.csv": hashlib.sha256(MX_CSV.read_bytes()).hexdigest(),
            "eval_en_phish_texts.jsonl": hashlib.sha256(EN_EVAL.read_bytes()).hexdigest(),
            "kor_smishing.csv": bc.SOURCES["kor"]["sha256"],
        },
        "overlap_with_classifier_eval_sets": overlap,
        "sources": SOURCES,
    }
    (HERE / "holdout_stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(stats["counts"]), json.dumps(rejected), json.dumps(overlap, ensure_ascii=False))


if __name__ == "__main__":
    main()
