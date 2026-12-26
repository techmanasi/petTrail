# DINOv2-base: model format comparison (safetensors vs ONNX)

Run 12 Dec 2026 with `format_benchmark.py`, on the Claude desktop Linux VM on an M1 MacBook (arm64, 4 vCPU, 4 GB RAM). Lambda is arm64 too, so the relative numbers should carry over. Raw numbers are in `format_results.json`.

**Versions:** CPU-only torch 2.5.1, transformers 4.46.3, onnxruntime 1.20.1 and Python 3.10, the same pins as `Dockerfile.torch` and `Dockerfile.onnx`. The weights are `facebook/dinov2-base` from the local Hugging Face cache; their SHA-256 matches Hugging Face's.

## Size, cold start, memory and speed

- **Cold start** is the median of three fresh processes, each importing the runtime, loading the model and fingerprinting one photo. The model file was probably already in the operating system's memory cache, so on Lambda, reading it from the image will add time.
- **Speed** is the time to fingerprint one photo at a time. 2 threads is roughly a 3 GB Lambda (about 1.7 vCPU).

| Format | File size | Cold start | Peak memory | Speed (2 threads) | Speed (4 threads) |
|---|---|---|---|---|---|
| Original safetensors (PyTorch) | 346 MB | 2.15 s | 631 MB | 206 ms | 181 ms |
| Re-saved safetensors (PyTorch) | 346 MB | 1.50 s | 632 MB | 207 ms | 169 ms |
| ONNX fp32 | 347 MB | 0.74 s | 726 MB | 317 ms | 183 ms |
| **ONNX int8** | **106 MB** | **0.36 s** | **256 MB** | **145 ms** | **94 ms** |
| ONNX int8-safe | 177 MB | 0.54 s | 394 MB | 192 ms | 120 ms |

For PyTorch, about 0.8 s of the cold start is importing PyTorch and transformers. ONNX Runtime imports in 0.04 s.

## Accuracy (the same split as `reid_benchmark.py`, seed 1234)

| Format | Dogs: ranked 1st | Dogs: in top 5 | Dogs: mAP | Street cats: ranked 1st | Street cats: in top 5 | Street cats: mAP | Fingerprint cosine vs original (mean / min) |
|---|---|---|---|---|---|---|---|
| Original | 90.0% | 96.8% | 78.4 | 50.7% | 70.1% | 18.0 | 1 / 1 |
| ONNX fp32 | same as original | | | | | | 1.0000 / 1.0000 |
| **ONNX int8** | 89.7% | 96.8% | 77.6 | 53.7% | 65.7% | 17.7 | 0.977 / 0.901 (dogs) |
| ONNX int8-safe | 90.1% | 96.6% | 78.0 | 52.2% | 70.1% | 18.0 | 0.988 / 0.948 (dogs) |

**About the test sets:**
- **Dogs** are DogFaceNet: 1,393 dogs, 8,363 photos.
- **Street cats** are HelloStreetCat: 67 cats, 2,800 frames.
  - The street-cat test has only 67 query photos, so each one is worth 1.5 percentage points. For example, int8's lower top-5 score is three photos that dropped out of the top 5.
  - The original model's street-cat top-5 here (70.1%) is one query higher than the Mac run (68.7%). The likely reason is that this run uses the "slow" Hugging Face image processor, which is what the Lambda image uses. The dog scores match the Mac run exactly.

## What this means

1. **Safetensors gains nothing for DINOv2.** Hugging Face already ships it as safetensors. The re-saved file is identical in size and gives the same fingerprints.
2. **ONNX fp32 is exact, and cold-starts 3× faster** than PyTorch. But it uses more memory, and it's slower with only 2 threads.
3. **ONNX int8 is the best fit for Lambda:**
   - It's 3.3× smaller and 6× faster to cold-start, uses 40% of the memory, and runs each photo about 1.4–1.9× faster.
   - On dogs, the top-5 score is unchanged.
   - On street cats, the top-5 score drops 4.5 points, which is three of the 67 queries.
4. **ONNX int8-safe keeps the accuracy** (top-5 unchanged on street cats too). It costs 70 MB more and is about 25% slower than int8, but it's still smaller, faster and lighter on memory than PyTorch.

**For the Lambda test:** start with int8-safe (`--build-arg ONNX_FILE=model_int8_safe.onnx`), which is the safe choice for the street-camera case. Use int8 if 1 GB functions need the extra headroom. Either way, cold starts are well under 1 second, so SnapStart probably isn't needed. The Lambda test in `README.md` will measure the extra time to read the image from disk.

## Quantisation pitfall: found and fixed

Plain dynamic int8 (`quantize_dynamic` on every MatMul) **destroys** DINOv2: the fingerprints' mean cosine to the original is 0.08, so they're essentially random. The cause is that DINOv2 has very large activations going into the MLP output layers (`fc2`), and per-tensor int8 can't represent them.

To find the culprits, I left one layer at a time unquantised:

| Layer kept in full precision | Mean cosine |
|---|---|
| None | 0.08 |
| Only layer 8's `fc2` | 0.90 |
| Layers 8 and 11's `fc2` (this is `model_int8.onnx`) | 0.98 |
| All 12 `fc2` layers (this is `model_int8_safe.onnx`) | 0.99 |

Quantising the patch-embedding convolution also creates an operator (`ConvInteger`) that ONNX Runtime 1.20 can't run on CPU, so that layer is skipped too.

**Other models need their own check.** DINOv2-small, or a fine-tuned model, may have its large activations in different layers, so run `parity_check.py` before trusting a new int8 export.
