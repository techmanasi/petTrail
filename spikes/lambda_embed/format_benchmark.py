"""Compares DINOv2-base formats for the Lambda fingerprinting step: size, cold load,
memory, speed and match accuracy. Runs on CPU only, like Lambda.

Variants (all produced by prepare_model.py, except 'hf-original'):
  hf-original   the safetensors file as published on Hugging Face (PyTorch)
  safetensors   re-saved by prepare_model.py (PyTorch)  -- should be identical
  onnx-fp32     ONNX Runtime, full precision
  onnx-int8       ONNX Runtime, int8 except fc2 of layers 8 and 11 (kept fp32)
  onnx-int8-safe  ONNX Runtime, int8 except every fc2 (kept fp32)

Usage:
  python format_benchmark.py --hf-dir model/hf-dinov2-base \
      --data ../reid_benchmark/data/after_4_bis ../reid_benchmark/data/hellostreetcat \
      --threads 2 --out results/format_results.json
  (internal) python format_benchmark.py --cold <variant> ...   # one fresh-process cold start
"""
import argparse
import json
import os
import resource
import statistics
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE / "app"))
sys.path.insert(0, str(HERE.parent / "reid_benchmark"))


def variants(a):
    md = Path(a.model_dir)
    return {
        "hf-original": ("torch", Path(a.hf_dir)),
        "safetensors": ("torch", md / "dinov2-base-safetensors"),
        "onnx-fp32": ("onnx", md / "onnx" / "model.onnx"),
        "onnx-int8": ("onnx", md / "onnx" / "model_int8.onnx"),
        "onnx-int8-safe": ("onnx", md / "onnx" / "model_int8_safe.onnx"),
    }


def size_mb(p):
    p = Path(p)
    files = [p] if p.is_file() else [f for f in p.rglob("*") if f.is_file()]
    return round(sum(f.stat().st_size for f in files) / 1e6, 1)


def load_encoder(kind, path, threads):
    """Returns encode(list_of_PIL) -> L2-normalised numpy (N, 768)."""
    if kind == "torch":
        import torch
        from transformers import AutoImageProcessor, AutoModel
        torch.set_num_threads(threads)
        proc = AutoImageProcessor.from_pretrained(path, use_fast=False)
        model = AutoModel.from_pretrained(path, use_safetensors=True).eval()

        def enc(imgs):
            with torch.no_grad():
                e = model(**proc(images=imgs, return_tensors="pt")).last_hidden_state[:, 0, :]
                return torch.nn.functional.normalize(e, dim=-1).numpy()
        return enc
    import numpy as np
    import onnxruntime as ort
    from preprocess import l2norm, preprocess
    so = ort.SessionOptions()
    so.intra_op_num_threads = threads
    s = ort.InferenceSession(str(path), so, providers=["CPUExecutionProvider"])
    name = s.get_inputs()[0].name

    def enc(imgs):
        x = np.concatenate([preprocess(im) for im in imgs])
        return l2norm(s.run(None, {name: x})[0].astype(np.float32))
    return enc


def cold(a):
    """One cold start in this fresh process: import runtime, load model, first inference."""
    kind, path = variants(a)[a.cold]
    t0 = time.perf_counter()
    if kind == "torch":
        import torch  # noqa: F401
        import transformers  # noqa: F401
    else:
        import onnxruntime  # noqa: F401
    t1 = time.perf_counter()
    enc = load_encoder(kind, path, a.threads)
    t2 = time.perf_counter()
    from PIL import Image
    enc([Image.open(a.sample).convert("RGB")])
    t3 = time.perf_counter()
    print(json.dumps({"import_s": t1 - t0, "load_s": t2 - t1, "first_infer_s": t3 - t2,
                      "total_s": t3 - t0,
                      "peak_rss_mb": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024}))


def images_of(d):
    return sorted(str(p) for p in Path(d).rglob("*") if p.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--hf-dir", required=True)
    ap.add_argument("--model-dir", default=str(HERE / "model"))
    ap.add_argument("--data", nargs="+", default=[])
    ap.add_argument("--threads", type=int, default=2)
    ap.add_argument("--cold-runs", type=int, default=3)
    ap.add_argument("--latency-n", type=int, default=50)
    ap.add_argument("--limit", type=int, default=None, help="accuracy: sample N animals per dataset")
    ap.add_argument("--phases", default="size,cold,latency,accuracy")
    ap.add_argument("--out", default=str(HERE / "results" / "format_results.json"))
    ap.add_argument("--acc-variants", default="hf-original,onnx-fp32,onnx-int8,onnx-int8-safe",
                    help="accuracy phase; first one is the reference for cosine")
    ap.add_argument("--cache", default=str(HERE / "results" / "emb_cache"))
    ap.add_argument("--budget-s", type=float, default=1e9, help="accuracy: stop after this many seconds (resumable)")
    ap.add_argument("--cold")
    ap.add_argument("--sample")
    a = ap.parse_args()

    if a.cold:
        return cold(a)

    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    res = json.loads(out.read_text()) if out.exists() else {}
    res.setdefault("threads", a.threads)
    res.setdefault("machine", {"cpus": os.cpu_count(), "arch": os.uname().machine})
    V = variants(a)
    phases = a.phases.split(",")
    sample_imgs = images_of(a.data[0]) if a.data else []

    def save():
        out.write_text(json.dumps(res, indent=2))

    if "size" in phases:
        res["size_mb"] = {k: size_mb(p) for k, (_, p) in V.items()}
        print("size_mb", res["size_mb"], flush=True)
        save()

    if "cold" in phases:
        res["cold"] = {}
        for k in V:
            runs = []
            for i in range(a.cold_runs):
                cmd = [sys.executable, __file__, "--cold", k, "--hf-dir", a.hf_dir, "--model-dir", a.model_dir,
                       "--threads", str(a.threads), "--sample", sample_imgs[i]]
                runs.append(json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout.strip().splitlines()[-1]))
            res["cold"][k] = {f: round(statistics.median(r[f] for r in runs), 3) for f in runs[0]}
            print("cold", k, res["cold"][k], flush=True)
            save()

    if "latency" in phases:
        from PIL import Image
        imgs = [Image.open(p).convert("RGB") for p in sample_imgs[:: max(1, len(sample_imgs) // a.latency_n)][: a.latency_n]]
        import numpy as np
        key = f"latency_ms_threads{a.threads}"
        res[key] = {}
        ref = None
        for k, (kind, p) in V.items():
            enc = load_encoder(kind, p, a.threads)
            for im in imgs[:5]:
                enc([im])
            ts, outs = [], []
            for im in imgs:
                t = time.perf_counter()
                outs.append(enc([im])[0])
                ts.append((time.perf_counter() - t) * 1000)
            ts.sort()
            outs = np.stack(outs)
            ref = outs if ref is None else ref
            cos = (outs * ref).sum(1)
            res[key][k] = {"median": round(statistics.median(ts), 1), "p95": round(ts[int(0.95 * (len(ts) - 1))], 1),
                           "cos_vs_original_min": round(float(cos.min()), 5)}
            print("latency", k, res[key][k], flush=True)
            save()

    if "accuracy" in phases:
        # Resumable: embeddings are cached in chunks under --cache, and the run stops cleanly
        # after --budget-s seconds. Re-run the same command until it prints ACCURACY_DONE.
        import numpy as np
        from PIL import Image
        from reid_benchmark import evaluate, load_split
        cache = Path(a.cache)
        res.setdefault("accuracy", {})
        t_start = time.perf_counter()
        acc_v = a.acc_variants.split(",")
        done = True
        for d in a.data:
            q, g, n = load_split(d, a.limit)
            name = Path(d).name
            paths = [p for p, _ in q] + [p for p, _ in g]
            entry = res["accuracy"].setdefault(name, {"identities": n, "images": len(paths), "models": {}})
            for k in acc_v:
                kind, p = V[k]
                cdir = cache / name / k
                cdir.mkdir(parents=True, exist_ok=True)
                chunks = sorted(cdir.glob("*.npy"))
                pos = sum(np.load(c, mmap_mode="r").shape[0] for c in chunks)
                if pos < len(paths):
                    enc = load_encoder(kind, p, a.threads)
                    tm = float((cdir / "secs.txt").read_text()) if (cdir / "secs.txt").exists() else 0.0
                    while pos < len(paths):
                        if time.perf_counter() - t_start > a.budget_s:
                            print(f"PAUSED {name} {k} at {pos}/{len(paths)}", flush=True)
                            done = False
                            break
                        t = time.perf_counter()
                        E = np.concatenate([enc([Image.open(x).convert("RGB") for x in paths[i:i + 16]])
                                            for i in range(pos, min(pos + 256, len(paths)), 16)])
                        tm += time.perf_counter() - t
                        np.save(cdir / f"{pos:06d}.npy", E)
                        (cdir / "secs.txt").write_text(str(tm))
                        pos += E.shape[0]
                    if pos < len(paths):
                        break
                E = np.concatenate([np.load(c) for c in sorted(cdir.glob("*.npy"))])
                r = evaluate(E[: len(q)], [l for _, l in q], E[len(q):], [l for _, l in g])
                ref_dir = cache / name / acc_v[0]
                R = np.concatenate([np.load(c) for c in sorted(ref_dir.glob("*.npy"))])
                cos = (E * R).sum(1)
                r.update({"cos_vs_original_min": float(cos.min()), "cos_vs_original_mean": float(cos.mean()),
                          "sec_per_image_batch16": float((cdir / "secs.txt").read_text()) / len(paths)})
                entry["models"][k] = {kk: round(vv, 5 if kk.startswith("cos") else 3) for kk, vv in r.items()}
                print("accuracy", name, k, entry["models"][k], flush=True)
                save()
            if not done:
                break
        if done:
            print("ACCURACY_DONE", flush=True)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
