package bizconnectors

import (
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/jackc/pgx/v5"
)

func (s Server) viewLoans(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	space := r.PathValue("space")
	if !validID(space) {
		return web.Fail(404, "找不到业务空间")
	}
	var data json.RawMessage
	err := s.DB.QueryRow(r.Context(), `select coalesce(jsonb_agg(jsonb_build_object(
 'id',l.id,'project',l.project_id,'view',l.view_id,'name',v.view_name,'expiresAt',l.expires_at,
 'available',v.enabled and c.enabled and v.revision=l.view_revision and c.revision=l.connector_revision
  and coalesce(space_role(v.space_id,l.granted_by)='space_admin',false)) order by l.expires_at),'[]'::jsonb)
 from business_view_loans l join semantic_data_views v on v.id=l.view_id
 join business_connectors c on c.id=v.connector_id
 where v.space_id=$1 and space_role(v.space_id,$2)='space_admin'
 and l.revoked_at is null and l.expires_at>statement_timestamp()`, space, actor.ID).Scan(&data)
	if err != nil {
		return err
	}
	w.Header().Set("Cache-Control", "no-store")
	return web.JSON(w, http.StatusOK, data)
}

func (s Server) changeViewLoan(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	space, id := r.PathValue("space"), r.PathValue("loan")
	if !validID(space) || !validID(id) {
		return web.Fail(404, "找不到业务授权")
	}
	var in struct {
		Project           string    `json:"project"`
		View              string    `json:"view"`
		ViewRevision      int       `json:"viewRevision"`
		ConnectorRevision int       `json:"connectorRevision"`
		Expires           time.Time `json:"expiresAt"`
	}
	revoke := r.Method == http.MethodDelete
	if !revoke {
		if err := web.ReadLimited(w, r, &in, 4096); err != nil {
			return err
		}
		if !validID(in.Project) || !validID(in.View) || in.Expires.IsZero() {
			return web.Fail(422, "请核对目标项目、视图和截止时间")
		}
	}
	ctx := r.Context()
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		if err := requireSpaceAdmin(ctx, tx, space, actor.ID); err != nil {
			return err
		}
		if revoke {
			tag, err := tx.Exec(ctx, `update business_view_loans l set revoked_at=clock_timestamp() from semantic_data_views v
   where v.id=l.view_id and v.space_id=$1 and l.id=$2 and l.revoked_at is null`, space, id)
			if err != nil || tag.RowsAffected() == 0 {
				return err
			}
			return database.Audit(ctx, tx, actor.ID, "business.loan.revoke", id, map[string]any{"space": space})
		}
		// Serialize competing authorizations, including replacement of expired grants.
		var allowed bool
		if err := tx.QueryRow(ctx, `select $5::timestamptz>clock_timestamp() from semantic_data_views v
   join business_connectors c on c.id=v.connector_id join spaces src on src.id=v.space_id
   join projects p on p.id=$6 join spaces dest on dest.id=p.space_id
   where src.kind='team' and dest.kind='team' and src.id<>dest.id
    and (v.space_id,v.id,v.revision,c.revision)=($1,$2,$3,$4) and v.enabled and c.enabled
    and c.auth_mode='obo' and v.sensitivity in ('public','internal')
    and v.rls_column_mapping ?& array['employee_no','dept_id']
   for update of v for share of c,p`, space, in.View, in.ViewRevision, in.ConnectorRevision, in.Expires, in.Project).Scan(&allowed); err != nil {
			return err
		}
		if !allowed {
			return web.Fail(422, "请设置未来的截止时间")
		}
		if _, err := tx.Exec(ctx, `update business_view_loans set revoked_at=clock_timestamp()
   where project_id=$1 and view_id=$2 and revoked_at is null and expires_at<=clock_timestamp()`, in.Project, in.View); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `insert into business_view_loans(id,project_id,view_id,view_revision,connector_revision,granted_by,expires_at)
   values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing`, id, in.Project, in.View, in.ViewRevision, in.ConnectorRevision, actor.ID, in.Expires)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			var same bool
			if err := tx.QueryRow(ctx, `select exists(select from business_view_loans where
   (id,project_id,view_id,view_revision,connector_revision,granted_by,expires_at)=($1,$2,$3,$4,$5,$6,$7)
   and revoked_at is null)`, id, in.Project, in.View, in.ViewRevision, in.ConnectorRevision, actor.ID, in.Expires).Scan(&same); err != nil {
				return err
			}
			if !same {
				return web.Fail(409, "该授权已变化或存在，请刷新后核对")
			}
			return nil
		}
		return database.Audit(ctx, tx, actor.ID, "business.loan.grant", id, map[string]any{"space": space, "grant": in})
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return web.Fail(409, "请核对其他团队的项目编号、只读视图版本和员工行权限配置")
	}
	if err != nil {
		return err
	}
	w.WriteHeader(http.StatusNoContent)
	return nil
}
