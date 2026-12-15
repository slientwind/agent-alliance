package agentloop

import (
	"encoding/json"
	"testing"
)

func TestChartToolInputs(t *testing.T) {
	for _, schema := range []string{documentSchema, chartDocumentSchema} {
		if !json.Valid([]byte(schema)) {
			t.Fatal(schema)
		}
	}
	for _, tc := range []struct {
		tool, extra string
		want        bool
	}{
		{"create_xlsx", `"chart":"column"`, true},
		{"create_pptx", `"chart":"column"`, true},
		{"create_docx", `"chart":"column"`, false},
		{"create_xlsx", `"chart":"unknown"`, false},
		{"create_xlsx", `"chart":"column","fields":{"title":"123"}`, false},
		{"create_pptx", `"chart":"column","templateId":"10000000-0000-0000-0000-000000000001"`, false},
	} {
		_, err := readDocumentInput(`{"title":"比较","content":"类别,金额\n东,1",`+tc.extra+"}", tc.tool)
		if (err == nil) != tc.want {
			t.Errorf("%s %s: %v", tc.tool, tc.extra, err)
		}
	}
}
