"""Fine-tune intfloat/multilingual-e5-small as a binary scam / legit classifier.

The input embedding matrix is frozen: it keeps memory low, and it makes the later
vocabulary trimming exact (kept rows are copied unchanged from the base model).
Model selection uses the macro-average ROC-AUC over the validation sources.
"""

import argparse
import json
import math
import random
import time
from pathlib import Path

import numpy as np
import torch
from sklearn.metrics import roc_auc_score
from torch.utils.data import DataLoader
from transformers import AutoModelForSequenceClassification, AutoTokenizer, get_linear_schedule_with_warmup

ML = Path(__file__).resolve().parent
BASE = "intfloat/multilingual-e5-small"
ID2LABEL = {0: "legit", 1: "scam"}


def load(name: str) -> list[dict]:
    path = ML / "data" / "processed" / f"{name}.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


def batches(rows, tok, prefix, max_len, batch_size, shuffle, rng):
    """Length-bucketed batches: rows are sorted by length inside shuffled pools of 50 batches,
    so short SMS are not padded to the length of long emails; batch order is then shuffled."""
    order = list(range(len(rows)))
    if shuffle:
        rng.shuffle(order)
        pool = batch_size * 50
        order = [j for i in range(0, len(order), pool)
                 for j in sorted(order[i:i + pool], key=lambda k: len(rows[k]["text"]))]
    starts = list(range(0, len(order), batch_size))
    if shuffle:
        rng.shuffle(starts)
    for i in starts:
        chunk = [rows[j] for j in order[i:i + batch_size]]
        enc = tok([prefix + r["text"] for r in chunk], truncation=True, max_length=max_len,
                  padding=True, return_tensors="pt")
        enc["labels"] = torch.tensor([r["label"] for r in chunk])
        yield enc


@torch.no_grad()
def predict(model, tok, rows, prefix, max_len, batch_size=64) -> np.ndarray:
    model.eval()
    probs = []
    for enc in batches(rows, tok, prefix, max_len, batch_size, False, None):
        enc.pop("labels")
        logits = model(**enc).logits
        probs.append(torch.softmax(logits, -1)[:, 1].numpy())
    model.train()
    return np.concatenate(probs)


def val_report(model, tok, val, prefix, max_len) -> dict:
    p = predict(model, tok, val, prefix, max_len)
    out = {}
    for src in sorted({r["source"] for r in val}):
        idx = [i for i, r in enumerate(val) if r["source"] == src]
        y = [val[i]["label"] for i in idx]
        out[src] = float(roc_auc_score(y, p[idx]))
    out["macro_auc"] = float(np.mean(list(out.values())))
    y = np.array([r["label"] for r in val])
    out["val_loss"] = float(-np.mean(y * np.log(p + 1e-9) + (1 - y) * np.log(1 - p + 1e-9)))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--lr", type=float, default=5e-5)
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--batch", type=int, default=32)
    ap.add_argument("--max-len", type=int, default=128)
    ap.add_argument("--prefix", default="")
    ap.add_argument("--synthetic-repeat", type=int, default=4)
    ap.add_argument("--en-cap", type=int, default=0, help="cap on ealvaradob training rows (0 = all)")
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--seed", type=int, default=13)
    ap.add_argument("--no-save", action="store_true", help="sweep mode: log only, keep no checkpoint")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    torch.set_num_threads(args.threads)
    torch.manual_seed(args.seed)
    rng = random.Random(args.seed)
    out = ML / "artifacts" / args.out
    out.mkdir(parents=True, exist_ok=True)

    train, val = load("train"), load("val")
    if args.en_cap:
        ealv = [r for r in train if r["source"] == "ealvaradob_texts"]
        rng.shuffle(ealv)
        train = [r for r in train if r["source"] != "ealvaradob_texts"] + ealv[:args.en_cap]
    train = train + [r for r in train if r["source"].startswith("synthetic")] * (args.synthetic_repeat - 1)

    tok = AutoTokenizer.from_pretrained(BASE)
    model = AutoModelForSequenceClassification.from_pretrained(
        BASE, num_labels=2, id2label=ID2LABEL, label2id={v: k for k, v in ID2LABEL.items()})
    model.get_input_embeddings().weight.requires_grad_(False)
    params = [p for p in model.parameters() if p.requires_grad]
    opt = torch.optim.AdamW(params, lr=args.lr, weight_decay=0.01)
    steps = args.epochs * math.ceil(len(train) / args.batch)
    sched = get_linear_schedule_with_warmup(opt, int(0.06 * steps), steps)
    model.train()

    log = {"args": vars(args), "train_rows": len(train), "epochs": []}
    best = -1.0
    t0 = time.time()
    step = 0
    for epoch in range(1, args.epochs + 1):
        for enc in batches(train, tok, args.prefix, args.max_len, args.batch, True, rng):
            loss = model(**enc).loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            sched.step()
            opt.zero_grad()
            step += 1
            if step % 50 == 0:
                print(f"epoch {epoch} step {step}/{steps} loss {loss.item():.4f} {time.time() - t0:.0f}s", flush=True)
        rep = val_report(model, tok, val, args.prefix, args.max_len)
        rep["epoch"] = epoch
        rep["elapsed_s"] = round(time.time() - t0)
        log["epochs"].append(rep)
        print(json.dumps(rep), flush=True)
        if rep["macro_auc"] > best:
            best = rep["macro_auc"]
            log["best_epoch"] = epoch
            if not args.no_save:
                model.save_pretrained(out / "best")
                tok.save_pretrained(out / "best")
        (out / "train_log.json").write_text(json.dumps(log, indent=2) + "\n")


if __name__ == "__main__":
    main()
