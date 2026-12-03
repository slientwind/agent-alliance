import { useEffect, useState } from "react";
import { api, statusLabel } from "./client";
import { roleLabels } from "./task-collaboration";

type SharedTask = { id: string; title: string; space: string; stage: string; role: keyof typeof roleLabels; people: number; steps: number };

export function TaskDirectory({ open }: { open: (id: string) => void }) {
  const [tasks, setTasks] = useState<SharedTask[]>();
  const [role, setRole] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let sequence = 0;
    async function read() {
      if (document.hidden) return;
      const ticket = ++sequence;
      try {
        const next = await api<SharedTask[]>("collaboration-tasks");
        if (ticket === sequence) { setTasks(next); setError(""); }
      } catch (problem) {
        if (ticket === sequence) { setTasks(undefined); setError((problem as Error).message); }
      }
    }
    void read();
    const timer = window.setInterval(read, 15000);
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      sequence++;
      window.clearInterval(timer);
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, []);
  const visible = tasks?.filter(task => !role || task.role === role);
  return <section className="task-directory" aria-label="我参与的任务">
    <label>我的分工 <select value={role} onChange={event => setRole(event.target.value)}>
      <option value="">全部分工</option>
      {Object.entries(roleLabels).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
    </select></label>
    {error ? <p role="alert">{error}</p> : !visible ? <p role="status">正在读取任务…</p> : visible.length ?
      <ul>{visible.map(task => <li key={task.id}>
        <button type="button" onClick={() => open(task.id)}>
          <strong>{task.title}</strong><span>{statusLabel[task.stage] ?? task.stage}</span>
          <small>{task.space} · {roleLabels[task.role]} · {task.people} 人 · {task.steps} 个 Agent 步骤</small>
        </button>
      </li>)}</ul> : <p>{role ? "当前没有这项分工的任务。" : "团队成员邀请你后，任务会出现在这里。也可以进入团队空间发起协作任务。"}</p>}
  </section>;
}
