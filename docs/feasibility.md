# PetTrail – POC Feasibility Analysis

Date: 2 Dec 2026 · Scope: the January 2027 championship submission (prototype, pitch deck, demo video) · Source of requirements: [`docs/requirments.md`](requirments.md)

## 1. Verdict

**Feasible with cuts.** The core loop works with off-the-shelf parts: sighting photo → candidate match → owner confirms → trail and search zone → agent drafts alert and plan. The hard parts are elsewhere:

1. **Match quality on real photos is unproven.** On aligned dog-face crops, the best off-the-shelf model gets the right dog into the top 5 for 87.01% of sightings (§3). Real sightings are full-body, distant, badly lit shots, so expect lower numbers. That's why the product always shows the top 5 to a human and never auto-confirms.
2. **Time is the binding constraint, not technology.** The trimmed POC needs about 10 hours a week from each of 6 members if the deadline is mid-January, or about 15 if it's 31 December; sources disagree (§7). At 8 hours a week it does not fit, so cut further or commit more time.
3. **Several requested data sources are off-limits.** Facebook and Instagram prohibit automated collection without written permission, so social-media ingestion is out of the POC (§5).

## 2. Requirements traceability

Every bullet in `docs/requirments.md`, by line number. Feasibility: **H**igh / **M**edium / **L**ow. POC: **In**, **Stub** (simplified or faked for the demo), **Out**.

| Line | Requirement (short) | Raised by | Feasibility | POC | Notes / dependency |
|---|---|---|---|---|---|
| 9 | Narrow scope to lost pets | Mohammad Ali | H | In | Scope decision, agreed by the team |
| 10 | "Command HQ" with crowdsourced sightings | Mohammad Ali | H | In | Owner dashboard: profile, sightings, map |
| 11 | Anyone posts geotagged animal photo | Mohammad Ali | H | In | Browser GPS or EXIF; manual map pin fallback |
| 12 | Match sighting photo to lost-pet DB | Mohammad Ali | M | In | Re-ID quality risk (§3) |
| 13 | Owner gets alert and checks photo | Mohammad Ali | H | In | Email/web push |
| 14 | Confirm → link as sighting | Mohammad Ali | H | In | Feeds trail and search zone |
| 15 | No match → unlisted pet | Mohammad Ali | H | In | Stored and re-checked when new lost reports arrive |
| 16 | Movement map + estimated area | Mohammad Ali | M | In | Heuristic, not a trained model (§6) |
| 17 | Example: cat local vs bird far | Mohammad Ali | M | In | Species parameters (§6); birds low confidence |
| 18 | AI focus areas (heading) | Mohammad Ali | – | – | Covered by lines 19–20 |
| 19 | AI: identify pet from pictures | Mohammad Ali | M | In | Same as line 12 |
| 20 | AI: movement maps / where it might be | Mohammad Ali | M | In | Same as line 16 |
| 21 | Hero badge gamification | Mohammad Ali | H | Out | Low value for POC; later |
| 24 | Match by face, fur, physical traits | Harshith | M | In | Embeddings + LLM-extracted attributes as filters |
| 25 | Live map of sightings | Harshith | H | In | MapLibre + OpenFreeMap |
| 26 | Alerts to nearby residents | Harshith | M | Stub | Needs a user base; demo with seeded users |
| 27 | Connect with volunteers, clinics, shelters | Harshith | M | Stub | Static directory in POC; partnerships later |
| 28 | New report vs existing; else new found-pet report | Harshith | H | In | Same flow as lines 12–15 |
| 31 | Pet pre-registration registry | Rohit | H | Out | Deferred (2 pd in §7). Later: same form as a lost report with status "safe"; no training needed, profiles just join the gallery |
| 34 | Agent amplifies, charts, helps owner sift sightings | Muhammad | M | In | Agent ranks and groups sightings for the owner |
| 35 | Research demand data (sightings/day) | Muhammad | M | In | Manual count of UAE lost-pet group posts for the deck (needs consent / public counts only) |
| 36 | Situational Dubai map from social posts | Muhammad | L | Out | Depends on line 49 data, which is restricted (§5) |
| 37 | Inspiration: iwm.diskin.net | Muhammad | – | Out | Reference only |
| 40 | Image recognition, found vs lost DB | Chandni | M | In | Same as line 12 |
| 41 | Open questions (heading) | Chandni | – | – | Lines 42–43 |
| 42 | Assess market capability? | Chandni | H | In | §8 competitor list; demand count from line 35 |
| 43 | Where are project instructions? | Chandni | – | – | Needs the organisers; affects deadline (§7) |
| 46 | Primary: image recognition | Anas | M | In | Same as line 12 |
| 47 | Text-only sightings | Anas | H | In | LLM extracts attributes; matched on attributes + location/time |
| 48 | Predict location/trail by species | Anas | M | In | Same as line 16 |
| 49 | Pull posts from Reddit, Instagram, Facebook | Anas | L | Out | Meta prohibits scraping; Reddit terms unverified (§5). POC: manual paste of a post |
| 52 | Abdulmunim: agreed, no requirements | Abdulmunim | – | – | – |
| 55 | Register individually, AIU name | Bilal | H | – | Process, not product. Note: 7 builders vs a reported 6-member cap, to be confirmed (§7) |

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
- **No cat or bird identity dataset was reachable from this environment.** PetFace covers cats, dogs, parakeets and more, but it's research-only and needs a request form. The team should request it to test cats and birds.
- **Stronger models to try next:** DINOv2 and MegaDescriptor (an animal re-ID model). Their weights are on Hugging Face, which this environment couldn't reach, so run them on a laptop.

## 4. Resources needed for the POC

**Infrastructure**
| Item | Choice for POC | Why |
|---|---|---|
| Database + vector search + auth + photo storage | Supabase Pro (Postgres + pgvector) | One service covers DB, vectors, storage and auth; Free tier's 1 GB storage is exceeded in month one (§4 costs) |
| App server + embedding worker | 1 small VM (e.g. Hetzner Regular Performance) or the team's existing cloud credits | CPU is enough for the embedding speed measured in §3 |
| Maps | MapLibre GL + OpenFreeMap tiles | Free, commercial use allowed, no API key; no SLA |
| LLM | Claude Haiku 5.5 for extraction, Sonnet 5.5 for agent plans | Cheap vision extraction; stronger model only for planning |
| Notifications | Email + web push | No SMS/WhatsApp costs or approvals for POC |
| Code + CI | GitHub (`techmanasi/petTrail`) + GitHub Actions | Already set up |

**Data**
| Item | Status | Use |
|---|---|---|
| DogFaceNet (CC BY 4.0) | Downloaded in spike | Dog re-ID benchmark |
| PetFace (research-only) | **Team must request** | Cats/birds/other pets benchmark |
| Multi-pose dog dataset (CC BY 4.0): 1,657 images of 192 dogs in different postures and perspectives | Not yet downloaded | Dog re-ID on more varied photos than face crops |
| Cat Individual Images (Kaggle): 13,536 everyday camera/phone images of 518 cats, described by Kaggle as "for cat face recognition" | Not yet downloaded; licence unverified | Cat re-ID benchmark; check samples for framing |
| HelloStreetCat Individuals (Kaggle): 2,796 livestream images of 69 cats, frontal and top views | Not yet downloaded; licence unverified | Street-sighting-style cat re-ID test |
| 30–50 real UAE pet photos, same animals in several shots, with owners' consent | **Team must collect** | Realistic match-quality check + demo scenario |
| Huang 2018 lost-cat distances; Movebank pet-cat GPS (CC0) | Public | Search-zone parameters |
| OpenStreetMap data (ODbL) | Public | Map context: parks, roads |
| Count of lost/found pet posts in UAE groups over a few weeks | **Team must collect** (manual, public counts only) | Demand slide |

**Models & APIs:** open_clip / timm (or DINOv2 / MegaDescriptor if they test better), Claude API key with a spend cap.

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
| Embeddings (self-hosted on VM) | $0.00 |
| **Total** | **$31.39** + VM from €5.49 |

New photo storage is about 1.61 GB a month, above the Supabase Free tier's 1 GB.

The LLM is a small share; the fixed Supabase Pro fee dominates. A one-off demo can run on Supabase Free if photos are kept under 1 GB.

## 5. Licences, terms and privacy

| Source | Verdict for POC | Primary source |
|---|---|---|
| DogFaceNet dataset | **Usable**, CC BY 4.0 (credit the authors) | [Zenodo record](https://zenodo.org/records/12578449) |
| PetFace dataset | **Research-only**: OK for benchmarking, not for a product | [PetFace page](https://dahlian00.github.io/PetFacePage) |
| Multi-pose dog dataset | **Usable**, CC BY 4.0 (credit the authors) | [Mendeley Data record](https://data.mendeley.com/datasets/v5j6m8dzhv/1) |
| Cat Individual Images | **Unverified**: Kaggle loads the licence with JavaScript, so it couldn't be read here; check the "License" field on the page before use | [Kaggle page](https://www.kaggle.com/datasets/timost1234/cat-individuals) |
| HelloStreetCat Individuals | **Unverified**: no dataset licence in the paper (its CC BY-NC-SA 4.0 covers the paper only); check the Kaggle page | [Kaggle page](https://www.kaggle.com/datasets/tobiastrein/heellostreetcat-individuals), [paper](https://arxiv.org/abs/2501.02112) |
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
- **Cross-border transfer** (Articles 22–23) is restricted to adequate jurisdictions or listed exceptions such as express consent. The POC uses EU/US hosting with demo data only; production should use a UAE cloud region or get express consent.
- DIFC and ADGM have their own regimes.

Sources: [UAE legislation portal](https://uaelegislation.gov.ae/en/legislations/1972/download), [Herbert Smith Freehills summary](https://www.hsfkramer.com/ja/insights/2021-12/new-data-protection-law-introduced-in-the-uae-%E2%80%93-10-key-takeaways), [US trade.gov note](https://www.trade.gov/market-intelligence/united-arab-emirates-allows-cross-border-data-flows-personal-data).

## 6. Search-zone heuristic

No public dataset of lost-pet trajectories was found, so the POC uses a transparent rule: a circle around the last confirmed sighting (or the last-seen point) whose radius grows with time up to a species cap. Each new confirmed sighting re-centres the circle and resets the clock.

| Species | Start radius | Cap | Growth | Basis |
|---|---|---|---|---|
| Cat, indoor-only | 137 m | 500 m | to cap over 7 days | Indoor-only cats travelled 137 m; 75% of all cats found within 500 m ([Huang 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5789300)) |
| Cat, outdoor access | 500 m | 1,609 m | to cap over 7 days | Start: 75% of all cats found within 500 m. Cap: "up to 75% of cats with outdoor access traveled 1,609 m" ([Huang 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC5789300)). That is a 75th-percentile figure, not a maximum, so using it as the cap is an **assumption** that misses roughly a quarter of outdoor cats. The 7-day growth period is also an **assumption**, tied to the paper's "search thoroughly in the first week" advice |
| Dog | 1.6 km | 5 km | to cap over 3 days | **Assumption.** No distance data found; validate with a UAE rescue group |
| Bird | 2 km | 10 km | to cap over 1 day | **Assumption.** Low confidence; rely on community alerts |

Weighting inside the circle (parks, quiet streets over highways, using OSM) is an **assumption** to tune later. Every reunion produces a real trajectory, so the team's own data replaces these numbers over time.

## 7. Timeline and capacity

From `spikes/cost_model/effort.py` (edit its assumptions and re-run):

```
weeks available           6.1
capacity (person-days)    29.5
POC scope effort          32 pd (+15% overhead = 36.8 pd)
deferred scope effort     25 pd
full scope incl. deferred 65.5 pd
POC fits: False  (slack -7.3 pd)
hours/week per member needed for POC scope: 10.0
if the deadline is 2026-12-31: 4.0 weeks, 15.3 h/week per member needed
```

**Assumptions to replace with real numbers:**
- **Deadline: sources conflict, so confirm with the organisers this week.** The 7 Oct 2026 [Dubai Chambers launch release](https://www.dubaichambers.com/en/w/hamdan-bin-mohammed-launches-create-ai-agents-championship-to-inspire-transformative-ideas-for-global-good) says "Registration will close in December 2026". A [later guide](https://obgulf.com/insights/create-ai-agents-championship-dubai-guide) says the programme page (updated 15 Oct) lists registration closing and submissions due in January 2027, with no exact day. The model assumes 15 Jan 2027. If the cut-off is 31 Dec 2026, each member needs about 15 h/week, which makes the cuts below mandatory.
- **Team:** 6 members at 8 h/week, with 20% lost to holidays and 15% coordination overhead.
- **Team size:** the WhatsApp group has 7 builders. The organiser's own timeline summary and the [obgulf.com guide](https://obgulf.com/insights/create-ai-agents-championship-dubai-guide) say teams may have up to six members, but the official launch release states no cap. **Confirm with Bilal** whether this is one team.

**Critical path:** intake app → embedding + vector search → match review → trail map + search zone → agent actions → demo scenario → video. The deck can be done in parallel from week 2.

**If capacity stays at 8 h/week**, cut a further ~8 person-days: use one notification channel, a scripted (non-live) agent plan in the video, and a minimal deck.

## 8. Top risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| 1 | Match quality too low on real sighting photos | Med | High | Always show top 5 + owner confirms; filter by species/colour/location/time; test real photos early; try MegaDescriptor/DINOv2 |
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
- **Network limits in the analysis environment.** Hugging Face, Kaggle and Zenodo downloads were blocked, so the stronger models (DINOv2, MegaDescriptor) and any cat or bird identity data couldn't be tested. Only weights and data available from GitHub releases were used. Reddit's terms page was also blocked.
- **Optimistic test images.** The benchmark uses aligned dog-face crops. Real sighting photos haven't been tested.
- **Unconfirmed planning inputs.** Team capacity (8 h/week), the deadline (15 Jan 2027) and pilot volumes are assumptions until the team and organisers confirm them.
- **Not legal advice.** The PDPL notes summarise secondary sources; confirm with counsel before launch.
