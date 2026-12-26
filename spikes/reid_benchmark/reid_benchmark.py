#!/usr/bin/env python3
"""PetTrail re-ID spike: can off-the-shelf image embeddings re-identify individual pets?

Protocol (closed-set retrieval, mirrors "sighting photo vs lost-pet profiles"):
  - Each identity folder = one pet. Images sorted by filename; with a fixed seed,
    ONE image per pet is held out as the "sighting" (query); the rest form the
    pet's "profile" (gallery). Every pet's profile is in the gallery at once.
  - For each query, rank gallery images by cosine similarity; a pet's score is its
    best-matching image (max-pooling per identity).
  - Metrics: top-1 / top-5 identity accuracy (is the right pet ranked 1st / in the
    top 5 candidates shown to an owner) and mAP over gallery images.
  - Random baseline: top-k = k / number_of_identities.

Usage:
  python reid_benchmark.py --data DIR --weights-dir DIR [--models clip resnet50] [--limit N]
DIR layout: DIR/<identity_id>/<image>.jpg
"""
import argparse, json, os, random, time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

SEED = 1234


def load_split(data_dir, limit=None):
    ids = sorted([d for d in Path(data_dir).iterdir() if d.is_dir()], key=lambda p: p.name)
    rng = random.Random(SEED)
    ids = [d for d in ids if len(list(d.glob("*.jpg"))) >= 2]
    if limit:
        ids = sorted(rng.sample(ids, limit), key=lambda p: p.name)
    queries, gallery = [], []
    for d in ids:
        imgs = sorted(d.glob("*.jpg"))
        q = rng.randrange(len(imgs))
        for i, p in enumerate(imgs):
            (queries if i == q else gallery).append((str(p), d.name))
    return queries, gallery, len(ids)


def build_model(name, weights_dir):
    if name == "clip":
        import open_clip
        model, _, preprocess = open_clip.create_model_and_transforms(
            "ViT-B-32-quickgelu",
            pretrained=os.path.join(weights_dir, "vit_b_32-quickgelu-laion400m_e32-46683a32.pt"))
        encode = model.encode_image
    elif name == "resnet50":
        import timm
        model = timm.create_model("resnet50", pretrained=False, num_classes=0)
        sd = torch.load(os.path.join(weights_dir, "resnet50_a1_0-14fe96d1.pth"), map_location="cpu")
        sd = {k: v for k, v in sd.items() if not k.startswith("fc.")}
        missing, _ = model.load_state_dict(sd, strict=False)
        assert not missing, f"missing weights: {missing}"
        cfg = timm.data.resolve_data_config({}, model=model)
        preprocess = timm.data.create_transform(**cfg)
        encode = model
    else:
        raise ValueError(name)
    model.eval()
    return encode, preprocess


@torch.no_grad()
def embed(encode, preprocess, items, bs=64):
    out, t0 = [], time.time()
    for i in range(0, len(items), bs):
        x = torch.stack([preprocess(Image.open(p).convert("RGB")) for p, _ in items[i:i + bs]])
        e = encode(x).float()
        out.append(torch.nn.functional.normalize(e, dim=-1))
    return torch.cat(out).numpy(), (time.time() - t0) / len(items)


def evaluate(qe, ql, ge, gl):
    sims = qe @ ge.T
    gl = np.array(gl)
    labels = sorted(set(gl))
    lab_idx = {l: i for i, l in enumerate(labels)}
    gidx = np.array([lab_idx[l] for l in gl])
    top1 = top5 = 0
    aps = []
    for i, q in enumerate(ql):
        s = sims[i]
        per_id = np.full(len(labels), -np.inf)
        np.maximum.at(per_id, gidx, s)
        rank = np.argsort(-per_id)
        pos = int(np.where(rank == lab_idx[q])[0][0])
        top1 += pos < 1
        top5 += pos < 5
        order = np.argsort(-s)
        rel = (gl[order] == q).astype(float)
        hits = np.cumsum(rel)
        aps.append(float((hits / np.arange(1, len(rel) + 1))[rel == 1].mean()))
    n = len(ql)
    return {"top1": 100 * top1 / n, "top5": 100 * top5 / n, "mAP": 100 * float(np.mean(aps))}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--weights-dir", required=True)
    ap.add_argument("--models", nargs="+", default=["clip", "resnet50"])
    ap.add_argument("--limit", type=int, default=None, help="sample N identities")
    ap.add_argument("--out", default="results.json")
    a = ap.parse_args()
    torch.manual_seed(SEED)
    torch.set_num_threads(max(1, os.cpu_count() or 1))
    queries, gallery, n_ids = load_split(a.data, a.limit)
    res = {"identities": n_ids, "queries": len(queries), "gallery_images": len(gallery),
           "random_baseline": {"top1": 100 / n_ids, "top5": 500 / n_ids}, "models": {}}
    print(f"identities={n_ids} queries={len(queries)} gallery={len(gallery)}")
    for m in a.models:
        encode, pre = build_model(m, a.weights_dir)
        qe, tq = embed(encode, pre, queries)
        ge, tg = embed(encode, pre, gallery)
        r = evaluate(qe, [l for _, l in queries], ge, [l for _, l in gallery])
        r["cpu_sec_per_image"] = round((tq * len(queries) + tg * len(gallery)) / (len(queries) + len(gallery)), 4)
        r = {k: round(v, 2) if isinstance(v, float) else v for k, v in r.items()}
        res["models"][m] = r
        print(m, r)
    res["random_baseline"] = {k: round(v, 2) for k, v in res["random_baseline"].items()}
    Path(a.out).write_text(json.dumps(res, indent=2))
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
