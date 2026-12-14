-- Only alternatives already pinned by the authorized plan are eligible.
-- A submitted attempt keeps its original executor and receipt history.
CREATE VIEW dispatch_text_alternatives AS
SELECT w.run_id,w.ordinal,w.wait_revision,other.agent_id,other.revision,other.name,
       model.estimate_cny,choice.position
FROM current_step_dispatch_waits w JOIN runs r ON r.id=w.run_id
JOIN projects p ON (p.id,p.plan_version,p.owner)=(r.project_id,r.plan_version,r.actor)
JOIN run_tool_choices picked ON (picked.run_id,picked.ordinal)=(w.run_id,w.ordinal)
JOIN nodes n ON (n.project_id,n.plan_version,n.ordinal)=(p.id,r.plan_version,w.ordinal)
JOIN plan_tool_choices c ON (c.project_id,c.plan_version,c.ordinal)=(n.project_id,n.plan_version,n.ordinal)
CROSS JOIN LATERAL (SELECT CASE coalesce(picked.manual_choice,picked.choice) WHEN 1 THEN 2 WHEN 2 THEN 1 END AS position) choice
JOIN agent_revisions other ON (other.agent_id,other.revision)=(
  CASE choice.position WHEN 2 THEN c.alternative ELSE n.agent_id END,
  CASE choice.position WHEN 2 THEN c.alternative_revision ELSE n.agent_revision END)
JOIN agent_revisions previous ON (previous.agent_id,previous.revision)=(w.agent_id,w.agent_revision)
JOIN model_revisions model ON (model.resource_id,model.revision)=(other.resource_id,other.resource_revision)
WHERE r.status='running' AND r.service_id IS NULL AND r.app_id IS NULL AND choice.position IS NOT NULL
 AND previous.card IS NULL AND other.card IS NULL AND previous.tool IS NULL AND other.tool IS NULL
 AND agent_choice_profile(previous)='text' AND agent_choice_profile(other)='text'
 AND text_agent_choice_ready(other) AND project_agent_admissible(p.id,other.agent_id,other.revision,r.actor)
 AND NOT EXISTS (SELECT FROM invocations i WHERE (i.run_id,i.ordinal)=(w.run_id,w.ordinal));
