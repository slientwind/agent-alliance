-- Require project review access separately. When a collaboration has an
-- active content reviewer, ownership or signing authority alone is insufficient.
-- Emergency takeover still requires the successor to recheck every version.
CREATE FUNCTION content_review_allowed(project uuid, actor uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
 SELECT EXISTS (
  SELECT FROM projects p JOIN project_members pm ON pm.project_id=p.id
  JOIN members m ON m.id=pm.member_id AND m.enabled AND m.kind='person'
  WHERE p.id=project AND pm.member_id=actor AND pm.can_review
  AND (NOT p.collaboration OR actor NOT IN (p.owner,p.final_reviewer)
    OR EXISTS(SELECT FROM reviewer_handoffs h WHERE h.id=p.reviewer_assignment
         AND h.emergency AND h.successor=actor AND h.state='accepted' AND p.final_reviewer=actor)
    OR NOT EXISTS(SELECT FROM task_participants t JOIN members u ON u.id=t.member_id
         WHERE t.project_id=p.id AND t.role='reviewer' AND u.enabled AND u.kind='person'))
 );
$$;

-- Keep review inbox, deadline reminders and IM action recipients consistent.
CREATE OR REPLACE VIEW review_actions AS
 WITH review_projects AS NOT MATERIALIZED (
   SELECT id,owner,team_id,final_reviewer,revision,plan_version,coalesce(review_started_at,updated_at) AS started
   FROM projects WHERE stage='review'
 ), coverage AS NOT MATERIALIZED (
   SELECT p.id,projection.coverage,project_delivery_mode(projection.coverage) AS mode
   FROM review_projects p CROSS JOIN LATERAL (SELECT project_delivery_coverage(p.id,p.plan_version) AS coverage) projection
 ), items AS NOT MATERIALIZED (
   SELECT a.id,a.project_id,a.name,a.ordinal,a.current_version,v.created_at,r.created_at AS reviewed,
     r.reviewer IS NOT NULL AND NOT source_check_needed(a.id) AS approved,
     takeover_review_needed(a.project_id,a.id,a.current_version) AS takeover,
     EXISTS(SELECT FROM feedback f WHERE f.artifact_id=a.id AND f.state IN('required','investigate','verification')) AS blocked
   FROM review_projects p JOIN artifacts a ON a.project_id=p.id
   JOIN artifact_versions v ON(v.artifact_id,v.version)=(a.id,a.current_version)
   LEFT JOIN reviews r ON(r.artifact_id,r.version)=(a.id,a.current_version)
 ), actions AS (
   SELECT i.project_id,'review:'||i.id||':'||i.current_version AS action_key,'review' AS kind,
     i.id AS subject,i.name,i.current_version AS version,0 AS revision,i.ordinal,'' AS position,
     greatest(i.created_at,p.started) AS opened,CASE WHEN i.approved AND i.takeover THEN p.final_reviewer END AS assigned
   FROM items i JOIN review_projects p ON p.id=i.project_id
   WHERE (NOT i.approved OR i.takeover) AND NOT i.blocked
     AND artifact_rule_draft_readable(i.id,i.current_version)
   UNION ALL
   SELECT i.project_id,'feedback:'||f.id||':'||coalesce(e.revision,1)||':'||i.current_version,f.state,f.id,i.name,i.current_version,
     f.revision,i.ordinal,left(f.position,80),greatest(p.started,i.created_at,coalesce(e.created_at,f.created_at)),f.reviewer
   FROM items i JOIN feedback f ON f.artifact_id=i.id JOIN review_projects p ON p.id=i.project_id
   LEFT JOIN LATERAL (SELECT revision,created_at FROM feedback_events
     WHERE feedback_id=f.id AND action<>'transfer' ORDER BY revision DESC LIMIT 1) e ON true
   WHERE f.state IN('suggested','required','investigate','verification')
   UNION ALL
   SELECT p.id,'coverage:'||p.id||':'||p.plan_version,'coverage',p.id,'核对必交项和缺项安排',0,p.revision,0,'',p.started,NULL::uuid
   FROM review_projects p JOIN coverage c USING(id) WHERE c.mode='coverage'
   UNION ALL
   SELECT p.id,'deliver:'||p.id||':'||md5(string_agg(i.id||':'||i.current_version,',' ORDER BY i.id)),
     'deliver',p.id,'',0,p.revision,0,'',greatest(p.started,max(i.reviewed)),p.final_reviewer
   FROM review_projects p JOIN items i ON i.project_id=p.id JOIN coverage c ON c.id=p.id
   WHERE c.mode='full' OR c.mode='partial' AND c.coverage @> jsonb_build_object('items',
     jsonb_build_array(jsonb_build_object('artifact',i.id,'state','covered')))
   GROUP BY p.id,p.revision,p.started,p.final_reviewer
   HAVING bool_and(i.approved AND NOT i.takeover AND NOT i.blocked) AND NOT candidate_distribution_held(p.id)
      AND NOT EXISTS(SELECT FROM changed_artifact_sources s WHERE s.project_id=p.id AND s.decision IS DISTINCT FROM 'retain')
 )
 SELECT t.*,p.team_id,p.owner,
   ARRAY(SELECT pm.member_id FROM project_members pm JOIN members m ON m.id=pm.member_id
     WHERE pm.project_id=p.id AND m.enabled AND m.kind='person'
     AND (t.kind<>'review' OR content_review_allowed(p.id,pm.member_id))
     AND (pm.can_review OR t.kind='deliver') AND (t.assigned IS NULL OR t.assigned=pm.member_id)
     ORDER BY pm.member_id) AS recipients
 FROM actions t JOIN review_projects p ON p.id=t.project_id;
