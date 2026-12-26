# PetTrail foundation contracts

Use Node 22.22 or later, npm, and Docker Compose. From the repository root run:

```sh
npm ci
cp -n .env.example .env
docker compose up -d db
npm run db:migrate
npm run dev
```

Open http://localhost:3100. The named Compose project is `pettrail`. The database listens on loopback port 54329. The local example supplies synthetic database credentials and defaults to offline model calls. For the containerized app, run `docker compose up --build -d`. The app stores photos in the named `photo-data` volume at `PHOTO_STORAGE_DIR=/app/data/photos`, owned by the container's node user. Once E1 supplies its Dockerfile, run `docker compose --profile embed up --build -d`. The app connects to `http://embed:8100` on the Compose network. Set `COMPOSE_EMBED_URL` for a different container endpoint. Host processes can set `EMBED_URL` independently.

Run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. To run the browser smoke test, use `npx playwright install chromium` then `npm run e2e`. For C1 or a running Compose app use `PLAYWRIGHT_COMPOSE=1 npm run e2e` to test port 3100 directly. To include the database regressions in Vitest, set `TEST_DATABASE_URL` to a disposable database already migrated with `DATABASE_URL` and `npm run db:migrate`. S1 will populate the seed entry point. `npm run db:reset` truncates the application tables in the selected database and calls the seed script. Use a disposable database for resets.

## Module map

| Task | Implementation folder | Public exports or wire boundary |
| --- | --- | --- |
| F2 | db/, lib/db/ | Ordered transactional SQL migrations, named and default pg pool |
| F3 | contracts/, fixtures/ | domain.ts exports Pet, Photo, Sighting, ExtractedAttributes and MatchCandidate as schemas and types. Fixtures are fictional, have no photos, and need no external service. |
| E1 | services/embed/ | embedApi in embed.ts specifies POST /embed and GET /health. handlers.py is an unimplemented service boundary. |
| M1 | lib/match/photo/ | matchPhoto, matchRequest, photoMatches |
| M2 | lib/match/text/ | matchText, matchRequest, textMatches |
| R1 | lib/zone/ | searchRadius, radiusRequest, radiusMetres |
| L1 | lib/llm/, config/ | getModel(role), modelConfig, registryEnvironment |
| L2 | lib/extract/ | extract, extractionRequest, extractionResult |
| B1 | lib/auth/ | currentOwner, getOrCreateGuest, signUp, signIn, signOut |
| B2 | app/api/intake/ | Intake, extraction, consent, photo and account HTTP adapters in api |
| B3 | app/api/matches/ | HQ, share, threshold, found, review, confirm and reject HTTP adapters in api |
| B4 | app/api/relay/ | creditReport, sendGuestMessage, relay and balance HTTP adapters in api |
| G1 | lib/agent/ | runAgent, tools (tools.ts), agentEvent, agentStep, agentResult |
| G2 | lib/pipeline/ | dispatch after intake or owner confirmation commits |
| N1 | lib/notify/ | notify, shareLink, notification, delivery and subscription schemas |
| N2 | app/community/ | Directory, relay contact, abuse, subscription and nearby opt-in HTTP adapters in api |
| S1 | seed/, e2e/ | Seed entry point and Chromium scenarios |

Import callable stubs from the implementation folder, for example `@/lib/match/text`. Import schemas and signatures from `@/contracts/<module>`. Application modules marked with a downstream task throw `NotImplemented` until that task lands. API adapters also throw during this stage.

## Integration conventions

- SQL columns use snake_case. Domain and HTTP fields use camelCase. Translate in the persistence adapter. Identifiers are UUIDs, timestamps include a timezone, distances are metres, and coordinates use named latitude/longitude fields in degrees.
- Pet and Sighting are internal records. Load photos via their parent. No photo row is required. Restrict exact sighting locations to the reporter and the confirmed pet owner. The pending review projection rounds both coordinates to two decimal places. B3 builds the share response with projectPublicPet. U5 and U6 consume only api.publicPet.response, including publicDescription and approvedFlyerText. Appearance terms come from the public vocabulary in public-pet.ts with a species fallback for text-only reports. Only owner-approved, publishable text belongs in pets.approved_flyer_text. Keep unapproved drafts in agent_runs.output. HQ latestDrafts is the drafts object from the newest run with drafts for the requested pet (order by created_at DESC, id DESC), or null.
- The authoritative application route list is `api` in http.ts. Its keys identify operations. Each entry declares method, URL template, access, encoding, and Zod request and success response. Substitute each colon parameter with its encoded value. Parse decoded inputs as `{ params, query, body }`; pass undefined for absent bodies. For multipart intake decode the JSON metadata part before validating. For /embed, use flat form fields. Successful photo downloads are binary.
- Use 200 for successful reads or updates and 201 for creation. Error bodies use httpError. Use 400 for invalid input, 401 for a missing session, 403 for denied access or exhausted guest balance, 404 for a missing resource, 409 for a conflicting decision and 429 for rate limits. Enforce access against the stored target on every call. A reporter can be a guest or signed-in owner; create the HttpOnly guest cookie when first needed. ReadPhoto checks the parent and viewer. DeletePhoto checks the uploader. A private relay access token confers access to one thread.
- B2 uses the client-generated reportId for idempotent retries. B4 calls creditReport with guestId and reportId once per accepted report, within the same transaction as accepting the report. The guest-scoped receipt lasts for the lifetime of the guest, including after a sighting is deleted. Carry the guest identity and balance into sign-up. Charge guest messages only when the insert succeeds. Owner replies and signed-in messages do not debit the guest.
- M1 and M2 return at most five ranked possibles. Use the text path when either side lacks a usable photo and always queue its results. B2 rechecks prior sightings after adding a pet photo. Only B3 can confirm a candidate. G2 dispatches confirmation after commit; an agent suggestion never moves the zone. R1 returns null when no radius applies.
- L1 takes model choices exclusively from config/models.json. getModel returns one SDK model that tries the role’s ordered fallbacks on provider failure. LLM_FAKE=1 requires deterministic local results with no network or provider key. Google uses GOOGLE_AI_STUDIO_KEY. B2 and G1 must respect processing consent.
- The caller sets retentionUntil according to the active retention policy. Deleting a parent removes dependent database records. B2 is responsible for deleting corresponding image files. Check in synthetic data only.
