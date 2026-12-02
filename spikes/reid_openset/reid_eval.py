#!/usr/bin/env python3
"""Open-set + closed-set dog re-ID evaluation. Same query/gallery split rule as
spikes/reid_benchmark (seed 1234, one image per dog held out, max score per dog)."""
import argparse, json, random, time
from pathlib import Path
import numpy as np, torch
from PIL import Image

SEED = 1234
DEV = "mps" if torch.backends.mps.is_available() else "cpu"

def split(data, tag=None):
    """Default: one random image per animal is the query. With tag (field test):
    every file whose name starts with tag is a query, the rest are the gallery."""
    ids = sorted([d for d in Path(data).iterdir() if d.is_dir()], key=lambda p: p.name)
    rng = random.Random(SEED)
    ids = [d for d in ids if len(list(d.glob("*.jpg"))) >= 2]
    items, isq = [], []
    for d in ids:
        imgs = sorted(d.glob("*.jpg")); q = rng.randrange(len(imgs))
        if tag:
            flags = [p.name.startswith(tag) for p in imgs]
            if all(flags):
                raise SystemExit(f"{d.name}: no gallery image")
            items += [(str(p), d.name) for p in imgs]; isq += flags
            continue
        for i, p in enumerate(imgs):
            items.append((str(p), d.name)); isq.append(i == q)
    return items, np.array(isq)

def build(name):
    import timm
    from torchvision import transforms as T
    if name == "dinov2-small":
        from transformers import AutoModel, AutoImageProcessor
        m = AutoModel.from_pretrained("facebook/dinov2-small").eval().to(DEV)
        pr = AutoImageProcessor.from_pretrained("facebook/dinov2-small")
        return (lambda x: m(pixel_values=x).pooler_output), (lambda im: pr(images=im, return_tensors="pt")["pixel_values"][0])
    if name == "megadescriptor-t-224":
        m = timm.create_model("hf-hub:BVRA/MegaDescriptor-T-224", pretrained=True, num_classes=0).eval().to(DEV)
        return m, T.Compose([T.Resize((224, 224)), T.ToTensor(), T.Normalize([.5]*3, [.5]*3)])
    if name == "resnet50":
        m = timm.create_model("resnet50.a1_in1k", pretrained=True, num_classes=0).eval().to(DEV)
        return m, timm.data.create_transform(**timm.data.resolve_data_config({}, model=m))
    if name == "clip-b32-laion":
        import open_clip
        m, _, pr = open_clip.create_model_and_transforms("ViT-B-32-quickgelu", pretrained="laion400m_e32")
        m = m.eval().to(DEV)
        return m.encode_image, pr
    raise ValueError(name)

@torch.no_grad()
def embed(enc, pr, items, bs=64):
    out = []
    for i in range(0, len(items), bs):
        x = torch.stack([pr(Image.open(p).convert("RGB")) for p, _ in items[i:i+bs]]).to(DEV)
        out.append(torch.nn.functional.normalize(enc(x).float(), dim=-1).cpu())
    return torch.cat(out).numpy()

def per_id_scores(qe, ge, gidx, n):
    s = qe @ ge.T
    out = np.full((len(qe), n), -np.inf)
    for i in range(len(qe)):
        np.maximum.at(out[i], gidx, s[i])
    return out

def evaluate(emb, items, isq, keep):
    lab = np.array([l for _, l in items])
    names = sorted(keep); ix = {l: i for i, l in enumerate(names)}
    mask = np.array([l in ix for l in lab])
    q = mask & isq; g = mask & ~isq
    gidx = np.array([ix[l] for l in lab[g]]); ql = np.array([ix[l] for l in lab[q]])
    S = per_id_scores(emb[q], emb[g], gidx, len(names))
    true = S[np.arange(len(ql)), ql]
    rank = (S > true[:, None]).sum(1)
    res = {"identities": len(names), "gallery_images": int(g.sum()),
           "recall@1": float((rank < 1).mean()*100), "recall@5": float((rank < 5).mean()*100),
           "recall@10": float((rank < 10).mean()*100),
           "random@1": 100/len(names), "random@5": min(100, 500/len(names))}
    # Open set: random half of dogs removed from the gallery; their queries must raise no alert.
    acc = {}
    for t in range(20):
        r = np.random.default_rng(SEED + t); p = r.permutation(len(names))
        enrolled = np.zeros(len(names), bool); enrolled[p[:len(names)//2]] = True
        S2 = S[:, enrolled]
        known = enrolled[ql]
        unk_max = S2[~known].max(1)
        for far in (0.01, 0.10, 0.30):
            thr = np.quantile(unk_max, 1 - far)
            k5 = np.sort(S2[known], axis=1)[:, ::-1]
            tk = true[known]
            r2 = (S2[known] > tk[:, None]).sum(1)
            acc.setdefault(far, []).append((
                ((r2 < 1) & (tk > thr)).mean()*100,
                ((r2 < 5) & (tk > thr)).mean()*100, thr))
    res["open_set"] = {f"false_alert_rate_{int(f*100)}pct": {
        "detect_and_rank1": float(np.mean([a[0] for a in v])),
        "detect_and_top5": float(np.mean([a[1] for a in v])),
        "threshold": float(np.mean([a[2] for a in v]))} for f, v in acc.items()}
    return res

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True); ap.add_argument("--test-classes")
    ap.add_argument("--query-tag", help="filename prefix marking query photos, e.g. q_")
    ap.add_argument("--models", nargs="+", required=True); ap.add_argument("--out", required=True)
    a = ap.parse_args()
    items, isq = split(a.data, a.query_tag)
    all_ids = {l for _, l in items}
    test_ids = set(Path(a.test_classes).read_text().split()) & all_ids if a.test_classes else set()
    out = json.loads(Path(a.out).read_text()) if Path(a.out).exists() else {}
    for name in a.models:
        enc, pr = build(name); t = time.time()
        emb = embed(enc, pr, items)
        sec = (time.time()-t)/len(items)
        out[name] = {"device": DEV, "sec_per_image": sec, "dim": int(emb.shape[1]),
                     "all_dogs": evaluate(emb, items, isq, all_ids),
                     **({"author_test_dogs": evaluate(emb, items, isq, test_ids)} if test_ids else {})}
        Path(a.out).write_text(json.dumps(out, indent=2))
        print(name, json.dumps(out[name]), flush=True)

if __name__ == "__main__":
    main()
