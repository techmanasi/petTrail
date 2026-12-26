"""Local photo embedding service implementing contracts/embed.ts."""

import math
import os
from contextlib import asynccontextmanager
from pathlib import Path

import numpy as np
import onnxruntime as ort
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from PIL import Image, ImageOps
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.exceptions import HTTPException

from spikes.lambda_embed.app.preprocess import l2norm, preprocess


DEFAULT_MODEL = (Path(__file__).resolve().parents[2] / "spikes/lambda_embed/model"
                 / "onnx/model_int8_safe.onnx")


@asynccontextmanager
async def lifespan(app):
    path = Path(os.environ.get("MODEL_PATH", DEFAULT_MODEL))
    ort.disable_telemetry_events()
    session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    yield {"session": session, "input_name": session.get_inputs()[0].name, "model": path.name}


app = FastAPI(lifespan=lifespan)


@app.exception_handler(HTTPException)
async def http_error(request, error):
    return JSONResponse({"code": "invalid_request" if error.status_code == 400 else "http_error",
                         "message": str(error.detail)}, status_code=error.status_code)


@app.get("/health")
def health(request: Request):
    return {"status": "ok", "model": request.state.model}


def parse_crop(form):
    if list(form.keys()) == ["file"]:
        return None
    if set(form) != {"file", "x", "y", "w", "h"}:
        raise HTTPException(400, "Supply file and optionally all of x, y, w, h.")
    try:
        x, y, w, h = (float(form[k]) for k in ("x", "y", "w", "h"))
    except (ValueError, TypeError):
        raise HTTPException(400, "Crop coordinates must be numbers.") from None
    if not (0 <= x < 1 and 0 <= y < 1 and w > 0 and h > 0 and x + w <= 1 and y + h <= 1):
        raise HTTPException(400, "Crop must be within the oriented image.")
    return x, y, w, h


def infer(state, file, crop):
    try:
        with Image.open(file) as source:
            image = ImageOps.exif_transpose(source)
            if crop is not None:
                x, y, w, h = crop
                width, height = image.size
                image = image.crop((math.floor(x * width), math.floor(y * height),
                                    math.ceil((x + w) * width), math.ceil((y + h) * height)))
            tensor = preprocess(image)
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise HTTPException(400, "Invalid image.") from None

    output = state.session.run(None, {state.input_name: tensor})[0]
    if output.ndim == 3:
        output = output[:, 0, :]
    vector = l2norm(output.astype(np.float32))[0]
    if vector.shape != (768,) or not np.isfinite(vector).all():
        raise RuntimeError("Model returned an invalid embedding.")
    return {"embedding": vector.tolist(), "model": state.model}


@app.post("/embed")
async def embed(request: Request):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "multipart/form-data":
        raise HTTPException(400, "Expected multipart/form-data.")
    async with request.form(max_files=1, max_fields=4) as form:
        if len(form.multi_items()) != len(form) or not isinstance(form.get("file"), UploadFile):
            raise HTTPException(400, "Supply one file and each crop field at most once.")
        return await run_in_threadpool(infer, request.state, form["file"].file, parse_crop(form))
