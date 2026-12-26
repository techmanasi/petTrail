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
  python reid_benchmark.py --data DIR [--weights-dir DIR] [--models resnet50 clip dinov2-small avito-dinov2-small] [--limit N]
DIR layout: DIR/<identity_id>/**/<image>.(jpg|png|webp); single wrapper folders are skipped.
"""
import argparse, json, os, random, time
from pathlib import Path

import numpy as np
import torch
from PIL import Image

SEED = 1234


IMG_EXT = {".jpg", ".jpeg", ".png", ".webp"}


def _images(d):
    return sorted(p for p in d.rglob("*") if p.suffix.lower() in IMG_EXT and p.is_file())


def resolve_root(data_dir):
    """Descend through wrapper folders (a folder holding a single folder and no images)."""
    root = Path(data_dir)
    while True:
        subs = [d for d in root.iterdir() if d.is_dir() and not d.name.startswith(".")]
        files = [p for p in root.iterdir() if p.is_file() and p.suffix.lower() in IMG_EXT]
        if len(subs) == 1 and not files:
            root = subs[0]
        else:
            return root


def load_split(data_dir, limit=None):
    """Each immediate subfolder of the (unwrapped) root is one animal; its images are
    collected recursively, so e.g. <cat>/front/*.jpg and <cat>/top/*.jpg are one cat."""
    root = resolve_root(data_dir)
    ids = sorted([d for d in root.iterdir() if d.is_dir() and not d.name.startswith(".")], key=lambda p: p.name)
    rng = random.Random(SEED)
    imgs_by_id = {d: _images(d) for d in ids}
    ids = [d for d in ids if len(imgs_by_id[d]) >= 2]
    if not ids:
        raise SystemExit(f"No identity folders with >=2 images under {root}. Expected one folder per animal.")
    if limit:
        ids = sorted(rng.sample(ids, min(limit, len(ids))), key=lambda p: p.name)
    queries, gallery = [], []
    for d in ids:
        imgs = imgs_by_id[d]
        q = rng.randrange(len(imgs))
        for i, p in enumerate(imgs):
            (queries if i == q else gallery).append((str(p), d.name))
    return queries, gallery, len(ids)


HF_MODELS = {
    "dinov2-small": "facebook/dinov2-small",
    "dinov2-base": "facebook/dinov2-base",
    "avito-dinov2-small": "AvitoTech/DINO-v2-small-for-animal-identification",
}
WEIGHT_URLS = {
    "vit_b_32-quickgelu-laion400m_e32-46683a32.pt":
        "https://github.com/mlfoundations/open_clip/releases/download/v0.2-weights/vit_b_32-quickgelu-laion400m_e32-46683a32.pt",
    "resnet50_a1_0-14fe96d1.pth":
        "https://github.com/rwightman/pytorch-image-models/releases/download/v0.1-rsb-weights/resnet50_a1_0-14fe96d1.pth",
}


def pick_device():
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def weight_file(weights_dir, name):
    path = Path(weights_dir) / name
    if not path.exists():
        import urllib.request
        path.parent.mkdir(parents=True, exist_ok=True)
        print(f"downloading {name} ...")
        urllib.request.urlretrieve(WEIGHT_URLS[name], path)
    return str(path)


def build_model(name, weights_dir, device):
    """Returns encode(list_of_PIL_images) -> L2-normalised float tensor on CPU."""
    if name == "clip":
        import open_clip
        model, _, preprocess = open_clip.create_model_and_transforms(
            "ViT-B-32-quickgelu",
            pretrained=weight_file(weights_dir, "vit_b_32-quickgelu-laion400m_e32-46683a32.pt"))
        model = model.eval().to(device)
        fwd = lambda x: model.encode_image(x)
    elif name == "resnet50":
        import timm
        model = timm.create_model("resnet50", pretrained=False, num_classes=0)
        sd = torch.load(weight_file(weights_dir, "resnet50_a1_0-14fe96d1.pth"), map_location="cpu")
        sd = {k: v for k, v in sd.items() if not k.startswith("fc.")}
        missing, _ = model.load_state_dict(sd, strict=False)
        assert not missing, f"missing weights: {missing}"
        cfg = timm.data.resolve_data_config({}, model=model)
        preprocess = timm.data.create_transform(**cfg)
        model = model.eval().to(device)
        fwd = lambda x: model(x)
    elif name in HF_MODELS:
        from transformers import AutoImageProcessor, AutoModel
        processor = AutoImageProcessor.from_pretrained(HF_MODELS[name])
        model = AutoModel.from_pretrained(HF_MODELS[name]).eval().to(device)

        def encode(images):
            inputs = processor(images=images, return_tensors="pt").to(device)
            e = model(**inputs).last_hidden_state[:, 0, :].float()  # CLS token, as in both model cards
            return torch.nn.functional.normalize(e, dim=-1).cpu()
        return encode
    else:
        raise ValueError(name)

    def encode(images):
        x = torch.stack([preprocess(im) for im in images]).to(device)
        return torch.nn.functional.normalize(fwd(x).float(), dim=-1).cpu()
    return encode


@torch.no_grad()
def embed(encode, items, bs=64):
    out, t0 = [], time.time()
    for i in range(0, len(items), bs):
        out.append(encode([Image.open(p).convert("RGB") for p, _ in items[i:i + bs]]))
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
    ap.add_argument("--weights-dir", default="weights", help="ResNet-50/CLIP weights; downloaded if missing")
    ap.add_argument("--models", nargs="+", default=["resnet50", "clip"],
                    help="any of: resnet50 clip " + " ".join(HF_MODELS))
    ap.add_argument("--limit", type=int, default=None, help="sample N identities")
    ap.add_argument("--out", default="results.json")
    a = ap.parse_args()
    torch.manual_seed(SEED)
    torch.set_num_threads(max(1, os.cpu_count() or 1))
    queries, gallery, n_ids = load_split(a.data, a.limit)
    res = {"identities": n_ids, "queries": len(queries), "gallery_images": len(gallery),
           "random_baseline": {"top1": 100 / n_ids, "top5": 500 / n_ids}, "models": {}}
    print(f"identities={n_ids} queries={len(queries)} gallery={len(gallery)}")
    device = pick_device()
    res["device"] = device
    print(f"device={device}")
    for m in a.models:
        encode = build_model(m, a.weights_dir, device)
        qe, tq = embed(encode, queries)
        ge, tg = embed(encode, gallery)
        r = evaluate(qe, [l for _, l in queries], ge, [l for _, l in gallery])
        r["sec_per_image"] = round((tq * len(queries) + tg * len(gallery)) / (len(queries) + len(gallery)), 4)
        r = {k: (round(v, 2) if k != "sec_per_image" else v) if isinstance(v, float) else v for k, v in r.items()}
        res["models"][m] = r
        print(m, r)
    res["random_baseline"] = {k: round(v, 2) for k, v in res["random_baseline"].items()}
    Path(a.out).write_text(json.dumps(res, indent=2))
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
