import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, room, stats, diff, assets, returnChoices;
before(async () => {
  server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
  });
  diff = (await server.ssrLoadModule("/src/table-changes.ts")).tableChanges;
  room = await server.ssrLoadModule("/src/room-actions.ts");
  assets = await server.ssrLoadModule("/src/plan-assets.ts");
  returnChoices = (await server.ssrLoadModule("/src/return-upstream.tsx")).returnChoices;
  stats = await server.ssrLoadModule("/src/team-metrics.ts");
});
after(async () => server.close());

test("dependency commands keep explicit keys and leave the saved plan intact", () => {
  const draft = { steps: ["a", "c", "f"].map((key) => ({ key, inputs: [] })) };
  const chain = room.arrangeDraft(draft, "改为依次接力");
  assert.deepEqual(
    chain.steps.map((s) => s.inputs),
    [[], ["a"], ["c"]],
  );
  assert.deepEqual(room.arrangeDraft(chain, "改为分头汇总").steps[2].inputs, ["a", "c"]);
  assert.deepEqual(draft.steps[2].inputs, []);
  assert.throws(() => room.arrangeDraft({ steps: draft.steps.slice(1) }, "改成分头汇总"));
  assert.equal(room.arrangeDraft(draft, "先不要改成依次接力"), undefined);
});

test("a question binds to one enabled colleague and a valid step", () => {
  const colleague = { id: "h", name: "许禾", enabled: true };
  const p = {
    participants: [colleague],
    planVersion: 3,
    revision: 12,
    plan: { nodes: [{ dependsOn: [] }, { dependsOn: [1] }] },
  };
  assert.deepEqual(room.questionFor(p, "a", "@许禾 有回函吗？", "2"), {
    step: 2,
    assignee: "h",
    question: "有回函吗？",
    planVersion: 3,
    expected: 12,
  });
  assert.throws(() => room.questionFor(p, "a", "@许禾 问题", "3"));
  p.participants.push({ ...colleague, id: "other" });
  assert.throws(() => room.questionFor(p, "a", "@许禾 问题", "1"));
  assert.equal(room.questionFor(p, "a", "回函已交", null), undefined);
});

test("line diff includes reordered, removed and inserted lines", () => {
  assert.deepEqual(
    room.changedLines("a\nb\nc", "b\na").map((r) => r.before),
    ["a", "b", "c"],
  );
  assert.equal(room.changedLines("a", "a\nb")[0].after, "b");
  assert.deepEqual(room.changedLines("a", "a"), []);
});

test("usage weights cached tokens, skips missing observations and deduplicates retried runs", () => {
  const base = { run: "a", duration: 80, status: "completed", cost: 10000, success: true };
  const calls = [
    { ...base, input: 10, cached: 4, tokens: 11, ttft: 10 },
    { ...base, input: 90, cached: 0, tokens: 120, ttft: 50 },
    { ...base, run: "b", status: "failed", tokens: null, success: false, duration: 20, ttft: null },
  ];
  const m = stats.metrics(calls);
  assert.equal(m.hitRate, "50.0%");
  assert.equal(m.reuseRate, "4.0%");
  assert.equal(m.success, "50.0%");
  assert.equal(m.duration, 50);
  assert.equal(m.tokens, 131);
  assert.equal(m.p95, 48);
  assert.equal(stats.metrics([]).hitRate, "—");
});

test("Beijing heat cells are half-open and distinguish zero from outside the period", () => {
  const now = Date.parse("2026-12-14T04:00:00+08:00");
  const calls = [now - 1, now, now + 1, now - 7 * 86400000].map((t) => ({
    at: new Date(t).toISOString(),
    tokens: 15,
  }));
  const today = stats.heatmap(calls, 1, now);
  assert.equal(today[0].requests, 1);
  assert.equal(today[1].tokens, 15);
  assert.equal(today[2].inRange, false);
  assert.equal(stats.heatmap(calls, 7, now)[2].inRange, false);
  assert.equal(stats.heatmap(calls, 30, now)[1].requests, 2);
});

test("workspace pages restore scoped analytics without routing through enterprise administration", async () => {
  const { pageFromPath } = await server.ssrLoadModule("/src/workspace-routes.ts");
  for (const path of ["/team", "/team/usage", "/team/quality", "/team/models", "/team/members"])
    assert.equal(pageFromPath(path), "team");
  assert.equal(pageFromPath("/team/unknown"), "");
  assert.equal(pageFromPath("/tools"), "tools");
  assert.equal(pageFromPath("/skills"), "skills");
  assert.equal(pageFromPath("/admin/members"), "members");
});

test("coordinator changes preserve deadlines and never infer permission changes", () => {
  const p = {
    owner: "o",
    revision: 7,
    planVersion: 2,
    plan: { nodes: [{}, {}] },
    participants: [{ name: "许禾", enabled: true, id: "h" }],
    stepCoordinators: [{ step: 2, due: "2026-12-01T12:00:00Z" }],
  };
  assert.deepEqual(room.assignCoordinator(p, "o", "把第 2 步的补件人改回许禾", "1"), {
    step: 2,
    assignee: "h",
    expected: 7,
    planVersion: 2,
    due: p.stepCoordinators[0].due,
  });
  assert.throws(() => room.assignCoordinator(p, "o", "把补件人改成许禾，审核人改成陈序", null));
  assert.throws(() => room.assignCoordinator(p, "h", "把协调人改为许禾", null));
  assert.throws(() => room.assignCoordinator(p, "o", "把补件人改成许禾", "3"));
});

test("login restores only valid versioned links and drops untrusted query parameters", async () => {
  const { loginReturnPath } = await server.ssrLoadModule("/src/review-link.ts");
  const id = "e8e29081-f12c-421f-af4d-d10742937386";
  const pathname = "/chat/" + id;
  const restore = (search) => loginReturnPath({ pathname, search, hash: "" });
  for (const q of ["?plan=2&step=3", "?view=activity", "?artifact=" + id + "&version=1"]) {
    assert.equal(restore(q + "&ignore=1"), pathname + q);
  }
  for (const q of ["?plan=0&step=3", "?step=1", "?artifact=bogus", "?view=other"])
    assert.equal(restore(q), pathname);
});

test("a merge uses one available team summarizer last, regardless of catalog order", async () => {
  const { suggestTeamPlan } = await server.ssrLoadModule("/src/capability-match.ts");
  const agent = (publishedName) => ({
    team: "t",
    publishedName,
    publishedInstructions: "核对冬季包材供应商比价",
    publishedReady: true,
    published: 1,
    publishedOperation: "text",
  });
  const agents = [agent("汇总助手"), agent("报价助手"), agent("交期助手")];
  const plan = suggestTeamPlan("冬季包材供应商比价", [{ ...agent("比价助手"), team: "other" }, ...agents], "t");
  assert.equal(plan.mode, "merge");
  assert.deepEqual(plan.agents, [agents[1], agents[2], agents[0]]);
  assert.deepEqual(suggestTeamPlan("冬季包材供应商比价", [...agents].reverse(), "t").agents, plan.agents);
  agents[0].publishedReady = false;
  assert.equal(suggestTeamPlan("冬季包材供应商比价", agents, "t").mode, "independent");
});

test("draft instructions resolve each role separately and reject an invalid pair as a whole", () => {
  const p = {
    owner: "o",
    stage: "plan",
    revision: 8,
    planVersion: 3,
    collaboration: true,
    plan: { nodes: [{}, {}] },
    participants: ["林岚", "许禾", "陈序"].map((name, i) => ({ name, id: ["o", "h", "c"][i], enabled: true })),
    stepCoordinators: [{ step: 2, member: "h", due: "2026-12-06T08:15:00Z" }],
  };
  const edit = (message) => room.assignCoordinator(p, "o", message, "2");
  const expected = {
    step: 2,
    planVersion: 3,
    expected: 8,
    assignee: "o",
    contentReviewer: "h",
    due: p.stepCoordinators[0].due,
  };
  assert.deepEqual(edit("把补件人改成林岚，审核人改成许禾"), expected);
  assert.deepEqual(edit("请将内容审核人改为许禾, 把补件人改成林岚。"), expected);
  assert.deepEqual(edit("把补件人改回许禾，审核人改回陈序"), { ...expected, assignee: "h", contentReviewer: "c" });
  assert.deepEqual(edit("审核人改成陈序"), { ...expected, assignee: "h", contentReviewer: "c" });
  assert.equal(edit("不要把补件人改成陈序"), undefined);
  assert.equal(edit("补件人改成陈序，启动"), undefined);
  assert.throws(() => edit("补件人改成林岚，审核人改为顾言"));
  p.participants.push({ name: "陈序", id: "d", enabled: true });
  assert.throws(() => edit("审核人改回陈序，补件人改成许禾"));
  assert.ok(room.isPlanSuggestion(p, "h", "改为依次接力并确认启动"));
  assert.ok(room.isPlanSuggestion(p, "c", "补件人改成林岚，审核人改为许禾"));
  assert.ok(!room.isPlanSuggestion(p, "o", "把补件人改成林岚"));
  assert.ok(!room.isPlanSuggestion(p, "h", "@林岚 请核对补件人"));
});

test("quality uses reviewed versions, counts pre-dispatch checks and never multiplies them by request retries", () => {
  const now = Date.parse("2026-12-14T04:00:00+08:00"),
    at = new Date(now).toISOString();
  const signals = [
    { run: "r", at, agent: "a", kind: "signed", total: 2 },
    { run: "r", at, agent: "b", kind: "reviewed", total: 3 },
    { run: "r", at, agent: null, kind: "hit", total: 1 },
    { run: "r", at, agent: null, kind: "miss", total: 3 },
    { run: "other", at, agent: null, kind: "blocked", total: 1 },
    { run: "other", at: new Date(now - 7 * 86400000).toISOString(), agent: null, kind: "blocked", total: 4 },
  ];
  const calls = [
    { run: "r", agentId: "a" },
    { run: "r", agentId: "a" },
  ];
  assert.deepEqual(stats.qualityMetrics(signals, calls, 7, now, false), {
    reviewed: 5,
    signed: 2,
    acceptance: "40.0%",
    searches: 4,
    hits: 1,
    hitRate: "25.0%",
    blocked: 1,
  });
  assert.deepEqual(stats.qualityMetrics(signals, calls, 7, now, true), {
    reviewed: 2,
    signed: 2,
    acceptance: "100.0%",
    searches: 4,
    hits: 1,
    hitRate: "25.0%",
    blocked: 0,
  });
  const empty = stats.qualityMetrics(signals, [], 30, now, true);
  assert.equal(empty.acceptance, "—");
  assert.equal(empty.hitRate, "—");
  assert.equal(stats.qualityMetrics(signals, calls, 30, now, false).blocked, 5);
});

test("cache savings sum priced observations in micro-CNY and distinguish no price from zero", () => {
  const call = { cost: 5, success: true };
  assert.equal(stats.metrics([call]).savings, null);
  assert.equal(stats.metrics([{ ...call, savings: 0 }]).savings, 0);
  assert.equal(stats.metrics([{ ...call, savings: 1.25 }, call, { ...call, savings: 2.75 }]).savings, 0.000004);
});

test("table diff matches by header and unique key across reordered rows", () => {
  const old = "|供应商|单价|\n|---|---|\n|乙|5|\n|甲|6|";
  const next = "明细\r\n\r\n|供应商|总价|单价|\n|---|---:|---|\n|甲|40|4|\n|乙|50|5|";
  const changed = diff(old, next);
  assert.equal(changed.paragraph, 2);
  assert.equal(changed.changed, 3);
  assert.equal(changed.columns[1].from, -1);
  assert.deepEqual(changed.rows[0].cells[2], { before: "6", after: "4" });
  const removed = diff(next, old.replace("|甲|6|", "|丙|7|"));
  assert.equal(removed.columns[2].to, -1);
  assert.equal(removed.rows[2].key, "甲");
  assert.equal(removed.rows[2].removed, true);
  assert.equal(removed.rows[1].cells[1].before, undefined);
});

test("ambiguous keys, multiple tables, invalid widths and code use line comparison", () => {
  const good = "|供应商|数量|\n|---|---|\n|甲|1|";
  for (const other of [
    good + "\n|甲|2|",
    good + "\n|乙|",
    good + "\n\n" + good,
    good.replace("数量", "供应商"),
    good.replace("供应商", "产品"),
    good.replace("甲", "甲\\|乙"),
    "```\n" + good + "\n```",
    "普通段落",
  ]) {
    assert.equal(diff(other, good), undefined);
    assert.equal(diff(good, other), undefined);
  }
});

test("upgrade recognizes a direct request and keeps role suggestions out of access grants", () => {
  const instruction = "升级为多人协作分工，请许禾核对盘点、陈序审核";
  assert.ok(room.requestsCollaboration(instruction));
  assert.ok(room.requestsCollaboration("升级为多人协作。"));
  for (const question of ["请不要升级为多人协作分工", "升级为多人协作分工？", "升级为多人协作分工前要做什么"]) {
    assert.ok(!room.requestsCollaboration(question));
  }
  const brief = "冬季包材供应商比价";
  const p = { team: "t", revision: 9, run: { general: true }, messages: [{ kind: "user", body: brief }] };
  const agents = ["报价助手", "交期助手", "汇总助手"].map((publishedName, i) => ({
    team: "t",
    publishedName,
    publishedInstructions: brief,
    publishedReady: true,
    published: 2,
    publishedOperation: "text",
    id: String(i),
  }));
  const draft = { brief, agents: ["0", "1", "2"], agentRevisions: [2, 2, 2], dependencies: [[], [], [1, 2]] };
  assert.deepEqual(room.upgradeRequest(p, agents, instruction), { expected: 9, instruction, draft });
  for (const guarded of [
    { workflowTemplate: {} },
    { deliveryCoverage: {} },
    { plan: { nodes: [], sources: [{}] } },
    { run: { general: false } },
    { suggestion: {} },
  ]) {
    assert.deepEqual(room.upgradeRequest({ ...p, ...guarded }, agents), { expected: 9, instruction: "" });
  }
});

test("receipt links resolve only the active run, step, request revision and current submitter", () => {
  const request = { step: 2, receiptRevision: 9, canSubmit: true };
  const run = { id: "r", planVersion: 4, controlRevision: 3, receiptRequests: [request] };
  const p = { owner: "lin", planVersion: 4, plan: { nodes: [{}, {}] }, run };
  const anchor = "receipt-r-2-9";
  const resolve = (value = anchor) => room.receiptStep(p, "he", value);
  assert.equal(resolve(), 2);
  for (const stale of ["receipt-other-2-9", "receipt-r-1-9", "receipt-r-2-3", "receipt-r-2-09", null])
    assert.equal(resolve(stale), undefined);
  run.planVersion++;
  assert.equal(resolve(), undefined);
  run.planVersion--;
  request.canSubmit = false;
  assert.equal(resolve(), undefined);
  request.canSubmit = true;
  request.unavailable = true;
  assert.equal(resolve(), undefined);
  run.receiptRequests = [];
  assert.equal(resolve(), undefined);
});

function basicPlan() {
  return {
    collaboration: true,
    stage: "plan",
    revision: 15,
    planVersion: 4,
    plan: {
      nodes: [[], [], [1]].map((dependsOn, index) => ({
        dependsOn,
        operation: "text",
        agent: "a" + index,
        revision: index + 1,
      })),
      options: { scenario: "采购比价", assets: ["quote-parser@1"] },
    },
  };
}

test("mount commands require exact names and do not partly apply invalid edits", () => {
  const p = basicPlan();
  assert.equal(assets.editCapabilities(p, "先不要挂载到厂价核算"), undefined);
  assert.throws(() => assets.editCapabilities(p, "挂载到厂价核算和报价"), /未识别/);
  assert.throws(() => assets.editCapabilities(p, "挂载报价单解析"), /已符合/);
  const edit = assets.editCapabilities(p, "请挂载报价单解析和到厂价核算。");
  assert.deepEqual(edit.options.assets, ["quote-parser@1", "landed-cost@1"]);
  assert.deepEqual(edit.agentRevisions, [1, 2, 3]);
  assert.deepEqual(assets.editCapabilities(p, "取消挂载报价单解析").options.assets, []);
  assert.deepEqual(p.plan.options.assets, ["quote-parser@1"]);
});

test("inline edits keep custom edges and send both version checks", () => {
  const p = basicPlan();
  const form = new FormData();
  form.set("scenario", "采购比价");
  form.set("asset", "quote-parser@1");
  form.set("arrangement", "custom");
  assert.throws(() => assets.formDraft(p, form), /执行者/);
  for (const n of p.plan.nodes) form.append("executor", n.agent + "/" + n.revision);
  assert.equal(assets.formDraft(p, form), undefined);
  form.set("scenario", "库存核查");
  const edit = assets.formDraft(p, form);
  assert.deepEqual(edit.dependencies, [[], [], [1]]);
  assert.equal(edit.expected, 15);
  assert.equal(edit.planVersion, 4);
  form.set("arrangement", "chain");
  assert.deepEqual(assets.formDraft(p, form).dependencies, [[], [1], [2]]);
});

test("inline changes do not flatten complex plans or leave active questions behind", () => {
  const p = basicPlan();
  for (const extra of [
    { workflowTemplate: {} },
    { deliveryCoverage: {} },
    { stage: "review" },
    { collaboration: false },
    { stepQuestions: [{ planVersion: 4 }] },
  ])
    assert.throws(() => assets.draftRequest({ ...p, ...extra }));
  for (const extra of [
    { toolChoice: {} },
    { operation: "xlsx" },
    { external: true },
    { lookupPhase: "search" },
    { vision: true },
  ]) {
    const other = basicPlan();
    Object.assign(other.plan.nodes[1], extra);
    assert.equal(assets.inlineDraft(other), false);
  }
  assert.equal(assets.inlineDraft({ ...p, stepQuestions: [{ planVersion: 3 }] }), true);
});

test("resupply choices cover exactly the selected input and terminal summary", () => {
  const p = basicPlan();
  Object.assign(p, {
    stage: "review",
    canReviewContent: true,
    run: { status: "completed", planVersion: p.planVersion },
    participants: [
      { id: "a", enabled: true, name: "许禾" },
      { id: "b", enabled: false, name: "陈序" },
    ],
    stepCoordinators: [
      { step: 1, member: "a" },
      { step: 2, member: "b" },
    ],
  });
  p.plan.nodes[2].dependsOn = [1, 2];
  assert.deepEqual(returnChoices(p, 3), [{ step: 1, assignee: "a", name: "许禾" }]);
  for (const extra of [
    { canReviewContent: false },
    { stage: "running" },
    { run: { status: "completed", planVersion: 1 } },
    { deliveryCoverage: {} },
  ]) {
    assert.deepEqual(returnChoices({ ...p, ...extra }, 3), []);
  }
  p.plan.nodes[1].dependsOn = [1];
  assert.deepEqual(returnChoices(p, 3), []);
  assert.deepEqual(returnChoices(p, 2), []);
});
