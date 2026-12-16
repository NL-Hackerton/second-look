#!/usr/bin/env python3
"""Assemble the rule-engine development set, disjoint from the frozen span test set.

Same sources, filters, masking and near-duplicate rule as
ml/spans/build_corpus.py, with a different seed. Every message whose
source row appears in ml/spans/corpus_ids.jsonl is excluded, and so is every
message that is a near-duplicate of a test message. Test texts are rebuilt
from the raw files by source row (only to compute that exclusion) and
checked against the manifest's SHA-256; they are never written out.

Spanish rows are machine translations of UCI rows, so the English source of
every Spanish test row is excluded from the English dev set and vice versa.

Writes:
  dev.jsonl      dev set with texts (gitignored: Korean and Spanish texts are
                 under NC/GPL licenses)
  dev_ids.jsonl  committed manifest: id, lang, label, source row, text SHA-256;
                 `text` only for CC BY 4.0 (English) rows

Run:  python3 ml/dev/build_dev.py   (raw files are fetched by ml/spans/build_corpus.fetch)
"""

from __future__ import annotations

import csv
import hashlib
import json
import random
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "spans"))

import build_corpus as bc  # noqa: E402

SEED = 20261217
PER_LANG = {"scam": 120, "legit": 60}


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def load_test_manifest() -> list[dict]:
    with open(HERE.parent / "spans" / "corpus_ids.jsonl", encoding="utf-8") as f:
        return [json.loads(line) for line in f]


def main() -> None:
    rng = random.Random(SEED)
    test = load_test_manifest()
    test_rows = {lang: {r["source_row"] for r in test if r["lang"] == lang} for lang in ("en", "ko", "es")}
    test_hash = {r["text_sha256"] for r in test}

    uci = bc.load_uci()
    with open(bc.fetch("kor"), encoding="utf-8-sig", newline="") as f:
        kor = list(csv.DictReader(f))
    with open(bc.fetch("mls"), encoding="utf-8", newline="") as f:
        mls = list(csv.DictReader(f))
    mls_by_row = {int(r[""]): r for r in mls}
    uci_by_row = {n: t for n, _, t in uci}

    # Rebuild test texts by row, verify against the manifest hashes, keep only shingles.
    test_texts = {"en": [], "ko": [], "es": []}
    for r in test:
        row = r["source_row"]
        if r["lang"] == "en":
            text = bc.clean(uci_by_row[row])
            test_texts["en"].append(text)
        elif r["lang"] == "ko":
            text = bc.clean(kor[row]["content"])
            test_texts["ko"].append(text)
        else:
            text = bc.clean(mls_by_row[row]["text_es"])
            test_texts["es"].append(text)
            test_texts["en"].append(bc.clean(mls_by_row[row]["text"]))  # English source of a Spanish test row
        if sha(text) != r["text_sha256"]:
            sys.exit(f"cannot rebuild test row {r['id']}: hash mismatch")
    # Spanish candidates are checked in English (source) and Spanish.
    test_texts["es_src"] = [bc.clean(uci_by_row[row]) for row in test_rows["en"]] + [
        bc.clean(mls_by_row[row]["text"]) for row in test_rows["es"]
    ]
    blocked = {k: [bc.shingles(bc.dedup_key(t)) for t in v] for k, v in test_texts.items()}

    def clear(text: str, key: str) -> bool:
        cleaned = bc.clean(text)
        return sha(cleaned) not in test_hash and not bc.is_near_duplicate(bc.shingles(bc.dedup_key(cleaned)), blocked[key])

    # English: UCI rows not in the English test set and not the source of a Spanish test row.
    en_excluded_rows = test_rows["en"] | test_rows["es"]
    seen: list[frozenset[str]] = []
    spam = [
        {"id": f"en-uci-L{n}", "row": n, "label": "scam", "subset": "fraud" if bc.is_fraud_en(t) else "marketing", "text": t}
        for n, label, t in uci
        if label == "spam" and n not in en_excluded_rows and clear(t, "en")
    ]
    ham = [
        {"id": f"en-uci-L{n}", "row": n, "label": "legit", "text": t}
        for n, label, t in uci
        if label == "ham" and n not in en_excluded_rows and clear(t, "en")
    ]
    # The test set already holds almost every distinct fraud-intent UCI spam
    # message, so the English dev set falls back to other UCI spam (premium
    # SMS subscriptions, chat lines), tagged subset=marketing.
    fraud_en = [r for r in spam if r["subset"] == "fraud"]
    other_en = [r for r in spam if r["subset"] == "marketing"]
    en = take(fraud_en, PER_LANG["scam"], rng, seen, other_en) + take(ham, PER_LANG["legit"], rng, seen)

    # Korean.
    seen = []
    smishing = [
        {"id": f"ko-ksm-{i}", "row": i, "label": "scam", "text": r["content"]}
        for i, r in enumerate(kor)
        if r["label"] == "스미싱" and i not in test_rows["ko"] and not bc.KO_NOISE.search(r["content"]) and clear(r["content"], "ko")
    ]
    normal = [
        {"id": f"ko-ksm-{i}", "row": i, "label": "legit", "text": r["content"]}
        for i, r in enumerate(kor)
        if r["label"] == "정상" and i not in test_rows["ko"] and bc.KO_SMS_LIKE.search(r["content"]) and clear(r["content"], "ko")
    ]
    ko = take(smishing, PER_LANG["scam"], rng, seen) + take(normal, PER_LANG["legit"], rng, seen)

    # Spanish: translations of UCI rows used neither by any test split nor by the English dev set.
    en_dev_rows = {r["row"] for r in en}
    en_dev_sh = [bc.shingles(bc.dedup_key(bc.clean(uci_by_row[n]))) for n in en_dev_rows]
    seen = []
    fraud, other_spam, ham_es = [], [], []
    for r in mls:
        row = int(r[""])
        if row in test_rows["es"] or row in en_excluded_rows or row in en_dev_rows:
            continue
        if not bc.usable_translation(r["text"], r["text_es"]):
            continue
        if not clear(r["text_es"], "es") or not clear(r["text"], "es_src"):
            continue
        if bc.is_near_duplicate(bc.shingles(bc.dedup_key(bc.clean(r["text"]))), en_dev_sh):
            continue
        rec = {"id": f"es-mls-{row}", "row": row, "text": r["text_es"]}
        if r["labels"] == "spam":
            if bc.is_fraud_en(r["text"]):
                fraud.append({**rec, "label": "scam", "subset": "fraud"})
            else:
                other_spam.append({**rec, "label": "scam", "subset": "marketing"})
        elif r["labels"] == "ham":
            ham_es.append({**rec, "label": "legit"})
    es = take(fraud, PER_LANG["scam"], rng, seen, other_spam) + take(ham_es, PER_LANG["legit"], rng, seen)

    sources = {"en": bc.SOURCES["uci"], "ko": bc.SOURCES["kor"], "es": bc.SOURCES["mls"]}
    with open(HERE / "dev.jsonl", "w", encoding="utf-8") as full, open(HERE / "dev_ids.jsonl", "w", encoding="utf-8") as ids:
        for lang, records in (("en", en), ("ko", ko), ("es", es)):
            src = sources[lang]
            for rec in records:
                full.write(
                    json.dumps(
                        {"id": rec["id"], "lang": lang, "label": rec["label"], "subset": rec.get("subset"), "text": rec["text"]},
                        ensure_ascii=False,
                    )
                    + "\n"
                )
                ids.write(
                    json.dumps(
                        {
                            "id": rec["id"],
                            "lang": lang,
                            "source": src["name"],
                            "license": src["license"],
                            "label": rec["label"],
                            "subset": rec.get("subset"),
                            "source_row": rec["row"],
                            "text_sha256": sha(rec["text"]),
                            "text": rec["text"] if src["redistributable"] else None,
                        },
                        ensure_ascii=False,
                    )
                    + "\n"
                )
    counts = {lang: {lab: sum(r["label"] == lab for r in recs) for lab in ("scam", "legit")} for lang, recs in (("en", en), ("ko", ko), ("es", es))}
    print(json.dumps(counts))


def take(pool: list[dict], n: int, rng: random.Random, seen: list[frozenset[str]], fallback: list[dict] = ()) -> list[dict]:
    """Like build_corpus.sample, but returns what is available when the pool runs out."""
    pool = pool[:]
    rng.shuffle(pool)
    rest = list(fallback)
    rng.shuffle(rest)
    out = []
    for rec in pool + rest:
        rec = {**rec, "text": bc.clean(rec["text"])}
        sh = bc.shingles(bc.dedup_key(rec["text"]))
        if len(rec["text"]) < 15 or bc.is_near_duplicate(sh, seen):
            continue
        seen.append(sh)
        out.append(rec)
        if len(out) == n:
            break
    if len(out) < n:
        print(f"note: pool gave {len(out)} of {n}", file=sys.stderr)
    return out


if __name__ == "__main__":
    main()
