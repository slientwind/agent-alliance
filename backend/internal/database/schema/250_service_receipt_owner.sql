-- Application principals can still complete their own authorized runs.
-- Delegation of a step to a second person is limited to ordinary team runs.
CREATE OR REPLACE FUNCTION task_receipt_allowed(target uuid, step integer, viewer uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM runs r JOIN projects p ON (p.id,p.plan_version)=(r.project_id,r.plan_version)
 JOIN project_members pm ON (pm.project_id,pm.member_id)=(p.id,viewer)
 JOIN members m ON m.id=viewer AND m.enabled
 WHERE r.id=target AND r.actor=p.owner AND
 (viewer=p.owner OR (m.kind='person' AND r.service_id IS NULL AND r.app_id IS NULL AND r.step_source_receipt
   AND task_step_responsible(p.id,r.plan_version,step)=viewer)))
$$;
