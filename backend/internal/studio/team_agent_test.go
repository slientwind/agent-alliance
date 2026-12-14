package studio

import (
	"strings"
	"testing"
)

func TestTeamAgentPinsOnlyPlainText(t *testing.T) {
	spec := distillSpec("私有名称 1234 报价", "default", nil)
	body, err := teamInstructions(spec)
	if err != nil || strings.Contains(body, "1234") || !strings.Contains(body, spec.Checks[1]) || !strings.Contains(body, spec.Steps[0]) {
		t.Fatalf("%q %v", body, err)
	}
	spec.Capabilities = []string{"external"}
	if _, err = teamInstructions(spec); err == nil {
		t.Error("silently dropping capabilities")
	}
	if _, err = teamInstructions(Spec{Name: "empty"}); err == nil {
		t.Error("missing requirements")
	}
}
