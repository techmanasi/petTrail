# Re-ID benchmark spike

Tests whether off-the-shelf image embeddings, with no training, can pick the right pet out of a gallery. This is the core risk for PetTrail's sighting-to-lost-pet matching.

## Run it

Needs Python 3.10+ and about 1 GB of downloads. CPU only, about 15 minutes for the full set on a 2-core machine.

```bash
python -m venv .venv && source .venv/bin/activate
pip install torch torchvision open_clip_torch timm pillow numpy

mkdir -p data weights
curl -L -o data/dfn.zip https://github.com/GuillaumeMougeot/DogFaceNet/releases/download/dataset/DogFaceNet_Dataset_224_1.zip
unzip -q data/dfn.zip -d data
curl -L -o weights/vit_b_32-quickgelu-laion400m_e32-46683a32.pt https://github.com/mlfoundations/open_clip/releases/download/v0.2-weights/vit_b_32-quickgelu-laion400m_e32-46683a32.pt
curl -L -o weights/resnet50_a1_0-14fe96d1.pth https://github.com/rwightman/pytorch-image-models/releases/download/v0.1-rsb-weights/resnet50_a1_0-14fe96d1.pth

python reid_benchmark.py --data data/after_4_bis --weights-dir weights --out results.json
```

Add `--limit 50` for a 1-minute smoke test.

## Protocol

- **Identities:** each folder is one dog. With a fixed seed (1234), one image per dog is held out as the "sighting" (query), and the rest are that dog's "profile" (gallery).
- **Search:** every query is searched against all galleries at once, by cosine similarity. A dog's score is its best-matching gallery image.
- **Metrics:**
  - **Top-1:** the right dog is ranked first.
  - **Top-5:** the right dog is in the five candidates an owner would be shown.
  - **mAP:** mean average precision over gallery images.
  - **Random baseline:** k / number of dogs.

## Data and licences

- **DogFaceNet 224 px aligned faces:** CC BY 4.0, Mougeot et al., "A Deep Learning Approach for Dog Face Verification and Recognition" (PRICAI 2019). Record: https://zenodo.org/records/12578449
- **CLIP ViT-B/32:** LAION-400M weights from open_clip (MIT).
- **ResNet-50 a1:** ImageNet-1k weights from timm.

## Limitations

- **Dogs, then cats:** `results.json` is the first, dogs-only run (ResNet-50 and CLIP). `run_all.sh` adds DINOv2, AvitoTech and two cat datasets and writes `results/SUMMARY.md`; its per-dataset JSON files are generated locally and are not committed. No bird dataset was tested; request PetFace (research-only) for other species.
- **Image processor:** this script uses the default (fast) Hugging Face processor, while `spikes/lambda_embed` uses `use_fast=False` to match the Lambda image. That shifts HelloStreetCat DINOv2-base top-5 by one query (68.7% vs 70.1%).
- **Optimistic images:** these are aligned, front-facing face crops. Real sightings are full-body, distant and badly lit, so re-run on 30–50 real UAE photos before trusting the numbers.

## Results

See `results.json` and `docs/feasibility.md` §3.
