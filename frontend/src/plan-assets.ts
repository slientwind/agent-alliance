import type { Project } from "./client";
import { agentDependencies, type Arrangement } from "./collaboration-task";

export const scenarios = ["通用协作", "采购比价", "库存核查", "经营复盘"];
export const builtins = [
  { id: "quote-parser@1", kind: "工具", name: "报价单解析", detail: "提取供应商、含税单价、税率、运费和交期。" },
  {
    id: "inventory-view@1",
    kind: "工具",
    name: "库存只读视图",
    detail: "读取所选资料的物料、仓库和库存快照，不连接实时 ERP。",
  },
  {
    id: "landed-cost@1",
    kind: "Skill",
    name: "到厂价核算",
    detail: "按同一报价行的含税单价、运费和采购量核算到厂单价。",
  },
  { id: "monthly-review@1", kind: "Skill", name: "月报复核", detail: "核对结算口径、退款、渠道合计和环比。" },
];

export function draftOptions(p: Project) {
  return p.plan?.options ?? { scenario: "通用协作", assets: [] as string[] };
}

export function inlineDraft(p: Project) {
  return (
    p.collaboration &&
    p.stage === "plan" &&
    !!p.plan?.nodes.length &&
    !p.deliveryCoverage &&
    !p.workflowTemplate &&
    !p.stepQuestions?.some((q) => q.planVersion === p.planVersion && !q.answer) &&
    p.plan.nodes.every(
      (n) => n.operation === "text" && !n.vision && !n.lookupPhase && !n.toolChoice && !n.external,
    )
  );
}

export function arrangement(p: Project) {
  const edges = p.plan?.nodes.map((n) => n.dependsOn) ?? [];
  return (
    (["independent", "chain", "merge"] as const).find(
      (mode) => JSON.stringify(edges) === JSON.stringify(agentDependencies(edges.length, mode)),
    ) ?? "custom"
  );
}

export function draftRequest(p: Project) {
  if (!p.plan || !inlineDraft(p))
    throw new Error("请先处理待答复的问题。含检索、条件分支或交付约定的方案请用完整编辑器核对。");
  return {
    expected: p.revision,
    planVersion: p.planVersion,
    agents: p.plan.nodes.map((n) => n.agent),
    agentRevisions: p.plan.nodes.map((n) => n.revision),
    dependencies: p.plan.nodes.map((n) => n.dependsOn),
    options: draftOptions(p),
  };
}

export function editCapabilities(p: Project, text: string) {
  const match = /^(?:请)?(挂载|取消挂载|卸载)\s*(.*?)[。！!]?$/.exec(text.trim());
  if (!match) return;
  const request = draftRequest(p);
  const assets = new Set(request.options.assets);
  for (const term of match[2].split(/\s*(?:和|、|与|，|,)\s*/)) {
    const item = builtins.find((a) => a.name === term);
    if (!item) throw new Error("未识别全部工具或 Skill，分工未更改。请在微调分工中选择可用能力。");
    if (match[1] === "挂载") assets.add(item.id);
    else assets.delete(item.id);
  }
  if (assets.size === request.options.assets.length && request.options.assets.every((id) => assets.has(id)))
    throw new Error("当前挂载已符合要求，分工未更改。");
  return { ...request, options: { ...request.options, assets: [...assets] } };
}

export function formDraft(p: Project, data: FormData) {
  if (!data.has("scenario")) return;
  const request = draftRequest(p);
  const selections = data.getAll("executor").map(String);
  const mode = String(data.get("arrangement"));
  const options = { scenario: String(data.get("scenario")), assets: data.getAll("asset").map(String) };
  const sameAssets =
    options.assets.length === request.options.assets.length &&
    options.assets.every((id) => request.options.assets.includes(id));
  if (selections.length !== request.agents.length) throw new Error("请核对步骤执行者。");
  if (
    mode === arrangement(p) &&
    options.scenario === request.options.scenario &&
    sameAssets &&
    selections.every((v, i) => v === request.agents[i] + "/" + request.agentRevisions[i])
  )
    return;
  return {
    ...request,
    options,
    agents: selections.map((v) => v.split("/")[0]),
    agentRevisions: selections.map((v) => Number(v.split("/")[1])),
    dependencies:
      mode === "custom" ? request.dependencies : agentDependencies(selections.length, mode as Arrangement),
  };
}
