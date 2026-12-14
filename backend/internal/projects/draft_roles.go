package projects

import (
	"context"

	"alliance/internal/database"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// The project is already locked. A single-name command must not revoke a
// list of reviewers, replace a signer, or transfer unrelated step receipts.
func changeDraftReviewer(ctx context.Context, tx pgx.Tx, p Project, target string) (string, error) {
	id, err := uuid.Parse(target)
	if err != nil {
		return "", web.Fail(422, "请选择任务中的内容审核人")
	}
	target = id.String()
	var draft bool
	if err = tx.QueryRow(ctx, "select collaboration and stage='plan' from projects where id=$1", p.ID).Scan(&draft); err != nil {
		return "", err
	}
	if !draft {
		return "", web.Fail(409, "仅可在协作分工草案中调整内容审核人")
	}
	rows, err := tx.Query(ctx, `select pm.member_id,m.display_name,pm.role
 from task_participants pm join members m on m.id=pm.member_id
 join project_memberships g using(project_id,member_id)
 where pm.project_id=$1 and (pm.role='reviewer' or pm.member_id=$2)
 and m.enabled and m.kind='person' and m.departed_at is null and g.recovery_assignment is null
 order by pm.member_id for update of g for share of m`, p.ID, target)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	var name, previous string
	for rows.Next() {
		var member, display, role string
		if err = rows.Scan(&member, &display, &role); err != nil {
			return "", err
		}
		if member == target {
			name = display
		}
		if role == "reviewer" {
			if previous != "" {
				return "", web.Fail(409, "当前有多位内容审核人，请在成员与记录中逐一调整")
			}
			previous = member
		}
	}
	if err = rows.Err(); err != nil {
		return "", err
	}
	if name == "" || ((target == p.Owner || target == p.Reviewer) && p.Owner != p.Reviewer) {
		return "", web.Fail(422, "请指定有效的任务成员，终审交接请单独办理")
	}
	if previous == target || (previous == "" && target == p.Owner) {
		return name, nil
	}
	if previous != "" {
		if err = checkOpenFeedback(ctx, tx, p.ID, previous); err != nil {
			return "", err
		}
	}
	// The only contributor is the implicit supplier. A change in review
	// permissions must not re-route any other step to a different contributor.
	if _, err = tx.Exec(ctx, `insert into task_step_assignments(project_id,plan_version,ordinal,member_id)
 select project_id,plan_version,ordinal,task_step_responsible(project_id,plan_version,ordinal)
 from nodes where project_id=$1 and plan_version=$2 on conflict do nothing`, p.ID, p.PlanVersion); err != nil {
		return "", err
	}
	for _, member := range []string{previous, target} {
		if member == "" || member == p.Owner {
			continue
		}
		tag, err := tx.Exec(ctx, `update project_memberships set can_review=$3 where project_id=$1 and member_id=$2 and recovery_assignment is null`, p.ID, member, member == target)
		if err != nil {
			return "", err
		}
		if tag.RowsAffected() != 1 {
			return "", web.Fail(409, "审核职责已更新，请刷新后重试")
		}
		if err = database.Audit(ctx, tx, p.Owner, "project.grant", p.ID, map[string]any{"member": member, "review": member == target, "final": false, "plan": p.PlanVersion}); err != nil {
			return "", err
		}
	}
	return name, nil
}

func checkOpenFeedback(ctx context.Context, tx pgx.Tx, project, member string) error {
	var pending bool
	err := tx.QueryRow(ctx, "select exists(select from feedback f join artifacts a on a.id=f.artifact_id where a.project_id=$1 and f.reviewer=$2 and f.state in ('suggested','required','investigate','verification'))", project, member).Scan(&pending)
	if err != nil {
		return err
	}
	if pending {
		return web.Fail(409, "请先为未处理反馈转交审核职责")
	}
	return nil
}
