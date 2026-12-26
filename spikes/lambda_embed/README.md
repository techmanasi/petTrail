# Spike: photo fingerprinting on AWS Lambda

**Question:** can Lambda turn a pet photo into a DINOv2 fingerprint fast and cheaply enough, and which speed-up is worth it?

We test four variants. Each runs the same model (DINOv2-base) and returns the same 768-number fingerprint.

| Variant | Image | SnapStart | What it tests |
|---|---|---|---|
| **A** | CPU-only PyTorch + safetensors | No | Baseline cold start |
| **B** | CPU-only PyTorch + safetensors | Yes | Does a snapshot skip the PyTorch import and the model load? |
| **C** | ONNX int8, no PyTorch | No | Does a small runtime and model make SnapStart unnecessary? |
| **D** | ONNX int8 | Yes | Optional: the fastest possible combination |

Everything below is done by hand, step by step. The scripts only do the repetitive parts.

```
spikes/lambda_embed/
  prepare_model.py    Mac: download DINOv2, save as safetensors, export ONNX fp32 + int8
  parity_check.py     Mac: are the new formats' fingerprints identical? same benchmark scores?
  app/handler.py      Lambda handler (MODEL_FORMAT=torch | onnx)
  app/preprocess.py   numpy/PIL preprocessing for the ONNX image (no transformers)
  Dockerfile.torch    variant A/B image
  Dockerfile.onnx     variant C/D image
  measure.sh          parallel invokes, prints Lambda's REPORT timings
```

---

## 0. Before you start

- AWS CLI v2 signed in (`aws sts get-caller-identity` works).
- Docker Desktop running. The M1 is arm64, so images build natively with no emulation.
- Pick a region and set it once per terminal:
  ```bash
  export AWS_REGION=me-central-1      # UAE. If arm64 Lambda or SnapStart is refused there, eu-central-1 is acceptable for test photos only; with real photos use the UAE VM worker instead (PDPL cross-border rules, see docs/plan.md)
  export ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
  export REG=$ACCOUNT.dkr.ecr.$AWS_REGION.amazonaws.com
  cd spikes/lambda_embed
  ```
- New AWS accounts are often capped at **3,008 MB** of Lambda memory, so the guide uses 3008.

---

## 1. Save the model as safetensors and ONNX (Mac)

Use the benchmark's virtual environment, and add the ONNX tools:

```bash
source ../reid_benchmark/.venv/bin/activate
pip install onnx onnxruntime
python prepare_model.py
```

**What it does:**
1. **Safetensors.** `model.save_pretrained(..., safe_serialization=True)` writes `model.safetensors`. That's a plain tensor file: it can be memory-mapped, and loading it runs no pickle code. It goes into the PyTorch image.
2. **ONNX fp32.** `torch.onnx.export` traces the model once at a fixed 224×224 input, keeps only the CLS output (our fingerprint) and writes `model/onnx/model.onnx`. ONNX Runtime then runs the model without PyTorch.
3. **ONNX int8.** `onnxruntime.quantization.quantize_dynamic` stores the transformer weights as 8-bit integers. DINOv2's MLP output layers (`fc2`) carry very large activations that int8 can't represent. Quantising every layer collapses the fingerprints (mean cosine 0.08), so two files are made:
   - `model_int8.onnx` keeps `fc2` in layers 8 and 11 in full precision.
   - `model_int8_safe.onnx` keeps every `fc2` in full precision.

**Not yet run on AWS:** every number in `results/` was measured on a local Linux VM. The results table in step 6 is still empty, so cold start, memory and region support on Lambda are unproven.

**Measured sizes** for DINOv2-base: fp32 347 MB, int8 106 MB, int8-safe 177 MB. For speed, accuracy and cold start, see `results/FORMAT_SUMMARY.md`.

---

## 2. Check that the fingerprints match (Mac)

```bash
python parity_check.py --images ../reid_benchmark/data/after_4_bis --n 50
python parity_check.py --images ../reid_benchmark/data/after_4_bis --benchmark   # ~10–20 min
```

**Pass bars:**
- **Preprocessing:** the numpy preprocessing should differ from the Hugging Face processor by no more than about 0.02.
- **Safetensors and ONNX fp32:** cosine similarity of at least 0.999 against the original model. Lower than that means a bug.
- **ONNX int8 and int8-safe:** *mean* cosine similarity of at least 0.98; the script also prints the per-photo minimum, which is not gated (measured minimum for int8-safe is 0.94). On the benchmark, top-5 should be within 1 point of fp32. Our earlier run gave 96.8% top-5 on dogs.

Measured results (`results/FORMAT_SUMMARY.md`):
- **int8:** keeps dog top-5 at 96.8%, but drops 3 of 67 street-cat queries out of the top 5. Its mean cosine on dogs (0.977) is below the 0.98 bar.
- **int8-safe:** top-5 on street cats is unchanged; on dogs it is 96.6% against 96.8% (two queries). Mean cosine is 0.985–0.988.

If you export a different model (e.g. DINOv2-small), rerun this check: its large activations may sit in other layers.

---

## 3. Build the CPU-only arm64 images (Mac)

```bash
docker build --platform linux/arm64 --provenance=false -f Dockerfile.torch -t pettrail-embed:torch .
docker build --platform linux/arm64 --provenance=false -f Dockerfile.onnx  -t pettrail-embed:onnx-int8 \
  --build-arg ONNX_FILE=model_int8_safe.onnx .     # recommended; drop the build-arg for the smaller model_int8.onnx
docker images | grep pettrail-embed        # note both sizes for the results table
```

**Why each flag matters:**
- `--platform linux/arm64` builds for Lambda's Graviton (arm64) machines. Arm64 is about 20% cheaper per GB-second, and its images are smaller.
- `--provenance=false` stops Docker adding an attestation manifest. Lambda rejects images that carry one, with an error saying the image manifest media type isn't supported.
- **CPU-only PyTorch:** the Dockerfile installs from PyTorch's CPU index, so no CUDA libraries end up in the image. I checked the PyPI wheels for torch 2.5.1: the arm64 wheel is 92 MB and contains no CUDA libraries, while the x86 wheel is 906 MB and pulls in about 3 GB of NVIDIA packages. That gap is most of the "CPU-only" saving.
- **Layer order:** libraries first, then the model, then the code. Lambda caches layers, and a code-only change won't re-push the large layers.

**Confirm the image has no CUDA:**
```bash
docker run --rm --entrypoint python3 pettrail-embed:torch -c \
  "import torch; print('torch', torch.__version__, '| cuda build:', torch.version.cuda)"
# expect: cuda build: None
```

**Test locally before going to AWS.** AWS base images include the Lambda runtime emulator, so you can call the function on the Mac:
```bash
# a small test photo, sent inline
python3 -c "import base64,json,glob; p=sorted(glob.glob('../reid_benchmark/data/after_4_bis/**/*.jpg',recursive=True))[0]; \
json.dump({'image_b64':base64.b64encode(open(p,'rb').read()).decode()},open('payload.json','w')); print(p)"

docker run --rm -p 9000:8080 pettrail-embed:torch          # terminal 1
curl -s -XPOST localhost:9000/2015-03-31/functions/function/invocations -d @payload.json \
  | python3 -c "import json,sys; r=json.load(sys.stdin); r['embedding']=r['embedding'][:3]; print(r)"   # terminal 2
```
Repeat with `pettrail-embed:onnx-int8`. Then keep the printed photo path, because step 4 compares Lambda against it.

---

## 4. Push and create the functions (variants A and C)

**ECR repository and push:**
```bash
aws ecr create-repository --repository-name pettrail-embed
aws ecr get-login-password | docker login --username AWS --password-stdin $REG
for t in torch onnx-int8; do docker tag pettrail-embed:$t $REG/pettrail-embed:$t; docker push $REG/pettrail-embed:$t; done
```

**Execution role** (logs only; the inline payload needs no S3 access):
```bash
aws iam create-role --role-name pettrail-embed-role --assume-role-policy-document \
 '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}'
aws iam attach-role-policy --role-name pettrail-embed-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
export ROLE=arn:aws:iam::$ACCOUNT:role/pettrail-embed-role
```

**Functions** (wait about 10 seconds after creating the role, while it propagates):
```bash
for t in torch onnx-int8; do
  aws lambda create-function --function-name pettrail-embed-$t --package-type Image \
    --code ImageUri=$REG/pettrail-embed:$t --role $ROLE \
    --architectures arm64 --memory-size 3008 --timeout 120
  aws lambda wait function-active-v2 --function-name pettrail-embed-$t
done
```

**Measure cold and warm calls:**
```bash
bash measure.sh pettrail-embed-torch payload.json 1      # cold: REPORT shows "Init Duration"
bash measure.sh pettrail-embed-torch payload.json 1      # warm: no Init Duration
bash measure.sh pettrail-embed-torch payload.json 5      # 4–5 of these are new instances = cold
python parity_check.py --lambda-response response.json --photo <photo path from step 3>   # expect ≥ 0.999
```
Do the same for `pettrail-embed-onnx-int8`. For the int8 variant, expect a cosine of about 0.98 or higher.

**To force another cold start later**, change an environment variable:
```bash
aws lambda update-function-configuration --function-name pettrail-embed-torch \
  --environment "Variables={MODEL_FORMAT=torch,BUST=$(date +%s)}"
aws lambda wait function-updated-v2 --function-name pettrail-embed-torch
```

**Watch for the 10-second init limit.** Without SnapStart, everything that runs at import time must finish within 10 seconds. If it doesn't, Lambda runs the init again inside the first request, and CloudWatch logs an `INIT_REPORT ... Status: timeout` line. If variant A shows that line, record it as a finding: it's exactly the problem that SnapStart (B) or ONNX (C) should fix.

---

## 5. Turn on SnapStart (variants B and D)

SnapStart runs the init (imports, model load, warm-up) once, when you publish a version, and saves a snapshot of the memory. New instances then start from that snapshot instead of running the init.

```bash
F=pettrail-embed-torch
aws lambda update-function-configuration --function-name $F --snap-start ApplyOn=PublishedVersions
aws lambda wait function-updated-v2 --function-name $F
V=$(aws lambda publish-version --function-name $F --query Version --output text)   # takes a few minutes: the snapshot is made here
aws lambda wait published-version-active --function-name $F --qualifier $V
aws lambda get-function-configuration --function-name $F:$V --query '{SnapStart:SnapStart,State:State}'
# expect: "OptimizationStatus": "On", "State": "Active"
aws lambda create-alias --function-name $F --name live --function-version $V

bash measure.sh $F:live payload.json 1     # REPORT now shows "Restore Duration" instead of "Init Duration"
bash measure.sh $F:live payload.json 5     # 5 parallel restores
```
For variant D, repeat with `F=pettrail-embed-onnx-int8`.

**How the code supports SnapStart:**
- `handler.py` loads and warms up the model at import time, so both are inside the snapshot.
- It registers an `@register_after_restore` hook from `snapshot_restore_py`, which is built into Lambda's Python 3.12+ base images. Each response then reports `restored_from_snapshot`.
- The S3 client is created on the first request, not at import time, so no network connection is frozen into the snapshot.

**Rules to remember:**
- SnapStart only works on **published versions** and aliases that point to them. Calling `$LATEST` never uses the snapshot.
- After a restore, Lambda allows **10 seconds** for the runtime and after-restore hooks. Before the snapshot, the init can run much longer: up to 130 seconds or the function timeout, whichever is higher, with a ceiling of 15 minutes.
- It doesn't work with EFS, `/tmp` larger than 512 MB, or provisioned concurrency.
- **Cost:** every published version with SnapStart is billed for its cached snapshot, at about $0.0000015 per GB-second. At 3 GB that's roughly **$11.70 a month per version**, and the charge continues while the version exists. Each restore costs about $0.00014 per GB, or $0.0004 at 3 GB. Delete versions you no longer use (step 7).

---

## 6. Record the results

Copy this table into `results.md` and fill it in. Each value in the REPORT line comes from `measure.sh`.

| Variant | Image size | Cold: Init or Restore (ms) | Cold: total Duration (ms) | Warm: embed_ms | Max memory (MB) | Cosine vs local | INIT timeout seen? |
|---|---|---|---|---|---|---|---|
| A torch | | | | | | | |
| B torch + SnapStart | | | | | | | |
| C onnx-int8 | | | | | | | |
| D onnx-int8 + SnapStart | | | | | | | |

**Feasibility bars:**
- **Cold photo, total time:** under 10 seconds. The job runs in the background, so the uploader never waits.
- **Warm photo:** under 1.5 seconds.
- **Fingerprint parity:** cosine of at least 0.999 (fp32) or 0.98 (int8).
- **Accuracy:** int8 top-5 within 1 point of fp32.
- **Memory:** maximum memory used stays well under 3,008 MB, which tells us whether 2 GB would be enough and cheaper.

---

## 7. Clean up

**SnapStart versions keep costing money while they exist**, so delete them first:
```bash
for F in pettrail-embed-torch pettrail-embed-onnx-int8; do
  aws lambda delete-alias --function-name $F --name live 2>/dev/null || true
  aws lambda delete-function --function-name $F          # deletes all its versions
done
aws ecr delete-repository --repository-name pettrail-embed --force
aws iam detach-role-policy --role-name pettrail-embed-role \
  --policy-arn arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole
aws iam delete-role --role-name pettrail-embed-role
```

---

## Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| `image manifest ... media type ... not supported` on create-function | You built without `--provenance=false`. Rebuild and push again. |
| `The architecture ... is not supported` in your region | Switch `AWS_REGION` (eu-central-1, test photos only), or build `--platform linux/amd64` and create the function with `--architectures x86_64` |
| `Runtime.ImportModuleError` / transformers error loading `/var/task/model` | Your Mac's transformers version wrote a config the image's 4.46.3 can't read. Change the pin in `Dockerfile.torch` to the version shown by `pip show transformers` in your venv. |
| `MemorySize ... must be <= 3008` | Account quota. Keep 3008, or raise the quota in Service Quotas. |
| `published-version-active` waiter times out, or the version shows `Failed` | The init raised an error during snapshotting. Look in the CloudWatch log group `/aws/lambda/<function>`. |
| `SnapStartTimeoutException` | The restore took more than 10 seconds. Record it as a finding: variant B is then not viable. |

**Sources:**
- [Activating SnapStart](https://docs.aws.amazon.com/lambda/latest/dg/snapstart-activate.html)
- [SnapStart runtime hooks for Python](https://docs.aws.amazon.com/lambda/latest/dg/snapstart-runtime-hooks-python.html)
- [SnapStart with container images](https://docs.aws.amazon.com/lambda/latest/dg/snapstart-runtime-hooks-custom.html)
- [Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)
- [Arm PyTorch install guide](https://learn.arm.com/install-guides/pytorch/)
- [onnx-community DINOv2-base ONNX files](https://huggingface.co/onnx-community/dinov2-base/tree/main/onnx)
