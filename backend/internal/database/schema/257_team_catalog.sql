-- A team request freezes public metadata, never an executable package.
CREATE TABLE team_catalog_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 space_id uuid NOT NULL REFERENCES spaces,
 kind text NOT NULL CHECK(kind IN ('agent','skill','mcp')),
 source_key text NOT NULL,
 version text NOT NULL,
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 snapshot jsonb NOT NULL CHECK(jsonb_typeof(snapshot)='object'),
 catalog_id uuid REFERENCES ecosystem_catalog,
 requester uuid NOT NULL REFERENCES members,
 requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','returned')),
 decider uuid REFERENCES members,
 decided_at timestamptz,
 reason text NOT NULL DEFAULT '' CHECK(char_length(reason)<=500),
 package_id uuid REFERENCES enterprise_approved_packages,
 UNIQUE(space_id,kind,source_key,version,digest),
 CHECK((state='pending')=(decider IS NULL) AND (state='pending')=(decided_at IS NULL)),
 CHECK((state='approved')=(package_id IS NOT NULL)),
 CHECK(state<>'returned' OR btrim(reason)<>'')
);
CREATE INDEX team_catalog_history ON team_catalog_requests(space_id,kind,requested_at DESC);
