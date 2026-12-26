#!/usr/bin/env bash
# Runs the PetTrail re-ID benchmark on dog and cat identity datasets with five models.
# Needs: Python 3.10+, internet access to GitHub, Hugging Face and Kaggle, ~5 GB free disk.
# Usage:  bash spikes/reid_benchmark/run_all.sh          (full run)
#         LIMIT=50 bash spikes/reid_benchmark/run_all.sh (quick smoke test, 50 animals per dataset)
set -euo pipefail
cd "$(dirname "$0")"

MODELS="${MODELS:-resnet50 clip dinov2-small dinov2-base avito-dinov2-small}"
LIMIT_ARG=()
[ -n "${LIMIT:-}" ] && LIMIT_ARG=(--limit "$LIMIT")

if [ ! -d .venv ]; then python3 -m venv .venv; fi
# shellcheck disable=SC1091
source .venv/bin/activate
pip install -q --upgrade pip
pip install -q torch torchvision open_clip_torch timm transformers kagglehub pillow numpy

mkdir -p data weights results

# 1) Dogs: DogFaceNet aligned faces (CC BY 4.0), from GitHub releases
if [ ! -d data/after_4_bis ]; then
  echo "Downloading DogFaceNet ..."
  curl -L -o data/dfn.zip https://github.com/GuillaumeMougeot/DogFaceNet/releases/download/dataset/DogFaceNet_Dataset_224_1.zip
  unzip -q data/dfn.zip -d data && rm data/dfn.zip
fi

# 2) Cats: two public Kaggle datasets, via kagglehub (check each dataset's licence on Kaggle)
python - <<'PY'
import os, kagglehub
targets = {
    "cat-individuals": "timost1234/cat-individuals",
    "hellostreetcat": "tobiastrein/heellostreetcat-individuals",
}
for name, slug in targets.items():
    link = os.path.join("data", name)
    if os.path.exists(link):
        continue
    try:
        path = kagglehub.dataset_download(slug)
        os.symlink(path, link)
        print(f"{name}: {path}")
    except Exception as e:  # private, renamed, or needs a Kaggle login
        print(f"SKIP {name} ({slug}): {e}\n  If it needs a login: put your Kaggle API token in ~/.kaggle/kaggle.json and re-run.")
PY

run() {  # dataset-name data-path
  if [ -e "$2" ]; then
    echo "=== $1 ==="
    python reid_benchmark.py --data "$2" --weights-dir weights --models $MODELS ${LIMIT_ARG[@]+"${LIMIT_ARG[@]}"} \
      --out "results/$1.json" 2>&1 | grep -vE "Warning|warn\(" || echo "FAILED on $1 (see output above)"
  fi
}
run dogfacenet data/after_4_bis
run cat-individuals data/cat-individuals
run hellostreetcat data/hellostreetcat

python summarize.py results > results/SUMMARY.md
cat results/SUMMARY.md
echo
echo "Done. Results: spikes/reid_benchmark/results/  (commit SUMMARY.md only; the per-dataset .json files stay local, see README.md)"
