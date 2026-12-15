import { useState, type FormEvent } from "react";
import { api } from "./client";

type Choice = { id: string; name: string; revision: number; connectorRevision: number };
type Loan = { id: string; name: string; project: string; available: boolean; expiresAt: string };

export function BusinessLoans({ base, views }: { base: string; views: Choice[] }) {
  const [loans, setLoans] = useState<Loan[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const path = base + "loans";

  async function update(change?: () => Promise<void>, message = "") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await change?.();
      setNotice(message);
      setLoans(await api<Loan[]>(path));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const view = views.find(item => item.id === data.get("view"));
    const project = String(data.get("project")).trim().match(/^(?:.*\/chat\/)?([a-f\d-]{36})(?:[?#].*)?$/i)?.[1];
    const expires = new Date(String(data.get("expires")));
    if (!project || !view || !(expires.getTime() > Date.now())) {
      setNotice("");
      setError("请填入目标对话链接或项目编号，并设置未来的截止时间。");
      return;
    }
    const id = crypto.randomUUID();
    void update(() => api(path + "/" + id, "PUT", {
      project, view: view.id, viewRevision: view.revision, connectorRevision: view.connectorRevision,
      expiresAt: expires.toISOString(),
    }), "已授权。仅限目标项目中新发起的取数任务。");
  }

  return <details className="card knowledge-panel" onToggle={event => {
    if (event.currentTarget.open) void update();
  }}>
    <summary>跨团队只读借用</summary>
    <p>仅限同时具备源团队员工行权限和目标项目访问权的成员。借用不授予写回权限。</p>
    {views.length ? <form className="knowledge-form" aria-label="授权项目借用" onSubmit={grant}>
      <label>只读视图<select name="view">{views.map(view =>
        <option key={view.id} value={view.id}>{view.name} · v{view.revision}</option>)}</select></label>
      <label>目标项目<input name="project" required placeholder="粘贴其他团队的对话链接或项目编号" /></label>
      <label>授权截止时间<input type="datetime-local" name="expires" required /></label>
      <div><button type="submit" disabled={busy}>授权只读借用</button></div>
    </form> : <p>请先发布带员工行权限的公开或内部视图。</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className="knowledge-toolbar"><h3>借用记录</h3>
      <button type="button" disabled={busy} onClick={() => void update()}>刷新授权</button></div>
    {!loans.length && !busy && !error && <p>暂无有效期内的授权。</p>}
    <ul className="knowledge-entries">{loans.map(item => <li key={item.id}>
      <strong>{item.name}</strong> · 项目 {item.project}
      <p>{item.available ? "只读" : "授权条件已变化，请撤销后重新核对"} · 截至 {new Date(item.expiresAt).toLocaleString()}</p>
      <button type="button" disabled={busy} onClick={() => void update(
        () => api(path + "/" + item.id, "DELETE"), "已撤销，未执行的取数将被阻止。",
      )}>撤销借用</button>
    </li>)}</ul>
  </details>;
}
