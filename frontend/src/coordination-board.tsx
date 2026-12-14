import { useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, Users, X } from "lucide-react";
import { DraftAssets, DraftFields } from "./draft-fields";
import { builtins, formDraft, inlineDraft } from "./plan-assets";
import { api, statusLabel, type Agent, type Member, type Project } from "./client";
import type { Source } from "./knowledge";
import { participantRole } from "./task-collaboration";
import { receiptStep } from "./room-actions";
import { outputOperations } from "./output-operations";

type Run = NonNullable<Project["run"]>;
type Question = NonNullable<Project["stepQuestions"]>[number];
type Props = {
  agents: Agent[];
  editing: boolean;
  project: Project;
  user: Member;
  sources: Source[];
  openArtifact: (id: string) => void;
  mayReviewArtifact: (a: Project["artifacts"][number]) => boolean;
  mayDeliver: boolean;
  showPeople: () => void;
  refresh: () => Promise<void>;
  dispatchBusy: boolean;
  recheckDispatch: (step: number, revision: number) => void;
};
type StepStatus = {
  label: string;
  note: string;
  action?: string;
  target?: string;
  done?: boolean;
  waiting?: boolean;
};

function reveal(id: string) {
  const element = document.getElementById(id);
  if (!element) return;
  for (
    let parent: HTMLElement | null = element;
    parent;
    parent = parent.parentElement
  ) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "center" });
}

function stepStatus(
  p: Project,
  run: Run | null,
  step: number,
  user: string,
): StepStatus {
  const node = p.plan!.nodes[step - 1];
  const reused = run?.ruleBranchRebuild?.steps.find(
    (s) => s.step === step && s.mode === "reuse",
  );
  if (reused)
    return {
      label: "沿用成果",
      note: "本次恢复沿用已核对的上游成果。",
      done: true,
    };
  if (!run)
    return {
      label: "待授权",
      note: "核对方案、资料和费用后，由发起人启动。",
      ...(user === p.owner && ["brief", "plan"].includes(p.stage)
        ? { action: "核对方案", target: "coordination-plan" }
        : {}),
    };
  const receipt = (
    run.receiptRequests ?? (run.receiptRequest ? [run.receiptRequest] : [])
  ).find((r) => r.step === step);
  if (receipt)
    return {
      waiting: true,
      label: receipt.unavailable ? "核对原依据" : "等原件",
      note: receipt.reason,
      ...(!receipt.unavailable && (receipt.canSubmit ?? user === p.owner)
        ? {
            action: "去补交原件",
            target: `receipt-${run.id}-${step}-${receipt.receiptRevision ?? run.controlRevision}`,
          }
        : {}),
    };
  if (run.capacityWaits?.includes(step))
    return {
      label: "等空间名额",
      note: "已进入团队空间的派发队列。名额释放后将按就绪顺序自动继续。",
    };
  const wait = run.dispatchWaits?.find((w) => w.step === step);
  if (wait)
    return {
      waiting: true,
      label:
        wait.reason === "connection_failed"
          ? "连接失败"
          : wait.reason === "budget_denied"
            ? "等预算"
            : "等执行条件",
      note: wait.detail,
      ...(run.canRecheckDispatch
        ? {
            action: "处理这一步",
            target: `dispatch-${run.id}-${step}-${wait.waitRevision}`,
          }
        : {}),
    };
  if (run.ruleWaits?.some((w) => w.step === step))
    return {
      label: "等规则核对",
      note: "本步骤采用的团队规则已变化，请核对适用版本。",
      action: "查看规则",
      target: "coordination-rule-" + step,
    };
  if (run.indexWaits?.some((w) => w.step === step))
    return {
      label: "等资料索引",
      note: "已保留当前步骤。资料索引就绪后继续。",
      action: "查看索引进度",
      target: "coordination-index-" + step,
    };
  if (node.toolChoice?.waitScope || node.toolChoice?.canConfirm)
    return {
      label: "等工具确认",
      note: "需要核对执行工具与可访问的资料。",
      action: "查看工具选择",
      target: "coordination-choice-" + step,
    };
  const attempt = run.attempts.find((a) => a.step === step);
  if (attempt) {
    if (["completed", "skipped"].includes(attempt.status))
      return {
        label: statusLabel[attempt.status],
        note: "此步骤已结束，可在执行记录中核对依据。",
        done: true,
      };
    if (
      attempt.status === "unknown" ||
      attempt.status === "remote_closed" ||
      attempt.status === "input_rejected" ||
      attempt.remote?.detail === "remote_step_input"
    )
      return {
        label: statusLabel[attempt.status] || "待核对回执",
        note: attempt.diagnostic || "先核对原调用和回执，再决定恢复方式。",
        action: "核对原调用",
        target: "coordination-calls",
      };
    return {
      label: statusLabel[attempt.status] ?? attempt.status,
      note: attempt.diagnostic || "已派发到本步骤绑定的执行者。",
      action: "查看执行记录",
      target: "coordination-calls",
    };
  }
  if (
    ["paused", "cancelled", "reconcile", "failed", "blocked"].includes(
      run.status,
    )
  )
    return { label: statusLabel[run.status], note: "本次运行暂未派发此步骤。" };
  const parents = node.dependsOn.filter(
    (id) =>
      !run.attempts.some(
        (a) => a.step === id && ["completed", "skipped"].includes(a.status),
      ) &&
      !run.ruleBranchRebuild?.steps.some(
        (s) => s.step === id && s.mode === "reuse",
      ),
  );
  return parents.length
    ? { label: "等前序", note: "等待第 " + parents.join("、") + " 步的结果。" }
    : {
        label: "待派发",
        note: run.parallelism
          ? "前序已完成，按就绪顺序等待派发。本次运行最多并行 " +
            run.parallelism +
            " 步。"
          : "前序已完成，等待调度器派发。",
      };
}

function dueValue(date: string | null | undefined) {
  if (!date) return "";
  const d = new Date(date);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
const timeLabel = (date: string) =>
  new Date(date).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
function QuestionThread({
  q,
  user,
  closed,
  submit,
  busy,
}: {
  q: Question;
  user: string;
  closed: boolean;
  busy: boolean;
  submit: (e: FormEvent<HTMLFormElement>, action: string) => void;
}) {
  return (
    <details className="coord-question" id={"question-" + q.id} tabIndex={-1}>
      <summary>
        {q.answer ? "已答复" : closed ? "已归档" : "待" + q.name + "答复"} ·{" "}
        {q.question}
      </summary>
      <p>
        方案 v{q.planVersion} · 第 {q.step} 步 · {q.asker} 提出于{" "}
        {timeLabel(q.asked)}
        {q.due && " · 截止 " + timeLabel(q.due)}
      </p>
      {q.answer ? (
        <blockquote>
          <b>{q.answeredBy}</b>
          {q.answered && " · " + timeLabel(q.answered)} · {q.answer}
        </blockquote>
      ) : (
        !closed &&
        q.assignee === user && (
          <form onSubmit={(e) => submit(e, "answer/" + q.id)}>
            <label>
              答复内容
              <textarea name="answer" required maxLength={2000} />
            </label>
            <button disabled={busy}>提交答复</button>
          </form>
        )
      )}
      {q.answer && q.askedBy === user && !q.replyRead && (
        <form onSubmit={(e) => submit(e, "read/" + q.id)}>
          <button disabled={busy}>标记答复已读</button>
        </form>
      )}
    </details>
  );
}

export function CollaborationBoard({
  project: p,
  agents,
  editing,
  user,
  sources,
  openArtifact,
  mayReviewArtifact,
  mayDeliver,
  showPeople,
  dispatchBusy,
  recheckDispatch,
  refresh,
}: Props) {
  const [params, setParams] = useSearchParams();
  const selected = Number(params.get("step"));
  const receipt = receiptStep(p, user.id, params.get("task"));
  const activity = params.get("view") === "activity";
  const select = (step?: number) => {
    const next = new URLSearchParams();
    if (step) {
      next.set("plan", String(p.planVersion));
      next.set("step", String(step));
    }
    setParams(next);
  };
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [error, setError] = useState("");
  const pending = useRef<{ body: string; key: string } | null>(null);
  const run = p.run?.planVersion === p.planVersion && !(p.run?.general && p.stage === "brief" && p.collaboration) ? p.run : null;
  const nodes = p.plan?.nodes ?? [],
    step = receipt ?? (Number.isInteger(selected) && selected > 0 && selected <= nodes.length && params.get("plan") === String(p.planVersion) ? selected : 0),
    node = nodes[step - 1];
  const executor = node?.toolChoice?.selected === 2 ? node.toolChoice : node;
  const stepOwner = p.stepCoordinators?.find((c) => c.step === step);
  const member = (id: string) =>
    p.participants.find((m) => m.id === id)?.name ?? "任务成员";
  const [tweaking, setTweaking] = useState(false);
  const draft = p.stage === "plan" && p.collaboration && nodes.length > 0;
  const simple = draft && inlineDraft(p) && !editing;
  const supplier = p.stepCoordinators?.find((c) => c.step === (step || 1));
  const reviewers = p.participants.filter((m) => m.enabled && m.role === "reviewer");
  const reviewer = reviewers[0]?.id ?? (p.owner === p.reviewer ? p.owner : "");
  const date = dueValue(supplier?.due).slice(0, 10);
  const closed = ["delivered", "adopted", "cancelled", "failed"].includes(
    p.stage,
  );
  const others = p.participants.filter((m) => m.enabled && m.id !== user.id);
  const questions = p.stepQuestions ?? [];
  const states = nodes.map((_, i) => stepStatus(p, run, i + 1, user.id));
  const nextAction = (() => {
    const offer = p.handoffs?.find(
      (h) =>
        h.state === "pending" && !h.recoveryUntil && h.successor === user.id,
    );
    if (offer) return { label: "回应终审交接", target: "handoff-" + offer.id };
    const receipt = run?.receiptRequests?.find(
      (r) =>
        !r.unavailable &&
        (r.canSubmit ?? p.owner === user.id) &&
        (p.stepCoordinators?.find((c) => c.step === r.step)?.member ??
          p.owner) === user.id,
    );
    if (run && receipt)
      return {
        label: "补交第 " + receipt.step + " 步的原件",
        target:
          "receipt-" +
          run.id +
          "-" +
          receipt.step +
          "-" +
          (receipt.receiptRevision ?? run.controlRevision),
      };
    const question = questions.find(
      (q) =>
        !closed &&
        !q.answer &&
        q.planVersion === p.planVersion &&
        q.assignee === user.id,
    );
    if (question)
      return {
        label: "答复" + question.asker + "的步骤询问",
        target: "question-" + question.id,
      };
    const review = p.artifacts.find(mayReviewArtifact);
    if (review)
      return {
        label: "审核" + review.name + " v" + review.version,
        target: "review-" + review.id + "-" + review.version,
      };
    if (mayDeliver)
      return { label: "确认本次交付", target: "deliver-" + p.revision };
    const wait = run?.canRecheckDispatch && run.dispatchWaits?.[0];
    if (run && wait)
      return {
        label: "处理第 " + wait.step + " 步的派发阻塞",
        target:
          "dispatch-" + run.id + "-" + wait.step + "-" + wait.waitRevision,
      };
    return null;
  })();
  const levels: number[][] = [];
  const depth: number[] = [];
  nodes.forEach((n, index) => {
    const level = n.dependsOn.reduce(
      (max, parent) => Math.max(max, (depth[parent - 1] ?? 0) + 1),
      0,
    );
    depth[index] = level;
    (levels[level] ??= []).push(index);
  });
  const pattern = nodes.length < 2 ? "" : levels.length === nodes.length ? "依次接力" :
    levels.length === 1 ? "独立分工" : "分头汇总";
  const descendants = new Set([step]);
  nodes.forEach((n, index) => {
    if (n.dependsOn.some((parent) => descendants.has(parent)))
      descendants.add(index + 1);
  });
  const downstream = [...descendants].filter((id) => id !== step);
  const reusable = states.flatMap((state, index) =>
    state.done && !descendants.has(index + 1) ? [index + 1] : [],
  );
  const retry = run?.canRecheckDispatch && run.dispatchWaits?.find(w => w.step === step && w.reason === "connection_failed");
  const status = states[step - 1],
    completed = states.filter((v) => v.done).length;
  const artifacts = p.artifacts.filter(
    (a) => a.ordinal === step && run && (a.runId === run.id || run.ruleBranchRebuild?.steps.some(s => s.step === step && s.artifact === a.id && (s.mode === "reuse" || status?.done))),
  );
  const validArtifact = (a: Project["artifacts"][number]) =>
    a.reviewNotesReadable && !a.draftBlock;
  const formSubmit = async (e: FormEvent<HTMLFormElement>, action: string) => {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget,
      data = new FormData(form);
    const due = String(data.get("due") || "");
    const quick = data.has("deadline");
    const day = String(data.get("deadline") || "");
    const contentReviewer = data.get("contentReviewer");
    const body = {
      step: quick ? step || 1 : step,
      ...(contentReviewer && contentReviewer !== reviewer ? { contentReviewer } : {}),
      planVersion: p.planVersion,
      expected: p.revision,
      assignee: data.get("assignee") || "",
      due: quick
        ? day === date ? supplier?.due ?? null : day ? new Date(day + "T23:59:59").toISOString() : null
        : due ? new Date(due).toISOString() : null,
      question: String(data.get("question") || "").trim(),
      answer: String(data.get("answer") || "").trim(),
    };
    const signature = JSON.stringify([
      p.id,
      action,
      body.step,
      body.planVersion,
      body.assignee,
      body.due,
      body.question,
    ]);
    if (pending.current?.body !== signature)
      pending.current = { body: signature, key: crypto.randomUUID() };
    setError("");
    setNotice("");
    setBusy(true);
    try {
      const edit = quick && formDraft(p,data);
      if (edit) {
        const {step,contentReviewer,assignee,due}=body;
        await api("projects/"+p.id+"/draft","POST",{...edit,assignment:{step,contentReviewer,assignee,due}});
        if (params.has("step")) select();
      } else {
        await api("projects/" + p.id + "/steps/" + action, "POST", body, {
          "Idempotency-Key": pending.current.key,
        });
      }
      await refresh();
      pending.current = null;
      if (action !== "assign") form.reset();
      if (quick) setTweaking(false);
      setNotice(
        action === "ask"
          ? "已发到同事的待办。"
          : action === "assign"
            ? "步骤分工已更新。"
            : action.startsWith("read/")
              ? "已读答复。"
              : "答复已保存。",
      );
    } catch (problem) {
      setError((problem as Error).message);
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  };
  const results = (items: Project["artifacts"]) =>
    items.map((a) => (
      <div className="coord-result" key={a.id}>
        <strong>{a.name}</strong>
        <span>
          v{a.version} · {a.approved ? "已审核" : "待审核"}
        </span>
        {validArtifact(a) && (
          <button type="button" onClick={() => { select(); openArtifact(a.id); }}>
            查看成果
          </button>
        )}
        {mayReviewArtifact(a) && (
          <button
            type="button"
            onClick={() => reveal("review-" + a.id + "-" + a.version)}
          >
            办理审核
          </button>
        )}
      </div>
    ));
  return (
    <section
      className="collaboration-board coordination"
      aria-label="任务协作看板"
    >
      <header className="board-heading">
        <div>
          <h2>{run ? "实时协作工作流" : "分工方案草案"}{pattern && " · " + pattern}</h2>
          <small>
            {statusLabel[p.stage] ?? p.stage}
            {p.planVersion > 0 && " · 方案 v" + p.planVersion}
            {run?.parallelism && " · 最多并行 " + run.parallelism + " 步"} ·
            最终确认由 {member(p.reviewer)} 负责
          </small>
        </div>
        {nodes.length > 0 && (
          <span className="coord-progress">
            {completed} / {nodes.length} 步完成
          </span>
        )}
      </header>
      {nextAction && (
        <button
          type="button"
          className="coord-next"
          onClick={() => {
            const artifact = p.artifacts.find(a => nextAction.target === "review-" + a.id + "-" + a.version);
            if (artifact && validArtifact(artifact)) openArtifact(artifact.id);
            else reveal(nextAction.target);
          }}
        >
          {nextAction.label}
        </button>
      )}
      <button type="button" onClick={() => setParams({ view: "activity" })}><Users size={15}/> 成员与记录</button>
      {p.owner === user.id && ["brief", "plan"].includes(p.stage) && (draft
        ? <button type="button" aria-expanded={tweaking} onClick={() => setTweaking(!tweaking)}>
            {tweaking ? "收起微调" : "微调分工"}
          </button>
        : <button type="button" onClick={() => reveal("coordination-plan")}>微调分工</button>)}
      {p.plan?.options && <div className="coord-roles" aria-label="方案能力">
        <span>场景 <b>{p.plan.options.scenario}</b></span>
        {!!p.plan.options.assets.length && <span>已挂载 <b>{p.plan.options.assets.map(id=>
          (builtins.find(a=>a.id===id)?.name??id)+" v1").join("、")}</b></span>}
      </div>}
      {draft && <>
        <div className="coord-roles" aria-label="当前分工">
          <span>第 {step || 1} 步补件人 <b>{member(supplier?.member ?? p.owner)}</b></span>
          <span>内容审核 <b>{reviewers.map(m => m.name).join("、") || (reviewer ? member(reviewer) : "按任务授权")}</b></span>
          <span>截止 <b>{date || "未设置"}</b></span>
        </div>
        {p.owner !== user.id ? <small>仅发起人可调整，等待{member(p.owner)}确认启动。你可以发消息提出建议。</small>
          : tweaking && <form key={[p.revision, step].join("/")} className="coord-tweak"
              aria-label="微调职责" onSubmit={(e) => formSubmit(e, "assign")}>
            {simple && <DraftFields project={p} agents={agents}/>}
            <label>第 {step || 1} 步补件人
              <select name="assignee" defaultValue={supplier?.member ?? p.owner} required>
                {p.participants.filter(m => m.enabled).map(m => <option key={m.id} value={m.id}>{m.name} · {participantRole(p, m)}</option>)}
              </select>
            </label>
            <label>内容审核人
              <select name="contentReviewer" defaultValue={reviewers.length > 1 ? "" : reviewer} disabled={reviewers.length > 1}>
                {(!reviewer || reviewers.length > 1) && <option value="">{reviewers.length > 1 ? "多人审核 · 请到成员与记录调整" : "按任务授权"}</option>}
                {p.participants.filter(m => m.enabled && (p.owner === p.reviewer || (m.id !== p.owner && m.id !== p.reviewer)))
                  .map(m => <option key={m.id} value={m.id}>{m.name} · {participantRole(p, m)}</option>)}
              </select>
            </label>
            <label>截止日期<input name="deadline" type="date" defaultValue={date}/></label>
            {simple && <DraftAssets project={p}/>}
            <div><button className="primary" disabled={busy || editing}>{simple ? "保存分工" : "保存职责"}</button>
              <button type="button" onClick={() => reveal("coordination-plan")}>编辑步骤与依赖</button>
            </div>
          </form>}
      </>}
      {params.has("step") && !step && <p role="alert">此步骤不属于当前方案 v{p.planVersion}。
        <button onClick={() => select()}>返回当前方案</button></p>}
      {nodes.length ? (
          <div className="coord-grid">
            <div className="coord-map" aria-label="步骤依赖">
              {levels.map((indices, level) => (
                <div className="coord-level" key={level}>
                  {level > 0 && <ArrowRight aria-label="接收上游结果" size={20}/>}
                  <small>
                    {level === 0 ? "从任务资料开始" : "接收上游成果"}
                    {indices.length > 1 && " · 可分头执行"}
                  </small>
                  {indices.map((i) => {
                    const n = nodes[i];
                    const x = n.toolChoice?.selected === 2 ? n.toolChoice : n;
                    return (
                      <button
                        type="button"
                        key={i}
                        aria-pressed={i + 1 === step}
                        data-state={states[i].waiting ? "waiting" : states[i].done ? "done" : undefined}
                        onClick={() => {
                          select(i + 1);
                          if (window.matchMedia("(max-width:680px)").matches)
                            requestAnimationFrame(() =>
                              reveal("coordination-step-detail"),
                            );
                        }}
                      >
                        <span>
                          第 {i + 1} 步 · {states[i].label}
                        </span>
                        <strong>
                          {x.name} <small>v{x.revision}</small>
                        </strong>
                        <small>
                          协调人 {member(p.stepCoordinators?.find(c => c.step === i + 1)?.member || p.owner)} · {" "}
                          {n.dependsOn.length
                            ? "接收第 " + n.dependsOn.join("、") + " 步结果"
                            : "从任务资料开始"}
                        </small>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            {node && executor && <section
              id="coordination-step-detail"
              tabIndex={-1}
              className={receipt ? "coord-detail wb-side receipt-context" : "coord-detail wb-side"}
              onKeyDown={e => { if (e.key === "Escape") select(); }}
              aria-label="步骤详情"
              key={step}
            >
              <button type="button" aria-label="关闭步骤" onClick={() => select()}><X size={16}/></button>
              <h3>
                第 {step} 步 · {executor.name}
              </h3>
              <p>
                <b>{status.label}</b> · {status.note}
              </p>
              <dl>
                <dt>协调人</dt>
                <dd>
                  {member(stepOwner?.member ?? p.owner)}
                  {stepOwner?.due && " · 截止 " + timeLabel(stepOwner.due)}
                </dd>
                <dt>执行者</dt>
                <dd>
                  {executor.name} v{executor.revision}
                </dd>
                <dt>输入</dt>
                <dd>
                  {[
                    ...node.dependsOn.map((n) => "第 " + n + " 步成果"),
                    ...(p.plan?.sources ?? [])
                      .filter(
                        (pin) => !pin.receiptStep || pin.receiptStep === step,
                      )
                      .map(
                        (pin) =>
                          (sources.find((src) => src.id === pin.id)?.name ??
                            "固定原件") +
                          " v" +
                          pin.version,
                      ),
                  ].join("、") || "任务目标与方案要求"}
                </dd>
                <dt>输出</dt>
                <dd>
                  {artifacts.map((a) => a.name + " v" + a.version).join("、") ||
                    outputOperations[node.operation]?.split(" · ")[0] ||
                    "步骤结果"}
                </dd>
                <dt>尝试次数</dt>
                <dd>
                  {run?.attempts.find((a) => a.step === step)?.attempt ??
                    (run?.attempts.some((a) => a.step === step) ? 1 : 0)}
                </dd>
              </dl>
              {retry ? (
                <button className="primary" disabled={busy || dispatchBusy}
                  onClick={() => recheckDispatch(step, retry.waitRevision)}>
                  仅重试此步骤
                </button>
              ) : status.action && status.target && (
                <button type="button" onClick={() => { select(); reveal(status.target!); }}>
                  {status.action}
                </button>
              )}
              {(status.target === "coordination-calls" ||
                run?.dispatchWaits?.some((w) => w.step === step)) && (
                <details>
                  <summary>查看恢复影响</summary>
                  <p>
                    {downstream.length
                      ? "依赖这一步的后续步骤：" + downstream.join("、") + "。"
                      : "这一步没有下游步骤。"}
                    {reusable.length > 0 &&
                      "其他分支已完成的步骤：" +
                        reusable.join("、") +
                        "，处理本步骤不会重新派发它们。"}
                  </p>
                </details>
              )}
              {results(artifacts)}
              {!closed && user.id === p.owner && (
                <details>
                  <summary>调整步骤分工</summary>
                  <form onSubmit={(e) => void formSubmit(e, "assign")}>
                    <label>
                      步骤协调人
                      <select
                        name="assignee"
                        defaultValue={stepOwner?.member ?? p.owner}
                      >
                        {p.participants
                          .filter((m) => m.enabled)
                          .map((m) => (
                            <option value={m.id} key={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label>
                      截止时间
                      <input
                        name="due"
                        type="datetime-local"
                        defaultValue={dueValue(stepOwner?.due)}
                      />
                    </label>
                    <button disabled={busy}>保存步骤分工</button>
                  </form>
                </details>
              )}
              {!closed && others.length > 0 && (
                <details>
                  <summary>就这一步请同事答复</summary>
                  <form onSubmit={(e) => void formSubmit(e, "ask")}>
                    <label>
                      请谁答复
                      <select name="assignee">
                        {others.map((m) => (
                          <option value={m.id} key={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      步骤问题
                      <textarea name="question" required maxLength={1000} />
                    </label>
                    <label>
                      答复期限（选填）
                      <input name="due" type="datetime-local" />
                    </label>
                    <button disabled={busy}>发到同事待办</button>
                  </form>
                </details>
              )}
            </section>}
          </div>
        ) : (
          <p>等待确定方案。发起人可以请 AI 推荐分工，或手动选择执行 Agent。</p>
        )}
      {(p.artifacts.length > 0 || p.deliveries.length > 0) && (
        <section>
          <h3>任务成果</h3>
          {p.artifacts.length ? (
            results(p.artifacts)
          ) : (
            <p>执行步骤产出成果后，可在这里打开对应版本。</p>
          )}
          {mayDeliver && (
            <button
              type="button"
              onClick={() => reveal("deliver-" + p.revision)}
            >
              办理最终交付
            </button>
          )}
          {p.deliveries.length > 0 && (
            <button
              type="button"
              onClick={() => reveal("coordination-receipts")}
            >
              查看交付回执
            </button>
          )}
        </section>
      )}
      {activity && (
        <section className="wb-side" aria-label="成员与记录" onKeyDown={e => { if (e.key === "Escape") select(); }}>
          <button type="button" aria-label="关闭记录" onClick={() => select()}><X size={16}/></button>
          <h3>人员分工</h3>
          <ul>
            {p.participants.map((m) => (
              <li key={m.id}>
                {m.name} · {participantRole(p, m)}
                {!m.enabled && " · 已停用"}
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => { select(); showPeople(); }}>
            查看职责与终审交接
          </button>
          <h3>任务动态</h3>
          <ol>
            {p.messages
              .slice(-12)
              .reverse()
              .map((m) => (
                <li key={m.seq}>
                  <b>
                    {m.authorName ||
                      (m.kind === "assistant" ? "AI 助手" : "任务记录")}
                  </b>{" "}
                  · {m.body}
                </li>
              ))}
          </ol>
          {run && (
            <button type="button" onClick={() => reveal("coordination-calls")}>
              查看本次调用记录
            </button>
          )}
        </section>
      )}
      {questions.length > 0 && (
        <section className="coord-questions">
          <h3>步骤讨论</h3>
          {questions.map((q) => (
            <QuestionThread
              key={q.id}
              q={q}
              user={user.id}
              closed={closed || q.planVersion !== p.planVersion}
              submit={formSubmit}
              busy={busy}
            />
          ))}
        </section>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
