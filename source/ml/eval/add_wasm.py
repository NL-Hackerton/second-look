"""Add browser-runtime (onnxruntime-web WASM) metrics for the shipped model to metrics.json.

Input: the JSON written by score_wasm.mjs. The threshold is chosen on the WASM validation
scores with the same rule as evaluate.py.
"""

import argparse
import json
from pathlib import Path

import numpy as np

from evaluate import EVAL_SETS, ML, choose_threshold, load, metrics


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--scores", required=True)
    ap.add_argument("--metrics", default=str(ML / "results" / "metrics.json"))
    args = ap.parse_args()
    wasm = json.loads(Path(args.scores).read_text())
    res = json.loads(Path(args.metrics).read_text())
    val = load("val")
    thr = choose_threshold(val, np.array(wasm["scores"]["val"]))
    rng = np.random.default_rng(7)
    entry = {"threshold": thr, "runtime": wasm["runtime"], "cpu": wasm["cpu"], "latency_wasm": wasm["latency"],
             "sets": {}}
    for name in EVAL_SETS:
        rows = load(f"eval_{name}")
        s = np.array(wasm["scores"][f"eval_{name}"])
        assert len(s) == len(rows), name
        entry["sets"][name] = metrics(np.array([r["label"] for r in rows]), s, thr, rng)
    models = res["models"]
    ordered = {k: models[k] for k in models if k != "baseline"}
    ordered["shipped_int8_wasm"] = entry
    if "baseline" in models:
        ordered["baseline"] = models["baseline"]
    res["models"] = ordered
    Path(args.metrics).write_text(json.dumps(res, indent=2) + "\n")
    print(json.dumps({k: v.get("auc") for k, v in entry["sets"].items()}, indent=1))


if __name__ == "__main__":
    main()
