package agentloop

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestExcerptCoordinatesAndProjection(t *testing.T) {
	observation := func(raw string) string {
		b, err := json.Marshal(map[string]string{"status": "completed", "text": raw})
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	fields := map[string]struct{ Label string }{"available": {"可用库存"}, "name": {"物料"}}
	row := `{"available":9007199254740993,"name":"纸箱","dept_id":"D9","employee_no":"E35"}`
	body := observation(`{"provenance":{"viewId":"stock","rows":9},"rows":[` + strings.Repeat(row+",", 8) + row + `]}`)
	if _, err := projectExcerpt(body, "other", fields); err == nil {
		t.Fatal("different semantic view")
	}
	if _, err := projectExcerpt(observation(`{"provenance":{"viewId":"stock","rows":2},"rows":[]}`), "stock", fields); err == nil {
		t.Fatal("missing evidence")
	}
	table, err := projectExcerpt(body, "stock", fields)
	if err != nil || !table.Truncated || len(table.Rows) != 8 || len(table.Columns) != 2 ||
		table.Rows[0][0] != "9007199254740993" || table.Rows[0][1] != "纸箱" {
		t.Fatalf("%+v %v", table, err)
	}
}
