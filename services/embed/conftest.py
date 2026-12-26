"""Skip embedding tests that need the ONNX model when the model file is absent.

The service loads its model during app lifespan startup, so every test that
drives the app through a TestClient context manager (the ``client`` fixture)
needs the model file. Tests that reject a request before inference still run
without it, which is what CI relies on: the model never lives in the
repository. Set MODEL_PATH, as run.sh does, to test the full service.
"""

import os
from pathlib import Path

import pytest

MODEL_PATH = Path(
    os.environ.get(
        "MODEL_PATH",
        Path(__file__).resolve().parents[2] / "spikes/lambda_embed/model/onnx/model_int8_safe.onnx",
    )
)


def pytest_collection_modifyitems(config, items):
    if MODEL_PATH.exists():
        return
    skip = pytest.mark.skip(reason=f"ONNX model file is absent: {MODEL_PATH}")
    for item in items:
        if "client" in item.fixturenames:
            item.add_marker(skip)
