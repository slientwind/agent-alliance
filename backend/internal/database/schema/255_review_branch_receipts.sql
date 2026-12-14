-- A reviewer may authorize a text branch rebuild with an explicit upstream
-- receipt. This is separate from the owner's rule/preference recovery.
CREATE TABLE review_branch_receipts (
 run_id uuid PRIMARY KEY REFERENCES rule_branch_rebuilds,
 ordinal integer NOT NULL,
 feedback_id uuid NOT NULL UNIQUE REFERENCES feedback,
 request_revision integer NOT NULL UNIQUE CHECK (request_revision>0),
 FOREIGN KEY (run_id,ordinal) REFERENCES rule_branch_steps
);

CREATE FUNCTION review_branch_allowed(target uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT FROM review_branch_receipts WHERE run_id=target)
 OR EXISTS(SELECT FROM review_branch_receipts b JOIN runs r ON r.id=b.run_id
    JOIN feedback f ON f.id=b.feedback_id AND f.reviewer=r.actor
    WHERE r.id=target AND content_review_allowed(r.project_id,r.actor)
    AND r.service_id IS NULL AND r.app_id IS NULL AND f.state='required')
$$;

CREATE OR REPLACE FUNCTION task_receipt_allowed(target uuid, step integer, viewer uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM runs r JOIN projects p ON (p.id,p.plan_version)=(r.project_id,r.plan_version)
 JOIN project_members pm ON (pm.project_id,pm.member_id)=(p.id,viewer)
 JOIN members m ON m.id=viewer AND m.enabled
 LEFT JOIN review_branch_receipts b ON b.run_id=r.id
 WHERE r.id=target AND
 ((b.run_id IS NULL AND r.actor=p.owner) OR
  (b.ordinal=step AND content_review_allowed(p.id,r.actor) AND EXISTS (
    SELECT FROM calculation_requests q WHERE (q.run_id,q.ordinal,q.request_revision)=(target,step,b.request_revision) AND review_branch_allowed(target)
    UNION ALL SELECT FROM run_source_receipts q WHERE (q.run_id,q.ordinal,q.request_revision)=(target,step,b.request_revision))))
 AND (viewer=p.owner OR (m.kind='person' AND r.service_id IS NULL AND r.app_id IS NULL AND r.step_source_receipt
   AND task_step_responsible(p.id,r.plan_version,step)=viewer)))
$$;

-- An older worker must not ignore the review instruction or bypass the
-- reviewer's current authorization on an upstream return.
CREATE FUNCTION require_review_return_worker() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='submitted' AND EXISTS(SELECT FROM review_branch_receipts WHERE run_id=NEW.run_id)
    AND (current_setting('alliance.review_return_worker',true) IS DISTINCT FROM 'true'
      OR NOT review_branch_allowed(NEW.run_id)
      OR NOT EXISTS(SELECT FROM review_branch_receipts b JOIN run_source_receipts s
           USING(run_id,ordinal,request_revision) WHERE b.run_id=NEW.run_id)) THEN
   RAISE EXCEPTION 'review return needs a current authorization, receipt and updated Worker';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_review_return_dispatch BEFORE INSERT OR UPDATE OF attempt_no ON invocations
 FOR EACH ROW EXECUTE FUNCTION require_review_return_worker();
