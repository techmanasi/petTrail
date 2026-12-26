"""Run on your Mac, once. Produces everything the Lambda images need under ./model:

  model/dinov2-base-safetensors/   weights (model.safetensors) + config + processor config
  model/onnx/model.onnx            fp32 ONNX, input pixel_values (Nx3x224x224), output CLS embedding
  model/onnx/model_int8.onnx       dynamic int8 quantisation of the above

Usage:
  python prepare_model.py                       # dinov2-base
  python prepare_model.py --model facebook/dinov2-small --name dinov2-small
"""
import argparse
import inspect
import os
from pathlib import Path

import torch
from transformers import AutoImageProcessor, AutoModel


class ClsOnly(torch.nn.Module):
    def __init__(self, m):
        super().__init__()
        self.m = m

    def forward(self, pixel_values):
        return self.m(pixel_values=pixel_values).last_hidden_state[:, 0, :]


def export_onnx(model, path):
    wrapper = ClsOnly(model).eval()
    dummy = torch.randn(1, 3, 224, 224)
    kw = dict(input_names=["pixel_values"], output_names=["embedding"],
              dynamic_axes={"pixel_values": {0: "batch"}, "embedding": {0: "batch"}},
              opset_version=17, do_constant_folding=True)
    if "dynamo" in inspect.signature(torch.onnx.export).parameters:
        kw["dynamo"] = False  # classic exporter: well tested for ViT/DINOv2
    with torch.no_grad():
        torch.onnx.export(wrapper, (dummy,), str(path), **kw)


def quantize(src, dst, keep_fc2_layers):
    """Dynamic int8 on the transformer MatMuls.

    - The patch Conv is skipped: quantising it produces ConvInteger, which onnxruntime
      1.20's CPU provider cannot run.
    - DINOv2 has very large activations going into some MLP output layers (fc2). Per-tensor
      int8 cannot represent them and the fingerprints collapse (cosine ~0.08 vs original
      when every fc2 is quantised). Measured on dinov2-base: fc2 in layers 8 and 11 are the
      culprits. keep_fc2_layers lists the layers whose fc2 stays fp32 ("all" = every layer).
      Other models (e.g. dinov2-small) may need a different list: check with parity_check.py.
    """
    import onnx
    from onnxruntime.quantization import QuantType, quantize_dynamic
    names = [n.name for n in onnx.load(str(src), load_external_data=False).graph.node if n.op_type == "MatMul"]
    keep = [n for n in names if "/mlp/fc2/" in n and
            (keep_fc2_layers == "all" or any(f"layer.{i}/" in n for i in keep_fc2_layers))]
    quantize_dynamic(str(src), str(dst), weight_type=QuantType.QInt8,
                     op_types_to_quantize=["MatMul", "Gemm"], nodes_to_exclude=keep)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="facebook/dinov2-base")
    ap.add_argument("--name", default="dinov2-base")
    ap.add_argument("--out", default="model")
    ap.add_argument("--random-init", action="store_true", help="test only: skip download, random weights")
    a = ap.parse_args()

    out = Path(a.out)
    st_dir, onnx_dir = out / f"{a.name}-safetensors", out / "onnx"
    onnx_dir.mkdir(parents=True, exist_ok=True)

    if a.random_init:
        from transformers import BitImageProcessor, Dinov2Config, Dinov2Model
        model = Dinov2Model(Dinov2Config()).eval()
        proc = BitImageProcessor(size={"shortest_edge": 256}, resample=3,
                                 crop_size={"height": 224, "width": 224},
                                 image_mean=[0.485, 0.456, 0.406], image_std=[0.229, 0.224, 0.225])
    else:
        model = AutoModel.from_pretrained(a.model).eval()
        proc = AutoImageProcessor.from_pretrained(a.model, use_fast=False)  # Lambda image has no torchvision

    # 1) safetensors: memory-mappable, no pickle, loads fast
    model.save_pretrained(st_dir, safe_serialization=True)
    proc.save_pretrained(st_dir)
    print("saved", st_dir, [p.name for p in st_dir.iterdir()])

    # 2) ONNX fp32 and 3) int8
    export_onnx(model, onnx_dir / "model.onnx")
    quantize(onnx_dir / "model.onnx", onnx_dir / "model_int8.onnx", keep_fc2_layers=[8, 11])
    quantize(onnx_dir / "model.onnx", onnx_dir / "model_int8_safe.onnx", keep_fc2_layers="all")
    for p in sorted(onnx_dir.glob("*.onnx")):
        print(f"{p}: {os.path.getsize(p) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
