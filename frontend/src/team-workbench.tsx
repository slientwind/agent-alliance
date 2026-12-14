import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { api } from "./client";
import { dateLabel, dayNumber, heatmap, metrics, qualityMetrics, type Call, type Signal } from "./team-metrics";

type Board = {
  role: string;
  lead: boolean;
  revision: number;
  primary: string | null;
  fallback: string | null;
  limit: number | null;
  spent: number;
  held: number;
  active: number;
  queued: number;
  pending: number;
  models: { id: string; name: string }[];
  members: { id: string; name: string; role: string; lead: boolean }[];
  calls: Call[];
  signals: Signal[];
};
const tabs = [
  ["/team", "运行总览"],
  ["/team/usage", "用量与预算"],
  ["/team/quality", "执行质量"],
  ["/team/models", "模型配置"],
  ["/team/members", "团队成员"],
];
const ms = (value: number | null) => (value == null ? "—" : value.toLocaleString() + " ms");

function CallList({ calls }: { calls: Call[] }) {
  const [count, show] = useState(20);
  return (
    <div>
      {!calls.length && <p>当前范围暂无请求</p>}
      {calls.slice(0, count).map((c, i) => (
        <div className="team-call" key={i}>
          <span>{new Date(c.at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</span>
          <b>
            {c.agent} · {c.model}
          </b>
          <span>
            {c.tokens ?? "—"} Token · {ms(c.ms)}
          </span>
          <span>
            {c.success ? "成功" : c.failure ? "失败" : "未完成"}
            {c.fallback && " · 回退"}
          </span>
          <details>
            <summary>请求详情</summary>
            <p>
              输入 {c.input ?? "—"} Token · 缓存读取 {c.cached ?? "—"} Token · 首个 Token {ms(c.ttft)}
            </p>
            <p>
              估算费用 {c.undisclosed ? "未披露" : "¥" + (c.cost / 1e6).toFixed(6)}
              {c.providerStatus != null && " · 服务响应 " + c.providerStatus}
              {c.failure && !c.providerStatus && " · 未收到成功结果"}
            </p>
          </details>
          {c.project && <Link to={"/chat/" + c.project}>查看对话</Link>}
        </div>
      ))}
      {calls.length > count && <button onClick={() => show(count + 20)}>更多请求</button>}
    </div>
  );
}

function HeatDetails({ slot, calls, close }: { slot: number; calls: Call[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const hour = (slot % 6) * 4;
  return (
    <dialog ref={dialog} className="team-detail" aria-label="时段请求明细" onClose={close}>
      <button type="button" onClick={() => dialog.current?.close()}>
        关闭明细
      </button>
      <h2>
        周{"一二三四五六日"[Math.floor(slot / 6)]} {hour} 至 {hour + 4} 时 · 北京时间
      </h2>
      <p>
        {calls.length} 次请求 · {metrics(calls).tokens.toLocaleString()} Token
      </p>
      <CallList calls={calls} />
    </dialog>
  );
}
export function TeamWorkbench({
  space,
  reportBudget,
}: {
  space: string;
  reportBudget: (value?: { space: string; text: string }) => void;
}) {
  const [board, set] = useState<Board>();
  const [revision, reload] = useState(0);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const [params, change] = useSearchParams();
  const path = useLocation().pathname.replace(/\/$/, "");
  const [heat, setHeat] = useState<"tokens" | "requests">("requests");
  const [trend, setTrend] = useState<"tokens" | "requests" | "cost">("tokens");
  const [reuse, toggle] = useState(false);
  const [editing, edit] = useState(false);
  const [selected, choose] = useState<number>();
  const [byAgent, group] = useState(false);
  const base = "spaces/" + space;
  useEffect(() => {
    if (board)
      reportBudget({
        space,
        text: board.spent.toLocaleString() + " 已用 / " + (board.limit?.toLocaleString() ?? "未设上限"),
      });
    return () => reportBudget();
  }, [space, board, reportBudget]);
  useEffect(() => {
    choose(undefined);
    edit(false);
    notify("");
    fail("");
  }, [path]);
  useEffect(() => {
    const refresh = () => reload((r) => r + 1);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  useEffect(() => {
    let live = true;
    fail("");
    api<Board>(base + "/workbench")
      .then((data) => {
        if (live) set(data);
      })
      .catch((e) => {
        if (live) {
          set(undefined);
          fail(e.message);
        }
      });
    return () => {
      live = false;
    };
  }, [base, revision, path]);
  async function save(path: string, data: unknown) {
    wait(true);
    fail("");
    notify("");
    try {
      await api(base + path, "PUT", data);
      reload((r) => r + 1);
      notify("设置已保存");
      edit(false);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function routing(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const primary = form.get("primary"),
      fallback = form.get("fallback");
    if (fallback && (!primary || fallback === primary)) {
      fail(primary ? "默认模型与备用模型需要不同" : "请先选择默认执行模型");
      return;
    }
    void save("/routing", {
      primary,
      fallback,
      limit: Number(form.get("limit")) || null,
      expected: board!.revision,
    });
  }
  const days = [1, 7, 30].find((d) => d === Number(params.get("days"))) ?? 7;
  const now = Date.now(),
    today = dayNumber(now);
  const filter = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    change(next);
    choose(undefined);
  };
  const model = params.get("model"),
    agent = params.get("agent");
  const calls =
    board?.calls.filter(
      (c) =>
        dayNumber(Date.parse(c.at)) > today - days &&
        (!model || (c.modelId ?? "other") === model) &&
        (!agent || (c.agentId ?? "other") === agent),
    ) ?? [];
  const m = metrics(calls),
    cells = heatmap(calls, days, now);
  const outcomes = qualityMetrics(board?.signals ?? [], calls, days, now, Boolean(model || agent));
  const overview = path === "/team";
  const slow = calls
    .filter((c) => c.ms != null)
    .sort((a, b) => b.ms! - a.ms!)
    .slice(0, overview ? 3 : 10);
  const chips = [
    ["days", days !== 7 ? (days === 1 ? "今天" : "近 30 天") : ""],
    ["model", model ? board?.calls.find((c) => (c.modelId ?? "other") === model)?.model || "原模型" : ""],
    ["agent", agent ? board?.calls.find((c) => (c.agentId ?? "other") === agent)?.agent || "原 Agent" : ""],
  ];
  const daily = Array.from({ length: days }, (_, i) => today - days + 1 + i).map((date) => ({
    date,
    value: metrics(calls.filter((c) => dayNumber(Date.parse(c.at)) === date))[trend],
  }));
  const peak = Math.max(1, ...daily.map((d) => d.value));
  const maximum = Math.max(1, ...cells.map((c) => c[heat]));
  const share = new Map<string, number>();
  for (const c of calls) {
    const name = byAgent ? c.agent : c.model;
    share.set(name, (share.get(name) || 0) + c.cost);
  }
  const quality = path === "/team/quality";
  return (
    <div className="team-board">
      <nav className="row agent-space-navigation" aria-label="团队管理">
        {tabs.map(([to, name]) => (
          <Link
            key={to}
            aria-current={path === to ? "page" : undefined}
            to={{ pathname: to, search: params.toString() }}
          >
            {name}
          </Link>
        ))}
      </nav>
      {error && (
        <p role="alert">
          {error} <button onClick={() => reload((r) => r + 1)}>重新读取</button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!board ? (
        !error && <p>正在读取团队运行数据…</p>
      ) : path === "/team/models" ? (
        <form key={board.revision} onSubmit={routing}>
          <h2>模型配置</h2>
          <p>当前团队 · 后续运行的通用档位生效。月度上限控制模型网关请求。</p>
          {board.role === "space_admin" && !editing && (
            <button
              type="button"
              onClick={() => {
                edit(true);
                notify("");
              }}
            >
              编辑配置
            </button>
          )}
          <fieldset disabled={busy || !editing || board.role !== "space_admin"}>
            {(["primary", "fallback"] as const).map((key) => (
              <label key={key}>
                {key === "primary" ? "主模型" : "备用模型"}
                <select name={key} defaultValue={board[key] ?? ""}>
                  <option value="">{key === "primary" ? "继承企业路由" : "不单独指定"}</option>
                  {board[key] && !board.models.some((m) => m.id === board[key]) && (
                    <option value={board[key]!}>原模型已不可用</option>
                  )}
                  {board.models.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            <label>
              月度 Token 上限
              <input
                name="limit"
                type="number"
                min="1"
                max={Number.MAX_SAFE_INTEGER}
                defaultValue={board.limit ?? ""}
                placeholder="留空表示不单独限制"
              />
            </label>
            {editing && board.role === "space_admin" && (
              <div className="row">
                <button className="primary">保存配置</button>
                <button
                  type="reset"
                  onClick={() => {
                    edit(false);
                    fail("");
                  }}
                >
                  取消
                </button>
              </div>
            )}
          </fieldset>
          {board.role !== "space_admin" && <p>成员只读，仅空间管理员可编辑</p>}
        </form>
      ) : path === "/team/members" ? (
        <section>
          <h2>团队成员</h2>
          {!board.lead && <p>仅团队负责人可调整管理员权限</p>}
          {board.members.map((person) => (
            <form
              key={person.id + person.role}
              className="team-call"
              onSubmit={(event) => {
                event.preventDefault();
                const reason = new FormData(event.currentTarget).get("reason");
                void save("/roles/" + person.id, {
                  previous: person.role,
                  role: person.role === "member" ? "space_admin" : "member",
                  reason,
                });
              }}
            >
              <b>{person.name}</b>
              <span>{person.lead ? "团队负责人" : person.role === "space_admin" ? "空间管理员" : "普通成员"}</span>
              {board.lead && !person.lead && (
                <>
                  <input
                    name="reason"
                    aria-label={person.name + "的变更原因"}
                    placeholder="变更原因"
                    maxLength={1000}
                    required
                  />
                  <button disabled={busy}>{person.role === "member" ? "设为管理员" : "撤销管理权限"}</button>
                </>
              )}
            </form>
          ))}
        </section>
      ) : (
        <>
          <div className="row">
            <select aria-label="统计周期" value={days} onChange={(e) => filter("days", e.target.value)}>
              <option value="1">今天</option>
              <option value="7">近七天</option>
              <option value="30">近三十天</option>
            </select>
            {(["model", "agent"] as const).map((key) => (
              <select
                aria-label={key === "model" ? "模型" : "Agent"}
                key={key}
                value={params.get(key) || ""}
                onChange={(e) => filter(key, e.target.value)}
              >
                <option value="">全部{key === "model" ? "模型" : " Agent"}</option>
                {[
                  ...new Map(
                    board.calls.map((c) => [c[key === "model" ? "modelId" : "agentId"] ?? "other", c[key]]),
                  ),
                ].map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            ))}
            <small>北京时间</small>
            {chips.map(
              ([key, label]) =>
                label && (
                  <button type="button" key={key} aria-label={"清除筛选 " + label} onClick={() => filter(key, "")}>
                    {label} ×
                  </button>
                ),
            )}
          </div>
          <div className="team-stats">
            {(quality
              ? [
                  ["首个 Token P50", ms(m.p50)],
                  ["首个 Token P95", ms(m.p95)],
                  ["请求可靠性", m.reliability],
                  ["平均任务耗时", ms(m.duration)],
                ]
              : [
                  overview ? ["审核采纳率", outcomes.acceptance] : ["请求次数", m.requests],
                  ["总 Token", m.tokens.toLocaleString()],
                  ["估算费用", "¥" + m.cost.toFixed(4)],
                  ["任务成功率", m.success],
                ]
            ).map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
          {overview && (
            <section aria-label="交付漏斗">
              <h2>交付漏斗</h2>
              <p>
                已审核 {outcomes.reviewed} 版 · 已签收 {outcomes.signed} 版 · 待签收{" "}
                {outcomes.reviewed - outcomes.signed} 版
              </p>
              <small>按审核时间统计，同一成果版本多次交付只计一次。</small>
            </section>
          )}
          {(overview || quality) && (
            <section aria-label="知识与数据保护">
              <h2>知识与数据保护</h2>
              <p>
                知识命中率 {outcomes.hitRate} · {outcomes.hits} 次命中 / {outcomes.searches} 次检索
              </p>
              <p>DLP 拦截 {outcomes.blocked} 次</p>
              <small>统计团队助手检索和外发检查。选择模型或 Agent 后仅统计关联运行。</small>
            </section>
          )}
          {quality ? (
            <>
              <section>
                <h2>异常请求</h2>
                <CallList calls={calls.filter((c) => c.failure)} />
              </section>
            </>
          ) : (
            <>
              <section>
                <h2>每日趋势</h2>
                <div className="row">
                  {(["tokens", "cost", "requests"] as const).map((key, i) => (
                    <button key={key} aria-pressed={trend === key} onClick={() => setTrend(key)}>
                      {["Token", "费用", "请求"][i]}
                    </button>
                  ))}
                </div>
                <div className="team-bars">
                  {daily.map((d) => (
                    <div key={d.date} title={dateLabel(d.date) + " · " + d.value}>
                      <small>{d.value.toLocaleString()}</small>
                      <i style={{ height: 2 + (95 * d.value) / peak }} />
                      <small>{dateLabel(d.date)}</small>
                    </div>
                  ))}
                </div>
              </section>
              <section>
                <h2>缓存效率</h2>
                <p>按调用时单价估算节省 {m.savings == null ? "—" : "¥" + m.savings.toFixed(6)}</p>
                <button aria-pressed={!reuse} onClick={() => toggle(false)}>
                  请求命中率
                </button>
                <button aria-pressed={reuse} onClick={() => toggle(true)}>
                  Token 复用率
                </button>
                <p>
                  {reuse
                    ? m.reuseRate + " · 缓存读取 Token / 总输入 Token"
                    : m.hitRate + " · 读取缓存的请求 / 有输入的请求"}
                </p>
              </section>
              <section>
                <h2>使用热力图</h2>
                <button aria-pressed={heat === "requests"} onClick={() => setHeat("requests")}>
                  请求次数
                </button>
                <button aria-pressed={heat === "tokens"} onClick={() => setHeat("tokens")}>
                  总 Token
                </button>
                <div className="team-heat">
                  <span />
                  {[0, 4, 8, 12, 16, 20].map((h) => (
                    <small key={h}>
                      {h}–{h + 4} 时
                    </small>
                  ))}
                  {Array.from("一二三四五六日").map((name, i) => (
                    <div key={name}>
                      <small>周{name}</small>
                      {cells.slice(i * 6, i * 6 + 6).map((cell, j) => (
                        <button
                          key={j}
                          disabled={!cell.inRange}
                          aria-pressed={selected === i * 6 + j}
                          aria-label={`周${name} ${4 * j} 至 ${4 * j + 4} 时 · ${cell[heat]}`}
                          onClick={() => choose(i * 6 + j)}
                          style={{ background: `rgba(56,126,210,${0.04 + (0.48 * cell[heat]) / maximum})` }}
                        >
                          {cell.inRange ? cell[heat] : "—"}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
                {selected != null && cells[selected].inRange && (
                  <HeatDetails slot={selected} calls={cells[selected].calls} close={() => choose(undefined)} />
                )}
              </section>
              <section>
                <h2>费用构成</h2>
                <button aria-pressed={!byAgent} onClick={() => group(false)}>
                  按模型
                </button>
                <button aria-pressed={byAgent} onClick={() => group(true)}>
                  按 Agent
                </button>
                {[...share].map(([name, cost]) => (
                  <p key={name}>
                    {name} · ¥{(cost / 1e6).toFixed(4)}
                  </p>
                ))}
              </section>
            </>
          )}
          {(overview || quality) && (
            <section>
              <h2>慢运行 · 按请求耗时</h2>
              <CallList calls={slow} />
            </section>
          )}
          <section>
            <h2>全团队当前协作</h2>
            <p>
              执行中 {board.active} 步 · 排队 {board.queued} 步 · 待答复 {board.pending} 项
            </p>
            <Link to="/inbox">查看我的待办</Link>
          </section>
          <section>
            <h2>团队自然月预算</h2>
            <p>
              网关已用 {board.spent} · 预留 {board.held} · 上限 {board.limit ?? "未单独设置"}
            </p>
            <Link to={"/team/models?" + params.toString()}>模型配置</Link>
          </section>
        </>
      )}
    </div>
  );
}
