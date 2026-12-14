import { useEffect, useState } from "react";
import { ChevronRight, MessageSquare, Inbox } from "lucide-react";
import { Link } from "react-router-dom";
import { api, statusLabel, type Summary } from "./client";
import { actionLabels, taskAnchor, type ReviewTask } from "./conversation-history";

export function useTodos(space: string, revision?: number) {
  const [result, set] = useState<{ space: string; items: ReviewTask[]; error?: string }>();
  useEffect(() => {
    if (!space) return;
    let sequence = 0;
    async function load() {
      if (document.hidden) return;
      const ticket = ++sequence;
      try {
        const items = await api<ReviewTask[]>("projects/review-inbox?space=" + encodeURIComponent(space));
        if (ticket === sequence) set({ space, items });
      } catch (e) {
        if (ticket === sequence) set({ space, items: [], error: (e as Error).message });
      }
    }
    void load();
    const timer = window.setInterval(load, 30000);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    return () => {
      ++sequence;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [space, revision]);
  return result?.space === space ? result : undefined;
}

export const prompts = [
  ["单步直出 · L0", "查华东仓安全库存缺口"],
  ["多人协作", "冬季包材供应商比价"],
  ["经营复盘", "上月各渠道经营复盘"],
];

export function phase(stage: string) {
  if (["delivered", "adopted"].includes(stage)) return "已交付";
  if (stage === "review") return "待审签";
  if (["queued", "running", "paused", "blocked", "reconcile"].includes(stage)) return "执行中";
  return "其他";
}

export function WorkbenchHome({
  projects,
  todos,
  open,
  team,
}: {
  projects: Summary[];
  todos: ReturnType<typeof useTodos>;
  open: (id: string, task?: ReviewTask) => void;
  team: boolean;
}) {
  const [filter, setFilter] = useState("全部");
  const recent = projects.filter((p) => filter === "全部" || phase(p.stage) === filter).slice(0, 5);
  return (
    <div className="wb-lower">
      <section aria-label="最近对话">
        <div>
          <h2>最近对话与任务</h2>
          <Link to="/tasks">查看全部 ↗</Link>
        </div>
        <div className="wb-filters">
          {["全部", "执行中", "待审签", "已交付"].map((f) => (
            <button type="button" key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f}
            </button>
          ))}
        </div>
        {recent.map((p) => (
          <button type="button" className="wb-item" key={p.id} onClick={() => open(p.id)}>
            <MessageSquare />
            <b>{p.title}</b>
            <small>{p.isPartial ? "已部分交付" : statusLabel[p.stage] || p.stage}</small>
            <ChevronRight />
          </button>
        ))}
        {!recent.length && <p>暂无{filter === "全部" ? "" : filter}对话</p>}
      </section>
      <section>
        <div>
          <h2>需要我处理</h2>
          <Link to="/inbox">全部待办 ↗</Link>
        </div>
        {todos?.items.slice(0, 5).map((task) => (
          <button
            className="wb-item"
            type="button"
            key={task.project + taskAnchor(task)}
            onClick={() => open(task.project, task)}
          >
            <Inbox />
            <b>
              <small>
                {actionLabels[task.kind]} · {task.name}
              </small>
              {task.title}
            </b>
            <ChevronRight />
          </button>
        ))}
        {todos?.error ? (
          <p role="alert">{todos.error}</p>
        ) : (
          !todos?.items.length && <p>{todos ? "当前没有待办" : "正在读取待办…"}</p>
        )}
      </section>
      <section className="wb-resources">
        {team && <UsageSummary space={todos?.space} />}
        <Link to="/agents">Agent 目录</Link>
        <Link to="/tools">工具目录</Link>
        <Link to="/skills">Skill 目录</Link>
        <Link to="/knowledge">知识与资料</Link>
      </section>
    </div>
  );
}

export function KnowledgePicker({ space, choose }: { space: string; choose: (reference: string) => void }) {
  const [query, search] = useState("");
  const [error, fail] = useState("");
  const [docs, set] = useState<{ id: string; title: string; contentVersion: number; parseStatus: string }[]>();
  useEffect(() => {
    let live = true;
    set(undefined);
    fail("");
    const timer = window.setTimeout(() => {
      void api<{ documents: NonNullable<typeof docs> }>(
        `spaces/${space}/knowledge/documents?status=active&q=${encodeURIComponent(query.trim())}`,
      )
        .then((r) => {
          if (live) set((r.documents || []).filter((d) => d.parseStatus === "ready"));
        })
        .catch((e) => {
          if (live) fail(e.message);
        });
    }, 150);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [space, query]);
  return (
    <>
      <label>
        查找当前空间的有效文档
        <input type="search" value={query} onChange={(e) => search(e.target.value)} />
      </label>
      {error ? (
        <p role="alert">{error}</p>
      ) : !docs ? (
        <p>正在读取…</p>
      ) : !docs.length ? (
        <p>没有匹配的可用知识。</p>
      ) : (
        docs.map((doc) => (
          <button key={doc.id} type="button" onClick={() => choose(`引用《${doc.title}》v${doc.contentVersion}`)}>
            {doc.title} · v{doc.contentVersion}
          </button>
        ))
      )}
    </>
  );
}

function UsageSummary({ space }: { space?: string }) {
  const [summary, set] = useState<{ requests: number; tokens: number }>();
  useEffect(() => {
    let live = true;
    if (space)
      void api<NonNullable<typeof summary>>(`spaces/${space}/usage-summary`)
        .then((data) => {
          if (live) set(data);
        })
        .catch(() => {
          if (live) set(undefined);
        });
    return () => {
      live = false;
    };
  }, [space]);
  return (
    <Link to="/team">
      近七天空间用量
      {summary?.requests != null && ` · ${summary.requests} 次请求 · ${summary.tokens.toLocaleString()} Token`} ↗
    </Link>
  );
}
