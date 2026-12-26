import io
import os

import numpy as np
import onnxruntime as ort
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from services.embed.handlers import DEFAULT_MODEL, app
from spikes.lambda_embed.app.preprocess import preprocess


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as client:
        yield client


def generated(seed, width=180, height=120):
    rng = np.random.default_rng(seed)
    pixels = rng.integers(0, 256, (height, width, 3), dtype=np.uint8)
    return Image.fromarray(pixels)


def upload(client, image, **fields):
    buf = io.BytesIO()
    image.save(buf, format="PNG", exif=image.info.get("exif", b""))
    return client.post("/embed", files={"file": ("generated.png", buf.getvalue(), "image/png")},
                       data=fields)


def vector(client, image, **fields):
    response = upload(client, image, **fields)
    assert response.status_code == 200, response.text
    return np.array(response.json()["embedding"])


def test_health_and_vector(client):
    health = client.get("/health")
    assert health.status_code == 200
    body = upload(client, generated(1)).json()
    assert set(body) == {"embedding", "model"}
    assert body["model"]
    assert health.json() == {"status": "ok", "model": body["model"]}
    vec = np.array(body["embedding"])
    assert vec.shape == (768,)
    assert np.linalg.norm(vec) == pytest.approx(1, abs=1e-6)


def test_orientation_then_crop(client):
    upright = generated(2, 160, 96)
    stored = upright.transpose(Image.Transpose.ROTATE_90)
    exif = Image.Exif()
    exif[274] = 6
    stored.info["exif"] = exif.tobytes()
    np.testing.assert_array_equal(vector(client, stored), vector(client, upright))
    expected = upright.crop((40, 48, 120, 96))
    np.testing.assert_array_equal(vector(client, stored, x=".25", y=".5", w=".5", h=".5"),
                                  vector(client, expected))


@pytest.mark.parametrize("fields", [
    {"x": ".5"}, {"other": "1"}, {"x": "0", "y": "0", "w": "0", "h": "1"},
    {"x": ".75", "y": "0", "w": ".5", "h": "1"}, {"x": "nan", "y": "0", "w": "1", "h": "1"},
])
def test_invalid_crop(client, fields):
    response = upload(client, generated(3), **fields)
    assert response.status_code == 400
    assert set(response.json()) == {"message", "code"}


def test_invalid_image(client):
    assert client.post("/embed", files={"file": ("bad.png", b"invalid")}).status_code == 400


def test_direct_onnx_parity(client):
    session = ort.InferenceSession(str(os.environ.get("MODEL_PATH", DEFAULT_MODEL)),
                                   providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    cosines, norms = [], []
    for seed in range(20):
        image = generated(seed, 100 + 13 * seed, 300 - 9 * seed)
        raw = session.run(None, {input_name: preprocess(image)})[0]
        direct = (raw[0, 0] if raw.ndim == 3 else raw[0]).astype(np.float64)
        actual = vector(client, image)
        assert actual.shape == direct.shape == (768,)
        norm = np.linalg.norm(actual)
        norms.append(norm)
        cosines.append(np.dot(actual, direct) / (norm * np.linalg.norm(direct)))
    print(f"n=20 cosine min/mean/max={min(cosines):.12f}/{np.mean(cosines):.12f}/{max(cosines):.12f}"
          f" norm min/max={min(norms):.12f}/{max(norms):.12f}")
    assert min(cosines) >= 0.999
    np.testing.assert_allclose(norms, 1, rtol=0, atol=1e-6)


@pytest.mark.parametrize("fields", [
    {"x": "0", "y": "0", "w": "0.0_5", "h": "1"},
    {"x": "٠", "y": "0", "w": "1", "h": "1"},
    {"x": ".5", "y": "0", "w": "1e-320", "h": "1"},
    {"x": "0", "y": "0", "w": ".01", "h": "1"},
])
def test_rejected_crop_before_preprocessing(monkeypatch, fields):
    from services.embed import handlers

    monkeypatch.setattr(handlers, "preprocess", lambda _: pytest.fail("unsafe crop reached resize"))
    response = upload(TestClient(app), generated(4, 100, 100), **fields)
    assert response.status_code == 400


@pytest.mark.parametrize("size", [(1, 20_000), (136, 8), (7, 7)])
def test_unsafe_resize_dimensions(monkeypatch, size):
    from services.embed import handlers

    monkeypatch.setattr(handlers, "preprocess", lambda _: pytest.fail("unsafe image reached resize"))
    assert upload(TestClient(app), Image.new("RGB", size)).status_code == 400


def test_pixel_cap_before_decode(monkeypatch):
    from services.embed import handlers

    monkeypatch.setattr(handlers, "MAX_IMAGE_PIXELS", 100)
    monkeypatch.setattr(Image, "MAX_IMAGE_PIXELS", 100)
    monkeypatch.setattr(handlers.ImageOps, "exif_transpose", lambda _: pytest.fail("decode started"))
    with pytest.warns(Image.DecompressionBombWarning):
        assert upload(TestClient(app), Image.new("RGB", (11, 10))).status_code == 400


@pytest.mark.parametrize("length", [None, b"1", b"151"])
def test_request_limit(monkeypatch, length):
    import asyncio
    from starlette import formparsers
    from services.embed import handlers

    monkeypatch.setattr(handlers, "MAX_BODY_BYTES", 150)
    opened = []
    original = formparsers.SpooledTemporaryFile

    def track_spool(*args, **kwargs):
        spool = original(*args, **kwargs)
        opened.append(spool)
        return spool

    monkeypatch.setattr(formparsers, "SpooledTemporaryFile", track_spool)
    chunks = iter([b'--test\r\nContent-Disposition: form-data; name="file"; filename="x"\r\n\r\nabc',
                   b'x' * 100])
    headers = [(b"content-type", b"multipart/form-data; boundary=test")]
    if length is not None:
        headers.append((b"content-length", length))
    scope = {"type": "http", "method": "POST", "path": "/embed", "headers": headers,
             "query_string": b"", "scheme": "http"}
    responses = []

    async def receive():
        assert length != b"151", "oversized declared length must fail before the first read"
        return {"type": "http.request", "body": next(chunks), "more_body": True}

    async def send(message):
        responses.append(message)

    asyncio.run(app(scope, receive, send))
    assert responses[0]["status"] == 413
    assert len(opened) == (0 if length == b"151" else 1)
    assert all(spool.closed for spool in opened)
