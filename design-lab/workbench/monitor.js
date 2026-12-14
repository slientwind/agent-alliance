"use strict";
const monitorAgents = [...new Set(categories.flatMap((c) => c.agents))];
const monitorColors = [
  "var(--chart-green)",
  "var(--chart-orange)",
  "var(--chart-blue)",
  "var(--chart-purple)",
  "var(--chart-teal)",
  "var(--chart-pink)",
  "var(--chart-gray)",
];
const monitorDate = (day) => new Date(Date.UTC(2026, 11, 3 - 29 + day));
const dayLabel = (day) => monitorDate(day).toISOString().slice(5, 10);
const weekIndex = (day) => (monitorDate(day).getUTCDay() + 6) % 7;
const demoRates = [
  [1.6, 0.4, 6],
  [3.2, 0.8, 12],
  [0.9, 0.3, 2.4],
];
const errorTypes = { 429: "限流", 503: "上游不可用", timeout: "连接超时" };
let agentFilter = "all",
  trendUnit = "tokens",
  costDimension = "model",
  ledgerState;
const totalOf = (rows, key) => rows.reduce((s, r) => s + r[key], 0);
const money = (n) => "¥" + n.toFixed(2);
const seconds = (ms) => (ms / 1000).toFixed(2) + " 秒";
function quantile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * p) - 1];
}

// One repeatable history supplies every period, filter, chart and request detail.
function historicalRuns() {
  let seed = 72;
  const rand = (n) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  const runs = [];
  for (let day = 0; day < 30; day++) {
    const count = weekIndex(day) < 5 ? 35 + rand(20) : 12 + rand(10);
    for (let i = 0; i < count; i++) {
      const model = rand(3),
        agent = rand(monitorAgents.length),
        id = runs.length + 1,
        ok = rand(100) > 4,
        reviewed = ok && rand(10) > 1,
        signed = reviewed && rand(100) > 8;
      const run = {
        id,
        day,
        model,
        agent,
        ok,
        reviewed,
        signed,
        queue: 1 + rand(9),
        work: 5 + rand(30),
        human: reviewed ? 8 + rand(67) : 0,
        requests: [],
      };
      // The prototype records retrieval and policy events alongside model requests.
      run.lookups = rand(5);
      run.matches = Array.from({ length: run.lookups }, () => rand(100) < 83).filter(Boolean).length;
      run.policyChecks = 1 + rand(3);
      run.redactions = rand(100) < 6 ? 1 : 0;
      const hourPool = weekIndex(day) < 5
        ? [1, 7, 8, 9, 9, 10, 10, 11, 12, 13, 14, 14, 15, 15, 16, 17, 18, 21]
        : [2, 8, 10, 12, 14, 16, 18, 20];
      const start = hourPool[rand(hourPool.length)] * 60 + rand(56);
      const calls = 2 + rand(4);
      for (let j = 0; j < calls; j++) {
        const failed = !ok && j === calls - 1,
          retried = rand(100) < (day % 6 === 0 ? 19 : 8),
          err = failed || retried ? Object.keys(errorTypes)[rand(3)] : "";
        const input = failed ? 0 : 520 + rand(3100) + agent * 50,
          cached = rand(100) < [74, 49, 62][model] ? Math.floor(input * ((15 + rand(71)) / 100)) : 0,
          output = failed ? 0 : 100 + rand(860);
        const [inRate, cacheRate, outRate] = demoRates[model];
        const ttft = failed
          ? null
          : 220 +
            rand(700) +
            model * 150 +
            (retried ? 900 : 0) +
            (day % 6 === 0 ? rand(950) : 0);
        const minute = start + j;
        const system = Math.floor(input * (0.1 + rand(10) / 100)),
          tools = Math.floor(input * (0.08 + rand(12) / 100)),
          files = Math.floor(input * (0.15 + rand(25) / 100));
        run.requests.push({
          hour: Math.floor(minute / 60),
          system,
          tools,
          files,
          conversation: input - system - tools - files,
          id: id + "-" + (j + 1),
          run: id,
          day,
          model,
          agent,
          failed,
          retried,
          err,
          input,
          cached,
          output,
          units: input + output,
          cost:
            ((input - cached) * inRate +
              cached * cacheRate +
              output * outRate) /
            1e6,
          ttft,
          elapsed: failed ? 1500 + rand(8000) : ttft + output * (9 + rand(27)),
          time:
            String(Math.floor(minute / 60)).padStart(2, "0") +
            ":" +
            String(minute % 60).padStart(2, "0"),
        });
      }
      runs.push(run);
    }
  }
  return runs;
}
const monitorHistory = historicalRuns();
function summarize(runs) {
  const requests = runs.flatMap((r) => r.requests),
    input = totalOf(requests, "input"),
    output = totalOf(requests, "output"),
    cached = totalOf(requests, "cached");
  const speeds = requests.filter((r) => r.ttft !== null).map((r) => r.ttft);
  return {
    runs: runs.length,
    ok: runs.filter((r) => r.ok).length,
    reviewed: runs.filter((r) => r.reviewed).length,
    signed: runs.filter((r) => r.signed).length,
    calls: requests.length,
    failed: requests.filter((r) => r.failed).length,
    retried: requests.filter((r) => r.retried).length,
    cost: totalOf(requests, "cost"),
    units: input + output,
    input,
    output,
    cached,
    uncached: input - cached,
    p50: quantile(speeds, 0.5),
    p95: quantile(speeds, 0.95),
  };
}
function monitorReport(
  days = period,
  model = modelFilter,
  agent = agentFilter,
) {
  const first = 30 - days,
    runs = monitorHistory.filter(
      (r) =>
        r.day >= first &&
        (model === "all" || r.model === +model) &&
        (agent === "all" || r.agent === +agent),
    );
  const series = Array.from({ length: days }, (_, i) => ({
    day: i + first,
    label: dayLabel(i + first),
    ...summarize(runs.filter((r) => r.day === i + first)),
  }));
  return {
    runs,
    requests: runs.flatMap((r) => r.requests),
    totals: summarize(runs),
    series,
  };
}
const monButton = (act, body, cls = "link") =>
  button("mg-monitor-" + act, body, cls);
const monPanel = (title, aside, body, cl = "") =>
  '<section class="panel monpanel ' +
  cl +
  '">' +
  panelHead(title, aside) +
  body +
  "</section>";
const legend = (pairs) =>
  '<div class="monlegend">' +
  pairs
    .map(
      ([name, color]) =>
        '<span><i style="--swatch:' + color + '"></i>' + name + "</span>",
    )
    .join("") +
  "</div>";
const selector = (id, label, values, value) =>
  "<label>" +
  label +
  ' <select id="' +
  id +
  '"><option value="all">全部' +
  label +
  "</option>" +
  values
    .map(
      (v, i) =>
        '<option value="' +
        i +
        '" ' +
        (value === String(i) ? "selected" : "") +
        ">" +
        esc(v) +
        "</option>",
    )
    .join("") +
  "</select></label>";
function trendGraph(series) {
  const token = trendUnit === "tokens",
    cost = trendUnit === "cost",
    key = token ? "units" : cost ? "cost" : "calls";
  const peak = Math.max(...series.map((s) => s[key]), 1),
    scale = 10 ** Math.floor(Math.log10(peak)),
    ceiling = (Math.ceil((peak / scale) * 2) * scale) / 2;
  const tick = (v) => (cost ? money(v) : short(Math.round(v)));
  const bars = series
    .map((s) => {
      const vals = token
        ? [
            [s.uncached, "var(--chart-green)"],
            [s.cached, "var(--chart-teal)"],
            [s.output, "var(--chart-orange)"],
          ]
        : [[s[key], cost ? "var(--chart-orange)" : "var(--chart-blue)"]];
      const desc =
        s.label +
        " · " +
        tick(s[key]) +
        (token ? " Token" : cost ? "" : " 次请求");
      return (
        '<button data-act="mg-monitor-day:' +
        s.day +
        '" aria-label="' +
        desc +
        '，查看请求" title="' +
        desc +
        '"><span class="stackcol">' +
        vals
          .map(
            ([v, color]) =>
              '<i style="height:' +
              (100 * v) / ceiling +
              "%;background:" +
              color +
              '"></i>',
          )
          .join("") +
        "</span></button>"
      );
    })
    .join("");
  return (
    '<div class="plotbody">' +
    (token
      ? legend([
          ["未缓存输入", "var(--chart-green)"],
          ["缓存读取", "var(--chart-teal)"],
          ["输出", "var(--chart-orange)"],
        ])
      : legend([
          [
            cost ? "估算费用（元）" : "逻辑请求数",
            cost ? "var(--chart-orange)" : "var(--chart-blue)",
          ],
        ])) +
    '<div class="monplot"><div class="ticks"><span>' +
    tick(ceiling) +
    "</span><span>" +
    tick(ceiling / 2) +
    '</span><span>0</span></div><div class="daybars">' +
    bars +
    '</div></div><div class="monaxis"><span>' +
    series[0].label +
    "</span>" +
    (series.length > 1 ? "<span>" + series.at(-1).label + "</span>" : "") +
    "</div></div>"
  );
}
function costChart(runs) {
  const byModel = costDimension === "model",
    labels = byModel ? modelPool : monitorAgents,
    key = byModel ? "model" : "agent";
  const parts = labels
    .map((label, i) => ({
      label,
      i,
      cost: totalOf(
        runs.filter((r) => r[key] === i).flatMap((r) => r.requests),
        "cost",
      ),
    }))
    .filter((p) => p.cost > 0)
    .sort((a, b) => b.cost - a.cost);
  const total = totalOf(parts, "cost");
  let offset = 0;
  const gradient = parts
    .map((p) => {
      const start = offset;
      offset += (p.cost / total) * 100;
      return monitorColors[p.i] + " " + start + "% " + offset + "%";
    })
    .join(",");
  return (
    '<div class="costbody"><div class="costring" style="--ring:' +
    (parts.length ? "conic-gradient(" + gradient + ")" : "var(--line)") +
    '"><div><small>估算费用</small><b>' +
    money(total) +
    '</b></div></div><div class="costlist">' +
    parts
      .map((p) =>
        monButton(
          "share:" + p.i,
          '<i style="background:' +
            monitorColors[p.i] +
            '"></i><span>' +
            esc(p.label) +
            "</span><b>" +
            percent(p.cost, total) +
            "</b>",
          "shareRow",
        ),
      )
      .join("") +
    (parts.length ? "" : "暂无用量") +
    "</div></div>"
  );
}
function latencyGraph(series) {
  const present = series.filter((s) => s.p95 !== null),
    max = Math.max(1000, ...present.map((s) => Math.ceil(s.p95 / 500) * 500)),
    W = 480,
    H = 100;
  const x = (i) =>
      series.length === 1 ? W / 2 : 6 + (i / (series.length - 1)) * (W - 12),
    y = (v) => H - 5 - (v / max) * (H - 10);
  const line = (key, color) => {
    let drawing = false,
      path = "";
    series.forEach((s, i) => {
      if (s[key] === null) {
        drawing = false;
        return;
      }
      path += (drawing ? "L" : "M") + x(i) + " " + y(s[key]) + " ";
      drawing = true;
    });
    return (
      '<path d="' +
      path +
      '" fill="none" stroke="' +
      color +
      '" stroke-width="2.5" vector-effect="non-scaling-stroke"/>' +
      series
        .map((s, i) =>
          s[key] === null
            ? ""
            : '<circle cx="' +
              x(i) +
              '" cy="' +
              y(s[key]) +
              '" r="2.8" fill="' +
              color +
              '"><title>' +
              s.label +
              " " +
              key +
              " " +
              seconds(s[key]) +
              "</title></circle>",
        )
        .join("")
    );
  };
  return (
    '<div class="plotbody">' +
    legend([
      ["P50 · 中位数", "var(--chart-green)"],
      ["P95 · 慢请求", "var(--chart-orange)"],
    ]) +
    '<div class="monplot lineplot"><div class="ticks"><span>' +
    seconds(max) +
    "</span><span>" +
    seconds(max / 2) +
    '</span><span>0</span></div><svg viewBox="0 0 ' +
    W +
    " " +
    H +
    '" preserveAspectRatio="none" role="img" aria-label="按日首个 Token 等待时间"><path d="M0 5H480M0 50H480M0 95H480" fill="none" stroke="var(--line-strong)" stroke-dasharray="4 4"/>' +
    line("p95", "var(--chart-orange)") +
    line("p50", "var(--chart-green)") +
    '</svg></div><div class="monaxis"><span>' +
    series[0].label +
    "</span><span>" +
    series.at(-1).label +
    "</span></div></div>"
  );
}
function currentRows() {
  const entries = [];
  for (const t of db.tasks) {
    if (t.stage === "draft") continue;
    for (let i = 0; i < 3; i++) {
      const status = statusStep(t, i);
      entries.push({
        t,
        lane: i,
        who:
          status === "等资料"
            ? people[t.supplier]
            : status === "连接超时"
              ? people[t.owner]
              : cat(t).agents[i],
        item: cat(t).steps[i],
        status,
        group: ["等资料", "连接超时"].includes(status)
          ? "attention"
          : status === "执行中"
            ? "working"
            : status === "已完成"
              ? "done"
              : "waiting",
      });
    }
    if (["review", "sign"].includes(t.stage))
      entries.push({
        t,
        lane: 3,
        who: people[t.stage === "review" ? t.reviewer : t.owner],
        item: t.stage === "review" ? "内容审核" : "签署交付",
        status: "待办理",
        group: "attention",
      });
    for (const q of t.questions || [])
      if (!q.answer)
        entries.push({
          t,
          lane: q.lane,
          who: people[q.to],
          item: q.text,
          status: "待答复",
          group: "attention",
        });
  }
  return entries;
}
const stateLabels = {
  attention: "需要人处理",
  working: "执行中",
  waiting: "等上游",
  done: "已完成",
};
function stateChart() {
  const rows = currentRows(),
    counts = Object.keys(stateLabels).map((key, i) => ({
      key,
      count: rows.filter((r) => r.group === key).length,
      color: ["var(--chart-orange)", "var(--chart-green)", "var(--chart-gray)", "var(--chart-gray)"][i],
    }));
  return (
    '<div class="moninner"><div class="statebar" aria-hidden="true">' +
    counts
      .filter((x) => x.count)
      .map(
        (x) =>
          '<i style="flex:' + x.count + ";background:" + x.color + '"></i>',
      )
      .join("") +
    '</div><div class="statekeys">' +
    counts
      .map((x) =>
        monButton(
          "state:" + x.key,
          '<i style="background:' +
            x.color +
            '"></i>' +
            stateLabels[x.key] +
            " <b>" +
            x.count +
            "</b>",
          "statekey",
        ),
      )
      .join("") +
    "</div></div>"
  );
}
function budgetChart() {
  const used = monitorReport(3, "all", "all").totals.units,
    cap = db.settings.cap;
  return (
    '<div class="moninner"><div class="budgetvalue"><b>' +
    short(used) +
    "</b><small> / " +
    short(cap) +
    ' Token</small></div><div class="budgettrack"><i style="width:' +
    Math.min(100, (used / cap) * 100) +
    "%;background:" +
    (used >= cap * 0.8 ? "var(--chart-orange)" : "var(--chart-green)") +
    '"></i></div><p>' +
    percent(used, cap) +
    " 已用 · " +
    (used <= cap ? "剩余 " + short(cap - used) : "超出 " + short(used - cap)) +
    "</p><small>12 月全团队累计 · 1 月 1 日重置</small></div>"
  );
}
function phaseChart(runs) {
  const rows = [
    ["排队", "queue", "var(--chart-gray)"],
    ["Agent 执行", "work", "var(--chart-green)"],
    ["等待人工", "human", "var(--chart-orange)"],
  ].map(([label, key, color]) => ({
    label,
    color,
    n: totalOf(runs, key) / Math.max(1, runs.length),
  }));
  const max = Math.max(...rows.map((r) => r.n), 1);
  return (
    '<div class="moninner ranklist">' +
    rows
      .map(
        (r) =>
          "<div><span>" +
          r.label +
          '</span><div><i style="background:' +
          r.color +
          ";width:" +
          (r.n / max) * 100 +
          '%"></i></div><b>' +
          r.n.toFixed(1) +
          " 分钟</b></div>",
      )
      .join("") +
    "</div>"
  );
}
function requestHealth(t) {
  return (
    '<div class="moninner health">' +
    [
      ["全部请求", t.calls, "all"],
      ["发生重试", t.retried, "retry"],
      ["最终失败", t.failed, "fail"],
    ]
      .map(([label, n, key]) =>
        monButton(
          "ledger:" + key,
          "<span>" +
            label +
            '</span><i><b style="width:' +
            (t.calls ? (n / t.calls) * 100 : 0) +
            '%"></b></i><strong>' +
            number(n) +
            "</strong>",
          "healthrow",
        ),
      )
      .join("") +
    "<small>重试请求可能成功，也可能最终失败。</small></div>"
  );
}
function contextChart(requests) {
  const parts = [
    ["system", "系统指令"],
    ["tools", "工具与 Skill 说明"],
    ["files", "资料与工具结果"],
    ["conversation", "会话历史"],
  ].map(([key, label], i) => ({
    label,
    n: totalOf(requests, key),
    color: monitorColors[i],
  }));
  const sum = totalOf(parts, "n");
  return (
    '<div class="moninner"><div class="contextbar">' +
    parts
      .map((p) => '<i style="background:' + p.color + ";flex:" + p.n + '"></i>')
      .join("") +
    "</div>" +
    parts
      .map(
        (p) =>
          '<div class="contextKey"><span><i style="background:' +
          p.color +
          '"></i>' +
          p.label +
          "</span><b>" +
          percent(p.n, sum) +
          "</b></div>",
      )
      .join("") +
    "</div>"
  );
}
function agentTable(runs) {
  const active = monitorAgents
    .map((name, i) => ({
      name,
      i,
      ...summarize(runs.filter((r) => r.agent === i)),
    }))
    .filter((r) => r.runs)
    .sort((a, b) => b.units - a.units);
  return (
    '<div class="agentgrid"><div><span>Agent</span><span>Token</span><span>缓存读取占比</span><span>任务成功率</span></div>' +
    active
      .map((r) =>
        monButton(
          "agent:" + r.i,
          "<b>" +
            esc(r.name) +
            "</b><span>" +
            short(r.units) +
            "</span><span>" +
            percent(r.cached, r.input) +
            "</span><span>" +
            percent(r.ok, r.runs) +
            "</span>",
          "agentrow",
        ),
      )
      .join("") +
    (active.length ? "" : "<p>此筛选范围没有运行记录。</p>") +
    "</div>"
  );
}
function showStates(group) {
  const rows = currentRows().filter((r) => r.group === group);
  modal(
    stateLabels[group] + " · 当前团队",
    rows
      .map(
        (r) =>
          '<button class="monitorTask" data-act="mg-monitor-room:' +
          r.t.id +
          "_" +
          r.lane +
          '"><b>' +
          esc(r.item) +
          "</b><small>" +
          esc(r.t.title) +
          " · " +
          esc(r.status) +
          " · " +
          esc(r.who) +
          "</small>" +
          ico("ChevronRight", 14) +
          "</button>",
      )
      .join("") || '<div class="empty">当前没有此状态的工作项。</div>',
    "",
    true,
  );
}
function showLedger() {
  const { filter, day, page: index } = ledgerState;
  const all = monitorReport()
      .requests.filter(
        (q) =>
          (day === null || q.day === day) &&
          (ledgerState.slot === undefined || (weekIndex(q.day) === ledgerState.week && Math.floor(q.hour / 4) === ledgerState.slot)) &&
          (!ledgerState.cache || (q.input > 0 && (q.cached > 0) === (ledgerState.cache === "hit"))) &&
          (filter === "all" || (filter === "retry" ? q.retried : q.failed)),
      )
      .sort((a, b) => b.day - a.day || b.time.localeCompare(a.time)),
    pageSize = 7,
    pages = Math.max(1, Math.ceil(all.length / pageSize));
  const rows = all.slice(index * pageSize, (index + 1) * pageSize);
  modal(
    (ledgerState.label || (day === null ? "所选时段" : dayLabel(day))) + " · 请求明细",
    '<div class="ledgerfilters">' +
      segments(
        ["全部", "有重试", "最终失败"],
        ["all", "retry", "fail"].indexOf(filter),
        "mg-monitor-logfilter:",
      ) +
      "<small>" +
      number(all.length) +
      " 条</small></div>" +
      rows
        .map((q) =>
          monButton(
            "request:" + q.id,
            "<span><b>" +
              esc(monitorAgents[q.agent]) +
              "</b><small>" +
              dayLabel(q.day) +
              " " +
              q.time +
              " · " +
              modelPool[q.model] +
              "</small></span><em>" +
              short(q.units) +
              ' Token</em><i class="pill">' +
              (q.failed ? "失败" : q.retried ? "重试成功" : "成功") +
              "</i>" +
              ico("ChevronRight", 13),
            "logrow",
          ),
        )
        .join("") +
      (all.length ? "" : '<div class="empty">本范围没有匹配的请求。</div>'),
    (index ? monButton("logpage:" + (index - 1), "上一页", "btn") : "") +
      "<small>" +
      (index + 1) +
      " / " +
      pages +
      "</small>" +
      (index + 1 < pages
        ? monButton("logpage:" + (index + 1), "下一页", "btn")
        : ""),
    true,
  );
}
function monitorAction(a, b) {
  if (handleAnalysisAction(a, b)) return;
  if (a === "trend") {
    trendUnit = ["tokens", "cost", "calls"][+b];
    render();
    return;
  }
  if (a === "cost") {
    costDimension = +b === 0 ? "model" : "agent";
    render();
    return;
  }
  if (a === "share") {
    if (costDimension === "model") modelFilter = b;
    else agentFilter = b;
    render();
    return;
  }
  if (a === "agent") {
    agentFilter = b;
    render();
    return;
  }
  if (a === "budget") {
    openManagement("models");
    return;
  }
  if (a === "state") {
    showStates(b);
    return;
  }
  if (a === "room") {
    const [id, lane] = b.split("_"),
      t = byId(id);
    if (!t) return;
    closeModal();
    goto("detail", id, +lane === 3 ? "output" : flowRoute(+lane));
    return;
  }
  if (a === "day" || a === "ledger") {
    ledgerState = {
      day: a === "day" ? +b : null,
      filter: a === "ledger" ? b : "all",
      page: 0,
    };
    showLedger();
    return;
  }
  if (a === "logpage") {
    ledgerState.page = +b;
    showLedger();
    return;
  }
  if (a === "logfilter") {
    ledgerState.filter = ["all", "retry", "fail"][+b];
    ledgerState.page = 0;
    showLedger();
    return;
  }
  if (a === "backlog") {
    showLedger();
    return;
  }
  if (a === "request") {
    const q = monitorReport().requests.find((r) => r.id === b);
    if (!q) return;
    modal(
      "请求 " + q.id,
      pair(
        "运行 / 请求时间",
        "样本运行 " + q.run + " · " + dayLabel(q.day) + " " + q.time,
      ) +
        pair(
          "Agent / 模型",
          esc(monitorAgents[q.agent]) + " / " + modelPool[q.model],
        ) +
        pair("结果", q.failed ? "最终失败" : q.retried ? "重试成功" : "成功") +
        pair(
          "错误与尝试次数",
          (q.err ? errorTypes[q.err] + " · " : "") +
            (q.retried ? 2 : 1) +
            " 次",
        ) +
        pair(
          "输入 / 其中缓存读取",
          number(q.input) + " / " + number(q.cached) + " Token",
        ) +
        pair("输出", number(q.output) + " Token") +
        pair(
          "首 Token / 总耗时",
          (q.ttft === null ? "无首 Token" : seconds(q.ttft)) +
            " / " +
            seconds(q.elapsed),
        ) +
        pair("估算费用", "¥" + q.cost.toFixed(5)),
      monButton("backlog", "返回请求列表", "btn"),
    );
    return;
  }
  if (a === "info")
    modal(
      "指标口径",
      '<div class="definitions">' +
        [
          [
            "统计范围",
            "历史图表使用截至 12 月 3 日的同一组演示运行和网关请求。模型、Agent 和日期筛选作用于历史图表。",
          ],
          [
            "Token 与费用",
            "总量为输入加输出。缓存读取是输入的一部分。费用按各模型的演示单价分别估算未缓存输入、缓存读取和输出。",
          ],
          ["缓存效率", "命中率为读取过缓存的请求数除以有输入用量的请求数。Token 复用率为缓存读取量除以总输入量。节省费用按各模型普通输入与缓存读取的演示价差估算。"],
          ["使用热力图", "以北京时间按星期和四小时时段汇总所选周期的请求次数或 Token。多周数据按同一星期及时段累加，数值为总量。"],
          ["知识与数据保护", "知识命中率按返回可用资料的检索次数除以检索总次数计算。DLP 展示运行中触发敏感字段拦截的检查次数。两项均为演示事件。"],
          [
            "首个 Token 等待时间",
            "从请求发出到收到首个 Token，含重试等待。仅统计收到输出的请求。P95 表示至少 95% 的样本在此时间内返回首个 Token。",
          ],
          [
            "任务与审核",
            "成功率按成功运行数除以已结束运行数；采纳率按已签收成果除以已审核成果。平均任务耗时按所有已结束运行计算，未进入人工环节的运行计 0 分钟。",
          ],
          [
            "当前状态与预算",
            "协作状态取当前原型的执行分支和人工待办，一件任务可有多项。预算按全团队自然月计算，沿用模型配置中的 Token 上限。",
          ],
        ]
          .map(([name, desc]) => "<h3>" + name + "</h3><p>" + desc + "</p>")
          .join("") +
        "</div>",
    );
}
document.addEventListener("change", (e) => {
  if (e.target.id === "agentFilter") {
    agentFilter = e.target.value;
    render();
  }
});
