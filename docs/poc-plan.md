# PetTrail POC: task plan to 31 December 2026

Written Sat 26 Dec. Target: a working POC by **Thu 31 Dec**, on **AWS free tier**, with **test data only**. This is a task plan; no product code exists yet. It reschedules [`plan.md`](plan.md), whose design still applies except where [Decisions](#decisions-needed) says otherwise.

## What changed since `plan.md`

| Fact | Effect |
|---|---|
| AWS UAE region `me-central-1`: third-party reports say it still cannot reliably host applications ([AWSDown](https://awsdown.com/incidents/evt-AWS_MULTIPLE_SERVICES_OPERATIONAL_ISSUE_5E6B8_EF2498889B5), [Security.io](https://www.security.io/articles/2026/09/18/aws-middle-east-data-loss)). **Not confirmed** on an AWS page | Use another region. Test data only, so no real personal data leaves the UAE |
| The [championship page](https://www.dubaichamberdigital.com/en/create-ai-agents) (updated 24 Nov) says registration and submission are both January 2027, no day. One FAQ line says "registration stage (Nov-Dec)" | Register now (H1) |
| New AWS accounts get USD 100 in credits, up to 100 more; the free plan ends after 6 months or when credits run out ([AWS docs](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)). Older accounts do not get them | H3 checks which kind the account is |
| `aws sts get-caller-identity` fails on the build Mac; Docker is not running | H3, H4 block deployment |
| No time for the real-photo gate (50 local dogs, 60 queries) | Report public-dataset numbers plus a small, labelled team-photo check |

## Architecture for this POC (proposed, decision P1)

One arm64 EC2 instance running Docker Compose: the Next.js app, a small Python embedding service (the ONNX path of `spikes/lambda_embed/app/handler.py`), Postgres with pgvector, and photos on disk. CloudFront in front for HTTPS, which browsers require for location and web push (general web-platform knowledge, not re-checked). The same Compose file runs on the Mac, and can later move to a UAE host.

**Provider- and model-agnostic (team requirement, 26 Dec).** No model name appears in app code. One file, `config/models.json`, gives each role (extraction, agent) a `provider:model` value and an ordered list of fallbacks; changing it and restarting switches models. The app uses the Vercel AI SDK [provider registry](https://github.com/vercel/ai/blob/main/content/docs/03-ai-sdk-core/45-provider-management.mdx); each provider's key comes from the environment (Google: `GOOGLE_AI_STUDIO_KEY`, passed to the provider explicitly). Adding a provider means one registry entry and its key.

```json
{ "extraction": ["google:gemini-3.5-flash-lite", "google:gemini-3.5-flash"],
  "agent":      ["google:gemini-3.5-flash", "google:gemini-3.8-flash"] }
```

**Default provider is Google AI Studio** (the team has no Claude API credits). On 26 Dec both default models read an image and made a tool call with the team's key; `gemini-3.8-flash` and `gemini-3.7-flash` returned "high demand" errors on some calls, hence the fallbacks. Google's [terms](https://ai.google.dev/gemini-api/terms-archive/terms_10_07_25) (archived copy; current version not checked) say unpaid use may be used to improve Google products and must not contain personal information: **send test data only**. This does not change the photo-matching model (DINOv2).

**Unverified, check in H3:** that the account can launch `t4g.small` (2 GB), its cost against the credits, and that 2 GB is enough (the embedding spike peaked at 394 MB locally).

## Who does what

`H` = a person. `A` = a coding agent: one task, one branch, one PR into a `poc` base branch. Dates are targets, not estimates from measured agent speed, and there is **no capacity check**: `plan.md` already showed a shortfall for people starting on 13 December. A5, A6 and A7 all falling on the 29th is the tightest point. Owners for `H` tasks are not assigned yet.

### Human tasks (these are the critical risk)

| ID | Task | Depends | Due | Done when |
|---|---|---|---|---|
| H1 | Each listed member registers; email createaiagents@bncpublishing.net to ask the closing day and whether the register-page terms apply; ask AI Underground if it has its own instructions; agree the same registration answers and the AI Underground name | H2 | 26 | Confirmation emails held; question sent |
| H2 | Fix the team list (maximum 6, group has 7 builders) | — | 26 | Names written down |
| H3 | Restore AWS access, note free or paid plan, set a budget alert, set up the region chosen in H6 (P5) | H6 | 27 | `aws sts get-caller-identity` succeeds; alert exists; `t4g.small` shown as launchable; the monthly cost of the instance, disk, public address and CloudFront is within the remaining credits (if not, the free-tier target is missed and the team decides) |
| H4 | Model API key with a spend limit: Google AI Studio key in `.env` (git-ignored). A second provider is optional | — | 27 | Google key works (tested 26 Dec); **spend limit and billing not checked** |
| H5 | Photos of 10+ team or consenting friends' pets, 3+ each from different days, no people or plates. Used for A11 on the Mac only: never on the hosted stack, never sent to Claude | — | 29 | Files in a team-only folder, consent noted |
| H6 | Answer the decisions below | — | 27 | Answers recorded in this file |
| H7 | Review deck and summary report | A12 | 30 | Comments given |
| H8 | Record the demo video | A10, A12 | 31 | Video file plays through the whole scenario |
| H10 | Create the AWS role for GitHub (OIDC, `poc` branch only) and add repository secrets; require the test check on `poc` if the GitHub plan allows it on a private repo | H3 | 28 | A workflow run gets AWS credentials |
| H9 | Start Docker Desktop on the build Mac | — | 26 | `docker info` succeeds |

### Agent tasks

| ID | Task | Depends | Due | Done when |
|---|---|---|---|---|
| A0 | Scaffold: app, Compose, schema, migrations, CI, **interface contracts** (embed, match, agent tools, model registry with one setting per role) | H6, H9 | 27 | `docker compose up` serves a page; CI green |
| A1 | Embedding service from `handler.py`; EXIF orientation, uploader crop box | A0 | 28 | With the int8-safe file present, `parity_check.py` reports mean cosine ≥ 0.98 (it only prints, so the number is read and recorded; a missing file is a failure); service vectors match local ONNX int8-safe on 20 photos (cosine ≥ 0.999) |
| A2 | First deploy of the A0 skeleton plus the model file to AWS (early, to find problems) | A1, H3 | 28 | Public HTTPS URL loads behind an HTTP password enforced on the server (401 without it, also at the server's own address); password prompt and a QR-scanned link tried on a phone; memory use after one embedding is recorded and under 2 GB |
| A3 | Intake: lost report, sighting (photo or text), GPS/EXIF, manual pin, owner accounts; **reporting needs no account** (rate-limited; a guest is tracked by a random ID in a first-party cookie, stated in the notice), consent per purpose with notice version and withdrawal, EXIF strip, upload limits, retention date and delete path; **owner photos optional at report time** (a description is enough) and can be added later | A1, A2, A16 | 28 | Playwright: both forms save; stored photo has no EXIF; consent withdrawal and record deletion work; a saved photo gets its vector, checked on the public URL, or on the Mac if A2 has slipped |
| A4 | Extraction with the configured model; "paste a post" box | A3, H4 | 29 | Fixture photo and text give valid JSON; API failure shows a fallback; the same fixtures pass after switching to another model in the config file alone |
| A5 | Matching: species hard filter; colour, time, distance soft; top 5; **text-only sightings matched on extracted attributes, place and time**; a pet with no photo yet is matched the same way (always queued), and adding a photo re-checks earlier sightings; push or queue by the threshold (default 10% false alerts); extend `reid_eval.py` to DINOv2-base ONNX | A1, A4 | 29 | Through production code: dog top-5 within 1 point of 96.8%, street-cat top-5 within one query of the `reid_benchmark` figure; false-alert rate recorded; a seeded text-only sighting lists the right pet in its candidates (queued, never pushed) |
| A6 | **Agent loop** (model with tools, set by configuration): on a sighting, extract → match → decide notify or queue → group and rank this pet's sightings → draft search plan, alert and flyer text; on owner confirmation, re-centre the zone and redraft; every step logged and shown on screen | A4, A5, A8 | 29 | Using A6's own fixture sighting and a simulated confirmation call, it produces a visible chain of tool calls; the agent never confirms a match; the zone moves only after a confirmation call; the scenario also passes after switching the model in the config file alone; a failed call moves to the fallback |
| A7 | Owner HQ: candidates, confirm or reject, owner's alert-threshold setting (D4), unlisted records re-checked, ownership question, relay messages (a guest reporter gets 3 messages with the first report and 2 more with each new one, unused ones carry over, and at zero must sign up to continue; the owner can always read and reply), mark as found; only the pet's own owner sees its candidates, messages and exact points, and only a rounded point until confirming | A5, A6, A16 | 29 | Playwright: confirm links the sighting, shows the exact point and re-centres the zone; before that the point is rounded; reject leaves it unlisted; changing the threshold changes push versus queue; a second owner and a finder are refused the first owner's candidates and exact points |
| A8 | Trail map and growing search radius (D1) as a function and a map over confirmed sightings, rounded public locations | A0, A16 | 29 | Unit tests per species; map shows trail and circle from fixture data |
| A9 | Web push, share link and printable A4 flyer (four per sheet, QR to the sighting form); stubs: nearby alerts to demo users who opted in (rounded home area, own consent purpose), static volunteer, clinic and shelter directory with a relay contact action; report button | A7, A16 | 30 | Push arrives on a phone with the password on; link shows only a coarse area; directory lists all three kinds and its contact action sends a relay message; a user who has not opted in gets no alert |
| A10 | Seed data, reset script, end-to-end test, final deploy, test-data banner, model call cap | A2, A3, A6, A7, A8, A9, A15 | 30 | On a clean database, reset then end-to-end test passes on the public URL |
| A11 | Evidence: benchmark and open-set numbers, team-photo check, demand count from named public pages (one week, labelled a sample), competitor slide | A5, H5 | 30 | Numbers reproducible by a command; sources listed |
| A12 | Pitch deck, summary report, video script | A11, A6 | 30 | Files in `docs/submission/`; every claim points to A11 or a source |
| A14 | Test pipeline on every PR: lint, typecheck, unit, migrations, end-to-end with stubbed models, arm64 build | A0 | 28 | A failing test turns the PR red |
| A15 | Deployment pipeline: tests pass → build → deploy to AWS → smoke test → roll back on failure | A2, A14, H10 | 29 | A merge to `poc` deploys by itself; a broken build is rolled back |
| A16 | Keep screens to [`design.md`](design.md): shared components and a pipeline check before any screen is built; screenshot comparison after | A0, A14 | 28 | A style outside the design turns the PR red |
| A13 | Freeze and submission checklist: prototype URL, deck, video, summary report | A10, H7, H8 | 31 | All four items present and openable |

**Critical path:** H6 and H9 → A0 → A1 → A2 (which also needs H3) → A3 → A4 → A5 → A6 → A7 → A9 → A10 → H8 → A13. A0 runs alone; after it, A1 and A8 run in parallel, then A2, then A3.

**Daily gate**

| By end of | Must be true | If not |
|---|---|---|
| Sun 27 | A0 merged; H3, H4 done | Build and record on the Mac. Without model keys (H4), use stored extraction results until they arrive |
| Mon 28 | Public URL up; photo saves and embeds | Move A2 to the 30th; run A3's check on the Mac |
| Tue 29 | Report → sighting → agent → owner confirms, end to end | Apply the cut list |
| Wed 30 | Scenario passes from a clean database; deck drafted | Fix only what the video shows |
| Thu 31 | Video recorded | Submit in January with what exists |

**Cut list, in order:** directory stub → paste-a-post → nearby-alert stub → share link → AWS deploy (demo locally, which **misses the AWS target**). The agent loop (live or scripted, per P2), matching, owner confirmation and web push (the one alert channel) are not cut.

## Requirement coverage

Lines are in [`requirments.md`](requirments.md).

| Requirement lines | Where |
|---|---|
| 9, 18, 41, 52 | Scope or headings; nothing to build |
| 11, 47 | A3 |
| 12, 19, 24, 28, 40, 46 | A1, A4, A5 |
| 10, 13, 14, 15 | A7, A9 |
| 16, 17, 20, 25, 48 | A8 |
| 26, 27 (stubs) | A9 |
| 34 | A6 |
| 35, 42 | A11 |
| 43, 55 | H1 |
| 49 | Manual paste only (A4). Meta prohibits automated collection; Reddit's terms are unverified (`feasibility.md` §5) |
| 21, 31, 36, 37 | Cut: out of POC scope (`feasibility.md` §2) |

## Submission items

| Required | Task |
|---|---|
| Prototype | A10 |
| Pitch deck | A12 |
| Demo video | H8 |
| Summary report (register page; applicability asked in H1) | A12 |
| Registration of each member | H1 |

The page also asks entries to show customer need and measurable impact (A11) and to protect personal data (A3, A8, A10). The code must not be copied from an existing repository.

## Decisions needed

**Answered 26 Dec:** P1 one EC2 instance. P3 yes, state the limit. P6 the team **and judges** get the password. **P2 is open.** P4, P5, P7 and P8 are unanswered and follow the recommendation.

| # | Question | Recommendation | Why |
|---|---|---|---|
| P1 | One EC2 instance, or `plan.md`'s Lambda plus Supabase? | One instance | Fewer parts to set up in 5 days; the Lambda spike has never run on AWS |
| P2 | Live agent loop, or a scripted one (`plan.md` cut #1)? | Live | The championship defines an agent as deciding and acting; scripting saves little and weakens the entry |
| P3 | Submit evidence without the local-photo gate? | Yes, state the limit plainly | 50 local dogs cannot be collected by the 31st |
| P4 | Email alerts in the POC (D2)? | No; push and share link | Sending email likely needs domain and sender setup (unverified) |
| P5 | Which region? | `ap-south-1` (Mumbai) | Outside the affected area and near the UAE; latency not measured |
| P6 | Who gets the access password? | **Decided: team and judges.** Demo flyers go to judges only, with the password given to them separately; none are posted in public | Judges can try the prototype; they could upload real photos to a server outside the UAE |
| P7 | Report a one-week demand count instead of the four weekly counts in `plan.md`? | Yes, labelled as one week | Four weeks do not fit before the 31st |
| P8 | Text-only matches are always queued, never pushed, whatever the owner's threshold (an exception to D4)? | Yes, unless the owner asks for them (changed 28 December) | The threshold is calibrated on photo scores and has no meaning for text. An owner can still tick "Alert me even without a photo" for one pet |

Under D3, real data still needs UAE hosting. This POC must not accept it. The password shared with the team and judges (A2, P6) and the test-data banner (A10) limit this; they do not technically stop anyone holding the password from uploading a real photo.
