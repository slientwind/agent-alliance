ALTER TABLE step_dispatch_waits DROP CONSTRAINT step_dispatch_waits_reason_check;
ALTER TABLE step_dispatch_waits ADD CHECK (reason IN (
 'resource_denied','verification_failed','template_build_changed','build_unavailable',
 'skill_unavailable','remote_policy_unverified','budget_denied','connection_failed'));

CREATE OR REPLACE VIEW call_attempts AS
 SELECT i.run_id,i.ordinal,i.attempt_no,i.started_at,i.ended_at,i.status,coalesce(i.tokens,l.tokens) tokens,call_operation(i.run_id,i.ordinal,i.attempt_no) op_key
 FROM invocations i LEFT JOIN late_call_receipts l USING(run_id,ordinal,attempt_no)
 UNION ALL SELECT s.run_id,s.ordinal,s.attempt_no,s.started_at,s.ended_at,CASE WHEN c.action='dispatch.step.recheck' THEN 'not_dispatched' WHEN v.input_mapping IS NULL THEN 'unknown' ELSE 'input_rejected' END,l.tokens,call_operation(s.run_id,s.ordinal,s.attempt_no)
 FROM superseded_calls s JOIN call_reviews v ON v.control_id=s.review_control JOIN controls c ON c.id=v.control_id LEFT JOIN late_call_receipts l ON (l.run_id,l.ordinal,l.attempt_no)=(s.run_id,s.ordinal,s.attempt_no);
