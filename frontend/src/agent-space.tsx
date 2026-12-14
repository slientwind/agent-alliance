import { lazy, Suspense, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { builtins } from "./plan-assets";
import { workspacePages } from "./workspace-routes";

const TeamCatalog = lazy(() => import("./team-catalog").then(({ TeamCatalog }) => ({ default: TeamCatalog })));
const TeamAgents = lazy(() => import("./team-agent").then(({ TeamAgents }) => ({ default: TeamAgents })));
const EcosystemMarket = lazy(() => import("./ecosystem-market").then(({ EcosystemMarket }) => ({ default: EcosystemMarket })));

export function AgentSpace({ directory, page, team, reviewSpace, refresh }: { reviewSpace?: string; refresh?: () => Promise<void>; team?: boolean; directory?: ReactNode; page: "library" | "skills" | "tools" }) {
  const [params] = useSearchParams();
  const view = params.get("view") || "available";
  const kind = page === "library" ? "agent" : page === "skills" ? "skill" : "mcp";
  const base = workspacePages[page].path;
  return <>
    <nav className="row agent-space-navigation" aria-label="目录导航">
      <Link to={base} aria-current={view === "available" ? "page" : undefined}>团队可用</Link>
      <Link to={`${base}?view=ecosystem`} aria-current={view === "ecosystem" ? "page" : undefined}>在线发现</Link>
      <Link to={`${base}?view=records`} aria-current={view === "records" ? "page" : undefined}>准入记录</Link>
      {page === "library" && <>
      <Link to={workspacePages.studio.path}>创作 Agent</Link>
      <Link to={workspacePages.externalConnect.path}>开发接入</Link></>}
    </nav>
    <Suspense fallback={<p role="status">正在加载能力目录…</p>}>
      {reviewSpace && refresh && view === "records" && <TeamAgents key={reviewSpace} space={reviewSpace} refresh={refresh} />}
      {view === "available" && directory}
      {team && view === "available" && page !== "library" && <section className="wb-builtins" aria-label="内置只读能力">
        <h2>内置只读能力</h2>
        <p>在团队协作草案中打开「微调分工」，或发送「挂载{page === "tools" ? "报价单解析" : "到厂价核算"}」。仅使用本次任务的目标和已授权资料。</p>
        <ul>{builtins.filter(a => a.kind === (page === "tools" ? "工具" : "Skill")).map(a =>
          <li key={a.id}><strong>{a.name}</strong> <small>v1</small><p>{a.detail}</p></li>)}</ul>
      </section>}
      {reviewSpace && <TeamCatalog key={[reviewSpace, kind, view].join("/")} space={reviewSpace} kind={kind} view={view} />}
      {reviewSpace && view === "ecosystem"
        ? <details><summary>企业目录及个人加载设置</summary><EcosystemMarket key={kind} kind={kind} view={view} /></details>
        : <EcosystemMarket key={kind} kind={kind} view={view} />}
    </Suspense>
  </>;
}
