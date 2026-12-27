-- Content is never hard-deleted. The tables keep every row as <name>_all; the old names are
-- views of the visible rows, so no query can show a removed record by forgetting a filter.
-- DELETE on a view marks the row (and what belongs to it) instead of removing it.
ALTER TABLE owners ADD COLUMN deleted_at timestamptz;
ALTER TABLE pets ADD COLUMN deleted_at timestamptz;
ALTER TABLE sightings ADD COLUMN deleted_at timestamptz;
ALTER TABLE photos ADD COLUMN deleted_at timestamptz;
ALTER TABLE relay_threads ADD COLUMN deleted_at timestamptz;

ALTER TABLE owners RENAME TO owners_all;
ALTER TABLE pets RENAME TO pets_all;
ALTER TABLE sightings RENAME TO sightings_all;
ALTER TABLE photos RENAME TO photos_all;
ALTER TABLE relay_threads RENAME TO relay_threads_all;

CREATE VIEW owners AS SELECT * FROM owners_all WHERE deleted_at IS NULL;
CREATE VIEW pets AS SELECT * FROM pets_all WHERE deleted_at IS NULL;
CREATE VIEW sightings AS SELECT * FROM sightings_all WHERE deleted_at IS NULL;
CREATE VIEW photos AS SELECT * FROM photos_all WHERE deleted_at IS NULL;
CREATE VIEW relay_threads AS SELECT * FROM relay_threads_all WHERE deleted_at IS NULL;

CREATE FUNCTION soft_delete_photo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE photos_all SET deleted_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;

CREATE FUNCTION soft_delete_thread() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE relay_threads_all SET deleted_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;

-- match_candidates and alerts are derived from the records, so they are still removed.
CREATE FUNCTION soft_delete_sighting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM match_candidates WHERE sighting_id = OLD.id;
  DELETE FROM relay_threads WHERE sighting_id = OLD.id;
  DELETE FROM photos WHERE sighting_id = OLD.id;
  UPDATE sightings_all SET deleted_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;

CREATE FUNCTION soft_delete_pet() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM match_candidates WHERE pet_id = OLD.id;
  DELETE FROM alerts WHERE pet_id = OLD.id;
  -- As the foreign key did before: a sighting outlives the flyer it came from.
  UPDATE sightings SET reported_pet_id = NULL WHERE reported_pet_id = OLD.id;
  DELETE FROM photos WHERE pet_id = OLD.id;
  UPDATE pets_all SET deleted_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;

-- Sessions, push endpoints and the home point are credentials and location, not content.
CREATE FUNCTION soft_delete_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM pets WHERE owner_id = OLD.id;
  DELETE FROM sightings WHERE owner_id = OLD.id
    OR guest_id IN (SELECT id FROM guests WHERE owner_id = OLD.id);
  DELETE FROM relay_threads WHERE recipient_id = OLD.id OR reporter_id = OLD.id;
  UPDATE directory SET retention_until = now() WHERE relay_owner_id = OLD.id;
  UPDATE guests SET retention_until = now() WHERE owner_id = OLD.id;
  DELETE FROM owner_sessions WHERE owner_id = OLD.id;
  DELETE FROM push_subscriptions WHERE owner_id = OLD.id;
  DELETE FROM home_areas WHERE owner_id = OLD.id;
  UPDATE owners_all SET deleted_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;

CREATE TRIGGER soft_delete INSTEAD OF DELETE ON photos FOR EACH ROW EXECUTE FUNCTION soft_delete_photo();
CREATE TRIGGER soft_delete INSTEAD OF DELETE ON relay_threads FOR EACH ROW EXECUTE FUNCTION soft_delete_thread();
CREATE TRIGGER soft_delete INSTEAD OF DELETE ON sightings FOR EACH ROW EXECUTE FUNCTION soft_delete_sighting();
CREATE TRIGGER soft_delete INSTEAD OF DELETE ON pets FOR EACH ROW EXECUTE FUNCTION soft_delete_pet();
CREATE TRIGGER soft_delete INSTEAD OF DELETE ON owners FOR EACH ROW EXECUTE FUNCTION soft_delete_owner();
