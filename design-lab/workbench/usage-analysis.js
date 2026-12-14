"use strict";
const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
let heatMetric = "calls";
let cacheMetric = "requests";

function slotTime(slot) {
  return String(slot * 4).padStart(2, "0") + ":00";
}

function heatPanel(report) {
  const matrix = Array.from({length: 7}, () => Array(6).fill(0));
  const days = new Set(report.series.map(s => weekIndex(s.day)));
  const isCalls = heatMetric === "calls";
  const unit = isCalls ? "次请求" : " Token";
  for (const q of report.requests) {
    matrix[weekIndex(q.day)][Math.floor(q.hour / 4)] += isCalls ? 1 : q.units;
  }
  const peak = Math.max(...matrix.flat());
  const compact = n => n >= 1000 ? (n / 1000).toFixed(n < 10000 ? 1 : 0) + "k" : String(n);
  const columns = matrix[0].map((_, i) => '<small>' + slotTime(i) + '</small>').join("");
  const rows = matrix.map((row, week) =>
    '<span class="heat-day">' + weekdays[week] + '</span>' + row.map((n, slot) => {
      if (!days.has(week)) return '<span class="heat-out" aria-label="周期外">—</span>';
      const level = peak ? Math.ceil(4 * n / peak) : 0;
      const label = weekdays[week] + " " + slotTime(slot) + "–" + slotTime(slot + 1) + "，" + number(n) + unit;
      return '<button class="heat-cell level-' + level + '" data-act="mg-monitor-slot:' + week + '_' + slot +
        '" title="' + label + '" aria-label="' + label + '，查看请求">' + compact(n) + '</button>';
    }).join("")
  ).join("");
  return monPanel("使用热力图", segments(["请求量", "Token"], isCalls ? 0 : 1, "mg-monitor-heat:"),
    '<div class="telemetry-body"><p class="metric-caption">北京时间 · 按星期和时段累计</p>' +
    '<div class="heat-grid"><span></span>' + columns + rows + '</div><div class="heat-key"><span>0</span>' +
    [0,1,2,3,4].map(i => '<i class="level-' + i + '"></i>').join("") +
    '<span>' + number(peak) + unit + '</span><small>每格 4 小时</small></div></div>');
}

function cachePanel(report) {
  const eligible = report.requests.filter(q => q.input > 0);
  const hits = eligible.filter(q => q.cached > 0).length;
  const token = cacheMetric === "tokens";
  const usage = report.totals;
  const numerator = token ? usage.cached : hits;
  const denominator = token ? usage.input : eligible.length;
  const saving = eligible.reduce((sum, q) => {
    const [input, cached] = demoRates[q.model];
    return sum + q.cached * (input - cached) / 1e6;
  }, 0);
  const rows = modelPool.map((model, i) => {
    const group = eligible.filter(q => q.model === i);
    if (!group.length) return "";
    const part = token ? totalOf(group, "cached") : group.filter(q => q.cached > 0).length;
    const whole = token ? totalOf(group, "input") : group.length;
    return monButton("model:" + i, '<span>' + esc(model) + '</span><i><b style="width:' +
      (100 * part / whole) + '%"></b></i><strong>' + percent(part, whole) + '</strong>', "cache-model");
  }).join("");
  return monPanel("缓存效率", segments(["请求命中率", "Token 复用率"], token ? 1 : 0, "mg-monitor-cache:"),
    '<div class="telemetry-body"><div class="cache-summary"><div><strong>' + percent(numerator, denominator) +
    '</strong><p class="metric-caption">' + (token ? "缓存读取 / 输入 Token" : "命中 / 有输入的请求") +
    ' · ' + short(numerator) + ' / ' + short(denominator) + '</p></div><div class="saving"><span>估算节省</span><b>' +
    money(saving) + '</b></div></div><div class="cache-models">' + (rows || '暂无可计量的输入') +
    '</div><div class="cache-links">' + monButton("cachelog:hit", "命中 " + number(hits) + " ↗") +
    monButton("cachelog:miss", "未命中 " + number(eligible.length - hits) + " ↗") + '</div></div>');
}

function signalRow(label, value, note) {
  return '<div class="signal-row"><span>' + label + '</span><small>' + note + '</small><b>' + value + '</b></div>';
}

function knowledgePanel(runs) {
  const lookups = totalOf(runs, "lookups"), matches = totalOf(runs, "matches");
  const checks = totalOf(runs, "policyChecks"), blocked = totalOf(runs, "redactions");
  return monPanel("知识检索与数据保护", "<small>按运行事件统计</small>", '<div class="telemetry-body">' +
    signalRow("知识命中率", percent(matches, lookups), number(matches) + " / " + number(lookups) + " 次检索") +
    signalRow("未找到可用资料", number(lookups - matches) + " 次", "检索无命中") +
    signalRow("DLP 拦截", number(blocked) + " 次", number(checks) + " 次敏感字段检查") + '</div>');
}

function errorPanel(requests) {
  const rows = Object.entries(errorTypes).map(([key, name]) => {
    const errors = requests.filter(q => q.err === key);
    return signalRow(name, number(errors.length) + " 次", "最终失败 " + errors.filter(q => q.failed).length + " 次");
  });
  return monPanel("请求异常分布", monButton("ledger:fail", "查看失败请求 ↗"), '<div class="telemetry-body">' + rows.join("") + '</div>');
}

function tracePanel(runs) {
  const slow = [...runs].sort((a,b) => (b.queue+b.work+b.human) - (a.queue+a.work+a.human)).slice(0, 4);
  const ceiling = slow.length ? slow[0].queue + slow[0].work + slow[0].human : 1;
  const stages = [["queue","排队","var(--chart-gray)"],["work","Agent 执行","var(--chart-green)"],["human","人工等待","var(--chart-orange)"]];
  const rows = slow.map(r => {
    const duration = r.queue + r.work + r.human;
    const bars = stages.map(([key,,color]) => '<i style="width:' + (100*r[key]/ceiling) + '%;background:' + color + '"></i>').join("");
    return monButton("trace:" + r.id, '<span>#' + r.id + '</span><i class="trace-lane">' + bars + '</i><b>' + duration + ' 分</b>', "trace-row");
  }).join("");
  return monPanel("慢运行追踪", "<small>按端到端耗时 · 前 4 次</small>", '<div class="telemetry-body">' +
    legend(stages.map(([,name,color]) => [name,color])) + (rows || "暂无已结束运行") + '</div>');
}

function usageAction(action, value) {
  if (action === "heat" || action === "cache") {
    if (action === "heat") heatMetric = +value ? "tokens" : "calls";
    else cacheMetric = +value ? "tokens" : "requests";
    render();
    document.querySelector('[data-act="mg-monitor-' + action + ':' + value + '"]')?.focus({preventScroll:true});
    return true;
  }
  if (action === "slot" || action === "cachelog") {
    ledgerState = {day:null, filter:"all", page:0};
    if (action === "slot") {
      const [week, slot] = value.split("_").map(Number);
      Object.assign(ledgerState, {week, slot, label:weekdays[week] + " " + slotTime(slot) + "–" + slotTime(slot+1)});
    } else {
      ledgerState.cache = value;
      ledgerState.label = value === "hit" ? "缓存命中" : "缓存未命中";
    }
    showLedger();
    return true;
  }
  if (action === "trace") {
    const run = monitorReport().runs.find(r => r.id === +value);
    if (run) modal("运行 #" + run.id + " · 耗时明细", pair("日期 / Agent", dayLabel(run.day) + " · " + esc(monitorAgents[run.agent])) +
      pair("调度排队", run.queue + " 分钟") + pair("Agent 执行", run.work + " 分钟") +
      pair("等待人工", run.human + " 分钟") + pair("结果", run.ok ? "执行成功" : "执行失败") +
      pair("知识检索命中", run.matches + " / " + run.lookups + " 次") + pair("敏感字段拦截", run.redactions + " 次"));
    return true;
  }
  return false;
}
