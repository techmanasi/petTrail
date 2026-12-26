# PetTrail: POC feasibility analysis

All web sources were checked on **2026-12-02** unless a row says otherwise. Requirements are cited by line number (`L12`) from [`docs/requirments.md`](../requirments.md). Unless a row cites a live page, championship facts come from [`docs/create-ai-agents-championship.md`](../create-ai-agents-championship.md). Scripts: [`spikes/reid_openset/`](../../spikes/reid_openset/), [`spikes/poc_cost/cost.py`](../../spikes/poc_cost/cost.py).

## 0. Verdict

**A POC is feasible if it is a human-in-the-loop shortlist, not automatic identification.**

- On aligned dog-face crops, a small free model (DINOv2-small) puts the right dog in the top 5 for 94.76% of queries among 1,393 dogs. When half the dogs are *not* registered and only 1% of those may raise a false alert, it flags the right dog (in the top 5) for only 42.25% of registered ones.
- Street photos, cats and birds were **not tested**. No Dubai data exists in this analysis.
- No GPU and no model training are needed. With the chosen UAE hosting, demo-scale running cost is about USD 95 a month.
- Four team decisions are applied (§4.2): a growing search radius, email and web push with a share link, UAE hosting before any real data, and an owner-chosen match-alert setting.
- Automated collection from Facebook is not allowed without Meta's written permission, Instagram access needs App Review, and Reddit terms could not be read.
- The binding unknowns are outside engineering: the submission day, who is on the team and for how many hours, and access to real photos.

### Blocking questions (nothing below invents an answer)

| # | Question | Why it blocks | Known from supplied documents |
|---|---|---|---|
| B1 | Which day in January 2027 is the submission? | Sets scope | Registration closes and submission is due in "January 2027"; no day. The [live championship page](https://www.dubaichamberdigital.com/en/create-ai-agents) (not the saved notes) also has "Nov-Dec" wording that conflicts |
| B2 | Who is on the team? | Cap is 6 | Seven people made or endorsed suggestions (L8–L52) and an organiser is also named (L55) |
| B3 | Skills and weekly hours per member | Capacity | Not supplied |
| B4 | Budget and existing cloud or API credits | Hosting choice | Not supplied |
| B5 | Judging criteria and weights | Prioritisation | Not published. Stages name customer need, business potential and measurable impact |
| B6 | Does AI Underground have its own instructions (L43)? | May add rules | Not supplied |
| B7 | The original WhatsApp thread | Check nothing was lost in the summary | Not supplied |
| B8 | Real Dubai lost/found photo pairs and consented team pet photos | Only realistic accuracy test | None supplied |
| B9 | Expected number of demo users | Cost and alerts | Not supplied |
| B10 | Do the entry terms on the [register page](https://www.dubaichamberdigital.com/en/create-ai-agents-register-your-interest) (updated 25 Nov 2026, read 2026-12-02) apply to this team? It says entrants are "not required to hold a trade license"; "A summary report must be attached to the AI Agent"; participants "will bear any costs related to their participation"; "Finalists must attend the final ceremony physically in Dubai", subject to security clearance; winners "must establish a Dubai-based company or have an existing Dubai-based company with a valid trade license" | Submission contents, money, eligibility | Recorded as notes in the saved championship file; not yet confirmed by the organisers |
| B11 | With data hosted in the UAE, may real users' data still go to processors that may be outside it (Claude API, email provider, push services, map tile host)? | Decides whether the agent and alerts can run on real data | Not supplied. Needs a lawyer |

---

## 1. Pass: computer vision / ML re-identification

### 1.1 Verdict per ML requirement

| Requirement | Lines | Verdict | Evidence | Cheapest experiment that settles it |
|---|---|---|---|---|
| Photo matching: sighting against lost and registered pets | L12, L19, L24, L28, L31, L40, L46 | **Feasible with limits** for dogs (shortlist + owner confirms). Cats and birds: **unverified** | §1.3 | §1.5 field test |
| Compare each report with existing ones; else new found-pet report | L14, L15, L28 | **Feasible with limits**: "no match" must be an owner or threshold decision; the model cannot prove an animal is unlisted | Open-set results, §1.3 | Same test, false-alert columns |
| Identification by face, fur pattern, physical features | L24 | **Feasible with limits**: embeddings give similarity; they do not report which feature matched | Only face crops tested | Field test on full-body crops |
| Text-only description matching | L47 | **Feasible with limits** as an attribute filter and hint. Identifying one pet from text: **unverified**, do not promise it | No dataset or study was found or run | 20 consented pets; 3 people each write a description from a photo not in the profile; count how often the true pet is in the top 5 (random = 25%) |
| Movement map from confirmed sightings | L16, L20, L25 | **Feasible** (plotting, not ML) | – | – |
| Predicted search area at a given time | L16, L17, L20, L48 | **Feasible with limits**: a radius that grows with time (decision D1). The end distances are cited; **the growth rate is an assumption**. A learned trail: **not feasible for POC** (no trajectory data of lost pets was found) | §1.6 | Collect 20 reunion cases (species, hours missing, distance) from a rescue partner; count the share inside the circle for that elapsed time |
| Agent sifting and ranking sightings | L34 | **Feasible with limits**: rank by embedding score after filters; the agent explains and drafts, it does not decide identity | §1.3 | Field test |
| Map of recent social posts (extraction of animal posts) | L36, L49 | **Not feasible for POC** as an automated feed (access, §2.7) | – | – |

Breed or species classification and "looks similar" are **not** identification. Every number below is individual-level retrieval, except where a row says AUC.

### 1.2 Datasets and models

**Datasets**

| Dataset (URL) | Licence | Size | Species | Use |
|---|---|---|---|---|
| [DogFaceNet, Zenodo](https://zenodo.org/records/12578449) ([code](https://github.com/GuillaumeMougeot/DogFaceNet), MIT) | CC BY 4.0 | 224 px aligned set: 75,571,850 B, 1,393 dogs, 8,363 images (counted after download). Large set 1,763,627,165 B, 2,522 folders, "not fully curated" | Dog faces | **Run here** |
| [Cat Individual Images, Kaggle](https://www.kaggle.com/datasets/timost1234/cat-individuals) ([page record](evidence/page-records-2026-12-02.md)) | CC BY 4.0 | "13536 images of 518 cats" (the file explorer shows 509 folders); 11.25 GB; mostly Taiwanese shelters, some social media | Cats | Best cat candidate. **Not downloaded or run** (needs a Kaggle account and the user's approval to download) |
| [PetFace](https://dahlian00.github.io/PetFacePage) ([paper](https://arxiv.org/html/2407.13555v2)) | "for research purposes only"; access by request form | 257,484 individuals, 13 families (page); 1,012,934 images, 319 breeds (paper) | Includes cats and dogs. The paper (§5.1) calls 113,592 (cat) and 46,755 (dog) "the number of the test classes", while its Table 4(b) lists 46,755 dog individuals; per-family totals are **not settled** | Not obtained |
| [WildlifeReID-10k, Kaggle](https://www.kaggle.com/datasets/wildlifedatasets/wildlifereid-10k) ([paper](https://openaccess.thecvf.com/content/CVPR2025W/FGVC/papers/Adam_WildlifeReID-10k_Wildlife_re-identification_dataset_with_10k_individual_animals_CVPRW_2025_paper.pdf), [page record](evidence/page-records-2026-12-02.md)) | "Other": its licence file prohibits commercial use and re-upload; per-source licences include CC BY 4.0, CC BY-SA, CC BY-NC-SA 4.0, CDLA-Permissive, MIT, NC-Government, "Other" and "None" | "more than 140k images of 10k individual animals", 37 source datasets; 26.76 GB | Mostly wildlife; includes cats and dogs | Not run |
| [WildlifeDatasets toolkit](https://github.com/WildlifeDatasets/wildlife-datasets) | AGPL-3.0 (code); each dataset keeps its own | Loader library, not a dataset | Many | Optional |

**Models**

| Model (URL) | Licence | Weights | Training / species coverage | Status |
|---|---|---|---|---|
| [facebook/dinov2-small](https://huggingface.co/facebook/dinov2-small) | Apache-2.0 | 88,249,960 B | Generic vision, no pet-identity training | **Run** |
| [timm/resnet50.a1_in1k](https://huggingface.co/timm/resnet50.a1_in1k) | Apache-2.0 | 102,469,840 B (safetensors) | ImageNet-1k, generic | **Run** (generic baseline) |
| [timm/vit_base_patch32_clip_224.laion400m_e32](https://huggingface.co/timm/vit_base_patch32_clip_224.laion400m_e32) | MIT | 605,143,284 B (open_clip file) | LAION-400M image-text, generic | **Run** (generic baseline) |
| [BVRA/MegaDescriptor-T-224](https://huggingface.co/BVRA/MegaDescriptor-T-224) | **CC BY-NC 4.0** | 204,267,588 B, 28.3 M parameters | "All available re-identification datasets" (animal) | **Run** |
| [BVRA/MegaDescriptor-L-384](https://huggingface.co/BVRA/MegaDescriptor-L-384) | **CC BY-NC 4.0** | 1,935,177,938 B, 228.8 M parameters, 384 px | Same | Unverified (not run) |
| [conservationxlabs/miewid-msv3](https://huggingface.co/conservationxlabs/miewid-msv3) | **No licence stated** | 205,809,924 B, 51.11 M parameters, 440 px | 64 wildlife species | Unverified (not run; needs `trust_remote_code`) |
| [google/siglip-base-patch16-224](https://huggingface.co/google/siglip-base-patch16-224) | Apache-2.0 | 812,672,320 B | Generic image-text | Unverified (not run) |
| [openai/clip-vit-base-patch32](https://huggingface.co/openai/clip-vit-base-patch32) | No licence tag; card puts deployed use out of scope | about 605 MB | Generic image-text | Unverified (not run; LAION CLIP used instead) |

### 1.3 Test run on a public sample

Script: [`spikes/reid_openset/reid_eval.py`](../../spikes/reid_openset/reid_eval.py), raw output `reid_eval_results.json`, run commands in its README. Seed 1234.

**Protocol.** One random image per dog is the query; its other images are the gallery; a dog's score is its best cosine similarity. *Closed set:* Recall@k with every query's dog enrolled. *Open set:* 20 random trials, half the dogs removed from the gallery; the threshold is set so that a given share of unenrolled queries raise an alert; "found@5" is the share of enrolled queries whose true dog is in the top 5 **and** scores above the threshold.

**All 1,393 dogs, 6,970 gallery images**

| Model | R@1 | R@5 | R@10 | found@5, 1% false alerts | 10% | 30% |
|---|---|---|---|---|---|---|
| Random | 0.07 | 0.36 | 0.72 | – | – | – |
| ResNet-50 (generic) | 73.65 | 87.01 | 91.67 | 18.89 | 47.90 | 65.88 |
| CLIP B/32 LAION (generic) | 63.68 | 77.96 | 82.99 | 24.73 | 40.88 | 55.50 |
| MegaDescriptor-T-224 | 50.97 | 64.61 | 69.63 | 6.16 | 15.55 | 38.21 |
| **DINOv2-small** | **86.65** | **94.76** | **97.13** | **42.25** | **65.70** | **79.91** |

**DogFaceNet authors' 139 test identities, 558 gallery images:** DINOv2-small R@1 94.96, R@5 100; found@5 74.93 / 86.38 / 96.38. ResNet-50 83.45 / 99.28; found@5 55.65 / 79.71 / 88.26. CLIP 79.14 / 91.37; MegaDescriptor-T 64.03 / 76.98. Random R@1 0.72, R@5 3.60.

**How far to trust this**
- Images are aligned, front-facing face crops, often from the same session as the gallery. The split is by image, not by day, device or lighting, so **no cross-condition claim can be made**. Expect lower numbers on street photos.
- Nothing was trained, so no identity leaked from training into the generic models. MegaDescriptor's training mix may include dog identity data; that was not checked.
- MegaDescriptor-T scoring below the generic models is unexplained. Preprocessing follows its model card. Test it again on local photos before dropping or adopting it.
- Published PetFace figures are a different protocol and must not be compared with the table: seen-identity Top-1 with ArcFace is 54.29% (cat) and 77.86% (dog); unseen-identity **verification AUC** is 87.30 / 93.75 for MegaDescriptor and 81.58 / 97.18 for an ImageNet model (cat / dog).
- DogFaceNet's repository claims 92% open-set accuracy on 48 unknown dogs for its own trained model; not reproduced.

### 1.4 Matching pipeline for the POC

1. **Crop** the animal. The POC asks the uploader to draw a box. An automatic detector was **not selected or tested** here.
2. **Embed** the crop (DINOv2-small, the best tested and Apache-2.0).
3. **Filter before ranking:** species (hard), then time since lost, distance and colour as **soft** weights. A hard filter on a wrong colour or location removes the true pet.
4. **Show the owner the top 5.** Never auto-confirm.
5. **Alert policy:** the owner picks a match-alert setting when reporting (decision D4, §2.6). The default pushes above the 10%-false-alert threshold and queues the rest. Thresholds must be re-measured on local photos; the cosine values in the results file do not transfer. The measured rates are over a whole gallery, so they are not each owner's personal false-alert rate.

### 1.5 POC pass threshold (proposed, needs team agreement)

| Item | Value |
|---|---|
| Gallery | 50 dog identities: as many consented local dogs as possible (target 30), the rest DogFaceNet distractors |
| Queries | At least 60 photos of local dogs, taken on a **different day and a different phone** from their gallery photos, full-body allowed, cropped |
| Pass | **Recall@5 ≥ 70%** (random = 10%) **and** at least the ResNet-50 baseline on the same queries |
| Reported, not a pass gate | found@5 at 10% false alerts. Each trial enrols 25 of the 50 dogs; with about 30 local query dogs only about 15 (about 30 photos) are unenrolled, so the threshold rests on about 3 photos. Treat it as rough until there are far more local dogs |
| Precision of the estimate | At n=60 and p=0.7, 95% half-width = 1.96 × √(0.7 × 0.3 / 60) = ±11.6 points; queries from the same dog are correlated, so the real uncertainty is wider |
| Measure | `reid_eval.py --query-tag q_` (README in the script folder) |
| If it fails | Fall back to the filtered list plus human review (§3.6) |

Caveat: studio-like face-crop distractors are easier to reject than other street photos, which flatters the score. Run cats separately with their own gallery; there is no cat threshold until the Kaggle set or local cats are run.

The thresholds are judgement calls, not derived from a study.

Folders with fewer than 2 photos are silently ignored, so check that the output reports 50 identities.

The script's field-test mode was checked on a 50-dog DogFaceNet copy (R@5 100%, expected for aligned faces). That checks the mechanics only.

### 1.6 Movement and search area

**Cats**: [Huang et al. 2018, *Animals* 8(1):5](https://pmc.ncbi.nlm.nih.gov/articles/PMC5789300) (CC BY 4.0), online survey of 1,210 missing cats.

| Figure | Value |
|---|---|
| Found alive, distance known (n=477) | median 50 m, IQR 9–500 m, maximum 25 km |
| "75% of cats were found within 500 m of the point of escape." | all cats |
| Indoor-only (n=164) | median 39 m, IQR 9–137 m |
| Indoor-outdoor (n=150) | median 300 m, IQR 14–1,609 m |
| Outdoor-only (n=15, very small) | median 183 m, IQR 9–1,609 m |
| Cumulative recovery | 34% by day 7, 50% by day 30, 56% by day 61, 61% by day 365 (the paper's discussion states the 7-day figure inconsistently) |

Limits stated by or evident from the study: online convenience sample, mostly lost more than six months before the survey, engaged owners, retrospective.

**Dogs**: [Kremer 2021, *Front. Vet. Sci.*](https://www.frontiersin.org/journals/veterinary-science/articles/10.3389/fvets.2021.669428/full) (CC BY), one US shelter (Dallas, FY2019). Of returned strays with known owner addresses, about half were recorded at the owner's own address; of the other 5,228, "70% of dogs are not found beyond 1 mile away from their owner address", and 42% went under 400 ft. The denominators and some totals are inconsistent inside the paper, no citywide median is given, and distance is not tied to time. [Lord et al. 2007](https://pubmed.ncbi.nlm.nih.gov/?term=Lord+2007+search+methods+lost+dog) was located but not read.

**Birds**: **no systematic study found.** No figure supports the requirement's example of a bird reaching Sharjah (L17). Show birds as "no predicted area; alert widely".

**Other species**: no evidence looked up; treat as birds.

**Chosen POC rule (decision D1):** one circle around the last confirmed point whose radius grows with the hours since that sighting, then stops:

`radius(t) = start + (end − start) × min(1, t / T)`

| Species | Start (t = 0) | End (t ≥ T) | T | Distances from |
|---|---|---|---|---|
| Cat, indoor | 39 m (median) | 137 m (75th percentile) | 7 days | Huang |
| Cat, with outdoor access | 300 m (median, indoor-outdoor) | 1,609 m (75th percentile) | 7 days | Huang |
| Cat, unknown | 50 m (median) | 500 m (75% of all) | 7 days | Huang |
| Dog | 122 m (400 ft; 42% figure) | 1.6 km (1 mile; 70% of the not-at-home subset) | 3 days | Kremer |
| Bird and other | no circle | no circle | – | no evidence |

**What is not evidence:** both values of T, the straight-line growth, and the use of a population median as a starting radius. **No study found gives radius as a function of hours missing.** Huang's 7-day figure is about how many cats were recovered, not how far they had gone. A new confirmed sighting re-centres the circle and restarts t. At t = 3.5 days an indoor-unknown cat's circle is 50 + (500 − 50) × 0.5 = 275 m; that number is a product of the rule, not a finding.

**On-screen wording:** "Estimated search area. The distances come from studies outside the UAE. How fast the circle grows is our assumption. Your pet may be outside it."

The end distances are percentiles, **not maxima**, and none comes from Dubai (heat, highways, gated communities). The example of a cat leaving Safa Park for another district in a day (L17) is possible but sits in the tail: three quarters of cats in Huang were found within 500 m.

*Not chosen:* fixed percentile circles with time shown only as text (ML lens, and this analysis's recommendation).

### 1.7 Compute and storage (ML)

| Quantity | Arithmetic | Result |
|---|---|---|
| Embedding time, laptop GPU (M1 Pro, MPS) | 8,363 images × 0.0103 s | about 86 s |
| Embedding time, CPU | measured 0.055 s (1 thread), 0.039 s (2 threads), `cpu_timing.py` | – |
| Demo, assumed shared VM 4× slower | 1,100 images × 0.22 s | 242 s a month |
| 10× | 11,000 × 0.22 s | 2,420 s (40 min) a month |
| Vector size | 384 dims × 4 B + 8 B | 1,544 B |
| Vectors after 12 months, 10× | 132,000 × 1,544 B (index overhead extra, not measured) | 203.8 MB |
| Model disk | DINOv2-small 88 MB + ResNet-50 102 MB (baseline only) | under 0.2 GB |
| Benchmark data | 75.6 MB zip (+ 11.25 GB if the cat set is added) | – |
| GPU / training | none | 0 |

VM memory and CPU use under load were **not measured**. The chosen B2s v2 has 8 GiB, the self-hosted Supabase recommended minimum, before adding the API and model. B-series sizes are burstable: sustained load is limited by CPU credits ([Bsv2 series](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/bsv2-series)), and the Supabase containers run all the time, so the 4× slowdown assumption may be optimistic.

### 1.8 ML resources needed

- Consented local photos: about 30 dogs and 20 cats, 3 or more gallery shots each plus 2 query shots on another day and phone.
- Approval to download the Cat Individual Images set; optionally a PetFace access request (research use only).
- A laptop with 16 GB RAM is enough for evaluation (that is what was used).
- A legal check before any commercial use: CC BY-NC models are excluded from the product path.

---

## 2. Pass: cloud architecture

### 2.1 Recommended architecture

Decision D3: **data is hosted in a UAE cloud region before any real data is accepted.** The stack is self-hosted Supabase (Docker) plus the PetTrail API and embedding worker on one VM in Azure **UAE North (Dubai)**, with photos on its disk. This stack was **not deployed or tested** in this analysis.

```mermaid
flowchart LR
  R[Reporter phone: web app] -->|photo, crop box, pin or text| API[API + worker]
  subgraph VM[One VM, Azure UAE North]
    API -->|strip EXIF, resize| ST[(Supabase Storage on VM disk)]
    API -->|embed with DINOv2-small, CPU| DB[(Postgres: pgvector + PostGIS)]
    DB -->|filter by species, area, time; rank| AG[Agent loop + tools]
  end
  API -.->|attributes: leaves the VM| LLM[Claude API]
  AG -.->|planning: leaves the VM| LLM
  AG -->|per owner's match-alert setting| N[Email provider and web push: leave the VM]
  N --> O[Owner reviews top 5]
  O -->|confirm| DB
  O -->|reject all| U[Kept as unlisted sighting, re-matched on new lost reports]
  AG -->|draft nearby alert, owner approves| N2[Opted-in nearby residents]
  DB --> M[Map: MapLibre + OpenFreeMap tiles, coarse public points, growing circle]
```

**UAE hosting does not keep everything in the UAE.** The dotted and "leave the VM" steps send data to services whose processing location was not confirmed to be in the UAE. Until B11 is answered, use them only with seeded or consented test data.

The agent matters for the entry: the championship asks for an agent that reasons, plans, uses tools and takes action. Tools: `search_candidates`, `plot_sighting`, `compute_search_zone`, `draft_alert`, `send_alert` (owner approval required for resident alerts), `summarise_sightings`.

**Development before the UAE VM exists:** the same Docker stack on a team laptop, seeded data only.

**Fallback architecture (no cloud dependency):** that laptop stack with photos on local disk, seeded data and a screen-recorded run. If the Claude API fails, use stored extraction results and a templated alert. A free Hugging Face Space is **not** the fallback: its docs say Gradio and Docker Spaces need a paid plan to create, free hardware sleeps and disk is not persistent ([Spaces overview](https://huggingface.co/docs/hub/spaces-overview); the [pricing page](https://huggingface.co/pricing) lists CPU Basic as free hardware).

*Not chosen:* hosted Supabase Pro outside the UAE with testers and seeded data only (cloud lens, and this analysis's recommendation: about USD 31 a month plus a EUR 17–20 VM, and far less operating work). Also not chosen: the same, opened to real residents with express consent.

### 2.2 Build versus buy

| Component | Choice | Buy or build | Main alternative, why not |
|---|---|---|---|
| Web app (installable) | PWA, served from the VM | Build | Native apps: store review time |
| Database, vectors, geo, auth, files | Self-hosted Supabase on the UAE VM | Open-source components, run by the team | Hosted Supabase: no Middle East region listed. Plain Postgres: auth and file access would have to be built |
| Embeddings | DINOv2-small on the VM CPU | Build (thin) | Hosted endpoint from [USD 0.03/h CPU](https://huggingface.co/pricing): another service to fail |
| Attribute extraction, agent | Claude Haiku 5.5 and Sonnet 5.5 | Buy | Self-hosted LLM: needs a GPU |
| Map tiles | OpenFreeMap | Buy (free) | OSM standard tiles have a [usage policy](https://operations.osmfoundation.org/policies/tiles/) unsuited to product traffic |
| Geocoding | Map pin and browser GPS; no geocoder in the demo | Build | [Nominatim public service](https://operations.osmfoundation.org/policies/nominatim/): "absolute maximum of 1 request per second", no autocomplete |
| Owner alerts | Email (Resend) + web push | Buy | SMS and WhatsApp, §2.6 |
| Directory of clinics and shelters | A table edited by hand | Build | No integration found or needed |

### 2.3 Requirement to component

| Line | Requirement | Component | Verdict |
|---|---|---|---|
| L9 | Lost pets only | Data model has no general-item type | Feasible |
| L10 | Command HQ | Owner page: profile, sightings, map | Feasible |
| L11 | Anyone posts geotagged photo | PWA upload, GPS or pin, API, Storage | Feasible |
| L12 | Match to lost pets | Embedding worker + pgvector | Feasible with limits (§1) |
| L13 | Owner alert and check | Notifier, match-alert setting, review page | Feasible |
| L14 | Confirm links sighting | `matches` → `sightings` | Feasible |
| L15 | Otherwise unlisted pet | Sighting status `unlisted`, re-match job | Feasible |
| L16 | Movement map and area | PostGIS + MapLibre + growing-zone function | Feasible with limits (growth rate assumed) |
| L17 | Species movement examples | Zone parameters | Feasible with limits; birds none |
| L19 | AI identifies pet | Embedding worker | Feasible with limits |
| L20 | AI movement prediction | Growing-zone function; agent writes search plan | Feasible with limits; learned model deferred (no data) |
| L21 | Hero badge | `badges` table | Feasible; deferred (not needed for the loop) |
| L24 | Face, fur, physical matching | Embeddings + extracted attributes | Feasible with limits |
| L25 | Live map | Supabase + MapLibre | Feasible |
| L26 | Alert nearby residents | PostGIS radius query + email/web push; owner can share a WhatsApp link | Feasible with limits: needs opted-in users |
| L27 | Volunteers, clinics, shelters | Static directory table | Feasible with limits; live integration deferred |
| L28 | Compare reports, else new report | Same as L12–L15 | Feasible |
| L31 | Pet registry | `pets.status = safe` | Feasible |
| L34 | Agent amplifies, charts, sifts | Agent loop + map + ranked list; "amplify" = drafted share text and nearby alert | Feasible |
| L35 | Demand data | No component; manual research (§3.4) | Not a system feature |
| L36 | Situational Dubai map from social posts | Map of own reports only | Social part deferred: access (§2.7) |
| L37 | iwm.diskin.net inspiration | No component | Deferred: reference only |
| L40 | Image recognition | Embedding worker | Feasible with limits |
| L42 | Assess market capability | No component (§3) | Not a system feature |
| L43 | Project instructions | No component (B6) | Blocking question |
| L46 | Image recognition primary | Embedding worker | Feasible with limits |
| L47 | Text-only sightings | LLM extraction + filtered search | Feasible with limits |
| L48 | Movement prediction | Zone function | Feasible with limits |
| L49 | Pull posts from social | Manual paste box | Automated pull deferred (§2.7) |
| L55 | Register individually, AIU name | No component | Process |

### 2.4 Vendor facts used

| Item | Fact | Official page |
|---|---|---|
| Azure UAE North | Physical location Dubai, 3 availability zones; not marked restricted (UAE Central, Abu Dhabi, is) | [regions](https://learn.microsoft.com/en-us/azure/reliability/regions-list) |
| Azure VM prices, UAE North, Linux pay-as-you-go | B2s v2 USD 0.10/h; B4s v2 USD 0.201/h | [retail price API](https://prices.azure.com/api/retail/prices?$filter=armRegionName%20eq%20%27uaenorth%27%20and%20serviceName%20eq%20%27Virtual%20Machines%27%20and%20priceType%20eq%20%27Consumption%27%20and%20(armSkuName%20eq%20%27Standard_B2s_v2%27%20or%20armSkuName%20eq%20%27Standard_B4s_v2%27)) |
| Azure VM sizes | B2s v2: 2 vCPU, 8 GiB. B4s v2: 4 vCPU, 16 GiB | [Bsv2 series](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/bsv2-series) |
| Azure disk, IP, backup | Standard SSD E10 (128 GiB) USD 11.52 a month, E15 (256 GiB) 23.04; standard static IPv4 USD 0.005/h; Hot LRS blob USD 0.020275 per GB-month; first 100 GB outbound data USD 0 | price API: [disks](https://prices.azure.com/api/retail/prices?$filter=armRegionName%20eq%20%27uaenorth%27%20and%20productName%20eq%20%27Standard%20SSD%20Managed%20Disks%27), [IP](https://prices.azure.com/api/retail/prices?$filter=armRegionName%20eq%20%27uaenorth%27%20and%20serviceName%20eq%20%27Virtual%20Network%27), [blob](https://prices.azure.com/api/retail/prices?$filter=armRegionName%20eq%20%27uaenorth%27%20and%20productName%20eq%20%27Blob%20Storage%27%20and%20skuName%20eq%20%27Hot%20LRS%27), [bandwidth](https://prices.azure.com/api/retail/prices?$filter=armRegionName%20eq%20%27uaenorth%27%20and%20serviceName%20eq%20%27Bandwidth%27); [disk sizes](https://learn.microsoft.com/en-us/azure/virtual-machines/disks-types) |
| Self-hosted Supabase | RAM 4 GB minimum, 8 GB+ recommended; CPU 2 / 4+ cores; SSD 40 / 80 GB+. Default secrets must be replaced; HTTPS is the operator's job; assumes Linux and Docker skill | [self-hosting with Docker](https://supabase.com/docs/guides/self-hosting/docker) |
| Supabase Free (hosted; not chosen) | USD 0; 500 MB database, 1 GB storage, 5 GB egress, 50k monthly users, 2 projects; "Free projects are paused after 1 week of inactivity" | [pricing](https://supabase.com/pricing) |
| Supabase Pro (hosted; not chosen) | from USD 25; 8 GB disk (+0.125/GB), 100 GB storage (+0.0213/GB), 250 GB egress (+0.09/GB), 100k users, USD 10 compute credit | [pricing](https://supabase.com/pricing) |
| pgvector, PostGIS | Both available as extensions | [pgvector](https://supabase.com/docs/guides/database/extensions/pgvector), [postgis](https://supabase.com/docs/guides/database/extensions/postgis) |
| Vector index limit | HNSW: `vector` up to 2,000 dimensions (ours: 384) | [vector indexes](https://supabase.com/docs/guides/ai/vector-indexes) |
| Region (hosted; not chosen) | No Middle East region listed; nearest are Mumbai (ap-south-1) and the EU; fixed after creation | [regions](https://supabase.com/docs/guides/platform/regions) |
| Auth email (hosted; not chosen) | Built-in sender only reaches the project team's addresses, "2 messages per hour", no SLA; custom SMTP starts at 30 per hour, adjustable. Self-hosted auth needs its own SMTP provider | [auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp) |
| Claude API | Haiku 5.5 USD 0.10 / 0.50 per million tokens in/out (prompts up to 100k); Sonnet 5.5 USD 2 / 10 | [pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| Image tokens | ⌈width/28⌉ × ⌈height/28⌉ | [vision](https://platform.claude.com/docs/en/build-with-claude/vision) |
| VM (non-UAE; not chosen) | Hetzner CPX22 (4 GB): EUR 16.99 Helsinki, 19.99 Nuremberg. CPX32 (8 GB): EUR 30.49 Helsinki, 35.99 Nuremberg. Excl. VAT. Create buttons showed "currently unavailable" on 2026-12-02 | [regular performance](https://www.hetzner.com/cloud/regular-performance/) |
| Cheaper VM | CX23 (2 vCPU, 4 GB) EUR 5.99 excl. VAT, shown "currently unavailable" | [cost optimized](https://www.hetzner.com/cloud/cost-optimized/) |
| Email | Free: 3,000 a month, 100 a day; Pro USD 20 for 50,000; data retention 30 days on both | [Resend pricing](https://resend.com/pricing) |
| Supabase retention (hosted; not chosen) | API and database logs: 1 day Free, 7 days Pro; auth audit logs: 24 hours / 7 days; Pro daily backups kept 7 days | [pricing](https://supabase.com/pricing) |
| Claude API retention | Conversation content "is not retained by default"; some "Covered Models" require 30 days; flagged content may be kept "for up to 2 years" | [data retention](https://platform.claude.com/docs/en/manage-claude/api-and-data-retention) |
| SMS to UAE | USD 0.1176 per segment ("current as of November 2026"; carrier fees may be extra; sender ID rules not stated on the page) | [Twilio](https://www.twilio.com/en-us/sms/pricing/ae) |
| WhatsApp | Charged per delivered message; business-initiated messages need approved templates and opted-in users; UAE has its own rate card in AED (linked from the page; amounts **not retrieved** here) | [pricing](https://developers.facebook.com/docs/whatsapp/pricing) |
| Web push on iPhone | Only for web apps added to the Home Screen, iOS 16.4+, permission after a user action | [WebKit, 16 Feb 2023](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/) |
| Map tiles | OpenFreeMap: free, no key, commercial use allowed, attribution required, no SLA, may be discontinued | [openfreemap.org](https://openfreemap.org/), [terms](https://openfreemap.org/tos/) |

### 2.5 Cost model

Assumptions (not demand data). **Demo scale:** 100 lost reports and 1,000 sightings a month. **10×:** 1,000 and 10,000. 3 photos per lost report; 80% of sightings have a photo; photos resized to at most 1092 px (1,521 image tokens) and 1.5 MB; 3 agent plans per lost report; 730 hours a month. Recompute with `python3 spikes/poc_cost/cost.py`.

**Chosen option: Azure UAE North, self-hosted**

| Line item | Arithmetic (demo) | Demo USD | 10× USD |
|---|---|---|---|
| VM | 730 × 0.10 (10×: 730 × 0.201) | 73.00 | 146.73 |
| OS and data disk | E10 (10×: E15, enough for 198 GB of photos plus little else) | 11.52 | 23.04 |
| Static IPv4 | 730 × 0.005 | 3.65 | 3.65 |
| Backup copy at month 12 | 19.8 GB × 0.020275 (10×: 198 GB) | 0.40 | 4.01 |
| Sighting extraction, Haiku | 800 × (2,221 × 0.10 + 250 × 0.50)/10⁶ + 200 × (700 × 0.10 + 250 × 0.50)/10⁶ | 0.32 | 3.17 |
| Lost-report extraction, Haiku | 100 × (5,363 × 0.10 + 400 × 0.50)/10⁶ | 0.07 | 0.74 |
| Agent plans, Sonnet | 300 × (4,000 × 2 + 1,200 × 10)/10⁶ | 6.00 | 60.00 |
| Email | demo 2,800 messages (≤ 3,000 free); 10× 28,000 → Pro | 0.00 | 20.00 |
| Outbound data | assume 5,000 / 50,000 full-size photo views × 1.5 MB = 7.5 / 75 GB, under 100 GB | 0.00 | 0.00 |
| Map tiles, web push, embeddings | no per-use fee | 0.00 | 0.00 |
| **USD per month (at month 12)** | | **94.96** | **261.34** |

- The 10× disk is tight: 198 GB of photos in 256 GiB leaves little room. Delete on the retention schedule or step up a disk size.
- Backup is one extra copy; operations charges, snapshots of the disk and a second region are not priced.
- A VM that is switched off between sessions costs less; that was not modelled.
- *Not chosen, for comparison:* hosted Supabase Pro plus LLM and email is USD 31.39 / 110.99 a month, plus a Hetzner VM at EUR 16.99 / 30.49 (Helsinki).
- Email volume: 800 owner alerts + 2,000 nearby alerts (100 reports × 20 subscribers) = 2,800, about 93 a day against a 100-a-day limit. Sign-in emails share the same quota; a burst will hit it.
- Match-alert setting: if every owner chose "Every possible sighting" and each photo sighting alerted 5 owners (assumption), email would be 800 × 5 + 2,000 = 6,000 a month, so Resend Pro (+USD 20). At 10×, 60,000 exceeds the 50,000 tier; the next tier was not priced.
- Token sensitivity: the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) says Claude 4.7 and later use a tokenizer producing "approximately 30% more tokens for the same text" (taken here to cover the 5.5 models, and applied to all tokens as a worst case): LLM cost becomes 6.39 × 1.3 = USD 8.31 (10×: 63.90 × 1.3 = 83.07). Tool use adds 286 system-prompt tokens per request: agent calls 300 × 286 × 2/10⁶ = USD 0.17 (10×: 1.72), assuming one request per plan; a multi-step agent loop costs more per plan.
- If the 2,800 notifications went by SMS: 2,800 × 0.1176 = **USD 329.28** (10×: 3,292.80).
- Not in the totals: Standard SSD operations (USD 0.002 per 10,000 in the price API); outbound data above 100 GB (USD 0.12 or 0.181 per GB, depending on routing), which only much heavier photo viewing would reach.
- Not priced: domain name, VAT, WhatsApp, CI minutes, operating labour. VM sizing was not load-tested.

### 2.6 Alerts: channels and the owner's setting

**Channels (decision D2):** email and web push, plus a **"Share to WhatsApp"** button that opens a pre-filled message the owner sends from their own account. It does not use the WhatsApp Business Platform (the link format was not verified against WhatsApp's own help pages). The shared text carries a link and a coarse area, never a reporter's details. *Not chosen:* email and web push only (cloud lens); WhatsApp as an alert channel (product lens; cost and lead time unchecked). SMS is deferred on cost.

**Owner setting (decision D4):** asked on the lost-pet report, changeable at any time. Proposed wording:

**Match alerts: when should we notify you?**

| Option | Text shown to the owner | Rule |
|---|---|---|
| Strong matches only | "We notify you only when a sighting looks very much like your pet. Fewer interruptions. Check **Possible sightings** too, so you don't miss one." | Push above the 1%-false-alert threshold; the rest queue |
| **Balanced (recommended)**, default | "We notify you about likely matches. Less certain ones wait in **Possible sightings**." | Push above the 10% threshold; the rest queue |
| Every possible sighting | "We notify you about every sighting of the same kind of animal in your search window. Expect many that are not your pet." | Push every candidate that passes the species, area and time filters; after 5 in a day, send one summary (proposed cap) |

- Never show a percentage or the word "confirmed" before the owner confirms.
- Text-only sightings have no image score: under the first two options they go to the queue.
- On the public dog-face test the right dog was flagged in the top 5 for 42% of registered dogs at the 1% threshold and 66% at 10%, so the strict option depends heavily on the owner reading the queue. These rates will differ on local photos.
- Arabic wording needs a native reviewer.

### 2.7 Social media sources

| Source | Verdict | Official wording |
|---|---|---|
| Facebook (pages, groups) | **Not allowed** for automated collection without written permission | "Platform APIs are the only allowable means to access data programmatically, unless you have our prior written permission." ([Meta terms](https://developers.facebook.com/docs/development/terms-and-policies/automated-data-collection/)). Whether any current API returns group posts was not confirmed |
| Instagram | **Restricted API** | Hashtag search: "In order to use this API, you must undergo App Review..."; "maximum of 30 unique hashtags ... within a rolling, 7 day period"; needs a Business or Creator account ([docs](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/hashtag-search)) |
| Reddit | **Not allowed for the POC** (provisional: official terms not read) | **No official quote.** The official terms and help pages refused automated access. A [third-party summary](https://prowlo.com/blog/reddit-data-api) says approval is required. Someone needs to read [the terms](https://redditinc.com/policies/data-api-terms) in a normal browser and record the wording |
| Other "similar sources" (L49) | **Out of scope**: the requirement names no others. Any new source needs its own terms review before use | – |
| WhatsApp groups | Not a data source: private conversations | – |

POC substitute: a user pastes text and a link they chose to share; PetTrail stores no author name.

### 2.8 Failure modes on the demo path

| Step | Failure | Mitigation |
|---|---|---|
| Open app | Self-hosted VM or a container down | Restart policy, health check, laptop fallback |
| Sign in | Auth email not delivered, or the email daily limit | Test SMTP; pre-made demo accounts |
| Upload | Large or HEIC photo, no GPS | Resize in browser; manual pin |
| Embed | VM out of memory or model download on start | Bake weights into the image; warm up |
| Extract / plan | API error, spend cap, slow reply | Timeouts, cached results, templated text |
| Notify | iPhone without Home Screen install; email in spam | Show the alert in-app too; pre-test the demo phone |
| Map | OpenFreeMap outage (no SLA) | Cached screenshot or recorded video |
| Venue | No network | Laptop fallback and recorded run |
| Operations | Lost disk, expired TLS certificate, default secrets left in place | Restore drill, certificate auto-renewal, replace every default secret before first use |
| Setup | Azure account, quota or VM size not available in time | Create the account early; laptop stack meanwhile |

### 2.9 Personal-data inventory

Proposed schema. Every field of the app's own tables is listed, and platform-held data is in the second table; no app field may be added without a row. "Retention" values are proposals.

| Table.field | Personal? | Purpose | Retention | Leaves our stack to |
|---|---|---|---|---|
| users.id | Pseudonymous ID | Keys | Account life + 30 days | – |
| users.email | Yes | Sign-in, alerts | Same | Email provider |
| users.display_name | Yes | Shown to matched party | Same | – |
| users.language | Low | Notices | Same | – |
| users.home_area_point (rounded to about 500 m) | Yes (location) | Nearby alerts, opt-in | Until opt-out | – |
| users.alert_radius_m | Low | Nearby alerts | Same | – |
| users.push_endpoint, push_keys | Yes (device identifier) | Web push | Until unsubscribed | Browser push service |
| users.consent_version, consent_at | Yes | Proof of consent | Account life + 1 year (lawyer) | – |
| users.created_at | Low | Admin | Account life | – |
| pets.id, owner_id | Linked to person | Ownership | Until deleted by owner | – |
| pets.alert_preference (strict, balanced, all) | Low | Owner's match-alert setting | Same as pet | – |
| pets.outdoor_access (indoor, outdoor, unknown) | Low | Picks the search-zone row | Same as pet | – |
| pets.name, species, breed, colour, markings, sex, description | Linked; free text may hold personal data | Matching | Same; lost reports 12 months | Claude API (description) |
| pets.status (safe, lost, reunited), created_at | Linked | Flow | Same | – |
| pets.last_seen_point, last_seen_at | Yes (often the home) | Search zone | Delete 90 days after reunion | – |
| pet_photos.id, pet_id, created_at | Linked | Keys | Same as pet | – |
| pet_photos.storage_path (image) | Yes: may show people, homes, plates | Matching, display | Same as pet | Claude API |
| pet_photos.embedding, crop_box, taken_at | Derived | Ranking | Delete with photo | – |
| sightings.id, reporter_id, created_at, status | Yes (links person to place and time) | Flow | 90 days if unmatched | – |
| sightings.description_text | May contain personal data | Matching | Same | Claude API |
| sightings.species, attributes_json | Low | Filtering | Same | – |
| sightings.point_exact, observed_at | Yes (reporter's whereabouts) | Zone, owner view after confirm | 90 days; deleted if unmatched | – |
| sightings.point_public (rounded) | Reduced | Public map | Same | Map viewers |
| sighting_photos.id, sighting_id, created_at | Linked | Keys | Same as sighting | – |
| sighting_photos.storage_path, embedding, crop_box | Yes: bystanders possible | Matching | Same as sighting | Claude API (image) |
| matches.id, sighting_id, pet_id, score, state, decided_by, decided_at | Linked | Review trail | With the pet record | – |
| messages.id, match_id, sender_id, body, created_at | Yes | Contact relay, no phone numbers | 90 days after case closes | – |
| alerts.id, user_id, pet_id, channel, status, sent_at | Yes | Delivery, rate limiting | 90 days | Email provider |
| badges.id, user_id, sighting_id, awarded_at | Yes (public if shown) | Recognition | Account life | – |
| abuse_reports.id, reporter_id, target_type, target_id, reason, created_at | Yes | Moderation | 1 year | – |
| directory.id, name, type, area, public_phone, url | Business data; a volunteer entry is personal | L27 | Reviewed yearly; volunteers by consent | – |
| manual_posts.id, submitted_by, pasted_text, source_url, created_at | Yes: third-party content | L49 substitute | 30 days | Claude API |
| agent_runs.id, pet_id, input_summary, output_text, tokens, created_at | May contain the above | Debugging, cost | 30 days | Produced via Claude API |
| server_logs.ip, user_agent, path, time | Yes | Security | 14 days | VM host |
| backups (database and files) | Yes | Recovery | 7 days (proposed, set by us) | Azure blob storage, UAE North |

**Data the platforms store** (self-hosted: the Supabase components run on our VM, so retention is ours to configure)

| Store.field | Personal? | Purpose | Retention (proposed) | Where |
|---|---|---|---|---|
| auth.users: id, email, phone (unused), password hash if passwords are used, confirmation and last sign-in times, user metadata, app metadata, created and updated times | Yes | Sign-in | Until account deletion | UAE VM |
| auth.identities: provider, identity data (email) | Yes | Sign-in | Same | UAE VM |
| auth.sessions and refresh tokens: user ID, IP, user agent, times | Yes | Sessions | Expire after 30 days | UAE VM |
| Auth audit log: time, user ID, action, IP (some events), user agent, metadata ([docs](https://supabase.com/docs/guides/auth/audit-logs)) | Yes | Security | 14 days; needs a purge job | UAE VM |
| storage.objects: path, owner, size, type, times, metadata | Linked | File access | Same as the file | UAE VM |
| API, database and container logs | Yes (IP, paths) | Operations | 14 days, rotate | UAE VM |
| Email logs: recipient, subject, content, delivery events | Yes | Delivery | 30 days ([Resend](https://resend.com/pricing)) | Email provider |
| Claude API inputs and outputs | May contain the above | Processing | Not retained by default; exceptions in §2.4 | Anthropic |
| Push delivery data (endpoint, timing) | Yes (device) | Delivery | Set by the browser vendor, **not checked** | Push service |
| Map tile requests: IP, area viewed | Yes | Map display | **Not checked** | Tile host |
| Session token in browser storage | Yes | Stay signed in | Until sign-out | User's device |

The platform schemas contain further internal columns. Once the stack is running, export the column list of the `auth` and `storage` schemas and check it against this table.

**EXIF:** read GPS and capture time only if the uploader agrees, then re-encode the image and discard all metadata before storing.
**Consent:** at sign-up and at first sighting, naming the processors and their countries; English at minimum, Arabic advisable.
**Deletion:** owner and reporter can delete their records; cascade to files and embeddings.

**UAE PDPL.** The [government portal](https://u.ae/en/about-the-uae/digital-uae/data/data-protection-laws) says Federal Decree Law No. 45 of 2021 "came into force on 2 January 2022", that it "prohibits the processing of personal data without the consent of its owner" subject to exceptions, and that it sets requirements for cross-border transfer. The official law text refused automated access. Several secondary sources report the executive regulations are still unpublished ([one](https://www.protechnology.ae/uae-pdpl-data-protection-law-it-guide), [two](https://itsecnow.com/post/uae-pdpl-in-2026-the-executive-regulations-still-arent-issued-heres-what-applies-today)); not confirmed officially.

**Needs a lawyer:** transfers to processors outside the UAE even with UAE hosting (B11); bystanders in photos; third-party posts pasted by users; whether DIFC or ADGM rules apply; children as users; breach notification; retention periods above.

### 2.10 Accounts, keys, approvals

| Item | Needed for | Lead time | Owner |
|---|---|---|---|
| Azure subscription with payment method; B2s v2 quota in UAE North | Hosting (D3) | Unknown; not checked | |
| Self-hosted Supabase secrets, TLS certificate, backup storage | Security and recovery | Team setup time (§3.8) | |
| Anthropic API account, key, spend cap; prepaid credit (minimum USD 5 per the pricing page) | Extraction, agent | Self-serve | |
| Email provider account and API key | Alerts, sign-in SMTP | Self-serve | |
| Domain and DNS records (SPF, DKIM) | Email delivery, HTTPS | Unknown (DNS propagation) | |
| Web push (VAPID) key pair | Push | Generated locally | |
| Kaggle account | Cat dataset | Self-serve | |
| PetFace request form | Research data | Unknown | |
| Meta developer account, App Review | Instagram only (deferred) | Unknown | |
| Reddit API approval | Reddit only (deferred) | Unknown | |
| WhatsApp Business setup and templates | Deferred channel | Unknown | |
| Code repository access and CI | Delivery | Repository exists; access list unknown | |
| Legal advice on transfers outside the UAE (B11) | Real user data | Unknown | |
| Individual championship registration, per member | Entry | Before the January 2027 close | |

---

## 3. Pass: product and delivery

### 3.1 The core loop

**Owner reports a lost pet → someone reports a sighting → PetTrail shows the owner a ranked shortlist → owner confirms → pin and search area appear → agent drafts the next alert and search plan.**

Differentiator to demonstrate: matching and an agent that plans the search. Everything else supports it.

### 3.2 Priority table (every suggestion once)

| Line | Suggestion | Priority | Reason |
|---|---|---|---|
| L9 | Narrow to lost pets | Must | Agreed scope; avoids overlap with the police platform |
| L10 | Command HQ | Must | The owner's view of the loop |
| L11 | Anyone posts a geotagged photo | Must | Loop input |
| L12 | Match sighting to lost pets | Must | Core claim |
| L13 | Owner alerted, checks photo | Must | Human check that makes weak matching usable |
| L14 | Confirm links sighting | Must | Closes the loop |
| L15 | Otherwise unlisted pet | Must | Small, and keeps data for later matches |
| L16 | Movement map and estimated area | Must | Visible payoff; a growing circle (D1) |
| L17 | Species-specific reach | Should | Parameters only; birds have no evidence |
| L19 | AI: identify from pictures | Must | Same build as L12 |
| L20 | AI: draft movement maps, predict location | Should | Agent-written search plan on top of L16 |
| L21 | Hero badge | Later | No effect on proving the loop |
| L24 | Match on face, fur, features | Must | Same build as L12, plus extracted attributes |
| L25 | Live map of sightings | Must | Same map as L16 |
| L26 | Alert nearby residents | Should | Needs users; demo with seeded opt-ins |
| L27 | Connect volunteers, clinics, shelters | Later | A static list at most; partnerships take time |
| L28 | Compare reports; else new found report | Must | Same flow as L12–L15 |
| L31 | Pre-registration registry | Should | Cheap (same form) and the best cold-start lever |
| L34 | Agent amplifies, charts, helps sift | Must | The championship asks for an agent that acts |
| L35 | Research demand data | Must | The Validate stage asks for customer need |
| L36 | Situational Dubai map from social posts | Later | Own-report map only; social data is blocked |
| L37 | iwm.diskin.net as inspiration | Drop (as a feature) | Reference for layout and confidence labels only |
| L40 | Image recognition, found vs lost | Must | Same build as L12 |
| L42 | Assess market capability | Should | §3.3 and §3.4 cover evidence; no sizing |
| L43 | Find project instructions | Must | Blocking question B6 |
| L46 | Image recognition primary | Must | Same build as L12 |
| L47 | Text-only sightings | Should | Useful hint; accuracy unproven |
| L48 | Predict trail by species | Should | Same build as L17 and L20; learned trails not possible |
| L49 | Pull posts from social networks | Drop (automated) | Access rules; replace with manual paste if time allows |
| L55 | Register individually, AIU name | Must | Entry condition |

Headings (L18, L41) and "no requirements yet" (L52) carry no suggestion.

### 3.3 Competitors and substitutes

| Service | What its own page says | AI photo matching on that page? | Source (checked 2026-12-02) |
|---|---|---|---|
| Where My Paws At (UAE) | Pet profiles, "Launch a Missing Alert in 30 Seconds", nearby alerts, free, "already reunited over 200+ pets across the UAE" (their claim) | Not mentioned | [page, 30 May 2025](https://wheremypawsat.com/uae-lost-and-found-pet-app/) |
| Microchipped (UAE) | Chip and tag lookup, found-pet poster | Not mentioned | [page](https://www.microchipped.ae/found-a-pet); [The National, 12 Oct 2026](https://www.thenationalnews.com/lifestyle/2026/10/12/from-missing-pets-to-new-homes-microchippeds-mission-to-help-uae-cats/) |
| PetsGuide (UAE) | Profiles with NFC, microchip lookup, report found pet; paid tiers (AED 60 monthly Standard) | Not mentioned | [page](https://petsguide.ae/pet-owner) |
| PetFindNow | Directory including Dubai, neighbourhood alerts, sighting links; partnerships unevidenced, may be illustrative | Not mentioned | [page](https://petfindnow.web.app/) |
| PetsGo | Free lost-and-found app, "Owners in your city get notified instantly" | Not mentioned | [page](https://petsgo.info/lost-and-found) |
| Dubai Police lost and found (substitute) | Unified platform for property; 6,040 items returned over five years; pets not mentioned. Source is press, not the police site | n/a | [Gulf News, 31 Jul 2026](https://gulfnews.com/uae/dubai-police-returns-6040-lost-items-including-jewellery-worth-millions-1.500626472) |
| Dubai Municipality shelter (substitute) | Integrated shelter in Warsan with a centre reuniting lost pets after verifying identity and ownership; digital **adoption** platform; no online lost report described. Press (WAM) | n/a | [Gulf Today, 26 Jul 2026](https://www.gulftoday.ae/news/2026/07/26/dubai-opens-integrated-pet-shelter-launches-digital-adoption-platform) |
| WhatsApp rescue network (substitute) | 5,000+ members, 500+ vetted volunteers, rescue focus | n/a | [Khaleej Times, 11 Mar 2026](https://www.khaleejtimes.com/lifestyle/uae-whatsapp-network-rescuing-abandoned-pets) |
| Petco Love Lost, PawBoost (global) | **No data found**: [petcolove.org](https://petcolove.org/), [pawboost.com](https://www.pawboost.com/) and a [trade article](https://www.aaha.org/trends-magazine/publications/how-ai-facial-recognition-is-bringing-lost-pets-home/) cited by the earlier report refused access (2026-12-02) | Unverified | – |

**Differentiation:** none of the five service pages read in the first five rows mentions photo matching. That is absence on a page, not proof the feature does not exist, and global services could not be checked. Do not claim "first". Listings named in the earlier [`docs/feasibility.md`](../feasibility.md) (PetTribe, Tbani, PetCare AI) were not re-checked.

[iwm.diskin.net](https://iwm.diskin.net/) ("Iran War Monitor") calls itself a hobby site by one author, for "Personal use only", built on public sources "and a lot of AI" ([page record](evidence/page-records-2026-12-02.md)). The useful idea is a map that says where its AI output may be wrong, not the pipeline.

### 3.4 Demand evidence

| Figure | Source and date | Caveat |
|---|---|---|
| Lost or missing pets reported per day in Dubai | **No data found** | The key number requested by L35 |
| "Dubai Municipality receives around 1,200 abandoned or lost pets every year." | [Gulf News, updated 15 Sep 2018](https://gulfnews.com/amp/story/lifestyle%2Fshelter-of-love-pet-pursuits-1.633007) | Old; mixes abandoned and lost |
| "an average of 80 to 100 animals are abandoned every month" | [Gulf News, 15 Sep 2018](https://gulfnews.com/amp/story/uae%2Fenvironment%2Fabandoned-pets-the-untold-story-1.616339) | Abandonment, not loss |
| "We have helped reunite 228 cats and dogs since launching our app."; "hundreds of missing pets a month that aren't registered" | [Where My Paws At, 2 Oct 2025](https://wheremypawsat.com/when-pets-go-missing-in-the-uae-how-to-protect-yours/) | Vendor claim; second figure unsourced. The same page says no official statistics are available |
| About 5 dogs a day needing help; "nearly 100 cats flagged daily" | [Khaleej Times, 11 Mar 2026](https://www.khaleejtimes.com/lifestyle/uae-whatsapp-network-rescuing-abandoned-pets) | Rescue cases, not lost pets |

**Dated sample, 2026-12-02**, [PetsGo lost and found](https://petsgo.info/lost-and-found): 8 posts visible: 2 still missing (one "Last seen last week", card location "Dubai, UAE", text says near Barsha 1; one "1 months ago", card location Al Barsha Second) and 6 marked reunited (dated 1–2 months ago; at least one outside Dubai, in Ras Al Khaimah); no found-pet posts. The page header's own counter disagreed with the list. This is one small site and says nothing about city volume.

**Repeatable method:** on a fixed weekday for 4 weeks, open the same named public pages (PetsGo, then up to 3 public pages the team chooses and lists), without logging in to private groups and without any scraping tool. For each post dated in the last 7 days record: date seen, post date, lost or found, species, district, resolved or not. No names or contacts. Remove duplicates by species + district + description. Report the count per source per week and never extrapolate to the city.

**Cheaper and better:** ask one shelter, clinic or rescue group how many lost reports they get per week.

### 3.5 Riskiest assumptions

| Rank | Assumption | Cheap test | By | If false |
|---|---|---|---|---|
| R1 | Matching works on street photos | §1.5 field test | Week 2 | Filtered list + human review; do not claim identification |
| R2 | Enough people post sightings | Ask 10 residents to post one sighting with the prototype; ask one rescue group if they would forward posts | Week 3 | Pitch a tool for rescue groups with their data; seeded demo |
| R3 | The team has the hours before the real deadline | B1–B3 answered; weekly burn check | Week 1 | Cut to Must; drop Should |
| R4 | Owners accept a shortlist instead of "we found your pet" | Show 5 mock results to 5 pet owners | Week 2 | Rework wording and alert policy |
| R5 | A partner will share photos or quotes | Three outreach messages (a team member sends them) | Week 2 | Team and friends' pets only |
| R6 | The idea differs enough from existing apps | Install and try two UAE apps | Week 1 | Lead with agent search planning |

**Core loop if R1, R2 and R3 all fail:** one seeded lost cat and one seeded lost dog; a sighting is typed or uploaded; PetTrail filters by species, area and time (no embeddings needed); the owner picks and confirms; the map shows the pin and the growing circle; the agent drafts the alert. Two screens, one table of seeded data, one agent call, honest wording: "possible matches".

### 3.6 Demo script with fallback

| Time | Step | Live | Seeded fallback |
|---|---|---|---|
| 0:00 | Problem, with the demand caveat | Slide | – |
| 0:30 | Owner's lost pet profile | Pre-made account | Same |
| 0:50 | A second phone photographs a **consented** pet or a printed photo | Upload and crop | Pre-uploaded sighting |
| 1:30 | Shortlist of 5 with the reason for each filter | Real ranking | Cached ranking, said aloud as cached |
| 2:00 | Owner confirms; pin and growing circle appear, with its on-screen caveat | Live map | Recorded clip |
| 2:30 | Agent proposes a search plan and a nearby alert; owner approves | Live call | Cached plan |
| 3:00 | Measured accuracy and its limits | Field-test numbers | Public-sample numbers, labelled as aligned faces |

A printed photo is not a street test; do not present it as one.

### 3.7 Cold start

- **Empty database:** every sighting is stored as unlisted; each new lost report searches those first. A match only exists if both sides arrive.
- **Registry (L31):** owners add pets before they are lost.
- **Seed:** team and friends' pets with consent, plus public-dataset images used only for testing, never shown as real Dubai reports.
- **Supply:** one rescue group or clinic forwarding found-animal reports; manual paste of a public post by a user.
- **Matching quality** does not depend on database growth (no training), but a bigger gallery lowers recall: DINOv2 found@5 at 10% false alerts is 86% in the 139-dog test set and 66% across 1,393 dogs (different dog subsets, so indicative only).

### 3.8 Effort, capacity and skills

Effort estimates are this analysis's judgement, in person-days of 8 hours, plus 15% coordination.

| Must items | pd | Should items | pd |
|---|---|---|---|
| Intake web app | 5 | Text-only sightings | 2 |
| Embedding, vector search, filters | 3 | Nearby alerts (seeded) | 2 |
| Owner review, confirm, unlisted | 3 | Pre-registration | 2 |
| Map and growing search zone | 3 | Species zone variants | 1 |
| Agent loop | 4 | | |
| Owner notification | 1 | | |
| Match-alert setting | 1 | | |
| Privacy basics | 2 | | |
| Deploy and self-host in UAE (TLS, backups, updates) | 3 | | |
| Field photo test | 2 | | |
| Pitch deck and demo video | 4 | | |
| Summary report (register-page rule, B10) | 1 | | |
| **Total** | **32** (36.8 with overhead) | **Total** | **7** (with Must: 44.8) |

Hours per person per week needed, from 3 Dec, **as scenarios because B1–B3 are open** (no holiday allowance; add about 25% if a fifth of the time is lost):

| Submission date (scenario) | 6 people: Must / +Should | 4 people: Must / +Should |
|---|---|---|
| 1 Jan 2027 (earliest possible) | 11.8 / 14.4 | 17.8 / 21.7 |
| 15 Jan 2027 | 8.0 / 9.7 | 12.0 / 14.6 |
| 31 Jan 2027 (latest possible) | 5.8 / 7.1 | 8.7 / 10.6 |

*Note added 13 Dec 2026: these hours count from 3 Dec with 32 pd. Counting from 13 Dec with 36 pd, 6 people need 14.6 h/week for 15 Jan (see `docs/feasibility.md` §7 and `spikes/cost_model/effort.py`).*

Semi-finalists must later deliver a fully functional agent (March–May), which is outside this POC.

**Skills versus work** ("Have it?" is for the team to fill in)

| Skill | Work | Have it? | If missing |
|---|---|---|---|
| Web front end and maps | Intake, review, map | | Cut to two screens |
| Backend, Postgres, geo | API, schema, filters | | Lean on Supabase features |
| Linux, Docker, TLS, backups | Self-hosting in the UAE | | Develop on a laptop; find a mentor early |
| ML evaluation | Field test, threshold | | Run the supplied script |
| Agent / LLM tooling | Tools, prompts, guardrails | | Championship training sessions |
| Privacy and security | Consent, EXIF, access rules | | Mentor review; lawyer for §2.9 |
| User research and outreach | Partner, interviews, demand count | | Split across members |
| Story, deck, video, English report | Submission | | Assign one owner early |

### 3.9 Resources and how to get them

| Resource | How to obtain | Money |
|---|---|---|
| Team of at most 6, each registered (L55) | Answer B2; each registers on the championship site | See B10 |
| Skills above | Members; championship training and mentorship | – |
| Test pets and photos with consent | Ask team, family, friends; short written consent covering use in demo and video | 0 |
| Public test data | Zenodo (done); Kaggle and PetFace need approval | 0 |
| Partner: shelter, rescue group, clinic | Approach a local rescue network or a clinic; the Municipality shelter named above has two clinic partners. A team member sends any message | 0 expected, not confirmed |
| Permissions: photo and quote consent; partner data-sharing note; video participants | Written, before use | 0 |
| Permissions: platform approvals | Only if social sources return (§2.10) | – |
| Legal advice on PDPL | Mentor or lawyer, before real users | Not priced |
| Running costs | §2.5: about USD 95 a month at demo scale | Who pays: B4. Any Azure credits would offset it (not checked) |
| Devices | Two phones (one iPhone to test web push), one 16 GB laptop | Existing, assumed |
| Entry deliverables | Prototype, pitch deck, demo video, and a summary report (register page; confirm, B10) | Time (§3.8) |
| Later, if selected | A fully functional agent for the final; see B10 for attendance and company terms | Not priced |

Championship rules worth noting: the work must be original and not copied from an existing repository, not yet commercialised, and must protect personal data. Check any starter code against this.

---

## 4. Reconciliation

### 4.1 Where the lenses agree

- Shortlist with owner confirmation; never automatic identification.
- No social scraping; manual paste at most.
- No training, no GPU.
- Real local photos are the most valuable missing resource.

### 4.2 Conflicts and decisions

None of these was a contradiction between acceptance criteria. Each was a choice where lenses pulled apart. Decided by the user on 2 Dec 2026.

| # | Question | Lens positions | Recommended | **Decision** | Not chosen |
|---|---|---|---|---|---|
| D1 | Search area (L16 "at a given time") | **ML:** fixed percentile circles; no study gives radius by hour. **Product:** the requirement asks for an area at a given time, and growth demos better | Fixed circles | **Growing radius** (from product) | Fixed circles |
| D2 | Alert channel | **Cloud:** email and web push. **Product:** pet communities are on WhatsApp | Email, push, share link | **Email, push, share link** (both) | Email and push only; WhatsApp business alerts |
| D3 | Where data lives | **Cloud:** hosted Supabase outside the UAE is cheapest and simplest. **Privacy:** residents' photos and locations would cross borders | EU, testers only | **UAE hosting before any real data** (privacy) | EU with testers only; EU with real residents and express consent |
| D4 | When the owner is pushed an alert (L13) | **ML:** strict thresholds miss many true matches; loose ones are noisy. **Product:** the owner should be alerted | Push above 10%, queue the rest | **Owner chooses on the report; default is the 10% threshold plus queue** (user's own answer) | A single fixed rule |

**Where a decision rests on weak evidence**

- **D1:** the growth period and shape have no source. The screen must say so, and the reunion-case test in §1.1 is the way to replace them.
- **D3:** the UAE stack was not deployed or load-tested; prices are list prices; account and quota lead time are unknown; the team's self-hosting skill is unknown (B3). At demo scale month 12 costs USD 94.96, against USD 31.39 plus a EUR 16.99 VM for the cloud option; it adds 2 person-days of self-hosting setup and ongoing operations. It does **not** by itself keep data in the UAE (B11).
- **D4:** the three thresholds exist only for a public dog-face set. There are none for cats or street photos yet, and the option wording has not been tried on owners.

### 4.3 Differences from the earlier `docs/feasibility.md`

That file was left unchanged.

| Topic | Earlier | This analysis |
|---|---|---|
| Best tested model | ResNet-50, 87.01% top-5; DINOv2 and MegaDescriptor not reachable | Same ResNet-50 and CLIP figures reproduced; DINOv2-small 94.76%; MegaDescriptor-T 64.61% and non-commercial |
| Open-set behaviour | Not measured | Measured; much weaker than top-5 suggests |
| Cat identity data | None reachable | A CC BY 4.0 set exists on Kaggle (not yet run) |
| Indoor cats | "travelled 137 m" | 137 m is the 75th percentile; median 39 m |
| Dog distance | "No distance data found" | One single-shelter study, with caveats |
| VM price | "from EUR 5.49" | Pages checked here show EUR 5.99 and EUR 16.99–19.99, both marked unavailable; chosen UAE option priced in USD |
| 10× cost | Not modelled | §2.5 |
| Deadline | Cites a launch release saying December 2026 against a guide saying January 2027 | The supplied championship document says January 2027; the release was not opened here. Confirm (B1) |
| Effort | 32 pd, 8 h/week assumed | 32 pd Must after the decisions and the summary report; capacity left as scenarios |

### 4.4 Unverified or unresolved

- Matching on street photos, cats, birds, text descriptions: unverified.
- MiewID, MegaDescriptor-L, SigLIP, OpenAI CLIP, any detector: not run.
- The self-hosted UAE stack: not deployed or tested. Azure account and quota lead time.
- Search-zone growth rate: assumption.
- Reddit official terms; official PDPL text; WhatsApp UAE rates; file-backup coverage; VM availability and memory under load.
- The Huang 2018 article served the reviewer a CAPTCHA, so the cat figures have been read by the author only. Open it once to confirm.
- Dubai daily lost-pet volume: no data found.

### 4.5 Independent review

A reviewer on a different model (Claude Opus; this report was written with Claude Sonnet) received the goal, the acceptance criteria and the files.

| Pass | State of the report | Result |
|---|---|---|
| 1 | First draft | 13 pass, 5 fail (CV1, CL4, CL6, PR2, PR5) |
| 2 | After fixes | 17 pass, 1 fail (CL4) |
| 3 | After the four decisions and register-page notes (the reviewer was told the decisions) | **17 pass, 1 fail (CL4)** |

| Lens | Pass | Fail |
|---|---|---|
| ML | CV1, CV2, CV3, CV4, CV5, CV6 | – |
| Cloud | CL1, CL2, CL3, CL5, CL6 | **CL4**: no quote from Reddit's official terms, which refuse automated access |
| Product | PR1, PR2, PR3, PR4, PR5, PR6 | – |

CV5 passes on citations, but the reviewer could not open the Huang 2018 article. Wording corrections made after pass 3 (blocking-table layout, VM caveats, unpriced charges, share-link claim, this section) were not re-reviewed.

### 4.6 Next steps, in order

1. Answer B1–B4, share the register-page rules with the team and ask the organisers to confirm them (B10).
2. Collect consented photos and run the field test.
3. Answer B11 with a lawyer or mentor, and create the Azure subscription early.
4. Read Reddit's terms in a browser if Reddit still matters.
5. Approach one partner.
