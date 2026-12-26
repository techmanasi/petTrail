# PetTrail POC: implementation plan

## Context
PetTrail is a lost-pet recovery app for the AI Underground entry to the Create AI Agents Championship. The official page says submission is due in **January 2027** (no day published; `docs/create-ai-agents-championship.md:42-43`). The repo holds research only: `docs/requirments.md`, two feasibility studies, and spikes (`reid_benchmark`, `reid_openset`, `cost_model`, `poc_cost`, `lambda_embed`). **No product code exists.** This plan turns the POC scope into a build order.

**Sources of truth, in order (effort figures excepted: they come from `spikes/cost_model/effort.py`, which supersedes the older 32 pd / 3 Dec figures in `poc-feasibility.md` §3.8):** the four team decisions D1–D4 and the search-zone and privacy findings in [`docs/feasibility/poc-feasibility.md`](feasibility/poc-feasibility.md) (the later study); then [`docs/feasibility.md`](feasibility.md) for the re-ID benchmark and cost model; then the spikes. Where they differ, the later study wins and this plan says so.

Scope: every row marked **In** or **Stub** in `docs/feasibility.md` §2, with the later study's statuses noted where they differ: it marks L31 (pet registry) and L47 (text sightings) **Should** and L27 **Later**. This plan keeps L31 deferred (see open questions) and L47 in. Deferred: pet registry, hero badges, situational map, social-media scraping (Meta prohibits it; Reddit unreviewed), automatic blurring.

**Effort and time** (`python spikes/cost_model/effort.py`, from 13 Dec): 38 pd of POC work, 43.7 pd with the 15% overhead, against 22.6 pd of capacity for 6 people at 8 h/week to 15 Jan. It does not fit: about 15.4 h/week per member is needed (about 28 for 31 Dec). Phases below sum to 38 pd. The cut list at the end saves only about 6.5 pd, so the team must also raise hours, move the deadline or shrink the scope.

**Terms:** *pd* = person-day (8 hours of one person); *L12* = line 12 of `docs/requirments.md`; *B1–B11* = the blocking questions in `poc-feasibility.md`; *D1–D4* = the team decisions there; *embedding* = the list of numbers a model produces for a photo; *Recall@5* = how often the right animal is in the first five candidates; *pgvector* = Postgres search over embeddings; *ONNX int8-safe* = the compressed model file the Lambda spike measured.

## Decisions carried over and parked
- **D1** growing search radius; **D2** email, web push and a share link; **D4** owner chooses the alert setting (default 10% threshold plus queue). All adopted below.
- **D3: UAE hosting before any real data is accepted.** Hosted Supabase has no Middle East region, so it may hold **seeded test data only**. Real data needs the UAE stack (self-hosted Supabase on Azure UAE North, +2 pd, in the 38 pd). **Parked for the team:** whether to keep D3 or accept express-consent cross-border processing; open question B11 (Claude API, email, push and tile providers) needs a lawyer.
- **Embeddings on AWS Lambda** (chosen for this plan): pin the region to `me-central-1` (UAE). Never fall back to `eu-central-1` with real photos, because that is a cross-border transfer. **Unproven:** the spike has never run on AWS; if `me-central-1` refuses arm64 or the cold start fails the bars, the fallback is the CPU worker on the UAE VM.

## Stack
| Layer | Choice | Source |
|---|---|---|
| App + API | Next.js (TypeScript), route handlers | new; one language for UI and server. Hosting: on the UAE VM under D3 |
| DB, vectors, auth, storage | Supabase (Postgres + pgvector, Auth, Storage): hosted for test data, self-hosted on Azure UAE North for real data | `poc-feasibility.md` D3 |
| Embeddings | Lambda, ONNX int8-safe DINOv2-base (768-d), memory chosen by measurement (local peak 394 MB; 3,008 MB is only the new-account quota; CPU share scales with memory, so the 0.19 s figure holds near 3 GB and must be re-measured at 1, 2 and 3 GB with a full-size phone photo) | `spikes/lambda_embed` |
| LLM | Claude Haiku 5.5 (extraction), Sonnet 5.5 (agent plans and sighting sifting) | `docs/feasibility.md` §4 |
| Map | MapLibre GL + OpenFreeMap tiles | `docs/feasibility.md` §4 |
| Notifications | Email + web push + "Share to WhatsApp" link (D2) | `poc-feasibility.md` |

**Model choice:** `docs/feasibility.md` §3.2 picks DINOv2-base (best on all three datasets, 768-d); `poc-feasibility.md` picked DINOv2-small (384-d) before those runs. This plan uses base; re-check the vector size if the team switches.

**Photo path (confirm before Phase 2):** the app uploads to a bucket with a presigned URL; the Lambda reads the photo, returns the vector, and a new writer stores it. The spike's `handler.py` only **returns** the vector and reads the key from the S3 event as is, so the write-back, `unquote_plus` on the S3 key and `ImageOps.exif_transpose` are **new code** (inside Phase 2). Keep photos in one place only.

**Cost:** `spikes/cost_model` ($31.39 a month) prices a VM-based path with $0 embeddings; its $31.39 is the monthly total **excluding** the VM (€16.99 or more). It has no line for Lambda, S3, ECR or the UAE stack ($94.96 a month per `poc-feasibility.md`). Add these lines before quoting a cost in the deck.

## Data model (Postgres, pgvector)
- `profiles` (owner/finder; contact via in-app relay only)
- `consents` (profile_id, purpose, recipients and countries, notice version, timestamp, method, withdrawn_at)
- `pets` (owner_id, species, outdoor_access, colour, markings, size, description, status: lost | found | reunited | unlisted, last_seen point + time, alert_preference per D4, retention_until)
- `photos` (owner pet or sighting, storage key, `embedding vector(768)`, crop box); one table for both pets and sightings so unlisted sightings can be matched against new lost reports
- `sightings` (pet or unlisted, photo or text, point, seen_at, reporter, extracted attributes JSON, status: pending | confirmed | rejected | unlisted)
- `match_candidates` (sighting_id, pet_id, score, rank, owner_decision)
- `search_zones` (pet_id, center, radius_m, computed_at, basis)
- `agent_runs` (pet_id, kind, output, created_at)
- `directory` (volunteers, clinics, shelters; static seed)
- `messages` (relay between owner and finder), `abuse_reports`, `alerts` (delivery log), and for nearby alerts an opt-in `home_area` (rounded) and `push_endpoint` per resident, with a consent purpose in `consents`; each has a retention period
HNSW or IVFFlat index on `photos.embedding` (cosine). Public locations are rounded; the owner sees a sighting's exact point only after confirming it, and before that sees the rounded point. Every row has a retention date and a delete path.

## Phases (pd sum to 38, matching `effort.py`)

### Phase 0: Scaffold, hosting and privacy basics (5 pd)
- Next.js app, Supabase migrations, GitHub Actions (none exist yet): lint, typecheck, tests (1 pd).
- UAE self-hosted stack for real data (2 pd, decision D3); hosted Supabase only for seeded test data meanwhile.
- Consent per purpose (not one boolean), notice version and withdrawal; English first, Arabic wording needs a native reviewer (2 pd with the rest of the privacy basics, which also covers the in-app contact relay: a one-way message form, with live chat deferred). EXIF is stripped after GPS and time are read. Sighting form tells finders not to upload identifiable people or plates and offers a removal request.

### Phase 1: Intake and extraction (7 pd): L9–11, L15, L28, L47
- Lost-pet report: species, photos from several angles with an **uploader-drawn crop box**, description, last-seen pin and time, indoor/outdoor, alert setting.
- Sighting form: photo or text only, GPS or EXIF, manual pin fallback, time.
- Claude Haiku extraction of species, colour, markings and size; stored as JSON.
- **Until B11 is answered, real photos and descriptions do not go to the Claude API;** extraction and the Phase 2 gate use seeded or consented test data only.
- No match creates an **unlisted** record (private; re-checked on new lost reports).

### Phase 2: Matching (6 pd = 3 matching and search + 2 Lambda run, write-back and open-set thresholds + 1 real-photo gate, the half of `effort.py`'s 2 pd demo-and-check line; the other half is the seeded scenario in Phase 6): L12, L19, L24, L40, L46
- **First:** deploy `Dockerfile.onnx` to Lambda in `me-central-1`, run `measure.sh`, fill the README results table, and decide memory from the cold and warm bars measured at 1, 2 and 3 GB, not from peak memory alone. If the bars (cold < 10 s, warm < 1.5 s) fail, switch to the VM worker.
- New code: S3 key unquoting, EXIF orientation, crop box, and write-back of the vector.
- Candidate search: **species is a hard filter; colour, time since lost and distance are soft weights** (`poc-feasibility.md` §1.4 step 3: a hard filter on a wrong colour or place removes the true pet). Top 5 from pgvector using the best photo per pet. Never auto-confirm.
- **Open-set:** `spikes/reid_openset/reid_eval.py` today supports only `dinov2-small`, `megadescriptor-t-224`, `resnet50` and `clip-b32-laion` (no `dinov2-base`, no ONNX). Extend its `build()` with `dinov2-base` and an ONNX encoder (reuse `onnx_encoder` from `parity_check.py`), then run it to set the push-versus-queue thresholds of D4. This is in the 2 pd line above. Closed-set top-5 alone is not enough: DINOv2-small drops from 94.8% to 42% at 1% false alerts.
- **Gate (start collecting photos in week 1):** a gallery of 50 local **dogs** and at least 60 query photos from different days and phones (the source defines it for dogs; there is no cat threshold until local cats or the Kaggle set are run, so cats are not gated). With 60 queries the result is about ±12 points, and the D4 thresholds come from a public dog-face set, so treat them as provisional until measured on local photos, passing **Recall@5 ≥ 70% and at least the ResNet-50 baseline**. If it fails, show the shortlist as "possible, unconfirmed" and rely on attributes and location.

### Phase 3: Owner command HQ and alerts (5 pd): L10, L13–14, L25
- Owner dashboard: profile, sightings, live map. A **mark as found** action sets the status to `reunited`, stops alerts and starts the retention timer (90 days per `poc-feasibility.md`).
- Handover: after the owner confirms, the owner and finder exchange messages through the relay and the owner is asked to describe a feature only the owner would know (an ownership check) before contact details are shared.
- Alert per D4: push above the owner's chosen threshold, queue the rest. Owner confirms or rejects; confirmation links the sighting and location.
- Email and web push, plus the share link (D2) carrying only a link and a coarse area.

### Phase 4: Trail and search zone (4 pd): L16–17, L20, L48
- Pure, unit-tested function for decision D1 (`radius(t) = start + (end − start) × min(1, t/T)`), parameters from `docs/feasibility.md` §6: indoor cat 39→137 m over 7 days; outdoor cat 300→1,609 m over 7 days; unknown cat 50→500 m; dog 122 m→1.6 km over 3 days; **birds and other: no circle**. Each confirmation re-centres and restarts t.
- Map: confirmed sightings as a timeline polyline plus the circle. The screen says the distances come from studies outside the UAE and the growth rate is an assumption.

### Phase 5: Agent actions and stubs (5 pd): L26–27, L34
- Nearby-resident alerts are opt-in (rounded home area, own consent purpose). Sonnet drafts nearby-resident alert text, flyer text and a 24-hour search plan from the current zone, and groups and ranks sightings for the owner. May be scripted in the video.
- **Stubs:** alerts to seeded demo users; static volunteer/clinic/shelter directory with a relay contact action (1 pd).
- Manual "paste a post" box that runs extraction on pasted lost/found posts (replaces social ingestion, L49).

### Phase 6: Demo, delivery and submission (6 pd)
- Seeded demo scenario (a lost cat, three or four sightings, one unlisted, one false match) and a reset script (1 pd). Safety basics: contact only through the relay form, no phone numbers, report button, upload limits, Claude spend cap.
- Pitch deck and demo video (4 pd; start in week 2 in parallel).
- **Summary report** required by the register page (1 pd).
- Market capability (L42): a one-slide competitor comparison from `docs/feasibility.md` §8, built beside the deck.
- Demand slide (L35): start the count of named public pages in **week 1** (four weekly counts), report it as a sample, never as a Dubai figure.

## Reuse
- `spikes/lambda_embed/app/handler.py` and `preprocess.py` as the base (not as-is; see Photo path), `Dockerfile.onnx`, `measure.sh`.
- `spikes/reid_benchmark/reid_benchmark.py` (closed-set protocol) and `spikes/reid_openset/reid_eval.py` (open-set, thresholds).
- `spikes/cost_model/effort.py` and `cost_model.py`; `docs/feasibility.md` §6.

## Verification
- **Lambda:** `measure.sh` cold and warm timings and a filled results table (nothing is proven until this is run on AWS).
- **Embedding parity:** `spikes/lambda_embed/parity_check.py` now includes `model_int8_safe.onnx`; gate on mean cosine ≥ 0.98 and report the minimum (measured 0.94).
- **Matching:** the production matcher on the DogFaceNet and street-cat splits reproduces `reid_benchmark` (dogs 96.8% within 1 point; street cats about 68–70% within one query, which is 1.5 points on 67 queries); open-set false-alert rate recorded; then the real-photo gate in Phase 2.
- **Search zone:** unit tests per species for radius over time, re-centre and restart on confirmation, clamping at the end radius, and no circle for birds.
- **Flow:** Playwright end to end: report lost cat, submit a sighting, candidate appears, owner confirms, map shows the trail and circle.
- **Privacy:** public pages show only rounded locations and no contact details; consent required before upload; EXIF stripped; withdrawal and delete paths work.
- **Demo:** run the seeded scenario from a clean database before recording.

## Cut list (pd saved, before overhead)
1. Scripted, non-live agent plan ≈2.
2. One notification channel ≈1.
3. Minimal deck and one-take video ≈2.
4. Drop the static directory ≈1.
5. English-only consent ≈0.5.
Total ≈6.5 pd, against a 21 pd gap at 8 h/week. Not enough alone; see Context.

## Open questions for the team
- **Deadline:** which day in January 2027 (B1)? Registration may close earlier.
- **Team:** the official cap is 6 and the group has 7 builders: who is on the team entry (B2)?
- **Hosting:** keep D3 (UAE stack) or accept express-consent cross-border processing? B11 needs a lawyer.
- **Instructions and terms:** does AI Underground have its own instructions (B6), and do the register-page terms apply (B10)?
- **Photo path:** S3 versus Supabase Storage for uploads (see Photo path).
- **Pet registry (L31):** `poc-feasibility.md` calls it the best cold-start lever; this plan defers it (2 pd). Reverse that if the team wants it.
- **Licences:** HelloStreetCat licence still unverified; AvitoTech licence unchecked (benchmark only).
- **Before real users (not in the POC):** a PDPL record of processing, a breach-notification playbook, an impact assessment for image matching and location, an erasure-request flow and a lawyer's review of consent and cross-border wording. The article numbers a reviewer quoted for these were not verified.
