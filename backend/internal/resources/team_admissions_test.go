package resources

import (
	"github.com/google/uuid"
	"strings"
	"testing"
)

func TestTeamAdmissionRequiresEvidenceAndExplicitConsent(t *testing.T) {
	id := uuid.NewString()
	valid := teamDecision{Digest: "build", Action: "approve", Trial: id, Confirmed: true}
	if valid.validate() != nil {
		t.Fatal("valid approval rejected")
	}
	for _, in := range []teamDecision{
		{Action: "approve", Digest: "build", Trial: id},
		{Action: "approve", Digest: "build", Confirmed: true},
		{Action: "approve", Trial: id, Confirmed: true},
		{Action: "return", Digest: "build", Reason: "  "},
		{Action: "return", Digest: "build", Reason: strings.Repeat("退", 501)},
		{Action: "return", Digest: "build", Trial: id, Reason: "请修改"},
		{Action: "publish", Digest: "build", Confirmed: true},
	} {
		if in.validate() == nil {
			t.Errorf("invalid decision accepted: %v", in)
		}
	}
}
