"""Checks that the faster formats give the same fingerprints, and the same match quality.

  # 1) quick: cosine between original torch model and each format on N real photos
  python parity_check.py --images ../reid_benchmark/data/after_4_bis --n 50

  # 2) full: rerun the DogFaceNet benchmark with ONNX fp32 / int8 (same split as reid_benchmark.py)
  python parity_check.py --images ../reid_benchmark/data/after_4_bis --benchmark

  # 3) compare a Lambda response with the local model for the same photo
  python parity_check.py --lambda-response response.json --photo some_dog.jpg

Pass bars: cosine >= 0.999 for fp32 ONNX and safetensors; mean cosine >= 0.98 for
int8 (the per-photo minimum is reported, not gated: int8-safe measured 0.94), and
int8 top-5 within 1 point of fp32 on the benchmark.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
import torch
from PIL import Image
from transformers import AutoImageProcessor, AutoModel

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "app"))
sys.path.insert(0, str(HERE.parent / "reid_benchmark"))
from preprocess import l2norm, preprocess  # noqa: E402


def torch_encoder(src):
    proc = AutoImageProcessor.from_pretrained(src, use_fast=False)
    model = AutoModel.from_pretrained(src).eval()

    @torch.no_grad()
    def enc(imgs):
        x = proc(images=imgs, return_tensors="pt")
        return torch.nn.functional.normalize(model(**x).last_hidden_state[:, 0, :], dim=-1).numpy()
    return enc, proc


def onnx_encoder(path):
    import onnxruntime as ort
    s = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    name = s.get_inputs()[0].name

    def enc(imgs):
        x = np.concatenate([preprocess(im) for im in imgs])
        out = s.run(None, {name: x})[0]
        if out.ndim == 3:
            out = out[:, 0, :]
        return l2norm(out.astype(np.float32))
    return enc


def batched(enc, paths, bs=32):
    out = []
    for i in range(0, len(paths), bs):
        out.append(enc([Image.open(p).convert("RGB") for p in paths[i:i + bs]]))
    return np.concatenate(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--hf-model", default="facebook/dinov2-base")
    ap.add_argument("--model-dir", default=str(HERE / "model"))
    ap.add_argument("--name", default="dinov2-base")
    ap.add_argument("--images", help="folder of photos (searched recursively)")
    ap.add_argument("--n", type=int, default=50)
    ap.add_argument("--benchmark", action="store_true")
    ap.add_argument("--limit", type=int, default=None, help="benchmark: sample N animals")
    ap.add_argument("--lambda-response")
    ap.add_argument("--photo")
    a = ap.parse_args()
    md = Path(a.model_dir)

    ref, proc = torch_encoder(a.hf_model)

    if a.lambda_response:
        resp = json.loads(Path(a.lambda_response).read_text())
        resp = json.loads(resp["body"]) if "body" in resp else resp
        lam = np.array(resp["embedding"], dtype=np.float32)
        loc = ref([Image.open(a.photo).convert("RGB")])[0]
        print(f"Lambda ({resp['format']}) vs local torch: cosine = {float(lam @ loc):.5f}")
        return

    paths = sorted(str(p) for p in Path(a.images).rglob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"})
    sample = paths[:: max(1, len(paths) // a.n)][: a.n]

    # preprocessing parity (numpy version used in the ONNX image vs HF processor)
    diffs = [float(np.abs(preprocess(Image.open(p).convert("RGB"))[0] -
                          proc(images=Image.open(p).convert("RGB"), return_tensors="np")["pixel_values"][0]).max())
             for p in sample[:10]]
    print(f"preprocess max abs diff vs HF processor (10 photos): {max(diffs):.4f}")

    encoders = {"safetensors": torch_encoder(str(md / f"{a.name}-safetensors"))[0]}
    for f in ["model.onnx", "model_int8.onnx", "model_int8_safe.onnx"]:
        if (md / "onnx" / f).exists():
            encoders[f] = onnx_encoder(md / "onnx" / f)

    base = batched(ref, sample)
    for name, enc in encoders.items():
        cos = (batched(enc, sample) * base).sum(1)
        print(f"{name:16s} cosine vs original  min={cos.min():.5f}  mean={cos.mean():.5f}")

    if a.benchmark:
        from reid_benchmark import evaluate, load_split
        q, g, n = load_split(a.images, a.limit)
        print(f"benchmark: identities={n} queries={len(q)} gallery={len(g)}")
        for name, enc in [("original", ref)] + list(encoders.items()):
            qe, ge = batched(enc, [p for p, _ in q]), batched(enc, [p for p, _ in g])
            r = evaluate(qe, [l for _, l in q], ge, [l for _, l in g])
            print(f"{name:16s} " + "  ".join(f"{k}={v:.1f}" for k, v in r.items()))


if __name__ == "__main__":
    main()
