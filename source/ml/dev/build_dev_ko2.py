#!/usr/bin/env python3
"""Enlarge the Korean part of the rule-engine development set.

The Korean legitimate dev slice (60 messages) was already tuned to a low
false-positive rate, while the frozen test set and the fusion hold-out kept
showing about one in four legitimate Korean messages flagged. This script
draws more Korean rows for tuning from the same source and with the same
filters (jmjmjm3/kor-smishing-message, ml/spans/build_corpus.py), disjoint
from every other set:

  - source rows of the frozen test set (ml/spans/corpus_ids.jsonl), the dev
    set (ml/dev/dev_ids.jsonl) and the fusion hold-out
    (ml/fusion/holdout_ids.jsonl) are excluded;
  - candidates whose cleaned text has the SHA-256 of a row in any of those
    manifests, or is a near-duplicate of one of their texts, are excluded.
    Test, dev and hold-out texts are read only to compute this exclusion and
    are never written out.

Writes:
  dev_ko2.jsonl      texts (gitignored: CC BY-NC-SA 4.0)
  dev_ko2_ids.jsonl  committed manifest: id, label, source row, text SHA-256

Run:  python3 ml/dev/build_dev_ko2.py
Requires ml/spans/corpus.jsonl, ml/dev/dev.jsonl and ml/fusion/holdout.jsonl.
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

SEED = 20261219
PER_LABEL = {"scam": 120, "legit": 240}


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read_jsonl(path: Path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def excluded_sets() -> tuple[set[str], set[str], list[frozenset[str]]]:
    """Korean ids, text hashes and text shingles of the test, dev and hold-out sets."""
    pairs = (
        (ML / "spans" / "corpus.jsonl", ML / "spans" / "corpus_ids.jsonl"),
        (ML / "dev" / "dev.jsonl", ML / "dev" / "dev_ids.jsonl"),
        (ML / "fusion" / "holdout.jsonl", ML / "fusion" / "holdout_ids.jsonl"),
    )
    ids, hashes, shingles = set(), set(), []
    for texts_path, manifest_path in pairs:
        manifest = {r["id"]: r for r in read_jsonl(manifest_path) if r["lang"] == "ko"}
        rows = [r for r in read_jsonl(texts_path) if r["lang"] == "ko"]
        if len(rows) != len(manifest) or any(sha(r["text"]) != manifest[r["id"]]["text_sha256"] for r in rows):
            sys.exit(f"{texts_path} does not match {manifest_path}")
        ids |= set(manifest)
        hashes |= {r["text_sha256"] for r in manifest.values()}
        shingles += [bc.shingles(bc.dedup_key(r["text"])) for r in rows]
    return ids, hashes, shingles


def main() -> None:
    rng = random.Random(SEED)
    ex_ids, ex_hash, ex_sh = excluded_sets()

    def clear(text: str) -> bool:
        cleaned = bc.clean(text)
        return sha(cleaned) not in ex_hash and not bc.is_near_duplicate(bc.shingles(bc.dedup_key(cleaned)), ex_sh)

    with open(bc.fetch("kor"), encoding="utf-8-sig", newline="") as f:
        kor = list(csv.DictReader(f))
    smishing = [
        {"id": f"ko-ksm-{i}", "row": i, "label": "scam", "text": r["content"]}
        for i, r in enumerate(kor)
        if f"ko-ksm-{i}" not in ex_ids and r["label"] == "스미싱" and not bc.KO_NOISE.search(r["content"]) and clear(r["content"])
    ]
    normal = [
        {"id": f"ko-ksm-{i}", "row": i, "label": "legit", "text": r["content"]}
        for i, r in enumerate(kor)
        if f"ko-ksm-{i}" not in ex_ids and r["label"] == "정상" and bc.KO_SMS_LIKE.search(r["content"]) and clear(r["content"])
    ]
    seen: list[frozenset[str]] = []
    records = bc.sample(smishing, PER_LABEL["scam"], rng, seen) + bc.sample(normal, PER_LABEL["legit"], rng, seen)

    src = bc.SOURCES["kor"]
    with open(HERE / "dev_ko2.jsonl", "w", encoding="utf-8") as full, open(HERE / "dev_ko2_ids.jsonl", "w", encoding="utf-8") as ids:
        for rec in records:
            full.write(json.dumps({"id": rec["id"], "lang": "ko", "label": rec["label"], "text": rec["text"]}, ensure_ascii=False) + "\n")
            ids.write(
                json.dumps(
                    {
                        "id": rec["id"],
                        "lang": "ko",
                        "source": src["name"],
                        "license": src["license"],
                        "label": rec["label"],
                        "source_row": rec["row"],
                        "text_sha256": sha(rec["text"]),
                        "text": None,
                    },
                    ensure_ascii=False,
                )
                + "\n"
            )
    print(json.dumps({"pool": {"scam": len(smishing), "legit": len(normal)}, "kept": {lab: sum(r["label"] == lab for r in records) for lab in PER_LABEL}}))


if __name__ == "__main__":
    main()
