package studio

import (
	"errors"
	"net/http"
	"strings"

	"alliance/internal/builder"
	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/resources"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Compile only the team's reviewed text. Never carry over the original
// conversation, sample files, tools, personal grants or gateway credentials.
func teamInstructions(spec Spec) (string, error) {
	if !validText(spec.Name, 120, false) || (strings.TrimSpace(spec.Instructions) == "" && len(spec.Steps) == 0) {
		return "", web.Fail(422, "请补齐名称和执行要求")
	}
	if len(spec.Capabilities) > 0 {
		return "", web.Fail(422, "分工 Agent 只执行文本步骤，请先移除其他能力，或选择共享对话助手")
	}
	sections := []string{}
	for _, text := range []string{spec.Purpose, strings.TrimSpace(strings.TrimPrefix(spec.Instructions, spec.Purpose))} {
		if strings.TrimSpace(text) != "" {
			sections = append(sections, text)
		}
	}
	if len(spec.Steps) > 0 {
		sections = append(sections, "执行步骤\n"+strings.Join(spec.Steps, "\n"))
	}
	if len(spec.Checks) > 0 {
		sections = append(sections, "交付前检查\n"+strings.Join(spec.Checks, "\n"))
	}
	return strings.Join(sections, "\n\n"), nil
}

func (s Server) offerAgent(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	var in struct {
		Expected, ResourceRevision int
		Resource                   string
	}
	if err := web.ReadLimited(w, r, &in, 2048); err != nil {
		return err
	}
	for _, id := range []string{r.PathValue("space"), r.PathValue("draft"), in.Resource} {
		if _, err := uuid.Parse(id); err != nil {
			return web.Fail(422, "请核对团队、草稿和模型")
		}
	}
	space := r.PathValue("space")
	ctx := r.Context()
	var id string
	status := http.StatusOK
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		d, err := getDraft(ctx, tx, r.PathValue("draft"), actor.ID, true)
		if err != nil {
			return err
		}
		if d.Revision != in.Expected {
			return web.Fail(409, "草稿已更新，请核对当前版本")
		}
		instructions, err := teamInstructions(d.Spec)
		if err != nil {
			return err
		}
		var source string
		err = tx.QueryRow(ctx, `select case when d.source_run is null then 'studio' else 'conversation' end
    from spaces s join space_members sm on sm.space_id=s.id and sm.member_id=$2 and sm.role in ('space_admin','member')
    join studio_drafts d on d.team_id=s.team_id and d.id=$3
    join model_resources m on m.team_id=s.team_id and m.id=$4 and m.enabled
    join model_revisions v on (v.resource_id,v.revision)=(m.id,$5) and v.operation='text' and not v.key_blocked
    where s.kind='team' and s.id=$1 and s.archived_at is null for share of s,sm,m,v`, space, actor.ID, d.ID, in.Resource, in.ResourceRevision).Scan(&source)
		if err != nil {
			return err
		}
		var same bool
		err = tx.QueryRow(ctx, `select t.agent_id,(a.resource_id,a.resource_revision) = ($3,$4)
    from team_agent_admissions t join agent_revisions a using(agent_id,revision)
    where (t.draft_id,t.draft_revision) = ($1,$2)`, d.ID, d.Revision, in.Resource, in.ResourceRevision).Scan(&id, &same)
		if err == nil {
			if !same {
				return web.Fail(409, "本版已绑定其他模型，请修改草稿后提交新版")
			}
			return nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		catalog := resources.Catalog{DB: s.DB, Vault: s.Vault}
		var rev int
		id, rev, err = catalog.SaveDraftTx(ctx, tx, actor.ID, resources.DraftConfig{Name: d.Spec.Name, Instructions: instructions, Resource: in.Resource, ResourceRevision: in.ResourceRevision})
		if err != nil {
			return err
		}
		build, err := builder.Capture(ctx, tx, id, rev)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `insert into team_agent_admissions(agent_id,revision,space_id,draft_id,draft_revision,requester,source,build_digest)
   values($1,$2,$3,$4,$5,$6,$7,$8)`, id, rev, space, d.ID, d.Revision, actor.ID, source, build.Digest)
		if err != nil {
			return err
		}
		status = http.StatusCreated
		return database.Audit(ctx, tx, actor.ID, "team_agent.request", id, map[string]any{"space": space, "draftRevision": d.Revision})
	})
	if err != nil {
		return err
	}
	return web.JSON(w, status, map[string]string{"agent": id})
}
