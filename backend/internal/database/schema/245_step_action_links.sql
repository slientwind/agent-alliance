ALTER TABLE controls ADD COLUMN task_anchor text;
CREATE UNIQUE INDEX controls_task_anchor ON controls(run_id,task_anchor) WHERE task_anchor IS NOT NULL;
