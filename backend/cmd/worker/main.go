package main

import (
	"alliance/internal/agentloop"
	"alliance/internal/app"
	"alliance/internal/automations"
	"alliance/internal/bizconnectors"
	"alliance/internal/ecosystem"
	"alliance/internal/egress"
	"alliance/internal/evalsuite"
	"alliance/internal/eventtriggers"
	"alliance/internal/hotstream"
	"alliance/internal/intake"
	"alliance/internal/knowledge"
	"alliance/internal/knowledgeradar"
	"alliance/internal/knowledgesync"
	"alliance/internal/mcphub"
	"alliance/internal/policy"
	"alliance/internal/runtime"
	"alliance/internal/sandbox"
	"alliance/internal/telemetry"
	"alliance/internal/websearch"
	"context"
	"go.temporal.io/sdk/activity"
	"go.temporal.io/sdk/client"
	"go.temporal.io/sdk/worker"
	"go.temporal.io/sdk/workflow"
	"log"
	"os"
	"os/signal"
	"strconv"
	"syscall"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	catalog, err := app.Catalog(ctx)
	if err != nil {
		log.Fatal(err)
	}
	defer catalog.DB.Close()
	c, err := client.Dial(client.Options{HostPort: os.Getenv("TEMPORAL_ADDR")})
	if err != nil {
		log.Fatal(err)
	}
	defer c.Close()
	var projectStream hotstream.Publisher
	if address := os.Getenv("HOT_STREAM_REDIS_URL"); address != "" {
		stream, err := hotstream.OpenRedis(address, catalog.Vault)
		if err != nil {
			log.Fatal(err)
		}
		defer stream.Close()
		projectStream = stream
	} else if address := os.Getenv("HOT_STREAM_PUBLISH_URL"); address != "" {
		projectStream, err = hotstream.OpenRelay(address, os.Getenv("CONNECTOR_TOKEN"))
		if err != nil {
			log.Fatal(err)
		}
	}
	parallelism := 3
	if raw := os.Getenv("DAG_MAX_PARALLEL_STEPS"); raw != "" {
		parallelism, err = strconv.Atoi(raw)
		if err != nil || parallelism < 1 || parallelism > 12 {
			log.Fatal("DAG_MAX_PARALLEL_STEPS must be between 1 and 12")
		}
	}
	a := runtime.Activities{Catalog: catalog, Hot: projectStream, DispatchParallelism: parallelism}
	w := worker.New(c, runtime.Queue(), worker.Options{})
	// Poll historical histories that already started with the old activity names.
	w.RegisterWorkflow(runtime.Collaborate)
	w.RegisterActivity(a.ExecuteStep)
	w.RegisterActivity(a.AdvanceTextStep)
	w.RegisterActivity(a.AdvanceEvidenceStep)
	w.RegisterActivity(a.AdvanceEvidenceQuestion)
	w.RegisterActivity(a.AdvanceFocusedEvidence)
	w.RegisterActivity(a.AdvanceRequirementEvidence)
	w.RegisterActivity(a.CommitTextReply)
	w.RegisterActivity(a.CommitEvidenceReply)
	w.RegisterActivity(a.CommitEvidenceQuestion)
	w.RegisterActivity(a.AdvanceTurn)
	w.RegisterActivity(a.ExecuteLookupAction)
	w.RegisterActivity(a.AdvanceExecutionTurn)
	w.RegisterActivity(a.AdvanceObservedTurn)
	w.RegisterActivity(a.AdvanceBatchedLookup)
	w.RegisterActivity(a.ExecuteAction)
	w.RegisterActivity(a.CommitLocalObservation)
	w.RegisterActivity(a.ExecuteEvidenceAction)
	w.RegisterActivity(a.CommitEvidenceObservation)
	w.RegisterActivity(a.Topology)
	w.RegisterActivity(a.EnableStepRemoteInput)
	w.RegisterActivity(a.EnableStepSourceReceipts)
	w.RegisterActivity(a.EnableStepToolChoices)
	w.RegisterActivity(a.EnableStepDispatchWaits)
	if err := w.Start(); err != nil {
		log.Fatal(err)
	}
	defer w.Stop()
	gateway := app.ModelGateway(catalog)
	general := agentloop.Activities{Planned: &a, Intake: intake.Server{DB: catalog.DB, Vault: catalog.Vault, Gateway: gateway}, DB: catalog.DB, Vault: catalog.Vault, Objects: knowledge.ConfiguredObjects(), Gateway: gateway, Hot: projectStream}
	general.KBInference = knowledge.ConfiguredKBInference()
	general.Business = &bizconnectors.Server{DB: catalog.DB, Vault: catalog.Vault, Egress: egress.Policy{DB: catalog.DB},
		BrowserURL: os.Getenv("BUSINESS_BROWSER_URL"), BrowserKey: os.Getenv("CONNECTOR_TOKEN")}
	go general.Business.ServeMutationReconciliation(ctx)
	general.MCP = &mcphub.Runtime{DB: catalog.DB, Client: mcphub.Client{Vault: catalog.Vault, Egress: egress.Policy{DB: catalog.DB}}}
	if socket, root := os.Getenv("BRAND_RENDERER_SOCKET"), os.Getenv("BRAND_TEMPLATE_ROOT"); socket != "" && root != "" {
		general.BrandRenderer = &sandbox.BrandRenderer{Pool: sandbox.Pool{DB: catalog.DB}, Objects: knowledge.ConfiguredObjects(), Root: root, Socket: socket}
	}
	general.Search = &websearch.Runtime{DB: catalog.DB, Client: websearch.Client{Vault: catalog.Vault, Egress: egress.Policy{DB: catalog.DB}}}
	generalQueue := runtime.GeneralQueue()
	generalWorker := worker.New(c, generalQueue, worker.Options{})
	generalWorker.RegisterWorkflowWithOptions(agentloop.GeneralAgentWorkflow, workflow.RegisterOptions{Name: agentloop.WorkflowName})
	generalWorker.RegisterActivityWithOptions(general.AdvanceTurn, activity.RegisterOptions{Name: agentloop.AdvanceTurnActivity})
	generalWorker.RegisterActivityWithOptions(general.ExecuteTool, activity.RegisterOptions{Name: agentloop.ExecuteToolActivity})
	scheduled := automations.Activities{DB: catalog.DB, Vault: catalog.Vault}
	discovery := ecosystem.Activities{DB: catalog.DB, Vault: catalog.Vault, InspectorURL: os.Getenv("ECOSYSTEM_INSPECTOR_URL"),
		InspectorToken: os.Getenv("CONNECTOR_TOKEN")}
	registerScheduledWorkflows(generalWorker, scheduled, discovery)
	golden := evalsuite.Activities{Server: evalsuite.Server{DB: catalog.DB, Vault: catalog.Vault}, Gateway: gateway, Inference: general.KBInference}
	generalWorker.RegisterWorkflowWithOptions(evalsuite.EvalWorkflow, workflow.RegisterOptions{Name: evalsuite.WorkflowName})
	generalWorker.RegisterActivityWithOptions(golden.Begin, activity.RegisterOptions{Name: evalsuite.BeginName})
	generalWorker.RegisterActivityWithOptions(golden.Evaluate, activity.RegisterOptions{Name: evalsuite.EvaluateName})
	generalWorker.RegisterActivityWithOptions(golden.Finish, activity.RegisterOptions{Name: evalsuite.FinishName})
	if err := generalWorker.Start(); err != nil {
		log.Fatal(err)
	}
	defer generalWorker.Stop()
	stopScheduled := runScheduledJobs(ctx, catalog, c, generalQueue)
	defer stopScheduled()
	go general.Dispatch(ctx, c, generalQueue)
	go golden.Dispatch(ctx, c, generalQueue)
	go (eventtriggers.Server{DB: catalog.DB, Vault: catalog.Vault}).Serve(ctx)
	stopMemory := startBackgroundJobs(ctx, general.RefreshConversationMemory)
	defer stopMemory()
	go a.FollowRemote(ctx, c)
	go a.CleanRetention(ctx)
	go knowledge.MaintainPassages(ctx, catalog.DB)
	go knowledge.ServeKnowledgeIndex(ctx, catalog.DB, knowledge.ConfiguredKBInference())
	radar := knowledgeradar.Server{DB: catalog.DB, Inference: general.KBInference}
	go radar.ServeGaps(ctx)
	go radar.ServeConflicts(ctx)
	sync := knowledgesync.Server{DB: catalog.DB, Vault: catalog.Vault, Objects: knowledge.ConfiguredObjects(), Egress: egress.Policy{DB: catalog.DB}}
	go sync.Serve(ctx)
	go sync.ServeCollections(ctx)
	go sync.ServeLayout(ctx)
	go knowledge.ConfiguredObjects().ServeArtifactPreviews(ctx, catalog.DB)
	go telemetry.Serve(ctx, catalog.DB)
	go policy.PruneDLPExchanges(ctx, catalog.DB)
	a.Dispatch(ctx, c)
}
