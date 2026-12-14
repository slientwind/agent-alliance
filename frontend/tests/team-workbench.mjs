// Run against a disposable local instance initialized for acceptance.
import { chromium } from "playwright";
import assert from "node:assert/strict";

const baseURL = process.env.SMOKE_ORIGIN || "http://127.0.0.1:15173";
const password = process.env.WORKBENCH_TEST_PASSWORD;
assert.ok(password && ["127.0.0.1", "localhost"].includes(new URL(baseURL).hostname));
const browser = await chromium.launch();
const errors = [];
async function capture(page, name) {
  if (process.env.WORKBENCH_PREVIEWS) {
    await page.screenshot({
      path: process.env.WORKBENCH_PREVIEWS + "/" + name + ".jpg",
      quality: 88,
      animations: "disabled",
    });
  }
}
async function session(name, email, admin) {
  const ctx = await browser.newContext({ baseURL, colorScheme: "light" });
  let response = await ctx.request.post("/api/login", { data: { email, password } });
  if (admin && response.status() === 401) {
    const invite = await admin.request.post("/api/admin/invitations");
    assert.equal(invite.status(), 201);
    response = await ctx.request.post("/api/register", {
      data: { name, email, password, token: (await invite.json()).token },
    });
  }
  assert.ok(response.ok(), "测试登录失败 " + response.status());
  return ctx;
}
async function open(ctx, width = 1440) {
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  await page.setViewportSize({ width, height: 900 });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text().slice(0, 100));
  });
  return page;
}
try {
  const admin = await session("林岚", "lin@example.test");
  const helper = await session("许禾", "he@example.test", admin);
  const reviewer = await session("陈序", "chen@example.test", admin);
  const reader = await session("顾言", "gu@example.test", admin);
  const spaces = await (await admin.request.get("/api/spaces")).json();
  const team = spaces.find((s) => s.kind === "team");
  const base = "/api/spaces/" + team.id;
  const read = async (ctx) => {
    const result = await ctx.request.get(base + "/workbench");
    assert.equal(result.status(), 200);
    return result.json();
  };
  const before = await read(admin);
  const policy = {
    expected: before.revision,
    primary: before.primary || "",
    fallback: before.fallback || "",
    limit: before.limit,
  };
  assert.equal((await helper.request.put(base + "/routing", { data: policy })).status(), 403);
  assert.equal((await helper.request.get("/api/admin/members")).status(), 403);
  assert.equal(
    (
      await helper.request.get("/api/spaces/" + spaces.find((s) => s.kind === "personal").id + "/workbench")
    ).status(),
    404,
  );
  const member = await helper.request.get("/api/me");
  assert.equal(
    (
      await reader.request.put(base + "/roles/" + (await member.json()).id, {
        data: { role: "space_admin", previous: "member", reason: "拒绝越权" },
      })
    ).status(),
    403,
  );
  const result = await Promise.all([1, 2].map(() => admin.request.put(base + "/routing", { data: policy })));
  assert.deepEqual(result.map((r) => r.status()).sort(), [204, 409]);
  const page = await open(admin);
  await page.goto("/chat");
  await page.getByLabel("当前空间", { exact: true }).selectOption(team.id);
  await page.getByText("团队工作台", { exact: true }).first().waitFor();
  const toggle = page.getByRole("button", { name: "切换深色主题" });
  const sibling = await open(admin);
  await sibling.goto("/knowledge");
  await sibling.getByRole("tab", { name: "空间知识库" }).waitFor();
  await page.getByLabel("消息", { exact: true }).fill("保留草稿");
  await toggle.click();
  await sibling.locator('html[data-theme="dark"]').waitFor();
  assert.equal(await page.getByLabel("消息", { exact: true }).inputValue(), "保留草稿");
  await sibling.close();
  await page.getByRole("button", { name: /单步直出/ }).click();
  await page.getByRole("button", { name: "发送消息" }).click();
  await page.waitForURL(/\/chat\/.+/);
  const url = page.url();
  await page.getByRole("button", { name: "升级为多人协作分工" }).click();
  await page.getByRole("heading", { name: "分工方案草案" }).waitFor();
  assert.equal(page.url(), url);
  await page.reload();
  await page.getByRole("heading", { name: "分工方案草案" }).waitFor();
  assert.equal((await reader.request.get("/api/projects/" + url.split("/").at(-1))).status(), 404);
  await page.getByRole("button", { name: "团队工作台" }).click();
  await page.getByRole("button", { name: /多人协作/ }).click();
  await page.getByRole("button", { name: "添加同事" }).click();
  await page.getByLabel("成员 1 邮箱").fill("he@example.test");
  await page.getByRole("button", { name: "添加同事" }).click();
  await page.getByLabel("成员 2 邮箱").fill("chen@example.test");
  await page.getByLabel("成员 2 分工").selectOption("reviewer");
  await page.getByRole("button", { name: "发起协作任务" }).click();
  await page.waitForURL(/\/chat\/.+/);
  const task = "/api/projects/" + page.url().split("/").at(-1);
  assert.equal((await helper.request.get(task)).status(), 200);
  assert.equal((await reviewer.request.get(task)).status(), 200);
  assert.equal((await reader.request.get(task)).status(), 404);
  // Optional published text agents on the disposable team unlock the live DAG checks.
  if (process.env.WORKBENCH_TEST_DAG) {
    const state = async () => (await admin.request.get(task)).json();
    assert.equal((await state()).plan.nodes.length, 3);
    const message = async (text) => {
      const box = page.getByLabel("消息", { exact: true });
      await box.fill(text);
      await page.getByRole("button", { name: "发送消息" }).click();
      await page.waitForFunction(() => !document.querySelector('[aria-label="消息"]')?.value);
    };
    await message("改为依次接力");
    await page.getByRole("heading", { name: /分工方案草案.*依次接力/ }).waitFor();
    assert.deepEqual((await state()).plan.nodes[2].dependsOn, [2]);
    await message("改为分头汇总");
    await page.getByRole("heading", { name: /分工方案草案.*分头汇总/ }).waitFor();
    assert.deepEqual((await state()).plan.nodes[2].dependsOn, [1, 2]);
    const bar = page.locator(".conversation-bar");
    assert.ok(
      await bar.evaluate((e) =>
        Array.from(e.querySelectorAll("button")).every((b) => b.scrollHeight <= b.clientHeight + 1),
      ),
    );
    await capture(page, "plan-dark");
    await page.locator(".coord-map button").first().click();
    await page.waitForURL(/plan=3&step=1/);
    await page.reload();
    await page.locator("#coordination-step-detail").waitFor();
    await capture(page, "step-dark");
    await page.getByLabel("@同事提问").selectOption("许禾");
    assert.equal(await page.getByLabel("消息", { exact: true }).inputValue(), "@许禾 ");
    await message("@许禾 请核对含税报价");
    await page.locator(".coord-question").first().waitFor({ state: "attached" });
    const question = (await state()).stepQuestions[0];
    assert.equal(question.step, 1);
    const responder = await open(helper);
    await responder.goto("/chat");
    await responder.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    await responder
      .locator("button.wb-item")
      .filter({ hasText: /跟进步骤询问/ })
      .first()
      .click();
    await responder.locator("#question-" + question.id + " textarea").fill("已确认含税");
    await responder.getByRole("button", { name: "提交答复" }).click();
    await responder
      .getByText(/已确认含税/)
      .first()
      .waitFor();
    assert.equal((await state()).stepQuestions[0].answer, "已确认含税");
    await responder.close();
    if (process.env.WORKBENCH_TEST_WORKER) {
      const waitForState = async (test, label) => {
        for (let i = 0; i < 50; i++) {
          const result = await state();
          if (test(result)) return result;
          await page.waitForTimeout(400);
        }
        const stalled = await state();
        assert.fail(
          label + " " + stalled.stage + " " + stalled.run?.status + " " + stalled.artifacts.map((a) => a.version),
        );
      };
      await page.getByRole("button", { name: "关闭步骤" }).click();
      await page.locator("#authorize-plan input[type=checkbox]").check();
      await page.locator("#authorize-plan button.primary").click();
      const accepted = await waitForState((p) => p.stage === "review", "三步执行");
      assert.equal(accepted.artifacts.length, 3);
      const output = accepted.artifacts.find((a) => a.ordinal === 3);
      const revisionPath = task + "/artifacts/" + output.id + "/revision-request";
      const instruction = "请按含税到厂价排序并补充千件总价";
      const request = {
        data: { instruction, version: 1, authorizeOneCall: true },
        headers: { "Idempotency-Key": crypto.randomUUID() },
      };
      assert.equal(accepted.canReviewContent, false);
      for (const actor of [admin, helper]) {
        assert.equal((await actor.request.post(revisionPath, request)).status(), 403);
        assert.equal(
          (
            await actor.request.post(task + "/artifacts/" + output.id + "/review", {
              data: { expected_version: 1 },
            })
          ).status(),
          403,
        );
        const queue = await (await actor.request.get("/api/projects/review-inbox?project=" + accepted.id)).json();
        assert.equal(
          queue.some((item) => item.kind === "review"),
          false,
        );
        const denied = await open(actor);
        await denied.goto(page.url() + "?artifact=" + output.id);
        await denied.getByLabel("成果版本").waitFor();
        assert.equal(await denied.locator("[data-action=approve]").count(), 0);
        await denied.close();
      }
      const reviewPage = await open(reviewer);
      await reviewPage.goto("/chat");
      await reviewPage.getByLabel("当前空间", { exact: true }).selectOption(team.id);
      await reviewPage.locator("button.wb-item").filter({ hasText: output.name }).first().click();
      await reviewPage.waitForURL(new RegExp("task=review-" + output.id + "-1"));
      await reviewPage.getByLabel("成果版本").waitFor();
      await reviewPage
        .getByText(/将授权调用一次/)
        .first()
        .waitFor();
      const field = reviewPage.getByLabel("消息", { exact: true });
      await field.fill(instruction);
      const result = reviewPage.waitForResponse((r) => r.url().endsWith(revisionPath));
      await reviewPage.getByRole("button", { name: "发送消息" }).click();
      const revision = await result;
      assert.ok(revision.ok(), "修改请求 " + revision.status());
      request.headers["Idempotency-Key"] = revision.request().headers()["idempotency-key"];
      const replay = await reviewer.request.post(revisionPath, request);
      assert.equal(replay.status(), revision.status());
      assert.deepEqual(await replay.json(), await revision.json());
      const revised = await waitForState(
        (p) => p.artifacts.find((a) => a.id === output.id)?.version === 2,
        "局部返工",
      );
      assert.deepEqual(revised.artifacts.map((a) => a.version).sort(), [1, 1, 2]);
      request.headers["Idempotency-Key"] = crypto.randomUUID();
      assert.equal((await reviewer.request.post(revisionPath, request)).status(), 409);
      await reviewPage.waitForURL(new RegExp("artifact=" + output.id));
      console.log("checked real worker, revision v2, replay and stale version");
      await reviewPage.reload();
      const edition = reviewPage.getByLabel("成果版本");
      await edition.selectOption("1");
      await reviewPage.reload();
      await reviewPage
        .getByText(/历史版本只读/)
        .first()
        .waitFor();
      assert.equal(await reviewPage.locator(".artifact-canvas [data-action=approve]").count(), 0);
      assert.equal(await reviewPage.getByRole("button", { name: "审核此版本" }).count(), 0);
      await edition.selectOption("");
      await reviewPage.getByRole("button", { name: "关闭成果面板" }).click();
      const item = reviewPage
        .locator("article.card")
        .filter({ hasText: output.name })
        .filter({ has: reviewPage.locator("details.feedback [name=action]") })
        .first();
      await item.locator("details.feedback > summary").first().click();
      await item.getByLabel("处理方式").selectOption("resolve");
      await item.getByLabel("处理依据").fill("已复核千件总价");
      await item.getByRole("button", { name: "记录决定" }).click();
      await waitForState(
        (p) => p.artifacts.find((a) => a.id === output.id)?.feedback[0]?.state === "closed",
        "复核",
      );
      for (const artifact of revised.artifacts) {
        await reviewPage.getByRole("button", { name: "打开成果 " + artifact.name, exact: true }).click();
        await reviewPage.locator(".artifact-canvas [data-action=approve]").waitFor();
        await field.fill("核对无误，审核通过");
        await reviewPage.getByRole("button", { name: "发送消息" }).click();
        await waitForState((p) => p.artifacts.find((a) => a.id === artifact.id)?.approved, "审核");
        await reviewPage.getByRole("button", { name: "关闭成果面板" }).click();
      }
      assert.equal(await reviewPage.getByRole("form", { name: "最终交付清单" }).count(), 0);
      await reviewPage.close();
      const successor = await open(helper);
      const helperID = accepted.participants.find((person) => person.name === "许禾").id;
      for (const accept of [false, true]) {
        await page.reload();
        await page.locator("summary").filter({ hasText: "项目协作 ·" }).click();
        await page.getByText("转交最终确认权", { exact: true }).click();
        await page.getByLabel("接替人", { exact: true }).selectOption(helperID);
        await page.locator("form:has([aria-label=接替人]) input[name=reason]").fill("交接采购审签");
        await page.getByRole("button", { name: "提交接任提名" }).click();
        const offered = await waitForState((p) => p.handoffs.some((h) => h.state === "pending"), "发起交接");
        assert.equal(offered.reviewer, accepted.owner);
        await successor.goto(page.url());
        if (!accept) {
          await successor.getByLabel("交接处理说明").fill("本周休假");
          await successor.getByRole("button", { name: "谢绝提名" }).click();
          const declined = await waitForState((p) => !p.handoffs.some((h) => h.state === "pending"), "谢绝提名");
          assert.equal(declined.reviewer, accepted.owner);
        } else {
          await successor.getByRole("button", { name: "接受最终确认职责" }).click();
          await waitForState((p) => p.reviewer === helperID, "接任生效");
        }
      }
      await page.reload();
      await page.locator(".coord-map").waitFor();
      assert.equal(await page.getByRole("form", { name: "最终交付清单" }).count(), 0);
      await successor.getByRole("button", { name: "确认并固定以上版本" }).click();
      await waitForState((p) => p.stage === "delivered", "交付");
      await successor.close();
      console.log("checked handoff decline, acceptance and transfer of signing authority");
      await page.reload();
      const collection = crypto.randomUUID();
      const created = await admin.request.put(base + "/knowledge/collections/" + collection, {
        data: { provider: "manual", enabled: true, name: "采购归档 " + collection },
      });
      assert.equal(created.status(), 200);
      await page.getByText("查看已确认的交付清单", { exact: true }).click();
      await page.getByText("归档至空间知识库", { exact: true }).first().click();
      await page.getByLabel("已审核成果").selectOption(output.id);
      await page.getByRole("combobox", { name: "知识目录", exact: true }).selectOption(collection);
      await page.getByRole("button", { name: "确认归档" }).click();
      await page.getByText(/已将.*归档至 采购归档/).waitFor();
      await page.getByRole("button", { name: "确认归档" }).click();
      await page.getByText(/采购归档.*已归档/).waitFor();
      console.log("checked review, frozen delivery and idempotent knowledge archive");
      await message("把本次比价流程沉淀成团队 Agent");
      await page.waitForURL(/agents\/studio\/.+/);
      await page.getByRole("region", { name: "构建助手" }).waitFor();
      const repeat = await admin.request.post("/api/studio/from-run", { data: { run: accepted.run.id } });
      assert.equal(repeat.status(), 200);
      assert.equal((await repeat.json()).id, page.url().split("/").at(-1));
      console.log("checked reusable assistant draft");
    }
    console.log("checked plan versions, step deep link, cross-account reply");
  }
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: /搜索对话/ });
  await search.fill("包材");
  await page.getByRole("listbox", { name: "搜索结果" }).getByRole("option", { name: /包材/ }).first().waitFor();
  await search.press("Escape");
  const paths = [
    "/chat",
    "/tasks",
    "/inbox",
    "/agents",
    "/tools",
    "/skills",
    "/knowledge",
    "/team",
    "/team/usage",
    "/team/quality",
    "/team/models",
    "/team/members",
    "/account",
    "/admin",
  ];
  for (const width of [1440, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : width === 1024 ? 768 : 900 });
    for (const path of paths) {
      await page.goto(path);
      await page.locator(".wb-top").waitFor();
      await page
        .locator(
          path.startsWith("/team")
            ? ".team-board > :is(section,form)"
            : path === "/chat"
              ? ".wb-lower"
              : ".workspace-page-body",
        )
        .first()
        .waitFor();
      if (width === 390) {
        await page.getByRole("button", { name: "打开导航" }).click();
        await page.getByRole("button", { name: "关闭导航" }).click();
      }
      await page.getByRole("button", { name: /切换.*色主题/ }).click();
      await page.waitForTimeout(150);
      if (path === "/chat") {
        const reference = page.getByRole("button", { name: "引用知识", exact: true });
        assert.ok(
          await reference.evaluate(
            (el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
          ),
        );
        if ([1440, 390].includes(width)) await capture(page, "home-" + width);
      }
      if (path === "/team" && width === 1440) await capture(page, "team-dark");
      const overflow = await page.evaluate(() =>
        [
          document.documentElement,
          document.querySelector(".workspace-area"),
          document.querySelector(".workspace-page-body"),
        ]
          .filter(Boolean)
          .map((n) => n.scrollWidth - n.clientWidth),
      );
      if (overflow.some((n) => n > 1)) errors.push(path + " " + width + " overflow " + overflow.join(","));
      if (path === "/tools" || path === "/skills" || path === "/agents") {
        for (const name of ["在线发现", "准入记录", "团队可用"])
          await page.getByRole("link", { name, exact: true }).click();
      }
      if (path === "/team/usage") {
        await page.getByLabel("统计周期").selectOption("30");
        await page.getByRole("button", { name: "Token 复用率" }).click();
        await page.getByRole("button", { name: "总 Token" }).click();
        await page.locator(".team-heat button:enabled").first().click();
        await page.reload();
        assert.equal(await page.getByLabel("统计周期").inputValue(), "30");
      }
    }
    console.log("checked", width, paths.length, errors);
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
