# Open-set pet re-ID evaluation

Referenced by `docs/feasibility/poc-feasibility.md`. Not part of the app.

## Environment
Python 3.12.2, M1 Pro 16 GB. `torch==2.15.0 torchvision==0.29.2 timm==1.0.31 open_clip_torch==4.2.2 transformers==5.20.2 numpy==2.5.5 pillow==13.0.0`

## Data
`DogFaceNet_224resized.zip` from https://zenodo.org/records/12578449 (CC BY 4.0), 75,571,850 bytes,
plus `classes_test.txt` from the same record. Unzip into an empty directory outside this repo.
The images sit in `after_4_bis/<id>/<id>.<n>.jpg`.

## Run
    python -I reid_eval.py --data <dir>/after_4_bis --test-classes <dir>/classes_test.txt \
      --models dinov2-small megadescriptor-t-224 resnet50 clip-b32-laion --out reid_eval_results.json

Closed set: Recall@1/5/10 against random. Open set: 20 trials, half the animals removed from the
gallery; the threshold is set so the stated share of unenrolled queries raise an alert.

## CPU timing
    python -I cpu_timing.py <dir>/after_4_bis
Measured 2026-12-02: 0.0551 s/image (1 thread), 0.0394 s/image (2 threads), dinov2-small.

## Field test with local photos
One folder per animal, `.jpg` (lower case) only. Prefix query photos (different day and device) with `q_`.
Folders with no `q_` file act as distractors. Every folder needs at least 2 photos and 1 non-query photo.

    python -I reid_eval.py --data <photos> --query-tag q_ --models dinov2-small resnet50 --out field.json

Do not commit the photos.
