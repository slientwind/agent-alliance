import { useRef, useState, type FormEvent } from "react";
import { api } from "./client";
import type { SpaceOption } from "./eval-preflight";

export function KnowledgeNote({ space, added }: { space: SpaceOption; added: (title: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<{ body: string; key: string } | null>(null);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [notice, notify] = useState("");
  const [title, name] = useState("");
  const [body, write] = useState("");
  const label = space.kind === "personal" ? "补充个人知识资料" : "补充团队知识资料";
  async function readFile(file: File) {
    fail("");
    wait(true);
    try {
      if (!/\.(txt|md)$/i.test(file.name) || file.size > 100 * 1024)
        throw new Error("请选择不超过 100 KB 的 TXT 或 Markdown 文件。");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (!text.trim() || text.includes("\0")) throw new Error("文件没有有效正文，请检查内容。");
      if (!title.trim()) name(file.name.replace(/\.[^.]+$/, "").slice(0, 60));
      write(text);
    } catch (e) {
      fail(e instanceof TypeError ? "请使用 UTF-8 编码保存文本文件。" : (e as Error).message);
    } finally {
      wait(false);
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    fail("");
    const data = { title: title.trim(), body: body.trim() };
    if (!data.title || !data.body) return fail("请填写资料名称和摘要说明。");
    if (new TextEncoder().encode(data.body).length > 100 * 1024) return fail("正文不能超过 100 KB。");
    const serialized = JSON.stringify(data);
    if (pending.current?.body !== serialized) pending.current = { body: serialized, key: crypto.randomUUID() };
    wait(true);
    try {
      await api("spaces/" + space.id + "/knowledge/documents", "POST", data, {
        "Idempotency-Key": pending.current.key,
      });
      pending.current = null;
      name("");
      write("");
      dialog.current?.close();
      notify("《" + data.title + "》已入库");
      added(data.title);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          notify("");
          fail("");
          dialog.current?.showModal();
        }}
      >
        补充资料
      </button>
      {notice && <p role="status">{notice}</p>}
      <dialog
        className="knowledge-note"
        aria-label={label}
        ref={dialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form onSubmit={submit}>
          <h2>{label}</h2>
          <small>{space.kind === "personal" ? "仅你可见" : "将向当前团队共享，请核对适用范围和敏感内容。"}</small>
          <label>
            资料名称
            <input required maxLength={60} value={title} onChange={(e) => name(e.target.value)} disabled={busy} />
          </label>
          <label>
            从文本文件填入正文（可选）
            <input
              type="file"
              accept=".txt,.md"
              disabled={busy || !!body}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void readFile(file);
              }}
            />
          </label>
          <small>UTF-8 编码，最大 100 KB。清空正文后可重新选取文件。</small>
          <label>
            摘要说明或正文
            <textarea required rows={6} value={body} onChange={(e) => write(e.target.value)} disabled={busy} />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="row">
            <button className="primary" disabled={busy}>
              入库并开启检索
            </button>
            <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
              取消
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
