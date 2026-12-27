-- Deduplicate alerts per target and kind so repeated dispatch cannot push twice.
CREATE UNIQUE INDEX alerts_one_candidate_per_kind
  ON alerts(candidate_id, kind)
  WHERE candidate_id IS NOT NULL;
CREATE UNIQUE INDEX alerts_one_nearby_per_owner_pet
  ON alerts(owner_id, pet_id, kind)
  WHERE candidate_id IS NULL;
