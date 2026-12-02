import sys, time, torch
from pathlib import Path
from PIL import Image
from transformers import AutoModel, AutoImageProcessor
files = sorted(Path(sys.argv[1]).rglob("*.jpg"))[:64]
m = AutoModel.from_pretrained("facebook/dinov2-small").eval()
p = AutoImageProcessor.from_pretrained("facebook/dinov2-small")
for threads in (1, 2):
    torch.set_num_threads(threads)
    with torch.no_grad():
        t = time.time()
        for f in files:
            m(**p(images=Image.open(f).convert("RGB"), return_tensors="pt"))
    print(f"threads={threads} n={len(files)} sec_per_image={(time.time()-t)/len(files):.4f}")
