import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createServer } from "vite";

let server, room, stats;
before(async () => {
  server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true },
    server: { middlewareMode: true, ws: false },
  });
  room = await server.ssrLoadModule("/src/room-actions.ts");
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
  assert.equal(room.assignCoordinator(p, "o", "把补件人改成许禾，审核人改成陈序", null), undefined);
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
  agents[0].publishedReady = false;
  assert.equal(suggestTeamPlan("冬季包材供应商比价", agents, "t").mode, "independent");
});
