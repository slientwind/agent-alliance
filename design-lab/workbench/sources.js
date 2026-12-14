"use strict";
const sourceNames = {
  agents: "LangChain 官方仓库",
  tools: "MCP Registry · GitHub / Microsoft",
  skills: "Anthropic 官方 Skills 仓库",
};
async function sourceJSON(url) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    credentials: "omit",
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  return r.json();
}
async function scanSource(kind) {
  const github = "https://api.github.com/repos/";
  if (kind === "skills") {
    const { sha, tree } = await sourceJSON(
      github + "anthropics/skills/git/trees/main?recursive=1",
    );
    return tree
      .filter((f) => /^skills\/[\w-]+\/SKILL\.md$/.test(f.path))
      .map((f) => {
        const name = f.path.split("/")[1];
        return {
          id: "up-skills-" + name,
          name,
          kind,
          version: sha.slice(0, 8),
          source: sourceNames[kind],
          url:
            "https://github.com/anthropics/skills/tree/" +
            sha +
            "/skills/" +
            name,
          license: "见该 Skill 的独立许可",
          desc: "包含 SKILL.md 的官方技能目录",
          ref: sha,
        };
      });
  }
  if (kind === "agents") {
    const results = await sourceJSON(
      "https://api.github.com/search/repositories?q=org%3Alangchain-ai+topic%3Aagent+archived%3Afalse&per_page=5",
    );
    const names = new Set([
      "langchain-ai/local-deep-researcher",
      ...results.items
        .filter(
          (x) =>
            x.owner.login === "langchain-ai" &&
            !x.archived &&
            !x.fork &&
            x.license?.spdx_id &&
            x.license.spdx_id !== "NOASSERTION",
        )
        .map((x) => x.full_name),
    ]);
    return Promise.all(
      [...names].map(async (repo) => {
        const [meta, commit] = await Promise.all([
          sourceJSON(github + repo),
          sourceJSON(github + repo + "/commits/HEAD"),
        ]);
        if (meta.archived || meta.owner.login !== "langchain-ai")
          throw Error("来源状态变更");
        return {
          id: "up-agents-" + meta.name,
          name: meta.name,
          kind,
          version: commit.sha.slice(0, 8),
          source: sourceNames.agents,
          url: meta.html_url + "/tree/" + commit.sha,
          license: meta.license?.spdx_id || "待核对",
          ref: commit.sha,
          desc: meta.description || "官方 Agent 项目",
        };
      }),
    );
  }
  const issuers = ["github", "microsoft"];
  const groups = await Promise.all(
    issuers.map(async (issuer) => {
      const prefix = "io.github." + issuer + "/";
      const response = await sourceJSON(
        "https://registry.modelcontextprotocol.io/v0.1/servers?search=" +
          encodeURIComponent(prefix) +
          "&version=latest&limit=12",
      );
      const records = response.servers
        .map((x) => x.server)
        .filter(
          (s) =>
            s.name?.startsWith(prefix) &&
            s.repository?.url
              ?.toLowerCase()
              .startsWith("https://github.com/" + issuer + "/"),
        );
      return Promise.all(
        records.map(async (s) => {
          const repo = new URL(s.repository.url).pathname
            .split("/")
            .filter(Boolean)
            .slice(0, 2)
            .join("/")
            .replace(/\.git$/, "");
          const meta = await sourceJSON(github + repo);
          if (meta.archived || meta.owner.login.toLowerCase() !== issuer)
            return null;
          return {
            id: "up-tools-" + issuer + "-" + meta.name,
            name: meta.name,
            kind,
            version: s.version,
            source: "MCP Registry · " + meta.owner.login,
            url: meta.html_url,
            license: meta.license?.spdx_id || "待核对",
            ref: s.name + "@" + s.version,
            desc: s.description || "已登记的团队工具",
          };
        }),
      );
    }),
  );
  return groups.flat().filter(Boolean);
}

const bundledSources = {
  skills: [
    {
      id: "up-skills-academy-guide",
      name: "academy-guide",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/academy-guide",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-algorithmic-art",
      name: "algorithmic-art",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/algorithmic-art",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-brand-guidelines",
      name: "brand-guidelines",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/brand-guidelines",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-canvas-design",
      name: "canvas-design",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/canvas-design",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-claude-api",
      name: "claude-api",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/claude-api",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-discernment-nudge",
      name: "discernment-nudge",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/discernment-nudge",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-doc-coauthoring",
      name: "doc-coauthoring",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/doc-coauthoring",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-docx",
      name: "docx",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/docx",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-frontend-design",
      name: "frontend-design",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/frontend-design",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-internal-comms",
      name: "internal-comms",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/internal-comms",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-mcp-builder",
      name: "mcp-builder",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/mcp-builder",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-pdf",
      name: "pdf",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/pdf",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-pptx",
      name: "pptx",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/pptx",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-skill-creator",
      name: "skill-creator",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/skill-creator",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-slack-gif-creator",
      name: "slack-gif-creator",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/slack-gif-creator",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-theme-factory",
      name: "theme-factory",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/theme-factory",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-web-artifacts-builder",
      name: "web-artifacts-builder",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/web-artifacts-builder",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-webapp-testing",
      name: "webapp-testing",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/webapp-testing",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
    {
      id: "up-skills-xlsx",
      name: "xlsx",
      kind: "skills",
      version: "6e83444f",
      source: "Anthropic 官方 Skills 仓库",
      url: "https://github.com/anthropics/skills/tree/6e83444ffacecd38b93d1be8381967de84a427f6/skills/xlsx",
      license: "见该 Skill 的独立许可",
      desc: "包含 SKILL.md 的官方技能目录",
      ref: "6e83444ffacecd38b93d1be8381967de84a427f6",
    },
  ],
  tools: [
    {
      id: "up-tools-github-github-mcp-server",
      name: "github-mcp-server",
      kind: "tools",
      version: "2.3.0",
      source: "MCP Registry · github",
      url: "https://github.com/github/github-mcp-server",
      license: "MIT",
      ref: "io.github.github/github-mcp-server@2.3.0",
      desc: "Connect AI assistants to GitHub - manage repos, issues, PRs, and workflows through natural language.",
    },
    {
      id: "up-tools-microsoft-EnterpriseMCP",
      name: "EnterpriseMCP",
      kind: "tools",
      version: "1.0.0",
      source: "MCP Registry · microsoft",
      url: "https://github.com/microsoft/EnterpriseMCP",
      license: "CC-BY-4.0",
      ref: "io.github.microsoft/EnterpriseMCP@1.0.0",
      desc: "Official Microsoft MCP Server to query Microsoft Entra data using natural language",
    },
    {
      id: "up-tools-microsoft-mcp-dotnet-samples",
      name: "mcp-dotnet-samples",
      kind: "tools",
      version: "1.0.2026113004",
      source: "MCP Registry · microsoft",
      url: "https://github.com/microsoft/mcp-dotnet-samples",
      license: "MIT",
      ref: "io.github.microsoft/awesome-copilot@1.0.2026113004",
      desc: "An MCP server that stores Copilot customizations from the Awesome Copilot repository",
    },
    {
      id: "up-tools-microsoft-playwright-mcp",
      name: "playwright-mcp",
      kind: "tools",
      version: "0.0.86",
      source: "MCP Registry · microsoft",
      url: "https://github.com/microsoft/playwright-mcp",
      license: "Apache-2.0",
      ref: "io.github.microsoft/playwright-mcp@0.0.86",
      desc: "Playwright Tools for MCP",
    },
  ],
  agents: [
    {
      id: "up-agents-local-deep-researcher",
      name: "local-deep-researcher",
      kind: "agents",
      version: "96555649",
      source: "LangChain 官方仓库",
      url: "https://github.com/langchain-ai/local-deep-researcher/tree/96555649619b9c482442f2cba043312bd7692507",
      license: "MIT",
      ref: "96555649619b9c482442f2cba043312bd7692507",
      desc: "Fully local web research and report writing assistant",
    },
    {
      id: "up-agents-open-swe",
      name: "open-swe",
      kind: "agents",
      version: "98141e29",
      source: "LangChain 官方仓库",
      url: "https://github.com/langchain-ai/open-swe/tree/98141e29bdde01a38b39b67f2989283d5096fe92",
      license: "MIT",
      ref: "98141e29bdde01a38b39b67f2989283d5096fe92",
      desc: "An Open-Source Asynchronous Coding Agent",
    },
    {
      id: "up-agents-design-agent",
      name: "design-agent",
      kind: "agents",
      version: "f51efdc9",
      source: "LangChain 官方仓库",
      url: "https://github.com/langchain-ai/design-agent/tree/f51efdc9fe41ad4141cf07b775f5ad4774c08049",
      license: "Apache-2.0",
      ref: "f51efdc9fe41ad4141cf07b775f5ad4774c08049",
      desc: "Open-source design agent: on-brand stills, decks, diagrams, charts and motion graphics from a chat thread, built on Deep Agents.",
    },
    {
      id: "up-agents-paid-media-agent",
      name: "paid-media-agent",
      kind: "agents",
      version: "a5992532",
      source: "LangChain 官方仓库",
      url: "https://github.com/langchain-ai/paid-media-agent/tree/a599253255cd9ddf9141f00c41a2493764f77004",
      license: "Apache-2.0",
      ref: "a599253255cd9ddf9141f00c41a2493764f77004",
      desc: "Open-source paid media agent for Google Ads, Meta Ads, Reddit, LinkedIn, X, and OpenAI Ads: analysis, reports, and reviewed changes, built on Deep Agents.",
    },
  ],
};
