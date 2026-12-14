package knowledgesync

import (
	"strings"
	"testing"
)

func TestValidateNote(t *testing.T) {
	for _, item := range []struct {
		title, body string
		valid       bool
	}{
		{"冬季包装", "适用范围", true}, {"  ", "内容", false}, {"标题", "  ", false},
		{strings.Repeat("字", 60), strings.Repeat("a", 100<<10), true},
		{strings.Repeat("字", 61), "内容", false}, {"标题", strings.Repeat("字", 35000), false},
		{"两行\n标题", "内容", false}, {"标题", "带\x00字符", false},
	} {
		n := knowledgeNote{item.title, item.body}
		if n.validate() != item.valid {
			t.Fatalf("unexpected validation for title %q, %d bytes", item.title, len(item.body))
		}
	}
}
