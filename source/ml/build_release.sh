#!/bin/sh
# Trim, export, quantize and evaluate the selected training run on the remote CPU host.
# Usage: sh ml/build_release.sh <run name under ml/artifacts> [prefix]
set -e
cd "$(dirname "$0")/.."
export HF_HOME="$PWD/hf"
PY=.venv/bin/python
RUN="$1"
PREFIX="${2:-}"
A=ml/artifacts
SHIP="$A/release/second-look-classifier"

rm -rf "$A/trimmed" "$A/onnx_fp32" "$A/release" "$A/quant_sweep"
$PY ml/trim_vocab.py --src "$A/$RUN/best" --dst "$A/trimmed" --prefix "$PREFIX"
$PY ml/export_onnx.py --src "$A/trimmed" --dst "$SHIP" --work "$A/onnx_fp32"
$PY ml/eval/quant_sweep.py --fp32 "$A/onnx_fp32/model.onnx" --tokenizer "$SHIP/tokenizer.json" \
  --work "$A/quant_sweep" --prefix "$PREFIX"
$PY ml/eval/tokenizer_reference.py --shipped "$SHIP" --prefix "$PREFIX"
cp "$A/trimmed/trim_report.json" ml/results/trim_report.json
cp "$A/$RUN/train_log.json" ml/results/train_log.json
$PY ml/eval/evaluate.py --full "$A/$RUN/best" --trimmed-onnx "$A/onnx_fp32/model.onnx" --shipped "$SHIP" \
  --baseline baseline --prefix "$PREFIX"
$PY ml/eval/make_tables.py
echo RELEASE_DONE
