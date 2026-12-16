"""Compare dynamic-quantization settings by fidelity to the fp32 ONNX model.

Selection uses no labels and no eval set: the score is the deviation of P(scam) from the
fp32 model on the validation texts. The eval sets are only touched afterwards, by evaluate.py.
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from onnxruntime.quantization import QuantType, quantize_dynamic

sys.path.insert(0, str(Path(__file__).resolve().parent))
from evaluate import OnnxScorer, load  # noqa: E402

CONFIGS = {
    "matmul_gather_int8": dict(op_types_to_quantize=["MatMul", "Gather"]),
    "matmul_gather_int8_per_channel": dict(op_types_to_quantize=["MatMul", "Gather"], per_channel=True),
    "matmul_uint8_gather_uint8": dict(op_types_to_quantize=["MatMul", "Gather"], weight_type=QuantType.QUInt8),
    "matmul_int8_only": dict(op_types_to_quantize=["MatMul"]),
    "matmul_int8_per_channel_only": dict(op_types_to_quantize=["MatMul"], per_channel=True),
    "matmul_gather_uint8_per_channel": dict(op_types_to_quantize=["MatMul", "Gather"], per_channel=True,
                                            weight_type=QuantType.QUInt8),
    "matmul_gather_int8_per_channel_reduce_range": dict(op_types_to_quantize=["MatMul", "Gather"], per_channel=True,
                                                        reduce_range=True),
}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--fp32", required=True)
    ap.add_argument("--tokenizer", required=True)
    ap.add_argument("--work", required=True)
    ap.add_argument("--prefix", default="")
    args = ap.parse_args()
    work = Path(args.work)
    work.mkdir(parents=True, exist_ok=True)
    texts = [r["text"] for r in load("val")]
    ref = OnnxScorer(Path(args.fp32), Path(args.tokenizer), lambda p: p[:, 1], args.prefix).score(texts)
    report = {}
    for name, kw in CONFIGS.items():
        out = work / f"{name}.onnx"
        params = {"weight_type": QuantType.QInt8, **kw}
        quantize_dynamic(args.fp32, str(out), **params)
        s = OnnxScorer(out, Path(args.tokenizer), lambda p: p[:, 1], args.prefix).score(texts)
        d = np.abs(s - ref)
        report[name] = {"mb": round(out.stat().st_size / 1e6, 2), "mean_abs_dp": round(float(d.mean()), 5),
                        "p99_abs_dp": round(float(np.percentile(d, 99)), 4),
                        "decision_flips_at_0.5": int(((s >= 0.5) != (ref >= 0.5)).sum())}
        print(name, report[name], flush=True)
    (Path(__file__).resolve().parent.parent / "results" / "quant_sweep.json").write_text(
        json.dumps({"texts": len(texts), "configs": report}, indent=2) + "\n")


if __name__ == "__main__":
    main()
