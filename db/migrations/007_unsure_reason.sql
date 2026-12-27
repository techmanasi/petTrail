-- "Not sure" leaves the decision pending; this keeps why the owner could not decide.
ALTER TABLE match_candidates ADD COLUMN unsure_reason text;
