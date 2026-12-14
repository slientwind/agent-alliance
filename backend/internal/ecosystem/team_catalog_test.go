package ecosystem

import (
	"net/url"
	"testing"
)

func TestTeamCatalogSnapshotHasStablePublicReferences(t *testing.T) {
	first, err := bundledCandidates()
	if err != nil {
		t.Fatal(err)
	}
	again, err := bundledCandidates()
	if err != nil || len(first) != len(again) {
		t.Fatal("unstable candidate list")
	}
	ids := map[string]bool{}
	versions := map[string]bool{}
	counts := map[string]int{}
	for i, item := range first {
		link, err := url.Parse(item.Homepage)
		if err != nil || link.Scheme != "https" || link.Hostname() == "" || link.User != nil || !item.Bundled || item.Source == "" || item.Ref == "" || item.Version == "" || item.Name == "" || item.License == "" {
			t.Fatalf("incomplete source %q", item.ID)
		}
		if item.ID == "" || ids[item.ID] || versions[item.Digest] || len(item.Digest) != 64 || again[i] != item {
			t.Fatalf("unstable or duplicate %q", item.ID)
		}
		ids[item.ID] = true
		versions[item.Digest] = true
		counts[item.Kind]++
	}
	for _, kind := range []string{"mcp", "agent", "skill"} {
		if counts[kind] == 0 {
			t.Fatal("missing " + kind)
		}
	}
}
