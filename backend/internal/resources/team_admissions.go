package resources

import (
	"encoding/json"
	"net/http"
	"strings"

	"alliance/internal/builder"
	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func (c Catalog) teamAgents(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	space := r.PathValue("space")
	if _, err := uuid.Parse(space); err != nil {
		return web.Fail(404, "找不到团队")
	}
	var list json.RawMessage
	err := c.DB.QueryRow(r.Context(), `select coalesce(jsonb_agg(jsonb_build_object(
  'id',a.agent_id,'revision',a.revision,'name',v.name,'instructions',v.instructions,'model',m.name,
  'modelVersion',v.resource_revision,'source',a.source,'sourceVersion',a.draft_revision,'requester',u.display_name,
  'digest',a.build_digest,'state',a.state,'reason',a.reason,'canReview',sm.role='space_admin' and a.state='pending' and not g.disabled)
  order by a.requested_at desc),'[]')
  from team_agent_admissions a join agents g on g.id=a.agent_id
  join spaces s on s.id=a.space_id and s.team_id=g.team_id and s.archived_at is null
  join space_members sm on sm.space_id=s.id and sm.member_id=$2 and sm.role<>'guest'
  join team_members tm on tm.member_id=$2 and tm.team_id=s.team_id
  join members u on u.id=a.requester
  join agent_revisions v on (v.agent_id,v.revision)=(a.agent_id,a.revision)
  join model_resources m on m.id=v.resource_id where a.space_id=$1`, space, actor.ID).Scan(&list)
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "private, no-store")
	return web.JSON(w, 200, list)
}

type teamDecision struct {
	Digest, Action, Reason, Trial string
	Confirmed                     bool
}

func (in teamDecision) validate() error {
	if in.Digest == "" {
		return web.Fail(422, "请重新打开本版申请")
	}
	switch in.Action {
	case "approve":
		if !in.Confirmed {
			return web.Fail(422, "请先核对来源、许可与团队适用范围")
		}
		if _, err := uuid.Parse(in.Trial); err != nil || in.Reason != "" {
			return web.Fail(422, "请先验证本版并核对结果")
		}
	case "return":
		if strings.TrimSpace(in.Reason) == "" || len([]rune(in.Reason)) > 500 || in.Trial != "" {
			return web.Fail(422, "请填写 500 字以内的退回原因")
		}
	default:
		return web.Fail(422, "未知准入操作")
	}
	return nil
}

func (c Catalog) decideTeamAgent(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	var in teamDecision
	if err := web.ReadLimited(w, r, &in, 4096); err != nil {
		return err
	}
	space, id := r.PathValue("space"), r.PathValue("agent")
	for _, key := range []string{space, id} {
		if _, err := uuid.Parse(key); err != nil {
			return web.Fail(404, "找不到申请")
		}
	}
	ctx := r.Context()
	err := database.WithTx(ctx, c.DB, func(tx pgx.Tx) error {
		var team string
		err := tx.QueryRow(ctx, `select s.team_id from spaces s join space_members m on m.space_id=s.id
 join team_members t on (t.team_id,t.member_id)=(s.team_id,m.member_id)
 join members u on u.id=m.member_id and u.enabled
 where s.id=$1 and m.member_id=$2 and m.role='space_admin' and s.archived_at is null for share of s,m,t,u`, space, actor.ID).Scan(&team)
		if err == pgx.ErrNoRows {
			return web.Fail(403, "仅团队空间管理员可以核对准入")
		}
		if err != nil {
			return err
		}
		if err = in.validate(); err != nil {
			return err
		}
		if err = lockTeamAgent(ctx, tx, actor.ID, id, team); err != nil {
			return err
		}
		var state, digest, decider, trial, reason string
		var revision int
		err = tx.QueryRow(ctx, `select state,build_digest,revision,coalesce(decider::text,''),coalesce(trial_id::text,''),reason
  from team_agent_admissions where (agent_id,space_id)=($1,$2) for update`, id, space).Scan(&state, &digest, &revision, &decider, &trial, &reason)
		if err != nil {
			return err
		}
		target := "returned"
		if in.Action == "approve" {
			target = "approved"
		}
		if digest != in.Digest {
			return web.Fail(409, "申请版本已变化，请刷新")
		}
		if state != "pending" {
			if state == target && decider == actor.ID && trial == in.Trial && reason == in.Reason {
				return nil
			}
			return web.Fail(409, "申请已处理，请刷新")
		}
		selection := builder.Selection{BuildDigest: digest}
		if target == "approved" {
			if err = currentReleaseDraft(ctx, tx, id, revision); err != nil {
				return err
			}
			proof, err := builder.EvidenceFor(ctx, tx, id, revision, digest)
			if err != nil {
				return err
			}
			var matches bool
			err = tx.QueryRow(ctx, `select exists(select from validations v where (v.id,v.actor,v.agent_id,v.revision,v.build_digest)=($1,$2,$3,$4,$5)
   and v.status='passed' and $6::jsonb->>'mode'='standalone' and $6::jsonb#>>'{items,0,trial}'=v.id::text)`, in.Trial, actor.ID, id, revision, digest, proof.Snapshot).Scan(&matches)
			if err != nil {
				return err
			}
			if !matches || !proof.Passed {
				return web.Fail(409, "本版验证结果已变化，请重新验证并核对")
			}
			selection.EvidenceDigest = proof.Digest
		}
		_, err = tx.Exec(ctx, `update team_agent_admissions set state=$2,decider=$3,trial_id=nullif($4,'')::uuid,reason=$5,decided_at=clock_timestamp()
 where agent_id=$1`, id, target, actor.ID, in.Trial, in.Reason)
		if err != nil {
			return err
		}
		if target == "approved" {
			if err = c.publishRevision(ctx, tx, actor.ID, id, revision, publicationChange{}, selection); err != nil {
				return err
			}
		}
		return database.Audit(ctx, tx, actor.ID, "team_agent."+target, id, map[string]any{"space": space, "build": digest, "trial": in.Trial, "confirmed": in.Confirmed})
	})
	if err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}
