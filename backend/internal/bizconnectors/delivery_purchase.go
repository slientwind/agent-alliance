package bizconnectors

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"alliance/internal/database"
	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

type purchaseSource struct {
	Artifact  string   `json:"artifact"`
	Version   int      `json:"version"`
	Name      string   `json:"name"`
	Suppliers []string `json:"suppliers"`
}
type purchasePolicy struct {
	ID                string `json:"id"`
	Label             string `json:"label"`
	System            string `json:"system"`
	Revision          int    `json:"revision"`
	ConnectorRevision int    `json:"connectorRevision"`
}
type purchaseView struct {
	Sources  []purchaseSource `json:"sources"`
	Policies []purchasePolicy `json:"policies"`
	Record   string           `json:"recordKey"`
	Card     *MutationCard    `json:"card,omitempty"`
	Key      string           `json:"key,omitempty"`
	Source   string           `json:"source,omitempty"`
}

var separator = regexp.MustCompile(`^:?-{3,}:?$`)

// Only the explicit supplier column of a well-formed signed Markdown table
// can supply the purchase. No values are inferred from prose or price order.
func signedSuppliers(body string) []string {
	cells := func(line string) []string {
		line = strings.TrimSpace(line)
		if len(line) < 3 || line[0] != '|' || line[len(line)-1] != '|' || strings.Contains(line, "\\|") {
			return nil
		}
		parts := strings.Split(line[1:len(line)-1], "|")
		for i := range parts {
			parts[i] = strings.TrimSpace(parts[i])
		}
		return parts
	}
	var header []string
	var result []string
	column := -1
	ready := false
	fenced := false
	for _, line := range strings.Split(body, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			fenced = !fenced
			header = nil
			column = -1
			continue
		}
		if fenced {
			continue
		}
		fields := cells(line)
		if column < 0 {
			i := slices.Index(fields, "供应商")
			if i >= 0 && len(fields) >= 2 && len(fields) <= 64 && !slices.Contains(fields[i+1:], "供应商") {
				header = fields
				column = i
				ready = false
			}
			continue
		}
		if len(fields) != len(header) {
			column = -1
			continue
		}
		if !ready {
			if slices.ContainsFunc(fields, func(v string) bool { return !separator.MatchString(v) }) {
				column = -1
				continue
			}
			ready = true
			continue
		}
		name := fields[column]
		if name == "供应商" || name == "合计" || name == "总计" || strings.ContainsAny(name, "<>[]*") || !validText(name, 120) || separator.MatchString(name) {
			continue
		}
		if !slices.Contains(result, name) {
			result = append(result, name)
		}
		if len(result) == 64 {
			break
		}
	}
	return result
}

func (s Server) purchaseStatus(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	w.Header().Set("Cache-Control", "private, no-store")
	project, delivery := r.PathValue("id"), r.PathValue("delivery")
	if !validID(project) || !validID(delivery) {
		return web.Fail(404, "交付不存在")
	}
	ctx := r.Context()
	var out purchaseView
	var space string
	var edition int
	err := s.DB.QueryRow(ctx, `select p.space_id,d.edition from deliveries d join projects p on p.id=d.project_id
  where (p.id,d.id,d.confirmed_by)=($1,$2,$3) and exists(
   select from delivery_items i where i.delivery_id=d.id and delivery_purchase_allowed(d.id,i.artifact_id,i.version,$3))`, project, delivery, actor.ID).Scan(&space, &edition)
	// Receipt readers without purchase authority get no policies, fields or receipt numbers.
	if errors.Is(err, pgx.ErrNoRows) {
		return web.JSON(w, 200, out)
	}
	if err != nil {
		return err
	}
	out.Record = fmt.Sprintf("PR-%s-v%d", project, edition)
	rows, err := s.DB.Query(ctx, `select f.id,f.label,c.name,f.revision,c.revision from business_mutation_policies f
  join business_connectors c on (c.id,c.space_id)=(f.connector_id,f.space_id)
  where f.space_id=$1 and f.enabled and c.enabled and c.category='erp' and coalesce(f.spec->>'deliverySupplierField','')<>''
  order by f.label,f.id`, space)
	if err != nil {
		return err
	}
	out.Policies, err = pgx.CollectRows(rows, pgx.RowToStructByPos[purchasePolicy])
	if err != nil {
		return err
	}
	rows, err = s.DB.Query(ctx, `select `+mutationCols+` from pending_system_mutations a join runs r on r.id=a.run_id
  where a.delivery_id=$1 and a.delivery_actor=$2 and delivery_purchase_allowed(a.delivery_id,a.delivery_artifact,a.delivery_version,$2)
  order by a.created_at desc limit 1`, delivery, actor.ID)
	if err != nil {
		return err
	}
	m, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[mutation])
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if err == nil {
		card := &MutationCard{MutationResult: m.result(), Label: m.Label, Run: m.Run, Revision: m.Revision}
		out.Card = card
		if m.State == "pending" && !m.Expires.After(time.Now()) {
			card.Status = "expired"
		}
		if !slices.Contains([]string{"expired", "failed", "denied"}, card.Status) {
			if card.Status == "pending" {
				payload, err := s.openMutation(m)
				if err != nil {
					return err
				}
				var ok bool
				err = s.DB.QueryRow(ctx, `select a.name||' v'||x.delivery_version::text,c.name,
     (f.enabled and c.enabled and c.revision=x.connector_revision and f.revision=x.policy_revision and
      (x.obo_grant_id is null or business_obo_grant_usable(c.id,x.delivery_actor,x.obo_grant_id)))
     from pending_system_mutations x join artifacts a on a.id=x.delivery_artifact
     join business_connectors c on c.id=x.connector_id join business_mutation_policies f on f.id=x.policy_id
     where x.id=$1 and x.status='pending' and x.revision=$2`, m.ID, m.Revision).Scan(&out.Source, &card.System, &ok)
				if err != nil {
					return err
				}
				if ok {
					card.Record = payload.Record
					card.Before = payload.Before
					card.After = payload.After
					card.CanDecide = true
					out.Key = m.Key
				}
			}
			return web.JSON(w, 200, out)
		}
	}
	if len(out.Policies) > 0 {
		rows, err = s.DB.Query(ctx, `select i.artifact_id,i.version,a.name,v.body from delivery_items i
   join artifacts a on a.id=i.artifact_id join artifact_versions v on (v.artifact_id,v.version)=(i.artifact_id,i.version)
   where i.delivery_id=$1 and delivery_purchase_allowed(i.delivery_id,i.artifact_id,i.version,$2)
   order by a.ordinal desc`, delivery, actor.ID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var source purchaseSource
			var body string
			if err := rows.Scan(&source.Artifact, &source.Version, &source.Name, &body); err != nil {
				return err
			}
			if source.Suppliers = signedSuppliers(body); len(source.Suppliers) > 0 {
				out.Sources = append(out.Sources, source)
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
	}
	return web.JSON(w, 200, out)
}

type purchaseInput struct {
	Policy, Artifact, Supplier                 string
	Version, PolicyRevision, ConnectorRevision int
}

func (s Server) previewPurchase(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	project, delivery := r.PathValue("id"), r.PathValue("delivery")
	ctx := r.Context()
	var in purchaseInput
	if err := web.ReadLimited(w, r, &in, 2048); err != nil {
		return err
	}
	for _, id := range []string{project, delivery, in.Policy, in.Artifact} {
		if !validID(id) {
			return web.Fail(404, "找不到交付成果或写回策略")
		}
	}
	var body, run string
	var edition int
	var p MutationPolicy
	err := s.DB.QueryRow(ctx, `select v.body,a.run_id,d.edition,`+mutationPolicyCols+` from deliveries d join projects pr on pr.id=d.project_id
  join delivery_items i on i.delivery_id=d.id join artifacts a on a.id=i.artifact_id
  join artifact_versions v on (v.artifact_id,v.version)=(i.artifact_id,i.version)
  join business_mutation_policies f on f.space_id=pr.space_id
  where (pr.id,d.id,i.artifact_id,i.version,f.id)=($1,$2,$3,$4,$5) and f.enabled
  and delivery_purchase_allowed(d.id,i.artifact_id,i.version,$6)`, project, delivery, in.Artifact, in.Version, in.Policy, actor.ID).
		Scan(&body, &run, &edition, &p.ID, &p.Space, &p.Connector, &p.Label, &p.Spec, &p.Enabled, &p.Revision)
	if err != nil {
		return err
	}
	if !slices.Contains(signedSuppliers(body), in.Supplier) {
		return web.Fail(422, "请选择终审版表格中的供应商")
	}
	// Avoid contacting the ERP on replay. The unique index also guards racing previews.
	var exists bool
	err = s.DB.QueryRow(ctx, `select exists(select from pending_system_mutations
     where delivery_id=$1 and status not in ('denied','expired','failed')
     and (status<>'pending' or expires_at>clock_timestamp()))`, delivery).Scan(&exists)
	if err != nil {
		return err
	}
	if exists {
		return web.Fail(409, "本批交付已有写回记录，请刷新核对")
	}
	c, creds, err := s.load(ctx, p.Space, actor.ID, p.Connector, false)
	field := p.Spec.DeliverySupplierField
	if err != nil || field == "" || verifyWritePolicy(p, c) != nil || c.Revision != in.ConnectorRevision || p.Revision != in.PolicyRevision {
		return web.Fail(409, "写回配置已变化，请刷新交付清单")
	}
	var scope rowIdentity
	if c.AuthMode == "obo" {
		scope, creds, err = s.loadOBO(ctx, c, actor.ID, creds)
		if err != nil {
			return web.Fail(409, "请先核对本人 ERP 授权")
		}
	}
	record := fmt.Sprintf("PR-%s-v%d", project, edition)
	payload := mutationPayload{Record: record, After: map[string]any{field: in.Supplier}, OBOGrant: scope.Grant}
	payload.Before, payload.Version, err = s.mutationSnapshot(ctx, c, creds, p.Spec, scope, payload)
	if err != nil {
		return web.Fail(409, "暂时无法核对 ERP 原值或记录版本，未发起写入")
	}
	id := uuid.NewString()
	raw, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	cipher, err := s.Vault.Seal(string(raw), "business-mutation/"+id)
	if err != nil {
		return err
	}
	err = database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "update pending_system_mutations set status='expired',revision=revision+1 where delivery_id=$1 and status='pending' and expires_at<=clock_timestamp()", delivery); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `insert into pending_system_mutations(id,run_id,delivery_id,delivery_artifact,delivery_version,delivery_actor,
    space_id,connector_id,policy_id,policy_revision,connector_revision,approver_id,action_name,payload_cipher,proposal_fingerprint,obo_grant_id)
    select $1,$2,$3,$4,$5,$6,f.space_id,c.id,f.id,f.revision,c.revision,$6,f.label,$7,$8,nullif($9,'')::uuid
    from business_mutation_policies f join business_connectors c on c.id=f.connector_id
    where (f.id,f.revision,c.id,c.revision)=($10,$11,$12,$13) and c.enabled and f.enabled
     and event_run_write_allowed($2,c.id) and delivery_purchase_allowed($3,$4,$5,$6) and ($9='' or business_obo_grant_usable(c.id,$6,nullif($9,'')::uuid))
    on conflict do nothing`, id, run, delivery, in.Artifact, in.Version, actor.ID, cipher, web.Hash(id+"/"+string(raw)), scope.Grant, p.ID, p.Revision, c.ID, c.Revision)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return web.Fail(409, "本批交付已有写回记录或权限已变化，请刷新核对")
		}
		return database.Audit(ctx, tx, actor.ID, "business.delivery.preview", id, map[string]any{"delivery": delivery, "artifact": in.Artifact, "version": in.Version, "policy": p.ID})
	})
	if err != nil {
		return err
	}
	return web.JSON(w, 201, map[string]string{"mutationId": id})
}

func (s Server) decidePurchase(w http.ResponseWriter, r *http.Request, actor identity.Member) error {
	project, delivery, id := r.PathValue("id"), r.PathValue("delivery"), r.PathValue("mutation")
	if !validID(project) || !validID(delivery) || !validID(id) {
		return web.Fail(404, "找不到交付写回")
	}
	var in struct {
		Expected int
		Approve  *bool
		Key      string
	}
	if err := web.ReadLimited(w, r, &in, 1024); err != nil {
		return err
	}
	if in.Approve == nil || in.Expected != 1 || (*in.Approve && !validID(in.Key)) {
		return web.Fail(422, "请先打开并核对原始写回预览")
	}
	ctx := r.Context()
	err := database.WithTx(ctx, s.DB, func(tx pgx.Tx) error {
		var state, key string
		var revision int
		var valid bool
		err := tx.QueryRow(ctx, `select a.status,a.idempotency_key,a.revision,
   a.expires_at>clock_timestamp() and c.enabled and f.enabled and c.revision=a.connector_revision and f.revision=a.policy_revision
   and (a.obo_grant_id is null or business_obo_grant_usable(c.id,$4,a.obo_grant_id))
   from pending_system_mutations a join deliveries d on d.id=a.delivery_id join projects p on p.id=d.project_id
   join business_connectors c on c.id=a.connector_id join business_mutation_policies f on f.id=a.policy_id
   join project_members pm on pm.project_id=p.id and pm.member_id=$4
   join space_members sm on sm.space_id=p.space_id and sm.member_id=$4
   where (p.id,d.id,a.id,a.delivery_actor,a.approver_id)=($1,$2,$3,$4,$4)
   and delivery_purchase_allowed(d.id,a.delivery_artifact,a.delivery_version,$4)
   for update of a for share of p,pm,sm,c,f`, project, delivery, id, actor.ID).Scan(&state, &key, &revision, &valid)
		if err != nil {
			return err
		}
		if *in.Approve && in.Key != key {
			return web.Fail(409, "写回预览已变化，请重新核对")
		}
		target := "denied"
		if *in.Approve {
			target = "approved"
		}
		if state != "pending" || revision != in.Expected {
			if target == state || (*in.Approve && slices.Contains([]string{"executing", "succeeded", "reconciling", "failed", "unconfirmed"}, state)) {
				return nil
			}
			return web.Fail(409, "本次审批已失效")
		}
		if *in.Approve && !valid {
			return web.Fail(409, "配置、授权或预览时限已变化，请重新预览")
		}
		_, err = tx.Exec(ctx, `update pending_system_mutations set status=$2,approved_by=$3,decided_at=clock_timestamp(),decision_channel='web',
    revision=revision+1 where id=$1`, id, target, actor.ID)
		if err != nil {
			return err
		}
		return database.Audit(ctx, tx, actor.ID, "business.delivery."+target, id, map[string]string{"delivery": delivery})
	})
	if err != nil {
		return err
	}
	w.WriteHeader(204)
	return nil
}

// The transition to executing is the send fence. If the Worker disappears
// after claiming a row, only the receipt reconciler can pick it up again.
func (s Server) dispatchPurchases(ctx context.Context) error {
	rows, err := s.DB.Query(ctx, `select `+mutationCols+` from pending_system_mutations a join runs r on r.id=a.run_id
 where a.delivery_id is not null and a.status='approved' order by a.decided_at,a.id limit 8`)
	if err != nil {
		return err
	}
	items, err := pgx.CollectRows(rows, pgx.RowToStructByPos[mutation])
	if err != nil {
		return err
	}
	for _, m := range items {
		if err := s.performMutation(ctx, m); err != nil {
			return err
		}
	}
	return nil
}
