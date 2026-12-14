-- Only the enterprise-approved default tier may be narrowed by a team.
ALTER TABLE spaces
 ADD COLUMN primary_model uuid REFERENCES model_catalog,
 ADD COLUMN fallback_model uuid REFERENCES model_catalog,
 ADD COLUMN monthly_tokens bigint CHECK(monthly_tokens>0),
 ADD CONSTRAINT valid_space_route CHECK(fallback_model IS NULL OR
   (primary_model IS NOT NULL AND primary_model<>fallback_model));

CREATE VIEW workspace_model_choices AS
 SELECT m.id,p.name||' · '||m.upstream_model AS name
 FROM model_tier_routes r JOIN model_catalog m ON m.id=r.model_id AND m.enabled
 JOIN model_providers p ON p.id=m.provider_id AND p.enabled
 WHERE r.tier='default' AND m.capabilities @> ARRAY['text','tool_call']
 AND EXISTS(SELECT FROM model_pricing price WHERE price.model_id=m.id AND price.effective_at<=now());

CREATE TABLE workspace_run_routes (
 run_id uuid PRIMARY KEY REFERENCES runs ON DELETE CASCADE,
 space_id uuid NOT NULL REFERENCES spaces,
 revision integer NOT NULL,
 primary_model uuid REFERENCES model_catalog,
 fallback_model uuid REFERENCES model_catalog,
 monthly_tokens bigint
);
CREATE FUNCTION snapshot_workspace_route() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 INSERT INTO workspace_run_routes
 SELECT NEW.id,s.id,s.revision,s.primary_model,s.fallback_model,s.monthly_tokens
 FROM projects p JOIN spaces s ON s.id=p.space_id AND s.kind='team' WHERE p.id=NEW.project_id;
 RETURN NEW;
END $$;
CREATE TRIGGER snapshot_workspace_route AFTER INSERT ON runs FOR EACH ROW EXECUTE FUNCTION snapshot_workspace_route();

ALTER TABLE model_gateway_charges ADD COLUMN workspace_id uuid REFERENCES spaces,
 ADD COLUMN token_hold bigint CHECK(token_hold>=0);
UPDATE model_gateway_charges c SET workspace_id=p.space_id
 FROM model_gateway_attempts a JOIN runs r ON r.id=a.run_id JOIN projects p ON p.id=r.project_id
 JOIN spaces s ON s.id=p.space_id AND s.kind='team' WHERE c.operation_key=a.operation_key;
CREATE INDEX workspace_charges_by_time ON model_gateway_charges(workspace_id,started_at) WHERE workspace_id IS NOT NULL;

CREATE VIEW workspace_month_tokens AS
 SELECT workspace_id,coalesce(sum(prompt_tokens+completion_tokens) FILTER(WHERE state='settled'),0) AS spent,
 coalesce(sum(token_hold) FILTER(WHERE state='reserved'),0) AS held
 FROM model_gateway_charges WHERE workspace_id IS NOT NULL
 AND started_at>=date_trunc('month',now(),'Asia/Shanghai') GROUP BY workspace_id;

-- A team lead is designated explicitly. Neither enterprise administration
-- nor being the first project owner confers team role delegation.
ALTER TABLE space_members ADD COLUMN team_lead boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX one_workspace_lead ON space_members(space_id) WHERE team_lead;
CREATE FUNCTION clear_workspace_lead() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.role<>'space_admin' THEN NEW.team_lead:=false; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER clear_workspace_lead BEFORE UPDATE ON space_members FOR EACH ROW EXECUTE FUNCTION clear_workspace_lead();
