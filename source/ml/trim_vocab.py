"""Trim the 250k-token XLM-R Unigram vocabulary of a fine-tuned e5-small classifier.

Kept ids = special tokens
         + every id produced by tokenizing the train, val and eval corpora
         + every vocabulary piece that is one character (optionally preceded by the
           word-boundary marker) from: Hangul syllables and jamo, Latin letters including
           accented forms, digits, common punctuation and symbols.

Unigram segmentation picks the highest-scoring path through the vocabulary. Removing
pieces that are not on the chosen path of a text cannot change that text's best path,
so tokenization of the corpora stays identical; this is verified token by token.
The embedding rows are copied unchanged (the embedding matrix was frozen in training).
"""

import argparse
import json
import unicodedata
from pathlib import Path

import numpy as np
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

ML = Path(__file__).resolve().parent
META = "\u2581"
PUNCT = set("!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~¡¿«»“”‘’…–—·•€£¥₩°%‰№※♡♥☎★☆→←↑↓▶▼▲◆■□○●◎")


def keep_char(ch: str) -> bool:
    cp = ord(ch)
    if 0xAC00 <= cp <= 0xD7A3 or 0x1100 <= cp <= 0x11FF or 0x3130 <= cp <= 0x318F:
        return True  # Hangul syllables, jamo, compatibility jamo
    if ch.isdigit() and cp < 0x80:
        return True
    if ch in PUNCT:
        return True
    if ch.isalpha() and cp < 0x250:
        return True  # Basic Latin, Latin-1 Supplement, Latin Extended-A/B letters
    return unicodedata.category(ch).startswith("Z")


def corpus_texts(prefix: str) -> dict[str, list[str]]:
    out = {}
    for path in sorted((ML / "data" / "processed").glob("*.jsonl")):
        out[path.stem] = [prefix + json.loads(line)["text"] for line in path.read_text(encoding="utf-8").splitlines()]
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="fine-tuned model directory")
    ap.add_argument("--dst", required=True)
    ap.add_argument("--prefix", default="")
    args = ap.parse_args()
    src, dst = Path(args.src), Path(args.dst)
    dst.mkdir(parents=True, exist_ok=True)

    tok = AutoTokenizer.from_pretrained(src)
    tj = json.loads((src / "tokenizer.json").read_text(encoding="utf-8"))
    vocab = tj["model"]["vocab"]
    corpora = corpus_texts(args.prefix)

    keep = {t["id"] for t in tj["added_tokens"]} | {tj["model"]["unk_id"]}
    orig_tokens = {}
    for name, texts in corpora.items():
        ids = tok(texts, add_special_tokens=False)["input_ids"]
        orig_tokens[name] = [tok.convert_ids_to_tokens(x) for x in ids]
        for x in ids:
            keep.update(x)
    from_corpora = len(keep)
    for i, (piece, _score) in enumerate(vocab):
        body = piece[1:] if piece.startswith(META) and len(piece) > 1 else piece
        if len(body) == 1 and keep_char(body):
            keep.add(i)
    kept = sorted(keep)
    remap = {old: new for new, old in enumerate(kept)}
    print(f"kept {len(kept)} of {len(vocab)} pieces ({from_corpora} from corpora + specials)")

    # tokenizer.json: vocab subset with original scores, ids re-indexed, everything else unchanged
    tj["model"]["vocab"] = [vocab[i] for i in kept]
    tj["model"]["unk_id"] = remap[tj["model"]["unk_id"]]
    for t in tj["added_tokens"]:
        t["id"] = remap[t["id"]]
    for spec in tj["post_processor"]["special_tokens"].values():
        spec["ids"] = [remap[i] for i in spec["ids"]]
    tj["truncation"] = None  # runtime settings saved by the last training call, not part of the tokenizer
    tj["padding"] = None
    (dst / "tokenizer.json").write_text(json.dumps(tj, ensure_ascii=False), encoding="utf-8")
    cfg = json.loads((src / "tokenizer_config.json").read_text(encoding="utf-8"))
    for transient in ("is_local", "local_files_only", "backend"):
        cfg.pop(transient, None)
    (dst / "tokenizer_config.json").write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")
    special = {k: cfg[k] for k in ("bos_token", "cls_token", "eos_token", "mask_token", "pad_token",
                                   "sep_token", "unk_token") if k in cfg}
    (dst / "special_tokens_map.json").write_text(json.dumps(special, indent=2) + "\n", encoding="utf-8")

    # model: re-indexed embedding rows
    model = AutoModelForSequenceClassification.from_pretrained(src)
    old = model.get_input_embeddings().weight.data
    emb = torch.nn.Embedding(len(kept), old.shape[1], padding_idx=remap[model.config.pad_token_id])
    emb.weight.data = old[torch.tensor(kept)].clone()
    model.set_input_embeddings(emb)
    model.config.vocab_size = len(kept)
    for key in ("pad_token_id", "bos_token_id", "eos_token_id"):
        value = getattr(model.config, key, None)
        if value is not None:
            setattr(model.config, key, remap[value])
    model.save_pretrained(dst)

    # verification: identical token strings on every corpus, identical logits on a sample
    new_tok = AutoTokenizer.from_pretrained(dst)
    report = {"kept_pieces": len(kept), "original_pieces": len(vocab), "corpora": {}}
    for name, texts in corpora.items():
        ids = new_tok(texts, add_special_tokens=False)["input_ids"]
        mismatches = sum(new_tok.convert_ids_to_tokens(x) != o for x, o in zip(ids, orig_tokens[name]))
        report["corpora"][name] = {"texts": len(texts), "token_mismatches": mismatches}
        assert mismatches == 0, f"{name}: {mismatches} tokenization mismatches"
    sample = [t for texts in corpora.values() for t in texts[:64]]
    full = AutoModelForSequenceClassification.from_pretrained(src).eval()
    small = AutoModelForSequenceClassification.from_pretrained(dst).eval()
    with torch.no_grad():
        a = full(**tok(sample, truncation=True, max_length=128, padding=True, return_tensors="pt")).logits
        b = small(**new_tok(sample, truncation=True, max_length=128, padding=True, return_tensors="pt")).logits
    report["logit_max_abs_diff_on_sample"] = float((a - b).abs().max())
    report["sample_size"] = len(sample)
    print(json.dumps(report, indent=1))
    (dst / "trim_report.json").write_text(json.dumps(report, indent=2) + "\n")
    np.testing.assert_allclose(a.numpy(), b.numpy(), atol=1e-4)


if __name__ == "__main__":
    main()
