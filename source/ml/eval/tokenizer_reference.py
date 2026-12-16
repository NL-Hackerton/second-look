"""Write reference token ids from the Python `tokenizers` library for the shipped tokenizer.

check_transformersjs.mjs re-tokenizes the same texts with transformers.js and requires
identical ids, so the browser sees exactly the inputs that were evaluated in Python.
Only texts with licenses that allow redistribution are included (UCI CC BY 4.0,
ealvaradob Apache-2.0, project synthetic data).
"""

import argparse
import json
import random
from pathlib import Path

from tokenizers import Tokenizer

ML = Path(__file__).resolve().parent.parent
PICK = {"eval_uci_test": 150, "eval_en_phish_texts": 50, "eval_en_synthetic": 100, "eval_ko_synthetic": 138,
        "eval_es_synthetic": 124}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--shipped", required=True)
    ap.add_argument("--max-len", type=int, default=128)
    ap.add_argument("--prefix", default="")
    args = ap.parse_args()
    tok = Tokenizer.from_file(str(Path(args.shipped) / "tokenizer.json"))
    tok.no_truncation()
    tok.no_padding()
    rng = random.Random(3)
    texts = []
    for name, n in PICK.items():
        rows = [json.loads(line)["text"] for line in (ML / "data" / "processed" / f"{name}.jsonl").read_text(
            encoding="utf-8").splitlines()]
        texts += rng.sample(rows, min(n, len(rows)))
    # transformers.js truncation slices the post-processed ids (see eval/evaluate.py).
    ref = [{"text": args.prefix + t, "ids": tok.encode(args.prefix + t).ids[:args.max_len]} for t in texts]
    out = ML / "results" / "tokenizer_reference.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(ref, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"wrote {len(ref)} references to {out}")


if __name__ == "__main__":
    main()
