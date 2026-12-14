-- Count one completed workspace search per logical model turn. No queries,
-- document identifiers, text or user attributes belong in the quality report.
CREATE TABLE workspace_knowledge_checks (
 run_id uuid NOT NULL REFERENCES runs ON DELETE CASCADE,
 turn integer NOT NULL CHECK(turn>0),
 hit boolean NOT NULL,
 checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(run_id,turn)
);

-- Join each charge to its immutable price by operation, not by timestamp.
-- Retain the executed agent name after a new version is published.
CREATE OR REPLACE VIEW monitor_call_facts AS
 SELECT c.started_at,c.ended_at,coalesce(s.team_id,r.charge_team) AS team_id,c.run_id,n.agent_id,
  CASE WHEN ar.tool IS NOT NULL THEN 'tool' WHEN ar.card IS NOT NULL THEN 'external' ELSE 'model' END AS source_type,
  ar.resource_id AS model_id,NULL::uuid AS provider_id,NULL::text AS tier,
  c.status='completed' AS success,c.status IN ('unknown','input_rejected','remote_closed','failed') AS failure,
  false AS fallback,r.status='completed' AS run_succeeded,
  q.quality_track,q.lightweight_effective,q.collaborative_approved,
  NULL::bigint AS prompt_tokens,NULL::bigint AS completion_tokens,NULL::bigint AS cached_tokens,c.tokens::bigint AS tokens_total,
  coalesce(s.amount_cny*1000000,0) AS cost_micro_cny,ar.card IS NOT NULL AND (s.id IS NULL OR NOT s.settled) AS undisclosed,
  NULL::text AS gateway_operation,ar.name AS executed_agent
 FROM call_attempts c JOIN runs r ON r.id=c.run_id
 JOIN effective_run_nodes n ON (n.run_id,n.ordinal)=(c.run_id,c.ordinal)
 JOIN agent_revisions ar ON (ar.agent_id,ar.revision)=(n.agent_id,n.agent_revision)
 LEFT JOIN spend s ON s.op_key=c.op_key LEFT JOIN run_quality_outcomes q ON q.run_id=c.run_id
 UNION ALL
 SELECT a.started_at,a.finished_at,c.team_id,a.run_id,a.agent_id,'model',m.id,m.provider_id,c.tier,
  a.status='succeeded',a.status IN ('failed','rejected'),a.fallback,coalesce(r.status='completed',false),
  q.quality_track,q.lightweight_effective,q.collaborative_approved,c.prompt_tokens,c.completion_tokens,c.cached_tokens,
  c.prompt_tokens+c.completion_tokens,coalesce(c.cost_micro_cny,0),false,a.operation_key,NULL::text
 FROM model_gateway_attempts a JOIN model_gateway_charges c USING(operation_key)
 JOIN model_catalog m ON m.id=a.model_id LEFT JOIN runs r ON r.id=a.run_id
 LEFT JOIN run_quality_outcomes q ON q.run_id=a.run_id;
