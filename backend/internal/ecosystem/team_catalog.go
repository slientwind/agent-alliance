package ecosystem

import (
	"context"
	_ "embed"
	"encoding/json"
	"net/http"
	"slices"
	"strings"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// Public metadata only, derived from design-lab/workbench/sources.js.
// No package, endpoint permission, or executable code is imported.
//
//go:embed discovery.json
var discoveryMetadata []byte

type teamCandidate struct {
	ID          string `json:"id"`
	Kind        string `json:"kind"`
	Name        string `json:"name"`
	Source      string `json:"source"`
	Version     string `json:"version"`
	Homepage    string `json:"homepage"`
	License     string `json:"license"`
	Description string `json:"description"`
	Ref         string `json:"ref"`
	Digest      string `json:"digest"`
	Bundled     bool   `json:"bundled"`
	Blocked     bool   `json:"blocked"`
}

func bundledCandidates() ([]teamCandidate, error) {
	var items []teamCandidate
	if err := json.Unmarshal(discoveryMetadata, &items); err != nil {
		return nil, err
	}
	for i, item := range items {
		data, err := json.Marshal(item)
		if err != nil {
			return nil, err
		}
		items[i].Digest = snapshotDigest(data)
		items[i].Bundled = true
	}
	return items, nil
}

func candidates(ctx context.Context, tx pgx.Tx, kind string) ([]teamCandidate, error) {
	rows, err := tx.Query(ctx, `select c.id,c.kind,c.name,s.name,c.upstream_version,coalesce(c.homepage,''),
 coalesce(r.report->>'license','许可待核对'),c.description,c.upstream_digest,ecosystem_review_digest(c.id),false,
 r.status='blocked' or exists(select from enterprise_approved_packages p where p.catalog_id=c.id and p.revoked_at is not null)
 from ecosystem_catalog c join ecosystem_sources s on s.id=c.source_id and s.kind<>'private_git'
 join ecosystem_candidate_reviews r on r.catalog_id=c.id
 where c.kind=$1 order by c.discovered_at desc,c.id limit 200 for share of c,s,r`, kind)
	if err != nil {
		return nil, err
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[teamCandidate])
	if err != nil {
		return nil, err
	}
	bundled, err := bundledCandidates()
	if err != nil {
		return nil, err
	}
	for _, item := range bundled {
		if item.Kind == kind {
			list = append(list, item)
		}
	}
	return list, nil
}

func lockCatalogRole(ctx context.Context, tx pgx.Tx, space, actor string) (string, error) {
	if _, err := uuid.Parse(space); err != nil {
		return "", web.Fail(404, "找不到团队")
	}
	var role string
	err := tx.QueryRow(ctx, `select m.role from spaces s join space_members m on m.space_id=s.id
 join members u on u.id=m.member_id and u.enabled join team_members t on (t.team_id,t.member_id)=(s.team_id,m.member_id)
 where s.id=$1 and s.kind='team' and s.archived_at is null and m.member_id=$2 for share of s,m,u,t`, space, actor).Scan(&role)
	return role, err
}

func (s Server) teamCatalog(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	ctx := r.Context()
	space, kind := r.PathValue("space"), r.PathValue("kind")
	if !slices.Contains([]string{"agent", "skill", "mcp"}, kind) {
		return web.Fail(404, "未知目录")
	}
	var list []teamCandidate
	var records json.RawMessage
	var role string
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		var err error
		role, err = lockCatalogRole(ctx, tx, space, actor.ID)
		if err != nil {
			return err
		}
		list, err = candidates(ctx, tx, kind)
		if err != nil {
			return err
		}
		return tx.QueryRow(ctx, `select to_jsonb(array(select jsonb_build_object('item',x.snapshot,'id',x.id,
    'state',case when x.state='approved' and p.id is null then 'revoked' else x.state end,
    'verified',p.id is not null,'reason',x.reason,'requester',m.display_name)
    from team_catalog_requests x join members m on m.id=x.requester
    left join enterprise_approved_packages p on p.catalog_id=x.catalog_id and p.revoked_at is null
       and p.review_digest=x.digest and ecosystem_review_digest(x.catalog_id)=x.digest
       and (x.package_id is null or x.package_id=p.id)
    where x.space_id=$1 and x.kind=$2 order by x.requested_at desc,x.id))`, space, kind).Scan(&records)
	})
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "private, no-store")
	return web.JSON(w, 200, map[string]any{"items": list, "records": records, "role": role, "canSync": actor.Role == "admin"})
}

func (s Server) teamRequest(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	var in struct{ ID, Digest string }
	if err := web.ReadLimited(w, r, &in, 1024); err != nil {
		return err
	}
	space, kind := r.PathValue("space"), r.PathValue("kind")
	var id string
	status := 200
	ctx := r.Context()
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		role, err := lockCatalogRole(ctx, tx, space, actor.ID)
		if err != nil {
			return err
		}
		if role == "guest" {
			return web.Fail(403, "请由团队成员申请")
		}
		items, err := candidates(ctx, tx, kind)
		if err != nil {
			return err
		}
		i := slices.IndexFunc(items, func(c teamCandidate) bool { return c.ID == in.ID && c.Digest == in.Digest })
		if i < 0 || items[i].Blocked {
			return web.Fail(409, "候选版本已变化或被阻断，请刷新")
		}
		item := items[i]
		var catalog *string
		if !item.Bundled {
			catalog = &item.ID
		}
		err = tx.QueryRow(ctx, `insert into team_catalog_requests(space_id,kind,source_key,version,digest,snapshot,catalog_id,requester)
    values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing returning id`, space, kind, item.ID, item.Version, item.Digest, item, catalog, actor.ID).Scan(&id)
		if err == pgx.ErrNoRows {
			return tx.QueryRow(ctx, `select id from team_catalog_requests where (space_id,kind,source_key,version,digest)=($1,$2,$3,$4,$5)`, space, kind, item.ID, item.Version, item.Digest).Scan(&id)
		}
		if err != nil {
			return err
		}
		status = 201
		return database.Audit(ctx, tx, actor.ID, "team_catalog.request", id, map[string]string{"space": space, "digest": item.Digest})
	})
	if err != nil {
		return err
	}
	return web.JSON(w, status, map[string]string{"id": id})
}

func (s Server) teamDecision(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	var in struct {
		Digest, Action, Reason string
		Confirmed              bool
	}
	if err := web.ReadLimited(w, r, &in, 4096); err != nil {
		return err
	}
	space, id, kind := r.PathValue("space"), r.PathValue("id"), r.PathValue("kind")
	if _, err := uuid.Parse(id); err != nil {
		return web.Fail(404, "找不到申请")
	}
	ctx := r.Context()
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		role, err := lockCatalogRole(ctx, tx, space, actor.ID)
		if err != nil {
			return err
		}
		if role != "space_admin" {
			return web.Fail(403, "请由团队空间管理员核对")
		}
		if in.Action == "approved" {
			if !in.Confirmed || in.Reason != "" {
				return web.Fail(422, "请核对来源、许可与团队适用范围")
			}
		} else if in.Action != "returned" || strings.TrimSpace(in.Reason) == "" || len([]rune(in.Reason)) > 500 {
			return web.Fail(422, "请填写 500 字以内的退回原因")
		}
		var state, decider, reason string
		err = tx.QueryRow(ctx, `select state,coalesce(decider::text,''),reason from team_catalog_requests
   where (id,space_id,kind,digest)=($1,$2,$3,$4) for update`, id, space, kind, in.Digest).Scan(&state, &decider, &reason)
		if err != nil {
			return err
		}
		if state != "pending" {
			if state == in.Action && decider == actor.ID && reason == in.Reason {
				return nil
			}
			return web.Fail(409, "申请已处理")
		}
		var pkg *string
		if in.Action == "approved" {
			var key string
			err = tx.QueryRow(ctx, `select p.id from team_catalog_requests x
     join enterprise_approved_packages p on p.catalog_id=x.catalog_id and p.revoked_at is null
     join ecosystem_catalog c on c.id=p.catalog_id join ecosystem_candidate_reviews r on r.catalog_id=c.id
     where x.id=$1 and r.status<>'blocked' and x.digest=p.review_digest and x.digest=ecosystem_review_digest(c.id)
     for share of p,c,r`, id).Scan(&key)
			if err == pgx.ErrNoRows {
				return web.Fail(409, "当前版本尚无有效的企业核验包")
			}
			if err != nil {
				return err
			}
			pkg = &key
		}
		_, err = tx.Exec(ctx, `update team_catalog_requests set state=$2,decider=$3,decided_at=clock_timestamp(),reason=$4,package_id=$5 where id=$1`, id, in.Action, actor.ID, in.Reason, pkg)
		if err != nil {
			return err
		}
		return database.Audit(ctx, tx, actor.ID, "team_catalog."+in.Action, id, map[string]any{"space": space, "digest": in.Digest, "confirmed": in.Confirmed})
	})
	if err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}

func (s Server) manualStatus(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	id := r.PathValue("id")
	if _, err := uuid.Parse(id); err != nil {
		return web.Fail(404, "找不到扫描任务")
	}
	var status string
	err := s.DB.QueryRow(r.Context(), `select coalesce(x.status,case when not s.enabled or s.revision<>q.source_revision then 'skipped' else 'pending' end)
   from ecosystem_scan_requests q join ecosystem_sources s on s.id=q.source_id
   left join ecosystem_scans x on x.workflow_key='ecosystem/manual/'||q.id::text and x.source_id=s.id
   where q.id=$1 and q.actor=$2`, id, actor.ID).Scan(&status)
	if err != nil {
		return err
	}
	return web.JSON(w, 200, map[string]string{"status": status})
}
