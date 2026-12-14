package projects

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/planassets"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Inline edits retain the same business step positions and input scope.
// Plans with expanded lookup nodes, conditional branches or outstanding
// questions need an explicit mapping, so they stay in the full editor.
type draftEdit struct {
	Expected, PlanVersion int
	Agents                []string
	AgentRevisions        []int
	Dependencies          [][]int
	Options               planassets.Settings
	Assignment            *struct {
		Step            int
		Assignee        string
		Due             *time.Time
		ContentReviewer *string
	}
}

func (s Server) editDraft(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	var in draftEdit
	if err := web.ReadLimited(w, r, &in, 16000); err != nil {
		return err
	}
	ctx := r.Context()
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		p, err := lock(ctx, tx, r.PathValue("id"), u.ID)
		if err != nil {
			return err
		}
		if p.Owner != u.ID || p.SpaceKind != "team" {
			return web.Fail(403, "仅团队任务发起人可以微调分工")
		}
		if p.Stage != "plan" || p.PlanVersion != in.PlanVersion || p.Revision != in.Expected {
			return web.Fail(409, "分工草案已变化，请刷新后核对")
		}
		if err = in.Options.Validate(); err != nil {
			return err
		}
		if len(in.Agents) == 0 || len(in.Agents) > 12 || len(in.Agents) != len(in.AgentRevisions) || len(in.Dependencies) != len(in.Agents) {
			return web.Fail(422, "请核对执行步骤、版本与依赖")
		}
		for i, id := range in.Agents {
			if _, err := uuid.Parse(id); err != nil || in.AgentRevisions[i] < 1 {
				return web.Fail(422, "请选择有效的已发布 Agent")
			}
		}
		plan := PlanInput{Expected: p.Revision, Agents: in.Agents, AgentRevisions: in.AgentRevisions, Dependencies: in.Dependencies, options: &in.Options}
		err = tx.QueryRow(ctx, `select b.brief,
    coalesce((select jsonb_agg(jsonb_build_object('id',source_id,'version',source_version) order by picture_order,source_id)
       from plan_sources where (project_id,plan_version)=($1,$2)),'[]'),
    coalesce((select jsonb_agg(jsonb_build_object('id',preference_id,'revision',revision))
       from plan_bound_preferences where (project_id,plan_version)=($1,$2)),'[]')
  from projects p join plans b on (b.project_id,b.version)=(p.id,p.plan_version)
  where p.id=$1 and p.collaboration and p.plan_version=$2 and b.confirmed_by is null
    and (select count(*) from nodes where (project_id,plan_version)=($1,$2))=$3
    and not exists(select from nodes n join agent_revisions a on (a.agent_id,a.revision)=(n.agent_id,n.agent_revision)
       where (n.project_id,n.plan_version)=($1,$2) and (n.lookup_phase<>'' or a.resource_id is null
          or a.tool is not null or a.card is not null or agent_output_operation(a)<>'text' or agent_uses_picture(a)))
    and not exists(select from plan_workflow_templates where (project_id,plan_version)=($1,$2))
    and not exists(select from plan_delivery_contracts where (project_id,plan_version)=($1,$2))
    and not exists(select from plan_tool_choices where (project_id,plan_version)=($1,$2))
    and not exists(select from plan_sources where (project_id,plan_version)=($1,$2) and receipt_step is not null)
    and not exists(select from task_step_questions where (project_id,plan_version)=($1,$2) and answer is null)`, p.ID, p.PlanVersion, len(in.Agents)).Scan(&plan.Brief, &plan.Sources, &plan.Preferences)
		if err == pgx.ErrNoRows {
			return web.Fail(409, "请先处理当前步骤询问，或在方案编辑器中核对复杂分工")
		}
		if err != nil {
			return err
		}
		if err = SavePlan(ctx, tx, p.ID, u.ID, plan); err != nil {
			return err
		}
		// Only retain an older or shared pin in its original position. New
		// choices must be current local text models from this team.
		var valid bool
		err = tx.QueryRow(ctx, `select not exists(
 select from nodes n join projects p on p.id=n.project_id join agents g on g.id=n.agent_id
 join agent_revisions a on (a.agent_id,a.revision)=(n.agent_id,n.agent_revision)
 join nodes old on (old.project_id,old.plan_version,old.ordinal)=(p.id,$2,n.ordinal)
 where n.project_id=$1 and n.plan_version=$2+1 and
 (n.agent_id,n.agent_revision)<>(old.agent_id,old.agent_revision) and
 (g.team_id is distinct from p.team_id or g.published_revision is distinct from n.agent_revision
  or a.resource_id is null or a.tool is not null or a.card is not null
  or agent_output_operation(a)<>'text' or agent_uses_picture(a)))`, p.ID, p.PlanVersion).Scan(&valid)
		if err != nil {
			return err
		}
		if !valid {
			return web.Fail(422, "请使用本团队当前已发布的文本 Agent")
		}
		p.PlanVersion++
		_, err = tx.Exec(ctx, `insert into task_step_assignments(project_id,plan_version,ordinal,member_id,due_at)
   select project_id,$2,ordinal,member_id,due_at from task_step_assignments where project_id=$1 and plan_version=$2-1`, p.ID, p.PlanVersion)
		if err != nil {
			return err
		}
		summary := in.Options.Summary()
		if a := in.Assignment; a != nil {
			if a.Step < 1 || a.Step > len(in.Agents) {
				return web.Fail(422, "步骤不存在")
			}
			if _, err := uuid.Parse(a.Assignee); err != nil {
				return web.Fail(422, "请核对补件人")
			}
			var name string
			err = tx.QueryRow(ctx, `select m.display_name from task_participants t join members m on m.id=t.member_id
    where t.project_id=$1 and t.member_id=$2 and m.enabled and m.kind='person' and m.departed_at is null for share of m`, p.ID, a.Assignee).Scan(&name)
			if err == pgx.ErrNoRows {
				return web.Fail(422, "请选择任务成员作为补件人")
			}
			if err != nil {
				return err
			}
			summary += fmt.Sprintf("，第 %d 步补件人 %s", a.Step, name)
			if a.ContentReviewer != nil {
				reviewer, err := changeDraftReviewer(ctx, tx, p, *a.ContentReviewer)
				if err != nil {
					return err
				}
				summary += "，内容审核 " + reviewer
			}
			if err = saveAssignment(ctx, tx, p.ID, p.PlanVersion, a.Step, a.Assignee, a.Due); err != nil {
				return err
			}
		}
		if err = Note(ctx, tx, p.ID, "system", fmt.Sprintf("已更新分工方案 v%d · %s。请核对分工与调用费用后启动。", p.PlanVersion, summary), u.ID); err != nil {
			return err
		}
		return database.Audit(ctx, tx, u.ID, "project.draft.edit", p.ID, map[string]any{"version": p.PlanVersion, "assets": in.Options.Assets, "scenario": in.Options.Scenario, "assignment": in.Assignment})
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func saveAssignment(ctx context.Context, tx pgx.Tx, project string, version, step int, member string, due *time.Time) error {
	_, err := tx.Exec(ctx, `insert into task_step_assignments(project_id,plan_version,ordinal,member_id,due_at) values($1,$2,$3,$4,$5)
       on conflict(project_id,plan_version,ordinal) do update set member_id=excluded.member_id,due_at=excluded.due_at`, project, version, step, member, due)
	return err
}

// Full-editor revisions also retain the selected capabilities. Do not send
// their context to a remote executor, a file generator, or a lookup substep.
func pinPlanAssets(ctx context.Context, tx pgx.Tx, project string, version int, settings *planassets.Settings) error {
	if settings == nil {
		if version == 1 {
			return nil
		}
		settings = &planassets.Settings{}
		err := tx.QueryRow(ctx, "select scenario,assets from collaboration_plan_assets where project_id=$1 and plan_version=$2", project, version-1).Scan(&settings.Scenario, &settings.Assets)
		if err == pgx.ErrNoRows {
			return nil
		}
		if err != nil {
			return err
		}
	}
	if len(settings.Assets) == 0 && settings.Scenario == "通用协作" {
		return nil
	}
	tag, err := tx.Exec(ctx, `insert into collaboration_plan_assets(project_id,plan_version,scenario,assets)
 select $1,$2,$3,$4 where not exists(
   select from nodes n join agent_revisions a on (a.agent_id,a.revision)=(n.agent_id,n.agent_revision)
   where (n.project_id,n.plan_version)=($1,$2) and (n.lookup_phase<>'' or a.resource_id is null or a.tool is not null or a.card is not null
      or agent_output_operation(a)<>'text' or agent_uses_picture(a)))
 and not exists(select from plan_tool_choices where (project_id,plan_version)=($1,$2))`, project, version, settings.Scenario, append([]string{}, settings.Assets...))
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return web.Fail(422, "场景和挂载能力适用于普通文本步骤。请先在微调分工中选择通用协作并取消挂载。")
	}
	return nil
}
