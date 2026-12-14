"use strict";
const catalogKinds = ["agents", "tools", "skills"],
  kindLabel = { agents: "Agent", tools: "工具", skills: "Skill" },
  kindIcon = {
    agents: "Network",
    tools: "BriefcaseBusiness",
    skills: "NotebookText",
  };
let libraryTab = 0,
  assetQuery = "",
  submissionMode = "author";
const scanning = new Set(),
  lastAttempt = {};
function builtinAssets(kind) {
  const make = (name, i, desc) => ({
    id: "team-" + kind + "-" + i,
    kind,
    name,
    desc,
    version: "1.0",
    status: "enabled",
    source: "团队内置",
    owner: "采购协作组",
    license: "团队授权",
  });
  if (kind === "agents")
    return [...new Set(categories.flatMap((c) => c.agents))].map((a, i) =>
      make(a, i, capability(a)),
    );
  const presets =
    kind === "tools"
      ? [
          ["库存只读视图", "读取所选资料中的仓库库存快照和安全水位，不连接实时 ERP"],
          ["报价单解析", "提取报价表中的税率、运费和交期"],
        ]
      : [
          ["到厂价核算", "按含税单价、运费和采购量核算成本"],
          ["月报复核", "依次检查结算口径、渠道合计和环比"],
        ];
  return presets.map(([name, desc], i) => make(name, i, desc));
}
function enabledAssets(kind) {
  return [
    ...builtinAssets(kind),
    ...db.catalog.filter((x) => x.kind === kind && x.status === "enabled"),
  ];
}
function candidates(kind) {
  return (db.discovery.cache[kind] || bundledSources[kind] || []).map((x) => {
    const prior = db.catalog.find((entry) => entry.id === x.id);
    return prior && prior.version !== x.version
      ? { ...x, id: x.id + "-" + encodeURIComponent(x.version) }
      : x;
  });
}
function resourceStrip() {
  return (
    '<div class="assetstrip">' +
    catalogKinds
      .map(
        (k) =>
          '<button data-act="nav:' +
          k +
          '">' +
          glyph(
            kindIcon[k],
            k === "skills" ? "sand" : k === "tools" ? "blue" : "sage",
          ) +
          "<span><b>" +
          names[k] +
          "</b><small>" +
          enabledAssets(k).length +
          " 项团队可用</small></span>" +
          ico("ChevronRight", 15) +
          "</button>",
      )
      .join("") +
    "</div>"
  );
}
const statusName = (s) =>
  ({
    enabled: "团队可用",
    pending: "待准入",
    candidate: "发现候选",
    rejected: "已退回",
  })[s] || "发现候选";
function assetFor(id) {
  return (
    db.catalog.find((x) => x.id === id) ||
    catalogKinds
      .flatMap((k) => [...builtinAssets(k), ...candidates(k)])
      .find((x) => x.id === id)
  );
}
function assetItems(kind) {
  const assets =
    libraryTab === 0
      ? enabledAssets(kind)
      : libraryTab === 1
        ? candidates(kind).map((x) => ({
            ...x,
            status:
              db.catalog.find((y) => y.id === x.id)?.status || "candidate",
          }))
        : db.catalog.filter((x) => x.kind === kind && x.status !== "enabled");
  return assets.filter((x) =>
    (x.name + " " + x.desc + " " + x.source)
      .toLowerCase()
      .includes(assetQuery.toLowerCase()),
  );
}
function catalogRows(kind) {
  return (
    assetItems(kind)
      .map(
        (x) =>
          '<button class="assetrow" data-act="lib-detail:' +
          esc(x.id) +
          '">' +
          glyph(
            kindIcon[kind],
            kind === "skills" ? "sand" : kind === "tools" ? "blue" : "sage",
          ) +
          "<span><b>" +
          esc(x.name) +
          "</b><small>" +
          esc(x.desc) +
          "</small></span><em>" +
          esc(x.source) +
          "</em><code>" +
          esc(x.version) +
          '</code><i class="pill">' +
          statusName(x.status) +
          "</i>" +
          ico("ChevronRight", 14) +
          "</button>",
      )
      .join("") || '<div class="empty">当前视图没有匹配的资源。</div>'
  );
}
function scanStatus(kind) {
  if (scanning.has(kind)) return "正在读取来源…";
  const checked = db.discovery.checked[kind];
  const snapshot = checked
    ? "上次同步 " + new Date(checked).toLocaleString("zh-CN", {
        month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit",
      })
    : "原型附带的来源快照";
  return db.discovery.errors[kind] ? "同步失败，当前显示 · " + snapshot : snapshot;
}
function libraryPage(kind) {
  return (
    title(
      names[kind],
      "采购协作组 · " + enabledAssets(kind).length + " 项团队可用",
      '<div class="actions">' +
        button("lib-form:import", "开发接入", "btn", "Route") +
        button("lib-form:author", "创作 " + kindLabel[kind], "primary", "Plus") +
        "</div>",
    ) +
    '<div class="bartools">' +
    segments(["团队可用", "在线发现", "准入记录"], libraryTab, "lib-tab:") +
    '<input id="assetQuery" aria-label="筛选资源" placeholder="筛选资源" value="' +
    esc(assetQuery) +
    '"></div>' +
    (libraryTab === 1
      ? '<div class="sourcebar"><div><b>' +
        sourceNames[kind] +
        '</b><small id="scanStatus" role="status">' +
        scanStatus(kind) +
        "</small></div>" +
        button(
          "lib-toggle",
          db.discovery.auto ? "自动同步已开" : "自动同步已关",
          "btn",
        ) +
        button("lib-sync", "立即同步", "btn", "RotateCcw") +
        "</div>"
      : "") +
    '<section class="panel" id="assetRows">' +
    catalogRows(kind) +
    "</section>"
  );
}
async function syncKind(kind) {
  if (scanning.has(kind)) return;
  const original = db;
  scanning.add(kind);
  lastAttempt[kind] = Date.now();
  syncView(kind);
  try {
    const rows = await scanSource(kind);
    if (!rows.length) throw Error("没有可确认的结果");
    if (db !== original) return;
    db.discovery.cache[kind] = rows;
    db.discovery.checked[kind] = Date.now();
    delete db.discovery.errors[kind];
  } catch (err) {
    if (db === original) db.discovery.errors[kind] = String(err.message);
  } finally {
    scanning.delete(kind);
    if (db === original) {
      save();
      syncView(kind);
    }
  }
}
function syncView(kind) {
  if (page !== kind || libraryTab !== 1) return;
  if ($("scanStatus")) $("scanStatus").textContent = scanStatus(kind);
  if ($("assetRows")) $("assetRows").innerHTML = catalogRows(kind);
}
function autoDiscover() {
  if (!db.discovery?.auto || document.hidden) return;
  for (const k of catalogKinds) {
    if (
      Date.now() - Math.max(db.discovery.checked[k] || 0, lastAttempt[k] || 0) >
      15 * 60 * 1000
    )
      void syncKind(k);
  }
}
setTimeout(autoDiscover, 900);
setInterval(autoDiscover, 60000);
function safeLink(url) {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.hash
      ? '<a href="' +
          esc(u.href) +
          '" rel="noopener noreferrer" target="_blank">查看来源 ↗</a>'
      : "";
  } catch {
    return "";
  }
}
function showAsset(x) {
  if (!x) return;
  let action = "";
  if (!x.status || x.status === "candidate" || x.status === "rejected")
    action = button("lib-request:" + x.id, "申请加入团队", "primary");
  if (x.status === "pending" && x.id.startsWith("up-"))
    action = '<p class="footnote">待企业核验 · 暂不可执行</p>';
  else if (x.status === "pending" && manager())
    action =
      button("lib-deny:" + x.id, "退回", "btn") +
      button("lib-review:" + x.id, "核对准入", "primary");
  modal(
    esc(x.name),
    '<p class="intro">' +
      esc(x.desc) +
      "</p>" +
      pair("类型 / 状态", kindLabel[x.kind] + " · " + statusName(x.status)) +
      pair("来源", esc(x.source)) +
      pair("固定版本", esc(x.version)) +
      (x.url ? pair("来源地址", safeLink(x.url)) : "") +
      pair("许可", esc(x.license || "团队创作")) +
      (x.body
        ? '<h3>执行说明</h3><pre class="noteText">' + esc(x.body) + "</pre>"
        : "") +
      (x.ref ? pair("版本标识", esc(x.ref)) : "") +
      (x.owner ? pair("提交人", esc(x.owner)) : "") +
      (x.status === "enabled"
        ? '<p class="footnote">可在新任务的分工方案中选择。</p>'
        : ""),
    action,
  );
}
function submitForm(mode, prefill = {}) {
  submissionMode = mode;
  const k = page;
  modal(
    mode === "author"
      ? "创作团队 " + kindLabel[k]
      : "接入开发团队的 " + kindLabel[k],
    (mode === "author"
      ? '<p class="intro">用自然语言描述工作目标或从已有协作一键沉淀，平台自动补全结构化规范并进入团队准入。</p>'
      : "") +
      '<form id="assetForm"><label>资源名称<input name="name" required maxlength="54" value="' +
      esc(prefill.name || "") +
      '"></label><label>用途<input name="desc" required maxlength="160" value="' +
      esc(prefill.desc || "") +
      '"></label><div class="formgrid"><label>版本<input name="version" required value="1.0" maxlength="32"></label><label>资源类型<input readonly value="' +
      kindLabel[k] +
      '"></label></div>' +
      (mode === "import"
        ? "<label>" +
          {
            agents: "Agent 服务或仓库 URL",
            tools: "MCP / OpenAPI 服务或仓库 URL",
            skills: "SKILL.md 或仓库 URL",
          }[k] +
          '<input type="url" name="url" required placeholder="https://"></label><label>许可或内部授权依据<input name="license" required maxlength="100"></label>'
        : "") +
      "<label>" +
      {
        agents: "工作方式与预期交付物（支持自然语言）",
        tools: "输入、输出与调用约定",
        skills: "操作步骤与验收条件",
      }[k] +
      '<textarea name="body" required maxlength="3000">' +
      esc(prefill.body || "") +
      "</textarea></label></form>",
    (mode === "author" && !prefill.name
      ? button("lib-prefill", "用大白话示例填充", "btn", "MessagesSquare")
      : "") + button("lib-submit", "提交团队准入", "primary"),
  );
}
function libraryAction(act) {
  const [a, b] = act.split(":");
  const x = b ? assetFor(b) : null;
  if (a === "lib-tab") {
    libraryTab = +b;
    assetQuery = "";
    render();
    return;
  }
  if (a === "lib-sync") {
    void syncKind(page);
    return;
  }
  if (a === "lib-toggle") {
    db.discovery.auto = !db.discovery.auto;
    save();
    render();
    autoDiscover();
    return;
  }
  if (a === "lib-detail") {
    showAsset(x);
    return;
  }
  if (a === "lib-form") {
    submitForm(b);
    return;
  }
  if (a === "lib-prefill") {
    const f = $("assetForm");
    if (!f) return;
    f.elements.name.value = "冷链包材比价助手";
    f.elements.desc.value = "按团队含税到厂价口径对比两家以上包材商并输出千件总价建议";
    f.elements.body.value = "1. 读取当前空间《供应商交期台账》与上传报价回函；\n2. 自动按含税到厂价升序排列并计算千件总价；\n3. 遇到缺件先挂起对应分支并 @品控补件，最后提交财务审签。";
    toast("已按自然语言示例生成规范草案");
    return;
  }
  if (a === "lib-submit") {
    const f = $("assetForm");
    if (!f.reportValidity()) return;
    const values = Object.fromEntries(new FormData(f));
    for (const k of Object.keys(values)) values[k] = values[k].trim();
    if (
      !values.name ||
      !values.desc ||
      !values.body ||
      !values.version ||
      /[<>&]/.test(values.name)
    ) {
      toast("请填写有效的名称、版本、用途和说明");
      return;
    }
    if (values.url && !safeLink(values.url)) {
      toast("请填写不含账号、密码或片段的 HTTPS 地址");
      return;
    }
    const entry = {
      ...values,
      id: "local-" + crypto.randomUUID(),
      kind: page,
      source: submissionMode === "author" ? "团队创作" : "开发团队接入",
      status: "pending",
      owner: people[db.role],
    };
    db.catalog.unshift(entry);
    libraryTab = 2;
    assetQuery = "";
    save();
    closeModal();
    render();
    toast("已进入团队准入队列");
    return;
  }
  if (!x) return;
  if (a === "lib-request") {
    if (["pending", "enabled"].includes(x.status)) return;
    const existing = db.catalog.find((v) => v.id === x.id);
    if (existing) existing.status = "pending";
    else
      db.catalog.unshift({ ...x, status: "pending", owner: people[db.role] });
    libraryTab = 2;
    assetQuery = "";
    save();
    closeModal();
    render();
    return;
  }
  if (!manager() || x.status !== "pending" || x.id.startsWith("up-")) return;
  const needsTrial = x.kind === "agents" && x.source === "团队创作";
  if (a === "lib-trial" && needsTrial) {
    const result = $("teamTrial");
    if (result && result.dataset.id === x.id) {
      result.textContent = "验证通过 · 本版已按样例执行（演示）";
      result.dataset.passed = "yes";
    }
    return;
  }
  if (a === "lib-review") {
    modal(
      "核对资源准入",
      pair("资源", esc(x.name)) +
        pair("版本", esc(x.version)) +
        pair("授权依据", esc(x.license || "团队创作")) +
        (x.url ? pair("发布方", safeLink(x.url)) : "") +
        (needsTrial ? pair("执行要求", esc(x.body)) +
          '<div id="teamTrial" role="status" data-id="' + esc(x.id) + '">' +
          button("lib-trial:" + x.id, "授权一次模型调用并验证（演示）", "btn") + "</div>" : "") +
        '<label class="inlinecheck"><input type="checkbox" id="admitCheck">已核对来源、许可与团队适用范围</label><p class="footnote">原型将此版本加入团队目录，仅保存元数据和说明。</p>',
      button("lib-allow:" + x.id, "准入此版本", "primary"),
    );
    return;
  }
  if (a === "lib-allow" && !$("admitCheck")?.checked) {
    toast("请先核对来源和使用许可");
    return;
  }
  if (a === "lib-allow" && needsTrial &&
      ($("teamTrial")?.dataset.id !== x.id || $("teamTrial").dataset.passed !== "yes")) {
    toast("请先验证本版并核对结果");
    return;
  }
  if (a === "lib-allow" || a === "lib-deny") {
    x.status = a === "lib-allow" ? "enabled" : "rejected";
    x.reviewer = people[db.role];
    libraryTab = a === "lib-allow" ? 0 : 2;
    assetQuery = "";
    save();
    closeModal();
    render();
    toast(statusName(x.status));
  }
}
document.addEventListener("input", (e) => {
  if (e.target.id === "assetQuery") {
    assetQuery = e.target.value;
    $("assetRows").innerHTML = catalogRows(page);
  }
});
