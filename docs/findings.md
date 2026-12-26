# Review findings log

Reviews of `docs/requirments.md`, `docs/feasibility.md`, `docs/feasibility/poc-feasibility.md`, `docs/plan.md` and the spikes. Raw reports are kept unedited in `docs/findings/roundN/`. Each finding was checked against the files by the orchestrator before it was accepted.

Status terms: **fixed** = the repo was changed to address it; **open** = needs an action outside the docs (a run on AWS, a team or legal decision), and the docs now say so; **rejected** = not acted on, with the reason.

## Round 1 (5 reviewers, edits made)

| Reviewer | Agent and model | Lens | Reported | Rejected | Accepted and fixed | Accepted, open |
|---|---|---|---|---|---|---|
| r1 | agy, gemini-4-hydrogen-high | Senior ML re-ID engineer | 17 | 1 | 15 | 1 |
| r2 | opencode, nemotron-3.5-super-vl-free | First-time pet owner | 7 | 0 | 6 | 1 |
| r3 | opencode, deepseek-v4.1-flash-free | Senior delivery lead | 20 | 0 | 18 | 2 |
| r4 | opencode, big-pickle | PDPL counsel | 21 | 1 | 17 | 3 |
| r5 | opencode, mimo-v2.6-flash-free | Cross-check of numbers | 21 | 0 | 20 | 1 |
| **Total** | | | **86** | **2** | **76** | **8** |

Many reviewers found the same problem, so the 86 reports collapse into about 35 distinct issues (table below). Agent changes during the round: the first agy run failed on a missing command permission (retried with more allow-rules); the first nemotron run (`nvidia/nemotron-3.5-super-vl-120b-a12b`) failed with "response still truncated", so its lens was handed to `opencode/nemotron-3.5-super-vl-free`; mimo printed its report to the log instead of the file (extracted from the log). Not available: codex (usage limit until 13:02 on 13 Dec), opencode-go `deepseek-v4-pro` (monthly limit), nvidia `kimi-k3.1-pro` (queue limit).

### Distinct issues and what was done

| # | Issue | Reported by | Status | Change |
|---|---|---|---|---|
| 1 | Plan ignored the later study and decisions D1–D4; no authoritative source named | r1 F2, r2 F1, r3 F2, r4 F1 | fixed | `plan.md` Context and Decisions; pointer added at the top of `feasibility.md` |
| 2 | Hosted Supabase has no UAE region; "demo data only" contradicts real owner photos; cross-border undefined | r1 F2, r2 F1, r4 F1, F2, r5 F17 | fixed in docs; **open** (team and lawyer: keep D3 or accept consent, B11) | `plan.md` D3 note, Lambda pinned to `me-central-1`; `feasibility.md` §5 rewritten |
| 3 | Lambda spike never run on AWS; blank results table; 3,008 MB is a quota | r1 F1, r3 F4, r4 F9, r5 F4, F19 | fixed in docs; **open** (run `measure.sh` on AWS) | `plan.md` makes it step one of Phase 2; `lambda_embed/README.md` states it is unproven |
| 4 | Handler only returns the vector (no write-back), no S3 key unquote, no EXIF transpose, no crop | r1 F1, r3 F18, r4 F11, r5 F10 | fixed | `plan.md` lists it as new code |
| 5 | Lambda/S3/ECR and UAE stack absent from the cost model; VM price €5.49 unavailable | r3 F9, F16, r4 F8, r5 F3, r1 F13 | fixed (VM price, caveats) / **open** (`cost_model.py` lines not added; depends on the hosting decision) | `feasibility.md` cost table; `plan.md` Cost |
| 6 | Capacity counted from 3 Dec; phases sum to 33 not 32; overhead omitted; no sensitivity; verdict rests on 0.06 pd | r3 F1, F5, F6, r4 F16, F17, r5 F8, r1 F9 | fixed | `effort.py` (`--start`, sensitivity table), `feasibility.md` §7, `plan.md` phases sum to 36 |
| 7 | Cuts have no savings; two were not in the estimate | r3 F8 | fixed | cut list with pd in `plan.md` and `feasibility.md` |
| 8 | Static directory, summary report and self-hosting unpriced | r3 F7, F10, r4 F14, r5 F6, r1 F9 | fixed | three lines added to `effort.py` |
| 9 | Deadline framing: official page says January, 31 Dec is from a superseded release; no 31 Jan case | r3 F17, r4 F12, r5 F16 | fixed | `feasibility.md` §7, `effort.py` scenarios |
| 10 | Team cap 6 is official; 7 builders | r1 F14, r4 F13, r5 F7 | fixed | `feasibility.md` §7, `plan.md` open questions |
| 11 | Register-page terms (B10) and instructions (B6) missing from open questions | r3 F10 | fixed | `plan.md` open questions |
| 12 | Search zone: 137 m is a 75th percentile; dog and bird rows unsourced; birds should have no circle | r1 F7, r2 F2, F3, r3 F3, r4 F18, r5 F14, F15 | fixed | `feasibility.md` §6 replaced with the D1 table; `plan.md` Phase 4 |
| 13 | Hard filters on colour, time, distance remove the true pet | r1 F4 | fixed | `plan.md` Phase 2 (species hard, rest soft) |
| 14 | No open-set threshold or false-alert gate | r1 F3, r5 F9 | fixed in plan; the `dinov2-base` open-set run itself is a Phase 2 task | `plan.md` Phase 2; caveat in `feasibility.md` §3.2 |
| 15 | Match gate has no pass bar and is smaller than the field test | r3 F11 | fixed | `plan.md` Phase 2 (Recall@5 ≥ 70%, 50 identities, 60 queries) |
| 16 | Animal detector unpriced and untested; study chose an uploader crop box | r3 F19, r1 F13 | fixed | detector removed; crop box in Phase 1 |
| 17 | `parity_check.py` skips `model_int8_safe.onnx`; min cosine 0.94 and int8 mean 0.977 miss the 0.98 bar | r1 F6, r2 F4, r3 F20, r4 F10, r5 F11 | fixed | script and README now gate on mean and report the minimum |
| 18 | "int8-safe loses nothing" is not exactly true on dogs | r5 F19 | fixed | `lambda_embed/README.md` |
| 19 | Kaggle cat licence marked unverified but evidence file says CC BY 4.0 | r3 F14, r4 F6, r5 F5 | fixed | `feasibility.md` §3.2, §4, §5 |
| 20 | Data table says cat sets were never downloaded | r2 F5, r3 F15, r4 F7, r5 F2 | fixed | `feasibility.md` §4 |
| 21 | Cat counts disagree (518/13,536 vs 509/13,106; 69/2,796 vs 67/2,800); a filtered set cannot exceed the raw count | r2 F5, F6, r4 F7, r5 F2 | **open**: explained as filtering for the cat set; the HelloStreetCat 2,800 vs 2,796 mismatch is flagged in `feasibility.md` §4 but needs a check against the dataset | |
| 22 | §10 "downloads blocked" contradicts §3.2 | r1 F11, r5 F1 | fixed | `feasibility.md` §10 |
| 23 | "CPU is enough" cites GPU timings | r1 F10, r4 F15 | fixed | `feasibility.md` §3.2, §4 |
| 24 | Models row still suggests open_clip/timm and MegaDescriptor | r1 F12, r5 F12 | fixed | `feasibility.md` §4 |
| 25 | DINOv2, AvitoTech, MegaDescriptor missing from the licence table; "Public" is not a verdict | r1 F12, r4 F20, F21, r5 F13 | fixed | `feasibility.md` §5, §4 |
| 26 | "AvitoTech tied" overstated | r5 F20 | fixed | `feasibility.md` §3.2 |
| 27 | "GitHub Actions already set up" contradicts Phase 0 | r5 F21 | fixed | `feasibility.md` §4 |
| 28 | Schema gaps: owner, outdoor access, alert setting, sighting embeddings, consent records, retention | r1 F8, r4 F4 | fixed | `plan.md` data model |
| 29 | Consent too coarse; EXIF; withdrawal | r1 F14, r4 F4 | fixed | `plan.md` Phase 0 |
| 30 | Bystander and number-plate capture; blurring deferred | r4 F3 | **rejected** as POC scope (blurring stays deferred at 3 pd); mitigated by a finder notice, EXIF stripping and a removal request in Phase 0 | |
| 31 | PDPL records, breach playbook, DPIA, erasure | r4 F5 | fixed in part (retention and delete path in the schema); the rest is listed as pre-launch work and **open**; the article numbers quoted were not verified, so they are not used | `plan.md` open questions |
| 32 | Demand count cannot answer L35; started too late | r2 F7, r3 F13 | fixed | `feasibility.md` row 35; `plan.md` Phase 6 starts it in week 1 |
| 33 | Raw benchmark JSONs not committed | r1 F5, r5 F18 | **rejected** as an action (cannot regenerate without the datasets here); the README now says the files are local | `reid_benchmark/README.md` |
| 34 | Processor mismatch (`use_fast`) and stale benchmark README; `sec_per_image` rounding | r1 F15, F16 | fixed: rounding bug corrected, README documents the mismatch; code behaviour for `use_fast` left unchanged because it would change the published numbers | `reid_benchmark.py`, README |
| 35 | Requirements wording: movement example, unlisted vs found, social sources | r1 F17 | fixed | review notes appended to `requirments.md` |

## Round 2 (3 reviewers, edits made after all reports arrived)

| Reviewer | Agent and model | Lens | Reported | Rejected | Accepted and fixed | Accepted, open |
|---|---|---|---|---|---|---|
| q1 | Claude Sonnet subagent (agy hit its quota; resets about 12:54) | ML re-ID plus delivery lead | 12 | 0 | 12 | 0 |
| q2 | Claude Sonnet subagent (nemotron and every free opencode model failed or were out of free usage) | First-time owner plus PDPL | 10 | 0 | 10 | 0 |
| q3 | opencode, deepseek-v4.1-flash-free | Independent cross-checker | 12 | 0 | 12 | 0 |
| **Total** | | | **34** | **0** | **34** | **0** |

Four q1 reports duplicated q3 (open-set tool cannot run, VM price in the cost model, `run_all.sh` message, missing L42). Caveat: q1 and q2 were Claude Sonnet subagents, the same model family as the orchestrator, so their independence is weaker than an external agent's; the next round uses external agents once codex (13:02) and agy (about 12:54) are available again.

Fixes made: `reid_eval.py` limits stated and the work priced (+2 pd, Phase 2 now 6 pd, POC 38 pd, 15.4 h/week, all tables regenerated); `cost_model.py` VM price 16.99 and JSON regenerated, photo size comment aligned; `run_all.sh` message; `poc-feasibility.md` §3.8 and `poc_cost/cost.py` marked superseded for effort; hard-filter text and detector line in `feasibility.md` aligned with the plan; Lambda README no longer suggests `eu-central-1` for real photos; 1-point reproduction check changed to one query on street cats; gate caveats (±12 points, dogs only, provisional thresholds); memory chosen by measurement at 1, 2 and 3 GB; L42 and L15 added; `reunited` status, mark-as-found, handover and ownership check, relay messages, abuse reports, alerts and opt-in resident data added to the plan; real photos kept away from the Claude API until B11; PDPL article numbers marked unverified; plain-language terms added to the plan and the feasibility study; cost of real data under D3 added; gap figure corrected to 21 pd; exact-point visibility rule aligned.

## Round 3 (3 reviewers, no edits)
Pending.
