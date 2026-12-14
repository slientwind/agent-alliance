package spaces

import (
	"github.com/google/uuid"
	"testing"
)

func TestTeamRouteValidation(t *testing.T) {
	a, b := uuid.NewString(), uuid.NewString()
	zero, max := int64(0), int64(9007199254740992)
	for _, tc := range []struct {
		route routing
		valid bool
	}{
		{routing{Expected: 1}, true},
		{routing{Expected: 1, Primary: a, Fallback: b}, true},
		{routing{Expected: 1, Primary: a, Fallback: a}, false},
		{routing{Expected: 1, Fallback: b}, false},
		{routing{Expected: 1, Primary: "bad"}, false},
		{routing{Expected: 1, Limit: &zero}, false},
		{routing{Expected: 1, Limit: &max}, false},
		{routing{}, false},
	} {
		if tc.route.valid() != tc.valid {
			t.Errorf("unexpected validation: %+v", tc.route)
		}
	}
}
