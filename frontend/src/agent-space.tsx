import { lazy, Suspense, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { workspacePages } from "./workspace-routes";

const EcosystemMarket = lazy(() => import("./ecosystem-market").then(({ EcosystemMarket }) => ({ default: EcosystemMarket })));

export function AgentSpace({ directory, page }: { directory?: ReactNode; page: "library" | "skills" | "tools" }) {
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
      <Link to={workspacePages.externalConnect.path}>接入外部 Agent</Link></>}
    </nav>
    <Suspense fallback={<p role="status">正在加载能力目录…</p>}>
      {view === "available" && directory}
      <EcosystemMarket key={kind} kind={kind} view={view} />
    </Suspense>
  </>;
}
