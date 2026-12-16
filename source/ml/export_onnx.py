"""Export the trimmed classifier to ONNX and apply dynamic int8 quantization.

Output layout (transformers.js):
  <dst>/config.json, tokenizer.json, tokenizer_config.json, special_tokens_map.json
  <dst>/onnx/model_quantized.onnx   (8-bit weights for MatMul, per channel, and Gather; the shipped
                                    file; settings chosen with eval/quant_sweep.py and
                                    eval/wasm_parity.mjs)
The fp32 ONNX graph is written next to it as a build intermediate (<work>/model.onnx).
"""

import argparse
import json
import shutil
from pathlib import Path

import torch
from onnxruntime.quantization import QuantType, quantize_dynamic
from transformers import AutoModelForSequenceClassification

COPY = ("config.json", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json")
MAX_LEN = 128


class Wrapper(torch.nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, input_ids, attention_mask, token_type_ids):
        return self.model(input_ids=input_ids, attention_mask=attention_mask,
                          token_type_ids=token_type_ids).logits


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True, help="trimmed model directory")
    ap.add_argument("--dst", required=True, help="shipped model folder")
    ap.add_argument("--work", required=True, help="directory for the fp32 ONNX intermediate")
    args = ap.parse_args()
    src, dst, work = Path(args.src), Path(args.dst), Path(args.work)
    (dst / "onnx").mkdir(parents=True, exist_ok=True)
    work.mkdir(parents=True, exist_ok=True)

    model = AutoModelForSequenceClassification.from_pretrained(src, attn_implementation="eager").eval()
    ids = torch.tensor([[0, 100, 200, 300, 2], [0, 150, 250, 2, 1]])
    mask = (ids != 1).long()
    types = torch.zeros_like(ids)
    fp32 = work / "model.onnx"
    torch.onnx.export(
        Wrapper(model), (ids, mask, types), str(fp32),
        input_names=["input_ids", "attention_mask", "token_type_ids"], output_names=["logits"],
        dynamic_axes={"input_ids": {0: "batch_size", 1: "sequence_length"},
                      "attention_mask": {0: "batch_size", 1: "sequence_length"},
                      "token_type_ids": {0: "batch_size", 1: "sequence_length"},
                      "logits": {0: "batch_size"}},
        opset_version=17, dynamo=False)

    quantize_dynamic(str(fp32), str(dst / "onnx" / "model_quantized.onnx"), weight_type=QuantType.QUInt8,
                     op_types_to_quantize=["MatMul", "Gather"], per_channel=True)

    for name in COPY:
        shutil.copy(src / name, dst / name)
    cfg = json.loads((dst / "config.json").read_text())
    cfg["id2label"] = {"0": "legit", "1": "scam"}
    cfg["label2id"] = {"legit": 0, "scam": 1}
    (dst / "config.json").write_text(json.dumps(cfg, indent=2) + "\n")
    # The model was trained and evaluated on 128-token inputs; make transformers.js truncate the same way.
    tcfg = json.loads((dst / "tokenizer_config.json").read_text())
    tcfg["model_max_length"] = MAX_LEN
    (dst / "tokenizer_config.json").write_text(json.dumps(tcfg, indent=2) + "\n")
    for p in sorted(dst.rglob("*")):
        if p.is_file():
            print(f"{p.relative_to(dst)}\t{p.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
