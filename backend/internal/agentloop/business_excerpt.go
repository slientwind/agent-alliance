package agentloop

import (
	"encoding/json"
	"net/http"
	"slices"
	"strconv"
	"strings"

	"alliance/internal/identity"
	"alliance/internal/web"
	"github.com/google/uuid"
)

type excerptColumn struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}
type excerptTable struct {
	Columns   []excerptColumn `json:"columns"`
	Rows      [][]string      `json:"rows"`
	Truncated bool            `json:"truncated"`
}

// Read the filtered tool output attached to this answer, never a fresh query
// that might return a different set of rows. Raw connector data is not stored.
func (s Server) businessExcerpt(w http.ResponseWriter, r *http.Request, viewer identity.Member) error {
	w.Header().Set("Cache-Control", "private, no-store")
	turn, e1 := strconv.Atoi(r.PathValue("turn"))
	position, e2 := strconv.Atoi(r.PathValue("position"))
	version, e3 := strconv.Atoi(r.URL.Query().Get("version"))
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil || e1 != nil || e2 != nil || e3 != nil || turn < 1 || position < 1 || version < 1 || turn > 2147483647 || position > 2147483647 || version > 2147483647 {
		return web.Fail(404, "台账摘录不可用")
	}
	var run, view string
	var encrypted []byte
	var fields map[string]struct{ Label string }
	err = s.DB.QueryRow(r.Context(), `select r.id,b.view_id,x.observation_cipher,v.allowed_dimensions || v.verified_metrics_json
   from artifacts a join general_agent_runs g on (g.run_id,g.final_reply)=(a.run_id,a.id)
   join runs r on r.id=g.run_id join project_members m on (m.project_id,m.member_id)=(r.project_id,$2)
   join business_query_provenance b on (b.run_id,b.turn,b.position)=(r.id,$3,$4)
   join general_agent_actions x on (x.run_id,x.turn,x.position)=(b.run_id,b.turn,b.position)
   join semantic_data_views v on (v.id,v.revision)=(b.view_id,b.view_revision)
   where (a.id,a.current_version)=($1,$5) and r.actor=$2 and b.restricted_to_actor
     and b.obo_grant_id is not null and business_obo_grant_usable(v.connector_id,$2,b.obo_grant_id)
     and x.state='completed' and x.tool_name='query_business_view' and x.observation_cipher is not null
     and v.sensitivity in ('internal','public') and business_run_evidence_readable(r.id,$2)
     and distribution_readable(a.id,a.current_version,$2)`, id, viewer.ID, turn, position, version).Scan(&run, &view, &encrypted, &fields)
	if err != nil {
		return err
	}
	scope := actionScope(ToolRef{RunID: run, Turn: turn, Position: position}) + "/observation"
	plain, err := s.Vault.Open(encrypted, scope)
	if err != nil {
		return web.Fail(409, "无法核验原始取数记录")
	}
	table, err := projectExcerpt(plain, view, fields)
	if err != nil {
		return err
	}
	return web.JSON(w, 200, table)
}

func projectExcerpt(plain, view string, fields map[string]struct{ Label string }) (excerptTable, error) {
	var record struct{ Status, Text string }
	var data struct {
		Rows       []map[string]any
		Provenance struct {
			ViewID    string
			Rows      int
			Truncated bool
		}
	}
	unavailable := web.Fail(409, "台账摘录已失效")
	if json.Unmarshal([]byte(plain), &record) != nil || record.Status != "completed" {
		return excerptTable{}, unavailable
	}
	decoder := json.NewDecoder(strings.NewReader(record.Text))
	decoder.UseNumber()
	if decoder.Decode(&data) != nil || data.Provenance.ViewID != view || data.Provenance.Rows != len(data.Rows) {
		return excerptTable{}, unavailable
	}
	table := excerptTable{Columns: []excerptColumn{}, Rows: [][]string{}, Truncated: data.Provenance.Truncated || len(data.Rows) > 8}
	rows := data.Rows[:min(8, len(data.Rows))]
	for key, f := range fields {
		for _, row := range rows {
			if _, ok := row[key]; ok && f.Label != "" {
				table.Columns = append(table.Columns, excerptColumn{key, f.Label})
				break
			}
		}
	}
	slices.SortFunc(table.Columns, func(a, b excerptColumn) int { return strings.Compare(a.Key, b.Key) })
	for _, row := range rows {
		var cells []string
		for _, c := range table.Columns {
			text := "—"
			switch v := row[c.Key].(type) {
			case json.Number:
				text = v.String()
			case string:
				text = v
			case bool:
				text = strconv.FormatBool(v)
			}
			cells = append(cells, text)
		}
		table.Rows = append(table.Rows, cells)
	}
	return table, nil
}
