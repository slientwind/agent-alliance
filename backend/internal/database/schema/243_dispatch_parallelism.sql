-- Freeze the worker's per-run dispatch limit on its first topology read.
ALTER TABLE runs ADD COLUMN dispatch_parallelism integer CHECK (dispatch_parallelism BETWEEN 1 AND 12);

-- An invitation after revocation does not reactivate a withdrawn assignment.
ALTER TABLE task_step_questions ADD COLUMN transferred boolean NOT NULL DEFAULT false;
CREATE OR REPLACE VIEW task_question_responsibility AS
SELECT q.id,q.project_id,q.plan_version,q.ordinal,q.asked_by,q.assigned_to,q.question,
 q.due_at,q.asked_at,q.answered_by,q.answer,q.answered_at,
 coalesce(q.answered_by,active.member_id,p.owner) AS responsible
FROM task_step_questions q JOIN projects p ON p.id=q.project_id
LEFT JOIN task_participants active ON (active.project_id,active.member_id)=(q.project_id,q.assigned_to)
 AND NOT q.transferred AND EXISTS (SELECT FROM members m WHERE m.id=active.member_id AND m.enabled AND m.kind='person');

CREATE FUNCTION transfer_removed_step_responsibilities() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE task_step_questions SET transferred=true
 WHERE project_id=OLD.project_id AND assigned_to=OLD.member_id AND answer IS NULL AND NOT transferred;
 UPDATE task_step_assignments a SET member_id=p.owner FROM projects p
 WHERE a.project_id=OLD.project_id AND p.id=a.project_id AND a.member_id=OLD.member_id;
 RETURN OLD;
END $$;
CREATE TRIGGER transfer_removed_step_responsibilities AFTER DELETE ON project_memberships
FOR EACH ROW EXECUTE FUNCTION transfer_removed_step_responsibilities();
