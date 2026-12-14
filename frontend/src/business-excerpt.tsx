import { useRef, useState } from "react";
import { BookOpen } from "lucide-react";
import { api, type Artifact, type BusinessProvenance } from "./client";

type Table = { columns: { key: string; label: string }[]; rows: string[][]; truncated: boolean };

export function BusinessExcerpt({ artifact, item }: { artifact: Artifact; item: BusinessProvenance }) {
  const modal = useRef<HTMLDialogElement>(null);
  const sequence = useRef(0);
  const [table, setTable] = useState<Table>();
  const [error, setError] = useState("");
  const pin = item.excerpt;
  if (!pin) return null;

  async function show() {
    if (!pin) return;
    const current = ++sequence.current;
    setTable(undefined);
    setError("");
    modal.current?.showModal();
    try {
      const rows = await api<Table>(
        `answers/${artifact.id}/business-excerpts/${pin.turn}/${pin.position}?version=${artifact.version}`,
      );
      if (current === sequence.current) setTable(rows);
    } catch {
      if (current === sequence.current) setError("无法读取本次摘录。请核对本人授权和台账版本后重试。");
    }
  }
  return (
    <div className="business-excerpt">
      <div>
        语义视图 · {item.viewName}　OBO 身份 · {pin.actor}　行级只读 · L0
      </div>
      <button onClick={show} type="button">
        <BookOpen size={15} aria-hidden="true" />
        {item.viewName} · 查看台账摘录
      </button>
      <dialog
        ref={modal}
        aria-label="只读台账摘录"
        onClose={() => {
          sequence.current++;
          setTable(undefined);
        }}
        onKeyDown={(event) => event.stopPropagation()}
      >
        <h2>{item.viewName}</h2>
        <p>
          {pin.actor} · {item.access} · 本次答复取数时的记录
        </p>
        {error ? (
          <p role="alert">{error}</p>
        ) : !table ? (
          <p role="status">正在核对读取权限…</p>
        ) : !table.rows.length ? (
          <p>本次没有符合条件的记录。</p>
        ) : (
          <>
            <div className="excerpt-data" tabIndex={0}>
              <table>
                <thead>
                  <tr>
                    {table.columns.map((c) => (
                      <th scope="col" key={c.key}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((row, i) => (
                    <tr key={i}>
                      {row.map((v, j) => (
                        <td key={j}>{v}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {table.truncated && <p>仅显示前 {table.rows.length} 行，完整记录请到来源系统核对。</p>}
          </>
        )}
        <button type="button" onClick={() => modal.current?.close()}>
          关闭摘录
        </button>
      </dialog>
    </div>
  );
}
