ALTER TABLE projects ADD COLUMN collaboration boolean NOT NULL DEFAULT false;
CREATE TABLE collaboration_starts (
  actor uuid NOT NULL REFERENCES members(id),
  request_key uuid NOT NULL,
  request_hash text NOT NULL,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (actor, request_key)
);
