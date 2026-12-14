import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./client";
import "./delivery-purchase.css";

type Purchase = {
  recordKey: string;
  sources: { artifact: string; name: string; version: number; suppliers: string[] }[] | null;
  policies: { id: string; label: string; system: string; revision: number; connectorRevision: number }[] | null;
  key?: string;
  source?: string;
  card?: {
    mutationId: string;
    revision: number;
    status: string;
    label: string;
    systemName?: string;
    canDecide: boolean;
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    externalReceiptNo?: string;
  };
};

const messages: Record<string, string> = {
  approved: "已批准，等待写入 ERP",
  executing: "正在写入 ERP，请勿重复提交",
  reconciling: "ERP 回执待确认，等待对账。系统不会重复写入。",
  unconfirmed: "等待对账，请联系管理员核对 ERP 回执。",
  failed: "原单或权限已变化，未写入。请重新核对。",
  denied: "已取消本次写回",
  expired: "预览已过期，请重新读取原值。",
};

export function DeliveryPurchase({ path }: { path: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<Purchase>();
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [artifact, setArtifact] = useState("");
  const [policyId, setPolicyId] = useState("");
  const [supplier, setSupplier] = useState("");
  const generation = useRef(0);
  const refresh = useCallback(
    async (change?: () => Promise<unknown>) => {
      const seq = ++generation.current;
      setBusy(true);
      try {
        if (change) await change();
        const latest = await api<Purchase>(path);
        if (seq === generation.current) {
          setView(latest);
          setProblem("");
          if (latest.card?.status !== "pending" && change) dialog.current?.close();
        }
      } catch (error) {
        if (seq === generation.current) setProblem(error instanceof Error ? error.message : "请重新核对写回状态");
      } finally {
        if (seq === generation.current) setBusy(false);
      }
    },
    [path],
  );
  useEffect(() => {
    void refresh();
    return () => {
      generation.current++;
    };
  }, [refresh]);
  const card = view?.card;
  const status = card?.status || "";
  const waiting = ["approved", "executing", "reconciling", "unconfirmed"].includes(status);
  useEffect(() => {
    if (!waiting || busy || problem) return;
    const timer = window.setTimeout(() => void refresh(), status === "unconfirmed" ? 30000 : 2000);
    return () => clearTimeout(timer);
  }, [waiting, busy, problem, refresh, status]);
  const source = view?.sources?.find((s) => s.artifact === artifact) ?? view?.sources?.[0];
  const policy = view?.policies?.find((p) => p.id === policyId) ?? view?.policies?.[0];
  const pending = status === "pending";
  const decide = (approve: boolean) =>
    card &&
    void refresh(() =>
      api(path + "/" + card.mutationId, "PUT", { approve, expected: card.revision, key: view?.key }),
    );
  const retry = problem && (
    <p role="alert">
      {problem}{" "}
      <button type="button" disabled={busy} onClick={() => void refresh()}>
        重新核对写回状态
      </button>
    </p>
  );
  if (!view || (!card && (!policy || !source))) return retry || null;
  if (status === "succeeded")
    return (
      <p className="purchase-success" role="status">
        L2 写回已幂等落库 · ERP 单号 {card?.externalReceiptNo}　✓ ERP 采购单已生成
      </p>
    );
  return (
    <div className="purchase">
      {messages[status] && <p role="status">{messages[status]}</p>}
      {retry}
      {waiting && !problem && (
        <button type="button" disabled={busy} onClick={() => void refresh()}>
          核对回执
        </button>
      )}
      {!waiting && (pending || (source && policy)) && (
        <>
          <button
            type="button"
            onClick={() => {
              setSupplier("");
              dialog.current?.showModal();
            }}
          >
            L2 写回 ERP 预览
          </button>
          <dialog
            ref={dialog}
            aria-label="L2 业务系统写回变更预览"
            onKeyDown={(event) => event.stopPropagation()}
            onClose={() => setSupplier("")}
          >
            <h3>L2 业务系统写回变更预览</h3>
            <p>业务单号 {view.recordKey}</p>
            {pending && card ? (
              <>
                <strong>
                  {card.systemName} · {card.label}
                </strong>
                <p>依据成果版本　{view.source}</p>
                {card.canDecide ? (
                  <>
                    <table>
                      <thead>
                        <tr>
                          <th>字段</th>
                          <th>原值</th>
                          <th>拟变更值</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(card.after || {}).map(([field, value]) => (
                          <tr key={field}>
                            <td>拟选供应商</td>
                            <td>{String(card.before?.[field] ?? "无")}</td>
                            <td>
                              <strong>{String(value)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <p>幂等键 {view.key}</p>
                    <p>批准后将写入外部系统。关闭窗口会保留待确认的预览。</p>
                  </>
                ) : (
                  <p role="alert">配置或授权已变化，请取消后重新读取原值。</p>
                )}
              </>
            ) : (
              source &&
              policy && (
                <>
                  <label>
                    目标系统
                    <select value={policy.id} onChange={(e) => setPolicyId(e.target.value)}>
                      {view.policies?.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.system} · {p.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    依据成果版本
                    <select
                      value={source.artifact}
                      onChange={(e) => {
                        setArtifact(e.target.value);
                        setSupplier("");
                      }}
                    >
                      {view.sources?.map((s) => (
                        <option key={s.artifact} value={s.artifact}>
                          {s.name} v{s.version}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    拟选供应商
                    <select value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                      <option value="">从终审版表格选择</option>
                      {source.suppliers.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                  <p>预览只读取 ERP 原值。核对变更后，还需单独批准写入。</p>
                </>
              )
            )}
            {retry}
            <div className="purchase-actions">
              <button type="button" onClick={() => dialog.current?.close()}>
                关闭
              </button>
              {pending ? (
                <>
                  <button type="button" disabled={busy || !!problem} onClick={() => decide(false)}>
                    取消本次写回
                  </button>
                  {card?.canDecide && (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || !!problem}
                      onClick={() => decide(true)}
                    >
                      批准写入系统（幂等执行）
                    </button>
                  )}
                </>
              ) : (
                source &&
                policy && (
                  <button
                    type="button"
                    className="primary"
                    disabled={busy || !!problem || !source.suppliers.includes(supplier)}
                    onClick={() =>
                      void refresh(() =>
                        api(path, "POST", {
                          artifact: source.artifact,
                          version: source.version,
                          policy: policy.id,
                          policyRevision: policy.revision,
                          connectorRevision: policy.connectorRevision,
                          supplier,
                        }),
                      )
                    }
                  >
                    读取原值并预览
                  </button>
                )
              )}
            </div>
          </dialog>
        </>
      )}
    </div>
  );
}
