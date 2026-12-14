-- Task-specific, read-only built-ins are pinned to an immutable plan version.
-- Existing and non-collaborative plans have no extra execution context.
CREATE TABLE collaboration_plan_assets (
 project_id uuid NOT NULL,
 plan_version integer NOT NULL,
 scenario text NOT NULL CHECK (scenario IN ('通用协作','采购比价','库存核查','经营复盘')),
 assets text[] NOT NULL CHECK (cardinality(assets)<=4 AND array_position(assets,NULL) IS NULL
   AND assets <@ ARRAY['quote-parser@1','landed-cost@1','inventory-view@1','monthly-review@1']),
 PRIMARY KEY(project_id,plan_version),
 FOREIGN KEY(project_id,plan_version) REFERENCES plans
);

CREATE FUNCTION require_plan_assets_worker() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.status='submitted' AND current_setting('alliance.plan_assets_worker',true) IS DISTINCT FROM 'true'
    AND EXISTS (SELECT FROM runs r JOIN collaboration_plan_assets a
        ON (a.project_id,a.plan_version)=(r.project_id,r.plan_version) WHERE r.id=NEW.run_id) THEN
   RAISE EXCEPTION 'collaboration plan assets require an updated Worker';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_plan_asset_dispatch BEFORE INSERT OR UPDATE OF attempt_no ON invocations
 FOR EACH ROW EXECUTE FUNCTION require_plan_assets_worker();
