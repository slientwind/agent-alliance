-- Retire queued work on cancellation or supersession. An abandoned call only
-- occupies a capacity slot through its recorded execution window.
CREATE FUNCTION retire_space_dispatch_queue() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 DELETE FROM space_dispatch_queue WHERE run_id=NEW.id;
 RETURN NEW;
END $$;
CREATE TRIGGER retire_space_dispatch_queue AFTER UPDATE OF status,plan_version ON runs
 FOR EACH ROW WHEN (NEW.plan_version<>OLD.plan_version OR (NEW.status<>OLD.status AND NEW.status IN ('completed','cancelled','failed')))
 EXECUTE FUNCTION retire_space_dispatch_queue();

CREATE OR REPLACE VIEW ready_space_dispatch_steps AS
 WITH ranked AS (
   SELECT q.*,row_number() OVER(PARTITION BY q.space_id ORDER BY q.ticket) AS position
   FROM space_dispatch_queue q JOIN runs r ON r.id=q.run_id AND r.status IN ('running','queued')
   JOIN projects p ON (p.id,p.plan_version,p.space_id)=(r.project_id,r.plan_version,q.space_id)
 )
 SELECT q.run_id,q.ordinal,q.ticket FROM ranked q JOIN spaces s ON s.id=q.space_id
 WHERE q.position <= s.parallel_step_limit - (
   SELECT count(*) FROM submission_windows w JOIN runs r ON r.id=w.run_id JOIN projects p ON p.id=r.project_id
   WHERE p.space_id=s.id AND r.step_dispatch_wait AND w.execution_due>statement_timestamp()
 );

-- Materialize an implicit contributor assignment before the membership goes
-- away, so a later invitation cannot silently restore responsibility.
CREATE FUNCTION return_implicit_step_assignments() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO task_step_assignments(project_id,plan_version,ordinal,member_id)
 SELECT p.id,p.plan_version,n.ordinal,p.owner FROM projects p
 JOIN nodes n ON (n.project_id,n.plan_version)=(p.id,p.plan_version)
 WHERE p.id=OLD.project_id AND p.collaboration AND p.owner<>OLD.member_id
 AND p.stage NOT IN ('delivered','adopted','cancelled','failed')
 AND task_step_responsible(p.id,p.plan_version,n.ordinal)=OLD.member_id
 ON CONFLICT DO NOTHING;
 RETURN OLD;
END $$;
CREATE TRIGGER return_implicit_step_assignments BEFORE DELETE ON project_memberships
 FOR EACH ROW EXECUTE FUNCTION return_implicit_step_assignments();
