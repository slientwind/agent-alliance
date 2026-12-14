"use strict";

const roomViews = {};
let unsentGoal = "";

const roomState = (t) =>
  (roomViews[db.role + "-" + t.id] ??= {
    active: 0,
    pin: null,
    canvas: ["review", "sign", "done"].includes(t.stage) ? "output" : null,
    tweakOpen: false,
    diffMode: false,
    focusCard: null,
    noAutoScroll: false,
  });

const flowRoute = (lane) => (lane < 0 ? "flow" : "flow/" + (lane + 1));
const laneName = (t, index) =>
  index === -1 ? "协调者" : cat(t).agents[index] || "人工审签";

function allQuestions() {
  return visibleTasks()
    .flatMap((t) => (t.questions || []).map((q) => ({ q, t })))
    .filter(({ q }) => q.to === db.role && !q.answer);
}

function inboxCount() {
  return todo().length + allQuestions().length;
}

function questionRows() {
  return allQuestions()
    .map(
      ({ q, t }) =>
        '<button type="button" class="pendingrow" data-act="run-openquestion:' +
        t.id +
        ":" +
        q.id +
        '">' +
        glyph("MessagesSquare", "blue") +
        "<span><small>" +
        esc(people[q.from]) +
        " 在对话中请你答复 · " +
        esc(laneName(t, q.lane)) +
        "</small><b>" +
        esc(q.text) +
        "</b><em>" +
        esc(t.title) +
        " · 点击直达问答卡</em></span>" +
        ico("ArrowRight", 14) +
        "</button>",
    )
    .join("");
}

function assignedAgent(t, index) {
  const available = enabledAssets("agents");
  return (
    available.find((x) => x.id === t.agentIds?.[index]) ||
    available.find((x) => x.name === cat(t).agents[index])
  );
}

/* Directional SVG arrows for inline DAG workflow cards */
const svgDownArrow =
  '<svg class="dag-arrow-svg" viewBox="0 0 240 24" preserveAspectRatio="none" aria-hidden="true">' +
  '<line x1="120" y1="0" x2="120" y2="18" stroke="currentColor" stroke-width="1.5"/>' +
  '<polyline points="115,13 120,19 125,13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
  "</svg>";

const svgMergeArrow =
  '<svg class="dag-arrow-svg" viewBox="0 0 360 26" preserveAspectRatio="none" aria-hidden="true">' +
  '<path d="M90 0 V10 Q90 14 96 14 H264 Q270 14 270 10 V0" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
  '<line x1="180" y1="14" x2="180" y2="22" stroke="currentColor" stroke-width="1.5"/>' +
  '<polyline points="175,17 180,23 185,17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
  "</svg>";

function dagNodeHtml(t, i, view) {
  const c = cat(t);
  const s = statusStep(t, i);
  const cls = ["等资料", "待审核", "待签署", "连接超时"].includes(s)
    ? "attn"
    : s.startsWith("已")
      ? "finished"
      : s === "执行中"
        ? "working"
        : "";
  const selected =
    (i < 3 && view.canvas === "agent" && view.active === i) ||
    (i === 3 && view.canvas === "output");
  const sub =
    i < 3
      ? (assignedAgent(t, i)?.name || c.agents[i]) +
        " · v" +
        (t.agentRuns?.[i]?.version || assignedAgent(t, i)?.version || "1.0")
      : people[t.reviewer] + " 审核 → " + people[finalApproverOf(t)] + " 签署";
  const act = i === 3 ? "run-canvas:output" : "run-inspect:" + i;
  return (
    '<button type="button" class="dag-node ' +
    cls +
    (selected ? " selected" : "") +
    '" data-act="' +
    act +
    '">' +
    '<span class="dag-node-top"><span class="dot"><i></i>' +
    esc(s) +
    "</span><span>0" +
    (i + 1) +
    "</span></span>" +
    "<b>" +
    esc(c.steps[i] || "人工审签与交付") +
    "</b>" +
    "<small>" +
    esc(sub) +
    "</small></button>"
  );
}

function inlineDagHtml(t, view) {
  if (t.mode === 1) {
    return (
      '<div class="dag-wrap">' +
      '<div class="dag-row single">' +
      dagNodeHtml(t, 0, view) +
      "</div>" +
      svgDownArrow +
      '<div class="dag-row single">' +
      dagNodeHtml(t, 1, view) +
      "</div>" +
      svgDownArrow +
      '<div class="dag-row single">' +
      dagNodeHtml(t, 2, view) +
      "</div>" +
      svgDownArrow +
      '<div class="dag-row single">' +
      dagNodeHtml(t, 3, view) +
      "</div></div>"
    );
  }
  return (
    '<div class="dag-wrap">' +
    '<div class="dag-row">' +
    dagNodeHtml(t, 0, view) +
    dagNodeHtml(t, 1, view) +
    "</div>" +
    svgMergeArrow +
    '<div class="dag-row single">' +
    dagNodeHtml(t, 2, view) +
    "</div>" +
    svgDownArrow +
    '<div class="dag-row single">' +
    dagNodeHtml(t, 3, view) +
    "</div></div>"
  );
}

const selectField = (label, key, opts, value, readonly = false) =>
  "<label>" +
  label +
  '<select data-plan="' +
  key +
  '" ' +
  (readonly ? "disabled" : "") +
  ">" +
  opts
    .map(
      ([id, n]) =>
        '<option value="' +
        esc(id) +
        '" ' +
        (String(value) === String(id) ? "selected" : "") +
        ">" +
        esc(n) +
        "</option>",
    )
    .join("") +
  "</select></label>";

function inlinePlanCard(t, view) {
  const c = cat(t);
  const can = t.owner === db.role;
  const roles = people.map((n, i) => [i, n + " · " + jobs[i]]);
  const assets = [...enabledAssets("tools"), ...enabledAssets("skills")];
  const mountedNames = (t.assets || [])
    .map(assetFor)
    .filter(Boolean)
    .map((x) => x.name);

  return (
    '<section class="inline-card highlight" id="card-plan">' +
    '<div class="inline-card-head">' +
    '<span class="inline-card-title">' +
    ico("Workflow", 16) +
    "分工方案草案 · " +
    esc(modes[t.mode]) +
    "</span>" +
    '<div class="inline-card-actions">' +
    (can
      ? button(
          "run-toggle-tweak",
          view.tweakOpen ? "收起微调" : "微调分工",
          "btn",
          "SlidersHorizontal",
        )
      : '<span class="muted">仅发起人可调整</span>') +
    "</div></div>" +
    '<div class="inline-card-body">' +
    inlineDagHtml(t, view) +
    '<div class="plan-meta-chips">' +
    '<span class="meta-chip">补件人 <b>' +
    esc(people[t.supplier]) +
    "</b></span>" +
    '<span class="meta-chip">内容审核 <b>' +
    esc(people[t.reviewer]) +
    "</b></span>" +
    '<span class="meta-chip">终审交付 <b>' +
    esc(people[finalApproverOf(t)]) +
    "</b></span>" +
    '<span class="meta-chip">截止 <b>' +
    esc(t.day) +
    "</b></span>" +
    '<span class="meta-chip">风险门禁 <b>只读 L0 · 写回 L2</b></span>' +
    (mountedNames.length
      ? '<span class="meta-chip">已挂载 <b>' +
        esc(mountedNames.join("、")) +
        "</b></span>"
      : "") +
    "</div>" +
    (view.tweakOpen && can
      ? '<div class="plan-tweak">' +
        '<div class="plan-tweak-grid two">' +
        selectField(
          "任务场景",
          "type",
          categories.map((x, i) => [i, x.label]),
          t.type,
        ) +
        selectField(
          "依赖方式",
          "mode",
          modes.map((m, i) => [i, m]),
          t.mode,
        ) +
        "</div>" +
        '<div class="plan-tweak-steps">' +
        c.steps
          .map(
            (s, i) =>
              '<div class="plan-tweak-step"><small>0' +
              (i + 1) +
              "</small><b>" +
              esc(s) +
              "</b>" +
              '<select aria-label="步骤 ' +
              (i + 1) +
              ' 执行 Agent" data-plan="agent' +
              i +
              '">' +
              enabledAssets("agents")
                .map(
                  (x) =>
                    '<option value="' +
                    esc(x.id) +
                    '" ' +
                    (assignedAgent(t, i)?.id === x.id ? "selected" : "") +
                    ">" +
                    esc(x.name + " · v" + x.version) +
                    "</option>",
                )
                .join("") +
              "</select></div>",
          )
          .join("") +
        "</div>" +
        '<div class="plan-tweak-grid">' +
        selectField("补件人", "supplier", roles, t.supplier) +
        selectField("内容审核人", "reviewer", roles, t.reviewer) +
        '<label>截止日期<input data-plan="day" type="date" value="' +
        esc(t.day) +
        '"></label></div>' +
        '<div class="plan-assets-row">' +
        assets
          .map(
            (x) =>
              '<label><input type="checkbox" data-asset="' +
              esc(x.id) +
              '" ' +
              ((t.assets || []).includes(x.id) ? "checked" : "") +
              ">" +
              esc(x.name) +
              "（" +
              kindLabel[x.kind] +
              "）</label>",
          )
          .join("") +
        "</div></div>"
      : "") +
    "</div>" +
    '<div class="inline-card-foot">' +
    "<small>" +
    esc(modelPool[db.settings.model]) +
    " · 预计费用 ¥0.12–¥0.45 · 可直接发消息改分工</small>" +
    '<div class="inline-card-actions">' +
    (can
      ? button("run-launch", "确认分工并开始执行", "primary", "ArrowRight")
      : "<small>等待 " + esc(people[t.owner]) + " 确认启动</small>") +
    "</div></div></section>"
  );
}

function inlineWorkflowCard(t, view) {
  return (
    '<section class="inline-card' +
    (view.focusCard === "workflow" ? " highlight" : "") +
    '" id="card-workflow">' +
    '<div class="inline-card-head">' +
    '<span class="inline-card-title">' +
    ico("GitBranch", 15) +
    "实时协作工作流 · " +
    esc(modes[t.mode]) +
    "</span>" +
    "<small class='muted'>点击任意节点查看子 Agent 线程或单步恢复</small>" +
    "</div>" +
    '<div class="inline-card-body">' +
    inlineDagHtml(t, view) +
    "</div>" +
    (t.stage === "running" && t.failure == null
      ? '<div class="inline-card-foot"><small>Agent 正在按依赖推进执行…</small>' +
        button("advance", "立即推进下一步", "btn", "ArrowRight") +
        "</div>"
      : t.failure != null
        ? '<div class="inline-card-foot"><small>「' +
          esc(cat(t).steps[t.failure]) +
          "」连接超时，其他已完成分支已冻结复用。</small>" +
          (db.role === t.owner
            ? button("run-inspect:" + t.failure, "查看并单步重试", "primary", "RotateCcw")
            : button("roles", "切换至发起人处理", "btn", "Users")) +
          "</div>"
        : "") +
    "</section>"
  );
}

function inlineMissingCard(t, view) {
  const isSupplier = db.role === t.supplier;
  return (
    '<section class="inline-card warn' +
    (view.focusCard === "missing" ? " highlight" : "") +
    '" id="card-missing">' +
    '<div class="inline-card-head">' +
    '<span class="inline-card-title">' +
    ico("Paperclip", 15) +
    "等待 @" +
    esc(people[t.supplier]) +
    " 补充「" +
    esc(cat(t).file) +
    "」</span>" +
    '<span class="tag amber"><i></i>仅暂停报价分支</span>' +
    "</div>" +
    '<div class="inline-card-body"><p style="font-size:13px">' +
    (t.mode === 0
      ? "交期核对分支不受阻塞（已完成）。提交正式资料回函后将自动唤醒「" +
        esc(cat(t).steps[0]) +
        "」并汇总。"
      : "当前为依次接力模式，提交资料回函后依次推进后续步骤。") +
    "</p></div>" +
    '<div class="inline-card-foot"><small>普通问答只补充上下文，正式补件才解除阻塞</small>' +
    '<div class="inline-card-actions">' +
    (isSupplier
      ? button("supply", "提交" + cat(t).file, "primary", "Paperclip")
      : button("roles", "切换为" + people[t.supplier] + "补件", "btn", "Users")) +
    "</div></div></section>"
  );
}

function inlineHandoffCard(t) {
  if (t.pendingHandoff == null) return "";
  const isTarget = db.role === t.pendingHandoff;
  return (
    '<section class="inline-card warn">' +
    '<div class="inline-card-head"><span class="inline-card-title">' +
    ico("Users", 15) +
    "终审交接待确认 · 拟交接给 " +
    esc(people[t.pendingHandoff]) +
    "</span></div>" +
    '<div class="inline-card-body"><p style="font-size:13px">' +
    esc(people[finalApproverOf(t)]) +
    " 邀请 " +
    esc(people[t.pendingHandoff]) +
    " 接任本任务的最终确认人。在对方接受之前，终审签署权仍归属现任确认人。</p></div>" +
    '<div class="inline-card-foot"><small>交接生效记录写入办理审计</small><div class="inline-card-actions">' +
    (isTarget
      ? button("run-handoff-decline", "谢绝", "btn") +
        button("run-handoff-accept", "接受终审职责", "primary", "Check")
      : button("roles", "切换为" + people[t.pendingHandoff] + "确认", "btn", "Users")) +
    "</div></div></section>"
  );
}

function computeArtifact(t, versionNum) {
  const c = cat(t);
  const v = versionNum ?? t.version;
  const amended = v > 1;
  const amount = (val) => Number(String(val).replace(/[^0-9.]/g, ""));
  const data = amended
    ? [...c.rows].sort(
        (x, y) => (amount(x[1]) - amount(y[1])) * (t.type === 2 ? -1 : 1),
      )
    : c.rows;
  const cols = amended && t.type === 0 ? [...c.columns, "千件总价"] : c.columns;
  const displayRows =
    amended && t.type === 0
      ? data.map((r) => [
          ...r,
          "¥ " + (amount(r[1]) * 1000).toLocaleString("zh-CN"),
        ])
      : data;
  return { c, v, amended, cols, displayRows };
}

function inlineArtifactCard(t) {
  const { c, v, cols, displayRows } = computeArtifact(t, t.version);
  const statusLabel =
    t.stage === "done"
      ? "已签署交付"
      : t.stage === "sign"
        ? "审核通过 · 待终审签署"
        : "待 " + people[t.reviewer] + " 审核";
  return (
    '<section class="inline-card' +
    (t.stage === "review" || t.stage === "sign" ? " highlight" : "") +
    '" id="card-artifact">' +
    '<div class="inline-card-head">' +
    '<span class="inline-card-title">' +
    ico("FileSpreadsheet", 15) +
    esc(c.out) +
    " · v" +
    v +
    "</span>" +
    '<span class="tag ' +
    (t.stage === "done" ? "slate" : "amber") +
    '"><i></i>' +
    esc(statusLabel) +
    "</span></div>" +
    '<div class="inline-card-body">' +
    '<table class="out-mini-table"><thead><tr>' +
    cols.map((x) => "<th>" + esc(x) + "</th>").join("") +
    "</tr></thead><tbody>" +
    displayRows
      .map(
        (r) =>
          "<tr>" + r.map((x) => "<td>" + esc(x) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table>" +
    '<p style="font-size:12.5px;color:var(--muted);margin-top:8px">建议依据：' +
    esc(c.advice) +
    "</p></div>" +
    '<div class="inline-card-foot">' +
    "<small>" +
    (t.stage === "review"
      ? "可直接在对话发修改意见，或在右侧画布逐行批注"
      : t.stage === "sign"
        ? people[t.approvedBy ?? t.reviewer] + " 已审核 v" + v
        : people[t.signedBy ?? finalApproverOf(t)] + " 已签署冻结 v" + v) +
    "</small>" +
    '<div class="inline-card-actions">' +
    button("run-canvas:output", "打开成果画布", "btn", "PanelLeft") +
    (t.stage === "review" && db.role === t.reviewer
      ? button("changes", "要求修改", "btn") +
        button("approve", "审核通过", "primary", "Check")
      : t.stage === "sign" && db.role === finalApproverOf(t)
        ? button("sign", "签署交付 v" + v, "primary", "ShieldCheck")
        : "") +
    "</div></div></section>"
  );
}

function mayWritePurchase(t) {
  return t.type === 0 && t.space !== "personal" && t.stage === "done" &&
    db.role === finalApproverOf(t) && db.role === (t.signedBy ?? finalApproverOf(t));
}

function inlineDeliveryCloseoutCard(t) {
  if (t.stage !== "done") return "";
  return (
    '<section class="inline-card">' +
    '<div class="inline-card-head"><span class="inline-card-title">' +
    ico("ShieldCheck", 15) +
    "正式交付回执 · v" +
    t.version +
    "</span><small class='muted'>签署人：" +
    esc(people[t.signedBy ?? finalApproverOf(t)]) +
    " · 审核人：" +
    esc(people[t.approvedBy ?? t.reviewer]) +
    "</small></div>" +
    '<div class="inline-card-body">' +
    '<p style="font-size:13px">该版本已冻结留档。归档与采购申请单写回分别确认。</p>' +
    (!mayWritePurchase(t) ? "" : t.writeback?.status === "done"
      ? '<div class="provenance-bar" style="margin-top:10px">' +
        ico("CheckCircle2", 14) +
        "L2 写回已幂等落库 · 金蝶 ERP 单号：" +
        esc(t.writeback.docNo) +
        "（" +
        esc(t.writeback.summary) +
        "）</div>"
      : "") +
    "</div>" +
    '<div class="inline-card-foot"><small>业务闭环动作独立审计，不覆盖原签署快照</small>' +
    '<div class="inline-card-actions">' +
    (t.archivedToKb
      ? '<span class="kb-tag l0">✓ 已归档入团队知识库</span>'
      : button("run-archive-kb", "归档入团队知识库", "btn", "Archive")) +
    (!mayWritePurchase(t) ? "" : t.writeback?.status === "done"
      ? '<span class="kb-tag l0">✓ ERP 采购单已生成</span>'
      : t.writeback?.status === "reconciling"
        ? '等待对账，禁止重复写入' + button("run-writeback-check", "核对回执", "btn")
        : button("run-writeback-preview", "L2 写回 ERP 预览", "primary", "ExternalLink")) +
    "</div></div></section>"
  );
}

function renderMessage(m) {
  if (m.kind === "system") {
    return '<div class="chat-sysline">' + esc(m.text) + " · " + esc(m.time) + "</div>";
  }
  const isSelf = m.kind === "user" && m.role === db.role;
  const av =
    m.kind === "user"
      ? avatar(m.role ?? 0)
      : '<span class="chat-avatar-bot ' +
        (m.kind === "agent" ? "agent" : "") +
        '">' +
        ico(m.kind === "agent" ? "Network" : "Workflow", 15) +
        "</span>";
  const cites = (m.citations || []).length
    ? '<div class="chat-citations">' +
      m.citations
        .map(
          (ci) =>
            '<button type="button" class="cite-pill" data-act="resource:' +
            (ci.catIndex ?? 0) +
            '">' +
            ico("BookOpen", 11) +
            esc(ci.label) +
            "</button>",
        )
        .join("") +
      "</div>"
    : "";
  const prov = m.provenance
    ? '<div class="provenance-bar">' +
      ico("Database", 13) +
      esc(m.provenance) +
      "</div>"
    : "";
  return (
    '<div class="chat-msg ' +
    (isSelf ? "self" : "") +
    '">' +
    av +
    '<div class="chat-bubble-wrap"><div class="chat-meta"><b>' +
    esc(m.actor) +
    "</b><span>" +
    esc(m.time) +
    "</span></div>" +
    '<div class="chat-bubble"><p>' +
    esc(m.text) +
    "</p>" +
    cites +
    prov +
    "</div></div></div>"
  );
}

function renderQuestions(t) {
  return (t.questions || [])
    .map(
      (q) =>
        '<div class="q-card ' +
        (q.answer ? "answered" : "") +
        '" id="q-' +
        esc(q.id) +
        '">' +
        '<div class="q-card-head"><span><b>' +
        esc(people[q.from]) +
        " → @" +
        esc(people[q.to]) +
        "</b> · " +
        esc(laneName(t, q.lane)) +
        "</span><span>" +
        (q.answer ? "已答复" : "待答复 · 已入对方待办") +
        "</span></div>" +
        "<p>" +
        esc(q.text) +
        "</p>" +
        (q.answer
          ? '<div class="q-card-answer"><b>' +
            esc(people[q.to]) +
            " 回复：</b>" +
            esc(q.answer) +
            "</div>"
          : q.to === db.role
            ? '<div>' + button("run-answer:" + q.id, "原地答复同事", "primary", "Send") + "</div>"
            : "") +
        "</div>",
    )
    .join("");
}

function pinnedStrip(t) {
  if (t.kind === "quick") {
    return (
      '<div class="pinned-strip info"><div class="pinned-strip-left">' +
      ico("MessagesSquare", 15) +
      "<b>即时对话模式（L0 直达）</b><span>如需拉同事补件、审核或走多 Agent 并行，可一键升级为多人协作。</span></div>" +
      '<div class="pinned-strip-actions">' +
      (t.space === "personal"
        ? button("run-promote-team", "移交至采购协作组", "btn", "Building2")
        : "") +
      button("run-upgrade-collab", "升级为多人协作分工", "primary", "Workflow") +
      "</div></div>"
    );
  }
  const warn =
    t.stage === "missing" || t.failure != null || t.pendingHandoff != null;
  let btnHtml = "";
  if (t.pendingHandoff === db.role) {
    btnHtml = button("run-handoff-accept", "接受终审职责", "primary", "Check");
  } else if (t.failure != null) {
    btnHtml =
      db.role === t.owner
        ? button("run-inspect:" + t.failure, "查看并单步重试", "primary", "RotateCcw")
        : button("roles", "切换至" + people[t.owner], "btn", "Users");
  } else if (t.stage === "draft") {
    btnHtml =
      db.role === t.owner
        ? button("run-launch", "确认分工并启动", "primary", "ArrowRight")
        : button("roles", "切换至发起人", "btn", "Users");
  } else if (t.stage === "missing") {
    btnHtml =
      db.role === t.supplier
        ? button("supply", "提交" + cat(t).file, "primary", "Paperclip")
        : button("roles", "切换为" + people[t.supplier] + "补件", "btn", "Users");
  } else if (t.stage === "running") {
    btnHtml = button("advance", "推进下一步", "btn", "ArrowRight");
  } else if (t.stage === "review") {
    btnHtml =
      db.role === t.reviewer
        ? button("run-canvas:output", "打开审签画布", "primary", "ClipboardCheck")
        : button("roles", "切换为" + people[t.reviewer] + "审核", "btn", "Users");
  } else if (t.stage === "sign") {
    btnHtml =
      db.role === finalApproverOf(t)
        ? button("sign", "核对并签署 v" + t.version, "primary", "ShieldCheck")
        : button("roles", "切换为" + people[finalApproverOf(t)] + "签署", "btn", "Users");
  } else if (t.stage === "done") {
    btnHtml = button("run-canvas:output", "查看已签署成果", "btn", "FileSpreadsheet");
  }

  return (
    '<div class="pinned-strip ' +
    (warn ? "warn" : "") +
    '"><div class="pinned-strip-left">' +
    ico(warn ? "CircleDot" : "CheckCircle2", 15) +
    "<b>" +
    esc(pendingText(t)) +
    "</b>" +
    (t.space === "personal"
      ? "<span>· 个人空间私密对话</span>"
      : "<span>· 共享对话流，所有操作按身份验权</span>") +
    '</div><div class="pinned-strip-actions">' +
    btnHtml +
    "</div></div>"
  );
}

function suggestionChips(t) {
  if (t.kind === "quick") {
    return [
      "顺便对比一下缓冲纸的近期消耗趋势",
      "升级为多人协作分工，请许禾核对盘点、陈序审核",
    ];
  }
  if (t.stage === "draft") {
    return [
      "改为依次接力",
      "挂载报价单解析和到厂价核算",
      "确认分工并启动",
    ];
  }
  if (t.stage === "missing") {
    return db.role === t.supplier
      ? ["已核对完禾森盖章报价，现在提交回函"]
      : ["@许禾 禾森的报价回函大约几点能补齐？", "现在其他分支进展如何？"];
  }
  if (t.stage === "review") {
    return db.role === t.reviewer
      ? ["请按含税到厂价排序并补充千件总价", "核对无误，审核通过"]
      : ["当前成果引用了哪些台账？"];
  }
  if (t.stage === "sign") {
    return db.role === finalApproverOf(t)
      ? ["确认签署交付当前版本"]
      : ["请林岚抽空核对并终审签署"];
  }
  return ["把本次比价流程沉淀成团队 Agent", "总结本次协作的耗时和修改要点"];
}

/* Right On-Demand Canvas Views */
function canvasOutputBody(t, view) {
  if (!["review", "sign", "done"].includes(t.stage) && !t.versions.length) {
    return (
      '<div class="empty big">' +
      ico("FileText", 26) +
      "<h2>成果尚在准备中</h2><p>汇总 Agent 完成后，将自动在此展示可批注、可 Diff 对比的成果画布。</p></div>"
    );
  }
  const available = ["review", "sign", "done"].includes(t.stage)
    ? t.version
    : t.versions.at(-1)?.v;
  const v = subVersion ?? available;
  const old = t.versions.find((o) => o.v === v);
  const current = !old && v === t.version;
  const versions = [
    ...t.versions.map((o) => o.v),
    ...(["review", "sign", "done"].includes(t.stage) ? [t.version] : []),
  ];
  const { c, amended, cols, displayRows } = computeArtifact(t, v);
  const showDiff = view.diffMode && amended;
  const prevNote = t.versions.find((o) => o.v === v - 1)?.note;
  const rowComments = (t.inlineComments || []).filter((x) => x.v === v);

  return (
    '<div class="canvas-verbar">' +
    '<label style="display:flex;align-items:center;gap:6px;font-size:12px;color:var(--muted)">版本 <select id="version">' +
    versions
      .map(
        (n) =>
          '<option value="' +
          n +
          '" ' +
          (v === n ? "selected" : "") +
          ">v" +
          n +
          (n === t.version && !old ? "（当前）" : "（历史只读）") +
          "</option>",
      )
      .join("") +
    "</select></label>" +
    (amended
      ? '<button type="button" class="diff-toggle ' +
        (showDiff ? "on" : "") +
        '" data-act="run-toggle-diff">' +
        ico("GitBranch", 13) +
        (showDiff ? "已开启 v1 → v" + v + " 差异高亮" : "对比 v1 差异") +
        "</button>"
      : "") +
    "</div>" +
    (showDiff
      ? '<div class="diff-banner"><b>v1 → v' +
        v +
        ' 变更摘要（仅重算汇总，上游明细已复用）</b><span>1. 列表按' +
        esc(c.metric) +
        '重新排序；' +
        (t.type === 0 ? "2. 新增「千件总价」核算列；" : "") +
        "3. 响应意见：「" +
        esc(prevNote || "按审核要求优化") +
        "」</span></div>"
      : "") +
    '<h2 style="font-size:18px;margin-bottom:3px">' +
    esc(c.out) +
    '</h2><p class="muted" style="margin-top:0">' +
    esc(t.title) +
    " · v" +
    v +
    " · " +
    (old ? "已退回（只读）" : phase[t.stage]) +
    "</p>" +
    '<div class="sheet-table-wrap"><table class="canvas-table"><thead><tr>' +
    cols
      .map(
        (x, ci) =>
          '<th class="' +
          (showDiff && ci === cols.length - 1 && t.type === 0 ? "diff-add" : "") +
          '">' +
          esc(x) +
          (showDiff && ci === cols.length - 1 && t.type === 0 ? " +新增" : "") +
          "</th>",
      )
      .join("") +
    (old ? "" : "<th>批注</th>") +
    "</tr></thead><tbody>" +
    displayRows
      .map(
        (r, ri) =>
          '<tr class="' +
          (showDiff && ri === 0 ? "diff-moved" : "") +
          '">' +
          r
            .map(
              (cell, ci) =>
                '<td class="' +
                (showDiff && ci === r.length - 1 && t.type === 0 ? "diff-add" : "") +
                '">' +
                esc(cell) +
                "</td>",
            )
            .join("") +
          (old
            ? ""
            : '<td><button type="button" class="row-comment-btn" data-act="run-row-comment:' +
              v +
              ":" +
              encodeURIComponent(r[0]) +
              '">+ 批注</button></td>') +
          "</tr>",
      )
      .join("") +
    "</tbody></table></div>" +
    '<h3 class="sectionlabel">建议依据</h3><p style="font-size:13px">' +
    esc(c.advice) +
    "</p>" +
    (v > 1
      ? '<p class="revision" style="border-radius:8px;font-size:12.5px">本版响应意见（v' +
        (v - 1) +
        "）：" +
        esc(prevNote || "按要求重算排序") +
        "</p>"
      : "") +
    '<div class="chat-citations" style="margin-top:12px">' +
    '<button type="button" class="cite-pill" data-act="sources">' +
    ico("Paperclip", 11) +
    "来源 01 · " +
    esc(c.file) +
    "</button>" +
    '<button type="button" class="cite-pill" data-act="resource:' +
    t.type +
    '">' +
    ico("BookOpen", 11) +
    "来源 02 · " +
    esc(c.other) +
    "</button></div>" +
    (old
      ? '<p class="revision" style="border-radius:8px;font-size:12.5px">历史退回意见 · ' +
        esc(people[old.by]) +
        "：" +
        esc(old.note) +
        "</p>"
      : "") +
    (rowComments.length
      ? '<h3 class="sectionlabel">行内批注（' +
        rowComments.length +
        '）</h3><div class="inline-comment-list">' +
        rowComments
          .map(
            (rc) =>
              '<div class="inline-comment-item"><small>' +
              esc(rc.author) +
              " · 针对「" +
              esc(rc.row) +
              "」· " +
              esc(rc.time) +
              "</small>" +
              esc(rc.text) +
              "</div>",
          )
          .join("") +
        "</div>"
      : "")
  );
}

function canvasOutputFoot(t) {
  if (!["review", "sign", "done"].includes(t.stage) && !t.versions.length)
    return "";
  const v = subVersion ?? t.version;
  const old = t.versions.find((o) => o.v === v);
  const current = !old && v === t.version;
  const acts =
    current && t.stage === "review" && db.role === t.reviewer
      ? button("changes", "要求修改", "btn") +
        button("approve", "审核通过", "primary", "Check")
      : current && t.stage === "sign" && db.role === finalApproverOf(t)
        ? button("sign", "签署交付 v" + v, "primary", "ShieldCheck")
        : old
          ? button("latest", "回到当前版本 v" + t.version, "btn")
          : "";
  return (
    '<div class="canvas-foot"><small>' +
    (old
      ? "历史只读版本 · 不可操作"
      : t.stage === "done"
        ? people[t.signedBy ?? finalApproverOf(t)] + " 已签署冻结 v" + v
        : t.stage === "sign"
          ? people[t.approvedBy ?? t.reviewer] + " 已审核通过"
          : "审核人：" + people[t.reviewer]) +
    '</small><div class="inline-card-actions">' +
    acts +
    "</div></div>"
  );
}

function canvasAgentBody(t, view) {
  const c = cat(t);
  const i = Math.max(0, Math.min(2, view.active));
  selectedStep = i;
  const s = statusStep(t, i);
  const inputs = [c.file, c.other, c.steps[0] + "、" + c.steps[1]];
  const outputs = [c.metric + "清单", "核对明细", c.out];
  const prereqs = [
    "收到补件资料",
    t.mode ? "第 01 步完成" : "台账已就绪（并行）",
    "两份上游明细均已完成",
  ];
  const stepMsgs = (t.thread || []).filter((m) => m.lane === i);
  const stepRemarks = (t.remarks || []).filter((r) => r.i === i);

  return (
    '<div class="bartools" style="margin-bottom:10px">' +
    segments(
      c.agents.map((a, idx) => "0" + (idx + 1) + " " + a),
      i,
      "run-inspect:",
    ) +
    "</div>" +
    pair("当前状态", esc(s)) +
    pair(
      "执行 Agent",
      esc(c.agents[i]) +
        " · v" +
        esc(t.agentRuns?.[i]?.version || assignedAgent(t, i)?.version || "1.0"),
    ) +
    pair("输入资料", esc(inputs[i])) +
    pair("预期产出", esc(outputs[i])) +
    pair("前置条件", esc(prereqs[i])) +
    '<div class="provenance-bar" style="margin:10px 0">' +
    ico("ShieldCheck", 13) +
    "L0 只读隔离执行 · 仅访问本步骤授权资料与上游确定结果</div>" +
    '<h3 class="sectionlabel">该分支执行摘要</h3>' +
    (stepMsgs.length
      ? stepMsgs
          .map(
            (m) =>
              '<div class="comment"><b>' +
              esc(m.actor) +
              " · " +
              esc(m.time) +
              "</b><p>" +
              esc(m.text) +
              "</p></div>",
          )
          .join("")
      : '<p class="muted">该分支尚未产生独立输出。</p>') +
    (stepRemarks.length
      ? '<h3 class="sectionlabel">步骤备注</h3>' +
        stepRemarks
          .map(
            (r) =>
              '<div class="comment"><b>' +
              esc(r.by) +
              "</b><p>" +
              esc(r.text) +
              "</p></div>",
          )
          .join("")
      : "")
  );
}

function canvasAgentFoot(t, view) {
  const i = Math.max(0, Math.min(2, view.active));
  const s = statusStep(t, i);
  let acts = "";
  if (s === "执行中" && t.failure == null) {
    acts += button("simulateFail", "模拟连接超时", "btn");
  }
  if (t.failure === i) {
    acts +=
      db.role === t.owner
        ? button("retry", "单步重试（复用兄弟分支）", "primary", "RotateCcw")
        : button("roles", "切发起人重试", "btn", "Users");
  }
  if (i === 0 && t.stage === "missing" && db.role === t.supplier) {
    acts += button("supply", "提交补件资料", "primary", "Paperclip");
  }
  return (
    '<div class="canvas-foot"><small>单步操作同步写入主对话流</small><div class="inline-card-actions">' +
    acts +
    "</div></div>"
  );
}

function canvasInfoBody(t) {
  const c = cat(t);
  const canHandoff =
    db.role === finalApproverOf(t) &&
    t.stage !== "done" &&
    t.pendingHandoff == null;

  return (
    '<h3 class="sectionlabel" style="margin-top:0">参与成员与职责</h3>' +
    '<div class="members" style="padding:0 0 8px">' +
    [
      [t.owner, "发起人"],
      [t.supplier, "补充资料"],
      [t.reviewer, "内容审核"],
      [finalApproverOf(t), "最终确认人"],
    ]
      .map(
        ([r, j]) =>
          "<div>" +
          avatar(r) +
          "<b>" +
          esc(people[r]) +
          "</b><small>" +
          esc(j) +
          "</small></div>",
      )
      .join("") +
    "</div>" +
    (canHandoff
      ? '<div style="margin-bottom:12px">' +
        button("run-handoff-open", "交接终审职责给同事", "btn", "Users") +
        "</div>"
      : t.pendingHandoff != null
        ? '<p class="muted" style="margin-bottom:12px">终审交接待确认：拟由 ' +
          esc(people[t.pendingHandoff]) +
          " 接任（接受前仍归 " +
          esc(people[finalApproverOf(t)]) +
          "）。</p>"
        : "") +
    '<h3 class="sectionlabel">运行快照</h3>' +
    pair("固定模型", esc(modelPool[t.route?.model ?? db.settings.model])) +
    pair("资料范围", esc(c.file + "、" + c.other)) +
    pair(
      "已挂载能力",
      (t.mounts || [])
        .map((x) => esc(x.name) + " v" + esc(x.version))
        .join("、") || "仅使用团队默认配置",
    ) +
    pair("交付期限", esc(t.day)) +
    '<h3 class="sectionlabel">完整办理记录</h3>' +
    '<div class="timeline" style="padding:4px 0 0">' +
    activity(t) +
    "</div>"
  );
}

function rightCanvas(t, view) {
  if (!view.canvas) return "";
  const mode = view.canvas === "workflow" ? "agent" : view.canvas;
  const body =
    mode === "output"
      ? canvasOutputBody(t, view)
      : mode === "agent"
        ? canvasAgentBody(t, view)
        : canvasInfoBody(t);
  const foot =
    mode === "output"
      ? canvasOutputFoot(t)
      : mode === "agent"
        ? canvasAgentFoot(t, view)
        : "";

  return (
    '<section class="canvas-column" aria-label="上下文工作画布">' +
    '<div class="canvas-head"><div class="canvas-head-tabs">' +
    '<button type="button" class="canvas-tab ' +
    (mode === "output" ? "on" : "") +
    '" data-act="run-canvas:output">' +
    ico("FileSpreadsheet", 14) +
    "成果画布</button>" +
    '<button type="button" class="canvas-tab ' +
    (mode === "agent" ? "on" : "") +
    '" data-act="run-canvas:agent">' +
    ico("Network", 14) +
    "子 Agent</button>" +
    '<button type="button" class="canvas-tab ' +
    (mode === "info" ? "on" : "") +
    '" data-act="run-canvas:info">' +
    ico("History", 14) +
    "成员与记录</button>" +
    '</div><button type="button" class="close" aria-label="收起右侧画布" data-act="run-canvas:close">' +
    ico("X", 16) +
    "</button></div>" +
    '<div class="canvas-body">' +
    body +
    "</div>" +
    foot +
    "</section>"
  );
}

function sessionRoom(t) {
  const view = roomState(t);
  const hasCanvas = Boolean(view.canvas);
  const membersUnique = [...new Set([t.owner, t.supplier, t.reviewer, finalApproverOf(t)])];
  const suggestions = suggestionChips(t);

  return (
    '<div class="chat-topbar">' +
    '<div class="chat-title-group">' +
    '<div class="chat-title-text"><small>' +
    esc(t.space === "personal" ? "个人空间" : "采购协作组") +
    " / PR–" +
    esc(t.id) +
    "</small><h1>" +
    esc(t.title) +
    "</h1></div>" +
    tag(t) +
    "</div>" +
    '<div class="chat-head-right">' +
    (t.kind !== "quick"
      ? '<button type="button" class="avatar-stack" data-act="run-canvas:info" title="查看成员职责与终审交接">' +
        membersUnique.map((r) => avatar(r)).join("") +
        "<small>" +
        membersUnique.length +
        " 人协作</small></button>"
      : "") +
    '<button type="button" class="canvas-toggle ' +
    (view.canvas === "output" ? "on" : "") +
    '" data-act="run-canvas:' +
    (view.canvas === "output" ? "close" : "output") +
    '">' +
    ico("FileSpreadsheet", 14) +
    "成果画布</button>" +
    (t.kind !== "quick"
      ? '<button type="button" class="canvas-toggle ' +
        (view.canvas === "agent" ? "on" : "") +
        '" data-act="run-canvas:' +
        (view.canvas === "agent" ? "close" : "agent") +
        '">' +
        ico("Network", 14) +
        "子 Agent</button>"
      : "") +
    '<button type="button" class="canvas-toggle ' +
    (view.canvas === "info" ? "on" : "") +
    '" data-act="run-canvas:' +
    (view.canvas === "info" ? "close" : "info") +
    '">' +
    ico("History", 14) +
    "记录</button>" +
    "</div></div>" +
    pinnedStrip(t) +
    '<div class="chat-stage ' +
    (hasCanvas ? "with-canvas" : "") +
    '">' +
    '<section class="chat-column">' +
    '<div class="chat-scroll">' +
    (t.thread || []).map(renderMessage).join("") +
    renderQuestions(t) +
    (t.kind !== "quick" && t.stage === "draft" ? inlinePlanCard(t, view) : "") +
    (t.kind !== "quick" && t.stage !== "draft"
      ? inlineWorkflowCard(t, view)
      : "") +
    (t.kind !== "quick" && t.stage === "missing"
      ? inlineMissingCard(t, view)
      : "") +
    inlineHandoffCard(t) +
    (t.kind !== "quick" && ["review", "sign", "done"].includes(t.stage)
      ? inlineArtifactCard(t)
      : "") +
    inlineDeliveryCloseoutCard(t) +
    "</div>" +
    '<form id="chatComposerForm" class="chat-composer">' +
    '<div class="chat-suggestions">' +
    suggestions
      .map(
        (s) =>
          '<button type="button" class="suggest-pill" data-act="run-suggest:' +
          encodeURIComponent(s) +
          '">' +
          esc(s) +
          "</button>",
      )
      .join("") +
    "</div>" +
    '<div class="chat-input-box">' +
    '<textarea id="chatInput" maxlength="600" placeholder="' +
    (t.stage === "draft"
      ? "直接发消息改分工（例如「改为依次接力」「挂载到厂价核算」或「确认分工并启动」）…"
      : t.stage === "review" && db.role === t.reviewer
        ? "直接输入修改意见触发局部重算，或输入「审核通过」…"
        : "继续和协调者对话，或输入 @许禾 / @陈序 向同事提问…") +
    '">' +
    esc(view.draftText || "") +
    "</textarea>" +
    '<div class="chat-input-foot">' +
    '<div class="chat-input-tools">' +
    button("run-ask", "@同事提问", "btn", "Users") +
    (t.kind !== "quick" && t.stage === "draft" && t.owner === db.role
      ? button("run-toggle-tweak", "微调表单", "btn", "SlidersHorizontal")
      : "") +
    "</div>" +
    '<button type="submit" class="primary">' +
    ico("Send", 14) +
    "发送</button>" +
    "</div></div></form></section>" +
    rightCanvas(t, view) +
    "</div>"
  );
}

function triggerRework(t, note, scope = "summary") {
  t.versions.push({ v: t.version, note, by: db.role });
  t.version++;
  if (scope === "upstream") {
    t.stage = "missing";
    t.rework = false;
    t.readySummary = false;
    pushThread(t, {
      kind: "user",
      role: db.role,
      actor: people[db.role],
      text: "退回 v" + (t.version - 1) + "（需上游重补资料）：" + note,
    });
    pushThread(t, {
      kind: "coordinator",
      actor: "协调者",
      text: "已记录意见并退回第 01 步，已通知 @" + people[t.supplier] + " 重新补充《" + cat(t).file + "》。交期台账核对明细仍可复用。",
    });
    changed(t, "退回 v" + (t.version - 1) + " 并要求上游重新补件");
  } else {
    t.stage = "running";
    t.rework = true;
    t.auto = true;
    t.nextTick = Date.now() + 3400;
    pushThread(t, {
      kind: "user",
      role: db.role,
      actor: people[db.role],
      text: "针对 v" + (t.version - 1) + " 提出修改意见：" + note,
    });
    pushThread(t, {
      kind: "coordinator",
      actor: "协调者",
      text: "收到。已保留两份上游明细不重复执行，仅调度 " + cat(t).agents[2] + " 按你的要求重算汇总并生成 v" + t.version + "。",
    });
    changed(t, "退回 v" + (t.version - 1) + " 并触发汇总重算：" + note);
  }
}

function createTaskFromPrompt(goal) {
  const isQuick =
    /查一下|查华东|查询|缺口|安全水位|口径|是什么|帮我查/.test(goal) &&
    !/比价|审核|复盘|许禾|陈序|协作|分工|提交采购建议/.test(goal);
  const type = /库存|补货|仓库|缺口|安全水位/.test(goal)
    ? 1
    : /销售|月报|经营|复盘/.test(goal)
      ? 2
      : 0;
  const id = String(
    Math.max(42, ...db.tasks.map((x) => +x.id || 0)) + 1,
  ).padStart(3, "0");
  const titleText =
    goal.split(/[，。！？\n]/)[0].slice(0, 32) || categories[type].out;

  if (isQuick) {
    if (needsAuthorization(type)) return toast("请先到知识与资料的业务系统页授权当前员工。");
    const c = categories[type];
    const item = newTask(id, titleText, type, "quick", "2026-12-04", {
      kind: "quick",
      space: db.space,
      goal,
      owner: db.role,
      quickSummary: c.advice,
      thread: [
        {
          id: "m-" + id + "-1",
          time: now(),
          kind: "user",
          role: db.role,
          actor: people[db.role],
          text: goal,
        },
        {
          id: "m-" + id + "-2",
          time: now(),
          kind: "agent",
          actor: c.agents[0],
          lane: 0,
          text:
            "已通过受控业务视图实时查得：" +
            c.rows.map((r) => r[0] + "（" + r[1] + "，周期 " + r[2] + "）").join("；") +
            "。" +
            c.advice +
            " 如需发起正式补货/比价并走团队审签，可直接点击上方或回复「升级为多人协作」。",
          grant: connectorKey(type),
          citations: [{ label: c.other + " · 现行有效", catIndex: type }],
          provenance:
            "语义视图：" +
            c.other +
            " · OBO 身份：" +
            people[db.role] +
            " 行级只读 · L0 免打扰直达",
        },
      ],
    });
    event(item, "发起即时 L0 对话并直接返回结果");
    db.tasks.unshift(item);
    unsentGoal = "";
    save();
    goto("detail", id);
    return;
  }

  const c = categories[type];
  const item = newTask(id, titleText, type, "draft", "2026-12-04", {
    kind: "collab",
    space: db.space,
    goal,
    owner: db.role,
    finalApprover: db.role,
    assets: [],
    thread: [
      {
        id: "m-" + id + "-1",
        time: now(),
        kind: "user",
        role: db.role,
        actor: people[db.role],
        text: goal,
      },
      {
        id: "m-" + id + "-2",
        time: now(),
        kind: "coordinator",
        actor: "协调者",
        text:
          "已为你起草分工方案：建议按「分头处理后汇总」由 " +
          c.agents[0] +
          " 和 " +
          c.agents[1] +
          " 并行整理，再由 " +
          c.agents[2] +
          " 汇总提交《" +
          c.out +
          "》。你可以直接在下方发消息调整分工（比如“改为依次接力”“把补件人改成林岚”），确认无误后点击开始执行。",
      },
    ],
  });
  event(item, "发起对话并生成分工草案");
  db.tasks.unshift(item);
  unsentGoal = "";
  save();
  goto("detail", id);
}

function handleConversationalMessage(t, text) {
  const view = roomState(t);
  const c = cat(t);

  // 1. Direct @colleague mention creates an actionable question card
  const mentionIdx = people.findIndex(
    (name, idx) => idx !== db.role && text.includes("@" + name),
  );
  if (mentionIdx >= 0 && t.stage !== "draft") {
    (t.questions ??= []).push({
      id: crypto.randomUUID(),
      text,
      to: mentionIdx,
      from: db.role,
      lane: view.canvas === "agent" ? view.active : -1,
      answer: "",
    });
    changed(t, "在对话中向 " + people[mentionIdx] + " 提问（已进入对方待办）");
    return;
  }

  // 2. Quick conversation mode
  if (t.kind === "quick") {
    pushThread(t, {
      kind: "user",
      role: db.role,
      actor: people[db.role],
      text,
    });
    if (/升级|多人|分工|审签|许禾|陈序/.test(text)) {
      upgradeQuickToCollab(t);
      return;
    }
    if (needsAuthorization(t.type)) {
      pushThread(t, { kind: "system", text: "请先到知识与资料的业务系统页授权当前员工。" });
      changed(t, "等待本人授权");
      return;
    }
    pushThread(t, {
      kind: "agent",
      grant: connectorKey(t.type),
      actor: c.agents[0],
      lane: 0,
      text:
        "结合团队口径词典与实时数据补充说明：" +
        c.rows[1][0] +
        "当前消耗速率较快，若按本周采购计划执行建议提前 2 天锁单。需要我把这次核查升级为多人协作并交财务审核吗？",
      citations: [{ label: c.other + " · 现行有效", catIndex: t.type }],
    });
    changed(t, "在即时对话中继续追问");
    return;
  }

  // 3. Draft plan natural-language editing!
  if (t.stage === "draft") {
    pushThread(t, {
      kind: "user",
      role: db.role,
      actor: people[db.role],
      text,
    });
    if (t.owner !== db.role) {
      pushThread(t, {
        kind: "coordinator",
        actor: "协调者",
        text: "已记录你的建议，当前分工草案需由发起人 " + people[t.owner] + " 确认调整或启动。",
      });
      changed(t, "在分工草案中补充了建议");
      return;
    }
    const updates = [];
    if (/^(?:请)?(?:把|将)?(?:补件人|协调人|(?:内容)?审核人)改/.test(text)) {
      const roles = new Map();
      for (const clause of text.replace(/[。！!]$/, "").split(/\s*[,，]\s*/)) {
        const match = /^(?:请)?(?:把|将)?(补件人|协调人|(?:内容)?审核人)改(?:为|成|回)(.+)$/.exec(clause);
        const key = match?.[1].includes("审核") ? "reviewer" : "supplier";
        const idx = match ? people.indexOf(match[2]) : -1;
        if (idx < 0 || roles.has(key)) {
          pushThread(t, {
            kind: "coordinator",
            actor: "协调者",
            text: "未更改分工，请核对两项职责与成员姓名，或打开微调分工选择。",
          });
          changed(t, "保留当前分工");
          return;
        }
        roles.set(key, idx);
      }
      roles.forEach((idx, key) => {
        t[key] = idx;
        updates.push((key === "supplier" ? "补件人" : "内容审核人") + "已调整为 " + people[idx]);
      });
    }
    const command = /^(?:请)?(挂载|取消挂载|卸载)\s*(.*?)[。！!]?$/.exec(text.trim());
    if (command) {
      const choices = [...enabledAssets("tools"), ...enabledAssets("skills")];
      const ids = new Set(t.assets || []);
      for (const term of command[2].split(/\s*(?:和|、|与|，|,)\s*/)) {
        const matches = choices.filter((x) => x.name === term);
        if (matches.length !== 1) {
          pushThread(t, {
            kind: "coordinator",
            actor: "协调者",
            text: "未识别全部工具或 Skill，分工未更改。请在微调分工中选择可用能力。",
          });
          changed(t, "保留当前分工");
          return;
        }
        if (command[1] === "挂载") ids.add(matches[0].id);
        else ids.delete(matches[0].id);
      }
      t.assets = [...ids];
      updates.push("当前已挂载工具与 Skill 共 " + ids.size + " 项");
    } else if (/依次|接力|串行/.test(text)) {
      t.mode = 1;
      updates.push("依赖方式已改为「依次接力」");
    } else if (/并行|分头|汇总/.test(text)) {
      t.mode = 0;
      updates.push("依赖方式已改为「分头处理后汇总」");
    }
    if (!command && /确认分工|开始执行|启动|就这样/.test(text)) {
      launchDraftTask(t);
      return;
    }
    pushThread(t, {
      kind: "coordinator",
      actor: "协调者",
      text: updates.length
        ? "已按你的指令更新下方分工卡：" + updates.join("；") + "。核对无误后可直接点「确认分工并开始执行」或回复“确认启动”。"
        : "明白，已把这条要求记入任务上下文并同步给执行 Agent。如方案无需再调，点击下方按钮即可启动执行。",
    });
    changed(t, updates.length ? "通过对话调整了分工方案" : "在分工草案中补充说明");
    return;
  }

  // 4. Review stage: reviewer can drive rework or approval directly in chat!
  if (t.stage === "review" && db.role === t.reviewer) {
    if (/通过|没问题|同意|审核通过/.test(text)) {
      t.approvedBy = db.role;
      t.stage = "sign";
      pushThread(t, {
        kind: "user",
        role: db.role,
        actor: people[db.role],
        text,
      });
      pushThread(t, {
        kind: "coordinator",
        actor: "协调者",
        text: "已记录审核通过 v" + t.version + "，并通知最终确认人 @" + people[finalApproverOf(t)] + " 签署交付。",
      });
      changed(t, "通过对话审核通过 v" + t.version);
      return;
    }
    if (/修改|排序|总价|退回|重算|运费|重做|补充/.test(text)) {
      const scope = /上游|重新补件|重传/.test(text) ? "upstream" : "summary";
      triggerRework(t, text, scope);
      return;
    }
  }

  // 5. Missing stage: supplier typing submission intent
  if (t.stage === "missing" && db.role === t.supplier && /补件|回函|提交|上传/.test(text)) {
    supplement(t);
    return;
  }

  // 6. Sign stage: final approver signing via chat
  if (t.stage === "sign" && db.role === finalApproverOf(t) && /签署|确认交付|同意交付/.test(text)) {
    handle("sign");
    return;
  }

  // 7. Done stage: save as Agent via conversation
  if (/沉淀|存成.*Agent|新建.*Agent/i.test(text)) {
    pushThread(t, {
      kind: "user",
      role: db.role,
      actor: people[db.role],
      text,
    });
    pushThread(t, {
      kind: "coordinator",
      actor: "协调者",
      text: "已根据本次「" + t.title + "」的成功分工与验收口径生成团队 Agent 草案，已为你打开对话式发布确认窗。",
    });
    save();
    render();
    goto("agents");
    setTimeout(() => submitForm("author", {
      name: c.label + "专项助手",
      desc: "沉淀自 PR-" + t.id + "，自动完成" + c.steps.join(" → "),
      body: "1. 读取团队知识库与受控业务视图；\n2. 按「" + modes[t.mode] + "」拆分执行；\n3. 产出《" + c.out + "》并绑定审签版本。",
    }), 80);
    return;
  }

  // Default conversational reply
  pushThread(t, {
    kind: "user",
    role: db.role,
    actor: people[db.role],
    text,
  });
  pushThread(t, {
    kind: "coordinator",
    actor: "协调者",
    text:
      "已同步至共享对话与相关 Agent。当前状态：" +
      pendingText(t) +
      "。你可以点内嵌工作流节点查看子 Agent 细节，或随时 @同事 发起问答。",
  });
  changed(t, "在共享对话中补充说明");
}

function previewTransfer(t, upgrade = false) {
  if (t.space !== "personal" || t.owner !== db.role) return;
  const summary = cat(t).advice;
  modal(
    "移交至采购协作组",
    '<p class="intro">仅共享下方建议快照。个人对话、查询明细和原始资料保留在个人空间。</p>' +
      '<label class="inlinecheck"><input type="checkbox" id="shareSummary"> 移交建议 · v1</label><p>' + esc(summary) + "</p>",
    button("run-publish-summary:" + (upgrade ? "plan" : "quick"), "确认移交成果", "primary", "Check"),
  );
}

function upgradeQuickToCollab(t) {
  if (t.space === "personal") return previewTransfer(t, true);
  const c = cat(t);
  t.kind = "collab";
  t.stage = "draft";
  t.space = "team";
  db.space = "team";
  pushThread(t, {
    kind: "coordinator",
    actor: "协调者",
    text:
      "已将本次即时对话平滑升级为团队多人协作，并保留全部上下文。已生成「" +
      c.label +
      "」分工草案，请核对补件人与审核人后确认启动。",
  });
  changed(t, "将即时对话升级为多人协作分工");
}

function launchDraftTask(t) {
  if (t.stage !== "draft" || t.owner !== db.role) return;
  t.stage = "missing";
  const { model, fallback, cap } = db.settings;
  t.route = { model, fallback, cap };
  t.agentRuns = cat(t).agents.map((name, i) => {
    const x = assignedAgent(t, i);
    return { id: x?.id, name, version: x?.version || "1.0" };
  });
  t.mounts = (t.assets || [])
    .map(assetFor)
    .filter(Boolean)
    .map(({ name, version }) => ({ name, version }));
  t.parallelPending = t.mode === 0;
  t.auto = true;
  t.nextTick = Date.now() + 3600;
  pushThread(t, {
    kind: "system",
    actor: "系统",
    text:
      people[db.role] +
      " 已确认分工并启动协作 · 模式：" +
      modes[t.mode] +
      " · 固定模型：" +
      modelPool[model],
  });
  pushThread(t, {
    kind: "agent",
    actor: cat(t).agents[0],
    lane: 0,
    text:
      "已接收任务。需要 @" +
      people[t.supplier] +
      " 补充《" +
      cat(t).file +
      "》后继续整理；" +
      (t.mode === 0
        ? cat(t).agents[1] + " 已并行启动，不受缺件阻塞。"
        : "当前为依次接力模式，补齐后将顺次转交下一节点。"),
  });
  changed(t, "授权分工，已派发就绪的执行分支");
}

function sessionAction(act) {
  const parts = act.split(":");
  const a = parts[0],
    b = parts[1],
    c = parts[2];

  if (a === "home-starter") {
    const s = homeStarters[+b];
    if (!s) return;
    unsentGoal = s.prompt;
    if ($("homeGoalText")) {
      $("homeGoalText").value = unsentGoal;
      $("homeGoalText").focus();
    }
    return;
  }
  if (a === "home-insert") {
    const token = act.slice("home-insert:".length);
    const el = $("homeGoalText");
    if (!el) return;
    el.value = (el.value ? el.value + " " : "") + token;
    unsentGoal = el.value;
    el.focus();
    return;
  }
  if (a === "home-submit") {
    const el = $("homeGoalText");
    const goal = el ? el.value.trim() : unsentGoal.trim();
    if (!goal) {
      el?.focus();
      return;
    }
    createTaskFromPrompt(goal);
    return;
  }
  if (a === "run-openquestion") {
    const task = byId(b);
    if (!task) return;
    goto("detail", b);
    requestAnimationFrame(() => {
      document.getElementById("q-" + c)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return;
  }

  const t = byId(taskId);
  if (!t) return;
  const v = roomState(t);

  if (a === "run-canvas") {
    v.canvas = b === "close" ? null : b;
    v.noAutoScroll = true;
    render();
    return;
  }
  if (a === "run-inspect") {
    v.active = Number(b);
    v.canvas = "agent";
    v.noAutoScroll = true;
    render();
    return;
  }
  if (a === "run-toggle-tweak") {
    v.tweakOpen = !v.tweakOpen;
    v.noAutoScroll = true;
    render();
    return;
  }
  if (a === "run-toggle-diff") {
    v.diffMode = !v.diffMode;
    v.noAutoScroll = true;
    render();
    return;
  }
  if (a === "run-launch") {
    launchDraftTask(t);
    return;
  }
  if (a === "run-upgrade-collab") {
    upgradeQuickToCollab(t);
    return;
  }
  if (a === "run-promote-team") return previewTransfer(t);
  if (a === "run-publish-summary") {
    if (t.space !== "personal" || t.owner !== db.role) return;
    if (!$("shareSummary")?.checked) {
      toast("请选择要移交的建议快照");
      $("shareSummary")?.focus();
      return;
    }
    const id = String(Math.max(42, ...db.tasks.map((item) => Number(item.id) || 0)) + 1).padStart(3, "0");
    const summary = cat(t).advice;
    const copy = newTask(id, cat(t).out, t.type, "quick", t.day, {
      kind: "quick", owner: db.role, goal: summary, quickSummary: summary,
    });
    pushThread(copy, {kind: "system", actor: "系统", text: "已将本次个人空间对话移交至「采购协作组」，仅共享所选成果快照。"});
    pushThread(copy, {kind: "agent", actor: cat(t).agents[0], text: summary});
    event(copy, "接收个人空间的建议快照");
    db.tasks.unshift(copy);
    db.space = "team";
    closeModal();
    save();
    goto("detail", copy.id);
    if (b === "plan") upgradeQuickToCollab(copy);
    return;
  }
  if (a === "run-suggest") {
    const text = decodeURIComponent(act.slice("run-suggest:".length));
    v.draftText = text;
    if ($("chatInput")) {
      $("chatInput").value = text;
      $("chatInput").focus();
    }
    return;
  }
  if (a === "run-chat") {
    const el = $("chatInput");
    const text = el ? el.value.trim() : "";
    if (!text) {
      el?.focus();
      toast("请先输入想对协调者或同事说的话");
      return;
    }
    v.draftText = "";
    handleConversationalMessage(t, text);
    return;
  }
  if (a === "run-ask") {
    const prefill = $("chatInput")?.value.trim() || "";
    modal(
      "@同事发起问答（写入对方待办）",
      '<form id="askForm"><label>接收同事<select id="askTo">' +
        people
          .map((n, i) =>
            i !== db.role
              ? '<option value="' + i + '">' + n + " · " + jobs[i] + "</option>"
              : "",
          )
          .join("") +
        '</select></label><label>问题内容<textarea id="askBody" required maxlength="400" placeholder="例如：禾森包装的正式盖章报价单大约几点能补齐？">' +
        esc(prefill) +
        "</textarea></label></form>",
      button("run-confirmask", "发送至对方待办", "primary", "Send"),
    );
    return;
  }
  if (a === "run-confirmask") {
    const text = $("askBody")?.value.trim();
    if (!text) {
      $("askBody")?.focus();
      return;
    }
    const to = Number($("askTo").value);
    (t.questions ??= []).push({
      id: crypto.randomUUID(),
      text,
      to,
      from: db.role,
      lane: v.canvas === "agent" ? v.active : -1,
      answer: "",
    });
    v.draftText = "";
    changed(t, "已请 " + people[to] + " 答复问题（已写入对方待办）");
    return;
  }
  if ((a === "run-row-comment" || a === "run-row-comment-save") &&
      (Number(b) !== t.version || t.versions.some((item) => item.v === Number(b)))) {
    toast("历史版本只读，请回到当前版本后添加批注");
    return;
  }
  if (a === "run-row-comment") {
    const ver = Number(b);
    const rowName = decodeURIComponent(c || "");
    modal(
      "针对「" + esc(rowName) + "」行添加批注",
      '<form id="rowCommentForm"><label>批注或修改建议（关联 v' +
        ver +
        '）<textarea id="rowCommentText" required maxlength="300" placeholder="例如：请核实这一行含税单价是否包含干线运费"></textarea></label></form>',
      button(
        "run-row-comment-save:" + ver + ":" + encodeURIComponent(rowName),
        "保存批注并同步到对话",
        "primary",
        "Check",
      ),
    );
    return;
  }
  if (a === "run-row-comment-save") {
    const text = $("rowCommentText")?.value.trim();
    if (!text) {
      $("rowCommentText")?.focus();
      return;
    }
    const ver = Number(b);
    const rowName = decodeURIComponent(c || "");
    (t.inlineComments ??= []).push({
      v: ver,
      row: rowName,
      author: people[db.role],
      text,
      time: now(),
    });
    pushThread(t, {
      kind: "user",
      role: db.role,
      actor: people[db.role],
      text: "在 v" + ver + "「" + rowName + "」行添加了批注：" + text,
    });
    v.noAutoScroll = false;
    changed(t, "已在「" + rowName + "」行添加批注");
    return;
  }
  if (a === "run-handoff-open") {
    modal(
      "交接终审职责",
      '<p class="intro">提名一位同事接任本任务的最终确认人。在对方点击接受之前，当前版本的终审权仍归你所有。</p><label>拟接任人<select id="handoffTo">' +
        people
          .map((n, i) =>
            i !== finalApproverOf(t)
              ? '<option value="' + i + '">' + n + " · " + jobs[i] + "</option>"
              : "",
          )
          .join("") +
        "</select></label>",
      button("run-handoff-send", "发出接任邀请", "primary", "Send"),
    );
    return;
  }
  if (a === "run-handoff-send") {
    const to = Number($("handoffTo").value);
    t.pendingHandoff = to;
    pushThread(t, {
      kind: "system",
      actor: "系统",
      text: people[db.role] + " 邀请 " + people[to] + " 接任终审职责（待对方接受后生效）。",
    });
    changed(t, "已邀请 " + people[to] + " 接任终审");
    return;
  }
  if (a === "run-handoff-accept" && t.pendingHandoff === db.role) {
    t.finalApprover = db.role;
    t.pendingHandoff = null;
    pushThread(t, {
      kind: "system",
      actor: "系统",
      text: people[db.role] + " 已接受终审交接，现为本任务最终确认人。",
    });
    changed(t, "已接受终审交接");
    return;
  }
  if (a === "run-handoff-decline" && t.pendingHandoff === db.role) {
    t.pendingHandoff = null;
    pushThread(t, {
      kind: "system",
      actor: "系统",
      text: people[db.role] + " 谢绝了终审交接，终审权保留在 " + people[finalApproverOf(t)] + "。",
    });
    changed(t, "已谢绝终审交接");
    return;
  }
  if (a === "run-archive-kb" && t.stage === "done" && !t.archivedToKb) {
    t.archivedToKb = true;
    (db.knowledge ??= []).unshift({
      id: "kb-pr-" + t.id,
      title: t.title + " · " + cat(t).out + "（v" + t.version + " 终审版）",
      scope: "团队共享 · 审签沉淀",
      source: "PR-" + t.id + " 归档",
      status: "现行有效",
      catIndex: t.type,
      summary: cat(t).advice,
    });
    pushThread(t, {
      kind: "system",
      actor: "系统",
      text: "已将 " + cat(t).out + " v" + t.version + " 归档入团队知识库，后续对话可直接检索引用。",
    });
    changed(t, "已归档至团队知识库");
    return;
  }
  if (a.startsWith("run-writeback-")) {
    if (!mayWritePurchase(t) || t.writeback?.status === "done") return;
    const rows = computeArtifact(t, t.version).displayRows;
    const record = "PR-" + t.id + "-v" + t.version;
    if (a === "run-writeback-preview" && !t.writeback) {
      modal("L2 业务系统写回变更预览",
        '<p class="intro">金蝶云星空 ERP · 采购申请单 · ' + esc(record) + '</p>' +
        '<label>拟选供应商<select id="purchaseSupplier"><option value="">从终审版表格选择</option>' +
        rows.map(([supplier]) => "<option>" + esc(supplier) + "</option>").join("") + "</select></label>",
        button("close", "关闭", "btn") + button("run-writeback-read", "读取原值并预览", "primary"));
      return;
    }
    if (a === "run-writeback-read" && !t.writeback) {
      const supplier = $("purchaseSupplier")?.value;
      if (!supplier || !rows.some(([name]) => name === supplier)) return toast("请选择终审版供应商");
      t.writeback = { status: "pending", summary: supplier, key: crypto.randomUUID(), record };
      save();
    }
    const draft = t.writeback;
    if (!draft || draft.record !== record || !rows.some(([name]) => name === draft.summary)) return;
    if (draft.status === "pending" && (a === "run-writeback-preview" || a === "run-writeback-read")) {
      modal("L2 业务系统写回变更预览",
        '<div class="wb-diff">' +
        "<div><span>目标系统</span><b>金蝶云星空 ERP · 采购申请单</b></div>" +
        "<div><span>业务单号</span><b>" + esc(record) + "</b></div>" +
        "<div><span>幂等键</span><b style='overflow-wrap:anywhere'>" + esc(draft.key) + "</b></div>" +
        "<div><span>拟选供应商</span><em>待选择 →</em><b>" + esc(draft.summary) + "</b></div>" +
        "<div><span>依据成果版本</span><b>" + esc(cat(t).out) + " v" + t.version + "</b></div></div>" +
        '<label class="inlinecheck"><input type="checkbox" id="receiptDelay"> 演示回执延迟</label>',
        button("run-writeback-cancel:" + draft.key, "取消本次写回", "btn") +
        button("run-writeback-confirm:" + draft.key, "批准写入系统（幂等执行）", "primary", "ShieldCheck"));
      return;
    }
    if (draft.status === "pending" && b === draft.key && a === "run-writeback-cancel") {
      delete t.writeback;
      changed(t, "已取消本次写回");
      return;
    }
    if (draft.status === "pending" && b === draft.key && a === "run-writeback-confirm") {
      if ($("receiptDelay")?.checked) {
        draft.status = "reconciling";
        changed(t, "等待对账，系统不会重复写入");
        return;
      }
    } else if (a !== "run-writeback-check" || draft.status !== "reconciling") return;
    draft.status = "done";
    draft.docNo = "PO-20261203-" + t.id;
    draft.system = "金蝶云星空 ERP";
    changed(t, "已核对采购回执");
    return;
  }

  const q = t.questions?.find((x) => x.id === b);
  if (!q || q.to !== db.role || q.answer) return;
  if (a === "run-answer")
    modal(
      "答复 " + people[q.from],
      "<p>" +
        esc(q.text) +
        '</p><label>回复内容<textarea id="answerText" maxlength="600" placeholder="写下你的说明或进展"></textarea></label>',
      button("run-reply:" + b, "提交答复", "primary", "Send"),
    );
  if (a === "run-reply") {
    const text = $("answerText").value.trim();
    if (!text) {
      $("answerText").focus();
      return;
    }
    q.answer = text;
    changed(t, "已答复 " + people[q.from] + "，问答已保存在对话流");
  }
}

document.addEventListener("input", (e) => {
  if (e.target.id === "homeGoalText") unsentGoal = e.target.value;
  if (e.target.id === "chatInput" && byId(taskId)) {
    roomState(byId(taskId)).draftText = e.target.value;
  }
});

document.addEventListener("change", (e) => {
  const t = byId(taskId);
  if (!t || t.stage !== "draft" || db.role !== t.owner) return;
  const el = e.target;
  if (el.dataset.asset) {
    const ids = new Set(t.assets || []);
    if (el.checked) ids.add(el.dataset.asset);
    else ids.delete(el.dataset.asset);
    t.assets = [...ids];
    roomState(t).noAutoScroll = true;
    save();
    render();
    return;
  }
  const k = el.dataset.plan;
  if (!k) return;
  if (k === "day" && !el.value) {
    el.value = t.day;
    return;
  }
  if (k.startsWith("agent")) {
    const agents = [...cat(t).agents];
    const index = Number(k.slice(5)),
      selected = enabledAssets("agents").find((x) => x.id === el.value);
    if (!selected) return;
    (t.agentIds ??= {})[index] = selected.id;
    agents[index] = selected.name;
    t.agents = agents;
  } else if (k === "type") {
    t.type = Number(el.value);
    delete t.agents;
    delete t.agentIds;
  } else {
    t[k] = k === "day" ? el.value : Number(el.value);
  }
  roomState(t).noAutoScroll = true;
  save();
  render();
});

let repaintRuns = false;
function resumeSimulation() {
  let didChange = false;
  for (const t of db.tasks) {
    if (!t.auto || t.nextTick > Date.now()) continue;
    if (t.parallelPending && t.failure !== 1) {
      t.parallelPending = false;
      event(t, "完成独立分支，明细已就绪", cat(t).agents[1]);
      pushThread(t, {
        kind: "agent",
        actor: cat(t).agents[1],
        lane: 1,
        text: "独立分支「" + cat(t).steps[1] + "」已完成，明细已就绪，等待另一分支汇合。",
        citations: [{ label: cat(t).other + " · 现行有效", catIndex: t.type }],
      });
    } else if (t.stage === "running" && t.failure == null) {
      advance(t, false);
    } else continue;
    t.nextTick = Date.now() + 3600;
    didChange = true;
  }
  if (didChange) {
    save();
    repaintRuns = true;
  }
  if (!repaintRuns || document.hidden || $("dialog").open) return;
  if (document.activeElement?.matches("textarea,input,select")) return;
  repaintRuns = false;
  render();
}
setInterval(resumeSimulation, 900);
