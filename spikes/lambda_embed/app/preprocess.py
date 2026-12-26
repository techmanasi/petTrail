"""DINOv2 preprocessing without transformers or torch, for the ONNX Lambda image.

Mirrors the Hugging Face processor shipped with facebook/dinov2-*:
resize shortest edge to 256 (bicubic), centre-crop 224x224, scale to [0,1],
normalise with ImageNet mean/std, output NCHW float32.
parity_check.py compares this against the real processor.
"""
import numpy as np
from PIL import Image

MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)
SHORT, CROP = 256, 224


def preprocess(img: Image.Image) -> np.ndarray:
    img = img.convert("RGB")
    w, h = img.size
    if w <= h:
        nw, nh = SHORT, int(SHORT * h / w)
    else:
        nw, nh = int(SHORT * w / h), SHORT
    img = img.resize((nw, nh), Image.BICUBIC)
    top, left = (nh - CROP) // 2, (nw - CROP) // 2
    img = img.crop((left, top, left + CROP, top + CROP))
    x = np.asarray(img, dtype=np.float32) / 255.0
    x = (x - MEAN) / STD
    return x.transpose(2, 0, 1)[None]  # 1x3x224x224


def l2norm(v: np.ndarray) -> np.ndarray:
    return v / np.linalg.norm(v, axis=-1, keepdims=True)
