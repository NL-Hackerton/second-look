"""Evaluate the Second Look classifier variants and a public baseline on the eval sets.

Models
  full_fp32      fine-tuned e5-small, original 250k vocabulary, PyTorch fp32
  trimmed_fp32   trimmed vocabulary, ONNX fp32 (build intermediate)
  shipped_int8   trimmed vocabulary, ONNX dynamic int8 (the file the web app loads)
  baseline       Horizon-Labs/phishing-scam-detector-base, onnx/model_quantized.onnx,
                 score = P(fraud) + P(spam) = 1 - P(legitimate)

Every model sees the text truncated to 128 tokens (PyTorch: standard truncation as in
training; ONNX models: the transformers.js truncation used in the browser). The operating
threshold of each model is chosen on the validation split (max macro-F1 over the
validation sources) and then applied unchanged to the eval sets.
"""

import argparse
import json
import platform
import statistics
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from sklearn.metrics import f1_score, roc_auc_score
from tokenizers import Tokenizer

ML = Path(__file__).resolve().parent.parent
MAX_LEN = 128
BOOT = 1000
EVAL_SETS = {
    "uci_test": "English SMS, UCI held-out 20% (real)",
    "en_phish_texts": "English email/SMS, ealvaradob held-out 10% (real)",
    "ko_jm": "Korean SMS and short texts, jmjmjm3/kor-smishing-message, stratified sample (eval only)",
    "ko_dv": "Korean smishing lures, DimensionV/KR-MOB-SMISHING-v1 (synthetic third-party, positives only, eval only)",
    "es_mx": "Spanish (Mexico) SMS, SMS Spam Mexico (eval only)",
    "es_mt_uci": "Spanish machine translation of the UCI held-out split (eval only)",
    "en_synthetic": "English synthetic held-out templates (AI-generated)",
    "ko_synthetic": "Korean synthetic held-out templates (AI-generated)",
    "es_synthetic": "Spanish synthetic held-out templates (AI-generated)",
}


def load(name: str) -> list[dict]:
    path = ML / "data" / "processed" / f"{name}.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


class OnnxScorer:
    def __init__(self, model_path: Path, tokenizer_path: Path, scam_fn, prefix: str = "", threads: int = 8):
        so = ort.SessionOptions()
        so.intra_op_num_threads = threads
        self.model_path = str(model_path)
        self.session = ort.InferenceSession(self.model_path, so, providers=["CPUExecutionProvider"])
        self.inputs = {i.name for i in self.session.get_inputs()}
        self.tok = Tokenizer.from_file(str(tokenizer_path))
        self.tok.no_truncation()  # truncation and padding are applied in encode()
        self.tok.no_padding()
        self.scam_fn = scam_fn
        self.prefix = prefix

    def encode(self, texts):
        # transformers.js truncates by slicing the post-processed sequence (the final </s>
        # is dropped for long inputs); the ONNX models are scored with the same inputs.
        seqs = [e.ids[:MAX_LEN] for e in self.tok.encode_batch([self.prefix + t for t in texts])]
        width = max(len(x) for x in seqs)
        pad = self.tok.token_to_id("<pad>") or 0
        ids = np.full((len(seqs), width), pad, dtype=np.int64)
        mask = np.zeros((len(seqs), width), dtype=np.int64)
        for i, x in enumerate(seqs):
            ids[i, :len(x)] = x
            mask[i, :len(x)] = 1
        feed = {"input_ids": ids, "attention_mask": mask}
        if "token_type_ids" in self.inputs:
            feed["token_type_ids"] = np.zeros_like(ids)
        return {k: v for k, v in feed.items() if k in self.inputs}

    def logits(self, texts):
        return self.session.run(None, self.encode(texts))[0]

    def score(self, texts, batch=32):
        order = np.argsort([len(t) for t in texts])
        out = np.zeros(len(texts))
        for i in range(0, len(texts), batch):
            idx = order[i:i + batch]
            z = self.logits([texts[j] for j in idx])
            p = np.exp(z - z.max(-1, keepdims=True))
            p /= p.sum(-1, keepdims=True)
            out[idx] = self.scam_fn(p)
        return out


class TorchScorer:
    def __init__(self, model_dir: Path, prefix: str = "", threads: int = 8):
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer
        torch.set_num_threads(threads)
        self.torch = torch
        self.tok = AutoTokenizer.from_pretrained(model_dir)
        self.model = AutoModelForSequenceClassification.from_pretrained(model_dir).eval()
        self.prefix = prefix

    def score(self, texts, batch=32):
        order = np.argsort([len(t) for t in texts])
        out = np.zeros(len(texts))
        with self.torch.no_grad():
            for i in range(0, len(texts), batch):
                idx = order[i:i + batch]
                enc = self.tok([self.prefix + texts[j] for j in idx], truncation=True, max_length=MAX_LEN,
                               padding=True, return_tensors="pt")
                out[idx] = self.torch.softmax(self.model(**enc).logits, -1)[:, 1].numpy()
        return out


def choose_threshold(val_rows, scores) -> float:
    grid = np.round(np.arange(0.05, 0.96, 0.01), 2)
    sources = sorted({r["source"] for r in val_rows})
    y = np.array([r["label"] for r in val_rows])
    best_t, best_f = 0.5, -1.0
    for t in grid:
        f = np.mean([f1_score(y[m], scores[m] >= t, zero_division=0)
                     for s in sources for m in [np.array([r["source"] == s for r in val_rows])]])
        if f > best_f:
            best_t, best_f = float(t), float(f)
    return best_t


def point_metrics(y, s, t):
    pred = s >= t
    out = {"recall": float(pred[y == 1].mean()) if (y == 1).any() else None,
           "fpr": float(pred[y == 0].mean()) if (y == 0).any() else None}
    if (y == 1).any() and (y == 0).any():
        out["f1"] = float(f1_score(y, pred))
    return out


def metrics(y, s, t, rng):
    both = (y == 1).any() and (y == 0).any()
    res = {"n": int(len(y)), "n_scam": int(y.sum()), "n_legit": int((y == 0).sum()), "threshold": t}
    base = {"auc": float(roc_auc_score(y, s)) if both else None}
    for name, thr in (("at_0.5", 0.5), ("at_threshold", t)):
        for k, v in point_metrics(y, s, thr).items():
            base[f"{k}_{name}"] = v
    boots = {k: [] for k, v in base.items() if v is not None}
    pos, neg = np.where(y == 1)[0], np.where(y == 0)[0]
    for _ in range(BOOT):
        idx = np.concatenate([rng.choice(pos, len(pos)) if len(pos) else pos,
                              rng.choice(neg, len(neg)) if len(neg) else neg])
        yb, sb = y[idx], s[idx]
        vals = {"auc": float(roc_auc_score(yb, sb)) if both else None}
        for name, thr in (("at_0.5", 0.5), ("at_threshold", t)):
            for k, v in point_metrics(yb, sb, thr).items():
                vals[f"{k}_{name}"] = v
        for k in boots:
            boots[k].append(vals[k])
    for k, v in base.items():
        if v is None:
            res[k] = None
        else:
            lo, hi = np.percentile(boots[k], [2.5, 97.5])
            res[k] = {"value": round(v, 4), "ci95": [round(float(lo), 4), round(float(hi), 4)]}
    return res


def latency(scorer, texts, threads_label):
    times = []
    for t in texts[:10]:
        scorer.score([t], batch=1)
    for t in texts:
        t0 = time.perf_counter()
        scorer.score([t], batch=1)
        times.append((time.perf_counter() - t0) * 1000)
    times.sort()
    return {"threads": threads_label, "messages": len(texts), "median_ms": round(statistics.median(times), 2),
            "p95_ms": round(times[int(0.95 * len(times)) - 1], 2)}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--full", required=True, help="fine-tuned full-vocab model dir")
    ap.add_argument("--trimmed-onnx", required=True, help="fp32 ONNX of the trimmed model")
    ap.add_argument("--shipped", required=True, help="shipped model folder")
    ap.add_argument("--baseline", default="", help="baseline folder (onnx/model_quantized.onnx + tokenizer.json)")
    ap.add_argument("--prefix", default="")
    ap.add_argument("--threads", type=int, default=8)
    ap.add_argument("--out", default=str(ML / "results" / "metrics.json"))
    args = ap.parse_args()

    shipped = Path(args.shipped)
    scorers = {
        "full_fp32": lambda: TorchScorer(Path(args.full), args.prefix, args.threads),
        "trimmed_fp32": lambda: OnnxScorer(Path(args.trimmed_onnx), shipped / "tokenizer.json",
                                           lambda p: p[:, 1], args.prefix, args.threads),
        "shipped_int8": lambda: OnnxScorer(shipped / "onnx" / "model_quantized.onnx", shipped / "tokenizer.json",
                                           lambda p: p[:, 1], args.prefix, args.threads),
    }
    if args.baseline:
        b = Path(args.baseline)
        scorers["baseline"] = lambda: OnnxScorer(b / "onnx" / "model_quantized.onnx", b / "tokenizer.json",
                                                 lambda p: 1.0 - p[:, 0], "", args.threads)

    val = load("val")
    sets = {name: load(f"eval_{name}") for name in EVAL_SETS}
    rng = np.random.default_rng(7)
    lat_texts = [r["text"] for rows in sets.values() for r in rows]
    lat_texts = [lat_texts[i] for i in rng.choice(len(lat_texts), 200, replace=False)]

    result = {
        "max_len": MAX_LEN, "bootstrap_resamples": BOOT, "prefix": args.prefix,
        "host": {"machine": platform.machine(), "processor": platform.processor() or platform.machine(),
                 "onnxruntime": ort.__version__},
        "eval_sets": EVAL_SETS, "models": {},
    }
    for name, make in scorers.items():
        t0 = time.time()
        scorer = make()
        val_scores = scorer.score([r["text"] for r in val])
        thr = choose_threshold(val, val_scores)
        entry = {"threshold": thr, "sets": {}}
        for set_name, rows in sets.items():
            y = np.array([r["label"] for r in rows])
            s = scorer.score([r["text"] for r in rows])
            entry["sets"][set_name] = metrics(y, s, thr, rng)
            print(name, set_name, json.dumps({k: v for k, v in entry["sets"][set_name].items()
                                               if k in ("n", "auc", "f1_at_0.5", "fpr_at_0.5")}), flush=True)
        if isinstance(scorer, OnnxScorer) and name in ("shipped_int8", "baseline"):
            n = 200 if name == "shipped_int8" else 60
            entry["latency_cpu"] = []
            for threads in (1, 4):
                so = ort.SessionOptions()
                so.intra_op_num_threads = threads
                scorer.session = ort.InferenceSession(scorer.model_path, so,
                                                      providers=["CPUExecutionProvider"])
                entry["latency_cpu"].append(latency(scorer, lat_texts[:n], threads))
            print(name, entry["latency_cpu"], flush=True)
        entry["eval_seconds"] = round(time.time() - t0)
        result["models"][name] = entry
        Path(args.out).parent.mkdir(parents=True, exist_ok=True)
        Path(args.out).write_text(json.dumps(result, indent=2) + "\n")

    sizes = {}
    for p in sorted(shipped.rglob("*")):
        if p.is_file():
            sizes[str(p.relative_to(shipped))] = p.stat().st_size
    result["shipped_files_bytes"] = sizes
    if args.baseline:
        result["baseline_onnx_bytes"] = (Path(args.baseline) / "onnx" / "model_quantized.onnx").stat().st_size
    Path(args.out).write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
