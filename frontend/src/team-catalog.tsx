import { useEffect, useState, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { api } from "./client";
import "./team-catalog.css";

type Kind = "agent" | "skill" | "mcp";
type Candidate = {
  id: string;
  name: string;
  source: string;
  version: string;
  digest: string;
  homepage: string;
  license: string;
  description: string;
  bundled: boolean;
  blocked: boolean;
};
type CatalogRequest = {
  item: Candidate;
  id: string;
  state: "approved" | "pending" | "returned" | "revoked";
  reason: string;
  verified: boolean;
  requester: string;
};
type Catalog = { items: Candidate[]; records: CatalogRequest[]; role: string; canSync: boolean };
type Source = { id: string; kind: string; name: string; revision: number; enabled: boolean };
const sources = { agent: "a2a_directory", skill: "skills_git", mcp: "mcp_registry" };
const states = { pending: "待准入", approved: "团队已准入", returned: "已退回", revoked: "核验已失效" };

export function TeamCatalog({ space, kind, view }: { space: string; kind: Kind; view: string }) {
  const path = "spaces/" + space + "/catalog/" + kind;
  const [, setParams] = useSearchParams();
  const [catalog, setCatalog] = useState<Catalog>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [confirmed, setConfirmed] = useState("");
  const [reason, setReason] = useState("");
  const [selected, setSelected] = useState("");
  const [available, setAvailable] = useState<Source[]>([]);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    let active = true;
    api<Catalog>(path)
      .then(async (data) => {
        if (!active || !Array.isArray(data?.items)) return;
        setCatalog(data);
        if (view === "ecosystem" && data.canSync) {
          const list = await api<Source[]>("admin/ecosystem/sources");
          if (active) setAvailable(list.filter((x) => x.kind === sources[kind] && x.enabled));
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
      alive.current = false;
    };
  }, [path, view, kind]);
  async function run(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function nominate(item: Candidate) {
    void run(async () => {
      await api(path, "POST", { id: item.id, digest: item.digest });
      if (alive.current) setParams({ view: "records" });
    });
  }
  function decide(record: CatalogRequest, action: "approved" | "returned") {
    void run(async () => {
      await api(path + "/" + record.id, "POST", {
        digest: record.item.digest,
        action,
        confirmed: confirmed === record.id,
        reason: action === "returned" ? reason.trim() : "",
      });
      setCatalog(await api<Catalog>(path));
      setConfirmed("");
      setReason("");
      setNotice(states[action]);
    });
  }
  const fallback = catalog?.items.some((x) => !x.bundled) ? "上次扫描结果与随附快照" : "随附的来源快照";
  function sync() {
    const source = available.find((s) => s.id === selected) ?? available[0];
    if (!source) {
      setNotice("未配置可用扫描源，当前显示" + fallback + "。");
      return;
    }
    void run(async () => {
      setNotice("正在同步 " + source.name + "，可继续查看已有条目。");
      try {
        const job = await api<{ id: string }>(
          "admin/ecosystem/sources/" + source.id + "/scan",
          "POST",
          { expected: source.revision },
          { "Idempotency-Key": crypto.randomUUID() },
        );
        for (let i = 0; i < 25; i++) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          if (!alive.current) return;
          const result = await api<{ status: string }>("admin/ecosystem/manual/" + job.id);
          if (result.status === "completed") {
            setCatalog(await api<Catalog>(path));
            setNotice("已更新扫描结果，已准入的版本保持不变。");
            return;
          }
          if (["failed", "skipped"].includes(result.status)) throw new Error();
        }
        setNotice("扫描仍在后台执行。稍后重新打开在线发现查看结果。");
      } catch {
        setNotice("同步失败，当前显示" + fallback + "。请核对扫描源或稍后重试。");
      }
    });
  }
  if (!catalog) return error ? <p role="alert">{error}</p> : null;
  const discovery = view === "ecosystem";
  const history = view === "records";
  const entries = discovery
    ? catalog.items
    : catalog.records.filter((r) => history || r.state === "approved").map((r) => r.item);
  if (!entries.length && !discovery) return null;
  const visible = entries.filter((item) =>
    [item.name, item.source, item.description].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <section
      className="team-catalog"
      aria-label={discovery ? "在线发现" : history ? "团队接入记录" : "团队已准入版本"}
    >
      <div className="row">
        <h2>{discovery ? "在线发现" : history ? "团队接入记录" : "团队已准入版本"}</h2>
        {discovery && catalog.canSync && (
          <>
            {available.length > 1 && (
              <select
                aria-label="同步来源"
                onChange={(e) => setSelected(e.target.value)}
                value={selected || available[0].id}
              >
                {available.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <button type="button" disabled={busy} onClick={sync}>
              <RefreshCw size={15} aria-hidden="true" />
              立即同步
            </button>
          </>
        )}
      </div>
      {discovery && (
        <>
          <p>
            当前显示{fallback}。申请只记录所选版本，接入前须完成企业核验和团队准入。
            {!catalog.canSync && "企业管理员可同步来源。"}
          </p>
          <input
            type="search"
            aria-label="筛选发现候选"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="按名称、用途或来源筛选"
          />
        </>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {!visible.length && <p>未找到匹配条目。</p>}
      <div className="team-candidates">
        {visible.map((item) => {
          const request = catalog.records.find((r) => r.item.digest === item.digest && r.item.id === item.id);
          return (
            <article className="card" key={item.id + item.digest} aria-label={item.name + " " + item.version}>
              <h3>{item.name}</h3>
              <small>
                {item.source} · {item.version}
                {item.bundled ? " · 随附快照" : ""}
              </small>
              <p>{item.description}</p>
              <div className="row">
                <small>{item.license || "许可待核对"}</small>
                {item.homepage?.startsWith("https://") && (
                  <a href={item.homepage} target="_blank" rel="noreferrer">
                    查看来源
                  </a>
                )}
              </div>
              {item.blocked ? (
                <strong>当前版本不可申请</strong>
              ) : request ? (
                <>
                  <strong>
                    {states[request.state]} · {request.requester}
                  </strong>
                  {request.reason && <p>{request.reason}</p>}
                  {request.state === "pending" && !request.verified && <small>待企业核验 · 暂不可执行</small>}
                  {request.state === "pending" && history && catalog.role === "space_admin" && (
                    <details
                      onToggle={(event) => {
                        if (event.currentTarget.open) {
                          setConfirmed("");
                          setReason("");
                        }
                      }}
                      name="team-decision"
                    >
                      <summary>核对准入</summary>
                      {request.verified && (
                        <>
                          <label>
                            <input
                              type="checkbox"
                              checked={confirmed === request.id}
                              onChange={(e) => setConfirmed(e.target.checked ? request.id : "")}
                            />
                            已核对来源、许可与团队适用范围
                          </label>
                          <button
                            disabled={busy || confirmed !== request.id}
                            onClick={() => decide(request, "approved")}
                          >
                            准入此版本
                          </button>
                        </>
                      )}
                      <input
                        value={reason}
                        aria-label="退回原因"
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={500}
                        placeholder="退回原因"
                      />
                      <button disabled={busy || !reason.trim()} onClick={() => decide(request, "returned")}>
                        退回申请
                      </button>
                    </details>
                  )}
                </>
              ) : (
                catalog.role !== "guest" && (
                  <div>
                    <button type="button" disabled={busy} onClick={() => nominate(item)}>
                      申请加入团队
                    </button>
                  </div>
                )
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
