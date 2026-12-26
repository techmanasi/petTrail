# PetTrail – POC Feasibility Analysis

**Terms:** a *person-day* (pd) is one person working 8 hours; an *embedding* (fingerprint) is the list of numbers a model produces for a photo, so similar animals get similar numbers; *top-5* is how often the right animal is among the first five candidates; *mAP* is a ranking score where 100 is perfect.

Date: 2 Dec 2026 · Scope: the January 2027 championship submission (prototype, pitch deck, demo video) · Source of requirements: [`docs/requirments.md`](requirments.md)

> **Later analysis.** [`docs/feasibility/poc-feasibility.md`](feasibility/poc-feasibility.md) (checked 2 Dec 2026) supersedes this file where they differ, and records four team decisions (D1–D4: growing search radius, email and web push plus share link, UAE hosting before any real data, owner-chosen alert setting). Where this file disagrees (search-zone figures, hosting, VM price, open-set behaviour), use that file. The implementation plan is [`docs/plan.md`](plan.md); review findings are in [`docs/findings.md`](findings.md).

## 1. Verdict

**Feasible with cuts.** The core loop works with off-the-shelf parts: sighting photo → candidate match → owner confirms → trail and search zone → agent drafts alert and plan. The hard parts are elsewhere:

1. **Match quality drops on realistic photos.** With Meta's DINOv2-base and no training, the right animal is in the top 5 for 96.8% of dogs (face crops) and 98.8% of cats (everyday photos), but only 68.7% of cats in street-camera footage (§3.2). Real sightings look more like the street footage, so the product always shows the top 5 to a human, never auto-confirms, and narrows candidates by species first, with colour, place and time as soft ranking weights.
2. **Time is the binding constraint, not technology.** Counting from 13 Dec, the POC needs about 15 hours a week from each of 6 members for a 15 January deadline, and about 28 for 31 December (§7). At 8 hours a week it does not fit, so cut further or commit more time.
3. **Several requested data sources are off-limits.** Facebook and Instagram prohibit automated collection without written permission, so social-media ingestion is out of the POC (§5).

## 2. Requirements traceability

Every bullet in `docs/requirments.md`, by line number. Feasibility: **H**igh / **M**edium / **L**ow. POC: **In**, **Stub** (simplified or faked for the demo), **Out**.

| Line | Requirement (short) | Raised by | Feasibility | POC | Notes / dependency |
|---|---|---|---|---|---|
| 9 | Narrow scope to lost pets | C1 | H | In | Scope decision, agreed by the team |
| 10 | "Command HQ" with crowdsourced sightings | C1 | H | In | Owner dashboard: profile, sightings, map |
| 11 | Anyone posts geotagged animal photo | C1 | H | In | Browser GPS or EXIF; manual map pin fallback |
| 12 | Match sighting photo to lost-pet DB | C1 | M | In | Re-ID quality risk (§3) |
| 13 | Owner gets alert and checks photo | C1 | H | In | Email/web push |
| 14 | Confirm → link as sighting | C1 | H | In | Feeds trail and search zone |
| 15 | No match → unlisted pet | C1 | H | In | Stored and re-checked when new lost reports arrive |
| 16 | Movement map + estimated area | C1 | M | In | Heuristic, not a trained model (§6) |
| 17 | Example: cat local vs bird far | C1 | M | In | Species parameters (§6); birds low confidence |
| 18 | AI focus areas (heading) | C1 | – | – | Covered by lines 19–20 |
| 19 | AI: identify pet from pictures | C1 | M | In | Same as line 12 |
| 20 | AI: movement maps / where it might be | C1 | M | In | Same as line 16 |
| 21 | Hero badge gamification | C1 | H | Out | Low value for POC; later |
| 24 | Match by face, fur, physical traits | C2 | M | In | Embeddings + LLM-extracted attributes as filters |
| 25 | Live map of sightings | C2 | H | In | MapLibre + OpenFreeMap |
| 26 | Alerts to nearby residents | C2 | M | Stub | Needs a user base; demo with seeded users |
| 27 | Connect with volunteers, clinics, shelters | C2 | M | Stub | Static directory in POC (1 pd in `effort.py`); partnerships later |
| 28 | New report vs existing; else new found-pet report | C2 | H | In | Same flow as lines 12–15 |
| 31 | Pet pre-registration registry | C3 | H | Out | Deferred (2 pd in §7). Later: same form as a lost report with status "safe"; no training needed, profiles just join the gallery |
| 34 | Agent amplifies, charts, helps owner sift sightings | C4 | M | In | Agent ranks and groups sightings for the owner |
| 35 | Research demand data (sightings/day) | C4 | L | In (partial) | Counts on named public pages for the deck only. No city-level figure exists and a manual count cannot give one (`poc-feasibility.md` §3.4); do not extrapolate to Dubai |
| 36 | Situational Dubai map from social posts | C4 | L | Out | Depends on line 49 data, which is restricted (§5) |
| 37 | Inspiration: iwm.diskin.net | C4 | – | Out | Reference only |
| 40 | Image recognition, found vs lost DB | C5 | M | In | Same as line 12 |
| 41 | Open questions (heading) | C5 | – | – | Lines 42–43 |
| 42 | Assess market capability? | C5 | H | In | §8 competitor list; demand count from line 35 |
| 43 | Where are project instructions? | C5 | – | – | Needs the organisers; affects deadline (§7) |
| 46 | Primary: image recognition | C6 | M | In | Same as line 12 |
| 47 | Text-only sightings | C6 | H | In | LLM extracts attributes; matched on attributes + location/time |
| 48 | Predict location/trail by species | C6 | M | In | Same as line 16 |
| 49 | Pull posts from Reddit, Instagram, Facebook | C6 | L | Out | Meta prohibits scraping; Reddit terms unverified (§5). POC: manual paste of a post |
| 52 | C7: agreed, no requirements | C7 | – | – | – |
| 55 | Register individually, AIU name | Organiser | H | – | Process, not product. Note: 7 builders vs a reported 6-member cap, to be confirmed (§7) |

## 3. Core risk spike: pet re-identification

**Question:** can off-the-shelf image models, with no training, tell individual pets apart well enough to show an owner a useful shortlist?

**Setup** (`spikes/reid_benchmark/`)
- **Data:** DogFaceNet 224 px aligned dog faces, 1,393 dogs and 8,363 images, CC BY 4.0.
- **Protocol:** for each dog, one image is held out as the "sighting" and the rest form its profile. All profiles are searched at once, and a dog's score is its best-matching photo.
- **Models:** CLIP ViT-B/32 (LAION-400M, open_clip) and ResNet-50 (ImageNet, timm). Both run on CPU.

**Results**

| Model | Top-1 | Top-5 | mAP | CPU sec/image |
|---|---|---|---|---|
| ResNet-50 (ImageNet) | 73.65% | 87.01% | 55.42% | 0.06 |
| CLIP ViT-B/32 (LAION-400M) | 63.68% | 77.96% | 41.55% | 0.04 |
| Random guess | 0.07% | 0.36% | – | – |

**What this means**
- **Off-the-shelf matching is far better than chance but not enough on its own.** With no training, ResNet-50 ranks the right dog first 73.65% of the time and in the top 5 87.01% of the time, among 1,393 dogs. CLIP scores lower (77.96% top-5), so the generic "best" model isn't automatically the best for pets. Real use has far fewer candidates, because species, colour, location and time filters cut the pool from thousands to a handful, which should raise accuracy. Embedding takes about 0.06 s per image on CPU, so no GPU is needed for the POC.
- **These are optimistic numbers.** The images are cropped, aligned, front-facing faces. Real sightings are full-body, at a distance, in sun or at night. Collect 30–50 real UAE photos of the same animals before the demo and re-run the script on them.
- **Cats and stronger models:** tested in the extended run below (§3.2). Birds remain untested; PetFace (research-only, by request) covers parakeets.

### 3.2 Extended run: five models, dogs and cats

Run on an M1 Mac with `spikes/reid_benchmark/run_all.sh` (same protocol and seed; the ResNet-50 and CLIP dog scores reproduced the first run exactly). Full table: `spikes/reid_benchmark/results/SUMMARY.md`.

**Datasets**
- **DogFaceNet:** 1,393 dogs, aligned face crops.
- **Cat Individual Images (Kaggle):** 509 cats with at least 2 photos, 13,106 everyday phone and camera photos.
- **HelloStreetCat (Kaggle):** 67 cats with at least 2 photos, 2,800 frames from a street livestream, frontal and top-down views. This is the closest to a real sighting.

**Top-5 accuracy** (right animal among the first 5 candidates)

| Model | Dogs (faces) | Cats (everyday) | Cats (street camera) |
|---|---|---|---|
| **DINOv2-base (Meta)** | **96.8%** | **98.8%** | **68.7%** |
| DINOv2-small (Meta) | 94.8% | 98.6% | 62.7% |
| AvitoTech DINOv2-small (animal re-ID) | 83.5% | 98.4% | 67.2% |
| ResNet-50 (ImageNet) | 87.0% | 94.7% | 55.2% |
| CLIP ViT-B/32 | 78.0% | 95.5% | 55.2% |
| Random guess | 0.4% | 1.0% | 7.5% |

Top-1 for DINOv2-base: 90.0% dogs, 92.7% everyday cats, 50.8% street cats. mAP: 78.4%, 77.1%, 18.0%.

**What this means**
- **Use DINOv2-base.** It's the best on all three datasets, with no training. It is Apache-2.0 licensed, and at 0.02–0.07 s per image on an M1 GPU (batch of 64) it is fast on a GPU. On CPU, one photo at a time, `spikes/lambda_embed/results/` measured about 0.19 s (ONNX int8-safe) to 0.21 s (PyTorch) with 2 threads, which is still fine for a small server.
- **The animal-specific model didn't win.** AvitoTech's fine-tuned model came within 0.4 points of DINOv2-base on everyday cats (98.4% vs 98.8%) and lost clearly on dogs (83.5% vs 96.8%). It may also have seen some of these animals in training, so even its scores may be optimistic.
- **Realistic photos are the real test.** Street-camera cats score far lower (68.7% top-5 among only 67 cats) than tidy photos. A real sighting will look more like this, so:
  - filter by species (hard) and use colour, location and time as soft weights, because a hard filter on a wrong colour or place removes the true pet (`poc-feasibility.md` §1.4);
  - crop the animal before embedding: the POC asks the uploader to draw a crop box; an automatic detector was not tested;
  - ask owners for several photos from different angles;
  - keep the owner in the loop on every match.
- **Next test:** 30–50 real UAE photos of the same animals, run through the same script.
- **Data caveat:** Cat Individual Images is CC BY 4.0 per the page record of 2 Dec 2026 (part of it was collected from social media, so provenance is unproven). HelloStreetCat's licence is still unverified; fine for this internal test, but check before any product use.
- **Open-set caveat:** all figures here are closed-set (the right animal is always in the gallery). With half the dogs unregistered, DINOv2-small finds the right dog in the top 5 for only 42% of queries at a 1% false-alert rate (`spikes/reid_openset/`, `poc-feasibility.md` §0). `dinov2-base` has not been run open-set; the plan adds that.

## 4. Resources needed for the POC

**Infrastructure**
| Item | Choice for POC | Why |
|---|---|---|
| Database + vector search + auth + photo storage | Supabase (Postgres + pgvector). Hosted Supabase Pro is cheapest, but it has no Middle East region, so under decision D3 it is for seeded test data only; real data needs the UAE stack (+2 pd) | One service covers DB, vectors, storage and auth; Free tier's 1 GB storage is exceeded in month one (§4 costs) |
| App server + embedding worker | Decision D3: a UAE-hosted stack (`poc-feasibility.md` §2.1). The plan runs embeddings on AWS Lambda in `me-central-1`; this is **unproven** (the spike has not run on AWS) with a VM as fallback | CPU is enough: about 0.2 s per photo measured on CPU (§3.2) |
| Maps | MapLibre GL + OpenFreeMap tiles | Free, commercial use allowed, no API key; no SLA |
| LLM | Claude Haiku 5.5 for extraction, Sonnet 5.5 for agent plans | Cheap vision extraction; stronger model only for planning |
| Notifications | Email + web push | No SMS/WhatsApp costs or approvals for POC |
| Code + CI | GitHub (`techmanasi/petTrail`); workflows to be added in plan Phase 0 | Repo exists; no CI yet |

**Data**
| Item | Status | Use |
|---|---|---|
| DogFaceNet (CC BY 4.0) | Downloaded in spike | Dog re-ID benchmark |
| PetFace (research-only) | **Team must request** | Cats/birds/other pets benchmark |
| Multi-pose dog dataset (CC BY 4.0): 1,657 images of 192 dogs in different postures and perspectives | Not yet downloaded | Dog re-ID on more varied photos than face crops |
| Cat Individual Images (Kaggle): 13,536 images of 518 cats (509 cats with 2+ photos, 13,106 images, are used in §3.2) | Downloaded and benchmarked (§3.2); CC BY 4.0 | Cat re-ID benchmark |
| HelloStreetCat Individuals (Kaggle): 2,796 images of 69 cats on the Kaggle page; the 2,800-frame, 67-cat test set in §3.2 comes from the benchmark's own filtering and the counts have not been reconciled | Downloaded and benchmarked (§3.2); licence unverified | Street-sighting-style cat re-ID test |
| 30–50 real UAE pet photos, same animals in several shots, with owners' consent | **Team must collect** | Realistic match-quality check + demo scenario |
| Huang 2018 lost-cat distances (CC BY 4.0); Movebank pet-cat GPS (CC0) | Usable (see §5) | Search-zone parameters |
| OpenStreetMap data (ODbL) | Usable with attribution and share-alike for derived databases | Map context: parks, roads (optional) |
| Count of lost/found pet posts in UAE groups over a few weeks | **Team must collect** (manual, public counts only) | Demand slide |

**Models & APIs:** DINOv2-base (Apache-2.0; chosen in §3.2) with DINOv2-small as the fallback the later study uses. MegaDescriptor was tested and rejected (64.6% top-5 on dogs, CC BY-NC 4.0). Claude API key with a spend cap.

**People & partnerships** (roles decided by the team)
- Skills: frontend/maps, backend/API, ML matching, agent/LLM orchestration, privacy/security review, deck/video.
- **One friendly partner** (a rescue group, shelter or vet clinic) to supply consented photos and a quote for the deck. Not required to build, but strengthens the pitch.
- Championship mentors for a scope review this month.

**Legal / compliance**
- Consent screen and privacy notice in English and Arabic (UAE PDPL; §5).
- Public sighting locations shown approximately; owners' contact via in-app relay, never phone numbers.

### Monthly running cost (pilot volume)

Assumptions: 100 lost reports and 1,000 sightings a month (`spikes/cost_model/cost_model.py`).

| Item | USD / month |
|---|---|
| Sighting photo/text extraction (Haiku 5.5) | $0.32 |
| Lost-report extraction (Haiku 5.5) | $0.07 |
| Agent alerts and search plans (Sonnet 5.5) | $6.00 |
| Supabase Pro (DB, vectors, storage, auth) | $25.00 |
| Map tiles (OpenFreeMap) | $0.00 |
| Embeddings (self-hosted on VM) | $0.00 (a Lambda path would add invocation, S3 and ECR lines that this model does not price) |
| Real data under decision D3 (self-hosted UAE stack) | about $94.96 a month per `poc-feasibility.md`; not yet in this model |
| **Total** | **$31.39** + a VM at €16.99–19.99 (Hetzner CPX22; the €5.49 and €5.99 sizes were listed as unavailable on 2 Dec) |

New photo storage is about 1.61 GB a month, above the Supabase Free tier's 1 GB.

The LLM is a small share; the fixed Supabase Pro fee dominates. A one-off demo can run on Supabase Free if photos are kept under 1 GB.

## 5. Licences, terms and privacy

| Source | Verdict for POC | Primary source |
|---|---|---|
| DogFaceNet dataset | **Usable**, CC BY 4.0 (credit the authors) | [Zenodo record](https://zenodo.org/records/12578449) |
| PetFace dataset | **Research-only**: OK for benchmarking, not for a product | [PetFace page](https://dahlian00.github.io/PetFacePage) |
| Multi-pose dog dataset | **Usable**, CC BY 4.0 (credit the authors) | [Mendeley Data record](https://data.mendeley.com/datasets/v5j6m8dzhv/1) |
| Cat Individual Images | **Usable**, CC BY 4.0 (credit the author), read from the Kaggle page on 2 Dec 2026 (`docs/feasibility/evidence/page-records-2026-12-02.md`). Part of the set was collected from social media, so provenance of that subset is unproven | [Kaggle page](https://www.kaggle.com/datasets/timost1234/cat-individuals) |
| HelloStreetCat Individuals | **Unverified**: no dataset licence in the paper (its CC BY-NC-SA 4.0 covers the paper only); check the Kaggle page | [Kaggle page](https://www.kaggle.com/datasets/tobiastrein/heellostreetcat-individuals), [paper](https://arxiv.org/abs/2501.02112) |
| DINOv2-base / DINOv2-small (Meta) | **Usable**, Apache-2.0 per the Hugging Face model cards; training-data terms not reviewed | [dinov2-base](https://huggingface.co/facebook/dinov2-base), [dinov2-small](https://huggingface.co/facebook/dinov2-small) |
| AvitoTech DINOv2-small animal re-ID | **Unverified**: licence not checked; benchmarked only, not chosen | [model page](https://huggingface.co/AvitoTech/DINO-v2-small-for-animal-identification) |
| MegaDescriptor (T-224, L-384) | **Excluded**: CC BY-NC 4.0, non-commercial; also scored lower | [MegaDescriptor-T-224](https://huggingface.co/BVRA/MegaDescriptor-T-224) |
| Movebank "Pet Cats" (US reference data) | **Usable**, CC0 (the record's `dc.rights` field is "CC0 1.0 Universal"; the web page renders it with JavaScript) | [Movebank record](https://datarepository.movebank.org/items/e4782ade-e1b7-4fc9-9e48-fc8416d46c70), [record metadata](https://datarepository.movebank.org/server/api/core/items/e4782ade-e1b7-4fc9-9e48-fc8416d46c70) |
| Huang et al. 2018 (lost cats) | **Usable** as a cited source of figures | [Article](https://pmc.ncbi.nlm.nih.gov/articles/PMC5789300) |
| open_clip code and weights | **Usable** for the POC: the repo is MIT. Review the weights' training-data terms before production | [open_clip LICENSE](https://github.com/mlfoundations/open_clip/blob/main/LICENSE) |
| timm ResNet-50 ImageNet weights | **Usable** for the POC: timm is Apache-2.0. The weights' licence terms were not checked here, so review before production | [timm LICENSE](https://github.com/huggingface/pytorch-image-models/blob/main/LICENSE) |
| Facebook / Instagram posts | **Prohibited** without Meta's prior written permission; Platform APIs are the only allowed programmatic access | [Meta Automated Data Collection terms](https://developers.facebook.com/docs/development/terms-and-policies/automated-data-collection/) |
| Reddit posts | **Prohibited for the POC until reviewed**: the terms page could not be opened from this environment, so treat automated use as not allowed until the team reads the terms and registers an app | [Reddit Data API terms](https://redditinc.com/policies/data-api-terms) |
| OpenStreetMap standard tiles | **Not for production**: no SLA, heavy use can be blocked | [OSMF tile policy](https://operations.osmfoundation.org/policies/tiles/) |
| OpenFreeMap tiles | **Usable**, free, commercial use allowed, attribution required, no SLA | [openfreemap.org](https://openfreemap.org/) |

**UAE PDPL (Federal Decree-Law No. 45 of 2021)** – not legal advice; confirm with counsel before launch.
- Personal data explicitly includes **images and geographical location**, so sighting photos, GPS points and owner contacts are all in scope.
- **Consent** must be specific and unambiguous, and there is no "legitimate interests" basis. Ask for consent at report and sighting time.
- **Cross-border transfer** is restricted (article numbers per secondary sources, not checked against the official text) to adequate jurisdictions or listed exceptions such as express consent. The 30–50 real owner photos in §4 are real personal data, so "demo data only" does not apply to them: they need consent that covers hosting outside the UAE, or must stay on a local script. Decision D3 (`poc-feasibility.md`) is UAE hosting before any real data is accepted. Hosted Supabase has no Middle East region. Anthropic, email, push and tile providers may also sit outside the UAE (open question B11, needs a lawyer). Photos can show bystanders and number plates, and there is no legitimate-interests basis; blurring is deferred in `effort.py`, so the POC should tell finders not to upload identifiable people and strip EXIF after reading GPS.
- DIFC and ADGM have their own regimes.

Sources: [UAE legislation portal](https://uaelegislation.gov.ae/en/legislations/1972/download), [Herbert Smith Freehills summary](https://www.hsfkramer.com/ja/insights/2021-12/new-data-protection-law-introduced-in-the-uae-%E2%80%93-10-key-takeaways), [US trade.gov note](https://www.trade.gov/market-intelligence/united-arab-emirates-allows-cross-border-data-flows-personal-data).

## 6. Search-zone heuristic

No public dataset of lost-pet trajectories was found, so the POC uses a transparent rule: a circle around the last confirmed sighting (or the last-seen point) whose radius grows with time up to a species cap. Each new confirmed sighting re-centres the circle and resets the clock.

| Species | Start radius | End radius | Growth | Basis |
|---|---|---|---|---|
| Cat, indoor-only | 39 m (median) | 137 m (75th percentile) | to the end over 7 days | [Huang 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5789300): indoor-only median 39 m, IQR 9–137 m |
| Cat, with outdoor access | 300 m (median, indoor-outdoor) | 1,609 m (75th percentile) | 7 days | Huang 2018. The percentile end point misses roughly a quarter of outdoor cats; the 7-day period is an **assumption** tied to the paper's "search thoroughly in the first week" advice |
| Cat, unknown | 50 m (median) | 500 m (75% of all cats found within) | 7 days | Huang 2018 |
| Dog | 122 m (400 ft; 42% of returned strays) | 1.6 km (70% within 1 mile) | 3 days | [Kremer 2021](https://www.frontiersin.org/journals/veterinary-science/articles/10.3389/fvets.2021.669428/full), one US shelter; the 3-day period is an **assumption** |
| Bird and other | no circle | no circle | – | No study found; show "no predicted area; alert widely" and rely on community alerts |

These are the values of decision D1 in `poc-feasibility.md` §1.6, which replaces the earlier table in this section (137 m was misread as a distance travelled; it is the indoor-only 75th percentile). The 1.6 km dog start, 5 km dog cap and the 2–10 km bird circle that this file used before had no source.

Weighting inside the circle (parks, quiet streets over highways, using OSM) is an **assumption** to tune later. Every reunion produces a real trajectory, so the team's own data replaces these numbers over time.

## 7. Timeline and capacity

From `spikes/cost_model/effort.py` (edit its assumptions and re-run):

```
start 2026-12-13, deadline 2027-01-15, team 6
weeks available           4.7
capacity (person-days)    22.6
POC scope effort          38 pd (+15% overhead = 43.7 pd)
deferred scope effort     25 pd
POC fits: False  (slack -21.1 pd)
hours/week per member needed for POC scope: 15.4
```

The first version of this study counted capacity from 3 Dec (29.5 pd, 10 h/week). That time is gone, so the model now starts on 13 Dec (`--start` changes it), and the POC scope grew from 32 to 38 pd after adding the summary report (1), the static directory stub (1), the self-hosted UAE stack of decision D3 (2) and the Lambda measurement, write-back and open-set threshold work (2). `effort.py` also prints a sensitivity table. Key rows (slack in pd; negative means it does not fit):

| Deadline | Team | Holiday loss | Slack | h/week needed |
|---|---|---|---|---|
| 31 Dec 2026 | 6 | 20% | -31.4 | 28.3 |
| 15 Jan 2027 | 6 | 20% | -21.1 | 15.4 |
| 15 Jan 2027 | 6 | 0% | -15.4 | 12.4 |
| 15 Jan 2027 | 7 | 0% | -10.7 | 10.6 |
| 31 Jan 2027 | 6 | 20% | -10.1 | 10.4 |
| 31 Jan 2027 | 6 | 0% | -1.7 | 8.3 |

With 6 people the "does not fit" verdict holds in every scenario. Only with 7 people and a 31 January deadline does it fit, at 0% and 10% holiday loss (+5.3 and +0.4 pd); see the full table printed by `effort.py`. Before the 3 Dec start was corrected, the margin at no holiday loss was +0.06 pd, which is why the earlier verdict looked fragile.

**Assumptions to replace with real numbers:**
- **Deadline.** The saved official championship page (updated 24 Nov 2026, `docs/create-ai-agents-championship.md:42-43`) says registration closes and submission is due in "January 2027", with no day. The 7 Oct 2026 launch release said registration closes "in December 2026"; treat that as a registration risk, not a submission date. The model assumes 15 Jan 2027 and prints 31 Dec and 31 Jan cases.
- **Team:** 6 members at 8 h/week, with 20% lost to holidays and 15% coordination overhead.
- **Team size:** the official page states "maximum team size: 6" (`docs/create-ai-agents-championship.md:61`). The WhatsApp group has 7 builders, so the team must decide who is on the team entry and who enters individually (or is dropped); confirm the registration route with Organiser.

**Critical path:** intake app → embedding + vector search → match review → trail map + search zone → agent actions → demo scenario → video. The deck can be done in parallel from week 2.

**Cut list with savings** (person-days, before the 15% overhead): scripted, non-live agent plan ≈2; one notification channel ≈1; minimal deck and one-take video ≈2; drop the static directory ≈1; English-only consent ≈0.5. These total about 6.5 pd, which does not close the 21 pd gap at 8 h/week. The real choices are more hours per week (about 15), a 31 January deadline, or a smaller scope than the requirements list.

## 8. Top risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | Match quality too low on real sighting photos | Med | High | Always show top 5 + owner confirms; filter by species/colour/location/time; test real photos early; DINOv2-base is already the chosen model (MegaDescriptor was rejected), so if it fails on real photos fall back to a filtered list with human review |
| 2 | Not enough team time before deadline | High | High | Trimmed scope (§2), weekly check against `effort.py`, cut list ready |
| 3 | Requested data sources are off-limits (Meta prohibits scraping; Reddit unreviewed) | High | Med | Manual paste of a post into PetTrail; no automated social ingestion in the POC |
| 4 | Cold start: no sightings data at launch | High | Med (POC) / High (product) | Seeded demo scenario; partner with one rescue group; manual post paste |
| 5 | Privacy/PDPL issues with photos and locations | Med | High | Consent, approximate public locations, contact relay, UAE hosting for production |
| 6 | Scams ("I found your pet, send money") | Med | Med | In-app chat only, no phone numbers, report button |
| 7 | Deadline earlier than assumed, or team over a 6-member cap | Med | High | Confirm both with the organisers this week |

**Market context:** existing apps back the need. UAE: [Where My Paws At](https://apps.apple.com/bg/app/id6444312091) and [PetTribe](https://apps.apple.com/app/id6760129619). Saudi Arabia: [Tbani](https://appadvice.com/app/tbani-d8-aa-d8-a8-d9-86-d9-8a/6751329027). Gulf: [PetCare AI](https://apps.apple.com/app/id6775739913). US benchmark: [Petco Love Lost](https://www.aaha.org/trends-magazine/publications/how-ai-facial-recognition-is-bringing-lost-pets-home/), which does AI photo matching. None of the regional app listings mention photo matching; their lost-pet features are alerts, flyers and QR tags.

## 9. Reproduce

```
# Re-ID benchmark (needs Python 3.10+, ~1 GB download)
cd spikes/reid_benchmark && see README.md

# Cost and effort models (no dependencies)
python spikes/cost_model/cost_model.py
python spikes/cost_model/effort.py
```

## 10. How this study was done

**Approach.** The study was run through the lens of an ML solutions architect scoping a computer-vision re-identification POC:
- **De-risk the hardest unknown first.** Can off-the-shelf models tell individual pets apart? That question was answered with a benchmark that actually runs (§3), not an opinion. The rest of the product is ordinary web engineering.
- **Start from primary sources.** Requirements were traced line by line from `docs/requirments.md`. Every licence or terms verdict links to the source's own page. Prices come from vendor pricing pages, with the date checked.
- **Keep it deeper, not bigger.** The study did not cover building the product, branding, the pitch deck, team roles (decided by the team), the business model or integrations.
- **Make numbers reproducible.** Costs and effort are computed by scripts whose inputs are listed, so the team can change an assumption and re-run.

**Acceptance criteria** the study was held to:
1. Every requirement bullet in `docs/requirments.md` appears in the traceability matrix.
2. The re-ID benchmark runs end to end from the documented commands and reproduces top-1/top-5/mAP within ±1 point.
3. Every dataset or data source has a verdict (usable / research-only / prohibited) with a link to its primary source.
4. Cost figures come from a script with listed inputs and sourced, dated unit prices, and the totals match the report.
5. Each search-zone parameter cites a source figure or is labelled an assumption.
6. The effort total fits capacity before the deadline, or the report says it doesn't and what to cut.
7. There is a clear overall verdict with the top 3 risks.

**Independent review.** A reviewer agent on a different model (Claude Sonnet; the study was written with Claude Opus) received only the goal, the criteria and the deliverables. It re-ran the scripts and checked sources itself.

| # | Verdict | Notes |
|---|---|---|
| 1 | PASS | All 33 bullet lines matched to matrix rows |
| 2 | PASS | Full re-run reproduced every metric exactly |
| 3 | FAIL (partial) | Reddit had no clear verdict; Movebank CC0 couldn't be confirmed from the web page |
| 4 | PASS | Re-run totals matched; prices re-checked against live pages |
| 5 | FAIL (partial) | Huang's 1,609 m was used as a maximum, but it's a 75th-percentile figure |
| 6 | PASS | Re-run matched; the report states the shortfall and cuts |
| 7 | PASS | Verdict and risks present; the summary and risk table didn't line up |

**Fixed after review:**
- Reddit is now "prohibited for the POC until reviewed".
- The Movebank CC0 verdict links to the record's metadata, which states CC0.
- The 1,609 m cap is labelled as an assumption.
- The conflicting deadline sources (December vs January) were added, with a 31 December scenario in `effort.py`.
- The team-size cap is sourced and marked for confirmation.
- The summary and risk table are aligned, the competitor claims are sourced, and the pet registry is marked consistently.

The review was **not re-run** after these fixes.

**Limits of this study:**
- **Network limits in the first run.** In the first analysis environment Hugging Face, Kaggle and Zenodo were blocked, so only ResNet-50 and CLIP on dogs could be run (§3). DINOv2 and the cat datasets were run later on an M1 Mac (§3.2), and MegaDescriptor in `spikes/reid_openset/`. Still untested: birds, MegaDescriptor-L, MiewID, and any detector. Reddit's terms page was blocked.
- **Optimistic test images.** The benchmark uses aligned dog-face crops. Real sighting photos haven't been tested.
- **Unconfirmed planning inputs.** Team capacity (8 h/week), the deadline (15 Jan 2027) and pilot volumes are assumptions until the team and organisers confirm them.
- **Not legal advice.** The PDPL notes summarise secondary sources; confirm with counsel before launch.
