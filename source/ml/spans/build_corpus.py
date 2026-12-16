#!/usr/bin/env python3
"""Fetch and assemble the independent span-evaluation corpus.

Downloads three public SMS datasets into ml/spans/raw/ (pinned revisions,
SHA-256 checked), samples scam and legitimate messages per language with a
fixed seed, masks personal data, deduplicates, truncates to 400 characters,
and writes:

  corpus.jsonl          full corpus with texts (gitignored: contains texts
                        from NC/GPL datasets)
  corpus_ids.jsonl      committed manifest: every record with its source row
                        and text SHA-256; `text` is filled only for sources
                        whose license allows redistribution (CC BY 4.0)
  corpus_stats.json     counts per language and label, raw file hashes
  batches/<lang>_NN.json  annotator batches of 40 {id, lang, text}

Run from anywhere:  python3 ml/spans/build_corpus.py
Standard library only.
"""

from __future__ import annotations

import csv
import hashlib
import io
import json
import random
import re
import sys
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = HERE / "raw"
BATCHES = HERE / "batches"
SEED = 20261216
MAX_CHARS = 400
BATCH_SIZE = 40
PER_LANG = {"scam": 60, "legit": 20}
NEAR_DUP = 0.5

csv.field_size_limit(sys.maxsize)

SOURCES = {
    "uci": {
        "url": "https://archive.ics.uci.edu/static/public/228/sms+spam+collection.zip",
        "file": "uci.zip",
        "sha256": "1587ea43e58e82b14ff1f5425c88e17f8496bfcdb67a583dbff9eefaf9963ce3",
        "name": "UCI SMS Spam Collection (Almeida & Hidalgo 2011), doi:10.24432/C5CC84",
        "license": "CC BY 4.0",
        "redistributable": True,
    },
    "kor": {
        "url": "https://huggingface.co/datasets/jmjmjm3/kor-smishing-message/resolve/"
        "895a168a3b57fef86dae0fd3140e76873afd1946/smishing.csv",
        "file": "smishing.csv",
        "sha256": "e33c76044be3b9a0b177b5d0d2d3886e1d376057dc676da2cc457b0d7aa77a5f",
        "name": "jmjmjm3/kor-smishing-message (Hugging Face, rev 895a168)",
        "license": "CC BY-NC-SA 4.0",
        "redistributable": False,
    },
    "mls": {
        "url": "https://huggingface.co/datasets/dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset/resolve/"
        "4b5332a8771b3f6388f8ecc51c2b8ade4be31c73/data-augmented.csv",
        "file": "multilingual.csv",
        "sha256": "f90ca26ca52ca65acdb71c1d73bf1d1c3806bb12f9489ae3f0b6e4e64a76920f",
        "name": "dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset (Hugging Face, rev 4b5332a), "
        "column text_es: UCI SMS Spam Collection machine-translated with M2M100_418M",
        "license": "GPL (dataset card)",
        "redistributable": False,
    },
}

# UCI spam with fraud or phishing intent (prize claims, account alerts,
# callbacks), excluding pure marketing (ringtones, chat lines, adult content).
FRAUD_EN = re.compile(
    r"\b(won(?!['’])|winner|win|prize|claim|award(ed)?|guaranteed|selected|urgent|account|verif\w*|"
    r"unredeemed|draw|lottery|refund|cash|bonus|reward|compensation|security|suspend\w*|"
    r"statement|delivery|holiday|voucher)\b",
    re.I,
)
MARKETING_EN = re.compile(
    r"ringtone|\btones?\b|\bchat\b|sexy|dating|horny|xxx|wallpaper|polyphonic|\blogo|\bflirt|"
    r"\bgirls?\b|babe|naughty|\bdate\b|\bpics?\b|\bvideo\b|\bgame\b|\bquiz\b",
    re.I,
)
# Korean smishing rows that are report wrappers or OCR dumps, not a message.
KO_NOISE = re.compile(r"^\s*\[FSS\]|추출문자|스팸신고")
# Korean normal rows that look like an SMS notification (sender tag or
# bracketed sender), as opposed to chat logs or web comments in the dataset.
KO_SMS_LIKE = re.compile(r"\[(?:Web발신|국제발신)\]|^\s*[\[(<【]")

# Personal data. Service, premium-rate and short-code numbers are kept: they
# are the sender's business numbers and part of the scam evidence.
MASKS = [
    (re.compile(r"(?<!\d)\d{6}-?[1-4]\d{6}(?!\d)"), "[ID_NO]"),  # KR resident registration number
    (re.compile(r"(?<!\d)01[016789][-. ]?\d{3,4}[-. ]?\d{4}(?!\d)"), "[TEL_NO]"),  # KR mobile
    (re.compile(r"(?<![\d+])(?:\+44 ?|0)7[1-57-9]\d{2} ?\d{6}(?!\d)"), "[TEL_NO]"),  # UK mobile
    (re.compile(r"(?<![\d-])[1-9]\d{2,5}-\d{2,6}-\d{4,7}(?![\d-])"), "[ACCOUNT_NO]"),  # KR bank account
    # Korean family-event lures name a real person ("홍길동 아들 결혼식").
    (
        re.compile(r"(?:(?<![가-힣])|(?<=일))[가-힣]{3}(?=\s*(?:의\s*)?(?:자식|아들|딸|자녀|동생|모친|부친|장남|장녀|차남))"),
        "[NAME]",
    ),
    # Recipient name attached to the honorific ("홍길동고객님", "홍길동님").
    (re.compile(r"(?<![가-힣])[가-힣]{3}(?=(?:고객)?님)"), "[NAME]"),
]


def fetch(key: str) -> Path:
    src = SOURCES[key]
    path = RAW / src["file"]
    if not path.exists():
        RAW.mkdir(parents=True, exist_ok=True)
        print(f"downloading {src['url']}", file=sys.stderr)
        with urllib.request.urlopen(src["url"]) as resp:
            path.write_bytes(resp.read())
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != src["sha256"]:
        sys.exit(f"{path}: SHA-256 {digest} does not match pinned {src['sha256']}")
    return path


def mask(text: str) -> str:
    for pattern, placeholder in MASKS:
        text = pattern.sub(placeholder, text)
    return text


def clean(text: str) -> str:
    text = mask(text.replace("\r\n", "\n").strip())
    if len(text) > MAX_CHARS:
        text = text[:MAX_CHARS].rstrip()
    return text


def dedup_key(text: str) -> str:
    """Loose key: templated variants differing only in URLs, numbers, case or spacing collide."""
    text = re.sub(r"(https?://|www\.)\S+|\b[\w-]+(\.[\w-]+)+/\S*", " ", text.lower())
    text = re.sub(r"\d+", "0", text)
    return re.sub(r"\W+", "", text)


def shingles(key: str) -> frozenset[str]:
    return frozenset(key[i : i + 4] for i in range(max(1, len(key) - 3)))


def is_near_duplicate(sh: frozenset[str], seen: list[frozenset[str]]) -> bool:
    """Character 4-gram Jaccard >= NEAR_DUP, or one message mostly contained in the other."""
    for other in seen:
        common = len(sh & other)
        if common >= NEAR_DUP * len(sh | other) or common >= 0.8 * min(len(sh), len(other)):
            return True
    return False


def sample(pool: list[dict], n: int, rng: random.Random, seen: list[frozenset[str]], fallback: list[dict] = ()) -> list[dict]:
    """Shuffle the pool and take the first n records that are not near-duplicates of kept ones.

    When the pool runs out, continue with the shuffled fallback pool.
    """
    pool = pool[:]
    rng.shuffle(pool)
    rest = list(fallback)
    rng.shuffle(rest)
    pool += rest
    out = []
    for rec in pool:
        rec = {**rec, "text": clean(rec["text"])}
        sh = shingles(dedup_key(rec["text"]))
        if len(rec["text"]) < 15 or is_near_duplicate(sh, seen):
            continue
        seen.append(sh)
        out.append(rec)
        if len(out) == n:
            return out
    sys.exit(f"pool too small: needed {n}, got {len(out)}")


def load_uci() -> list[tuple[int, str, str]]:
    with zipfile.ZipFile(fetch("uci")) as zf:
        raw = zf.read("SMSSpamCollection").decode("utf-8")
    rows = []
    for line_no, line in enumerate(raw.splitlines(), start=1):
        label, text = line.split("\t", 1)
        rows.append((line_no, label, text))
    return rows


def is_fraud_en(text: str) -> bool:
    return bool(FRAUD_EN.search(text)) and not MARKETING_EN.search(text)


def build_en(rng: random.Random, uci: list[tuple[int, str, str]]) -> list[dict]:
    seen: list[frozenset[str]] = []
    spam = [
        {"id": f"en-uci-L{n}", "row": n, "label": "scam", "text": t}
        for n, label, t in uci
        if label == "spam" and is_fraud_en(t)
    ]
    ham = [{"id": f"en-uci-L{n}", "row": n, "label": "legit", "text": t} for n, label, t in uci if label == "ham"]
    return sample(spam, PER_LANG["scam"], rng, seen) + sample(ham, PER_LANG["legit"], rng, seen)


def build_ko(rng: random.Random) -> list[dict]:
    with open(fetch("kor"), encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))
    seen: list[frozenset[str]] = []
    smishing = [
        {"id": f"ko-ksm-{i}", "row": i, "label": "scam", "text": r["content"]}
        for i, r in enumerate(rows)
        if r["label"] == "스미싱" and not KO_NOISE.search(r["content"])
    ]
    normal = [
        {"id": f"ko-ksm-{i}", "row": i, "label": "legit", "text": r["content"]}
        for i, r in enumerate(rows)
        if r["label"] == "정상" and KO_SMS_LIKE.search(r["content"])
    ]
    return sample(smishing, PER_LANG["scam"], rng, seen) + sample(normal, PER_LANG["legit"], rng, seen)


def usable_translation(en: str, es: str) -> bool:
    """Reject rows the MT model left in English, truncated, or degenerated into repetition."""
    if len(es) < 0.6 * len(en):
        return False
    if is_near_duplicate(shingles(dedup_key(es)), [shingles(dedup_key(en))]):
        return False
    words = re.findall(r"\w+", es.lower())
    trigrams = [" ".join(words[i : i + 3]) for i in range(len(words) - 2)]
    return not trigrams or max(trigrams.count(t) for t in set(trigrams)) < 3


def build_es(rng: random.Random, en_rows: set[str]) -> list[dict]:
    """Spanish machine translations of UCI rows not already used for English."""
    with open(fetch("mls"), encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    seen: list[frozenset[str]] = []
    used_en = [shingles(dedup_key(t)) for t in en_rows]
    fraud, other_spam, ham = [], [], []
    for r in rows:
        if not usable_translation(r["text"], r["text_es"]):
            continue
        if is_near_duplicate(shingles(dedup_key(r["text"])), used_en):
            continue
        rec = {"id": f"es-mls-{r['']}", "row": int(r[""]), "text": r["text_es"]}
        if r["labels"] == "spam":
            (fraud if is_fraud_en(r["text"]) else other_spam).append({**rec, "label": "scam"})
        elif r["labels"] == "ham":
            ham.append({**rec, "label": "legit"})
    # The fraud-intent pool left after excluding English picks is slightly
    # smaller than 60; the remainder comes from the other spam rows.
    return sample(fraud, PER_LANG["scam"], rng, seen, fallback=other_spam) + sample(ham, PER_LANG["legit"], rng, seen)


def main() -> None:
    rng = random.Random(SEED)
    uci = load_uci()
    en = build_en(rng, uci)
    en_source_texts = {t for n, _, t in uci if f"en-uci-L{n}" in {r["id"] for r in en}}
    parts = {"en": ("uci", en), "ko": ("kor", build_ko(rng)), "es": ("mls", build_es(rng, en_source_texts))}

    corpus = []
    for lang, (key, records) in parts.items():
        rng.shuffle(records)  # interleave labels so batch order does not reveal them
        src = SOURCES[key]
        for rec in records:
            corpus.append(
                {
                    "id": rec["id"],
                    "lang": lang,
                    "source": src["name"],
                    "license": src["license"],
                    "label": rec["label"],
                    "text": rec["text"],
                    "_row": rec["row"],
                    "_redistributable": src["redistributable"],
                }
            )

    with open(HERE / "corpus.jsonl", "w", encoding="utf-8") as f:
        for rec in corpus:
            public = {k: v for k, v in rec.items() if not k.startswith("_")}
            f.write(json.dumps(public, ensure_ascii=False) + "\n")

    with open(HERE / "corpus_ids.jsonl", "w", encoding="utf-8") as f:
        for rec in corpus:
            f.write(
                json.dumps(
                    {
                        "id": rec["id"],
                        "lang": rec["lang"],
                        "source": rec["source"],
                        "license": rec["license"],
                        "label": rec["label"],
                        "source_row": rec["_row"],
                        "text_sha256": hashlib.sha256(rec["text"].encode("utf-8")).hexdigest(),
                        "text": rec["text"] if rec["_redistributable"] else None,
                    },
                    ensure_ascii=False,
                )
                + "\n"
            )

    BATCHES.mkdir(exist_ok=True)
    for old in BATCHES.glob("*.json"):
        old.unlink()
    batch_files = {}
    for lang in parts:
        recs = [r for r in corpus if r["lang"] == lang]
        for b in range(0, len(recs), BATCH_SIZE):
            name = f"{lang}_{b // BATCH_SIZE + 1:02d}.json"
            items = [{"id": r["id"], "lang": r["lang"], "text": r["text"]} for r in recs[b : b + BATCH_SIZE]]
            (BATCHES / name).write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            batch_files[f"batches/{name}"] = len(items)

    counts: dict[str, dict[str, int]] = {}
    for rec in corpus:
        counts.setdefault(rec["lang"], {"scam": 0, "legit": 0})[rec["label"]] += 1
    stats = {
        "seed": SEED,
        "max_chars": MAX_CHARS,
        "counts": counts,
        "total": len(corpus),
        "truncated": sum(1 for r in corpus if len(r["text"]) == MAX_CHARS),
        "masked": {
            ph: sum(r["text"].count(ph) for r in corpus) for ph in sorted({p for _, p in MASKS})
        },
        "batches": batch_files,
        "sources": {
            k: {kk: v[kk] for kk in ("name", "url", "sha256", "license", "redistributable")}
            for k, v in SOURCES.items()
        },
    }
    (HERE / "corpus_stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"counts": counts, "batches": batch_files, "masked": stats["masked"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
