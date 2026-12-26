#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
# Linked worktrees share the ignored model in the primary checkout.
model=spikes/lambda_embed/model/onnx/model_int8_safe.onnx
if [ -z "${MODEL_PATH:-}" ] && [ ! -f "$model" ] && common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null); then
    export MODEL_PATH="$(dirname "$common")/$model"
fi
exec services/embed/.venv/bin/python -m uvicorn services.embed.handlers:app --host 127.0.0.1 --port 8100
