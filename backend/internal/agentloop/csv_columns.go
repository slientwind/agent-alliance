package agentloop

import (
	"encoding/csv"
	"strings"

	"alliance/internal/harness"
	"alliance/internal/knowledge"
)

// Only the current user request can confirm column pairs. Model arguments,
// prior replies and attachment text cannot introduce or replace a mapping.
func confirmedCSVColumns(goal string, sources []knowledge.InputSource, required ...string) ([]knowledge.InputSource, error) {
	var line string
	for _, part := range strings.Split(goal, "\n") {
		if raw, ok := strings.CutPrefix(strings.TrimSpace(part), "字段对应："); ok {
			if line != "" || strings.TrimSpace(raw) == "" {
				return nil, harness.ErrToolArguments
			}
			line = raw
		}
	}
	if line == "" {
		return sources, nil
	}
	pairs := map[string]string{}
	for _, pair := range strings.Split(strings.ReplaceAll(line, ",", "，"), "，") {
		from, to, ok := strings.Cut(pair, "→")
		from, to = strings.TrimSpace(from), strings.TrimSpace(to)
		if !ok || from == "" || to == "" || from == to || pairs[to] != "" || strings.Contains(to, "→") {
			return nil, harness.ErrToolArguments
		}
		pairs[to] = from
	}
	inputs := append([]knowledge.InputSource(nil), sources...)
	used := map[string]bool{}
	for i, src := range inputs {
		if len(src.ColumnMapping) != 0 {
			return nil, harness.ErrToolArguments
		}
		header, err := csv.NewReader(strings.NewReader(strings.TrimPrefix(src.Text, "\ufeff"))).Read()
		if err != nil {
			return nil, harness.ErrToolArguments
		}
		columns := map[string]bool{}
		for _, name := range header {
			columns[name] = true
		}
		for _, target := range required {
			from := pairs[target]
			if from == "" || !columns[from] {
				continue
			}
			if columns[target] {
				return nil, harness.ErrToolArguments
			}
			if inputs[i].ColumnMapping == nil {
				inputs[i].ColumnMapping = map[string]string{}
			}
			inputs[i].ColumnMapping[target] = from
			used[target] = true
		}
	}
	if len(used) != len(pairs) {
		return nil, harness.ErrToolArguments
	}
	return inputs, nil
}
