package projects

import (
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

const stepQuestionsSQL = `coalesce((select jsonb_agg(jsonb_build_object(
 'id',q.id,'step',q.ordinal,'planVersion',q.plan_version,'asker',a.display_name,'assignee',q.responsible,
 'name',m.display_name,'question',q.question,'due',q.due_at,'asked',q.asked_at,'answer',q.answer,
 'answeredBy',b.display_name,'answered',q.answered_at,'askedBy',q.asked_by,'replyRead',original.reply_read_at is not null) order by q.asked_at,q.id)
 from task_question_responsibility q join task_step_questions original on original.id=q.id join members a on a.id=q.asked_by join members m on m.id=q.responsible
 left join members b on b.id=q.answered_by where q.project_id=p.id),'[]'::jsonb)`

type stepEdit struct {
	PlanVersion, Step, Expected int
	Assignee, Question, Answer  string
	Due                         *time.Time
	ContentReviewer             *string
}

func (s Server) stepAction(action string) identity.Action {
	return func(w http.ResponseWriter, r *http.Request, u identity.Member) error {
		return s.editStep(w, r, u, action)
	}
}
func (s Server) editStep(w http.ResponseWriter, r *http.Request, u identity.Member, action string) error {
	var in stepEdit
	if err := web.ReadLimited(w, r, &in, 16000); err != nil {
		return err
	}
	in.Question = strings.TrimSpace(in.Question)
	in.Answer = strings.TrimSpace(in.Answer)
	ctx := r.Context()
	if in.ContentReviewer != nil && action != "assign" {
		return web.Fail(422, "请单独提交分工调整")
	}
	if action != "answer" {
		if _, err := uuid.Parse(in.Assignee); err != nil {
			return web.Fail(422, "请选择有效的任务成员")
		}
	}
	var id string
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		p, err := lock(ctx, tx, r.PathValue("id"), u.ID)
		if err != nil {
			return err
		}
		if p.SpaceKind != "team" {
			return web.Fail(403, "步骤协作仅适用于团队任务")
		}
		active := p.Stage != "delivered" && p.Stage != "adopted" && p.Stage != "failed" && p.Stage != "cancelled"
		var activity string
		if action == "answer" {
			id = r.PathValue("question")
			if _, err := uuid.Parse(id); err != nil {
				return web.Fail(422, "请指定有效的步骤询问")
			}
			var assigned string
			var old, by *string
			err = tx.QueryRow(ctx, `select responsible,answer,answered_by::text,ordinal,plan_version from task_question_responsibility
    where project_id=$1 and id=$2`, p.ID, id).Scan(&assigned, &old, &by, &in.Step, &in.PlanVersion)
			if err != nil {
				return err
			}
			if old != nil && by != nil && *by == u.ID && *old == in.Answer {
				return nil
			}
			if assigned != u.ID {
				return web.Fail(403, "仅当前负责人可以答复")
			}
			if old != nil || !active || in.PlanVersion != p.PlanVersion {
				return web.Fail(409, "询问已办理或任务已结束")
			}
			if in.Answer == "" || utf8.RuneCountInString(in.Answer) > 2000 {
				return web.Fail(422, "请填写 1 到 2000 字的答复")
			}
			activity = "答复了步骤询问"
			_, err = tx.Exec(ctx, "update task_step_questions set answer=$2,answered_by=$3,answered_at=now() where id=$1", id, in.Answer, u.ID)
			if err != nil {
				return err
			}
		} else {
			if action == "ask" {
				parsed, err := uuid.Parse(r.Header.Get("Idempotency-Key"))
				if err != nil {
					return web.Fail(422, "缺少有效的询问编号")
				}
				id = parsed.String()
				var same bool
				err = tx.QueryRow(ctx, `select project_id=$2 and plan_version=$3 and ordinal=$4 and asked_by=$5 and assigned_to=$6
     and question=$7 and due_at is not distinct from $8::timestamptz from task_step_questions where id=$1`,
					id, p.ID, in.PlanVersion, in.Step, u.ID, in.Assignee, in.Question, in.Due).Scan(&same)
				if err == nil {
					if same {
						return nil
					}
					return web.Fail(409, "询问编号已用于其他内容")
				}
				if !errors.Is(err, pgx.ErrNoRows) {
					return err
				}
			}
			if !active || in.PlanVersion != p.PlanVersion {
				return web.Fail(409, "方案或任务已更新，请刷新后再操作")
			}
			var name string
			var valid bool
			err = tx.QueryRow(ctx, `select exists(select from nodes where (project_id,plan_version,ordinal)=($1,$2,$3))
      , coalesce((select m.display_name from task_participants pm join members m on m.id=pm.member_id
     where pm.project_id=$1 and pm.member_id=$4 and m.enabled and m.kind='person'),'')`, p.ID, in.PlanVersion, in.Step, in.Assignee).Scan(&valid, &name)
			if err != nil {
				return err
			}
			if !valid || name == "" {
				return web.Fail(422, "请选择本方案的步骤及仍有任务权限的成员")
			}
			if action == "assign" {
				if p.Owner != u.ID {
					return web.Fail(403, "仅发起人可以调整步骤分工")
				}
				if in.Expected != p.Revision {
					return web.Fail(409, "分工已更新，请刷新后重试")
				}
				activity = "将步骤协调人设为 " + name
				if in.ContentReviewer != nil {
					reviewer, err := changeDraftReviewer(ctx, tx, p, *in.ContentReviewer)
					if err != nil {
						return err
					}
					activity = "已确认分工，补件人 " + name + "，内容审核 " + reviewer
				}
				_, err = tx.Exec(ctx, `insert into task_step_assignments(project_id,plan_version,ordinal,member_id,due_at) values($1,$2,$3,$4,$5)
       on conflict(project_id,plan_version,ordinal) do update set member_id=excluded.member_id,due_at=excluded.due_at`, p.ID, in.PlanVersion, in.Step, in.Assignee, in.Due)
			} else {
				if in.Question == "" || utf8.RuneCountInString(in.Question) > 1000 || in.Assignee == u.ID {
					return web.Fail(422, "请指定同事并填写 1 到 1000 字的问题")
				}
				activity = "请 " + name + " 答复步骤询问"
				var created bool
				err = tx.QueryRow(ctx, `insert into task_step_questions(id,project_id,plan_version,ordinal,asked_by,assigned_to,question,due_at)
      values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(id) do nothing returning true`, id, p.ID, in.PlanVersion, in.Step, u.ID, in.Assignee, in.Question, in.Due).Scan(&created)
				if err == pgx.ErrNoRows {
					return web.Fail(409, "询问编号已用于其他内容")
				}
			}
			if err != nil {
				return err
			}
		}
		if err := Note(ctx, tx, p.ID, "system", fmt.Sprintf("方案 v%d · 第 %d 步 · %s %s", in.PlanVersion, in.Step, u.Name, activity), u.ID); err != nil {
			return err
		}
		if err := Touch(ctx, tx, p.ID, p.Stage); err != nil {
			return err
		}
		return database.Audit(ctx, tx, u.ID, "project.step."+action, p.ID, map[string]any{"question": id, "step": in.Step, "plan": in.PlanVersion})
	})
	if err != nil {
		return err
	}
	return web.JSON(w, 200, map[string]string{"id": id})
}

func (s Server) readStepReply(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	id, err := uuid.Parse(r.PathValue("question"))
	if err != nil {
		return web.Fail(422, "请指定有效的步骤询问")
	}
	err = database.WithTx(r.Context(), s.DB, func(tx pgx.Tx) error {
		p, err := lock(r.Context(), tx, r.PathValue("id"), u.ID)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(r.Context(), `update task_step_questions set reply_read_at=coalesce(reply_read_at,now())
            where project_id=$1 and id=$2 and asked_by=$3 and answer is not null`, p.ID, id.String(), u.ID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return web.Fail(404, "当前没有可确认的答复")
		}
		return nil
	})
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
