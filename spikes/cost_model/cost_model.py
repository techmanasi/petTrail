#!/usr/bin/env python3
"""PetTrail POC monthly cost model. Every input is listed here; edit and re-run.

Run: python cost_model.py   (prints a table and writes cost_model_output.json)
Prices checked 2026-12-02 from the sources noted next to each value.
"""
import json, math
from pathlib import Path

# ---------- Volume assumptions for a POC / small pilot (assumptions, not data) ----------
LOST_REPORTS_PER_MONTH = 100       # owners reporting a lost pet
PHOTOS_PER_LOST_REPORT = 3
SIGHTINGS_PER_MONTH = 1000         # public sighting submissions
SIGHTING_PHOTO_SHARE = 0.8         # 20% are text-only descriptions
AGENT_PLANS_PER_REPORT = 3         # initial alert + search plan, then 2 updates
AVG_PHOTO_MB = 1.5                 # assumed JPEG size after client-side resize to <=1092 px (same limit as the token model below)

# ---------- Token assumptions ----------
def visual_tokens(w, h):
    # Claude vision: ceil(w/28) * ceil(h/28); images above 1092x1092 are downscaled
    # Source: https://platform.claude.com/docs/en/build-with-claude/vision
    return math.ceil(w / 28) * math.ceil(h / 28)

IMG_TOKENS = visual_tokens(1092, 1092)            # = 1521, we resize uploads to <=1092px
SIGHTING_EXTRACT = {"in": IMG_TOKENS + 700, "out": 250}           # species/colour/markings JSON
REPORT_EXTRACT = {"in": PHOTOS_PER_LOST_REPORT * IMG_TOKENS + 800, "out": 400}
AGENT_PLAN = {"in": 4000, "out": 1200}             # alert text + search plan

# ---------- Unit prices (USD unless noted) ----------
# Claude API, https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-02)
HAIKU = {"in": 0.10 / 1e6, "out": 0.50 / 1e6}      # Haiku 5.5, prompts <=100K tokens
SONNET = {"in": 2.00 / 1e6, "out": 10.00 / 1e6}    # Sonnet 5.5
# Supabase Pro, https://supabase.com/pricing (checked 2026-12-02): $25/mo, 8 GB DB, 100 GB storage, 250 GB egress
SUPABASE_PRO_USD = 25.0
SUPABASE_FREE_STORAGE_GB = 1.0
# Hetzner CPX22 EUR 16.99 (Helsinki) to 19.99 (Nuremberg) per month, the cost-optimised CX23 at EUR 5.99; both were listed as unavailable on 2026-12-02
# (docs/feasibility/poc-feasibility.md). The VM is reported separately and is NOT included in the USD total.
VM_EUR = 16.99
# OpenFreeMap tiles: free, commercial use allowed, no SLA, https://openfreemap.org/ (checked 2026-12-02)
MAP_TILES_USD = 0.0
# Image embeddings: self-hosted on the VM CPU (see spikes/reid_benchmark results for sec/image)
EMBEDDING_USD = 0.0


def llm_cost(n, tokens, price):
    return n * (tokens["in"] * price["in"] + tokens["out"] * price["out"])


def main():
    photo_sightings = SIGHTINGS_PER_MONTH * SIGHTING_PHOTO_SHARE
    text_sightings = SIGHTINGS_PER_MONTH - photo_sightings
    lines = {
        "llm_sighting_extraction_haiku": llm_cost(photo_sightings, SIGHTING_EXTRACT, HAIKU)
        + llm_cost(text_sightings, {"in": 700, "out": 250}, HAIKU),
        "llm_lost_report_extraction_haiku": llm_cost(LOST_REPORTS_PER_MONTH, REPORT_EXTRACT, HAIKU),
        "llm_agent_plans_sonnet": llm_cost(LOST_REPORTS_PER_MONTH * AGENT_PLANS_PER_REPORT, AGENT_PLAN, SONNET),
        "database_and_storage_supabase_pro": SUPABASE_PRO_USD,
        "map_tiles_openfreemap": MAP_TILES_USD,
        "embeddings_self_hosted": EMBEDDING_USD,
    }
    storage_gb = (LOST_REPORTS_PER_MONTH * PHOTOS_PER_LOST_REPORT + photo_sightings) * AVG_PHOTO_MB / 1024
    usd_total = sum(lines.values())
    out = {
        "inputs": {
            "lost_reports_per_month": LOST_REPORTS_PER_MONTH,
            "sightings_per_month": SIGHTINGS_PER_MONTH,
            "image_tokens_per_photo": IMG_TOKENS,
        },
        "monthly_usd": {k: round(v, 2) for k, v in lines.items()},
        "monthly_usd_total": round(usd_total, 2),
        "monthly_eur_vm": VM_EUR,
        "new_photo_storage_gb_per_month": round(storage_gb, 2),
        "supabase_free_tier_enough_for_storage": storage_gb <= SUPABASE_FREE_STORAGE_GB,
    }
    for k, v in out["monthly_usd"].items():
        print(f"{k:40s} ${v:>8.2f}")
    print(f"{'TOTAL (USD)':40s} ${out['monthly_usd_total']:>8.2f}  + EUR {VM_EUR} VM")
    print(f"new photo storage/month: {out['new_photo_storage_gb_per_month']} GB")
    Path(__file__).with_name("cost_model_output.json").write_text(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
