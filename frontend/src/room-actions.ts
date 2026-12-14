import { agentDependencies } from "./collaboration-task";
import type { Project } from "./client";
import type { PlanDraft } from "./plan-editor";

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

// A step coordinator is not a reviewer. Do not silently change permissions
// or partially apply requests containing more than one responsibility.
export function assignCoordinator(p: Project, actor: string, message: string, selected: string | null) {
  const match =
    /^(?:请)?(?:把|将)?(?:第\s*([1-9]\d*)\s*步的?)?(?:补件人|协调人)改(?:为|成|回)([^，,。！？!?\s]+)[。！!]?$/.exec(
      message.trim(),
    );
  if (!match) return;
  if (actor !== p.owner) throw new Error("只有发起人可以调整步骤分工。");
  const step = Number(match[1] || selected || 1);
  if (!Number.isSafeInteger(step) || step < 1 || !p.plan?.nodes[step - 1])
    throw new Error("请先核对分工方案中的步骤。");
  const people = p.participants.filter((m) => m.enabled && m.name === match[2]);
  if (people.length !== 1) throw new Error("请在步骤详情中选择唯一的协调人。");
  return {
    expected: p.revision,
    planVersion: p.planVersion,
    step,
    assignee: people[0].id,
    due: p.stepCoordinators?.find((c) => c.step === step)?.due ?? null,
  };
}
