"use strict";
const modelPool = ["Qwen · 通用", "DeepSeek · 推理", "团队私有模型"];
const adminTabs = ["运行仪表盘", "模型配置", "团队成员"];
const adminRoutes = ["", "models", "members"];
const analysisRoutes = ["", "usage", "quality"];
function openManagement(section) {
  goto(section ? "admin/" + section : "admin");
}
let adminTab = 0,
  period = 7,
  modelFilter = "all";
function prepareTeam() {
  db.settings ??= { model: 0, fallback: 1, cap: 2500000, managers: [0] };
  db.catalog ??= [];
  db.discovery ??= { auto: false, cache: {}, checked: {}, errors: {} };
}
const manager = () => db.settings.managers.includes(db.role);
function segments(labels, selected, prefix) {
  return (
    '<div class="seg">' +
    labels
      .map((v, i) => button(prefix + i, esc(v), i === selected ? "sel" : ""))
      .join("") +
    "</div>"
  );
}
function panelHead(label, action = "") {
  return '<div class="panelhead"><h2>' + label + "</h2>" + action + "</div>";
}
const number = (n) => n.toLocaleString("zh-CN");
const short = (n) => (n >= 10000 ? (n / 10000).toFixed(1) + " 万" : number(n));
const percent = (n, d) => (d ? ((100 * n) / d).toFixed(1) + "%" : "—");
function chart(series) {
  const peak = Math.max(...series.map((d) => d.units), 1);
  return (
    '<div class="bars" aria-label="每日 Token 用量">' +
    series
      .map(
        (d) =>
          '<div title="' +
          d.label +
          " · " +
          number(d.units) +
          ' Token"><i style="height:' +
          Math.max(3, Math.round((100 * d.units) / peak)) +
          '%"></i></div>',
      )
      .join("") +
    '</div><div class="axis"><span>' +
    series[0].label +
    "</span><span>" +
    series.at(-1).label +
    "</span></div>"
  );
}
function miniDashboard() {
  const { totals, series } = monitorReport(7, "all", "all");
  return (
    '<section class="panel minidash">' +
    panelHead(
      "空间用量 · 演示",
      button("mg-overview", "团队管理 " + ico("ArrowUpRight", 13), "link"),
    ) +
    '<div class="miniNumbers"><div><small>近 7 天 Token</small><b>' +
    short(totals.input + totals.output) +
    "</b></div><div><small>任务成功率</small><b>" +
    percent(totals.ok, totals.runs) +
    "</b></div></div>" +
    chart(series) +
    "</section>"
  );
}
function managementNavigation() {
  const tabs = adminTabs.map((label, index) =>
    '<button data-act="mg-tab:' + index + '"' +
    (adminTab === index ? ' aria-current="page"' : '') + '>' + label + '</button>'
  ).join("");
  const used = monitorReport(3, "all", "all").totals.units;
  return '<div class="subnav" aria-label="团队管理">' + tabs + '</div>' +
    '<button class="navbudget" data-act="mg-tab:1" title="查看本月团队预算与模型配置">' +
    '<span>本月 Token 预算' + ico("ChevronRight", 12) + '</span><b>' + short(used) +
    ' <small>/ ' + short(db.settings.cap) + '</small></b><progress aria-label="本月 Token 预算使用量" value="' +
    Math.min(used, db.settings.cap) + '" max="' + db.settings.cap + '"></progress></button>';
}
function management() {
  let area;
  if (adminTab === 0) return dashboard();
  if (adminTab === 1)
    area =
      '<section class="panel">' +
      panelHead(
        "团队模型路由",
        manager()
          ? button("mg-edit", "编辑配置", "btn", "SlidersHorizontal")
          : "<small>成员只读</small>",
      ) +
      '<div class="settingsbody">' +
      pair("默认模型", modelPool[db.settings.model]) +
      pair(
        "备用模型",
        db.settings.fallback < 0 ? "停用" : modelPool[db.settings.fallback],
      ) +
      pair("每月 Token 预算", number(db.settings.cap)) +
      pair("生效范围", "新发起的团队运行 · 已启动运行保留配置快照") +
      '</div></section><section class="panel topgap">' +
      panelHead("企业已授权模型") +
      modelPool
        .map(
          (m, i) =>
            '<div class="assetrow">' +
            glyph("Database") +
            "<span><b>" +
            m +
            "</b><small>继承企业模型网关</small></span><em>" +
            (i === db.settings.model
              ? "默认模型"
              : i === db.settings.fallback
                ? "备用模型"
                : "可选") +
            "</em></div>",
        )
        .join("") +
      "</section>";
  if (adminTab === 2)
    area =
      '<section class="panel">' +
      panelHead("空间成员", "<small>" + people.length + " 人</small>") +
      people
        .map(
          (p, i) =>
            '<div class="assetrow">' +
            avatar(i) +
            "<span><b>" +
            p +
            "</b><small>" +
            jobs[i] +
            "</small></span><em>" +
            (i === 0
              ? "空间负责人"
              : db.settings.managers.includes(i)
                ? "管理员"
                : "成员") +
            "</em>" +
            (db.role === 0 && i !== 0
              ? button("mg-member:" + i, "调整权限", "link")
              : "") +
            "</div>",
        )
        .join("") +
      "</section>";
  return (
    title("团队管理", "采购协作组 · " + (manager() ? "管理权限" : "只读视图")) +
    '<div class="mgarea">' +
    area +
    "</div>"
  );
}
function manageAction(act) {
  const [a, b] = act.split(":");
  if (a.startsWith("mg-monitor-")) return monitorAction(a.slice(11), b);
  if (a === "mg-overview") {
    period = 7;
    modelFilter = agentFilter = "all";
    openManagement();
    return;
  }
  if (a === "mg-tab") {
    openManagement(adminRoutes[+b]);
    return;
  }
  if (a === "mg-period") {
    period = [7, 30, 1][+b] || 7;
    render();
    return;
  }
  if (a === "mg-member" && db.role === 0) {
    const id = Number(b);
    modal(
      "调整成员权限",
      pair("成员", people[id]) +
        pair(
          "当前权限",
          db.settings.managers.includes(id) ? "管理员" : "成员",
        ) +
        '<p class="intro">管理员可以配置模型路由和审核资源准入。</p>',
      button(
        "mg-toggle:" + id,
        db.settings.managers.includes(id) ? "改为成员" : "设为管理员",
        "primary",
      ),
    );
    return;
  }
  if (a === "mg-toggle" && db.role === 0 && [1, 2].includes(+b)) {
    db.settings.managers = db.settings.managers.includes(+b)
      ? db.settings.managers.filter((x) => x !== +b)
      : [...db.settings.managers, +b];
    save();
    closeModal();
    render();
    return;
  }
  if (!manager()) return;
  const opts = (value) =>
    modelPool
      .map(
        (m, i) =>
          '<option value="' +
          i +
          '" ' +
          (value === i ? "selected" : "") +
          ">" +
          m +
          "</option>",
      )
      .join("");
  if (a === "mg-edit") {
    modal(
      "编辑团队模型路由",
      '<form id="routeForm"><label>默认执行模型<select name="model">' +
        opts(db.settings.model) +
        '</select></label><label>模型不可用时切换到<select name="fallback"><option value="-1">停用备用</option>' +
        opts(db.settings.fallback) +
        '</select></label><label>每月 Token 预算<input type="number" name="cap" required min="1000" max="999999999" value="' +
        db.settings.cap +
        '"></label></form>',
      button("mg-save", "保存配置", "primary"),
    );
    return;
  }
  if (a === "mg-save") {
    const f = $("routeForm");
    if (!f.reportValidity()) return;
    const route = Object.fromEntries(new FormData(f));
    if (route.model === route.fallback) {
      toast("默认模型与备用模型需要不同");
      return;
    }
    Object.assign(db.settings, {
      model: +route.model,
      fallback: +route.fallback,
      cap: +route.cap,
    });
    save();
    closeModal();
    render();
    toast("配置已保存，新运行将使用此路由");
  }
}
document.addEventListener("change", (e) => {
  if (e.target.id === "modelFilter") {
    modelFilter = e.target.value;
    render();
  }
});
