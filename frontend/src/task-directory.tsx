import { useEffect, useState } from "react";
import { api, statusLabel, type Summary } from "./client";
import { roleLabels } from "./task-collaboration";

type SharedTask = {
  id: string;
  title: string;
  space: string;
  stage: string;
  role: keyof typeof roleLabels;
  people: number;
  steps: number;
  spaceId: string;
  questions: number;
  receipts: number;
  dispatchWaits: number;
  overdue: number;
};
const hasWait = (task: SharedTask) =>
  task.questions > 0 ||
  task.receipts > 0 ||
  task.dispatchWaits > 0 ||
  ["blocked", "reconcile", "failed"].includes(task.stage);

export function TaskDirectory({ open, initialSpace = "", conversations = [] }: { conversations?: Summary[]; initialSpace?: string; open: (id: string) => void }) {
  const [tasks, setTasks] = useState<SharedTask[]>();
  const [role, setRole] = useState("");
  const [space, setSpace] = useState(initialSpace);
  const [exceptions, setExceptions] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let sequence = 0;
    async function read() {
      if (document.hidden) return;
      const ticket = ++sequence;
      try {
        const next = await api<SharedTask[]>("collaboration-tasks" + (initialSpace ? "?space=" + encodeURIComponent(initialSpace) : ""));
        if (ticket === sequence) {
          setTasks(next);
          setError("");
        }
      } catch (problem) {
        if (ticket === sequence) {
          setTasks(undefined);
          setError((problem as Error).message);
        }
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
  }, [initialSpace]);
  const spaces = Array.from(
    new Map(tasks?.map((task) => [task.spaceId, task.space])).entries(),
  );
  const scoped = tasks?.filter(
    (task) =>
      (!space || task.spaceId === space) && (!role || task.role === role),
  );
  const waiting = scoped?.filter(hasWait) ?? [];
  const overdue = waiting.reduce((sum, task) => sum + (task.overdue || 0), 0);
  const visible = exceptions ? waiting : scoped;
  const shared = new Set(tasks?.map(task => task.id));
  const instant = !role && !exceptions && tasks
    ? conversations.filter(c => c.spaceId === space && !shared.has(c.id))
    : [];
  return (
    <section className="task-directory" aria-label="我参与的任务">
      {!initialSpace && spaces.length > 1 && (
        <label>
          团队空间{" "}
          <select value={space} onChange={(e) => setSpace(e.target.value)}>
            <option value="">全部空间</option>
            {spaces.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        我的分工{" "}
        <select value={role} onChange={(event) => setRole(event.target.value)}>
          <option value="">全部分工</option>
          {Object.entries(roleLabels).map(([value, name]) => (
            <option key={value} value={value}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {scoped && scoped.length > 0 && (
        <details
          key={space + "-" + role}
          open={scoped.length >= 5 || undefined}
        >
          <summary>
            待处理任务 {waiting.length} 项
            {overdue > 0 && " · 逾期事项 " + overdue + " 条"}
          </summary>
          <label>
            <input
              type="checkbox"
              checked={exceptions}
              onChange={(e) => setExceptions(e.target.checked)}
            />
            只看待处理任务
          </label>
        </details>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !visible ? (
        <p role="status">正在读取任务…</p>
      ) : visible.length || instant.length ? (
        <ul>
          {visible.map((task) => (
            <li key={task.id}>
              <button type="button" onClick={() => open(task.id)}>
                <strong>{task.title}</strong>
                <span>{statusLabel[task.stage] ?? task.stage}</span>
                <small>
                  {task.space} · {roleLabels[task.role]} · {task.people} 人 ·{" "}
                  {task.steps} 个 Agent 步骤
                </small>
                {hasWait(task) && (
                  <small>
                    {[
                      task.questions > 0 && task.questions + " 条待答复",
                      task.receipts > 0 && task.receipts + " 步等原件",
                      task.dispatchWaits > 0 &&
                        task.dispatchWaits + " 步等待派发条件",
                      task.overdue > 0 && task.overdue + " 条逾期",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
              </button>
            </li>
          ))}
          {instant.map(c => <li key={c.id}><button type="button" onClick={() => open(c.id)}>
            <strong>{c.title}</strong><span>{statusLabel[c.stage] ?? c.stage}</span>
          </button></li>)}
        </ul>
      ) : (
        <p>
          {exceptions
            ? "当前范围内的任务都没有待处理异常。"
            : role
              ? "当前没有这项分工的任务。"
              : "当前空间暂无对话。"}
        </p>
      )}
    </section>
  );
}
