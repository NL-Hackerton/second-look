#!/bin/sh
# Final sweep on the remote CPU host (learning rate fixed at 5e-5 by an earlier comparison
# with 1e-4); tests whether the e5 "query: " prefix helps validation AUC.
set -e
cd "$(dirname "$0")/.."
export HF_HOME="$PWD/hf"
PY=.venv/bin/python
$PY ml/data/prepare.py
$PY ml/train.py --lr 5e-5 --en-cap 4000 --out run_lr5e-5
$PY ml/train.py --lr 5e-5 --en-cap 4000 --prefix "query: " --out run_lr5e-5_query
echo SWEEP_DONE
