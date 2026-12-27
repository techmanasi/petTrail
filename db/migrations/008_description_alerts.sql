-- The owner's choice to be alerted about matches made from descriptions alone. Off unless chosen.
ALTER TABLE pets_all ADD COLUMN alert_description_only boolean NOT NULL DEFAULT false;
-- A view keeps the columns it was created with, so it is replaced to pick up the new one.
CREATE OR REPLACE VIEW pets AS SELECT * FROM pets_all WHERE deleted_at IS NULL;
