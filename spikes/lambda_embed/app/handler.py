"""PetTrail photo -> fingerprint (DINOv2 CLS embedding) on AWS Lambda.

MODEL_FORMAT=torch : transformers + CPU torch, weights as safetensors in MODEL_DIR
MODEL_FORMAT=onnx  : onnxruntime, ONNX file at MODEL_PATH (no torch in the image)

The model is loaded and warmed up at import time (Lambda's init phase). With
SnapStart, that init runs once when you publish a version and is captured in the
snapshot, so restored instances skip the import and the load.

Event shapes accepted:
  {"bucket": "...", "key": "..."}        read the photo from S3
  S3 put notification (Records[...])     same, first record
  {"image_b64": "..."}                    photo inline (must stay under 6 MB)
"""
import base64
import io
import json
import os
import time

T_INIT0 = time.perf_counter()
FORMAT = os.environ.get("MODEL_FORMAT", "torch")
THREADS = max(1, os.cpu_count() or 1)

from PIL import Image  # noqa: E402

if FORMAT == "torch":
    import torch
    from transformers import AutoImageProcessor, AutoModel

    torch.set_num_threads(THREADS)
    _dir = os.environ.get("MODEL_DIR", "/var/task/model")
    _proc = AutoImageProcessor.from_pretrained(_dir, use_fast=False)  # slow = PIL/numpy, no torchvision
    _model = AutoModel.from_pretrained(_dir, use_safetensors=True).eval()

    @torch.no_grad()
    def _embed(img):
        x = _proc(images=img, return_tensors="pt")
        e = _model(**x).last_hidden_state[:, 0, :].float()
        return torch.nn.functional.normalize(e, dim=-1)[0].numpy()
else:
    import numpy as np
    import onnxruntime as ort
    from preprocess import l2norm, preprocess

    _so = ort.SessionOptions()
    _so.intra_op_num_threads = THREADS
    _sess = ort.InferenceSession(os.environ.get("MODEL_PATH", "/var/task/model.onnx"),
                                 _so, providers=["CPUExecutionProvider"])
    _in = _sess.get_inputs()[0].name

    def _embed(img):
        out = _sess.run(None, {_in: preprocess(img)})[0]
        if out.ndim == 3:  # full last_hidden_state (e.g. onnx-community export): take CLS
            out = out[:, 0, :]
        return l2norm(out.astype(np.float32))[0]

# Warm-up so one-off kernel setup happens before the snapshot / first request.
_embed(Image.new("RGB", (320, 240), (127, 127, 127)))
INIT_MS = round((time.perf_counter() - T_INIT0) * 1000)
print(json.dumps({"msg": "init_done", "format": FORMAT, "threads": THREADS, "init_ms": INIT_MS}))

_state = {"first": True, "restored": False}

try:  # present in Lambda's managed Python 3.12+ runtimes and base images
    from snapshot_restore_py import register_after_restore

    @register_after_restore
    def _after_restore():
        _state["restored"] = True
        print(json.dumps({"msg": "restored_from_snapshot"}))
except ImportError:
    pass

_s3 = None


def _load(event):
    global _s3
    if "image_b64" in event:
        return base64.b64decode(event["image_b64"])
    if "Records" in event:
        r = event["Records"][0]["s3"]
        bucket, key = r["bucket"]["name"], r["object"]["key"]
    else:
        bucket, key = event["bucket"], event["key"]
    if _s3 is None:  # created lazily, so it is never inside a snapshot
        import boto3
        _s3 = boto3.client("s3")
    return _s3.get_object(Bucket=bucket, Key=key)["Body"].read()


def handler(event, context):
    t0 = time.perf_counter()
    raw = _load(event)
    t1 = time.perf_counter()
    img = Image.open(io.BytesIO(raw))
    vec = _embed(img)
    t2 = time.perf_counter()
    out = {
        "format": FORMAT,
        "first_request_on_instance": _state["first"],
        "restored_from_snapshot": _state["restored"],
        "init_ms_in_this_process": INIT_MS,
        "fetch_ms": round((t1 - t0) * 1000),
        "embed_ms": round((t2 - t1) * 1000),
        "dim": int(vec.shape[0]),
        "embedding": [round(float(v), 6) for v in vec],
    }
    _state["first"] = False
    return out
