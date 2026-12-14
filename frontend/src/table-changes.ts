// Only align unambiguous, rectangular Markdown tables. Always retain the source diff.
function table(body: string) {
  if (body.length > 128 * 1024 || body.includes("```") || body.includes("~~~")) return;
  const parts = body.split(/(?:\r?\n[\t ]*){2,}/).filter((s) => s.trim());
  const tables = parts.filter((p) => p.includes("|") && /\n[ \t]*\|[ \t]*:?-{3,}/.test(p));
  if (tables.length !== 1) return;
  const lines = tables[0].trim().split(/\r?\n/);
  if (
    lines.length < 3 ||
    lines.length > 202 ||
    lines.some((line) => !/^\s*\|.*\|\s*$/.test(line) || line.includes("\\|"))
  )
    return;
  const [columns, rule, ...rows] = lines.map((s) =>
    s
      .trim()
      .slice(1, -1)
      .split("|")
      .map((v) => v.trim()),
  );
  if (
    columns.length < 2 ||
    columns.length > 20 ||
    !unique(columns) ||
    !unique(rows.map((r) => r[0])) ||
    rule.some((r) => !/^:?-{3,}:?$/.test(r)) ||
    [rule, ...rows].some((r) => r.length !== columns.length)
  )
    return;
  return { columns, rows, paragraph: parts.indexOf(tables[0]) + 1 };
}

function unique(names: string[]) {
  return names.every(Boolean) && new Set(names).size === names.length;
}

export function tableChanges(before: string, after: string) {
  const old = table(before),
    next = table(after);
  if (!old || !next || old.columns[0] !== next.columns[0]) return;
  const byName = new Map(old.rows.map((row) => [row[0], row]));
  const retained = new Set(next.rows.map((row) => row[0]));
  const columns = [...next.columns, ...old.columns.filter((c) => !next.columns.includes(c))].map((name) => ({
    name,
    from: old.columns.indexOf(name),
    to: next.columns.indexOf(name),
  }));
  const rows = [...next.rows, ...old.rows.filter((row) => !retained.has(row[0]))].map((row) => {
    const previous = byName.get(row[0]);
    const removed = !retained.has(row[0]);
    const cells = columns.map(({ from, to }) => ({
      before: previous?.[from],
      after: removed ? undefined : row[to],
    }));
    return { key: row[0], removed, cells };
  });
  return {
    columns,
    rows,
    paragraph: next.paragraph,
    changed: rows.reduce((n, r) => n + r.cells.filter((c) => c.before !== c.after).length, 0),
  };
}
