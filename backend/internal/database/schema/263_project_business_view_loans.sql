CREATE TABLE business_view_loans (
 id uuid PRIMARY KEY,
 project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 view_id uuid NOT NULL REFERENCES semantic_data_views(id) ON DELETE CASCADE,
 view_revision integer NOT NULL,
 connector_revision integer NOT NULL,
 granted_by uuid NOT NULL REFERENCES members(id),
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 CHECK (expires_at > granted_at)
);
CREATE UNIQUE INDEX business_view_loans_open ON business_view_loans(project_id,view_id) WHERE revoked_at IS NULL;
CREATE INDEX business_view_loans_by_view ON business_view_loans(view_id,granted_at DESC);

-- A loan never supplies a credential or grants membership. Only source OBO
-- identities that are independently valid in both teams may read this view.
CREATE VIEW eligible_business_view_loans AS
 SELECT l.id,l.project_id,l.view_id,l.view_revision,l.connector_revision,l.granted_at,l.expires_at,
        g.member_id,v.view_name,p.space_id,g.grant_id
 FROM business_view_loans l
 JOIN projects p ON p.id=l.project_id
 JOIN spaces dest ON dest.id=p.space_id AND dest.kind='team'
 JOIN semantic_data_views v ON v.id=l.view_id AND v.revision=l.view_revision AND v.enabled
 JOIN spaces src ON src.id=v.space_id AND src.kind='team' AND src.id<>dest.id
 JOIN business_connectors c ON c.id=v.connector_id AND c.enabled AND c.revision=l.connector_revision AND c.auth_mode='obo'
 JOIN business_obo_grants g ON g.connector_id=c.id
 JOIN project_members m ON m.project_id=p.id AND m.member_id=g.member_id
 WHERE l.revoked_at IS NULL AND l.expires_at>statement_timestamp()
   AND v.sensitivity IN ('public','internal')
   AND space_role(src.id,l.granted_by)='space_admin'
   AND space_role(dest.id,g.member_id) IN ('member','space_admin')
   AND business_obo_grant_usable(c.id,g.member_id,g.grant_id);

-- Never let a replacement loan reactivate an old run or its evidence.
CREATE FUNCTION business_view_for_run(target uuid, origin uuid, viewer uuid, rev integer, connector_rev integer, execution uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT business_view_readable($1,$2,$3,$4,$5) OR ($6 IS NOT NULL AND EXISTS (
  SELECT FROM runs r JOIN eligible_business_view_loans l ON l.project_id=r.project_id
  WHERE r.id=$6 AND r.actor=$3 AND r.created_at>=l.granted_at
   AND (l.view_id,l.space_id,l.member_id,l.view_revision,l.connector_revision)=($1,$2,$3,$4,$5)
 ));
$$;

CREATE OR REPLACE FUNCTION business_run_evidence_readable(target uuid, viewer uuid) RETURNS boolean
LANGUAGE sql STABLE STRICT AS $$
 SELECT NOT EXISTS (
  SELECT FROM business_query_provenance b JOIN runs r ON r.id=b.run_id JOIN projects p ON p.id=r.project_id
  LEFT JOIN semantic_data_views v ON v.id=b.view_id
  WHERE b.run_id=$1 AND ((b.restricted_to_actor AND r.actor<>$2)
    OR NOT business_view_for_run(b.view_id,p.space_id,$2,b.view_revision,b.connector_revision,r.id)
    OR (b.obo_grant_id IS NOT NULL AND NOT coalesce(business_obo_grant_usable(v.connector_id,$2,b.obo_grant_id),false)))
 ) AND NOT EXISTS (
   SELECT FROM pending_system_mutations a JOIN runs r ON r.id=a.run_id
   WHERE a.run_id=$1 AND a.status='succeeded' AND a.obo_grant_id IS NOT NULL
    AND (r.actor<>$2 OR NOT business_obo_grant_usable(a.connector_id,$2,a.obo_grant_id))
 );
$$;
