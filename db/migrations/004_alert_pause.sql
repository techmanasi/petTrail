-- When an owner's alerts are paused until. NULL or a past time means on; 'infinity' means always off.
ALTER TABLE owners
  ADD COLUMN sighting_alerts_paused_until timestamptz,
  ADD COLUMN nearby_alerts_paused_until timestamptz;
