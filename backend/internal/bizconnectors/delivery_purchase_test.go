package bizconnectors

import (
	"slices"
	"testing"
)

func TestPurchaseReadsSignedSupplierCellsOnly(t *testing.T) {
	body := "建议选择其他公司。\n|单价|供应商|\n|---:|:---|\n|265|禾森包装|\n|260|禾森包装|\n|290|青川纸业|\n|3|合计|\n"
	if got := signedSuppliers(body); !slices.Equal(got, []string{"禾森包装", "青川纸业"}) {
		t.Fatalf("unexpected choices %q", got)
	}
	for _, body := range []string{
		"|供应商|供应商|\n|---|---|\n|甲|乙|",
		"|供应商|货物|\n|甲|纸盒|",
		"|供应商|货物|\n|---|---|\n|甲|纸盒|重复|",
		"```\n|供应商|货物|\n|---|---|\n|甲|纸盒|\n```",
		"|供应商|货物|\n|---|---|\n|[甲](url)|纸盒|",
	} {
		if len(signedSuppliers(body)) != 0 {
			t.Errorf("ambiguous source accepted %q", body)
		}
	}
}

func TestDeliveryPolicyConfinesWritesToOneERPSupplier(t *testing.T) {
	path := Parameter{Type: "string", Location: "path", Required: true}
	field := Parameter{Type: "string", Location: "body"}
	write := map[string]Parameter{"record": path, "supplier": field, "comment": field}
	connector := Connector{Category: "erp", Driver: "openapi_rest", AuthMode: "service", Operations: []Operation{
		{Name: "original", Method: "GET", Risk: "read", Parameters: map[string]Parameter{"record": path}},
		{Name: "change", Method: "PATCH", Risk: "write", Parameters: write},
		{Name: "receipt", Method: "GET", Risk: "read", Parameters: map[string]Parameter{"key": path}},
	}}
	policy := MutationPolicy{Label: "采购申请单", Spec: MutationSpec{
		PreviewOperation: "original", WriteOperation: "change", ReconcileOperation: "receipt",
		RecordParam: "record", ReconcileParam: "key", ReconcileKeyField: "idempotency_key", ReceiptField: "reference", RevisionField: "etag",
		DeliverySupplierField: "supplier", FieldLabels: map[string]string{"supplier": "拟选供应商"},
	}}
	if err := verifyWritePolicy(policy, connector); err != nil {
		t.Fatal(err)
	}
	other := connector
	other.Category = "crm"
	if verifyWritePolicy(policy, other) == nil {
		t.Error("accepted non-ERP purchase")
	}
	other = connector
	other.AuthMode = "obo"
	if verifyWritePolicy(policy, other) == nil {
		t.Error("accepted OBO without row scope")
	}
	write["supplier"] = Parameter{Type: "number", Location: "body"}
	if verifyWritePolicy(policy, connector) == nil {
		t.Error("accepted numeric supplier")
	}
	write["supplier"] = field
	policy.Spec.FieldLabels["comment"] = "备注"
	if verifyWritePolicy(policy, connector) == nil {
		t.Error("accepted additional purchase field")
	}
	policy.Spec.DeliverySupplierField = ""
	if err := verifyWritePolicy(policy, connector); err != nil {
		t.Fatalf("ordinary multi-field policy rejected: %v", err)
	}
}
