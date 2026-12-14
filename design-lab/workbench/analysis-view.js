"use strict";
let analysisView = 0;
const analysisTabs = [
  ["PanelsTopLeft", "运行总览"],
  ["Coins", "用量与预算"],
  ["Timer", "执行质量"],
];
const workloadColor = {
  attention: "var(--chart-orange)",
  working: "var(--chart-blue)",
  waiting: "var(--chart-purple)",
  done: "var(--chart-green)",
};
function overviewStat(name, icon, value, sub, color) {
  return (
    '<div class="overview-stat" style="--tile-color:' +
    color +
    '"><div><span>' +
    name +
    "</span>" +
    ico(icon, 20) +
    "</div><strong>" +
    value +
    "</strong><small><i></i>" +
    sub +
    "</small></div>"
  );
}
function workloadStrip() {
  const rows = currentRows();
  return (
    '<div class="blocktitle"><h2>协作工作量</h2><small>当前全团队 · ' +
    rows.length +
    ' 个工作项</small></div><div class="workstrip">' +
    Object.entries(stateLabels)
      .map(([group, name]) => {
        const part = rows.filter((r) => r.group === group),
          who = [...new Set(part.map((r) => r.who))];
        return monButton(
          "state:" + group,
          '<span class="workring" style="--sw:' +
            workloadColor[group] +
            ";--share:" +
            (100 * part.length) / Math.max(rows.length, 1) +
            '%"><b>' +
            part.length +
            "</b></span><span><strong>" +
            name +
            "</strong><small>" +
            esc(who.slice(0, 2).join("、") || "暂无工作项") +
            "</small></span>" +
            ico("ChevronRight", 12),
          "workcell",
        );
      })
      .join("") +
    "</div>"
  );
}
function spotlight(report) {
  const series = report.series,
    total = report.totals.calls,
    highest = Math.max(1, ...series.map((s) => s.calls)),
    step = 10 ** Math.max(0, Math.floor(Math.log10(highest)) - 1),
    max = Math.ceil((highest * 1.12) / step) * step;
  const mean = total / series.length,
    peakDay = series.find((s) => s.calls === highest)?.day;
  const bars = series
    .map(
      (s) =>
        '<button class="compare-col ' +
        (s.day === peakDay ? "peak" : "") +
        '" data-act="mg-monitor-day:' +
        s.day +
        '" aria-label="' +
        s.label +
        "，" +
        s.calls +
        ' 次请求，查看明细" title="' +
        s.label +
        " · " +
        s.calls +
        ' 次请求"><i style="height:' +
        (s.calls / max) * 100 +
        '%"><b>' +
        s.calls +
        "</b></i></button>",
    )
    .join("");
  const labels = series
    .map(
      (s, i) =>
        "<span>" +
        (series.length <= 7 || i === 0 || i === series.length - 1 || i % 7 === 0
          ? s.label
          : "") +
        "</span>",
    )
    .join("");
  return (
    '<section class="insight-panel"><div class="inhead"><div><h2>请求量趋势</h2><small>按日统计网关请求</small></div><div class="inscore">' +
    number(total) +
    ' <small>次</small></div></div><div class="benchmark ' +
    (series.length > 7 ? "many" : "") +
    '"><div class="bench-axis"><span>' +
    max +
    "</span><span>" +
    Math.round(max / 2) +
    '</span><span>0</span></div><div class="bench-bars">' +
    bars +
    '<div class="bench-line" style="bottom:' +
    (mean / max) * 100 +
    '%"><span>日均 ' +
    Math.round(mean) +
    '</span></div></div></div><div class="bench-labels">' +
    labels +
    "</div></section>"
  );
}
function composition(report) {
  const total = report.totals.cost;
  const parts = modelPool
    .map((name, i) => ({
      name,
      i,
      sum: totalOf(
        report.requests.filter((q) => q.model === i),
        "cost",
      ),
    }))
    .filter((x) => x.sum > 0)
    .sort((a, b) => b.sum - a.sum);
  return (
    '<section class="insight-panel mixpanel"><div class="inhead"><div><h2>模型费用构成</h2><small>按所选时段的估算费用</small></div>' +
    ico("Coins", 17) +
    '</div><div class="mixsum">' +
    money(total) +
    ' <small>合计</small></div><div class="mixbottom"><div class="mixmarkers">' +
    parts
      .map(
        (p) =>
          '<button class="mixmark" data-act="mg-monitor-model:' +
          p.i +
          '" style="flex:' +
          p.sum +
          '" title="' +
          p.name +
          " · " +
          percent(p.sum, total) +
          '"><b>' +
          percent(p.sum, total) +
          "</b><small>" +
          money(p.sum) +
          "</small></button>",
      )
      .join("") +
    '</div><div class="mixtrack">' +
    parts
      .map(
        (p) =>
          '<button data-act="mg-monitor-model:' +
          p.i +
          '" style="flex:' +
          p.sum +
          ";background:" +
          monitorColors[p.i] +
          '" aria-label="筛选' +
          p.name +
          '"></button>',
      )
      .join("") +
    '</div><div class="mixlegend">' +
    parts
      .map((p) =>
        monButton(
          "model:" + p.i,
          '<i style="background:' + monitorColors[p.i] + '"></i>' + p.name,
          "mixkey",
        ),
      )
      .join("") +
    (parts.length ? "" : "暂无费用记录") +
    "</div></div></section>"
  );
}
function pendingPanel() {
  const rows = currentRows().filter((r) => r.group === "attention");
  return monPanel(
    "需要跟进",
    monButton(
      "state:attention",
      "全部 " + rows.length + " " + ico("ArrowUpRight", 13),
    ),
    '<div class="pending-table">' +
      (rows
        .slice(0, 4)
        .map((r) =>
          monButton(
            "room:" + r.t.id + "_" + r.lane,
            '<span class="pending-glyph">' +
              ico(r.lane === 3 ? "ClipboardCheck" : "MessagesSquare", 16) +
              "</span><span><b>" +
              esc(r.t.title) +
              "</b><small>" +
              esc(r.item) +
              " · " +
              esc(r.who) +
              "</small></span><em>" +
              esc(r.status) +
              "</em>" +
              ico("ChevronRight", 12),
            "pending-record",
          ),
        )
        .join("") || '<p class="empty">目前没有等待人工处理的工作项。</p>') +
      "</div>",
  );
}
function deliveryPanel(t) {
  const stages = [
    ["已结束运行", t.runs],
    ["执行成功", t.ok],
    ["已完成审核", t.reviewed],
    ["已签收", t.signed],
  ];
  return monPanel(
    "任务交付转化",
    "<small>按所选时段</small>",
    '<div class="delivery-bars">' +
      stages
        .map(
          ([n, v], i) =>
            "<div><span>" +
            n +
            '</span><i><b style="width:' +
            (100 * v) / Math.max(1, t.runs) +
            "%;background:" +
            monitorColors[[6, 2, 3, 0][i]] +
            '"></b></i><strong>' +
            number(v) +
            "</strong></div>",
        )
        .join("") +
      "</div>",
  );
}
function dashboard() {
  const report = monitorReport(),
    { totals: t, runs, requests, series } = report,
    filters = Number(modelFilter !== "all") + Number(agentFilter !== "all");
  const dateSelect =
    '<label class="range-picker">' +
    ico("CalendarDays", 14) +
    '<select id="analysisPeriod" aria-label="统计时段">' +
    [
      [1, "今日"],
      [7, "近 7 天"],
      [30, "近 30 天"],
    ]
      .map(
        ([v, n]) =>
          '<option value="' +
          v +
          '" ' +
          (period === v ? "selected" : "") +
          ">" +
          n +
          "</option>",
      )
      .join("") +
    "</select></label>";
  const head =
    '<div class="analysis-heading"><div><h1>团队运行分析</h1><p>采购协作组 <i></i> ' +
    series[0].label.replace("-", "/") +
    ' — 12/03 <i></i> 演示数据</p></div><div class="analysis-controls">' +
    dateSelect +
    monButton(
      "filters",
      ico("ListFilter", 15) + "筛选" + (filters ? " · " + filters : ""),
      "outline-control",
    ) +
    "</div></div>";
  const nav =
    '<div class="analysis-tabs">' +
    analysisTabs
      .map(([ic, n], i) =>
        monButton(
          "section:" + i,
          ico(ic, 15) + n,
          "analysis-tab " + (analysisView === i ? "on" : ""),
        ),
      )
      .join("") +
    monButton("info", "指标口径", "definitions-link") +
    "</div>";
  const chips = filters
    ? '<div class="filtertags">' +
      (modelFilter !== "all"
        ? monButton(
            "clear:model",
            esc(modelPool[+modelFilter]) + " ×",
            "filtertag",
          )
        : "") +
      (agentFilter !== "all"
        ? monButton(
            "clear:agent",
            esc(monitorAgents[+agentFilter]) + " ×",
            "filtertag",
          )
        : "") +
      "</div>"
    : "";
  const stats =
    '<div class="overview-stats">' +
    overviewStat(
      "Token 消耗",
      "Database",
      short(t.units),
      "缓存读取占输入 " + percent(t.cached, t.input),
      monitorColors[0],
    ) +
    overviewStat(
      "模型估算费用",
      "Coins",
      money(t.cost),
      number(t.calls) + " 次网关请求",
      monitorColors[1],
    ) +
    overviewStat(
      "任务成功率",
      "CheckCircle2",
      percent(t.ok, t.runs),
      number(t.ok) + " 次成功运行",
      monitorColors[2],
    ) +
    overviewStat(
      "审核采纳率",
      "ClipboardCheck",
      percent(t.signed, t.reviewed),
      number(t.signed) + " 份成果已签收",
      monitorColors[3],
    ) +
    "</div>";
  let body;
  if (analysisView === 0)
    body =
      stats +
      '<div class="insight-grid">' +
      heatPanel(report) +
      cachePanel(report) +
      spotlight(report) +
      composition(report) +
      knowledgePanel(runs) +
      tracePanel(runs) +
      "</div>" +
      workloadStrip() +
      '<div class="insight-grid">' +
      pendingPanel() +
      deliveryPanel(t) +
      "</div>";
  else if (analysisView === 1)
    body =
      stats +
      '<div class="insight-grid">' +
      monPanel(
        "每日用量",
        segments(
          ["Token", "费用", "请求"],
          ["tokens", "cost", "calls"].indexOf(trendUnit),
          "mg-monitor-trend:",
        ),
        trendGraph(series),
      ) +
      cachePanel(report) +
      heatPanel(report) +
      monPanel(
        "费用归属",
        segments(
          ["模型", "Agent"],
          costDimension === "model" ? 0 : 1,
          "mg-monitor-cost:",
        ),
        costChart(runs),
      ) +
      monPanel(
        "Agent 用量排行",
        "<small>按 Token 排序</small>",
        agentTable(runs),
      ) +
      monPanel(
        "输入上下文构成",
        "<small>按输入 Token 占比</small>",
        contextChart(requests),
      ) +
      monPanel(
        "月度 Token 预算",
        monButton("budget", "查看配置"),
        budgetChart(),
      ) +
      "</div>";
  else
    body =
      workloadStrip() +
      '<div class="insight-grid">' +
      monPanel(
        "首个 Token 等待时间",
        "<small>P95 · " + (t.p95 === null ? "—" : seconds(t.p95)) + "</small>",
        latencyGraph(series),
      ) +
      monPanel(
        "请求可靠性",
        monButton("ledger:all", "请求明细 " + ico("ArrowUpRight", 13)),
        requestHealth(t),
      ) +
      monPanel(
        "平均任务耗时",
        "<small>每次已结束运行</small>",
        phaseChart(runs),
      ) +
      tracePanel(runs) +
      errorPanel(requests) +
      knowledgePanel(runs) +
      deliveryPanel(t) +
      pendingPanel() +
      "</div>";
  return (
    '<div class="monitor reference-dashboard">' +
    head +
    nav +
    chips +
    body +
    "</div>"
  );
}
function handleAnalysisAction(action, value) {
  if (usageAction(action, value)) return true;
  if (action === "section") {
    openManagement(analysisRoutes[Number(value)]);
    return true;
  }
  if (action === "filters") {
    modal(
      "筛选运行数据",
      '<div class="filterform">' +
        selector("draftModel", "模型", modelPool, modelFilter) +
        selector("draftAgent", "Agent", monitorAgents, agentFilter) +
        "</div>",
      button("close", "取消", "btn") +
        monButton("apply", "应用筛选", "primary"),
    );
    return true;
  }
  if (action === "apply") {
    modelFilter = $("draftModel").value;
    agentFilter = $("draftAgent").value;
    closeModal();
    render();
    return true;
  }
  if (action === "clear") {
    if (value === "model") modelFilter = "all";
    else agentFilter = "all";
    render();
    return true;
  }
  if (action === "model") {
    modelFilter = value;
    render();
    return true;
  }
  return false;
}
document.addEventListener("change", (e) => {
  if (e.target.id === "analysisPeriod") {
    period = Number(e.target.value);
    render();
  }
});
