"""Local photo embedding service implementing contracts/embed.ts."""

import io
import math
import os
import re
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
from starlette.formparsers import MultiPartException, MultiPartParser

from .preprocess import l2norm, preprocess


MAX_BODY_BYTES = 10 * 1024 * 1024
MAX_IMAGE_PIXELS = 24_000_000
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
MIN_SIDE = 8
MAX_ASPECT_RATIO = 16
DECIMAL = re.compile(r"[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?")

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
    values = [form[k] for k in ("x", "y", "w", "h")]
    if any(not isinstance(value, str) or not DECIMAL.fullmatch(value.strip()) for value in values):
        raise HTTPException(400, "Crop coordinates must be numbers.")
    x, y, w, h = map(float, values)
    if not (0 <= x < 1 and 0 <= y < 1 and w > 0 and h > 0 and x + w <= 1 and y + h <= 1):
        raise HTTPException(400, "Crop must be within the oriented image.")
    return x, y, w, h


def check_dimensions(width, height):
    short, long = sorted((width, height))
    if short < MIN_SIDE or long > MAX_ASPECT_RATIO * short:
        raise HTTPException(400, "Image region is too small or too narrow.")


def infer(state, data, crop):
    try:
        with Image.open(io.BytesIO(data)) as source:
            if source.width * source.height > MAX_IMAGE_PIXELS:
                raise HTTPException(400, "Image exceeds the pixel limit.")
            image = ImageOps.exif_transpose(source)
            width, height = image.size
            if crop is None:
                check_dimensions(width, height)
            else:
                x, y, w, h = crop
                left, top = math.floor(x * width), math.floor(y * height)
                right, bottom = math.ceil((x + w) * width), math.ceil((y + h) * height)
                check_dimensions(right - left, bottom - top)
                image = image.crop((left, top, right, bottom))
            tensor = preprocess(image)
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise HTTPException(400, "Invalid image.") from None

    output = state.session.run(None, {state.input_name: tensor})[0]
    if output.ndim == 3:
        output = output[:, 0, :]
    vector = l2norm(output.astype(np.float32))[0]
    if vector.shape != (768,) or not np.isfinite(vector).all():
        raise RuntimeError("Model returned an invalid embedding.")
    return {"embedding": vector.tolist(), "model": state.model}


class BodyTooLarge(MultiPartException):
    """Signal a size violation while allowing the parser to close partial uploads."""


async def bounded_form(request):
    length = request.headers.get("content-length")
    if length is not None:
        if not re.fullmatch(r"[0-9]+", length):
            raise HTTPException(400, "Invalid Content-Length.")
        digits = length.lstrip("0")
        if len(digits) > len(str(MAX_BODY_BYTES)) or int(digits or "0") > MAX_BODY_BYTES:
            raise HTTPException(413, "Upload exceeds the request size limit.")

    received = 0

    async def receive():
        nonlocal received
        message = await request.receive()
        received += len(message.get("body", b""))
        if received > MAX_BODY_BYTES:
            raise BodyTooLarge("Upload exceeds the request size limit.")
        return message

    stream = Request(request.scope, receive).stream()
    try:
        return await MultiPartParser(request.headers, stream, max_files=1, max_fields=4).parse()
    except BodyTooLarge as exc:
        raise HTTPException(413, exc.message) from None
    except MultiPartException as exc:
        raise HTTPException(400, exc.message) from None
    finally:
        await stream.aclose()


@app.post("/embed")
async def embed(request: Request):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "multipart/form-data":
        raise HTTPException(400, "Expected multipart/form-data.")
    form = await bounded_form(request)
    try:
        if len(form.multi_items()) != len(form) or not isinstance(form.get("file"), UploadFile):
            raise HTTPException(400, "Supply one file and each crop field at most once.")
        crop = parse_crop(form)
        data = await form["file"].read(MAX_BODY_BYTES + 1)
        if len(data) > MAX_BODY_BYTES:
            raise HTTPException(413, "Upload exceeds the request size limit.")
    finally:
        await form.close()
    return await run_in_threadpool(infer, request.state, data, crop)
