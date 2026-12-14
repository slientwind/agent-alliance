import type { Agent, Project } from "./client";
import { arrangement, builtins, draftOptions, scenarios } from "./plan-assets";

export function DraftFields({ project: p, agents }: { project: Project; agents: Agent[] }) {
  const choices = agents.filter(
    (a) => a.team === p.team && a.published && a.publishedReady && a.publishedTextChoice === "model",
  );
  const nodes = p.plan!.nodes;
  const mode = arrangement(p);
  const options = draftOptions(p);
  return (
    <>
      <div className="draft-fields">
        <label>
          任务场景
          <select name="scenario" defaultValue={options.scenario}>
            {scenarios.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          依赖方式
          <select name="arrangement" defaultValue={mode}>
            {mode === "custom" && <option value="custom">保留当前依赖</option>}
            {nodes.length >= 3 && <option value="merge">分头处理后汇总</option>}
            {nodes.length >= 2 && <option value="chain">依次接力</option>}
            <option value="independent">独立分工</option>
          </select>
        </label>
      </div>
      <div className="draft-fields">
        {nodes.map((n, i) => (
          <label key={i}>
            步骤 {i + 1} 执行 Agent
            <select name="executor" required defaultValue={n.agent + "/" + n.revision}>
              {!choices.some((a) => a.id === n.agent && a.published === n.revision) && (
                <option value={n.agent + "/" + n.revision}>
                  {n.name} · v{n.revision}（原版本）
                </option>
              )}
              {choices.map((a) => (
                <option key={a.id} value={a.id + "/" + a.published}>
                  {a.publishedName || a.name} · v{a.published}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
    </>
  );
}

export function DraftAssets({ project }: { project: Project }) {
  const { assets } = draftOptions(project);
  return (
    <div className="draft-assets" role="group" aria-label="挂载工具与 Skill">
      {builtins.map((a) => (
        <label key={a.id} title={a.detail}>
          <input type="checkbox" name="asset" value={a.id} defaultChecked={assets.includes(a.id)} />
          {a.name} · {a.kind} v1
        </label>
      ))}
      <small>仅处理本方案的目标和资料。表格需有列名，支持 CSV、制表符和 Markdown 表格。</small>
    </div>
  );
}
