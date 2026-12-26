CREATE EXTENSION IF NOT EXISTS vector;
CREATE DOMAIN latitude AS double precision CHECK (VALUE BETWEEN -90 AND 90);
CREATE DOMAIN longitude AS double precision CHECK (VALUE BETWEEN -180 AND 180);
CREATE TYPE species AS ENUM ('cat', 'dog', 'bird', 'other', 'unknown');
CREATE TYPE outdoor_access AS ENUM ('indoor', 'outdoor', 'unknown');

CREATE TABLE owners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  retention_until timestamptz NOT NULL
);
CREATE TABLE guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cookie_token_hash text NOT NULL UNIQUE,
  owner_id uuid UNIQUE REFERENCES owners ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  retention_until timestamptz NOT NULL
);
CREATE TABLE owner_sessions (
  token_hash text PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES owners ON DELETE CASCADE,
  retention_until timestamptz NOT NULL
);
CREATE TABLE consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES owners ON DELETE CASCADE,
  guest_id uuid REFERENCES guests ON DELETE CASCADE,
  purpose text NOT NULL, recipients text[] NOT NULL, countries text[] NOT NULL,
  notice_version text NOT NULL, method text NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(), withdrawn_at timestamptz,
  retention_until timestamptz NOT NULL,
  CHECK (num_nonnulls(owner_id, guest_id) = 1)
);
CREATE TABLE pets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES owners ON DELETE CASCADE,
  name text NOT NULL, species species NOT NULL, outdoor_access outdoor_access NOT NULL DEFAULT 'unknown',
  description text NOT NULL, approved_flyer_text text, attributes jsonb,
  status text NOT NULL DEFAULT 'lost' CHECK (status IN ('lost','found','reunited','unlisted')),
  last_seen_at timestamptz NOT NULL, lat latitude NOT NULL, lon longitude NOT NULL,
  general_area text NOT NULL, ownership_question text NOT NULL, ownership_answer_hash text NOT NULL,
  false_alert_rate numeric NOT NULL DEFAULT 0.10 CHECK (false_alert_rate BETWEEN 0 AND 1),
  retention_until timestamptz NOT NULL
);
CREATE TABLE sightings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  guest_id uuid REFERENCES guests ON DELETE CASCADE, owner_id uuid REFERENCES owners ON DELETE CASCADE,
  reported_pet_id uuid REFERENCES pets ON DELETE SET NULL,
  description text NOT NULL DEFAULT '', attributes jsonb,
  lat latitude NOT NULL, lon longitude NOT NULL, general_area text NOT NULL, seen_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'unlisted' CHECK (status IN ('pending','confirmed','rejected','unlisted')),
  created_at timestamptz NOT NULL DEFAULT now(), retention_until timestamptz NOT NULL,
  CHECK (num_nonnulls(owner_id, guest_id) = 1)
);
CREATE TABLE photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_id uuid REFERENCES pets ON DELETE CASCADE, sighting_id uuid REFERENCES sightings ON DELETE CASCADE,
  storage_key text NOT NULL UNIQUE, crop jsonb, embedding vector(768), model text,
  retention_until timestamptz NOT NULL,
  CHECK (num_nonnulls(pet_id, sighting_id) = 1)
);
CREATE INDEX photos_embedding_cosine ON photos USING hnsw (embedding vector_cosine_ops);
CREATE INDEX photos_by_pet ON photos(pet_id);
CREATE INDEX photos_by_sighting ON photos(sighting_id);
CREATE TABLE match_candidates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pet_id uuid NOT NULL REFERENCES pets ON DELETE CASCADE, sighting_id uuid NOT NULL REFERENCES sightings ON DELETE CASCADE,
  method text NOT NULL CHECK (method IN ('text','photo')), score double precision NOT NULL CHECK (score BETWEEN 0 AND 1),
  rank smallint NOT NULL CHECK (rank BETWEEN 1 AND 5),
  action text NOT NULL CHECK (action IN ('push','queue')), CHECK (method <> 'text' OR action = 'queue'),
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','confirmed','rejected')),
  decided_at timestamptz, retention_until timestamptz NOT NULL,
  UNIQUE (pet_id, sighting_id)
);
CREATE UNIQUE INDEX one_confirmed_pet ON match_candidates(sighting_id) WHERE decision='confirmed';
-- The flyer target disappeared. A decision for another pet still applies.
CREATE FUNCTION unlink_flyer() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT CASE
    WHEN bool_or(decision = 'confirmed') THEN 'confirmed'
    WHEN bool_or(decision = 'pending') THEN 'pending'
    ELSE 'unlisted'
  END INTO NEW.status
  FROM match_candidates WHERE sighting_id = NEW.id AND pet_id <> OLD.reported_pet_id;
  RETURN NEW;
END $$;
CREATE TRIGGER unlink_flyer BEFORE UPDATE OF reported_pet_id ON sightings
  FOR EACH ROW WHEN (OLD.reported_pet_id IS NOT NULL AND NEW.reported_pet_id IS NULL)
  EXECUTE FUNCTION unlink_flyer();

CREATE TABLE directory (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('volunteer','clinic','shelter')),
  label text NOT NULL, general_area text NOT NULL,
  relay_owner_id uuid NOT NULL REFERENCES owners ON DELETE CASCADE, retention_until timestamptz NOT NULL
);
CREATE TABLE relay_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), private_token_hash text NOT NULL UNIQUE,
  recipient_id uuid NOT NULL REFERENCES owners ON DELETE CASCADE,
  guest_id uuid REFERENCES guests ON DELETE CASCADE, reporter_id uuid REFERENCES owners ON DELETE CASCADE,
  sighting_id uuid REFERENCES sightings ON DELETE CASCADE, directory_id uuid REFERENCES directory ON DELETE CASCADE,
  retention_until timestamptz NOT NULL,
  CHECK (num_nonnulls(guest_id, reporter_id) = 1), CHECK (num_nonnulls(sighting_id, directory_id) = 1)
);
CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), thread_id uuid NOT NULL REFERENCES relay_threads ON DELETE CASCADE,
  sender text NOT NULL CHECK (sender IN ('owner','reporter')), body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), retention_until timestamptz NOT NULL
);
CREATE TABLE message_balances (
  guest_id uuid PRIMARY KEY REFERENCES guests ON DELETE CASCADE, remaining integer NOT NULL DEFAULT 0 CHECK (remaining >= 0),
  reports_credited integer NOT NULL DEFAULT 0 CHECK (reports_credited >= 0), retention_until timestamptz NOT NULL
);
CREATE TABLE report_credits (
  report_id uuid NOT NULL, guest_id uuid NOT NULL REFERENCES guests ON DELETE CASCADE,
  PRIMARY KEY (guest_id, report_id)
);
CREATE TABLE alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES owners ON DELETE CASCADE,
  candidate_id uuid REFERENCES match_candidates ON DELETE CASCADE, pet_id uuid NOT NULL REFERENCES pets ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('candidate','nearby')), status text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), retention_until timestamptz NOT NULL
);
CREATE TABLE push_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid NOT NULL REFERENCES owners ON DELETE CASCADE,
  endpoint text NOT NULL UNIQUE, p256dh text NOT NULL, auth text NOT NULL, retention_until timestamptz NOT NULL
);
CREATE TABLE home_areas (
  owner_id uuid PRIMARY KEY REFERENCES owners ON DELETE CASCADE,
  rounded_lat latitude NOT NULL, rounded_lon longitude NOT NULL, general_area text NOT NULL,
  consent_id uuid NOT NULL REFERENCES consents ON DELETE CASCADE, retention_until timestamptz NOT NULL
);
CREATE TABLE abuse_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid REFERENCES owners ON DELETE CASCADE,
  guest_id uuid REFERENCES guests ON DELETE CASCADE, pet_id uuid REFERENCES pets ON DELETE CASCADE,
  sighting_id uuid REFERENCES sightings ON DELETE CASCADE, message_id uuid REFERENCES messages ON DELETE CASCADE,
  reason text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), retention_until timestamptz NOT NULL,
  CHECK (num_nonnulls(guest_id,owner_id) = 1), CHECK (num_nonnulls(pet_id,sighting_id,message_id) = 1)
);
CREATE TABLE agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pet_id uuid REFERENCES pets ON DELETE CASCADE,
  sighting_id uuid NOT NULL REFERENCES sightings ON DELETE CASCADE, kind text NOT NULL CHECK (kind IN ('sighting','confirmation')),
  output jsonb, created_at timestamptz NOT NULL DEFAULT now(), retention_until timestamptz NOT NULL
);
CREATE TABLE agent_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), run_id uuid NOT NULL REFERENCES agent_runs ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence > 0), tool text NOT NULL, summary text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), retention_until timestamptz NOT NULL, UNIQUE(run_id, sequence)
);
