package spaces

import (
	"encoding/json"
	"errors"
	"net/http"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type routing struct {
	Expected int    `json:"expected"`
	Primary  string `json:"primary"`
	Fallback string `json:"fallback"`
	Limit    *int64 `json:"limit"`
}

func (in routing) valid() bool {
	return in.Expected > 0 && (in.Primary == "" || uuid.Validate(in.Primary) == nil) &&
		(in.Fallback == "" || in.Primary != "" && in.Primary != in.Fallback && uuid.Validate(in.Fallback) == nil) &&
		(in.Limit == nil || *in.Limit > 0 && *in.Limit <= 9007199254740991)
}

func (s Server) setRouting(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	id, err := readID(r.PathValue("id"))
	if err != nil {
		return err
	}
	var in routing
	if err = web.Read(r, &in); err != nil {
		return err
	}
	if !in.valid() {
		return web.Fail(422, "请检查主备模型和月度 Token 上限")
	}
	ctx := r.Context()
	err = database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		var previous routing
		err := tx.QueryRow(ctx, `select s.revision,coalesce(s.primary_model::text,''),coalesce(s.fallback_model::text,''),s.monthly_tokens
   from spaces s join space_members m on m.space_id=s.id join members a on a.id=m.member_id
   where s.id=$1 and a.id=$2 and s.kind='team' and s.archived_at is null and m.role='space_admin'
   and a.enabled and a.departed_at is null and a.kind='person' for no key update of s for share of m,a`, id, u.ID).
			Scan(&previous.Expected, &previous.Primary, &previous.Fallback, &previous.Limit)
		if errors.Is(err, pgx.ErrNoRows) {
			return web.Fail(403, "需要当前团队空间管理权限")
		}
		if err != nil {
			return err
		}
		if previous.Expected != in.Expected {
			return web.Fail(409, "配置已变化，请重新读取后核对主备和预算")
		}
		for _, model := range []string{in.Primary, in.Fallback} {
			if model == "" {
				continue
			}
			var valid bool
			if err = tx.QueryRow(ctx, "select exists(select from workspace_model_choices where id::text=$1)", model).Scan(&valid); err != nil {
				return err
			}
			if !valid {
				return web.Fail(422, "所选模型已不在企业可用范围内")
			}
		}
		_, err = tx.Exec(ctx, `update spaces set primary_model=nullif($2,'')::uuid,fallback_model=nullif($3,'')::uuid,monthly_tokens=$4,revision=revision+1 where id=$1`, id, in.Primary, in.Fallback, in.Limit)
		if err != nil {
			return err
		}
		return database.Audit(ctx, tx, u.ID, "space.routing", id, map[string]routing{"before": previous, "after": in})
	})
	if err == nil {
		w.WriteHeader(204)
	}
	return err
}

// All facts are scoped through the project space. The billing team alone
// would mix private conversations into team reports. Only return task links
// for current participants and never send requests, completions or credentials.
func (s Server) workbench(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	id, err := readID(r.PathValue("id"))
	if err != nil {
		return err
	}
	var data json.RawMessage
	err = s.DB.QueryRow(r.Context(), `with scope as materialized (
 select s.*,sm.role,sm.team_lead from spaces s join space_members sm on sm.space_id=s.id and sm.member_id=$2
 where s.id=$1 and s.kind='team' and space_role(s.id,$2) in ('member','space_admin')
 ), facts as (
 select f.*,p.id as project,r.status,r.created_at,r.finished_at,
 coalesce(mc.upstream_model,mr.name,'其他') model_name,coalesce(f.executed_agent,ar.name,'通用助手') agent_name
 from scope s join projects p on p.space_id=s.id join runs r on r.project_id=p.id
 join monitor_call_facts f on f.run_id=r.id
 left join model_catalog mc on mc.id=f.model_id left join model_resources mr on mr.id=f.model_id
 left join agents a on a.id=f.agent_id left join agent_revisions ar on ar.agent_id=a.id and ar.revision=a.published_revision
 where f.started_at>=date_trunc('day',now(),'Asia/Shanghai')-interval '29 days'
 ), calls as (
 select f.started_at as at,f.model_name as model,f.agent_name as agent, f.model_id as "modelId",f.agent_id as "agentId",
 f.success,f.failure,f.fallback,f.tokens_total as tokens,f.prompt_tokens as input,f.cached_tokens as cached,
 f.cost_micro_cny as cost,
 f.cached_tokens::numeric * (price.input_per_1m_micro_cny-price.cached_per_1m_micro_cny)/1000000 as savings,
 f.source_type as source, f.undisclosed, g.provider_status as "providerStatus",round(extract(epoch from f.ended_at-f.started_at)*1000) as ms,
 round(extract(epoch from g.first_chunk_at-coalesce(first_attempt.started_at,g.started_at))*1000) as ttft,
 round(extract(epoch from f.finished_at-f.created_at)*1000) as duration, f.status,
 f.run_id as run,case when pm.member_id is not null then f.project end as project
 from facts f left join project_members pm on pm.project_id=f.project and pm.member_id=$2
 left join model_gateway_attempts g on g.operation_key=f.gateway_operation
 left join model_gateway_charges charge on charge.operation_key=g.operation_key
 left join model_pricing price on price.id=charge.price_id
 left join lateral (select min(started_at) started_at from model_gateway_attempts earlier where earlier.run_id=g.run_id and earlier.turn=g.turn
 and earlier.agent_id is not distinct from g.agent_id and earlier.started_at<=g.started_at) first_attempt on g.fallback
 order by f.started_at desc
 ), signals as (
 -- Reviews are unique per version. A repeated delivery edition does not
 -- count the same acceptance twice. Charge applied changes to their own run.
 select coalesce(b.run_id,artifact_execution_run(a.id,v.version)) as run,n.agent_id as agent,v.created_at as at,
 case when exists(select from delivery_items i where (i.artifact_id,i.version)=(v.artifact_id,v.version))
 then 'signed' else 'reviewed' end as kind
 from scope s join projects p on p.space_id=s.id join artifacts a on a.project_id=p.id
 join reviews v on v.artifact_id=a.id
 left join change_batches b on (b.artifact_id,b.applied_version)=(v.artifact_id,v.version) and b.disposition='applied'
 left join effective_run_nodes n on (n.run_id,n.ordinal)=(coalesce(b.run_id,artifact_execution_run(a.id,v.version)),a.ordinal)
 where v.created_at>=date_trunc('day',now(),'Asia/Shanghai')-interval '29 days'
 union all
 select r.id,null,k.checked_at,case when k.hit then 'hit' else 'miss' end
 from scope s join projects p on p.space_id=s.id join runs r on r.project_id=p.id
 join workspace_knowledge_checks k on k.run_id=r.id
 where k.checked_at>=date_trunc('day',now(),'Asia/Shanghai')-interval '29 days'
 union all
 select r.id,null,d.created_at,'blocked'
 from scope s join projects p on p.space_id=s.id join runs r on r.project_id=p.id
 join dlp_egress_audit_logs d on d.run_id=r.id and d.outcome='blocked'
 where d.created_at>=date_trunc('day',now(),'Asia/Shanghai')-interval '29 days'
 )
 select jsonb_build_object('revision',s.revision,'role',s.role,'lead',s.team_lead,
 'primary',s.primary_model,'fallback',s.fallback_model,'limit',s.monthly_tokens,
 'spent',coalesce(month.spent,0),'held',coalesce(month.held,0),
 'models',array(select row_to_json(m) from workspace_model_choices m order by m.name),
 'members',array(select jsonb_build_object('id',m.id,'name',m.display_name,'role',sm.role,'lead',sm.team_lead)
 from space_members sm join members m on m.id=sm.member_id and m.enabled and m.departed_at is null
 where sm.space_id=s.id and sm.role<>'guest' order by sm.team_lead desc,m.display_name),
 'calls',array(select row_to_json(c) from calls c),
 'signals',array(select row_to_json(t) from (select run,agent,date_trunc('day',at,'Asia/Shanghai') as at,kind,count(*) total
 from signals group by 1,2,3,4) t),
 'queued',(select count(*) from space_dispatch_queue q where q.space_id=s.id),
 'active',(select count(*) from invocations i join runs r on r.id=i.run_id join projects p on p.id=r.project_id where p.space_id=s.id and i.status='submitted'),
 'pending',(select count(*) from task_question_responsibility q join projects p on p.id=q.project_id and p.plan_version=q.plan_version
 where p.space_id=s.id and q.answer is null and p.stage not in ('delivered','adopted','cancelled','failed')))
 from scope s left join workspace_month_tokens month on month.workspace_id=s.id`, id, u.ID).Scan(&data)
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "no-store")
	return web.JSON(w, 200, data)
}

func (s Server) usageSummary(w http.ResponseWriter, r *http.Request, u identity.Member) error {
	id, err := readID(r.PathValue("id"))
	if err != nil {
		return err
	}
	var data json.RawMessage
	err = s.DB.QueryRow(r.Context(), `select (select jsonb_build_object('requests',count(*),'tokens',coalesce(sum(f.tokens_total),0))
 from projects p join runs r on r.project_id=p.id join monitor_call_facts f on f.run_id=r.id
 where p.space_id=s.id and f.started_at>=date_trunc('day',now(),'Asia/Shanghai')-interval '6 days')
 from spaces s where s.id=$1 and s.kind='team' and space_role(s.id,$2) in ('member','space_admin')`, id, u.ID).Scan(&data)
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "no-store")
	return web.JSON(w, 200, data)
}
