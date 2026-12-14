package projects

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type collaborationBrief struct {
	Members      []struct{ Email, Role string }
	Dependencies [][]int
}

type projectRequest struct {
	Goal, Team, Space, Agent string
	AgentRevision            int
	Agents                   []string
	AgentRevisions           []int
	Collaboration            *collaborationBrief
}

// Serialize retries of one kickoff. Returning the previous ID still requires project access.
func previousStart(ctx context.Context, tx pgx.Tx, actor, key string, in projectRequest) (id, hash string, err error) {
	parsed, err := uuid.Parse(key)
	if err != nil {
		return "", "", web.Fail(422, "任务提交标识无效")
	}
	body, err := json.Marshal(in)
	if err != nil {
		return "", "", err
	}
	hash = hex.EncodeToString(web.Hash(string(body)))
	if _, err = tx.Exec(ctx, "select pg_advisory_xact_lock(hashtextextended($1,0))", actor+"/"+parsed.String()); err != nil {
		return "", "", err
	}
	var matches, visible bool
	err = tx.QueryRow(ctx, `select project_id,request_hash=$3,exists(select from project_members where project_id=s.project_id and member_id=$1)
		from collaboration_starts s where actor=$1 and request_key=$2`, actor, key, hash).Scan(&id, &matches, &visible)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", hash, nil
	}
	if err == nil && (!matches || !visible) {
		err = web.Fail(409, "原任务或提交内容已变化")
	}
	return id, hash, err
}

func (b collaborationBrief) initialize(ctx context.Context, tx pgx.Tx, project, owner string) error {
	tag, err := tx.Exec(ctx, `update projects p set collaboration=true from spaces s
		where p.id=$1 and s.id=p.space_id and s.kind='team'`, project)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return web.Fail(422, "请在团队空间发起协作任务")
	}
	seen := map[string]bool{}
	for _, invite := range b.Members {
		email := strings.ToLower(strings.TrimSpace(invite.Email))
		if email == "" || seen[email] || (invite.Role != "contributor" && invite.Role != "reviewer") {
			return web.Fail(422, "请检查协作成员邮箱、重复成员和分工")
		}
		seen[email] = true
		var member string
		err := tx.QueryRow(ctx, `select id from members where email=$1 and enabled and kind='person' and departed_at is null for share`, email).Scan(&member)
		if errors.Is(err, pgx.ErrNoRows) {
			return web.Fail(422, "有协作成员不可用，请核对企业成员邮箱")
		}
		if err != nil {
			return err
		}
		if member == owner {
			return web.Fail(422, "发起人已在任务中")
		}
		review := invite.Role == "reviewer"
		if _, err = tx.Exec(ctx, "insert into project_memberships(project_id,member_id,can_review) values($1,$2,$3)", project, member, review); err != nil {
			return err
		}
		if err = database.Audit(ctx, tx, owner, "project.grant", project, map[string]any{"member": member, "review": review, "final": false}); err != nil {
			return err
		}
	}
	return nil
}

// List only tasks reachable through the caller's effective project membership,
// including explicit guests who cannot browse the owning team's workspace.
func (s Server) collaborationTasks(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	type task struct {
		ID            string `json:"id"`
		Title         string `json:"title"`
		Space         string `json:"space"`
		Stage         string `json:"stage"`
		Role          string `json:"role"`
		People        int    `json:"people"`
		Steps         int    `json:"steps"`
		SpaceID       string `json:"spaceId"`
		Questions     int    `json:"questions"`
		Receipts      int    `json:"receipts"`
		DispatchWaits int    `json:"dispatchWaits"`
		Overdue       int    `json:"overdue"`
	}
	rows, err := s.DB.Query(r.Context(), `select p.id,p.title,s.name,p.stage,me.role,people.total,nodes.total,s.id,
          questions.total,receipts.total,dispatch.total+(select count(*) from space_dispatch_queue q where q.run_id=active.id),questions.overdue+receipts.overdue
		from project_members access join projects p on p.id=access.project_id
		join spaces s on s.id=p.space_id and s.kind='team'
		join task_participants me on (me.project_id,me.member_id)=(p.id,access.member_id)
		cross join lateral (select count(*) total from task_participants where project_id=p.id) people
		cross join lateral (select count(*) total from nodes where project_id=p.id and plan_version=p.plan_version) nodes
		left join lateral (select r.id from runs r where (r.project_id,r.plan_version)=(p.id,p.plan_version)
              and r.status in ('running','blocked','paused','reconcile','queued') and not exists(select from change_batches cb where cb.run_id=r.id)
              order by r.created_at desc,r.id limit 1) active on true
        cross join lateral (select count(*) total,count(*) filter(where due_at<now()) overdue from task_step_questions q
              where (q.project_id,q.plan_version)=(p.id,p.plan_version) and q.answer is null and p.stage not in ('delivered','adopted','cancelled','failed')) questions
        cross join lateral (select count(*) total,count(*) filter(where a.due_at<now()) overdue from current_source_receipt_requests w
              left join task_step_assignments a on (a.project_id,a.plan_version,a.ordinal)=(p.id,p.plan_version,w.ordinal)
              where w.run_id=active.id) receipts
        cross join lateral (select count(*) total from current_step_dispatch_waits w where w.run_id=active.id) dispatch
        where access.member_id=$1 and ($2='' or p.space_id::text=$2) and (p.collaboration or people.total>1 or nodes.total>1)
		order by p.updated_at desc,p.id`, u.ID, r.URL.Query().Get("space"))
	if err != nil {
		return err
	}
	tasks, err := pgx.CollectRows(rows, pgx.RowToStructByPos[task])
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "no-store")
	return web.JSON(w, 200, tasks)
}

// Save the suggested draft and the mode change together. Existing messages,
// versions and participants stay in their space. No run or invitation is started.
func (s Server) upgradeConversation(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	var input struct {
		Expected    int
		Instruction string
		Draft       *struct {
			Brief          string
			Agents         []string
			AgentRevisions []int
			Dependencies   [][]int
		}
	}
	if err := web.Read(r, &input); err != nil {
		return err
	}
	ctx := r.Context()
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		p, err := lock(ctx, tx, r.PathValue("id"), u.ID)
		if err != nil {
			return err
		}
		if p.Owner != u.ID || p.SpaceKind != "team" {
			return web.Fail(403, "仅团队对话发起人可以升级协作")
		}
		var shared, allowed bool
		err = tx.QueryRow(ctx, `select collaboration,space_role(space_id,$2) in ('member','space_admin') and
    not exists(select from runs where project_id=$1 and status in ('queued','running','paused','blocked','reconcile'))
    from projects where id=$1`, p.ID, u.ID).Scan(&shared, &allowed)
		if err != nil || shared {
			return err
		}
		if !allowed || p.Stage != "brief" || input.Expected != p.Revision {
			return web.Fail(409, "对话正在执行或已变化，请刷新后核对")
		}
		if err = (collaborationBrief{}).initialize(ctx, tx, p.ID, u.ID); err != nil {
			return err
		}
		if text := strings.TrimSpace(input.Instruction); text != "" {
			if len(text) > 2048 {
				return web.Fail(422, "请缩短分工说明")
			}
			if err := Note(ctx, tx, p.ID, "user", text, u.ID); err != nil {
				return err
			}
		}
		if err = Note(ctx, tx, p.ID, "system", "已升级为多人协作。请在协作成员中核对邀请和职责，确认分工及费用后再启动。", u.ID); err != nil {
			return err
		}
		if draft := input.Draft; draft != nil {
			if len(draft.Agents) != len(draft.AgentRevisions) || len(draft.Agents) != len(draft.Dependencies) {
				return web.Fail(422, "请核对分工步骤、版本与依赖")
			}
			if err = SavePlan(ctx, tx, p.ID, u.ID, PlanInput{
				Expected: p.Revision, Brief: draft.Brief, Agents: draft.Agents,
				AgentRevisions: draft.AgentRevisions, Dependencies: draft.Dependencies,
			}); err != nil {
				return err
			}
		} else if err = Touch(ctx, tx, p.ID, p.Stage); err != nil {
			return err
		}
		return database.Audit(ctx, tx, u.ID, "project.collaboration", p.ID, map[string]any{"revision": p.Revision})
	})
	if err == nil {
		w.WriteHeader(http.StatusNoContent)
	}
	return err
}
