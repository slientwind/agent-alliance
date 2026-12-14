package spaces

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"alliance/internal/database"
	"alliance/internal/identity"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestQualityCountsOnlyTeamFactsAndUsesChargedPricesPostgres(t *testing.T) {
	dsn := os.Getenv("ALLIANCE_LOOKUP_TEST_DATABASE")
	if dsn == "" {
		t.Skip("requires a scratch PostgreSQL database")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || !strings.HasPrefix(cfg.ConnConfig.Database, "alliance_lookup_test") {
		t.Fatal("use a scratch database named alliance_lookup_test*")
	}
	ctx := t.Context()
	db, err := database.Open(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	owner, team, provider, model, price := uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString(), uuid.NewString()
	exec("insert into members(id,email,display_name,password_hash,role) values($1,$2,'Metric reader','','member')", owner, owner+"@example.test")
	exec("insert into teams(id,name) values($1,$2)", team, team)
	exec("insert into team_members(team_id,member_id) values($1,$2)", team, owner)
	var shared, private string
	if err = db.QueryRow(ctx, `select (select id from spaces where team_id=$1 and kind='team'),(select id from spaces where owner_member_id=$2 and kind='personal')`, team, owner).Scan(&shared, &private); err != nil {
		t.Fatal(err)
	}
	exec(`insert into model_providers(id,name,kind,endpoint) values($1,$1::uuid::text,'openai','https://model.example.test')`, provider)
	exec(`insert into model_catalog(id,provider_id,upstream_model,capabilities,context_tokens,max_output_tokens)
 values($1,$2,'Team fixture',array['text'],4096,512)`, model, provider)
	exec(`insert into model_pricing(id,model_id,effective_at,input_per_1m_micro_cny,output_per_1m_micro_cny,cached_per_1m_micro_cny,per_image_micro_cny)
 values($1,$2,now()-interval '1 day',1000000,2000000,100000,0),(gen_random_uuid(),$2,now(),3000000,4000000,0,0)`, price, model)
	for _, space := range []string{shared, private} {
		project, run := uuid.NewString(), uuid.NewString()
		exec(`insert into projects(id,owner,team_id,space_id,final_reviewer,title) values($1,$2,$3,$4,$2,'Hidden title')`, project, owner, team, space)
		exec("insert into plans(project_id,version,brief) values($1,1,'Metric fixture')", project)
		exec(`insert into runs(id,project_id,plan_version,actor,charge_team,request_key,request_hash,max_calls,status)
 values($1,$2,1,$3,$4,$1::uuid::text,'\x00',3,'completed')`, run, project, owner, team)
		exec(`insert into workspace_knowledge_checks(run_id,turn,hit) values($1,1,true),($1,2,false)`, run)
		exec(`insert into dlp_egress_audit_logs(run_id,exchange,actor,destination,operation,outcome,counts)
 values ($1,'egress1',$2,'private.invalid','fixture','blocked','{}'),($1,'egress2',$2,'private.invalid','fixture','masked','{}')`, run, owner)
		// Two requests with identical timestamps must still join to exactly two
		// charges, including when both use the same model.
		exec(`insert into model_gateway_charges(operation_key,team_id,member_id,price_id,tier,month_start,reserved_micro_cny,started_at,
     state,settled_at,prompt_tokens,completion_tokens,cached_tokens,cost_micro_cny,workspace_id)
  select $1::uuid::text||'-'||i,$2,$3,$4,'default',date_trunc('month',now(),'Asia/Shanghai') at time zone 'Asia/Shanghai',
  100,now(),'settled',now(),10,1,i,12,$5 from generate_series(1,2) i`, run, team, owner, price, space)
		exec(`insert into model_gateway_attempts(operation_key,model_id,attempt,fallback,status,started_at,finished_at,run_id)
  select $1::uuid::text||'-'||i,$2,1,false,'succeeded',now(),now(),$1 from generate_series(1,2) i`, run, model)
	}
	req := httptest.NewRequestWithContext(ctx, "GET", "/", nil)
	req.SetPathValue("id", shared)
	response := httptest.NewRecorder()
	if err = (Server{DB: db}).workbench(response, req, identity.Member{ID: owner}); err != nil {
		t.Fatal(err)
	}
	var data struct {
		Spent   int
		Calls   []struct{ Savings float64 }
		Signals []struct {
			Kind  string
			Total int
		}
	}
	if err = json.Unmarshal(response.Body.Bytes(), &data); err != nil {
		t.Fatal(err)
	}
	if len(data.Calls) != 2 || data.Spent != 22 || data.Calls[0].Savings+data.Calls[1].Savings != 2.7 {
		t.Fatalf("wrong team charges: %+v", data)
	}
	counts := map[string]int{}
	for _, s := range data.Signals {
		counts[s.Kind] += s.Total
	}
	if len(counts) != 3 || counts["hit"] != 1 || counts["miss"] != 1 || counts["blocked"] != 1 {
		t.Fatalf("wrong counts: %v", counts)
	}
	if strings.Contains(response.Body.String(), "private.invalid") || strings.Contains(response.Body.String(), "Hidden title") {
		t.Fatal("returned raw audit or project details")
	}
}
