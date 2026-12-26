# PetTrail POC: claimable subtasks

Breaks the agent tasks (A0–A12) of [`poc-plan.md`](poc-plan.md) into units one agent can finish in one PR. Human tasks (H1–H9) stay there. UI reference: the [PetTrail POC screens canvas](https://claude.ai/artifact/PvCByHGYMhvvM9EtcAtEC3) (private until its owner shares it). Assumes a live agent loop (P2, still open).

## How an agent picks a task
1. Pick any task whose **Needs** are all merged into `poc`.
2. Claim it: `git switch -c task/<ID> origin/poc && git commit --allow-empty -m "claim <ID>: <agent name>" && git push origin task/<ID>`. If the push is rejected, someone else has it: pick another.
3. Edit only the paths under **Owns**. A change to `contracts/`, the schema or `package.json` goes in its own small PR first.
4. Run the check, open a PR into `poc`, paste the check's output. A second agent or a person reviews and merges. For screens, the reviewer compares a screenshot with [`design.md`](design.md).

Nothing can be claimed before **F1–F3** are merged: they are done by one agent, in order.

| ID | Task | Needs | Owns | Check |
|---|---|---|---|---|
| F1 | App scaffold, Compose, a minimal CI workflow, dependencies for all later tasks | H6, H9 | root, `.github/` | `docker compose up` serves a page; CI green |
| F2 | Schema and migrations (owners, finders, consent, pets, sightings, matches, messages, alerts) | F1 | `db/` | Migrate from empty database succeeds |
| F3 | Contracts: TypeScript types for embed, match, agent tools, model registry; fixtures | F2 | `contracts/`, `fixtures/` | Typecheck passes; fixtures validate |
| C1 | **Test pipeline** on every PR to `poc`: lint, typecheck, unit tests, migrations on an empty database, Playwright on the Compose stack (model calls stubbed, no secrets), arm64 image build | F2 | `.github/workflows/ci.yml` | A PR with a failing test is red; a clean one is green |
| C2 | **Deployment pipeline**: after C1 passes on a merge to `poc`, build the arm64 image on `ubuntu-24.04-arm`, push to a private registry, roll out to the instance, smoke-test (401 without password, 200 with, one embedding), roll back on failure. AWS login by OIDC limited to the `poc` branch; secrets are repository secrets (GitHub Free has no environments for private repos); no stored AWS keys | C1, D1, H10 | `.github/workflows/deploy.yml`, `deploy/` | A merge deploys by itself; a deliberately broken build is rolled back |
| E1 | Embedding service, EXIF orientation, crop box | F3 | `services/embed/` | 20 photos match local ONNX (cosine ≥ 0.999) |
| M1 | Photo matching and species filter, soft weights | F3 | `lib/match/photo/` | Fixture vectors rank as expected |
| M2 | Matching by words when either side has no photo (always queued) | F3 | `lib/match/text/` | Right pet listed for a text sighting, and for a photo sighting of a pet with no photo |
| M3 | Thresholds and benchmark rerun with DINOv2-base | E1, M1 | `spikes/reid_openset/`, `eval/` | Top-5 within plan's bounds; false-alert rate recorded |
| L1 | Model registry: `config/models.json` (role → `provider:model` plus fallbacks), keys from environment, no model names elsewhere | F3 | `lib/llm/`, `config/` | Editing only the config switches model; an overloaded or failing model falls back; unknown provider fails with a clear error at start |
| L2 | Extraction and paste-a-post | L1, H4 | `lib/extract/` | Fixtures give valid JSON on two configured models |
| R1 | Search radius function | F3 | `lib/zone/` | Unit tests per species |
| U0 | Design tokens and shared components from the canvas | F1 | `ui/` | Tokens and components match `docs/design.md`; component page renders at 390 px |
| C3 | **Design check** in the test pipeline: fail on colours or fonts outside the tokens, gradients, shadows, rounded corners (map pins and rings excepted) and emoji in `app/` and `ui/` | C1, U0 | `.github/workflows/design.yml`, `tools/design-check/` | A deliberate violation turns the PR red; the current components pass |
| U1 | Lost report screen | U0, F3, C3 | `app/lost/` | Playwright: saves with a description and no photo; a photo can be added later |
| U2 | Sighting screen | U0, F3, C3 | `app/sighting/` | Playwright: a guest saves with and without photo, no sign-up |
| U3 | Owner HQ, map and diary | U0, R1, C3 | `app/pet/` | Map, ring and diary render from fixtures |
| U4 | Match review and ownership question | U0, F3, C3 | `app/match/` | Playwright: confirm and reject call the API |
| U5 | Agent log and tear-off share page | U0, F3, C3 | `app/log/`, `app/share/` | Share page shows area only |
| U6 | Printable flyer: A4 sheet of four cut-out flyers from the pet's photo and details, each with a QR code to that pet's sighting form; area only, no phone or exact spot | U0, F3, C3 | `app/flyer/` | Prints on one A4 page, showing the description in large type when there is no photo; a test decodes each QR to the sighting URL |
| B1 | Owner accounts, guest ID cookie (HttpOnly), optional reporter sign-up (carries the guest thread and balance over) and per-owner access rules | F3 | `lib/auth/` | Second owner is refused candidates, points, messages |
| B2 | Intake API, consent, EXIF strip, limits, delete, add photos later and re-check earlier sightings | B1, E1 | `app/api/intake/` | Stored photo has no EXIF; delete works |
| B3 | Confirm and reject API, rounded points, mark as found | B1, R1 | `app/api/matches/` | Zone moves only on confirm |
| B4 | Relay messages both ways; a guest reporter reads replies through a private link and has one message balance across all their reports (+3 first report, +2 each later one, carried over), and is prompted to sign up at zero | B1 | `app/api/relay/` | Guest sees reply; a stranger does not; balance tests: 3 after the first report, +2 per new one, send refused at zero; a repeated submit of one report adds nothing |
| G1 | Agent tools and loop, step log | L1, M1, M2, R1 | `lib/agent/` | Fixture sighting gives visible tool calls; never confirms |
| G2 | Connect intake and confirm to the agent | G1, B2, B3, L2 | `lib/pipeline/` | Sighting to diary entry, end to end |
| N1 | Web push and share link | B3, U5 | `lib/notify/` | Push arrives on a phone with the HTTP password on |
| N2 | Nearby opt-in, directory, report button | B4 | `app/community/` | No alert without opt-in |
| D1 | First AWS deploy | E1, H3 | `deploy/` | HTTPS only; HTTP password enforced on the server, kept out of the repo; request without it gets 401, also direct to the server address; memory under 2 GB; **phone test** (iPhone and Android if available): password prompt, camera-scanned link, in-app browser |
| C4 | Screenshot comparison of each screen at 390 px and the A4 flyer, against reviewed baselines | C1, U1–U6 | `e2e/visual/` | A changed style shows a visible difference and fails |
| S1 | Seed, reset, end-to-end test, final deploy | U1–U6, C4, B4, G2, N1, N2, D1, C2 | `seed/`, `e2e/` | Reset then test passes |
| S2 | Evidence numbers and demand count | M3, H5 | `docs/submission/evidence/` | Each number has a command or source |
| S3 | Deck, summary report, video script | S1, S2 | `docs/submission/` | Report explains the idea and each component |

## Design language, in priority order
1. `AGENTS.md` and [`design.md`](design.md): **done**.
2. U0, shared tokens and components: before any screen.
3. C3, the design check: before any screen.
4. Review with a screenshot: every screen PR.
5. C4, screenshot comparison: after the screens, before the final test.

## What runs in parallel
| Stage | Open at once |
|---|---|
| F1 → F2 → F3 | one agent |
| After F3 | C1, E1, M1, M2, L1, R1, B1 (7), plus U0 |
| After U0 and C1 | C3 first |
| After C3 | U1, U2, U4, U5, U6; U3 once R1 is merged |
| Then | M3, L2, B2, B3, B4, G1, D1 as their needs merge |
| End | G2 → S1 → S3 (mostly one at a time) |
