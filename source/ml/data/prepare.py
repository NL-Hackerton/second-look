"""Download raw datasets and build train / val / eval splits for the Second Look classifier.

Raw files go to ml/data/raw/ and processed splits to ml/data/processed/ (both gitignored).
A small manifest with counts, licenses and checksums is written to ml/data/manifest.json.

Label convention: 1 = scam (spam, phishing, smishing, fraud), 0 = legit (ham).
"""

import csv
import hashlib
import io
import json
import random
import re
import unicodedata
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path

from huggingface_hub import hf_hub_download, snapshot_download

ML = Path(__file__).resolve().parent.parent
RAW = ML / "data" / "raw"
OUT = ML / "data" / "processed"
SEED = 42
MAX_CHARS = 512
KO_JM_SAMPLE = 4000

UCI_URL = "https://archive.ics.uci.edu/static/public/228/sms+spam+collection.zip"
ES_MX_URL = "https://www.kaggle.com/api/v1/datasets/download/aldoivan/sms-spam-mexico-dataset-en-espaol-mexicano"

SOURCES = {
    "uci_sms": {"license": "CC BY 4.0", "use": "train/val/test", "lang": "en",
                "url": "https://archive.ics.uci.edu/dataset/228/sms+spam+collection"},
    "ealvaradob_texts": {"license": "Apache-2.0", "use": "train/val/test", "lang": "en",
                         "url": "https://huggingface.co/datasets/ealvaradob/phishing-dataset (texts.json)"},
    "synthetic_en": {"license": "project-generated (MIT)", "use": "train/val/test", "lang": "en",
                     "url": "ml/data/synthetic_en.jsonl"},
    "synthetic_ko": {"license": "project-generated (MIT)", "use": "train/val/test", "lang": "ko",
                     "url": "ml/data/synthetic_ko.jsonl"},
    "synthetic_es": {"license": "project-generated (MIT)", "use": "train/val/test", "lang": "es",
                     "url": "ml/data/synthetic_es.jsonl"},
    "kor_smishing_jm": {"license": "CC BY-NC-SA 4.0", "use": "eval only", "lang": "ko",
                        "url": "https://huggingface.co/datasets/jmjmjm3/kor-smishing-message"},
    "kr_mob_smishing_dv": {"license": "CC BY-NC 4.0", "use": "eval only", "lang": "ko",
                           "url": "https://huggingface.co/datasets/DimensionV/KR-MOB-SMISHING-v1"},
    "sms_spam_mexico": {"license": "CC BY-SA 4.0", "use": "eval only", "lang": "es",
                        "url": "https://www.kaggle.com/datasets/aldoivan/sms-spam-mexico-dataset-en-espaol-mexicano"},
    "uci_sms_es_mt": {"license": "GPL (dataset card)", "use": "eval only", "lang": "es",
                      "url": "https://huggingface.co/datasets/dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset"},
}


def norm(text: str) -> str:
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text)).strip().lower()


def clean(text: str) -> str:
    text = unicodedata.normalize("NFC", text).replace("\r\n", "\n").strip()
    return text[:MAX_CHARS]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(url: str, dest: Path) -> Path:
    if not dest.exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(url, timeout=120) as r:
            dest.write_bytes(r.read())
    return dest


def stratified_split(rows: list[dict], fractions: list[float], rng: random.Random) -> list[list[dict]]:
    parts: list[list[dict]] = [[] for _ in fractions]
    for label in (0, 1):
        group = [r for r in rows if r["label"] == label]
        rng.shuffle(group)
        start = 0
        for i, frac in enumerate(fractions):
            end = len(group) if i == len(fractions) - 1 else start + round(frac * len(group))
            parts[i].extend(group[start:end])
            start = end
    for p in parts:
        rng.shuffle(p)
    return parts


def dedupe(rows: list[dict]) -> list[dict]:
    seen, out = set(), []
    for r in rows:
        key = norm(r["text"])
        if key and key not in seen:
            seen.add(key)
            out.append(r)
    return out


def row(source: str, lang: str, idx, text: str, label: int) -> dict:
    return {"id": f"{source}-{idx}", "source": source, "lang": lang, "text": clean(text), "label": int(label)}


def load_uci() -> list[dict]:
    z = fetch(UCI_URL, RAW / "sms_spam_collection.zip")
    with zipfile.ZipFile(z) as zf:
        lines = zf.read("SMSSpamCollection").decode("utf-8").splitlines()
    rows = []
    for i, line in enumerate(lines):
        tag, text = line.split("\t", 1)
        rows.append(row("uci_sms", "en", i, text, tag == "spam"))
    return dedupe(rows)


def load_ealvaradob() -> list[dict]:
    path = Path(hf_hub_download("ealvaradob/phishing-dataset", "texts.json", repo_type="dataset",
                                local_dir=RAW / "ealvaradob"))
    data = json.loads(path.read_text(encoding="utf-8"))
    rows = []
    for i, item in enumerate(data):
        text = str(item["text"]).strip()
        low = text.lower()
        if not text or "<html" in low or "<!doctype" in low or re.fullmatch(r"\S+", text):
            continue  # drop HTML pages and bare URLs / single tokens
        rows.append(row("ealvaradob_texts", "en", i, text, item["label"]))
    return dedupe(rows)


def load_synthetic(lang: str) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = {"train": [], "val": [], "test": []}
    for line in (ML / "data" / f"synthetic_{lang}.jsonl").read_text(encoding="utf-8").splitlines():
        r = json.loads(line)
        out[r["split"]].append({"id": r["id"], "source": f"synthetic_{lang}", "lang": lang,
                                "text": clean(r["text"]), "label": int(r["label"] == "scam")})
    return out


def load_jm(rng: random.Random) -> list[dict]:
    path = Path(hf_hub_download("jmjmjm3/kor-smishing-message", "smishing.csv", repo_type="dataset",
                                local_dir=RAW / "jm"))
    reader = csv.DictReader(io.StringIO(path.read_text(encoding="utf-8-sig")))
    rows = [row("kor_smishing_jm", "ko", i, r["content"], r["label"].strip() == "스미싱")
            for i, r in enumerate(reader) if r["content"].strip()]
    rows = dedupe(rows)
    frac = KO_JM_SAMPLE / len(rows)
    sample, _ = stratified_split(rows, [frac, 1 - frac], rng)
    return sample


def load_dv() -> list[dict]:
    root = Path(snapshot_download("DimensionV/KR-MOB-SMISHING-v1", repo_type="dataset",
                                  allow_patterns=["incidents/*.json", "README.md", "LICENSE.txt"],
                                  local_dir=RAW / "dv"))
    rows = []
    for path in sorted((root / "incidents").glob("*.json")):
        inc = json.loads(path.read_text(encoding="utf-8"))
        # case_type labels the incident outcome, not the message. Messages in malicious and
        # benign_lookalike incidents are lures; messages in benign incidents are ambiguous
        # (most are lookalike notices), so only the first two are used, as positives.
        if inc["case_type"] not in ("malicious", "benign_lookalike"):
            continue
        for j, msg in enumerate(inc["message_samples_used"]):
            text = re.sub(r"^\[TRAINING\]\s*", "", msg["text"])
            rows.append(row("kr_mob_smishing_dv", "ko", f"{inc['incident_id']}-{j}", text, 1))
    return dedupe(rows)


def load_es_mx() -> list[dict]:
    z = fetch(ES_MX_URL, RAW / "sms_spam_mexico.zip")
    with zipfile.ZipFile(z) as zf:
        text = zf.read("dataset.csv").decode("utf-8-sig")
    reader = csv.DictReader(io.StringIO(text))
    return dedupe([row("sms_spam_mexico", "es", i, r["texto"], r["etiqueta"].strip() == "spam")
                   for i, r in enumerate(reader)])


def load_es_mt(uci_test: list[dict]) -> list[dict]:
    path = Path(hf_hub_download("dbarbedillo/SMS_Spam_Multilingual_Collection_Dataset", "data-augmented.csv",
                                repo_type="dataset", local_dir=RAW / "es_mt"))
    reader = csv.DictReader(io.StringIO(path.read_text(encoding="utf-8")))
    test_keys = {norm(r["text"]): r for r in uci_test}
    rows, used = [], set()
    for i, r in enumerate(reader):
        key = norm(r["text"])
        if key in test_keys and key not in used and r.get("text_es", "").strip():
            used.add(key)
            rows.append(row("uci_sms_es_mt", "es", i, r["text_es"], test_keys[key]["label"]))
    return dedupe(rows)


def write(name: str, rows: list[dict]) -> None:
    with (OUT / f"{name}.jsonl").open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def counts(rows: list[dict]) -> dict:
    c = Counter((r["source"], r["label"]) for r in rows)
    out: dict[str, dict] = {}
    for (src, label), n in sorted(c.items()):
        out.setdefault(src, {"legit": 0, "scam": 0})["scam" if label else "legit"] = n
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    rng = random.Random(SEED)

    uci = load_uci()
    uci_pool, uci_test = stratified_split(uci, [0.8, 0.2], rng)
    uci_train, uci_val = stratified_split(uci_pool, [0.9, 0.1], rng)

    eval_sets = {
        "uci_test": uci_test,
        "ko_jm": load_jm(rng),
        "ko_dv": load_dv(),
        "es_mx": load_es_mx(),
    }
    eval_sets["es_mt_uci"] = load_es_mt(uci_test)

    # Remove from the training pool any text that also appears in an eval set.
    eval_keys = {norm(r["text"]) for rows in eval_sets.values() for r in rows}
    ealv = [r for r in load_ealvaradob() if norm(r["text"]) not in eval_keys]
    ealv_train, ealv_val, ealv_test = stratified_split(ealv, [0.8, 0.1, 0.1], rng)
    eval_sets["en_phish_texts"] = ealv_test

    langs = ("en", "ko", "es")
    syn = {lang: load_synthetic(lang) for lang in langs}
    for lang in langs:
        eval_sets[f"{lang}_synthetic"] = syn[lang]["test"]

    train = uci_train + ealv_train + [r for lang in langs for r in syn[lang]["train"]]
    val = uci_val + ealv_val + [r for lang in langs for r in syn[lang]["val"]]
    train = [r for r in train if norm(r["text"]) not in eval_keys]
    rng.shuffle(train)

    write("train", train)
    write("val", val)
    for name, rows in eval_sets.items():
        write(f"eval_{name}", rows)

    raw_files = sorted(p for p in RAW.rglob("*") if p.is_file() and ".cache" not in p.parts)
    manifest = {
        "seed": SEED,
        "max_chars": MAX_CHARS,
        "label_convention": {"0": "legit", "1": "scam"},
        "sources": SOURCES,
        "train": counts(train),
        "val": counts(val),
        "eval": {name: counts(rows) for name, rows in eval_sets.items()},
        "raw_sha256": {str(p.relative_to(RAW)): sha256(p) for p in raw_files},
        "processed_sha256": {p.name: sha256(p) for p in sorted(OUT.glob("*.jsonl"))},
    }
    (ML / "data" / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({k: manifest[k] for k in ("train", "val", "eval")}, indent=1))


if __name__ == "__main__":
    main()
