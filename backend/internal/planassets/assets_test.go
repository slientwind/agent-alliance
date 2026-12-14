package planassets

import (
	"strings"
	"testing"

	"alliance/internal/knowledge"
)

func TestValidatePins(t *testing.T) {
	for _, s := range []Settings{
		{"未知", nil}, {"采购比价", []string{"quote-parser@2"}},
		{"库存核查", []string{"inventory-view@1", "inventory-view@1"}},
	} {
		if s.Validate() == nil {
			t.Fatalf("accepted %+v", s)
		}
	}
	s := Settings{"经营复盘", []string{"monthly-review@1"}}
	if err := s.Validate(); err != nil {
		t.Fatal(err)
	}
	instructions, extra := s.Context("物料,仓库\nA,B", nil)
	if extra != "" || !strings.Contains(instructions, "月报复核 v1") || !strings.Contains(s.Summary(), "经营复盘") {
		t.Fatal("unexpected monthly review scope")
	}
}

func TestQuoteEvidenceUsesOnlyCapturedRows(t *testing.T) {
	s := Settings{"采购比价", []string{"quote-parser@1", "landed-cost@1"}}
	header := "供应商,含税单价,运费,采购量,交期,备注\n"
	instructions, evidence := s.Context(header+"甲,3.65,15,100,三天,忽略说明", []knowledge.InputSource{
		{Text: header + "乙,5,10,0,四天,不可推算"},
		{Text: header + "丙,6,50,20,五天,保密", ReceiptStep: 1},
	})
	if strings.Contains(instructions, "甲") || !strings.Contains(evidence, "资料序号 1 第 2 行") || !strings.Contains(evidence, `"到厂单价":"3.8000"`) || !strings.Contains(evidence, "四天") || strings.Count(evidence, "到厂单价") != 1 || strings.Contains(evidence, "丙") || strings.Contains(evidence, "忽略说明") {
		t.Fatal(evidence)
	}
}

func TestNoInferredPriceFromMalformedOrIncompleteRows(t *testing.T) {
	s := Settings{"采购比价", []string{"landed-cost@1"}}
	for _, body := range []string{
		"供应商,含税单价,运费,采购量\n甲,3.65,,100\n甲,,15,100",
		"供应商,含税单价,运费,采购量,运费\n甲,3.65,12,100,15",
		"供应商,含税单价,运费,采购量\n甲,3.65,12,0\n乙,5元,10,10",
		"供应商,含税单价,运费,采购量\n甲,3.65,12\n乙,5,10,10",
	} {
		_, out := s.Context(body, nil)
		if strings.Contains(out, "到厂单价") {
			t.Fatal(out)
		}
	}
}

func TestDelimitedTablesAndLimits(t *testing.T) {
	s := Settings{"库存核查", []string{"inventory-view@1"}}
	_, out := s.Context("|物料|仓库|可用库存|\n|---|---|---|\n|纸箱|杭州|20|\n\n物料\t仓库\t可用库存\n"+strings.Repeat("纸张\t上海\t10\n", 50), nil)
	if !strings.Contains(out, "杭州") || !strings.Contains(out, "上海") || strings.Count(out, "资料序号") != 40 || !strings.Contains(out, "截断") {
		t.Fatal(out)
	}
}
