import { GitBranch, Plus, Users, X } from "lucide-react";
import { statusLabel, type Project } from "./client";
import { participantRole } from "./task-collaboration";

export type Invite = { key: string; email: string; role: "contributor" | "reviewer" };
export type Arrangement = "chain" | "independent" | "merge";

export function agentDependencies(count: number, arrangement: Arrangement) {
  return Array.from({ length: count }, (_, index) => {
    if (arrangement === "merge" && index === count - 1) {
      return Array.from({ length: index }, (_, parent) => parent + 1);
    }
    return arrangement === "chain" && index > 0 ? [index] : [];
  });
}

export function KickoffTeam({ invites, change, assemble, count, arrangement, setArrangement, busy }: {
  invites: Invite[]; change: (next: Invite[]) => void; assemble: () => void; count: number;
  arrangement: Arrangement; setArrangement: (value: Arrangement) => void; busy: boolean;
}) {
  function update(key: string, values: Partial<Invite>) {
    change(invites.map(item => item.key === key ? { ...item, ...values } : item));
  }
  return <fieldset disabled={busy} className="kickoff-team">
    <legend>任务分工</legend>
    <div className="kickoff-actions">
      <button type="button" onClick={() => change([...invites, { key: crypto.randomUUID(), email: "", role: "contributor" }])}>
        <Plus size={16} /> 添加同事
      </button>
      <button type="button" onClick={assemble}><GitBranch size={16} /> {count ? "调整 Agent 分工" : "组建 Agent 小组"}</button>
    </div>
    {invites.map((invite, index) => <div key={invite.key} className="kickoff-member">
      <input required type="email" placeholder="企业成员邮箱" aria-label={`成员 ${index + 1} 邮箱`} value={invite.email}
        onChange={event => update(invite.key, { email: event.target.value })} />
      <select aria-label={`成员 ${index + 1} 分工`} value={invite.role}
        onChange={event => update(invite.key, { role: event.target.value === "reviewer" ? "reviewer" : "contributor" })}>
        <option value="contributor">资料补件人</option><option value="reviewer">内容审核人</option>
      </select>
      <button type="button" aria-label={`移除成员 ${index + 1}`} onClick={() => change(invites.filter(item => item.key !== invite.key))}><X size={16} /></button>
    </div>)}
    {count > 1 && <label>Agent 之间如何交接
      <select value={arrangement} onChange={event => setArrangement(event.target.value as Arrangement)}>
        <option value="chain">依次接力，每一步接收上一步结果</option>
        <option value="independent">独立分工，各自提交成果</option>
        {count >= 3 && <option value="merge">分头处理，由最后一个 Agent 汇总</option>}
      </select>
    </label>}
    {!count && <small>也可以先发起任务，再请 AI 根据目标推荐分工。</small>}
  </fieldset>;
}

export function CollaborationBoard({ project: p, openArtifact }: { project: Project; openArtifact: (id: string) => void }) {
  const currentRun = p.run?.planVersion === p.planVersion ? p.run : null;
  const reviewer = p.participants.find(person => person.id === p.reviewer);
  return <section className="collaboration-board" aria-label="任务协作看板">
    <div className="board-heading"><h2>任务协作看板</h2><span>{statusLabel[p.stage] ?? p.stage}</span></div>
    <div className="board-columns">
      <section><h3><Users size={16} /> 人员分工</h3>
        <ul>{p.participants.map(person => <li key={person.id}><strong>{person.name}</strong>
          <small>{participantRole(p, person)}{!person.enabled && " · 已停用"}</small></li>)}</ul>
        {reviewer && <p>最终确认由 {reviewer.name} 负责</p>}
      </section>
      <section><h3><GitBranch size={16} /> Agent 分工</h3>
        {p.plan?.nodes.length ? <ol>{p.plan.nodes.map((node, index) => {
          const attempt = currentRun?.attempts.find(item => item.step === index + 1);
          const selected = node.toolChoice?.selected === 2 ? node.toolChoice : node;
          return <li key={index}><strong>{selected.name}</strong> <small>v{selected.revision} · {attempt ? statusLabel[attempt.status] ?? attempt.status : currentRun ? "等待调度" : "待执行"}</small>
            <span>{node.dependsOn.length ? "接收第 " + node.dependsOn.join("、") + " 步结果" : "从任务目标和选定资料开始"}</span></li>;
        })}</ol> : <p>等待发起人确定方案。可请 AI 规划，也可手动选择执行 Agent。</p>}
      </section>
    </div>
    {p.artifacts.length > 0 && <div className="board-results"><h3>任务成果</h3>
      {p.artifacts.map(artifact => <button type="button" key={artifact.id} onClick={() => openArtifact(artifact.id)}>
        {artifact.name} · v{artifact.version}{artifact.approved && " · 已审核"}
      </button>)}
    </div>}
  </section>;
}
