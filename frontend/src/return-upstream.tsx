import { useRef, useState } from "react";
import { api, type Artifact, type Project } from "./client";

export function returnChoices(p: Project, target: number) {
  const nodes = p.plan?.nodes;
  if (
    !nodes ||
    !p.collaboration ||
    p.stage !== "review" ||
    !(p.canReviewContent ?? p.canReview) ||
    p.run?.status !== "completed" ||
    p.run.planVersion !== p.planVersion ||
    p.workflowTemplate ||
    p.deliveryCoverage ||
    nodes.some(
      (n) =>
        n.operation !== "text" ||
        n.lookupPhase ||
        n.external ||
        n.vision ||
        n.toolChoice ||
        n.dependsOn.includes(target),
    )
  )
    return [];
  return (nodes[target - 1]?.dependsOn ?? []).flatMap((step) => {
    if (nodes.some((n, i) => i + 1 !== target && n.dependsOn.includes(step))) return [];
    const member = p.stepCoordinators?.find((c) => c.step === step)?.member;
    const assignee = p.participants.find((m) => m.id === member && m.enabled);
    return assignee ? [{ step, assignee: assignee.id, name: assignee.name }] : [];
  });
}

export function ReturnUpstream({
  project: p,
  artifact,
  refresh,
  close,
}: {
  project: Project;
  artifact: Artifact;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [expected, setExpected] = useState(0);
  const last = useRef<{ body: string; key: string } | null>(null);
  const choices = returnChoices(p, artifact.ordinal);
  if (!choices.length) return null;
  const choice = choices.find((c) => c.step === step);
  const changed = expected !== p.revision;
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setExpected(p.revision);
          setError("");
          setStep(0);
          dialog.current?.showModal();
        }}
      >
        要求修改
      </button>
      <dialog
        ref={dialog}
        className="wb-return"
        aria-labelledby="wb-return-title"
        onKeyDown={(e) => e.stopPropagation()}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy || changed || !p.run || (step && !choice)) return;
            const instruction = String(new FormData(e.currentTarget).get("instruction")).trim();
            const endpoint =
              "projects/" +
              p.id +
              "/artifacts/" +
              artifact.id +
              (choice ? "/return-upstream" : "/revision-request");
            const body = {
              version: artifact.version,
              instruction,
              ...(choice
                ? { expected, run: p.run.id, step, assignee: choice.assignee, authorizeCalls: 2 }
                : { authorizeOneCall: true }),
            };
            const signature = JSON.stringify([endpoint, body]);
            if (last.current?.body !== signature) last.current = { body: signature, key: crypto.randomUUID() };
            setBusy(true);
            setError("");
            try {
              await api(endpoint, "POST", body, { "Idempotency-Key": last.current.key });
              dialog.current?.close();
              close();
              await refresh();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2 id="wb-return-title">要求修改并触发局部重算</h2>
          <p>
            {artifact.name} · v{artifact.version}
          </p>
          <label>
            返工范围
            <select value={step} disabled={busy || changed} onChange={(e) => setStep(Number(e.target.value))}>
              <option value={0}>仅重算当前汇总</option>
              {choices.map((c) => (
                <option key={c.step} value={c.step}>
                  退回第 {c.step} 步重新补件（需 {c.name} 重传）
                </option>
              ))}
            </select>
          </label>
          <label>
            修改意见
            <textarea name="instruction" maxLength={4000} rows={4} required disabled={busy} />
          </label>
          <p>
            {choice
              ? "意见会显示在补件待办中。等待 " +
                choice.name +
                " 重传后，授权第 " +
                step +
                " 步和第 " +
                artifact.ordinal +
                " 步各调用一次。其他步骤沿用原成果。"
              : "授权原 Agent 修订当前汇总一次，沿用全部上游结果。"}
          </p>
          {(changed || error) && (
            <p role="alert">{changed ? "方案或审核状态已更新，请关闭后重新核对。" : error}</p>
          )}
          <div className="row">
            <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
              取消
            </button>
            <button className="primary" disabled={busy || changed}>
              退回并通知重算
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
