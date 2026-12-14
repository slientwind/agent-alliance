// Exercise the shipped React components at both breakpoints. The PostgreSQL
// tests cover the matching API, membership checks and worker transitions.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const fixtureEntry = {
  name: "coordination-board-fixture",
  resolveId(id) {
    if (id === "/board-test.js") return "\0board-test";
  },
  load(id) {
    if (id !== "\0board-test") return;
    return `
      import React from "react";
      import {MemoryRouter} from "react-router-dom";
      import {createRoot} from "react-dom/client";
      import {CollaborationBoard} from "/src/coordination-board.tsx";
      import "/src/workspace.css";
      import "/src/workbench.css";
      const root=createRoot(document.querySelector("main"));
      async function render(){
        const {project,user}=await window.fixture();
        root.render(React.createElement(MemoryRouter,null, React.createElement(CollaborationBoard,{project,user,sources:[],openArtifact(){},mayReviewArtifact:()=>false,mayDeliver:false,showPeople(){},refresh:render})));
      }
      window.roleChanged=render;
      render();
    `;
  },
};
const server = await createServer({
  root: fileURLToPath(new URL("../", import.meta.url)),
  plugins: [fixtureEntry],
  server: { host: "127.0.0.1", port: 0, strictPort: false },
  logLevel: "error",
});
await server.listen();
let browser;
try {
  browser = await chromium.launch();
  const origin = server.resolvedUrls.local[0];
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const owner = { id: "owner", name: "采购", enabled: true, role: "owner" };
    const helper = {
      id: "helper",
      name: "品控",
      enabled: true,
      role: "contributor",
    };
    const node = (name, dependsOn) => ({
      name,
      revision: 1,
      operation: "text",
      dependsOn,
    });
    const project = {
      id: "task",
      planVersion: 1,
      revision: 7,
      stage: "running",
      reviewer: owner.id,
      owner: owner.id,
      participants: [owner, helper],
      artifacts: [],
      messages: [],
      deliveries: [],
      stepQuestions: [],
      run: {
        id: "run",
        status: "running",
        planVersion: 1,
        parallelism: 2,
        attempts: [{ step: 2, status: "completed", attempt: 1 }],
        receiptRequests: [
          {
            step: 1,
            reason: "缺供应商回函",
            canSubmit: true,
            receiptRevision: 1,
          },
        ],
      },
      plan: {
        sources: [],
        nodes: [
          node("报价助手", []),
          node("交期助手", []),
          node("汇总助手", [1, 2]),
        ],
      },
    };
    let user = owner;
    await page.route("**/api/projects/task/steps/**", (route) => {
      const data = route.request().postDataJSON(),
        key = route.request().headers()["idempotency-key"];
      if (route.request().url().endsWith("/ask")) {
        assert.equal(data.step, 1);
        assert.equal(data.assignee, helper.id);
        project.stepQuestions = [
          {
            id: key,
            step: 1,
            planVersion: 1,
            asker: owner.name,
            name: helper.name,
            assignee: helper.id,
            question: data.question,
            asked: new Date().toISOString(),
          },
        ];
      } else {
        assert.ok(
          route
            .request()
            .url()
            .endsWith("/answer/" + project.stepQuestions[0].id),
        );
        project.stepQuestions[0].answer = data.answer;
        project.stepQuestions[0].answeredBy = user.name;
      }
      project.revision++;
      return route.fulfill({ json: { id: key } });
    });
    await page.exposeFunction("fixture", () => ({ project, user }));
    await page.route(origin, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: '<meta name="viewport" content="width=device-width,initial-scale=1"><main></main><script type="module" src="/board-test.js"></script>',
      }),
    );
    await page.goto(origin);
    const board = page.getByRole("region", { name: "任务协作看板" });
    const detail = board.getByRole("region", { name: "步骤详情" });
    await board.locator('[data-state="waiting"]').filter({hasText:"报价助手"}).waitFor();
    await board.locator('[data-state="done"]').first().waitFor();
    await board.getByRole("button", { name: /报价助手/ }).click();
    await detail.getByText("缺供应商回函", { exact: false }).waitFor();
    await board.getByLabel("关闭步骤").click();
    await board.getByRole("button", { name: /汇总助手/ }).click();
    await detail.getByText(/等待第 1 步的结果/).waitFor();
    await board.getByLabel("关闭步骤").click();
    await board.getByRole("button", { name: /报价助手/ }).click();
    await board.getByText("就这一步请同事答复", { exact: true }).click();
    await board.getByLabel("步骤问题").fill("报价是否含运费？");
    await board.getByRole("button", { name: "发到同事待办" }).click();
    await board.getByText("已发到同事的待办。", { exact: true }).waitFor();
    user = helper;
    await page.evaluate(() => window.roleChanged());
    await board.getByLabel("关闭步骤").click();
    await board.getByText(/待品控答复 · 报价是否含运费/).click();
    await board.getByLabel("答复内容").fill("运费另计");
    await board.getByRole("button", { name: "提交答复" }).click();
    await board.getByText(/已答复 · 报价是否含运费/).waitFor();
    await board.getByRole("button", { name: /报价助手/ }).click();
    await detail.getByRole("button", { name: "去补交原件" }).waitFor();
    assert.equal(
      await board.getByText("调整步骤分工", { exact: true }).count(),
      0,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
      false,
    );
    assert.deepEqual(errors, []);
    // Follow a Feishu-style link after the item has already left the inbox.
    // Mount the full app, where the task router owns scrolling and disclosure.
    const full = await browser.newPage({ viewport: { width, height: 860 } });
    full.on("pageerror", (error) => errors.push(error.message));
    const projectID = "27e71369-363a-4fea-a873-902610640ab0";
    const question = project.stepQuestions[0];
    const shared = {
      ...project,
      id: projectID,
      title: "采购报价核对",
      plan: null,
      run: null,
      spaceKind: "team",
      team: "team",
      handoffs: [],
      sharedAgents: [],
      distributionCases: [],
      budget: { warning: false, pending: 0 },
      costSummary: {},
      suggestion: null,
      messages: [],
      stepQuestions: [question],
      collaboration: true,
    };
    await full.route("**/api/**", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/events") || path.endsWith("/session-events"))
        return route.fulfill({
          contentType: "text/event-stream",
          body: ": ready\n\n",
        });
      const data = {
        "/api/instance": { initialized: true, name: "示例企业" },
        "/api/me": { ...helper, role: "member" },
        "/api/general-tiers": ["default"],
        "/api/projects": [shared],
        ["/api/projects/" + projectID]: shared,
        "/api/projects/review-inbox": [],
        "/api/teams": [
          { id: "team", name: "采购", joined: true, default: true },
        ],
      };
      return route.fulfill({ json: data[path] ?? [] });
    });
    await full.goto(
      origin + "chat/" + projectID + "?task=question-" + question.id,
    );
    await full.getByText("运费另计", { exact: false }).waitFor();
    assert.equal(
      await full
        .locator("#question-" + question.id)
        .evaluate((node) => node.open),
      true,
    );
    assert.deepEqual(errors, []);
    await full.close();
    await page.close();
  }
  console.log("Coordination board verified at 390px and 1440px.");
} finally {
  await browser?.close();
  await server.close();
}
