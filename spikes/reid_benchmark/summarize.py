#!/usr/bin/env python3
"""Turn results/*.json into one markdown table. Usage: python summarize.py results"""
import json, sys
from pathlib import Path

NOTES = {
    "avito-dinov2-small": "fine-tuned for animal re-ID (PetFace, Dogs-World, LCW cats, web images); "
                          "may have seen test animals, so treat its scores as optimistic",
}

d = Path(sys.argv[1] if len(sys.argv) > 1 else "results")
print("| Dataset | Animals | Model | Top-1 | Top-5 | mAP | Sec/image | Device |")
print("|---|---|---|---|---|---|---|---|")
for f in sorted(d.glob("*.json")):
    r = json.loads(f.read_text())
    for m, v in r["models"].items():
        print(f"| {f.stem} | {r['identities']:,} | {m} | {v['top1']}% | {v['top5']}% | {v['mAP']}% "
              f"| {v.get('sec_per_image', v.get('cpu_sec_per_image'))} | {r.get('device', 'cpu')} |")
    rb = r["random_baseline"]
    print(f"| {f.stem} | {r['identities']:,} | random guess | {rb['top1']}% | {rb['top5']}% | – | – | – |")
print()
for m, n in NOTES.items():
    print(f"- {m}: {n}")
