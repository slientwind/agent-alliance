-- General conversations execute external agents outside call_attempts.
-- One dispatched action is one call even when it needs multiple polls.
ALTER VIEW monitor_call_facts RENAME TO monitor_plan_and_gateway_calls;

CREATE VIEW monitor_call_facts AS
 SELECT * FROM monitor_plan_and_gateway_calls
 UNION ALL
 SELECT a.started_at,a.finished_at,s.team_id,r.id,a.external_agent,'external',
  NULL::uuid,NULL::uuid,NULL::text,
  a.state='completed',a.state='rejected',false,r.status='completed',
  q.quality_track,q.lightweight_effective,q.collaborative_approved,
  (e.usage->>'inputTokens')::bigint,(e.usage->>'outputTokens')::bigint,
  (e.usage->>'cachedTokens')::bigint,
  coalesce((e.usage->>'totalTokens')::bigint,
    (e.usage->>'inputTokens')::bigint+(e.usage->>'outputTokens')::bigint),
  CASE WHEN s.settled THEN s.amount_cny*1000000 ELSE 0 END,
  e.usage IS NULL,NULL::text,a.external_label
 FROM general_agent_actions a
 JOIN runs r ON r.id=a.run_id
 JOIN spend s ON s.op_key='general-run/'||a.run_id||'/'||a.turn||'/action/'||a.position||'/external'
 JOIN LATERAL (
  -- Use the most recent disclosed snapshot. An empty follow-up must not
  -- erase a reported total. Local denials have no provider receipt.
  SELECT x.usage FROM external_agent_receipts x
  WHERE x.run_id=a.run_id AND starts_with(x.request_key,s.op_key||'/')
  ORDER BY (x.usage IS NOT NULL) DESC,x.received_at DESC,x.id DESC LIMIT 1
 ) e ON true
 LEFT JOIN run_quality_outcomes q ON q.run_id=a.run_id
 WHERE a.external_agent IS NOT NULL AND a.started_at IS NOT NULL;

CREATE OR REPLACE FUNCTION monitor_mark_run_hours(target uuid) RETURNS void LANGUAGE sql AS $$
 INSERT INTO monitor_rollup_dirty(bucket_hour)
 SELECT date_trunc('hour',started,'UTC') FROM (
  SELECT created_at started FROM runs WHERE id=target
  UNION ALL SELECT started_at FROM invocations WHERE run_id=target
  UNION ALL SELECT started_at FROM superseded_calls WHERE run_id=target
  UNION ALL SELECT started_at FROM model_gateway_attempts WHERE run_id=target
  UNION ALL SELECT started_at FROM general_agent_actions
   WHERE run_id=target AND external_agent IS NOT NULL AND started_at IS NOT NULL
 ) calls GROUP BY 1
$$;

CREATE TRIGGER monitor_external_action_changed AFTER UPDATE OF state,finished_at ON general_agent_actions
 FOR EACH ROW WHEN (NEW.external_agent IS NOT NULL AND NEW.started_at IS NOT NULL)
 EXECUTE FUNCTION monitor_mark_call_hour();

INSERT INTO monitor_rollup_dirty(bucket_hour)
 SELECT DISTINCT date_trunc('hour',started_at,'UTC') FROM general_agent_actions
 WHERE external_agent IS NOT NULL AND started_at IS NOT NULL;
