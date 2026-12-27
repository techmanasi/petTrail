-- Removing a listing or sighting keeps a copy of what it takes away: match decisions,
-- alerts and the pet a sighting was reported for. Nothing reads these tables in the app.
-- A column added to match_candidates or alerts must be added here too.
CREATE TABLE removed_match_candidates (LIKE match_candidates, removed_at timestamptz NOT NULL);
CREATE TABLE removed_alerts (LIKE alerts, removed_at timestamptz NOT NULL);
ALTER TABLE sightings_all ADD COLUMN former_reported_pet_id uuid;

CREATE OR REPLACE FUNCTION soft_delete_sighting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO removed_alerts SELECT a.*, now() FROM alerts a
    WHERE a.candidate_id IN (SELECT id FROM match_candidates WHERE sighting_id = OLD.id);
  INSERT INTO removed_match_candidates SELECT c.*, now() FROM match_candidates c WHERE c.sighting_id = OLD.id;
  DELETE FROM match_candidates WHERE sighting_id = OLD.id;
  DELETE FROM relay_threads WHERE sighting_id = OLD.id;
  DELETE FROM photos WHERE sighting_id = OLD.id;
  UPDATE sightings_all SET deleted_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;

CREATE OR REPLACE FUNCTION soft_delete_pet() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO removed_alerts SELECT a.*, now() FROM alerts a WHERE a.pet_id = OLD.id;
  INSERT INTO removed_match_candidates SELECT c.*, now() FROM match_candidates c WHERE c.pet_id = OLD.id;
  UPDATE sightings_all SET former_reported_pet_id = OLD.id WHERE reported_pet_id = OLD.id;
  DELETE FROM match_candidates WHERE pet_id = OLD.id;
  DELETE FROM alerts WHERE pet_id = OLD.id;
  -- As the foreign key did before: a sighting outlives the flyer it came from.
  UPDATE sightings SET reported_pet_id = NULL WHERE reported_pet_id = OLD.id;
  DELETE FROM photos WHERE pet_id = OLD.id;
  UPDATE pets_all SET deleted_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;
