-- A Studio revision can be offered once to its own team as a plain text
-- executor. General assistants and enterprise releases retain their scopes.
CREATE TABLE team_agent_admissions (
 agent_id uuid PRIMARY KEY,
 revision int NOT NULL CHECK (revision=1),
 FOREIGN KEY (agent_id,revision) REFERENCES agent_revisions,
 space_id uuid NOT NULL REFERENCES spaces,
 draft_id uuid NOT NULL REFERENCES studio_drafts,
 draft_revision int NOT NULL CHECK (draft_revision>0),
 UNIQUE(draft_id,draft_revision),
 requester uuid NOT NULL REFERENCES members,
 source text NOT NULL CHECK(source IN ('studio','conversation')),
 build_digest text NOT NULL,
 state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','returned')),
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 decider uuid REFERENCES members,
 decided_at timestamptz,
 trial_id uuid REFERENCES validations,
 reason text NOT NULL DEFAULT '' CHECK(char_length(reason)<=500),
 CHECK ((state='pending')=(decider IS NULL) AND (state='pending')=(decided_at IS NULL)),
 CHECK ((state='approved')=(trial_id IS NOT NULL)),
 CHECK (state<>'returned' OR btrim(reason)<>'')
);
CREATE INDEX team_agent_admission_records ON team_agent_admissions(space_id,requested_at DESC);
