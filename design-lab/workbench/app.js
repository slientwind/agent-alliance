"use strict";
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const ico = (name, size = 18) =>
  '<svg width="' +
  size +
  '" height="' +
  size +
  '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#i-' +
  name +
  '"/></svg>';
const button = (act, label, cls = "btn", icon = "") =>
  '<button type="button" class="' +
  cls +
  '" data-act="' +
  act +
  '">' +
  (icon ? ico(icon, 16) : "") +
  label +
  "</button>";
const glyph = (name, tone = "sage") =>
  '<span class="glyph ' + tone + '">' + ico(name, 20) + "</span>";
const people = ["林岚", "许禾", "陈序"];
const jobs = ["采购负责人", "品控专员", "财务审核人"];
const avatar = (r) =>
  '<span class="avatar person' + r + '">' + people[r].slice(-1) + "</span>";

const spacesMeta = {
  team: {
    id: "team",
    name: "采购协作组",
    sub: "团队空间",
    context: "采购协作组 · 已挂载团队知识库、ERP/库存只读视图与交付母版",
  },
  personal: {
    id: "personal",
    name: "个人空间",
    sub: "私密直达",
    context: "个人空间 · 私密对话对管理员不可见，成熟后可一键移交团队",
  },
};

const categories = [
  {
    label: "采购比价",
    icon: "Package",
    tone: "sage",
    agents: ["报价助手", "交期助手", "采购分析助手"],
    steps: ["整理含税报价", "核对交付周期", "汇总比价建议"],
    file: "供应商报价回函",
    other: "供应商交期台账",
    out: "供应商比价建议书",
    metric: "含税到厂价",
    rows: [
      ["青川纸业", "¥ 3.80 / 件", "7 天"],
      ["禾森包装", "¥ 3.65 / 件", "10 天"],
    ],
    columns: ["供应商", "含税到厂价", "交期"],
    advice: "禾森单价较低。若需一周内到货，建议选择青川。",
  },
  {
    label: "库存核查",
    icon: "Boxes",
    tone: "sand",
    agents: ["库存助手", "交期助手", "采购分析助手"],
    steps: ["梳理可用库存", "核实补货周期", "汇总补货建议"],
    file: "仓库盘点回执",
    other: "补货周期台账",
    out: "库存补货建议",
    metric: "可用库存",
    rows: [
      ["缓冲纸", "1,240 卷", "7 天"],
      ["封箱胶", "680 卷", "5 天"],
    ],
    columns: ["物料", "可用库存", "补货周期"],
    advice: "封箱胶库存接近安全线，建议优先纳入补货计划。",
  },
  {
    label: "经营复盘",
    icon: "FileSpreadsheet",
    tone: "blue",
    agents: ["经营分析助手", "账目助手", "报表助手"],
    steps: ["整理销售明细", "核对结算口径", "汇总经营简报"],
    file: "经营明细回执",
    other: "结算口径说明",
    out: "月度经营简报",
    metric: "净销售额",
    rows: [
      ["直营网店", "¥ 186,400", "+8.2%"],
      ["渠道分销", "¥ 124,700", "+3.4%"],
    ],
    columns: ["渠道", "净销售额", "环比"],
    advice: "直营网店增幅较高。建议复盘重点活动对成交的贡献。",
  },
];

const modes = ["分头处理后汇总", "依次接力"];
const key = "alliance-workbench-demo-2";
const now = () =>
  new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());

const newTask = (id, title, type, stage, day, options = {}) => ({
  id,
  title,
  type,
  stage,
  day,
  kind: "collab",
  space: "team",
  mode: 0,
  version: 1,
  owner: 0,
  finalApprover: options.owner ?? 0,
  pendingHandoff: null,
  supplier: 1,
  reviewer: 2,
  events: [],
  remarks: [],
  versions: [],
  thread: [],
  inlineComments: [],
  archivedToKb: false,
  writeback: null,
  ...options,
});

function defaultKnowledge() {
  return [
    {
      id: "kb-1",
      title: "供应商交期台账（2026 Q4）",
      scope: "团队共享",
      source: "飞书知识库 · 增量同步",
      status: "现行有效",
      catIndex: 0,
      summary: "记录青川纸业（7 天）、禾森包装（10 天）等核心包材商合同交期与违约口径。",
    },
    {
      id: "kb-2",
      title: "华东仓安全库存与补货周期台账",
      scope: "团队共享",
      source: "ERP 只读快照",
      status: "现行有效",
      catIndex: 1,
      summary: "缓冲纸安全线 1,000 卷（7 天）、封箱胶安全线 800 卷（5 天）。",
    },
    {
      id: "kb-3",
      title: "渠道销售结算与净销售额口径说明",
      scope: "全企公共底座",
      source: "财务制度库 v3",
      status: "现行有效",
      catIndex: 2,
      summary: "净销售额扣除退货冲红与平台补贴，直营与分销按发货确认日归集。",
    },
    {
      id: "kb-4",
      title: "2024 旧版包材比价模板（已作废）",
      scope: "历史归档",
      source: "本地上传",
      status: "已作废屏蔽",
      catIndex: 0,
      summary: "检索默认自动屏蔽，避免误引旧税率口径。",
    },
  ];
}

function seed() {
  return {
    role: 0,
    space: "team",
    knowledge: defaultKnowledge(),
    tasks: [
      newTask("042", "冬季包材供应商比价", 0, "missing", "2026-12-04", {
        goal: "对比青川纸业和禾森包装的含税到厂价与交期，请许禾核对回函、陈序审核，周五前提交采购建议。",
        events: [
          ["10:42", "交期助手", "已完成两家供应商的交期核对"],
          ["10:38", "报价助手", "请许禾补充禾森包装的报价回函"],
          ["10:30", "林岚", "确认分工，启动了本次协作"],
        ],
        thread: [
          {
            id: "m-042-1",
            time: "10:28",
            kind: "user",
            role: 0,
            actor: "林岚",
            text: "对比青川纸业和禾森包装的含税到厂价与交期，请许禾核对回函、陈序审核，周五前提交采购建议。",
          },
          {
            id: "m-042-2",
            time: "10:29",
            kind: "coordinator",
            actor: "协调者",
            text: "明白。按「分头处理后汇总」并行推进效率最高：报价助手整理含税报价，交期助手同步核对台账，汇总后交陈序审核，最终由你签署交付。",
          },
          {
            id: "m-042-3",
            time: "10:30",
            kind: "system",
            actor: "系统",
            text: "林岚已确认分工并启动执行 · 固定模型 Qwen · 通用",
          },
          {
            id: "m-042-4",
            time: "10:38",
            kind: "agent",
            actor: "报价助手",
            lane: 0,
            text: "已解析青川纸业回函（含税到厂价 ¥ 3.80 / 件），但禾森包装的正式报价回函缺失。已挂起本分支并通知 @许禾 补传，不会影响交期核对并行推进。",
            citations: [{ label: "供应商报价回函 · 青川", catIndex: 0 }],
          },
          {
            id: "m-042-5",
            time: "10:42",
            kind: "agent",
            actor: "交期助手",
            lane: 1,
            text: "两家供应商交期核对完毕：青川纸业 7 天、禾森包装 10 天。明细已就绪，报价分支补齐后即可自动汇总。",
            citations: [{ label: "供应商交期台账 · 现行有效", catIndex: 0 }],
            provenance: "语义视图：供应商交期台账 · OBO 权限：采购协作组只读 · L0 直达",
          },
        ],
      }),
      newTask("041", "十一月渠道销售复盘", 2, "sign", "2026-12-03", {
        goal: "核对十一月各渠道销售明细与结算口径，汇总月度经营简报并提交财务审核。",
        approvedBy: 2,
        events: [
          ["09:50", "陈序", "审核通过 v1，等待林岚签署"],
          ["09:32", "报表助手", "已生成月度经营简报 v1"],
        ],
        thread: [
          {
            id: "m-041-1",
            time: "09:10",
            kind: "user",
            role: 0,
            actor: "林岚",
            text: "核对十一月各渠道销售明细与结算口径，汇总月度经营简报并提交陈序审核。",
          },
          {
            id: "m-041-2",
            time: "09:32",
            kind: "agent",
            actor: "报表助手",
            lane: 2,
            text: "已按财务标准口径汇总十一月渠道经营简报 v1：直营网店 ¥ 186,400（+8.2%），渠道分销 ¥ 124,700（+3.4%）。",
            citations: [{ label: "结算口径说明 · 财务 v3", catIndex: 2 }],
          },
          {
            id: "m-041-3",
            time: "09:50",
            kind: "user",
            role: 2,
            actor: "陈序",
            text: "已核对直营与分销口径无误，审核通过 v1，请林岚最终签署交付。",
          },
        ],
      }),
      newTask("040", "华东仓安全库存核查", 1, "running", "2026-12-05", {
        goal: "核对华东仓包材可用库存和补货周期，列出需要优先补货的物料。",
        events: [["09:28", "林岚", "启动库存核查"]],
        thread: [
          {
            id: "m-040-1",
            time: "09:26",
            kind: "user",
            role: 0,
            actor: "林岚",
            text: "核对华东仓包材可用库存和补货周期，列出需要优先补货的物料。",
          },
          {
            id: "m-040-2",
            time: "09:28",
            kind: "coordinator",
            actor: "协调者",
            text: "已派发库存助手与交期助手并行核查华东仓数据，完成后由采购分析助手汇总补货建议。",
          },
        ],
      }),
      newTask("039", "渠道经营月报", 2, "review", "2026-12-04", {
        goal: "复盘十月各渠道销售表现，生成渠道经营月报提交财务审核。",
        events: [["09:15", "报表助手", "已提交月度经营简报 v1"]],
        thread: [
          {
            id: "m-039-1",
            time: "09:00",
            kind: "user",
            role: 0,
            actor: "林岚",
            text: "整理十月渠道经营月报并请陈序复核结算口径。",
          },
          {
            id: "m-039-2",
            time: "09:15",
            kind: "agent",
            actor: "报表助手",
            lane: 2,
            text: "月度经营简报 v1 已生成，等待陈序在成果画布或对话框内提出审核意见。",
          },
        ],
      }),
      newTask("038", "节前耗材补货计划", 1, "done", "2026-12-02", {
        goal: "核对节前耗材库存，提交补货建议并归档。",
        approvedBy: 2,
        signedBy: 0,
        archivedToKb: true,
        events: [["16:30", "林岚", "签署并交付 v1"]],
        thread: [
          {
            id: "m-038-1",
            time: "15:40",
            kind: "user",
            role: 0,
            actor: "林岚",
            text: "梳理节前耗材库存并提交补货计划。",
          },
          {
            id: "m-038-2",
            time: "16:30",
            kind: "system",
            actor: "系统",
            text: "林岚已签署交付 v1，并归档至团队知识库。",
          },
        ],
      }),
    ],
  };
}

let db;
try {
  db = JSON.parse(localStorage.getItem(key));
} catch {}
if (!db || !Array.isArray(db.tasks)) db = seed();
if (!db.space) db.space = "team";
if (!Array.isArray(db.knowledge)) db.knowledge = defaultKnowledge();

function save() {
  try {
    localStorage.setItem(key, JSON.stringify(db));
  } catch {}
}

const currentSpace = () => spacesMeta[db.space] || spacesMeta.team;

const names = {
  home: "团队工作台",
  tasks: "协作对话",
  inbox: "我的待办",
  agents: "Agent 目录",
  tools: "工具目录",
  skills: "Skill 目录",
  admin: "团队管理",
  compose: "新建对话",
  resources: "知识与资料",
};
const phase = {
  quick: "对话中",
  draft: "待定分工",
  missing: "执行中",
  running: "执行中",
  review: "待审核",
  sign: "待签署",
  done: "已交付",
};
const colors = {
  quick: "green",
  draft: "grey",
  missing: "green",
  running: "green",
  review: "amber",
  sign: "amber",
  done: "slate",
};

let page,
  taskId,
  tab,
  filter = "全部",
  resourceTab = 0,
  subVersion,
  selectedStep,
  caller,
  toastId;

const visibleKnowledge = () =>
  db.knowledge.filter((k) => k.scope === "全企公共底座" ||
    (db.space === "personal" ? k.space === "personal" && k.owner === db.role
      : k.space !== "personal" && k.scope !== spacesMeta.personal.name));
const canOpenTask = (t) => t.space !== "personal" || t.owner === db.role;
const visibleTasks = () =>
  db.tasks.filter((t) => canOpenTask(t) && (t.space || "team") === db.space);
const byId = (id) => db.tasks.find((t) => canOpenTask(t) && t.id === id);
const cat = (t) =>
  t.agents ? { ...categories[t.type], agents: t.agents } : categories[t.type];
const finalApproverOf = (t) =>
  t.finalApprover != null ? t.finalApprover : t.owner;
const who = (t) =>
  t.kind === "quick"
    ? null
    : t.failure != null
      ? t.owner
      : t.stage === "missing"
        ? t.supplier
        : t.stage === "review"
          ? t.reviewer
          : t.stage === "sign"
            ? finalApproverOf(t)
            : t.stage === "draft"
              ? t.owner
              : null;
const actionLabel = (t) =>
  t.failure != null
    ? "恢复分支"
    : {
        missing: "补充资料",
        review: "审核成果",
        sign: "签署交付",
        draft: "确认分工",
      }[t.stage] || "查看对话";
const todo = () =>
  visibleTasks().filter(
    (t) => who(t) === db.role || t.pendingHandoff === db.role,
  );
const tag = (t) =>
  '<span class="tag ' +
  (colors[t.stage] || "grey") +
  '"><i></i>' +
  (phase[t.stage] || "执行中") +
  "</span>";
const date = (d) => d.slice(5).replace("-", "/");
const event = (t, msg, actor = people[db.role]) =>
  t.events.unshift([now(), actor, msg]);
const pushThread = (t, item) => {
  (t.thread ??= []).push({
    id: "m-" + crypto.randomUUID().slice(0, 8),
    time: now(),
    ...item,
  });
};

const nav = (id, icon, label, count) =>
  '<button type="button" data-act="nav:' +
  id +
  '" class="navitem ' +
  (page === id || (page === "detail" && id === "tasks") ? "active" : "") +
  '">' +
  ico(icon) +
  label +
  (count != null && count > 0 ? "<small>" + count + "</small>" : "") +
  "</button>";

function goto(p, id = "", view = "") {
  const hash =
    p === "detail" ? "task/" + id + (view ? "/" + view : "") : p;
  if (location.hash === "#" + hash) render();
  else location.hash = hash;
  document.body.classList.remove("navopen");
}

function load() {
  const [p, id, v, step] = location.hash.slice(1).split("/");
  page =
    p === "task" && byId(id) ? "detail" : Object.hasOwn(names, p) ? p : "home";
  taskId = page === "detail" ? id : undefined;
  tab = ["flow", "map", "output", "activity"].includes(v) ? v : "chat";
  if (page === "admin") {
    adminTab = Math.max(0, adminRoutes.indexOf(id));
    analysisView = Math.max(0, analysisRoutes.indexOf(id));
  }
  if (page === "detail") {
    const t = byId(id);
    if (t && (t.space || "team") !== db.space) {
      db.space = t.space || "team";
      save();
    }
    const view = roomState(t);
    if (v === "output") {
      view.canvas = "output";
    } else if (v === "activity") {
      view.canvas = "info";
    } else if (v === "map") {
      view.canvas = "workflow";
      view.focusCard = "workflow";
    } else if (v === "flow" && /^[1-3]$/.test(step)) {
      view.canvas = "agent";
      view.active = Number(step) - 1;
      if (t.stage === "missing" && view.active === 0) view.focusCard = "missing";
    } else if (v === "flow") {
      view.canvas = view.canvas || null;
    } else {
      view.canvas = ["review", "sign", "done"].includes(t.stage)
        ? "output"
        : null;
    }
  }
  subVersion = null;
  if ($("dialog").open) closeModal();
  render();
  if (page !== "detail") window.scrollTo(0, 0);
}

function shell() {
  const sp = currentSpace();
  $("sidebar").innerHTML =
    '<div class="aside-head"><div class="wordmark"><span class="mark"><i></i><i></i><i></i></span>Agent Alliance</div><button type="button" class="drawer-close" aria-label="关闭导航" data-act="menu">' +
    ico("X", 18) +
    '</button></div>' +
    '<button type="button" class="spacepick" data-act="spaces" title="切换工作空间">' +
    glyph(sp.id === "personal" ? "UserRound" : "Building2") +
    "<span><b>" +
    esc(sp.name) +
    "</b><small>" +
    esc(sp.sub) +
    "</small></span>" +
    '<span class="spacepick-caret">' +
    ico("ChevronDown", 14) +
    "</span></button>" +
    '<div class="navgroup">工作空间</div>' +
    nav("home", "PanelsTopLeft", sp.id === "personal" ? "个人工作台" : names.home) +
    nav("tasks", "MessagesSquare", names.tasks) +
    (["detail", "compose"].includes(page)
      ? '<div class="sidebar-runs">' +
        visibleTasks()
          .slice(0, 4)
          .map((t) =>
            button(
              "task:" + t.id,
              esc(t.title),
              t.id === taskId ? "active-run" : "",
            ),
          )
          .join("") +
        "</div>"
      : "") +
    nav("inbox", "Inbox", names.inbox, inboxCount()) +
    '<div class="navgroup second">团队资源</div>' +
    nav("agents", "Network", names.agents) +
    nav("tools", "BriefcaseBusiness", names.tools) +
    nav("skills", "NotebookText", names.skills) +
    nav("resources", "BookOpen", names.resources) +
    '<div class="navgroup second">空间设置</div>' +
    nav("admin", "SlidersHorizontal", names.admin) +
    (page === "admin" ? managementNavigation() : "") +
    '<div class="sidefoot"><span class="demo"><i></i> 原型演示空间</span><button type="button" class="profile" aria-label="账号与演示身份" title="账号与演示身份" data-act="roles">' +
    avatar(db.role) +
    "<span><b>" +
    people[db.role] +
    "</b><small>" +
    jobs[db.role] +
    "</small></span>" +
    ico("ChevronDown", 15) +
    "</button></div>";

  $("top").innerHTML =
    '<div class="crumb"><button type="button" class="mobile" aria-label="打开导航" data-act="menu">' +
    ico("Menu") +
    "</button>" +
    ico("PanelLeft", 16) +
    "<span>" +
    esc(sp.name) +
    "</span><em>/</em><b>" +
    (page === "detail" ? "协作对话" : names[page]) +
    '</b></div><div class="topright">' +
    button(
      "search",
      ico("Search", 15) + "<span>搜索工作区</span><kbd>⌘ K</kbd>",
      "search",
    ) +
    button(
      "nav:inbox",
      ico("Inbox", 16) + "<span>待办</span><b>" + inboxCount() + "</b>",
      "topinbox",
    ) +
    workspaceTheme.control() +
    "</div>";
}

const title = (h, sub, action = "") =>
  '<div class="titlebar"><div><h1>' +
  h +
  "</h1><p>" +
  sub +
  "</p></div>" +
  action +
  "</div>";

const openTask = (t) => {
  if (!t) return;
  if (t.pendingHandoff === db.role) return goto("detail", t.id, "activity");
  if (t.failure != null) return goto("detail", t.id, "flow/" + (t.failure + 1));
  if (t.stage === "missing" && db.role === t.supplier)
    return goto("detail", t.id, "flow/1");
  if (["review", "sign", "done"].includes(t.stage))
    return goto("detail", t.id, "output");
  return goto("detail", t.id);
};

const pendingText = (t) =>
  t.kind === "quick"
    ? t.quickSummary || "即时问答完成 · 可继续追问或升级多人协作"
    : t.failure != null
      ? cat(t).steps[t.failure] + "连接超时，待发起人重试"
      : t.stage === "missing"
        ? "等待" + people[t.supplier] + "补充" + cat(t).file
        : t.stage === "running"
          ? t.rework
            ? "正在复用明细并重做汇总"
            : t.readySummary
              ? "两份明细已就绪，正在汇总"
              : t.firstDone
                ? "正在核对第二份明细"
                : "正在整理" + cat(t).file
          : t.stage === "review"
            ? "等待" + people[t.reviewer] + "审核 v" + t.version
            : t.stage === "sign"
              ? "等待" + people[finalApproverOf(t)] + "签署 v" + t.version
              : t.stage === "done"
                ? "已签署交付 v" + t.version
                : "等待发起人确认分工";

function rows(tasks) {
  return tasks.length
    ? tasks
        .map(
          (t) =>
            '<button type="button" class="taskrow" data-act="task:' +
            t.id +
            '">' +
            glyph(
              t.kind === "quick" ? "MessagesSquare" : cat(t).icon,
              t.kind === "quick" ? "blue" : cat(t).tone,
            ) +
            '<span class="rowtext"><b>' +
            esc(t.title) +
            "</b><small>PR–" +
            t.id +
            "<span>·</span>" +
            (t.kind === "quick" ? "即时对话" : cat(t).label) +
            "<span>·</span>" +
            esc(pendingText(t)) +
            "</small></span>" +
            tag(t) +
            '<span class="rowdate">' +
            date(t.day) +
            "</span>" +
            ico("ChevronRight", 14) +
            "</button>",
        )
        .join("")
    : '<div class="empty">当前筛选下没有协作对话。</div>';
}

function filters() {
  const list = visibleTasks();
  return (
    '<div class="filters" aria-label="按状态筛选">' +
    ["全部", "执行中", "待审签", "已交付", "待定分工"]
      .filter(
        (x) => x !== "待定分工" || list.some((t) => t.stage === "draft"),
      )
      .map((f) =>
        button("filter:" + f, f, "filter " + (filter === f ? "on" : "")),
      )
      .join("") +
    "</div>"
  );
}

function filtered() {
  return visibleTasks().filter(
    (t) =>
      filter === "全部" ||
      (filter === "待审签"
        ? ["review", "sign"].includes(t.stage)
        : filter === "执行中"
          ? ["missing", "running", "quick"].includes(t.stage)
          : phase[t.stage] === filter),
  );
}

function inboxRows(list) {
  return list.length
    ? list
        .map((t) => {
          const isHandoff = t.pendingHandoff === db.role;
          const label = isHandoff
            ? "接任终审确认 · v" + t.version
            : actionLabel(t) +
              " · " +
              (t.stage === "missing"
                ? cat(t).file
                : t.stage === "draft"
                  ? "分工方案"
                  : "v" + t.version);
          const iconName = isHandoff
            ? "Users"
            : t.stage === "sign"
              ? "Pencil"
              : t.stage === "missing"
                ? "Paperclip"
                : "ClipboardCheck";
          return (
            '<button type="button" class="pendingrow" data-act="task:' +
            t.id +
            '"><span class="pending-icon">' +
            ico(iconName, 16) +
            "</span><span><small>" +
            esc(label) +
            "</small><b>" +
            esc(t.title) +
            "</b><em>" +
            date(t.day) +
            " 截止 · 点击直达</em></span>" +
            ico("ChevronRight", 14) +
            "</button>"
          );
        })
        .join("")
    : '<div class="empty">' + ico("CheckCircle2") + " 当前待办已清空</div>";
}

function activity(t) {
  return (
    t.events
      .map(
        ([time, actor, msg]) =>
          '<div class="timeline-event"><i></i><div><b>' +
          esc(actor) +
          "</b><p>" +
          esc(msg) +
          "</p></div><time>" +
          esc(time) +
          "</time></div>",
      )
      .join("") || '<div class="empty">暂无办理记录</div>'
  );
}

const connectorKey = (index) => [db.space, db.role, index].join("/");
const needsAuthorization = (index) => !!db.revoked?.[connectorKey(index)];

function loanDemo() {
  if (db.space !== "team" || !manager()) return "";
  const loan = db.stockLoan;
  if (!loan || Date.parse(loan.expires) <= Date.now())
    return button("loan-open", "跨团队只读借用");
  return "<p>只读借用 · " + esc(loan.project) + " · 截至 " + esc(loan.expires.replace("T", " ")) + "</p>" +
    button("loan-check", "核对借用权限") + button("loan-revoke", "撤销借用");
}

function resourcesPage() {
  const kbList = visibleKnowledge();
  const connectors = [
    {
      name: "金蝶云星空 ERP · 采购视图",
      desc: "封装供应商档案、历史成交价与在途采购单只读语义视图。",
      perm: "OBO 本人行权限（仅可见本部门品类）",
      gate: "读 L0 直达 · 建采购单 L2 预览确认",
      tone: "sage",
    },
    {
      name: "仓库库存与补货周期视图",
      desc: "实时查询华东/华西仓可用库存、安全水位与标准补货周期。",
      perm: "OBO 本人及当前部门行权限",
      gate: "读 L0 直达",
      tone: "blue",
    },
    {
      name: "经营数仓 · 渠道销售视图",
      desc: "按财务核准净销售额口径统计直营与分销渠道日/月成交。",
      perm: "OBO 按所辖渠道过滤",
      gate: "读 L0 直达",
      tone: "sand",
    },
  ];
  const glossary = [
    ["含税到厂价", "供应商含税出厂价 + 干线运费 + 卸货费，按每件折算"],
    ["安全库存水位", "近 30 日日均消耗 × 补货周期 × 1.3 安全系数"],
    ["净销售额", "支付成交额 - 退货冲红 - 平台补贴，按发货确认日归集"],
  ];
  const templates = [
    ["供应商比价建议书母版.xlsx", "含报价明细表、千件总价公式区与推荐依据栏", "团队默认"],
    ["月度经营复盘简报母版.pptx", "内置企业品牌色、渠道对比图表占位与口径脚注", "全企官方"],
  ];

  let body = "";
  if (resourceTab === 0) {
    body =
      '<section class="panel"><div class="panelhead"><h2>空间知识库</h2><small>' +
      kbList.length +
      " 篇文档 · 智能精准检索（兼顾编号与语义）</small></div>" +
      kbList
        .map(
          (k) =>
            '<button type="button" class="assetrow" data-act="kb-open:' +
            esc(k.id) +
            '">' +
            glyph("BookOpen", k.status === "已作废屏蔽" ? "sand" : "sage") +
            "<span><b>" +
            esc(k.title) +
            "</b><small>" +
            esc(k.summary) +
            "</small></span><em>" +
            esc(k.scope) +
            "</em><code>" +
            esc(k.source) +
            '</code><i class="pill">' +
            esc(k.status) +
            "</i>" +
            ico("ChevronRight", 14) +
            "</button>",
        )
        .join("") +
      "</section>" +
      (db.space === "team" && manager() ? '<div class="radar-box"><div><b>知识缺口提醒（近 7 天）</b><p>团队在对话中 6 次问及「冬季冷链包装保温标准」，当前知识库未命中现行文档。</p></div>' +
      button("kb-gap-assign", "发起补齐对话", "primary", "Send") +
      "</div>" : "");
  } else if (resourceTab === 1) {
    body =
      '<div class="kb-grid">' +
      connectors
        .map(
          (c, i) =>
            '<article class="kb-card"><div class="kb-card-head"><b>' +
            esc(c.name) +
            '</b>' +
            glyph("Database", c.tone) +
            '</div><p class="muted">' +
            esc(c.desc) +
            '</p><div class="kb-tags"><span class="kb-tag">' +
            esc(c.perm) +
            '</span><span class="kb-tag ' +
            (c.gate.includes("L2") ? "l2" : "l0") +
            '">' +
            esc(c.gate) +
            '</span></div><div>' +
            (needsAuthorization(i)
              ? button("conn-authorize:" + i, "授权当前员工", "btn", "ShieldCheck")
              : button("conn-test:" + i, "测试行权限连通", "btn", "ShieldCheck")) +
            (i === 1 ? loanDemo() : "") +
            "</div></article>",
        )
        .join("") +
      "</div>";
  } else {
    body =
      '<section class="panel"><div class="panelhead"><h2>术语与指标口径词典</h2><small>对话检索与取数自动对齐</small></div><div class="settingsbody">' +
      glossary.map(([k, v]) => pair(k, esc(v))).join("") +
      '</div></section><section class="panel topgap"><div class="panelhead"><h2>官方交付母版库</h2><small>沙箱生成正式文档直接套用</small></div>' +
      templates
        .map(
          ([n, d, s]) =>
            '<div class="assetrow">' +
            glyph("FileSpreadsheet", "blue") +
            "<span><b>" +
            esc(n) +
            "</b><small>" +
            esc(d) +
            "</small></span><i class='pill'>" +
            esc(s) +
            "</i></div>",
        )
        .join("") +
      "</section>";
  }

  return (
    title(
      names.resources,
      currentSpace().name + " · 知识文档、受控业务数据视图、口径词典与交付母版",
      resourceTab === 0 && (db.space === "personal" || manager()) ? button("kb-upload", "补充资料", "primary", "Plus") : "",
    ) +
    '<div class="bartools">' +
    segments(
      ["空间知识库", "业务系统与数据视图", "术语口径与母版"],
      resourceTab,
      "res-tab:",
    ) +
    "</div>" +
    body
  );
}

function listPage() {
  if (page === "tasks")
    return (
      title(
        names.tasks,
        currentSpace().name + "的全部对话与多人协作任务。",
        button("nav:home", "开启新对话", "primary", "Plus"),
      ) +
      '<section class="panel directory">' +
      filters() +
      rows(filtered()) +
      "</section>"
    );
  if (page === "inbox")
    return (
      title(
        names.inbox,
        people[db.role] + " · " + inboxCount() + " 件需要你立即处理的事（点击直达对应卡片）",
        button("roles", "切换演示身份", "btn", "Users"),
      ) +
      '<section class="panel directory">' +
      questionRows() +
      (todo().length || !allQuestions().length ? inboxRows(todo()) : "") +
      "</section>"
    );
  return resourcesPage();
}

function capability(a) {
  return categories
    .flatMap((c) => c.agents.map((x, i) => (x === a ? c.steps[i] : "")))
    .filter((x, i, arr) => x && arr.indexOf(x) === i)
    .join("、");
}

const statusStep = (t, i) => {
  if (t.failure === i) return "连接超时";
  if (i === 1 && t.parallelPending) return "执行中";
  if (t.stage === "draft") return "待确认";
  if (i === 3)
    return t.stage === "done"
      ? "已签署"
      : t.stage === "sign"
        ? "待签署"
        : t.stage === "review"
          ? "待审核"
          : "等成果";
  if (["review", "sign", "done"].includes(t.stage)) return "已完成";
  if (t.rework || t.readySummary) return i === 2 ? "执行中" : "已完成";
  if (t.firstDone && i === 0) return "已完成";
  if (t.firstDone && i === 1) return "执行中";
  if (i === 0) return t.stage === "missing" ? "等资料" : "执行中";
  if (i === 1) return t.mode === 1 ? "等前序" : "已完成";
  return "等前序";
};

function render() {
  prepareTeam();
  shell();
  const mainEl = $("content");
  mainEl.classList.toggle("chat-main", page === "detail");
  mainEl.innerHTML =
    page === "home"
      ? home()
      : page === "detail"
        ? sessionRoom(byId(taskId))
        : page === "compose"
          ? home()
          : page === "admin"
            ? management()
            : catalogKinds.includes(page)
              ? libraryPage(page)
              : listPage();
  document.title =
    (page === "detail" ? byId(taskId).title : names[page]) +
    " · Agent Alliance";
  if (page === "detail") {
    requestAnimationFrame(() => {
      const sc = document.querySelector(".chat-scroll");
      if (sc && !roomState(byId(taskId)).noAutoScroll) {
        sc.scrollTop = sc.scrollHeight;
      }
      if (byId(taskId)) roomState(byId(taskId)).noAutoScroll = false;
    });
  }
}

function closeModal() {
  if ($("dialog").open) $("dialog").close();
}

function modal(heading, body, foot = "", wide = false) {
  const el = $("dialog");
  if (!el.open) caller = document.activeElement;
  el.classList.toggle("wide", wide);
  $("dialogContent").innerHTML =
    '<div class="modalhead"><h2 id="modalTitle">' +
    heading +
    '</h2><button type="button" data-act="close" class="close" aria-label="关闭">' +
    ico("X", 19) +
    '</button></div><div class="modalbody">' +
    body +
    "</div>" +
    (foot ? '<div class="modalfoot">' + foot + "</div>" : "");
  el.setAttribute("aria-labelledby", "modalTitle");
  if (!el.open) el.showModal();
  el.scrollTop = 0;
}

function toast(msg) {
  $("toast").textContent = msg;
  $("toast").classList.add("show");
  clearTimeout(toastId);
  toastId = setTimeout(() => $("toast").classList.remove("show"), 2600);
}

const pair = (l, v) =>
  '<div class="pair"><span>' + l + "</span><b>" + v + "</b></div>";

function roles() {
  modal(
    "切换演示身份",
    '<p class="intro">以团队成员身份进入同一协作对话流，体验各自权限下的行动卡片与待办。</p>' +
      people
        .map(
          (p, i) =>
            '<button type="button" data-act="role:' +
            i +
            '" class="personrow">' +
            avatar(i) +
            "<span><b>" +
            p +
            "</b><small>" +
            jobs[i] +
            "</small></span>" +
            (i === db.role ? ico("Check") : ico("ChevronRight", 14)) +
            "</button>",
        )
        .join(""),
    button("resetAsk", "重置演示数据", "btn", "RotateCcw"),
  );
}

function showSpaceModal() {
  modal(
    "切换工作空间",
    '<p class="intro">个人空间默认私密；切入团队空间即自动挂载本部门共享知识库、业务数据视图与母版。</p>' +
      Object.values(spacesMeta)
        .map(
          (s) =>
            '<button type="button" data-act="space:' +
            s.id +
            '" class="personrow">' +
            glyph(s.id === "personal" ? "UserRound" : "Building2") +
            "<span><b>" +
            esc(s.name) +
            "</b><small>" +
            esc(s.context) +
            "</small></span>" +
            (db.space === s.id ? ico("Check") : ico("ChevronRight", 14)) +
            "</button>",
        )
        .join(""),
  );
}

function changed(t, msg, nextView) {
  event(t, msg);
  save();
  closeModal();
  if (nextView) goto("detail", t.id, nextView);
  else render();
  toast(msg);
}

function supplement(t) {
  modal(
    "补充" + cat(t).file,
    '<p class="intro">提交后，' +
      cat(t).agents[0] +
      "会立即恢复" +
      cat(t).steps[0] +
      '，并在共享对话流同步最新进展。</p><div class="sourcecard">' +
      glyph("FileText") +
      "<span><b>" +
      cat(t).file +
      "（禾森包装正式盖章版 · 演示样本）</b><small>已附在当前任务，可直接用于走查</small></span></div>" +
      pair("提交者", people[t.supplier]) +
      pair("影响范围", "仅唤醒等待资料的分支，交期明细继续复用"),
    button("submitFile", "提交资料并恢复执行", "primary", "Check"),
  );
}

function advance(t, paint = true) {
  if (t.stage !== "running" || t.failure != null) return;
  if (t.rework || t.readySummary) {
    t.stage = "review";
    t.rework = false;
    t.readySummary = false;
    const msg = "已生成" + cat(t).out + " v" + t.version + "，请 " + people[t.reviewer] + " 审核。";
    event(t, msg, cat(t).agents[2]);
    pushThread(t, {
      kind: "agent",
      actor: cat(t).agents[2],
      lane: 2,
      text:
        t.version > 1
          ? "已复用两份上游明细，按审核意见重算并生成 " +
            cat(t).out +
            " v" +
            t.version +
            "。可在右侧成果画布开启「对比差异」查看变更。"
          : "两份上游明细均已齐备，已完成汇总并提交 " +
            cat(t).out +
            " v" +
            t.version +
            "，请 @" +
            people[t.reviewer] +
            " 在右侧成果画布核对或直接在对话框提出修改意见。",
      citations: [
        { label: cat(t).file, catIndex: t.type },
        { label: cat(t).other, catIndex: t.type },
      ],
    });
    save();
    if (paint) {
      if (page === "detail" && taskId === t.id) {
        roomState(t).canvas = "output";
      }
      render();
      toast("成果 v" + t.version + " 已生成，等待" + people[t.reviewer] + "审核");
    }
    return;
  }
  if (t.mode && !t.firstDone) {
    t.firstDone = true;
    event(t, "已完成，交给" + cat(t).agents[1], cat(t).agents[0]);
    pushThread(t, {
      kind: "agent",
      actor: cat(t).agents[0],
      lane: 0,
      text: "已完成" + cat(t).steps[0] + "，已接力转交 " + cat(t).agents[1] + " 继续核对。",
    });
  } else {
    t.readySummary = true;
    event(t, "两份明细已就绪，开始汇总", cat(t).agents[2]);
    pushThread(t, {
      kind: "system",
      actor: "系统",
      text: "上游明细已全部就绪，" + cat(t).agents[2] + " 开始汇总成果…",
    });
  }
  save();
  if (paint) {
    render();
    toast("执行进展已更新");
  }
}

function search(q = "") {
  const query = q.trim().toLowerCase();
  const matchedTasks = visibleTasks().filter((t) =>
    (t.title + " " + t.id + " " + cat(t).label + " " + (t.goal || ""))
      .toLowerCase()
      .includes(query),
  );
  const matchedAgents = enabledAssets("agents")
    .filter((a) => (a.name + " " + a.desc).toLowerCase().includes(query))
    .slice(0, 4);
  const matchedKb = visibleKnowledge()
    .filter((k) => k.status === "现行有效" && (k.title + " " + k.summary).toLowerCase().includes(query))
    .slice(0, 3);

  let html = "";
  if (matchedTasks.length) {
    html += '<div class="search-section-label">协作对话</div>' + rows(matchedTasks);
  }
  if (matchedAgents.length) {
    html +=
      '<div class="search-section-label">团队 Agent</div>' +
      matchedAgents
        .map(
          (a) =>
            '<button type="button" class="assetrow" data-act="lib-detail:' +
            esc(a.id) +
            '">' +
            glyph("Network", "sage") +
            "<span><b>" +
            esc(a.name) +
            "</b><small>" +
            esc(a.desc) +
            "</small></span><code>" +
            esc(a.version) +
            "</code>" +
            ico("ChevronRight", 14) +
            "</button>",
        )
        .join("");
  }
  if (matchedKb.length) {
    html +=
      '<div class="search-section-label">知识与资料</div>' +
      matchedKb
        .map(
          (k) =>
            '<button type="button" class="assetrow" data-act="kb-open:' +
            esc(k.id) +
            '">' +
            glyph("BookOpen", "blue") +
            "<span><b>" +
            esc(k.title) +
            "</b><small>" +
            esc(k.summary) +
            "</small></span><i class='pill'>" +
            esc(k.status) +
            "</i>" +
            ico("ChevronRight", 14) +
            "</button>",
        )
        .join("");
  }
  $("searchResults").innerHTML =
    html || '<div class="empty">没有找到匹配的对话、Agent 或知识资料。</div>';
}

function showResource(i) {
  const c = categories[i] || categories[0];
  modal(
    c.other,
    '<p class="intro">采购协作组共享资料 · 现行有效摘录</p><table><thead><tr><th>' +
      c.columns[0] +
      "</th><th>" +
      c.columns[2] +
      "</th></tr></thead><tbody>" +
      c.rows
        .map((r) => "<tr><td>" + r[0] + "</td><td>" + r[2] + "</td></tr>")
        .join("") +
      "</tbody></table>" +
      pair("可用范围", c.label + "任务 · 团队成员只读 · L0 检索直达"),
  );
}

function handle(act) {
  if (act.startsWith("mg-")) return manageAction(act);
  if (act.startsWith("lib-")) return libraryAction(act);
  if (act.startsWith("run-") || act.startsWith("home-"))
    return sessionAction(act);
  const [a, b, d] = act.split(":"),
    t = byId(taskId);
  switch (a) {
    case "theme":
      workspaceTheme.set(b);
      break;
    case "menu":
      document.body.classList.toggle("navopen");
      break;
    case "spaces":
      showSpaceModal();
      break;
    case "space":
      if (spacesMeta[b]) {
        db.space = b;
        save();
        closeModal();
        goto("home");
        toast("已切换至" + spacesMeta[b].name);
      }
      break;
    case "nav":
      closeModal();
      filter = "全部";
      assetQuery = "";
      libraryTab = 0;
      goto(b);
      break;
    case "task":
      closeModal();
      openTask(byId(b));
      break;
    case "detail":
      goto("detail", b, d);
      break;
    case "filter":
      filter = b;
      render();
      break;
    case "res-tab":
      resourceTab = Number(b);
      render();
      break;
    case "kb-open": {
      const k = visibleKnowledge().find((x) => x.id === b);
      if (!k) break;
      modal(
        esc(k.title),
        '<p class="intro">' +
          esc(k.summary) +
          "</p>" +
          pair("所属层级", esc(k.scope)) +
          pair("同步来源", esc(k.source)) +
          pair("权威状态", esc(k.status)),
        button("resource:" + (k.catIndex ?? 0), "查看摘录数据", "btn", "BookOpen"),
      );
      break;
    }
    case "kb-upload":
      if (db.space === "team" && !manager()) break;
      modal(
        db.space === "personal" ? "补充个人知识资料" : "补充团队知识资料",
        '<form id="kbForm"><label>资料名称<input name="title" required maxlength="60" placeholder="例如：冬季冷链包装保温标准 v1"></label><label>摘要说明<textarea name="summary" required maxlength="240" placeholder="说明适用范围和关键条款"></textarea></label></form>',
        button("kb-save", "入库并开启混合检索", "primary", "Check"),
      );
      break;
    case "kb-save": {
      if (db.space === "team" && !manager()) break;
      const f = $("kbForm");
      if (!f.reportValidity()) break;
      const v = Object.fromEntries(new FormData(f));
      (db.knowledge ??= []).unshift({
        id: "kb-" + crypto.randomUUID().slice(0, 6),
        space: db.space,
        owner: db.role,
        title: v.title.trim(),
        summary: v.summary.trim(),
        scope: currentSpace().name,
        source: people[db.role] + " 上传",
        status: "现行有效",
        catIndex: 0,
      });
      save();
      closeModal();
      render();
      toast("已加入空间知识库，后续对话可直接检索溯源");
      break;
    }
    case "kb-gap-assign":
      if (db.space !== "team" || !manager()) break;
      unsentGoal = (unsentGoal ? unsentGoal + "\n" : "") + "整理《冬季冷链包装保温标准》初稿并请许禾核对补齐，完成后归档至团队知识库。";
      goto("home");
      requestAnimationFrame(() => $("homeGoalText")?.focus());
      break;
    case "loan-open":
      if (!manager() || db.space !== "team") break;
      modal("跨团队只读借用",
        '<p>仓库库存与补货周期视图 · 仅限目标项目，仍按员工及部门行权限取数，不含写回。</p>' +
        '<form id="loanForm"><label>目标项目<input name="project" required maxlength="64" value="运营组 · 补货计划 063"></label>' +
        '<label>授权截止时间<input name="expires" type="datetime-local" required></label></form>',
        button("loan-save", "授权只读借用", "primary"));
      break;
    case "loan-save": {
      const form = $("loanForm");
      if (!manager() || db.space !== "team" || !form?.reportValidity()) break;
      const data = Object.fromEntries(new FormData(form));
      if (!data.project.trim() || !(Date.parse(data.expires) > Date.now())) {
        toast("请核对目标项目和截止时间");
        break;
      }
      db.stockLoan = data;
      save();
      closeModal();
      render();
      break;
    }
    case "loan-check":
      if (!manager() || db.space !== "team") break;
      toast(!needsAuthorization(1) && Date.parse(db.stockLoan?.expires) > Date.now()
        ? "项目只读借用有效 · 仅本人及当前部门" : "授权已变化，请重新核对执行条件");
      render();
      break;
    case "loan-revoke":
      if (!manager() || db.space !== "team") break;
      delete db.stockLoan;
      save();
      render();
      toast("借用已撤销，未执行的取数将被阻止");
      break;
    case "conn-test":
      if (needsAuthorization(b)) break;
      modal("连通测试通过", "<p>已校验 " + esc(people[db.role]) + " 的 OBO 行级只读权限。</p>",
        button("conn-revoke:" + b, "撤销本人授权", "btn") + button("close", "完成", "primary"));
      break;
    case "conn-revoke":
      modal("撤销本人授权", "<p>撤销后，使用这次授权取得的答复和台账摘录将无法再读取。其他成员的授权不受影响。</p>",
        button("close", "保留授权", "btn") + button("conn-confirm:" + b, "确认撤销", "primary"));
      break;
    case "conn-confirm":
      db.revoked ??= {};
      db.revoked[connectorKey(b)] = true;
      for (const task of db.tasks) {
        for (const message of task.thread || []) {
          if (message.grant !== connectorKey(b)) continue;
          message.text = "本人授权已撤销，无法读取原答复。";
          delete message.provenance;
          delete message.citations;
          if (task.owner === db.role) delete task.quickSummary;
        }
      }
      closeModal();
      save();
      render();
      toast("已撤销本人授权");
      break;
    case "conn-authorize":
      if (!needsAuthorization(b)) break;
      delete db.revoked[connectorKey(b)];
      save();
      render();
      toast("已模拟员工授权，可发起新查询");
      break;
    case "resetAsk":
      modal(
        "重置演示空间",
        "<p>清除本浏览器中的演示对话和操作记录，恢复初始采购样例。</p>",
        button("close", "保留记录", "btn") +
          button("reset", "重置演示", "primary"),
      );
      break;
    case "reset":
      db = seed();
      save();
      filter = "全部";
      closeModal();
      goto("home");
      toast("已恢复初始样例");
      break;
    case "roles":
      roles();
      break;
    case "role":
      db.role = Number(b);
      save();
      closeModal();
      load();
      toast("当前身份 · " + people[db.role]);
      break;
    case "search":
      modal(
        "搜索工作区",
        '<label class="searchbox">' +
          ico("Search") +
          '<input id="query" aria-label="搜索工作区" placeholder="搜索协作对话、编号、Agent 或知识资料…"></label><div id="searchResults"></div>',
        "",
        true,
      );
      search();
      $("query").focus();
      break;
    case "resource":
      showResource(Number(b));
      break;
    case "close":
      closeModal();
      break;
    case "new":
      goto("home");
      requestAnimationFrame(() => $("homeGoalText")?.focus());
      break;
    case "supply":
      if (t && t.stage === "missing" && db.role === t.supplier) supplement(t);
      break;
    case "submitFile":
      if (t && t.stage === "missing" && db.role === t.supplier) {
        t.stage = "running";
        t.auto = true;
        t.nextTick = Date.now() + 3600;
        pushThread(t, {
          kind: "user",
          role: db.role,
          actor: people[db.role],
          text: "已上传《" + cat(t).file + "》（禾森包装正式盖章版），请报价助手继续整理。",
        });
        pushThread(t, {
          kind: "system",
          actor: "系统",
          text: "已收到补件回执，仅唤醒「" + cat(t).steps[0] + "」分支，交期明细继续复用。",
        });
        changed(t, "提交了" + cat(t).file + "，等待分支已恢复");
      }
      break;
    case "simulateFail":
      if (t && t.failure == null && statusStep(t, selectedStep) === "执行中") {
        t.failure = selectedStep;
        const msg = "读取资料时连接超时，等待发起人确认单步重试";
        event(t, msg, cat(t).agents[selectedStep]);
        pushThread(t, {
          kind: "agent",
          actor: cat(t).agents[selectedStep],
          lane: selectedStep,
          text: "读取外部台账连接超时（无外部写回副作用）。已完成的其他分支已冻结保留，等待 @" + people[t.owner] + " 确认单步重试。",
        });
        save();
        closeModal();
        render();
        toast("已模拟只读连接超时");
      }
      break;
    case "retry":
      if (t && t.failure === selectedStep && db.role === t.owner) {
        const stepName = cat(t).steps[selectedStep];
        delete t.failure;
        pushThread(t, {
          kind: "system",
          actor: "系统",
          text: people[db.role] + " 已发起单步重试「" + stepName + "」，复用其他已完成分支结果。",
        });
        changed(t, "已重试「" + stepName + "」，复用其他分支结果");
      }
      break;
    case "advance":
      if (t) advance(t);
      break;
    case "latest":
      subVersion = null;
      render();
      break;
    case "sources":
      if (!t) break;
      modal(
        "本版引用资料与溯源",
        pair("来源 01", cat(t).file + " · 现行有效") +
          pair("来源 02", cat(t).other + " · 现行有效") +
          '<p class="intro">两份明细已固定于本次运行快照，局部返工时直接复用，不重复消耗上游费用。</p>',
        button("resource:" + t.type, "查看台账摘录", "btn", "BookOpen"),
      );
      break;
    case "changes":
      if (t && t.stage === "review" && db.role === t.reviewer)
        modal(
          "要求修改并触发局部重算",
          '<p class="intro">意见将绑定 v' +
            t.version +
            ' 并回写至共享对话流。仅重算汇总授权一次调用。退回上游时，补件人可见意见，重传后上游与汇总各调用一次。</p><form id="feedback"><label>返工范围<select name="scope"><option value="summary">仅重算汇总（复用两份上游明细）</option><option value="upstream">退回第 1 步重新补件（需 ' +
            people[t.supplier] +
            ' 重传）</option></select></label><label>修改意见<textarea name="reason" maxlength="300" required placeholder="例如：按含税到厂价升序排列，并补充每千件采购总价"></textarea></label></form>',
          button("return", "退回并通知重算", "primary", "RotateCcw"),
        );
      break;
    case "return": {
      const f = $("feedback");
      if (!t || t.stage !== "review" || db.role !== t.reviewer || !f.reportValidity())
        break;
      const note = f.reason.value.trim();
      const scope = f.scope?.value || "summary";
      if (!note) break;
      triggerRework(t, note, scope);
      closeModal();
      break;
    }
    case "approve":
      if (
        t &&
        t.stage === "review" &&
        db.role === t.reviewer &&
        (subVersion == null || subVersion === t.version)
      ) {
        t.approvedBy = db.role;
        t.stage = "sign";
        pushThread(t, {
          kind: "user",
          role: db.role,
          actor: people[db.role],
          text: "已核对 " + cat(t).out + " v" + t.version + "，审核通过，请 @" + people[finalApproverOf(t)] + " 最终签署交付。",
        });
        changed(
          t,
          "审核通过 v" + t.version + "，交给" + people[finalApproverOf(t)] + "签署",
        );
      }
      break;
    case "sign":
      if (
        t &&
        t.stage === "sign" &&
        db.role === finalApproverOf(t) &&
        (subVersion == null || subVersion === t.version)
      )
        modal(
          "确认签署并交付",
          pair("交付成果", cat(t).out + " v" + t.version) +
            pair("内容审核人", people[t.approvedBy ?? t.reviewer]) +
            pair("最终确认人", people[finalApproverOf(t)]) +
            '<p class="intro">签署后将冻结此版本并生成不可篡改交付回执。如需写入 ERP 或外部系统，将在签署后另走 L2 变更预览确认。</p>',
          button("close", "返回核对", "btn") +
            button(
              "confirmSign",
              "确认交付 v" + t.version,
              "primary",
              "ShieldCheck",
            ),
        );
      break;
    case "confirmSign":
      if (t && t.stage === "sign" && db.role === finalApproverOf(t)) {
        t.signedBy = db.role;
        t.stage = "done";
        pushThread(t, {
          kind: "system",
          actor: "系统",
          text: people[db.role] + " 已终审签署并交付 " + cat(t).out + " v" + t.version + "。",
        });
        changed(t, "签署并交付 v" + t.version);
      }
      break;
  }
}

document.addEventListener("click", (e) => {
  if (e.target.closest(".skip")) {
    e.preventDefault();
    $("content").focus();
    return;
  }
  const target = e.target.closest("[data-act]");
  if (target) handle(target.dataset.act);
  else if (e.target === $("dialog")) {
    const r = e.target.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      closeModal();
  } else if (
    document.body.classList.contains("navopen") &&
    !e.target.closest("aside")
  )
    document.body.classList.remove("navopen");
});

document.addEventListener("input", (e) => {
  if (e.target.id === "query") search(e.target.value);
});

document.addEventListener("change", (e) => {
  if (e.target.id === "version") {
    subVersion = Number(e.target.value);
    if (byId(taskId)) roomState(byId(taskId)).noAutoScroll = true;
    render();
  }
});

document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "homeGoalForm") sessionAction("home-submit");
  if (e.target.id === "chatComposerForm") sessionAction("run-chat");
});

document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (!$("dialog").open) handle("search");
  }
  if (
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing &&
    (e.target.id === "homeGoalText" || e.target.id === "chatInput")
  ) {
    e.preventDefault();
    e.target.closest("form")?.requestSubmit();
  }
  if (e.key === "Escape") document.body.classList.remove("navopen");
});

$("dialog").addEventListener("close", () => {
  if (caller?.isConnected) caller.focus();
});
