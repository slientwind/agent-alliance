import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api, type Model } from "./client";
import type { SpaceOption } from "./eval-preflight";
import type { StudioDraft } from "./studio-client";
import "./team-agent.css";

export type TeamOffer = { space?: SpaceOption; models: Model[] };

export function OfferAgent({ draft, team, busy }: { draft: StudioDraft; team: TeamOffer; busy: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  const { spec } = draft;
  const space = team.space;
  const models = team.models.filter(
    (m) => m.team === draft.team && m.operation === "text" && !m.budgetBlocked && !m.credentialBlocked,
  );
  const ready = space?.kind === "team" && space.teamId === draft.team && space.role !== "guest";
  useEffect(() => {
    if (location.state?.teamOffer && ready) dialog.current?.showModal();
  }, [ready, location.key, location.state]);
  if (!ready) return null;
  async function offer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const model = models.find((m) => m.id === new FormData(event.currentTarget).get("model"));
    if (!model || !space) return;
    setSaving(true);
    setError("");
    try {
      await api("spaces/" + space.id + "/team-agents/" + draft.id, "POST", {
        expected: draft.revision,
        resource: model.id,
        resourceRevision: model.revision,
      });
      dialog.current?.close();
      navigate("/agents?view=records", { replace: true });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} disabled={busy}>
        申请用于团队分工
      </button>
      <dialog
        ref={dialog}
        aria-label="创作团队 Agent"
        className="team-agent-modal"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <form onSubmit={offer} className="team-offer">
          <div>
            <small>
              {space.name} · 草稿 v{draft.revision}
            </small>
            <h2>创作团队 Agent</h2>
          </div>
          <div>
            <strong>{spec.name}</strong>
            <p>{spec.purpose}</p>
            <p>
              {spec.instructions.startsWith(spec.purpose)
                ? spec.instructions.slice(spec.purpose.length).trim()
                : spec.instructions}
            </p>
          </div>
          {spec.steps.length > 0 && (
            <div>
              <strong>执行步骤</strong>
              <ol>
                {spec.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}
          {spec.checks.length > 0 && (
            <div>
              <strong>交付前检查</strong>
              <ul>
                {spec.checks.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ul>
            </div>
          )}
          <label>
            分工使用的文本模型
            <select name="model" required>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · v{m.revision}
                </option>
              ))}
            </select>
          </label>
          <small>
            团队成员将看到以上要求。原对话、文件和个人凭据不会带入。提交不调用模型，管理员验证通过后才能准入。
          </small>
          {!models.length && <p role="status">请先为团队配置可用的文本模型。</p>}
          {!!spec.capabilities.length && (
            <p role="status">当前包含其他能力。请在配置清单移除这些能力，或共享为对话助手。</p>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button type="button" onClick={() => dialog.current?.close()}>
              返回编辑
            </button>
            <button
              type="submit"
              className="primary"
              disabled={saving || busy || !models.length || !!spec.capabilities.length}
            >
              提交团队准入
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}

type RecordItem = {
  id: string;
  revision: number;
  name: string;
  model: string;
  modelVersion: number;
  instructions: string;
  source: string;
  sourceVersion: number;
  requester: string;
  digest: string;
  state: "pending" | "approved" | "returned";
  canReview: boolean;
  reason: string;
};
type Trial = { id: string; output: string; status: string };
const labels = { pending: "待准入", approved: "已准入", returned: "已退回" };

export function TeamAgents({ space, refresh }: { space: string; refresh: () => Promise<void> }) {
  const [items, setItems] = useState<RecordItem[]>();
  const [error, setError] = useState("");
  const base = "spaces/" + space + "/team-agents";
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    api<RecordItem[]>(base)
      .then((data) => {
        if (active) setItems(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [base]);
  if (error) return <p role="alert">{error}</p>;
  if (!items) return <p role="status">正在读取团队准入记录…</p>;
  if (!items.length) return <p>当前团队暂无分工 Agent 准入申请。</p>;
  return (
    <section aria-label="团队分工 Agent 准入记录">
      <h2>团队分工 Agent</h2>
      {items.map((item) => (
        <TeamRecord
          key={item.id}
          item={item}
          base={base}
          done={async (action) => {
            if (action === "approve") {
              await refresh();
              navigate("/agents");
            } else setItems(await api<RecordItem[]>(base));
          }}
        />
      ))}
    </section>
  );
}

function TeamRecord({
  item,
  base,
  done,
}: {
  item: RecordItem;
  base: string;
  done: (action: string) => Promise<void>;
}) {
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [trial, setTrial] = useState<Trial>();
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const key = useRef("");
  async function test(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setTrial(undefined);
    setConfirmed(false);
    if (!key.current) key.current = crypto.randomUUID();
    try {
      const result = await api<Trial>(
        "agents/" + item.id + "/validate",
        "POST",
        {
          revision: item.revision,
          input: data.get("input"),
          expected: data.get("expected"),
          authorizeOneCall: true,
        },
        { "Idempotency-Key": key.current },
      );
      setTrial(result);
      if (result.status === "passed" || result.status === "failed") key.current = "";
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function decide(action: "approve" | "return") {
    setError("");
    if (action === "approve") {
      if (!confirmed) return setError("请先核对来源、许可与团队适用范围。");
      if (trial?.status !== "passed") return setError("请先验证本版并核对结果。");
    } else if (!reason.trim()) return setError("请填写退回原因。");
    setBusy(true);
    try {
      await api(base + "/" + item.id + "/decision", "POST", {
        action,
        digest: item.digest,
        ...(action === "approve" ? { confirmed, trial: trial?.id } : { reason }),
      });
      await done(action);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="card team-record">
      <summary>
        {item.name} · v{item.revision} · {labels[item.state]}
      </summary>
      <div className="team-offer">
        <p>
          {item.requester} · {item.source === "conversation" ? "对话沉淀" : "团队创作"} · 草稿 v
          {item.sourceVersion} · {item.model} v{item.modelVersion}
        </p>
        <div className="team-instructions">{item.instructions}</div>
        <small>仅供本团队执行文本步骤。申请人须确认有权在团队内共享上述内容。</small>
        {item.reason && <p>退回原因　{item.reason}</p>}
        {item.canReview &&
          (!review ? (
            <div>
              <button type="button" onClick={() => setReview(true)}>
                核对准入
              </button>
            </div>
          ) : (
            <>
              <form
                className="team-offer"
                onSubmit={test}
                onChange={() => {
                  key.current = "";
                  setTrial(undefined);
                  setConfirmed(false);
                  setError("");
                }}
              >
                <label>
                  验证输入
                  <input
                    required
                    name="input"
                    maxLength={3000}
                    disabled={busy}
                    placeholder="请使用不含敏感数据的样例"
                  />
                </label>
                <label>
                  预期片段
                  <input required name="expected" maxLength={500} disabled={busy} />
                </label>
                <div>
                  <button disabled={busy} type="submit">
                    授权一次模型调用并验证
                  </button>
                </div>
              </form>
              {trial && (
                <div role="status">
                  <strong>{trial.status === "passed" ? "验证通过" : "尚未通过验证"}</strong>
                  <p style={{ whiteSpace: "pre-wrap" }}>{trial.output}</p>
                </div>
              )}
              <label className="team-consent">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={confirmed}
                  onChange={(e) => {
                    setConfirmed(e.target.checked);
                    setError("");
                  }}
                />
                已核对来源、许可与团队适用范围
              </label>
              <div>
                <button type="button" className="primary" disabled={busy} onClick={() => void decide("approve")}>
                  准入此版本
                </button>
              </div>
              <div className="row">
                <input
                  aria-label="退回原因"
                  placeholder="退回原因"
                  value={reason}
                  maxLength={500}
                  onChange={(e) => setReason(e.target.value)}
                />
                <button type="button" disabled={busy} onClick={() => void decide("return")}>
                  退回修改
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
            </>
          ))}
      </div>
    </details>
  );
}
