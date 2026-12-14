import { agentDependencies } from "./collaboration-task";
import { suggestTeamPlan } from "./capability-match";
import type { Agent, Project } from "./client";
import type { PlanDraft } from "./plan-editor";

export function requestsCollaboration(message: string) {
  return /^升级为多人协作(?:分工)?(?:[，,]\s*请[^\n]{1,300})?[。！!]?$/.test(message.trim());
}

export function upgradeRequest(p: Project, available: Agent[], instruction = "") {
  const request = { expected: p.revision, instruction };
  if (
    p.workflowTemplate ||
    p.deliveryCoverage ||
    p.plan?.nodes.length ||
    p.plan?.sources.length ||
    p.plan?.preferences.length ||
    p.suggestion ||
    (p.run && !p.run.general)
  )
    return request;
  const brief = p.plan?.brief || p.messages.find((m) => m.kind === "user")?.body || p.title;
  const { agents, mode } = suggestTeamPlan(brief, available, p.team);
  if (!agents.length) return request;
  return {
    ...request,
    draft: {
      brief,
      agents: agents.map((a) => a.id),
      agentRevisions: agents.map((a) => a.published),
      dependencies: agentDependencies(agents.length, mode),
    },
  };
}

export function arrangeDraft(draft: PlanDraft, message: string) {
  const match = /^(?:请)?(?:改为|改成|调整为)?(依次接力|分头汇总|独立分工)[。！!]?$/.exec(message.trim());
  if (!match) return;
  const mode = match[1] === "依次接力" ? "chain" : match[1] === "分头汇总" ? "merge" : "independent";
  if (draft.steps.length < (mode === "merge" ? 3 : 2)) throw new Error("请先在微调分工中补齐执行步骤。");
  if (draft.steps.some((s) => s.toolChoice || s.operation === "aggregate"))
    throw new Error("此方案包含条件选择或汇总工具，请在微调分工中逐步核对依赖。");
  const edges = agentDependencies(draft.steps.length, mode);
  return {
    ...draft,
    steps: draft.steps.map((step, i) => ({
      ...step,
      inputs: edges[i].map((parent) => draft.steps[parent - 1].key),
    })),
  };
}

// Resolve the inbox link against the current request, never just the ordinal.
export function receiptStep(p: Project, actor: string, anchor: string | null) {
  const run = p.run;
  if (!anchor?.startsWith("receipt-") || !run || run.planVersion !== p.planVersion) return;
  const pending = run.receiptRequests ?? (run.receiptRequest ? [run.receiptRequest] : []);
  return pending.find((r) => !r.unavailable && (r.canSubmit ?? p.owner === actor) &&
    r.step > 0 && p.plan?.nodes[r.step - 1] &&
    anchor === `receipt-${run.id}-${r.step}-${r.receiptRevision ?? run.controlRevision}`)?.step;
}

export function questionFor(p: Project, actor: string, message: string, selected: string | null) {
  const mention = /^@([^\s]+)\s+([\s\S]+)$/.exec(message.trim());
  const nodes = p.plan?.nodes ?? [];
  if (!mention || !nodes.length) return;
  const matches = p.participants.filter((m) => m.enabled && m.id !== actor && m.name === mention[1]);
  if (matches.length !== 1) throw new Error("请使用唯一的任务成员姓名，或在步骤详情中指定答复人。");
  const step = selected
    ? Number(selected)
    : nodes.length === 1
      ? 1
      : nodes.findIndex((n) => !n.dependsOn.length) + 1;
  if (!Number.isInteger(step) || step < 1 || step > nodes.length) throw new Error("请先选择当前方案中的步骤。");
  return {
    step,
    assignee: matches[0].id,
    planVersion: p.planVersion,
    expected: p.revision,
    question: mention[2].trim(),
  };
}

export function changedLines(previous: string, current: string) {
  const left = previous.split("\n"),
    right = current.split("\n");
  return Array.from({ length: Math.max(left.length, right.length) }, (_, index) => ({
    number: index + 1,
    before: left[index],
    after: right[index],
  })).filter((row) => row.before !== row.after);
}

export function isPlanSuggestion(p: Project, actor: string, message: string) {
  return (
    p.collaboration &&
    actor !== p.owner &&
    ["brief", "plan"].includes(p.stage) &&
    /^(?:请)?(?:把|将)?(?:第\s*[1-9]\d*\s*步的?)?(?:(?:补件人|协调人|(?:内容)?审核人)改|挂载|卸载|取消挂载|确认(?:分工并)?启动|(?:改为|改成|调整为)?(?:依次接力|分头汇总|独立分工))/.test(
      message.trim(),
    )
  );
}

// Match the whole instruction before resolving either role. An ambiguous
// name, missing member or stale step must never produce a partial update.
export function assignCoordinator(p: Project, actor: string, message: string, selected: string | null) {
  const clauses = message
    .trim()
    .replace(/[。！!]$/, "")
    .split(/\s*[,，]\s*/);
  if (clauses.length > 2) return;
  let assignee: string | undefined, reviewer: string | undefined, ordinal: string | undefined;
  for (const clause of clauses) {
    const supply =
      /^(?:请)?(?:把|将)?(?:第\s*([1-9]\d*)\s*步的?)?(?:补件人|协调人)改(?:为|成|回)([^，,。！？!?\s]+)$/.exec(
        clause,
      );
    const review = /^(?:请)?(?:把|将)?(?:内容)?审核人改(?:为|成|回)([^，,。！？!?\s]+)$/.exec(clause);
    if (supply && !assignee) {
      ordinal = supply[1];
      assignee = supply[2];
    } else if (review && !reviewer) reviewer = review[1];
    else return;
  }
  if (actor !== p.owner) throw new Error("只有发起人可以调整步骤分工。");
  if (reviewer && p.stage !== "plan") throw new Error("请在分工草案中调整内容审核人。");
  const step = Number(ordinal || selected || 1);
  if (!Number.isSafeInteger(step) || step < 1 || !p.plan?.nodes[step - 1])
    throw new Error("请先核对分工方案中的步骤。");
  const resolve = (name: string) => {
    const people = p.participants.filter((m) => m.enabled && m.name === name);
    if (people.length !== 1) throw new Error("请在微调分工中选择唯一的任务成员。");
    return people[0].id;
  };
  const prior = p.stepCoordinators?.find((c) => c.step === step);
  return {
    expected: p.revision,
    planVersion: p.planVersion,
    step,
    assignee: assignee ? resolve(assignee) : (prior?.member ?? p.owner),
    due: prior?.due ?? null,
    ...(reviewer ? { contentReviewer: resolve(reviewer) } : {}),
  };
}
