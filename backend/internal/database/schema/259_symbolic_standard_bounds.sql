-- Revisit already scanned chunks containing symbolic limits. Existing claims
-- and reviewed conflict decisions retain their IDs during the idempotent scan.
UPDATE kb_standard_scans s
SET completed = false, last_ordinal = 0
WHERE s.last_ordinal > 0 AND EXISTS (
 SELECT FROM kb_chunks c
 WHERE (c.document_id, c.version) = (s.document_id, s.version)
 AND c.ordinal <= s.last_ordinal AND c.body ~ '≤|≥|<=|>='
);
