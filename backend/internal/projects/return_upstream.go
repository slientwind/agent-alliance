package projects

import (
	"fmt"
	"net/http"
	"strings"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type upstreamReturn struct {
	Expected, Version, Step, AuthorizeCalls int
	Run, Assignee, Instruction              string
}

// A return authorizes exactly one input branch plus the current summary.
// Reuse the branch snapshot and receipt machinery, but charge the reviewer
// who actually authorized this batch. Do not impersonate the project owner.
func (s Server) returnUpstream(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	var in upstreamReturn
	if err := web.ReadLimited(w, r, &in, 18000); err != nil {
		return err
	}
	in.Instruction = strings.TrimSpace(in.Instruction)
	key := r.Header.Get("Idempotency-Key")
	artifact := r.PathValue("artifact")
	for _, id := range []string{artifact, in.Run, in.Assignee} {
		if _, err := uuid.Parse(id); err != nil {
			return web.Fail(422, "请核对成果、运行与补件人")
		}
	}
	if in.Step < 1 || in.Version < 1 || in.AuthorizeCalls != 2 || web.Blank(in.Instruction) || len([]rune(in.Instruction)) > 4000 || key == "" || len(key) > 160 {
		return web.Fail(422, "请填写 1 至 4000 字的修改意见并核对两步调用授权")
	}
	ctx := r.Context()
	var next string
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		p, err := lock(ctx, tx, r.PathValue("id"), u.ID)
		if err != nil {
			return err
		}
		var allowed bool
		if err = tx.QueryRow(ctx, "select collaboration and content_review_allowed(id,$2) from projects where id=$1", p.ID, u.ID).Scan(&allowed); err != nil {
			return err
		}
		if p.SpaceKind != "team" || !allowed {
			return web.Fail(403, "请由当前内容审核人退回上游补件")
		}
		signature := web.Hash(fmt.Sprintf("%s/%s/%s/%d/%d/%d/%s/%q", p.ID, artifact, in.Run, in.Expected, in.Version, in.Step, in.Assignee, in.Instruction))
		requestKey := "return-upstream/" + key
		var same bool
		err = tx.QueryRow(ctx, "select id,request_hash=$3 from runs where actor=$1 and request_key=$2", u.ID, requestKey, signature).Scan(&next, &same)
		if err == nil {
			if !same {
				return web.Fail(409, "提交标识已用于另一项退回")
			}
			return nil
		}
		if err != pgx.ErrNoRows {
			return err
		}
		if p.Stage != "review" || p.Revision != in.Expected {
			return web.Fail(409, "审核状态已变化，请刷新后核对")
		}
		source := branchSource{project: p.ID, plan: p.PlanVersion, returnStep: in.Step}
		var target int
		var name string
		err = tx.QueryRow(ctx, `select r.status,r.control_revision,t.name,a.ordinal,m.display_name
   from runs r join teams t on t.id=r.charge_team
   join run_candidate_artifacts a on a.run_id=r.id
   join members m on m.id=task_step_responsible(r.project_id,r.plan_version,$4) and m.enabled and m.kind='person'
   where r.id=$1 and r.project_id=$2 and r.plan_version=$3 and r.status='completed'
   and r.app_id is null and r.service_id is null and r.delegated_by is null
   and a.id=$5 and a.current_version=$6 and m.id=$7
   and exists(select from node_edges e where (e.project_id,e.plan_version,e.ordinal,e.depends_on)=($2,$3,a.ordinal,$4))
   and not exists(select from feedback f where f.artifact_id=a.id and f.state in ('required','investigate','verification'))
   and not exists(select from plan_tool_choices where (project_id,plan_version)=($2,$3))
   and not exists(select from plan_delivery_contracts where (project_id,plan_version)=($2,$3))
   and not exists(select from plan_workflow_templates where (project_id,plan_version)=($2,$3))
   and not exists(select from effective_run_nodes n join agent_revisions ar on (ar.agent_id,ar.revision)=(n.agent_id,n.agent_revision)
    where n.run_id=r.id and (n.lookup_phase<>'' or ar.tool is not null or ar.card is not null or ar.resource_id is null
    or agent_output_operation(ar)<>'text' or agent_uses_picture(ar) or (n.ordinal in ($4,a.ordinal) and
      (not project_agent_admissible($2,n.agent_id,n.agent_revision,$8) or not agent_verified(n.agent_id,n.agent_revision)))))
   for update of r`, in.Run, p.ID, p.PlanVersion, in.Step, artifact, in.Version, in.Assignee, u.ID).Scan(&source.state, &source.control, &source.team, &target, &name)
		if err == pgx.ErrNoRows {
			return web.Fail(409, "请核对当前成果、待处理意见、补件人和文本步骤权限")
		}
		if err != nil {
			return err
		}
		preview, err := buildRuleBranchPreview(ctx, tx, in.Run, u.ID, source)
		if err != nil {
			return err
		}
		if preview.Calls != 2 || preview.SkipUnavailablePreferences {
			return web.Fail(409, "本次影响超过两步或执行依据已变化，请重新核对")
		}
		for _, s := range preview.Steps {
			if s.Artifact == nil || s.Version == nil || (s.Mode == "rebuild") != (s.Step == in.Step || s.Step == target) {
				return web.Fail(409, "分支范围已变化，请重新核对")
			}
			if s.Mode == "rebuild" {
				if err = requireCurrentArtifactInputs(ctx, tx, *s.Artifact, *s.Version); err != nil {
					return err
				}
			}
		}
		for _, rule := range preview.Rules {
			if rule.Previous != rule.Replacement {
				return web.Fail(409, "请先处理规则变更")
			}
		}
		feedback, err := createFeedback(ctx, tx, p, artifact, u.ID, in.Version, true, "change", "", in.Instruction)
		if err != nil {
			return err
		}
		next, err = startBranch(ctx, tx, in.Run, u.ID, requestKey, signature, source, preview)
		if err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `update runs set status='running',await_lookup_receipt=true,step_source_receipt=true,
   bounded_upstream_context=true,step_dispatch_wait=true where id=$1`, next); err != nil {
			return err
		}
		if _, err = tx.Exec(ctx, `with request as (
     insert into calculation_requests(run_id,ordinal,kind,reason,request_revision)
     values($1,$2,'lookup',$3,nextval('source_receipt_request_no')) returning *)
   insert into review_branch_receipts(run_id,ordinal,feedback_id,request_revision)
   select run_id,ordinal,$4,request_revision from request`, next, in.Step, in.Instruction, feedback); err != nil {
			return err
		}
		if err = Touch(ctx, tx, p.ID, "running"); err != nil {
			return err
		}
		if err = Note(ctx, tx, p.ID, "system", fmt.Sprintf("已退回 v%d。@%s 请为第 %d 步重传原件。补件后重算第 %d、%d 步，生成汇总 v%d。其他步骤沿用原成果。", in.Version, name, in.Step, in.Step, target, in.Version+1), u.ID); err != nil {
			return err
		}
		return database.Audit(ctx, tx, u.ID, "review.return_upstream", next, map[string]any{"source": in.Run, "step": in.Step, "feedback": feedback, "assignee": in.Assignee, "authorizedCalls": 2})
	})
	if err != nil {
		return err
	}
	return web.JSON(w, 202, map[string]string{"run": next})
}
