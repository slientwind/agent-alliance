import { GitBranch, Plus, X } from "lucide-react";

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

export function KickoffTeam({ invites, change, assemble, names, arrangement, setArrangement, busy }: {
  invites: Invite[]; change: (next: Invite[]) => void; assemble: () => void; names: string[];
  arrangement: Arrangement; setArrangement: (value: Arrangement) => void; busy: boolean;
}) {
  const count=names.length;
  const brief = count===1 ? names[0]+" 独立完成交付。" :
    arrangement==="merge" ? names.slice(0,-1).join("、")+" 分头处理，"+names[count-1]+" 收齐结果后汇总。" :
    arrangement==="chain" ? names.join(" → ")+"，每一步核对上一步的产出。" :
    names.join("、")+" 根据任务资料分别交付。";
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
    {count>0 && <p aria-live="polite">{brief}</p>}
    {!count && <small>也可以先发起任务，再请 AI 根据目标推荐分工。</small>}
  </fieldset>;
}
