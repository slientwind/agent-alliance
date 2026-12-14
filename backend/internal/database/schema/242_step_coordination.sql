CREATE TABLE task_step_questions (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL,
 plan_version integer NOT NULL,
 ordinal integer NOT NULL,
 asked_by uuid NOT NULL REFERENCES members,
 assigned_to uuid NOT NULL REFERENCES members,
 question text NOT NULL CHECK (length(question) BETWEEN 1 AND 1000),
 due_at timestamptz,
 asked_at timestamptz NOT NULL DEFAULT now(),
 answered_by uuid REFERENCES members,
 answer text CHECK (length(answer) BETWEEN 1 AND 2000),
 answered_at timestamptz,
 CHECK ((answered_at IS NULL) = (answer IS NULL) AND (answer IS NULL) = (answered_by IS NULL)),
 FOREIGN KEY (project_id,plan_version,ordinal) REFERENCES nodes
);
CREATE INDEX task_step_questions_by_step ON task_step_questions(project_id,plan_version,ordinal);
CREATE INDEX task_step_questions_for_member ON task_step_questions(assigned_to,project_id) WHERE answer IS NULL;

-- Responsibility falls back to the project owner when an assignee loses access.
CREATE VIEW task_question_responsibility AS
SELECT q.*,coalesce(active.member_id,p.owner) AS responsible
FROM task_step_questions q JOIN projects p ON p.id=q.project_id
LEFT JOIN task_participants active ON (active.project_id,active.member_id)=(q.project_id,q.assigned_to)
 AND EXISTS (SELECT FROM members m WHERE m.id=active.member_id AND m.enabled AND m.kind='person');

CREATE TABLE task_step_assignments (
 project_id uuid NOT NULL,
 plan_version integer NOT NULL,
 ordinal integer NOT NULL,
 member_id uuid NOT NULL REFERENCES members,
 due_at timestamptz,
 PRIMARY KEY (project_id,plan_version,ordinal),
 FOREIGN KEY (project_id,plan_version,ordinal) REFERENCES nodes
);

-- Legacy plans use their existing owner. A shared task with one designated
-- contributor can route a step receipt without another round of setup.
CREATE FUNCTION task_step_responsible(project uuid, edition integer, step integer)
RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT coalesce(
   (SELECT pm.member_id FROM task_step_assignments a
    JOIN task_participants pm ON (pm.project_id,pm.member_id)=(a.project_id,a.member_id)
    JOIN members m ON m.id=pm.member_id AND m.enabled AND m.kind='person'
    WHERE (a.project_id,a.plan_version,a.ordinal)=(p.id,edition,step)),
   CASE WHEN p.collaboration AND NOT EXISTS(SELECT FROM task_step_assignments a
    WHERE (a.project_id,a.plan_version,a.ordinal)=(p.id,edition,step)) THEN
    (SELECT (array_agg(pm.member_id))[1] FROM task_participants pm JOIN members m ON m.id=pm.member_id
      WHERE pm.project_id=p.id AND pm.role='contributor' AND m.enabled AND m.kind='person' HAVING count(*)=1) END,
   p.owner) FROM projects p WHERE p.id=project
$$;

-- A delegate may supply a pinned input only for an independently waiting
-- step of the owner's ordinary run. Legacy whole-plan transitions stay with
-- the owner, as do application and external-service authorizations.
CREATE FUNCTION task_receipt_allowed(target uuid, step integer, viewer uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM runs r JOIN projects p ON (p.id,p.plan_version)=(r.project_id,r.plan_version)
 JOIN project_members pm ON (pm.project_id,pm.member_id)=(p.id,viewer)
 JOIN members m ON m.id=viewer AND m.enabled AND m.kind='person'
 WHERE r.id=target AND r.actor=p.owner AND
 (viewer=p.owner OR (r.service_id IS NULL AND r.app_id IS NULL AND r.step_source_receipt
   AND task_step_responsible(p.id,r.plan_version,step)=viewer)))
$$;
