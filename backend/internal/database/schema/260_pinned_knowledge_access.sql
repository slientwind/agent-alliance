-- Revalidate only the documents actually used by this run. Listing the whole
-- library here re-enters delivery checks for every unrelated archived output.
CREATE OR REPLACE FUNCTION kb_document_evidence_readable(target uuid, viewer uuid)
RETURNS boolean LANGUAGE sql STABLE STRICT AS $$
 WITH pins AS MATERIALIZED (
  SELECT DISTINCT document_id,document_version,chunk_ordinal
  FROM general_kb_evidence WHERE run_id=$1
 ), scope AS (
  SELECT s.id,s.kind FROM runs r JOIN projects p ON p.id=r.project_id
  JOIN spaces s ON s.id=p.space_id WHERE r.id=$1 AND space_role(s.id,$2) IS NOT NULL
 ), eligible AS MATERIALIZED (
  -- Keep scope, lifecycle and parser checks aligned with kb_retrieval_documents.
  SELECT DISTINCT d.id,d.content_version
  FROM pins e JOIN kb_documents d ON (d.id,d.content_version)=(e.document_id,e.document_version)
  JOIN kb_document_versions v ON (v.document_id,v.version)=(d.id,d.content_version) AND v.parse_status='ready'
  JOIN spaces ds ON ds.id=d.space_id
  JOIN scope s ON ds.id=s.id OR (s.kind<>'commons' AND ds.kind='commons' AND ds.archived_at IS NULL)
  WHERE d.doc_status IN ('active','archived')
   AND (d.effective_from IS NULL OR d.effective_from<=current_date)
   AND (d.effective_until IS NULL OR d.effective_until>=current_date)
 ), readable AS MATERIALIZED (
  SELECT * FROM eligible WHERE kb_document_readable(id,$2)
 )
 SELECT NOT EXISTS (
  SELECT FROM pins e WHERE NOT EXISTS (
   SELECT FROM readable d JOIN kb_chunks k ON (k.document_id,k.version)=(d.id,d.content_version)
   WHERE (k.document_id,k.version,k.ordinal)=(e.document_id,e.document_version,e.chunk_ordinal)
  )
 );
$$;
