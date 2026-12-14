import { Bot, FileText, Inbox, ListTodo, Moon, Plus, Search, Shield, Sun, X, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { api, type Agent, type Summary } from "./client";
import type { Theme } from "./theme";
import type { WorkspacePage } from "./workspace-routes";

export function workspaceShortcut(event: Pick<globalThis.KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey" | "repeat" | "isComposing" | "defaultPrevented">) {
  if ((!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey || event.repeat || event.isComposing || event.defaultPrevented) return;
  switch (event.key.toLowerCase()) {
    case "k": return "search";
    case "n": return "new";
    case "\\": return "rail";
  }
}

type Command = { agent?: Agent; id: string; label: string; category: string; Icon: LucideIcon; run: () => void };

export function matchingCommands<T extends Pick<Command, "label" | "category">>(commands: T[], query: string) {
  const words = query.normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);
  return commands.filter(({ label, category }) => {
    const searchText = (label + " " + category).normalize("NFKC").toLowerCase();
    return words.every(word => searchText.includes(word));
  }).slice(0, 20);
}

export function WorkspaceCommands({
  open, setOpen, onNew, toggleCollapse, openPage, openProject, openAgent,
  projects, agents, theme, toggleTheme, admin, space, commons, knowledge,
}: {
  space?: string; commons?: string; knowledge: (query: string) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
  onNew: () => void;
  toggleCollapse: () => void;
  openPage: (page: WorkspacePage) => void;
  openProject: (id: string) => void;
  openAgent: (agent: Agent) => void;
  projects: Summary[];
  agents: Agent[];
  theme: Theme;
  toggleTheme: () => void;
  admin: boolean;
}) {

  const handlers = useRef({ open, setOpen, onNew, toggleCollapse });
  handlers.current = { open, setOpen, onNew, toggleCollapse };
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      const shortcut = workspaceShortcut(event);
      const actions = handlers.current;
      if (!shortcut || document.querySelector("dialog[open]:not(.command-palette)")) return;
      event.preventDefault();
      if (shortcut === "search") actions.setOpen(!actions.open);
      if (shortcut === "rail") actions.toggleCollapse();
      if (shortcut === "new") {
        actions.setOpen(false);
        actions.onNew();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  if (!open) return null;

  const commands: Command[] = [
    { id: "new", label: "新对话", category: "工作区", Icon: Plus, run: onNew },
    { id: "agents", label: "Agent 目录", category: "工作区", Icon: Bot, run: () => openPage("library") },
    { id: "automations", label: "后台与定时", category: "工作区", Icon: ListTodo, run: () => openPage("services") },
    { id: "inbox", label: "我的待办", category: "工作区", Icon: Inbox, run: () => openPage("history") },
    { id: "theme", label: theme === "dark" ? "切换浅色主题" : "切换深色主题", category: "外观", Icon: theme === "dark" ? Sun : Moon, run: toggleTheme },
  ];
  if (admin) commands.push({ id: "admin", label: "企业管理", category: "工作区", Icon: Shield, run: () => openPage("admin") });
  for (const project of projects) commands.push({
    id: "project-" + project.id, label: project.title,
    category: "历史对话", Icon: FileText, run: () => openProject(project.id),
  });
  for (const agent of agents) commands.push({
    agent, id: "agent-" + agent.id, label: agent.publishedName || agent.name,
    category: "Agent", Icon: Bot, run: () => openAgent(agent),
  });
  return <CommandPalette key={space} spaces={[space, commons].filter((id): id is string => !!id)}
    knowledge={knowledge} commands={commands} close={() => setOpen(false)} />;
}

function CommandPalette({ commands, close, spaces, knowledge }: {
  commands: Command[]; close: () => void; spaces: string[]; knowledge: (title: string) => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [detail, showDetail] = useState("");
  const agentChoice = detail ? commands.find(c => c.id === detail) : undefined;
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(0);
  const [documents, setDocuments] = useState<{ id: string; title: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const scope = spaces.join(",");
  useEffect(() => {
    setDocuments([]);
    setFailed(false);
    if (!query.trim() || !scope) return;
    let active = true;
    const timer = setTimeout(async () => {
      const responses = await Promise.allSettled(scope.split(",").map(id =>
        api<{ documents: { id: string; title: string }[] }>(`spaces/${id}/knowledge/documents?q=${encodeURIComponent(query.trim())}&status=active`)));
      if (active) {
        setDocuments(responses.flatMap(r => r.status === "fulfilled" ? r.value.documents ?? [] : []));
        setFailed(responses.some(r => r.status === "rejected"));
      }
    }, 180);
    return () => { active = false; clearTimeout(timer); };
  }, [scope, query]);
  const matches = matchingCommands(commands, query);
  const results = !query.trim() ? matches : [
    ...matchingCommands(commands.filter(c => c.category === "历史对话"), query).slice(0, 6),
    ...matchingCommands(commands.filter(c => c.category === "Agent"), query).slice(0, 6),
    ...documents.slice(0, 6).map(doc => ({ id: "doc-" + doc.id, label: doc.title, category: "知识资料", Icon: FileText, run: () => knowledge(doc.title) })),
    ...matches.filter(c => !["历史对话", "Agent"].includes(c.category)),
  ].slice(0, 20);
  const selected = Math.min(selection, results.length - 1);
  useLayoutEffect(() => {
    const dialog = modal.current;
    dialog?.showModal();
    input.current?.focus();
    return () => dialog?.close();
  }, []);
  useEffect(() => {
    list.current?.children[selected]?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function run(command: Command) {
    if (command.agent) {
      showDetail(command.id);
      requestAnimationFrame(() => modal.current?.querySelector<HTMLButtonElement>("[data-back]")?.focus());
      return;
    }
    close();
    command.run();
  }
  function onKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === "Enter") {
      event.preventDefault();
      run(results[selected]);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      setSelection((selected + step + results.length) % results.length);
    }
  }
  return (
    <dialog ref={modal} className="command-palette" aria-label="搜索和快捷操作" onCancel={event => { event.preventDefault(); close(); }}>
      {agentChoice?.agent ? <section className="command-agent" aria-label="Agent 详情">
        <button type="button" data-back onClick={() => {
          showDetail("");
          requestAnimationFrame(() => input.current?.focus());
        }}>返回搜索</button>
        <h2>{agentChoice.label} · v{agentChoice.agent.published}</h2>
        <p>{agentChoice.agent.publishedInstructions || "当前空间可用的已发布 Agent"}</p>
        <button type="button" className="primary" onClick={() => { close(); agentChoice.run(); }}>用于新对话</button>
        <button type="button" onClick={close}>关闭详情</button>
      </section> : <>
      <div className="command-search-row">
        <Search aria-hidden="true" />
        <input ref={input} role="combobox" aria-label="搜索对话、Agent 和操作" aria-expanded={results.length > 0}
          aria-controls="workspace-command-results" aria-activedescendant={results[selected] ? "command-" + results[selected].id : undefined}
          aria-autocomplete="list" placeholder="搜索对话、Agent、知识资料和操作" value={query}
          onChange={event => { setQuery(event.target.value); setSelection(0); }} onKeyDown={onKey} />
        <button className="rail-icon" type="button" aria-label="关闭搜索" onClick={close}><X /></button>
      </div>
      <ul ref={list} className="command-results" id="workspace-command-results" role="listbox" aria-label="搜索结果">
        {results.map((command, index) => (
          <li key={command.id} role="presentation">
            <button type="button" tabIndex={-1} id={"command-" + command.id} role="option" aria-selected={index === selected}
              onMouseEnter={() => setSelection(index)} onClick={() => run(command)}>
              <command.Icon aria-hidden="true" /><span>{command.label}</span><small>{command.category}</small>
            </button>
          </li>
        ))}
      </ul>
      {failed && <p role="status">部分知识资料暂时无法检索</p>}
      {results.length === 0 && <p className="command-empty" role="status">没有找到匹配的结果。</p>}
      </>}
    </dialog>
  );
}
