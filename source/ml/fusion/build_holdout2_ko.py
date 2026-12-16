#!/usr/bin/env python3
"""Assemble a third Korean evaluation sample, built once after the Korean rules v4
were committed (engine 02db79d) and measured once by ml/fusion/eval_fused.mjs.

The first fusion hold-out (build_holdout.py) is no longer blind for Korean: its
fusion v1 result motivated fusion v2, and the Korean false alarms on it and on
the frozen test set motivated rules v4. This sample checks rules v4 without that
knowledge. Nothing is tuned on it.

40 smishing + 40 normal messages from jmjmjm3/kor-smishing-message (pinned
revision), with the filters, cleaning, masking, 400-character truncation,
15-character minimum and near-duplicate rule of ml/spans/build_corpus.py.
Excluded: every source row and text SHA-256 of the frozen test set
(ml/spans/corpus_ids.jsonl), the dev set (ml/dev/dev_ids.jsonl), the Korean dev
extension (ml/dev/dev_ko2_ids.jsonl) and the fusion hold-out
(ml/fusion/holdout_ids.jsonl), and every near-duplicate of their texts. Those
texts are read only to compute the exclusion and are never written out.

Writes:
  holdout2_ko.jsonl       texts (gitignored: CC BY-NC-SA 4.0)
  holdout2_ko_ids.jsonl   committed manifest: id, label, source row, text SHA-256
  holdout2_ko_stats.json  counts, rejected candidates, overlap with the classifier's eval sample

Run:  python3 ml/fusion/build_holdout2_ko.py
Requires ml/spans/corpus.jsonl, ml/dev/dev.jsonl, ml/dev/dev_ko2.jsonl,
ml/fusion/holdout.jsonl and ml/data/processed/eval_ko_jm.jsonl.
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

SEED = 20261220
PER_CLASS = 40
KO_EVAL = ML / "data" / "processed" / "eval_ko_jm.jsonl"
EXCLUDED = (
    (ML / "spans" / "corpus.jsonl", ML / "spans" / "corpus_ids.jsonl"),
    (ML / "dev" / "dev.jsonl", ML / "dev" / "dev_ids.jsonl"),
    (ML / "dev" / "dev_ko2.jsonl", ML / "dev" / "dev_ko2_ids.jsonl"),
    (HERE / "holdout.jsonl", HERE / "holdout_ids.jsonl"),
)


def sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def read_jsonl(path: Path) -> list[dict]:
    with open(path, encoding="utf-8") as f:
        return [json.loads(line) for line in f if line.strip()]


def main() -> None:
    rng = random.Random(SEED)

    ex_ids: set[str] = set()
    ex_hash: set[str] = set()
    ex_sh: list[frozenset[str]] = []
    for texts_path, manifest_path in EXCLUDED:
        manifest = {r["id"]: r for r in read_jsonl(manifest_path) if r["lang"] == "ko"}
        rows = [r for r in read_jsonl(texts_path) if r["lang"] == "ko"]
        if len(rows) != len(manifest) or any(sha(r["text"]) != manifest[r["id"]]["text_sha256"] for r in rows):
            sys.exit(f"{texts_path} does not match {manifest_path}")
        ex_ids |= set(manifest)
        ex_hash |= {r["text_sha256"] for r in manifest.values()}
        ex_sh += [bc.shingles(bc.dedup_key(r["text"])) for r in rows]

    rejected = 0

    def clear(text: str) -> bool:
        nonlocal rejected
        cleaned = bc.clean(text)
        ok = sha(cleaned) not in ex_hash and not bc.is_near_duplicate(bc.shingles(bc.dedup_key(cleaned)), ex_sh)
        rejected += not ok
        return ok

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
    records = bc.sample(smishing, PER_CLASS, rng, seen) + bc.sample(normal, PER_CLASS, rng, seen)
    rng.shuffle(records)

    src = bc.SOURCES["kor"]
    with open(HERE / "holdout2_ko.jsonl", "w", encoding="utf-8") as full, open(HERE / "holdout2_ko_ids.jsonl", "w", encoding="utf-8") as ids:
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

    ko_eval_keys = {bc.dedup_key(bc.clean(r["text"])) for r in read_jsonl(KO_EVAL)}
    stats = {
        "seed": SEED,
        "per_class": PER_CLASS,
        "built_after_engine": "02db79d (Korean rules v4)",
        "counts": {"ko": {lab: sum(r["label"] == lab for r in records) for lab in ("scam", "legit")}},
        "candidate_pool": {"scam": len(smishing), "legit": len(normal)},
        "candidates_rejected_as_test_dev_or_holdout_duplicates": rejected,
        "excluded_manifests": [str(m.relative_to(ML.parent)) for _, m in EXCLUDED],
        "inputs_sha256": {"kor_smishing.csv": src["sha256"]},
        "overlap_with_classifier_eval_sets": {"ko": sum(bc.dedup_key(r["text"]) in ko_eval_keys for r in records)},
        "source": {"name": src["name"], "license": src["license"]},
    }
    (HERE / "holdout2_ko_stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(stats["counts"]), json.dumps(stats["candidate_pool"]), rejected, json.dumps(stats["overlap_with_classifier_eval_sets"]))


if __name__ == "__main__":
    main()
