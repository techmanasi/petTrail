-- An account lasts at least as long as its pets, so an owner of a retained pet can still sign in.
UPDATE owners o SET retention_until = p.until
FROM (SELECT owner_id, max(retention_until) AS until FROM pets GROUP BY owner_id) p
WHERE o.id = p.owner_id AND p.until > o.retention_until;
