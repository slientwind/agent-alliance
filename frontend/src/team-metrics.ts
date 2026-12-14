export type Call = {
  at: string;
  model: string;
  agent: string;
  modelId: string | null;
  agentId: string | null;
  success: boolean;
  failure: boolean;
  fallback: boolean;
  tokens: number | null;
  input: number | null;
  cached: number | null;
  cost: number;
  savings: number | null;
  providerStatus: number | null;
  source: string;
  undisclosed: boolean;
  ms: number | null;
  ttft: number | null;
  duration: number | null;
  status: string;
  run: string;
  project: string | null;
};

const offset = 8 * 3600000,
  day = 86400000;
export const dayNumber = (time: number) => Math.floor((time + offset) / day);
export const slot = (time: number) => Math.floor(((time + offset) % day) / (4 * 3600000));
export const weekday = (date: number) => (date + 3) % 7;
export const dateLabel = (date: number) => new Date(date * day).toISOString().slice(5, 10);
export const percent = (n: number, d: number) => (d ? ((100 * n) / d).toFixed(1) + "%" : "—");

export function percentile(values: number[], fraction: number) {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const index = (values.length - 1) * fraction,
    first = Math.floor(index);
  return Math.round(ordered[first] + (ordered[Math.ceil(index)] - ordered[first]) * (index - first));
}

export function metrics(calls: Call[]) {
  const runs = new Map<string, Call>(),
    waits: number[] = [];
  let tokens = 0,
    hits = 0,
    inputRequests = 0,
    cached = 0,
    input = 0,
    cost = 0,
    savings: number | null = null,
    successes = 0;
  for (const c of calls) {
    tokens += c.tokens ?? 0;
    if (c.input && c.input > 0) {
      inputRequests++;
      input += c.input;
      cached += c.cached ?? 0;
      if (c.cached) hits++;
    }
    if (c.success) successes++;
    cost += c.cost;
    if (c.savings != null) savings = (savings ?? 0) + c.savings;
    if (c.ttft != null) waits.push(c.ttft);
    if (c.duration != null) runs.set(c.run, c);
  }
  const ended = [...runs.values()];
  return {
    tokens,
    cost: cost / 1e6,
    savings: savings == null ? null : savings / 1e6,
    requests: calls.length,
    hitRate: percent(hits, inputRequests),
    reuseRate: percent(cached, input),
    success: percent(ended.filter((c) => c.status === "completed").length, ended.length),
    reliability: percent(successes, calls.length),
    p50: percentile(waits, 0.5),
    p95: percentile(waits, 0.95),
    duration: ended.length ? Math.round(ended.reduce((sum, c) => sum + c.duration!, 0) / ended.length) : null,
  };
}

export function heatmap(calls: Call[], days: number, now: number) {
  const cells = Array.from({ length: 42 }, () => ({
    inRange: false,
    requests: 0,
    tokens: 0,
    calls: [] as Call[],
  }));
  const end = dayNumber(now);
  for (let i = 0; i < days; i++) {
    for (let hour = 0; hour < 6; hour++) {
      if (i || hour <= slot(now)) cells[weekday(end - i) * 6 + hour].inRange = true;
    }
  }
  for (const call of calls) {
    const t = Date.parse(call.at),
      date = dayNumber(t);
    if (date <= end - days || t > now) continue;
    const cell = cells[weekday(date) * 6 + slot(t)];
    cell.requests++;
    cell.tokens += call.tokens ?? 0;
    cell.calls.push(call);
  }
  return cells;
}

export type Signal = {
  run: string;
  agent: string | null;
  at: string;
  kind: "hit" | "miss" | "reviewed" | "signed" | "blocked";
  total: number;
};

// Match review versions to their producing step. Search and egress events
// belong to the run and can happen before its first billable request.
export function qualityMetrics(signals: Signal[], calls: Call[], days: number, now: number, filtered: boolean) {
  const runs = new Set(calls.map((c) => c.run));
  const steps = new Set(calls.map((c) => c.run + "/" + c.agentId));
  const count = { hit: 0, miss: 0, reviewed: 0, signed: 0, blocked: 0 };
  for (const s of signals) {
    const t = Date.parse(s.at);
    if (t > now || dayNumber(t) <= dayNumber(now) - days) continue;
    if (filtered && !(s.agent ? steps.has(s.run + "/" + s.agent) : runs.has(s.run))) continue;
    count[s.kind] += s.total;
  }
  const reviewed = count.reviewed + count.signed,
    searches = count.hit + count.miss;
  return {
    reviewed,
    signed: count.signed,
    acceptance: percent(count.signed, reviewed),
    searches,
    hits: count.hit,
    hitRate: percent(count.hit, searches),
    blocked: count.blocked,
  };
}
