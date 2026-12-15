import { Link, useLocation } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import {
  BookOpenText,
  Bot,
  Inbox,
  Users,
  Layers,
  ListTodo,
  Moon,
  Search,
  Shield,
  Sun,
  UserRound,
  Menu,
  X,
  House,
  Wrench,
  NotebookTabs,
  SlidersHorizontal,
  PanelLeft,
} from "lucide-react";
import type { SpaceOption } from "./eval-preflight";
import type { Theme } from "./theme";
import type { WorkspacePage } from "./workspace-routes";
import mark from "./assets/mark.svg";

type Props = {
  budget?: {space:string;text:string};
  collapsed: boolean;
  toggleCollapse: () => void;
  onNew: () => void;
  onSearch: () => void;
  openPage: (page: WorkspacePage) => void;
  page: WorkspacePage | "";
  current: string;
  userName: string;
  admin: boolean;
  theme: Theme;
  toggleTheme: () => void;
  spaces: SpaceOption[];
  space: string;
  selectSpace: (id: string) => void;
  spaceBusy: boolean;
  count: number;
  title: string;
};

export function WorkspaceSidebar(props: Props) {
  const {
    collapsed,
    toggleCollapse,
    onNew,
    onSearch,
    openPage,
    page,
    current,
    userName,
    admin,
    theme,
    toggleTheme,
    spaces,
    space,
    selectSpace,
    spaceBusy,
    count,
    title,
  } = props;
  const route = useLocation();
  const active = spaces.find((item) => item.id === space);
  const team = active?.kind === "team";
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width:700px)").matches);
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();
  const toggle = () =>
    window.matchMedia("(max-width:700px)").matches ? drawer.current?.showModal() : toggleCollapse();
  useEffect(() => {
    const width = window.matchMedia("(max-width:700px)");
    const resize = () => {
      close();
      setMobile(width.matches);
    };
    width.addEventListener("change", resize);
    return () => width.removeEventListener("change", resize);
  }, []);
  const themeLabel = theme === "dark" ? "切换浅色主题" : "切换深色主题";
  const groups = [
    [
      "工作空间",
      [
        ["", team ? "团队工作台" : "个人工作台", House],
        ["tasks", "协作对话", Users],
        ["history", "我的待办", Inbox],
      ],
    ],
    [
      team ? "团队资源" : "可用资源",
      [
        ["library", "Agent 目录", Bot],
        ["tools", "工具目录", Wrench],
        ["skills", "Skill 目录", NotebookTabs],
        ["knowledge", "知识与资料", BookOpenText],
      ],
    ],
    [
      "空间设置",
      [
        ["team", "团队管理", SlidersHorizontal],
        ["services", "后台与定时", ListTodo],
        ["admin", "企业管理", Shield],
      ],
    ],
  ] as const;
  const rail = (
    <aside id="workspace-rail" className="workspace-rail" aria-label="工作区导航">
      <div className="rail-brand">
        <img alt="" width="28" src={mark} />
        <strong className="rail-label">Agent Alliance</strong>
        <button type="button" className="rail-icon wb-mobile" onClick={close} aria-label="关闭导航">
          <X />
        </button>
      </div>
      {spaces.length > 0 && (
        <div className="rail-space">
          <label>
            <Layers size={17} aria-hidden="true" />
            <select
              aria-label="当前空间"
              value={space}
              disabled={spaceBusy}
              onChange={(event) => {
                selectSpace(event.target.value);
                close();
              }}
            >
              {spaces.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.kind === "personal" ? "个人空间" : item.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <nav aria-label="工作区" className="rail-navigation">
        {groups.map(([group, entries]) => (
          <div key={group}>
            <small className="rail-label">{group}</small>
            {entries.map(([id, text, Icon]) =>
              (id === "admin" && !admin) || (id === "team" && !team) ? null : (
                <button
                  key={id}
                  type="button"
                  className="rail-entry"
                  aria-current={
                    (id === "tasks" && !page && current) || (page === id && (id || !current)) ? "page" : undefined
                  }
                  title={text}
                  aria-label={text}
                  onClick={() => {
                    close();
                    if (id) openPage(id);
                    else onNew();
                  }}
                >
                  <Icon />
                  <span className="rail-label">{text}</span>
                  {id === "history" && count > 0 && <small className="rail-label">{count}</small>}
                </button>
              ),
            )}
          </div>
        ))}
      </nav>
      {team && page === "team" && props.budget?.space === active.id && (
        <Link className="rail-budget rail-label" to={{pathname:"/team/models",search:route.search}} onClick={close}>
          本月 Token 预算
          <small>{props.budget.text}</small>
        </Link>
      )}
      <div className="rail-footer">
        <button
          type="button"
          className="rail-entry"
          title="我的工作区"
          aria-label="我的工作区"
          onClick={() => {
            close();
            openPage("account");
          }}
        >
          <UserRound />
          <span className="rail-label">{userName}</span>
        </button>
      </div>
    </aside>
  );
  return (
    <>
      {!mobile ? (
        <div className="wb-desktop">{rail}</div>
      ) : (
        <dialog ref={drawer} className="wb-drawer" aria-label="工作区菜单">
          {rail}
        </dialog>
      )}
      <div className="wb-top">
        <a
          className="wb-skip"
          href="#main-work"
          onClick={(event) => {
            event.preventDefault();
            document.getElementById("main-work")?.focus();
          }}
        >
          跳至工作区
        </a>
        <button type="button" className="rail-icon wb-mobile" aria-label="打开导航" onClick={toggle}>
          <Menu />
        </button>
        <button
          type="button"
          className="rail-icon wb-desktop"
          aria-label={collapsed ? "展开侧栏" : "折叠侧栏"}
          aria-controls="workspace-rail"
          aria-expanded={!collapsed}
          onClick={toggle}
        >
          <PanelLeft />
        </button>
        <span>{team ? active.name : "个人空间"}</span>
        <b>{title}</b>
        <button
          type="button"
          className="wb-search"
          onClick={onSearch}
          aria-label="搜索对话和操作"
          aria-keyshortcuts="Meta+K Control+K"
        >
          <Search />
          <span>搜索工作区　⌘ K</span>
        </button>
        <button type="button" onClick={() => openPage("history")} aria-label={`待办 ${count} 项`}>
          <Inbox />
          {count}
        </button>
        <button type="button" aria-label={themeLabel} title={themeLabel} onClick={toggleTheme}>
          {theme === "dark" ? <Sun /> : <Moon />}
        </button>
      </div>
    </>
  );
}
