# PetTrail

A lost-pet search log. An owner reports a lost pet, anyone can report a sighting without an account, the two exchange messages without sharing contact details, and an agent suggests possible matches and drafts a search plan, alert and flyer. Only the owner confirms. A proof of concept that accepts **test data only**.

![demo](docs/demo.gif)

## Run it locally

You need Node 22.13 or later, Docker, and (for photo matching) Python 3.12.

```sh
npm ci
cp -n .env.example .env          # synthetic local database, offline models
docker compose up -d db
npm run db:migrate
npm run db:reset                 # truncates the database in DATABASE_URL, then seeds it
npm run dev                      # http://localhost:3100
```

`npm run db:seed` adds the demo data without truncating, and is safe to run twice. `db:reset` clears database rows only; old files stay in the photo folder.

### Embedding service (optional)

Photo matching needs a local service on port 8100. Without it the app still runs and matches by description. Start it before seeding, so the seeded photos get vectors.

The model file is not in the repository. Build it once with `spikes/lambda_embed/prepare_model.py` (its requirements are listed in `spikes/lambda_embed/README.md`), then:

```sh
python3 -m venv services/embed/.venv
services/embed/.venv/bin/pip install -r services/embed/requirements.txt
MODEL_PATH=/path/to/model_int8_safe.onnx services/embed/run.sh
```

`MODEL_PATH` can be left out if the file is at `spikes/lambda_embed/model/onnx/model_int8_safe.onnx`.

### Environment variables

Put values in `.env`, which is never committed. `.env.example` lists the common ones.

| Name | Used for |
|---|---|
| `DATABASE_URL` | Postgres with pgvector |
| `EMBED_URL` | Embedding service |
| `PHOTO_STORAGE_DIR` | Uploaded photos |
| `TRAINING_BUCKET`, `AWS_REGION` | S3 bucket for the training copy of each image |
| `GEOCODER_URL` | Place search; defaults to OpenStreetMap Nominatim, `off` disables it |
| `TRAINING_DIR` | Local folder used for that copy when no bucket is set |
| `NEXT_PUBLIC_MAP_CENTER` | City an empty map opens on, `lat,lon`; read at build time |
| `LLM_FAKE` | `1` runs offline with deterministic stand-ins for the models |
| `GOOGLE_AI_STUDIO_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | Model providers; models are chosen in `config/models.json` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web push. Make a key pair with `npx web-push generate-vapid-keys`; without it "Allow notifications" is not offered. Needs HTTPS except on localhost |
| `APP_URL` | Base address used in shared links |
| `SITE_PASSWORD` | Password gate for a hosted copy; unset means off |
| `INTAKE_RATE_LIMIT_IP_MAX`, `INTAKE_RATE_LIMIT_GUEST_MAX`, `INTAKE_RATE_LIMIT_WINDOW_MS` | Anonymous report limits |
| `MODEL_PATH` | Model file for the embedding service |

### Checks

```sh
npm run lint && npm run typecheck && npm test && npm run build
node tools/design-check/design-check.mjs
npx playwright install chromium
npm run e2e                      # needs a migrated database (DATABASE_URL in .env)
```

`npm run e2e` starts its own server on port 3100, or reuses one already there. To test a server you started on another port, set `E2E_BASE_URL`. The scenario needs `LLM_FAKE=1` and no embedding service. Set `TEST_DATABASE_URL` to a disposable migrated database to include the database tests in `npm test`.

## Demo in five steps

After `npm run db:reset`. The demo account is `demo-owner` with password `demo-pass-123`; its lost ginger cat is Miso. Use two browser windows, one of them private, so the owner and the finder are separate people.

1. **Owner:** open `/pet`, log in and open Miso. Choose "Share page" and copy its address.
2. **Finder:** open that address and choose "Report a sighting". Attach `seed/photos/IMG_6040.JPG`, write "Ginger cat with white paws by the benches", name the area, tap the map, tick both consents and send.
3. **Finder:** on "Sent. Thank you.", send the owner a message.
4. **Owner:** reload Miso's page to see the ring, the numbered pin, the diary entry and the message, and reply. Then choose "Check sighting", compare the photos, answer the ownership question ("blue mouse") and choose "Yes, that's Miso". The search ring moves to the sighting.
5. **Owner:** open "Agent log and share" to read the agent's steps and drafts, then "Print flyer with QR".

A report sent from "Saw an animal" on the home page names no pet: it can still be listed for an owner as a possible match, but it opens no message thread.

## Known limits

- **Nothing is hard-deleted.** Removed accounts, reports, photos and messages are hidden, not erased, and training copies are never removed. This needs legal review before real people use the app.
- **Test data only.** Nothing technically stops someone uploading a real photo. The demo passwords are public, so never seed a copy that holds anything else.
- **Accuracy is not shown by the demo.** The sample sighting photo is one of Miso's own seeded photos, so it scores as very similar. Benchmark figures are under `spikes/`.
- **Offline models** (`LLM_FAKE=1`) read only simple words for species, colour, markings and size.
- **Text-only matches** are queued for the owner and never pushed.
- **Web push** is sent by the server, but no screen subscribes a browser yet, so no notification arrives. Alerts are recorded in the database.
- **Maps** need the OpenFreeMap tile server; without it, coordinates can be typed. Until the owner confirms, a sighting pin is rounded and can sit several hundred metres from the true spot.
- **QR codes** hold the address the flyer page was opened at, so a phone cannot open one made on `localhost`.
- **`NEXT_PUBLIC_MAP_CENTER`** is not passed into the Docker image build; the container uses the default city.
- The AWS deployment in `docs/poc-plan.md` is not part of this repository yet.

## Test community data

With the app running, `npm run seed:community` adds three invented owners with four lost pets and three volunteers with sightings (all passwords `demo-pass-123`). Local use only.
