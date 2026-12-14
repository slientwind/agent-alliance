-- Delivery approvals use the same encrypted payload, dispatch fence and receipt
-- reconciliation as live tool actions, with a separate signed source.
ALTER TABLE pending_system_mutations
 ALTER COLUMN turn DROP NOT NULL,
 ALTER COLUMN position DROP NOT NULL,
 ADD COLUMN delivery_id uuid,
 ADD COLUMN delivery_artifact uuid,
 ADD COLUMN delivery_version int,
 ADD COLUMN delivery_actor uuid REFERENCES members,
 ADD FOREIGN KEY(delivery_id,delivery_artifact) REFERENCES delivery_items,
 ADD FOREIGN KEY(delivery_artifact,delivery_version) REFERENCES reviews,
 ADD FOREIGN KEY(run_id) REFERENCES runs ON DELETE CASCADE,
 ADD CHECK (
   (turn IS NOT NULL AND position IS NOT NULL AND delivery_id IS NULL AND delivery_artifact IS NULL
     AND delivery_version IS NULL AND delivery_actor IS NULL) OR
   (turn IS NULL AND position IS NULL AND delivery_id IS NOT NULL AND delivery_artifact IS NOT NULL
     AND delivery_version IS NOT NULL AND delivery_actor IS NOT NULL)
 );
-- Never replace a purchase that may already have reached the ERP.
CREATE UNIQUE INDEX delivery_purchase_once ON pending_system_mutations(delivery_id)
 WHERE delivery_id IS NOT NULL AND status NOT IN ('denied','expired','failed');

CREATE FUNCTION delivery_purchase_allowed(target uuid,artifact uuid,ver int,actor uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
  SELECT FROM deliveries d JOIN projects p ON p.id=d.project_id
  JOIN delivery_items i ON i.delivery_id=d.id
  JOIN artifacts a ON (a.id,a.current_version,a.project_id)=(i.artifact_id,i.version,p.id)
  JOIN project_members pm ON pm.project_id=p.id AND pm.member_id=actor AND pm.can_review
  JOIN members m ON m.id=actor AND m.enabled AND m.kind='person'
  JOIN spaces s ON s.id=p.space_id AND s.kind='team' AND s.archived_at IS NULL
  WHERE (d.id,i.artifact_id,i.version)=(target,artifact,ver)
   AND d.confirmed_by=actor AND p.final_reviewer=actor AND d.reviewer_assignment IS NOT DISTINCT FROM p.reviewer_assignment
   AND p.collaboration AND event_run_write_allowed(a.run_id) AND p.stage='delivered' AND NOT d.partial AND NOT EXISTS (
    SELECT FROM deliveries other WHERE other.project_id=p.id AND other.edition>d.edition)
   AND space_role(s.id,actor) IN ('member','space_admin')
   AND distribution_state(d.id)='clear' AND distribution_readable(a.id,i.version,actor)
   AND NOT EXISTS (SELECT FROM business_query_provenance q
     WHERE q.run_id IN (a.run_id,artifact_execution_run(a.id,i.version))
       AND (q.restricted_to_actor OR q.provenance->>'sensitivity' IN ('confidential','secret')))
 )
$$;
