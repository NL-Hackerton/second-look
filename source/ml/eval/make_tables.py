"""Render ml/results/metrics.json as Markdown tables (ml/results/tables.md)."""

import json
from pathlib import Path

ML = Path(__file__).resolve().parent.parent
NAMES = {"full_fp32": "Full vocab, fp32 (PyTorch)", "trimmed_fp32": "Trimmed vocab, fp32 ONNX",
         "shipped_int8": "Shipped 8-bit ONNX, native onnxruntime",
         "shipped_int8_wasm": "Shipped 8-bit ONNX, onnxruntime-web WASM (browser runtime)",
         "baseline": "Baseline: Horizon-Labs base, int8 ONNX"}


def ci(m, key, pct=False):
    v = m.get(key)
    if not v:
        return "n/a"
    f = (lambda x: f"{100 * x:.1f}") if pct else (lambda x: f"{x:.3f}")
    return f"{f(v['value'])} [{f(v['ci95'][0])}, {f(v['ci95'][1])}]"


def main() -> None:
    res = json.loads((ML / "results" / "metrics.json").read_text())
    models = [m for m in NAMES if m in res["models"]]
    sets = list(res["eval_sets"])
    out = []

    head = "shipped_int8_wasm" if "shipped_int8_wasm" in res["models"] else "shipped_int8"
    ship = res["models"][head]
    out.append(f"### {NAMES[head]}, operating threshold {ship['threshold']:.2f}\n")
    out.append("| Eval set | n (scam / legit) | ROC-AUC | F1 @ 0.5 | FPR % @ 0.5 | Recall % @ 0.5 "
               f"| F1 @ {ship['threshold']:.2f} | FPR % @ {ship['threshold']:.2f} | Recall % @ {ship['threshold']:.2f} |")
    out.append("|---|---|---|---|---|---|---|---|---|")
    for s in sets:
        m = ship["sets"][s]
        out.append(f"| `{s}` | {m['n_scam']} / {m['n_legit']} | {ci(m, 'auc')} | {ci(m, 'f1_at_0.5')} "
                   f"| {ci(m, 'fpr_at_0.5', True)} | {ci(m, 'recall_at_0.5', True)} | {ci(m, 'f1_at_threshold')} "
                   f"| {ci(m, 'fpr_at_threshold', True)} | {ci(m, 'recall_at_threshold', True)} |")
    out.append("\nBrackets: bootstrap 95% confidence interval (1,000 stratified resamples). "
               "FPR = share of legit messages flagged; recall = share of scam messages flagged.\n")

    out.append("### ROC-AUC by model\n")
    out.append("| Eval set | " + " | ".join(NAMES[m] for m in models) + " |")
    out.append("|---|" + "---|" * len(models))
    for s in sets:
        out.append(f"| `{s}` | " + " | ".join(ci(res["models"][m]["sets"][s], "auc") for m in models) + " |")

    out.append("\n### F1 and false-positive rate at each model's validation-chosen threshold\n")
    out.append("| Eval set | " + " | ".join(f"{NAMES[m]} (t={res['models'][m]['threshold']:.2f}) F1 / FPR % / recall %"
                                           for m in models) + " |")
    out.append("|---|" + "---|" * len(models))
    for s in sets:
        cells = []
        for m in models:
            x = res["models"][m]["sets"][s]
            f1 = x.get("f1_at_threshold")
            fpr = x.get("fpr_at_threshold")
            rec = x.get("recall_at_threshold")
            cells.append(" / ".join([f"{f1['value']:.3f}" if f1 else "n/a",
                                     f"{100 * fpr['value']:.1f}" if fpr else "n/a",
                                     f"{100 * rec['value']:.1f}" if rec else "n/a"]))
        out.append(f"| `{s}` | " + " | ".join(cells) + " |")

    out.append("\n### F1 and false-positive rate at threshold 0.5\n")
    out.append("| Eval set | " + " | ".join(f"{NAMES[m]} F1 / FPR % / recall %" for m in models) + " |")
    out.append("|---|" + "---|" * len(models))
    for s in sets:
        cells = []
        for m in models:
            x = res["models"][m]["sets"][s]
            f1, fpr, rec = x.get("f1_at_0.5"), x.get("fpr_at_0.5"), x.get("recall_at_0.5")
            cells.append(" / ".join([f"{f1['value']:.3f}" if f1 else "n/a",
                                     f"{100 * fpr['value']:.1f}" if fpr else "n/a",
                                     f"{100 * rec['value']:.1f}" if rec else "n/a"]))
        out.append(f"| `{s}` | " + " | ".join(cells) + " |")

    out.append("\n### Size and CPU latency (batch size 1, onnxruntime "
               f"{res['host']['onnxruntime']}, {res['host']['processor']})\n")
    out.append("| Model | ONNX file | Latency median / p95 ms, 1 thread | Latency median / p95 ms, 4 threads |")
    out.append("|---|---|---|---|")
    ship_bytes = res["shipped_files_bytes"]["onnx/model_quantized.onnx"]
    for m, size in (("shipped_int8", ship_bytes), ("baseline", res.get("baseline_onnx_bytes"))):
        if m not in res["models"]:
            continue
        lat = {x["threads"]: x for x in res["models"][m]["latency_cpu"]}
        out.append(f"| {NAMES[m]} | {size / 1e6:.1f} MB | {lat[1]['median_ms']} / {lat[1]['p95_ms']} "
                   f"| {lat[4]['median_ms']} / {lat[4]['p95_ms']} |")
    if "shipped_int8_wasm" in res["models"]:
        w = res["models"]["shipped_int8_wasm"]
        out.append(f"\nBrowser runtime: {w['runtime']} on {w['cpu']}, including tokenization: median "
                   f"{w['latency_wasm']['median_ms']} ms, p95 {w['latency_wasm']['p95_ms']} ms per message "
                   f"over {w['latency_wasm']['messages']} messages.")
    total = sum(res["shipped_files_bytes"].values())
    out.append(f"\nShipped folder total: {total / 1e6:.1f} MB.\n")
    (ML / "results" / "tables.md").write_text("\n".join(out) + "\n")
    print("\n".join(out))


if __name__ == "__main__":
    main()
