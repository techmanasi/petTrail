-- The owner's choice to show the exact last-seen point in the announcement. Off unless chosen.
ALTER TABLE pets_all ADD COLUMN share_location boolean NOT NULL DEFAULT false;
-- A view keeps the columns it was created with, so it is replaced to pick up the new one.
CREATE OR REPLACE VIEW pets AS SELECT * FROM pets_all WHERE deleted_at IS NULL;
