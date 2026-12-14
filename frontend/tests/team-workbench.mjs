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
  await page.getByRole("button", { name: /经营复盘/ }).click();
  assert.match(await page.getByLabel("消息", { exact: true }).inputValue(), /经营复盘/);
  await page.getByRole("button", { name: /单步直出/ }).click();
  assert.match(await page.getByLabel("消息", { exact: true }).inputValue(), /安全库存/);
  await page.getByRole("button", { name: "发送消息" }).click();
  await page.waitForURL(/\/chat\/.+/);
  const url = page.url();
  await page.getByRole("button", { name: "升级为多人协作分工" }).click();
  await page.getByRole("heading", { name: /分工方案草案/ }).waitFor();
  assert.equal(page.url(), url);
  await page.reload();
  await page.getByRole("heading", { name: /分工方案草案/ }).waitFor();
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
      await page
        .waitForFunction(() => !document.querySelector('[aria-label="消息"]')?.value)
        .catch(async (e) => {
          console.error("指令未提交", text, await page.getByRole("alert").allTextContents());
          throw e;
        });
    };
    await message("改为依次接力");
    await page.getByRole("heading", { name: /分工方案草案.*依次接力/ }).waitFor();
    assert.deepEqual((await state()).plan.nodes[2].dependsOn, [2]);
    await message("改为分头汇总");
    await page.getByRole("heading", { name: /分工方案草案.*分头汇总/ }).waitFor();
    assert.deepEqual((await state()).plan.nodes[2].dependsOn, [1, 2]);
    await message("挂载报价单解析和到厂价核算");
    await page
      .getByLabel("方案能力")
      .getByText(/报价单解析 v1、到厂价核算 v1/)
      .waitFor();
    const initial = await state();
    assert.deepEqual(initial.plan.options.assets, ["quote-parser@1", "landed-cost@1"]);
    const edit = {
      expected: initial.revision,
      planVersion: initial.planVersion,
      agents: initial.plan.nodes.map((n) => n.agent),
      agentRevisions: initial.plan.nodes.map((n) => n.revision),
      dependencies: initial.plan.nodes.map((n) => n.dependsOn),
      options: initial.plan.options,
    };
    for (const other of [helper, reviewer])
      assert.equal((await other.request.post(task + "/draft", { data: edit })).status(), 403);
    const rejectEdit = async (change, status) =>
      assert.equal((await admin.request.post(task + "/draft", { data: { ...edit, ...change } })).status(), status);
    await rejectEdit({ expected: initial.revision - 1 }, 409);
    await rejectEdit({ options: { scenario: "采购比价", assets: ["quote-parser@1", "unlisted@1"] } }, 422);
    await rejectEdit(
      { assignment: { step: 1, assignee: initial.owner, contentReviewer: crypto.randomUUID() } },
      422,
    );
    assert.equal((await state()).revision, initial.revision);
    assert.deepEqual(
      initial.plan.nodes.map((n) => n.name),
      ["报价助手", "交期助手", "汇总助手"],
    );
    const idOf = (name) => initial.participants.find((m) => m.name === name).id;
    const assign = task + "/steps/assign";
    const payload = {
      step: 1,
      expected: initial.revision,
      planVersion: initial.planVersion,
      assignee: initial.owner,
      contentReviewer: idOf("许禾"),
    };
    const outsider = (await (await reader.request.get("/api/me")).json()).id;
    for (const invalid of [{ contentReviewer: outsider }, { assignee: outsider }]) {
      assert.equal((await admin.request.post(assign, { data: { ...payload, ...invalid } })).status(), 422);
    }
    assert.equal((await state()).revision, initial.revision);
    const chips = page.locator(".coord-roles");
    await message("把补件人改成林岚，审核人改成许禾");
    await chips.locator("span").filter({ hasText: "内容审核 许禾" }).waitFor();
    const changed = await state();
    assert.equal(changed.revision, initial.revision + 1);
    assert.equal(changed.reviewer, initial.reviewer);
    assert.equal(changed.stepCoordinators[0].member, initial.owner);
    assert.deepEqual(
      changed.stepCoordinators.slice(1).map((c) => c.member),
      initial.stepCoordinators.slice(1).map((c) => c.member),
    );
    assert.equal((await (await reviewer.request.get(task)).json()).canReviewContent, false);
    assert.equal((await (await helper.request.get(task)).json()).canReviewContent, true);
    assert.equal((await admin.request.post(assign, { data: payload })).status(), 409);
    assert.equal(
      (
        await admin.request.post(assign, { data: { ...payload, expected: changed.revision, planVersion: 2 } })
      ).status(),
      409,
    );
    await message("把补件人改回许禾，审核人改回陈序");
    await chips.getByText("陈序", { exact: true }).waitFor();
    assert.equal((await state()).stepCoordinators[0].member, idOf("许禾"));
    assert.equal((await (await reviewer.request.get(task)).json()).canReviewContent, true);
    assert.equal((await (await helper.request.get(task)).json()).canReviewContent, false);
    const tweak = page.getByRole("button", { name: "微调分工", exact: true });
    await tweak.click();
    const quick = page.locator(".coord-tweak");
    const heights = await quick
      .locator("input[type=date],select")
      .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    assert.deepEqual(heights, Array(8).fill(34));
    const first = quick.getByLabel("步骤 1 执行 Agent");
    const inventory = await first.locator("option").filter({ hasText: "库存助手" }).getAttribute("value");
    const original = await first.inputValue();
    await first.selectOption(inventory);
    await quick.getByLabel("任务场景").selectOption("库存核查");
    await quick.getByLabel("依赖方式").selectOption("chain");
    await quick.getByLabel(/报价单解析/).uncheck();
    await quick.getByLabel(/库存只读视图/).check();
    await quick.locator("input[type=date]").fill("2026-12-06");
    await quick.getByRole("button", { name: "保存分工" }).click();
    await quick.waitFor({ state: "hidden" });
    await page.reload();
    await chips.getByText("2026-12-06").waitFor();
    await tweak.click();
    assert.equal(await quick.locator("input[type=date]").inputValue(), "2026-12-06");
    assert.equal(await quick.locator("[name=assignee]").inputValue(), idOf("许禾"));
    assert.equal(await quick.locator("[name=contentReviewer]").inputValue(), idOf("陈序"));
    assert.equal(await quick.getByLabel("任务场景").inputValue(), "库存核查");
    assert.equal(await quick.getByLabel("依赖方式").inputValue(), "chain");
    assert.equal(await first.inputValue(), inventory);
    assert.equal(await quick.getByLabel(/报价单解析/).isChecked(), false);
    assert.equal(await quick.getByLabel(/库存只读视图/).isChecked(), true);
    assert.deepEqual((await state()).plan.nodes[2].dependsOn, [2]);
    await first.selectOption(original);
    await quick.getByLabel("任务场景").selectOption("采购比价");
    await quick.getByLabel("依赖方式").selectOption("merge");
    await quick.getByLabel(/库存只读视图/).uncheck();
    await quick.getByLabel(/报价单解析/).check();
    await quick.getByRole("button", { name: "保存分工" }).click();
    await quick.waitFor({ state: "hidden" });
    const version = (number) =>
      page
        .locator(".coordination .board-heading small")
        .filter({ hasText: "方案 v" + number })
        .waitFor();
    await version(6);
    await message("取消挂载到厂价核算");
    await version(7);
    await message("挂载到厂价核算");
    await version(8);
    await page.reload();
    await chips.getByText("2026-12-06").waitFor();
    await tweak.click();
    assert.equal(await first.inputValue(), original);
    const resumed = await state();
    assert.equal(resumed.planVersion, 8);
    assert.deepEqual(resumed.plan.options, { scenario: "采购比价", assets: ["quote-parser@1", "landed-cost@1"] });
    assert.deepEqual(resumed.plan.nodes, initial.plan.nodes);
    assert.equal(resumed.stepCoordinators[0].member, idOf("许禾"));
    await rejectEdit({}, 409);
    console.log(
      "checked asset pins, eight aligned draft controls, restore, rollback, stale versions and permissions",
    );
    await page.getByRole("button", { name: "收起微调" }).click();
    for (const actor of [helper, reviewer]) {
      const current = await state();
      assert.equal(
        (
          await actor.request.post(assign, {
            data: { ...payload, planVersion: current.planVersion, expected: current.revision },
          })
        ).status(),
        403,
      );
      assert.equal(
        (
          await actor.request.post(task + "/plan", {
            data: {
              expected: current.revision,
              brief: "改为依次接力",
              agents: current.plan.nodes.map((n) => n.agent),
            },
          })
        ).status(),
        403,
      );
      assert.equal(
        (
          await actor.request.post(task + "/runs", {
            data: { expected: current.revision, authorizeCalls: 3 },
            headers: { "Idempotency-Key": crypto.randomUUID() },
          })
        ).status(),
        403,
      );
      const guest = await open(actor);
      await guest.goto(page.url());
      await guest
        .getByText(/仅发起人可调整/)
        .first()
        .waitFor();
      assert.equal(await guest.locator("#authorize-plan, #coordination-plan, .coord-tweak").count(), 0);
      assert.equal(await guest.getByRole("button", { name: "微调分工" }).count(), 0);
      await guest.getByLabel("消息", { exact: true }).fill("改为依次接力并确认启动");
      await guest.getByRole("button", { name: "发送消息" }).click();
      await guest
        .locator("article")
        .filter({ hasText: "已记录分工建议" })
        .nth(actor === helper ? 0 : 1)
        .waitFor();
      const suggested = await state();
      assert.equal(suggested.stage, "plan");
      assert.deepEqual(suggested.plan.nodes, current.plan.nodes);
      assert.equal(suggested.revision, current.revision + 1);
      assert.equal(suggested.messages.at(-2).body, "改为依次接力并确认启动");
      await guest.close();
    }
    await page.reload();
    await chips.getByText("2026-12-06").waitFor();
    console.log("checked draft role exchange, deadlines, stale writes and invited member suggestions");
    const bar = page.locator(".conversation-bar");
    assert.ok(
      await bar.evaluate((e) =>
        Array.from(e.querySelectorAll("button")).every((b) => b.scrollHeight <= b.clientHeight + 1),
      ),
    );
    await page
      .locator(".coordination")
      .evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await capture(page, "plan-dark");
    await tweak.click();
    await quick.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await capture(page, "roles-dark");
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await quick.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("button", { name: "收起微调" }).click();
    await page.locator(".coord-map button").first().click();
    await page.waitForURL(/plan=8&step=1/);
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
      assert.ok(accepted.artifacts.every((a) => a.body.includes("按采购口径核对")));
      await rejectEdit({ expected: accepted.revision, planVersion: accepted.planVersion }, 409);
      assert.equal(
        (
          await admin.request.post(assign, {
            data: { ...payload, planVersion: accepted.planVersion, expected: accepted.revision },
          })
        ).status(),
        409,
      );
      assert.equal((await state()).revision, accepted.revision);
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
      const canvas = reviewPage.locator(".artifact-canvas");
      await canvas.getByRole("button", { name: "对比 v1 正文差异" }).click();
      const quote = canvas.getByRole("region", { name: "表格差异" });
      await quote.getByRole("columnheader", { name: "千件总价 +新增" }).waitFor();
      const row = quote.getByRole("row").filter({ hasText: "禾森包装" });
      assert.deepEqual(await row.locator("ins").allTextContents(), ["260", "260000"]);
      assert.equal(await row.locator("del").innerText(), "265");
      await row.getByRole("button", { name: "批注 禾森包装" }).click();
      const note = "已核对含税到厂价与千件总价公式，符合财务口径";
      await canvas.getByLabel("禾森包装 · v2 批注").fill(note);
      const commentsPath = task + "/artifacts/" + output.id + "/comments";
      const posted = reviewPage.waitForResponse(
        (r) => r.url().endsWith(commentsPath) && r.request().method() === "POST",
      );
      await canvas.getByRole("button", { name: "保存批注并同步到对话" }).click();
      const resultNote = await posted;
      assert.equal(resultNote.status(), 201);
      const postData = resultNote.request().postDataJSON();
      assert.deepEqual(postData.anchor, { kind: "paragraph", index: 2 });
      const same = await reviewer.request.post(commentsPath, {
        data: postData,
        headers: { "Idempotency-Key": resultNote.request().headers()["idempotency-key"] },
      });
      assert.equal(same.status(), 200);
      assert.equal(
        (await reviewer.request.post(commentsPath, { data: { ...postData, expected_version: 1 } })).status(),
        409,
      );
      await reviewPage.locator(".wb-thread-note").getByText(note, { exact: false }).waitFor();
      await canvas.locator(".canvas-comments").getByText(note, { exact: false }).waitFor();
      await page.locator(".wb-thread-note").getByText(note, { exact: false }).waitFor();
      assert.equal((await state()).recentComments.length, 1);
      assert.equal((await reader.request.get(commentsPath + "?version=2")).status(), 404);
      await reviewPage.locator(".wb-thread-note").scrollIntoViewIfNeeded();
      await quote.scrollIntoViewIfNeeded();
      await capture(reviewPage, "comparison");
      await reviewPage.setViewportSize({ width: 390, height: 844 });
      await quote.waitFor();
      assert.ok(await reviewPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await reviewPage.setViewportSize({ width: 1440, height: 900 });
      await page.locator(".wb-thread-note button").click();
      await page.locator(".canvas-comments article:focus").getByText(note, { exact: false }).waitFor();
      await page.getByRole("button", { name: "关闭成果面板" }).click();
      await edition.selectOption("1");
      await reviewPage.reload();
      await reviewPage
        .getByText(/历史版本只读/)
        .first()
        .waitFor();
      assert.equal(await reviewPage.locator(".artifact-canvas [data-action=approve]").count(), 0);
      assert.equal(await reviewPage.getByRole("button", { name: "审核此版本" }).count(), 0);
      await canvas.getByText(/历史退回意见.*千件总价/).waitFor();
      assert.equal(await canvas.getByRole("button", { name: /批注|发送评论/ }).count(), 0);
      await canvas.getByRole("button", { name: "回到当前版本 v2" }).click();
      await canvas.getByText(note, { exact: false }).waitFor();
      console.log("checked cell differences, comment replay, shared feed, history and stale comment denial");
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
        data: { provider: "manual", enabled: true, name: "采购归档" },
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
      const offer = page.getByRole("dialog", { name: "创作团队 Agent" });
      await offer.getByText("执行步骤").waitFor();
      assert.doesNotMatch(await offer.innerText(), /禾森包装|千件总价|橙禾纸业/);
      await offer.getByLabel("分工使用的文本模型").selectOption({ label: "本地文本模型 · v1" });
      await capture(page, "agent-offer");
      const offered = page.waitForResponse(
        (r) => r.url().includes("/team-agents/") && r.request().method() === "POST",
      );
      await offer.getByRole("button", { name: "提交团队准入" }).click();
      const proposal = await offered;
      assert.equal(proposal.status(), 201, await proposal.text());
      const offerData = proposal.request().postDataJSON();
      const offerReplay = await admin.request.post(proposal.url(), { data: offerData });
      assert.equal(offerReplay.status(), 200);
      assert.deepEqual(await offerReplay.json(), await proposal.json());
      assert.equal((await helper.request.post(proposal.url(), { data: offerData })).status(), 404);
      assert.equal(
        (await admin.request.post(proposal.url(), { data: { ...offerData, expected: 99 } })).status(),
        409,
      );
      await page.waitForURL(/agents\?view=records/);
      console.log("checked reusable assistant draft and team submission");
    }
    console.log("checked plan versions, step deep link, cross-account reply");
  }
  // Signed delivery purchase. The local ERP intentionally omits the first receipt.
  if (process.env.WORKBENCH_TEST_ERP) {
    const address = new URL(process.env.WORKBENCH_FIXTURE_ENDPOINT);
    assert.equal(address.hostname, "127.0.0.1");
    const put = async (path, data) => {
      const response = await admin.request.put(path, { data });
      assert.ok(
        response.ok(),
        path + " " + response.status() + " " + (response.ok() ? "" : await response.text()),
      );
    };
    const allow = "/api/admin/integrations/outbound-hosts";
    const hosts = await (await admin.request.get(allow)).json();
    const old = hosts.find((h) => h.host === address.hostname && h.port === Number(address.port));
    if (!old?.enabled)
      await put(allow, {
        host: address.hostname,
        port: Number(address.port),
        trustedNetworks: ["127.0.0.1/32"],
        enabled: true,
        expectedRevision: old?.revision || 0,
      });
    const connector = crypto.randomUUID();
    const param = { type: "string", location: "path", required: true };
    await put(base + "/business/connectors/" + connector, {
      name: "采购测试 ERP",
      category: "erp",
      provider: "openapi",
      driver: "openapi_rest",
      endpoint: address.origin,
      enabled: true,
      authMode: "service",
      settings: {},
      credential: { token: process.env.WORKBENCH_TEST_ERP },
      operations: [
        {
          name: "original",
          description: "读取原单",
          method: "GET",
          path: "/orders/{record}",
          risk: "read",
          parameters: { record: param },
        },
        {
          name: "change",
          description: "新增采购申请",
          method: "PATCH",
          path: "/orders/{record}",
          risk: "write",
          parameters: { record: param, supplier: { type: "string", location: "body", required: true } },
        },
        {
          name: "receipt",
          description: "核对采购回执",
          method: "GET",
          path: "/receipts/{key}",
          risk: "read",
          parameters: { key: param },
        },
      ],
    });
    await put(base + "/business/write-policies/" + crypto.randomUUID(), {
      connectorId: connector,
      label: "采购申请单",
      enabled: true,
      spec: {
        previewOperation: "original",
        writeOperation: "change",
        reconcileOperation: "receipt",
        recordParam: "record",
        reconcileParam: "key",
        reconcileKeyField: "idempotency_key",
        receiptField: "reference",
        revisionField: "etag",
        fields: { supplier: "拟选供应商" },
        deliverySupplierField: "supplier",
      },
    });
    const current = await (await helper.request.get(task)).json();
    const purchase = task + "/deliveries/" + current.deliveries[0].id + "/purchase";
    const view = async (ctx) => {
      const res = await ctx.request.get(purchase);
      assert.equal(res.status(), 200);
      return res.json();
    };
    const authorized = await view(helper);
    assert.ok(authorized.sources?.length && authorized.policies?.length, "签署人应能选择已签版本和 ERP");
    const source = authorized.sources[0],
      policy = authorized.policies[0];
    const data = {
      artifact: source.artifact,
      version: source.version,
      policy: policy.id,
      policyRevision: policy.revision,
      connectorRevision: policy.connectorRevision,
      supplier: "禾森包装",
    };
    assert.equal((await view(admin)).sources, null);
    assert.equal((await admin.request.post(purchase, { data })).status(), 404);
    assert.equal(
      (await helper.request.post(purchase, { data: { ...data, supplier: "表外供应商" } })).status(),
      422,
    );
    assert.equal((await helper.request.post(purchase, { data: { ...data, version: 0 } })).status(), 404);
    assert.equal((await helper.request.post(purchase, { data: { ...data, policyRevision: 0 } })).status(), 409);
    const tab = await open(helper);
    await tab.goto("/chat/" + current.id);
    const preview = tab.getByRole("button", { name: "L2 写回 ERP 预览" });
    const dialog = tab.getByRole("dialog", { name: "L2 业务系统写回变更预览" });
    const approve = dialog.getByRole("button", { name: /批准写入系统/ });
    const prepare = async () => {
      await preview.click();
      const read = dialog.getByRole("button", { name: "读取原值并预览" });
      assert.ok(await read.isDisabled());
      await dialog.getByLabel("拟选供应商").selectOption({ label: "禾森包装" });
      const created = tab.waitForResponse((r) => r.url().endsWith(purchase) && r.request().method() === "POST");
      await read.click();
      assert.equal((await created).status(), 201);
      await dialog.getByText("待选择", { exact: true }).waitFor();
      await approve.waitFor();
    };
    await prepare();
    await dialog.getByRole("button", { name: "取消本次写回" }).click();
    await tab.getByText("已取消本次写回").waitFor();
    await prepare();
    await tab.reload();
    await preview.click();
    await approve.waitFor();
    await capture(tab, "erp-preview");
    await tab.setViewportSize({ width: 390, height: 844 });
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    await tab.setViewportSize({ width: 1440, height: 900 });
    const pending = await view(helper);
    assert.equal(pending.card.after.supplier, "禾森包装");
    assert.equal((await view(admin)).card, undefined);
    assert.equal((await helper.request.post(purchase, { data })).status(), 409);
    const decide = async (ctx, approve, key = pending.key) =>
      (
        await ctx.request.put(purchase + "/" + pending.card.mutationId, {
          data: { key, expected: pending.card.revision, approve },
        })
      ).status();
    assert.equal(await decide(admin, true), 404);
    assert.equal(await decide(helper, true, crypto.randomUUID()), 409);
    await approve.click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await decide(helper, true), 204);
    assert.equal(await decide(helper, false), 409);
    await tab.getByText(/等待对账/).waitFor({ timeout: 25000 });
    await tab.getByRole("button", { name: "核对回执", exact: true }).click();
    const receipt = tab.getByText(/L2 写回已幂等落库.*PO-TEST-042/);
    await receipt.waitFor({ timeout: 35000 });
    await tab.reload();
    await receipt.scrollIntoViewIfNeeded();
    assert.equal(await preview.count(), 0);
    assert.equal(await decide(helper, true), 204);
    assert.equal((await helper.request.post(purchase, { data })).status(), 409);
    await capture(tab, "erp-receipt");
    await tab.close();
    console.log("checked signed supplier, cancellation, approval replay and receipt-only reconciliation");
  }
  await page.keyboard.press("Control+k");
  const search = page.getByRole("combobox", { name: /搜索对话/ });
  await search.fill("包材");
  await page.getByRole("listbox", { name: "搜索结果" }).getByRole("option", { name: /包材/ }).first().waitFor();
  await search.press("Escape");
  if (process.env.WORKBENCH_FIXTURE_ENDPOINT) {
    await page.goto("/chat");
    await page.getByLabel("消息", { exact: true }).fill("筛选时保留");
    const recent = page.getByRole("region", { name: "最近对话" });
    for (const [name, count] of [
      ["已交付", 1],
      ["执行中", 0],
      ["待审签", 0],
      ["全部", 2],
    ]) {
      await recent.getByRole("button", { name, exact: true }).click();
      await recent.locator('button[aria-pressed="true"]').filter({ hasText: name }).waitFor();
      assert.equal(await recent.locator(".wb-item").count(), count);
      assert.equal(await page.getByLabel("消息", { exact: true }).inputValue(), "筛选时保留");
    }
    await page.getByRole("button", { name: "知识与资料", exact: true }).click();
    const privateTab = await open(helper);
    const ownSpaces = await (await helper.request.get("/api/spaces")).json();
    const personalId = ownSpaces.find((s) => s.kind === "personal").id;
    const privateBase = "/api/spaces/" + personalId + "/knowledge/documents";
    await privateTab.goto("/chat");
    const spaceSwitch = privateTab.getByLabel("当前空间", { exact: true });
    await spaceSwitch.selectOption(personalId);
    await privateTab.getByRole("button", { name: /单步直出/ }).click();
    await privateTab.getByLabel("消息", { exact: true }).fill("许禾的个人盘点草稿");
    await privateTab.getByRole("button", { name: "发送消息", exact: true }).click();
    await privateTab.waitForURL(/\/chat\/.+/);
    const personalTask = "/api/projects/" + privateTab.url().split("/").at(-1);
    assert.equal((await (await helper.request.get(personalTask)).json()).spaceId, personalId);
    assert.equal((await admin.request.get(personalTask)).status(), 404);
    await privateTab.getByRole("button", { name: "个人工作台" }).click();
    const visible = privateTab.getByRole("region", { name: "最近对话" });
    await visible.getByText("许禾的个人盘点草稿").waitFor();
    assert.doesNotMatch(await visible.innerText(), /冬季包材/);
    await spaceSwitch.selectOption(team.id);
    await visible.getByText("冬季包材供应商比价").waitFor();
    assert.doesNotMatch(await visible.innerText(), /个人盘点/);
    await privateTab.close();
    const privateRequest = {
      data: { title: "个人盘点制度", body: "私有核对记录" },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    };
    const personalDoc = await helper.request.post(privateBase, privateRequest);
    assert.equal(personalDoc.status(), 201);
    const privateDocId = (await personalDoc.json()).documentId;
    const freshSearch = "/api/spaces/" + personalId + "/knowledge/search?q=" + encodeURIComponent("私有核对记录");
    const freshMatches = await (await helper.request.get(freshSearch)).json();
    assert.ok(freshMatches.matches.some((hit) => hit.documentId === privateDocId));
    const privateFile = privateBase + "/" + privateDocId + "/citations/1/1/file";
    assert.equal((await helper.request.get(privateFile)).status(), 200);
    assert.equal((await admin.request.get(privateFile)).status(), 404);
    assert.equal((await admin.request.post(privateBase, privateRequest)).status(), 404);
    assert.equal((await (await admin.request.get(privateBase)).json()).documents.length, 0);
    const documents = base + "/knowledge/documents";
    const noteTitle = "华东仓安全库存与补货周期台账";
    const noteBody = "缓冲纸库存安全线为一千卷。";
    await page.getByRole("button", { name: "补充资料", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "补充团队知识资料" });
    await editor.getByLabel("资料名称").fill(noteTitle);
    await editor
      .locator("input[type=file]")
      .setInputFiles({ name: "台账.md", mimeType: "text/markdown", buffer: Buffer.from(noteBody) });
    await editor.locator("textarea:enabled").waitFor();
    assert.equal(await editor.locator("textarea").inputValue(), noteBody);
    const stored = page.waitForResponse(
      (r) => r.request().method() === "POST" && new URL(r.url()).pathname === documents,
    );
    await editor.getByRole("button", { name: "入库并开启检索" }).click();
    const created = await stored;
    assert.equal(created.status(), 201);
    const key = created.request().headers()["idempotency-key"];
    const replay = { data: { title: noteTitle, body: noteBody }, headers: { "Idempotency-Key": key } };
    const same = await admin.request.post(documents, replay);
    assert.equal(same.status(), 200);
    assert.equal((await same.json()).documentId, (await created.json()).documentId);
    assert.equal(
      (await admin.request.post(documents, { ...replay, data: { title: noteTitle, body: "不同内容" } })).status(),
      409,
    );
    assert.equal((await helper.request.post(documents, replay)).status(), 404);
    const doc = page.getByRole("link", { name: noteTitle });
    await doc.waitFor();
    assert.equal(await doc.count(), 1);
    const download = await helper.request.get(await doc.getAttribute("href"));
    assert.equal(download.status(), 200);
    assert.equal((await download.text()).trim(), noteBody);
    await capture(page, "knowledge-dark");
    await page.getByRole("button", { name: "搜索对话和操作" }).click();
    await search.fill("库存");
    const result = page.getByRole("listbox", { name: "搜索结果" });
    const taskMatch = result.getByRole("option", { name: /库存.*历史对话/ });
    const kbMatch = result.getByRole("option", { name: /库存.*知识资料/ });
    await taskMatch.waitFor();
    await kbMatch.waitFor();
    await capture(page, "search-dark");
    await result.getByRole("option", { name: /库存助手.*Agent/ }).click();
    await page
      .getByRole("region", { name: "Agent 详情" })
      .getByText(/库存助手.*v1/)
      .waitFor();
    await page.getByRole("button", { name: "返回搜索" }).click();
    await kbMatch.click();
    await page.waitForURL(/knowledge\?q=/);
    assert.equal(await page.getByLabel("查找文档标题").inputValue(), noteTitle);
    await doc.waitFor();
    await page.keyboard.press("Control+k");
    await search.fill("库存");
    await taskMatch.click();
    await page.waitForURL(url);
    await page.getByRole("button", { name: "搜索对话和操作" }).click();
    await search.press("Escape");
    await search.waitFor({ state: "detached" });
    assert.ok(
      await page.getByRole("button", { name: "搜索对话和操作" }).evaluate((b) => b === document.activeElement),
    );
    console.log(
      "checked filters, text ingestion, deduplication and workspace search across documents, agents and conversations",
    );
    const post = async (path, data) => {
      const response = await admin.request.post("/api/admin/models/" + path, { data });
      assert.equal(response.status(), 201, path);
      return response.json();
    };
    const provider = await post("providers", {
      kind: "openai",
      name: "联调模型",
      endpoint: process.env.WORKBENCH_FIXTURE_ENDPOINT,
    });
    const routes = [];
    for (const name of ["主用", "备用"]) {
      const { id } = await post("providers/" + provider.id + "/models", {
        name,
        capabilities: ["text", "tool_call"],
        contextTokens: 32000,
        maxOutputTokens: 4096,
      });
      await post("pricing", {
        modelId: id,
        inputPerMillionMicroCny: "1000000",
        outputPerMillionMicroCny: "3000000",
        cachedPerMillionMicroCny: "100000",
        perImageMicroCny: "0",
      });
      routes.push({ modelId: id, priority: routes.length, weight: 1 });
    }
    assert.equal(
      (
        await admin.request.put("/api/admin/models/tiers/default", { data: { expectedRevision: 1, routes } })
      ).status(),
      200,
    );
    const me = (await (await admin.request.get("/api/me")).json()).id;
    const lead = await admin.request.put("/api/admin/teams/" + team.teamId + "/space-roles/" + me, {
      data: { previous: "space_admin", role: "space_admin", lead: true, previousLead: "", reason: "走查团队权限" },
    });
    assert.equal(lead.status(), 204);
    const dashboard = await read(admin);
    assert.equal(
      dashboard.signals.filter((s) => s.kind === "signed").reduce((sum, s) => sum + s.total, 0),
      3,
    );
    assert.equal(dashboard.calls.length, 4);
    assert.equal(dashboard.models.length, 2);
    const restricted = await read(reader);
    assert.ok(restricted.calls.every((c) => c.project === null));
    await page.goto("/chat");
    await page.getByRole("link", { name: /近七天空间用量.*4 次请求/ }).click();
    const stats = page.locator(".team-board");
    const period = stats.getByLabel("统计周期"),
      filterModel = stats.getByLabel("模型", { exact: true }),
      filterAgent = stats.getByLabel("Agent", { exact: true });
    assert.equal(await period.inputValue(), "7");
    assert.equal(await filterModel.inputValue(), "");
    assert.equal(await filterAgent.inputValue(), "");
    await stats.getByText("已审核 3 版 · 已签收 3 版", { exact: false }).waitFor();
    assert.match(await stats.locator(".team-stats").innerText(), /100.0%/);
    const fixed = async () =>
      stats
        .locator("section")
        .filter({ hasText: /全团队当前协作|团队自然月预算/ })
        .allInnerTexts();
    const totals = await fixed();
    assert.equal(totals.length, 2);
    await period.selectOption("30");
    const quote = dashboard.calls.find((c) => c.agent === "报价助手");
    await filterModel.selectOption(quote.modelId);
    await filterAgent.selectOption(quote.agentId);
    await stats.getByText("已审核 1 版 · 已签收 1 版", { exact: false }).waitFor();
    await stats.getByRole("link", { name: "用量与预算" }).click();
    assert.equal(await filterModel.inputValue(), quote.modelId);
    assert.equal(await filterAgent.inputValue(), quote.agentId);
    assert.equal(await period.inputValue(), "30");
    assert.deepEqual(await fixed(), totals);
    await stats.getByRole("button", { name: "Token 复用率" }).click();
    await stats.getByRole("button", { name: "总 Token" }).click();
    const positive = stats.locator(".team-heat button").filter({ hasText: /^[1-9]/ });
    assert.equal(await positive.count(), 1);
    assert.equal(await positive.innerText(), String(quote.tokens));
    await positive.click();
    const detail = page.getByRole("dialog", { name: "时段请求明细" });
    assert.equal(await detail.locator(".team-call").count(), 1);
    await detail.getByText("请求详情").click();
    await detail.getByText(/估算费用/).waitFor();
    await capture(page, "usage-dark");
    assert.match(await detail.innerText(), /报价助手/);
    await page.keyboard.press("Escape");
    await detail.waitFor({ state: "detached" });
    await stats.getByRole("link", { name: "执行质量" }).click();
    await stats.getByRole("heading", { name: "异常请求" }).waitFor();
    assert.deepEqual(await fixed(), totals);
    assert.equal(await filterAgent.inputValue(), quote.agentId);
    await stats.getByRole("button", { name: "清除筛选 报价助手" }).click();
    await stats.getByRole("button", { name: "清除筛选 报价助手" }).waitFor({ state: "detached" });
    assert.equal(await filterAgent.inputValue(), "");
    assert.equal(await filterModel.inputValue(), quote.modelId);
    await stats.getByRole("button", { name: "清除筛选 " + quote.model }).click();
    await stats.getByRole("button", { name: "清除筛选 " + quote.model }).waitFor({ state: "detached" });
    assert.equal(await filterModel.inputValue(), "");
    await page.getByRole("link", { name: /本月 Token 预算/ }).click();
    await page.waitForURL(/team\/models/);
    const [primary, fallback] = routes.map((r) => r.modelId);
    await stats.getByRole("button", { name: "编辑配置" }).click();
    await stats.locator("[name=primary]").selectOption(primary);
    await stats.locator("[name=fallback]").selectOption(primary);
    await stats.getByRole("button", { name: "保存配置" }).click();
    await stats.getByText(/默认模型与备用模型需要不同/).waitFor();
    await stats.locator("[name=fallback]").selectOption(fallback);
    await stats.locator("[name=limit]").fill("85000");
    await stats.getByRole("button", { name: "保存配置" }).click();
    await stats.getByText("设置已保存").waitFor();
    await page.reload();
    assert.equal(await stats.locator("[name=primary]").inputValue(), primary);
    assert.equal(await stats.locator("[name=fallback]").inputValue(), fallback);
    assert.equal(await stats.locator("[name=limit]").inputValue(), "85000");
    await stats.getByRole("link", { name: "团队成员" }).click();
    const manage = stats.locator("form").filter({ hasText: "许禾" });
    const ordinary = await open(helper);
    await ordinary.goto("/chat");
    await ordinary.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    await ordinary.getByRole("button", { name: "团队管理" }).click();
    await ordinary.locator(".team-board nav").getByRole("link", { name: "模型配置" }).click();
    await ordinary.getByText(/成员只读/).waitFor();
    for (const [button, next] of [
      ["设为管理员", "撤销管理权限"],
      ["撤销管理权限", "设为管理员"],
    ]) {
      await manage.getByLabel("许禾的变更原因").fill("临时协助核对配置");
      await manage.getByRole("button", { name: button }).click();
      await manage.getByRole("button", { name: next }).waitFor();
      await ordinary.reload();
      if (button === "设为管理员") await ordinary.getByRole("button", { name: "编辑配置" }).click();
      else {
        await ordinary.getByText(/成员只读/).waitFor();
        assert.equal(await ordinary.getByRole("button", { name: "编辑配置" }).count(), 0);
        assert.equal((await helper.request.put(base + "/routing", { data: policy })).status(), 403);
      }
    }
    await ordinary.close();
    console.log(
      "checked signed versions, cross-tab filters, drilldown, routing persistence, delegation and revocation",
    );
    // Private evidence must block publication even if the owner posts directly.
    const restrictedChat = await open(helper);
    await restrictedChat.goto("/chat");
    await restrictedChat.getByLabel("当前空间", { exact: true }).selectOption(personalId);
    await restrictedChat.getByLabel("模型档位").waitFor();
    const restrictedPrompt = restrictedChat.getByLabel("消息", { exact: true });
    await restrictedPrompt.fill("根据个人盘点制度，整理私有核对记录");
    await restrictedPrompt.press("Enter");
    await restrictedChat.waitForURL(/\/chat\/.+/);
    const origin = "/api/projects/" + restrictedChat.url().split("/").at(-1);
    await restrictedChat
      .getByRole("button", { name: /个人盘点制度 v1/ })
      .first()
      .click({ timeout: 18000 });
    await restrictedChat
      .locator(".knowledge-canvas")
      .getByText("私有核对记录", { exact: false })
      .first()
      .waitFor();
    const blocked = (await (await helper.request.get(origin)).json()).artifacts[0];
    assert.equal(blocked.canPromote, false);
    assert.equal(await restrictedChat.getByRole("button", { name: "移交至团队空间" }).count(), 0);
    assert.equal(
      (
        await helper.request.post("/api/spaces/" + personalId + "/promote", {
          data: { destination: team.id, kind: "artifact", item: blocked.id, version: blocked.version },
          headers: { "Idempotency-Key": crypto.randomUUID() },
        })
      ).status(),
      404,
    );
    await restrictedChat.close();
    console.log("checked live citation and denial of publication based on private evidence");
    const cleanId = (await (await reviewer.request.get("/api/spaces")).json()).find(
      (s) => s.kind === "personal",
    ).id;
    const personal = await open(reviewer);
    await personal.goto("/chat");
    await personal.getByLabel("当前空间", { exact: true }).selectOption(cleanId);
    const prompt = personal.getByLabel("消息", { exact: true });
    await personal.getByLabel("模型档位").waitFor();
    const secretDraft = "未发布的私有草稿";
    async function askPrivate(question, reply) {
      await prompt.fill(question);
      await prompt.press("Shift+Enter");
      assert.equal(await prompt.inputValue(), question + "\n");
      const next = personal.waitForResponse(
        (r) => r.url().endsWith("/general-runs") && r.request().method() === "POST",
      );
      await prompt.press("Enter");
      const started = await next;
      assert.ok(started.ok(), "启动通用模型 " + started.status());
      await personal.waitForURL(/\/chat\/.+/);
      const path = "/api/projects/" + personal.url().split("/").at(-1);
      for (let retry = 0; retry < 80; retry++) {
        const info = await (await reviewer.request.get(path)).json();
        if (info.artifacts.some((a) => a.body.includes(reply) && a.canPromote)) {
          await personal.getByText(reply, { exact: false }).first().waitFor();
          return path;
        }
        if (retry === 79 || info.run?.status === "failed") {
          console.log(
            "personal status",
            info.stage,
            info.run?.status,
            info.artifacts.map((a) => [a.name, a.canPromote]),
          );
          throw Error("未收到可移交的答复");
        }
        await personal.waitForTimeout(250);
      }
    }
    const privatePath = await askPrivate(secretDraft + "，整理采购复盘要点", "初稿只在个人空间核对");
    assert.equal(await askPrivate("请基于上一轮整理公开简报", "团队简报已按交付周期整理"), privatePath);
    await personal.getByRole("button", { name: "移交至团队空间" }).click();
    const modal = personal.getByRole("dialog", { name: "移交至团队空间" });
    const candidate = (await (await reviewer.request.get(privatePath)).json()).artifacts.find((a) =>
      a.body.includes("团队简报已按交付周期整理"),
    );
    await modal.getByLabel("移交成果").selectOption(candidate.id);
    await modal.getByLabel("团队空间").selectOption(team.id);
    const preview = modal.getByRole("region", { name: "团队可见的内容" });
    await preview.getByText(/团队简报已按交付周期整理/).waitFor();
    assert.doesNotMatch(await preview.innerText(), /未发布的私有草稿|初稿只在个人空间核对/);
    await capture(personal, "transfer");
    const requestReceipt = personal.waitForResponse((r) => r.url().endsWith("/promote"));
    await modal.getByRole("button", { name: "确认移交成果" }).click();
    const received = await requestReceipt;
    assert.equal(received.status(), 201);
    const receipt = await received.json();
    await modal.getByRole("button", { name: "查看团队成果快照" }).click();
    await personal.waitForURL(/knowledge\?publication=/);
    await personal.reload();
    assert.equal(await personal.getByLabel("当前空间", { exact: true }).inputValue(), team.id);
    const snapshot = personal.getByRole("region", { name: "团队成果快照" });
    await snapshot.getByText("团队简报已按交付周期整理", { exact: false }).waitFor();
    const openSnapshot = await admin.request.get(base + "/publications/" + receipt.id);
    assert.equal(openSnapshot.status(), 200);
    assert.match(await openSnapshot.text(), /团队简报已按交付周期整理/);
    assert.doesNotMatch(await openSnapshot.text(), /私有草稿|初稿只在个人空间核对/);
    assert.equal((await admin.request.get(privatePath)).status(), 404);
    assert.equal((await (await reviewer.request.get(privatePath)).json()).spaceId, cleanId);
    await personal.close();
    const quick = await open(admin);
    await quick.goto("/chat");
    await quick.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    await quick.getByRole("button", { name: /单步直出/ }).click();
    await quick.getByLabel("模型档位").waitFor();
    const direct = quick.getByLabel("消息", { exact: true });
    await direct.fill("核对临时补货计划，冬季包材供应商比价");
    await direct.press("Enter");
    await quick
      .getByText(/备用通道已完成补货计划核对/)
      .first()
      .waitFor({ timeout: 20000 });
    assert.equal(await quick.locator(".coordination, #coordination-plan").count(), 0);
    const taskId = quick.url().split("/").at(-1);
    const attempts = (await read(admin)).calls.filter((call) => call.project === taskId);
    assert.ok(attempts.some((call) => call.model === "主用" && call.providerStatus === 503));
    assert.ok(attempts.some((call) => call.model === "备用" && call.fallback && call.success));
    await quick.getByText("即时对话模式").waitFor();
    const liveAnswer = quick.locator(".wb-answer").filter({ hasText: "备用通道已完成补货计划核对" });
    await liveAnswer.waitFor();
    assert.ok(
      await liveAnswer.evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <= document.querySelector(".composer").getBoundingClientRect().top,
      ),
    );
    await capture(quick, "quick");
    const history = await (await admin.request.get("/api/projects/" + taskId)).json();
    const transition = "/api/projects/" + taskId + "/collaboration";
    assert.equal(
      (await admin.request.post(transition, { data: { expected: history.revision - 1 } })).status(),
      409,
    );
    assert.equal(
      (
        await admin.request.post(transition, {
          data: {
            expected: history.revision,
            draft: { brief: "无效草案", agents: [], dependencies: [], agentRevisions: [] },
          },
        })
      ).status(),
      422,
    );
    assert.ok(!(await (await admin.request.get("/api/projects/" + taskId)).json()).collaboration);
    await direct.fill("升级为多人协作分工，请许禾核对盘点、陈序审核");
    const upgraded = quick.waitForResponse((r) => r.url().endsWith(transition));
    await direct.press("Enter");
    const saved = await upgraded;
    assert.equal(saved.status(), 204);
    await quick.getByRole("heading", { name: /分工方案草案/ }).waitFor();
    await quick.reload();
    await quick.getByRole("heading", { name: /分工方案草案/ }).waitFor();
    const after = await (await admin.request.get("/api/projects/" + taskId)).json();
    await liveAnswer.waitFor();
    assert.equal(after.stage, "plan");
    assert.equal(after.plan.nodes.length, 3);
    assert.equal(after.planVersion, history.planVersion + 1);
    assert.deepEqual(after.messages.slice(0, history.messages.length), history.messages);
    assert.deepEqual(after.participants, history.participants);
    assert.equal(after.run?.id, history.run.id);
    assert.equal((await admin.request.post(transition, { data: saved.request().postDataJSON() })).status(), 204);
    assert.equal((await (await admin.request.get("/api/projects/" + taskId)).json()).revision, after.revision);
    console.log("checked upgraded draft after a live reply, atomic rollback, replay and retained conversation");
    await quick.close();
    console.log("checked primary 503 and a successful fallback on the local gateway");
    console.log("checked two personal model turns, snapshot transfer and private conversation isolation");
  }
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
        if (path !== "/agents") {
          const local = page.getByRole("region", { name: "内置只读能力" });
          await local.getByText(path === "/tools" ? "报价单解析" : "到厂价核算", { exact: true }).waitFor();
          assert.equal(await local.locator("li").count(), 2);
          if (width === 1440) await capture(page, path.slice(1));
        }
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
  // Receipt branch runs after the dashboard checks so the extra task cannot shift their counts.
  if (process.env.WORKBENCH_TEST_WORKER) {
    const goal = "核对包材报价回函与交期并汇总";
    const quote = "供应商确认含税到厂价为每箱285元。";
    async function create(path, data, status = 204, headers = {}) {
      const res = await admin.request.post("/api/" + path, {
        data,
        headers: { "Idempotency-Key": crypto.randomUUID(), ...headers },
      });
      assert.equal(res.status(), status, path + " " + (res.ok() ? "" : await res.text()));
      if (status !== 204) return res.json();
    }
    const { id } = await create(
      "projects",
      { goal, space: team.id, collaboration: { members: [{ email: "he@example.test", role: "contributor" }] } },
      201,
    );
    const path = "projects/" + id;
    const info = async (actor = admin) => (await actor.request.get("/api/" + path)).json();
    const source = await create(path + "/sources?name=calendar.txt", Buffer.from("周五安排送达。"), 201, {
      "Content-Type": "application/octet-stream",
    });
    const agents = await (await admin.request.get("/api/agents")).json();
    const ids = ["报价助手", "交期助手", "汇总助手"].map(
      (name) => agents.find((a) => (a.publishedName || a.name) === name).id,
    );
    await create(path + "/plan", {
      expected: (await info()).revision,
      brief: goal,
      agents: ids,
      agentRevisions: [1, 1, 1],
      dependencies: [[], [], [1, 2]],
      lookupSteps: [1],
      sources: [{ id: source.id, version: 1 }],
    });
    const planned = await info();
    assert.deepEqual(
      planned.plan.nodes.map((n) => n.dependsOn),
      [[], [1], [], [2, 3]],
    );
    const assignee = planned.participants.find((m) => m.name === "许禾").id;
    await create(
      path + "/steps/assign",
      { expected: planned.revision, planVersion: planned.planVersion, step: 2, assignee },
      200,
    );
    const host = await open(admin);
    await host.goto("/chat/" + id);
    await host.locator("#authorize-plan input[name=awaitLookup]").check();
    await host.locator("#authorize-plan input[type=checkbox]:not([name=awaitLookup])").check();
    await host.locator("#authorize-plan button.primary").click();
    async function waitUntil(test) {
      for (let i = 0; i < 60; i++) {
        const p = await info();
        if (test(p)) return p;
        if (i === 59 || p.run?.status === "failed")
          assert.fail(
            JSON.stringify([
              p.stage,
              p.run?.status,
              p.run?.attempts.map((a) => [a.step, a.status]),
              p.run?.receiptRequests?.length,
              await host.getByRole("alert").allTextContents(),
            ]),
          );
        await host.waitForTimeout(300);
      }
    }
    const held = await waitUntil(
      (p) => p.run?.receiptRequests?.some((r) => r.step === 2) && p.artifacts.some((a) => a.ordinal === 3),
    );
    assert.deepEqual(held.artifacts.map((a) => a.ordinal).sort(), [1, 3]);
    assert.equal((await info(helper)).run.receiptRequests[0].canSubmit, true);
    assert.equal((await reader.request.get("/api/" + path)).status(), 404);
    await host.locator(".coord-map").getByText("第 2 步 · 等原件", { exact: true }).waitFor();
    await host.locator(".coord-map").getByText("第 4 步 · 等前序", { exact: true }).waitFor();
    const inquiry = await create(
      path + "/steps/ask",
      {
        expected: held.revision,
        planVersion: held.planVersion,
        step: 2,
        assignee,
        question: "纸质报价回函到了吗？",
      },
      200,
    );
    const supplier = await open(helper);
    await supplier.goto("/inbox");
    await supplier.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    await supplier
      .getByRole("button", { name: /纸质报价回函到了吗/ })
      .first()
      .click();
    await supplier.locator("#question-" + inquiry.id + " textarea").fill("纸质回函已到，马上上传");
    await supplier.getByRole("button", { name: "提交答复" }).click();
    const answered = await waitUntil((p) =>
      p.stepQuestions.some((q) => q.id === inquiry.id && q.answer === "纸质回函已到，马上上传"),
    );
    assert.equal(answered.run.receiptRequests.length, 1);
    assert.deepEqual(answered.artifacts.map((a) => a.ordinal).sort(), [1, 3]);
    await supplier.goto("/inbox");
    await supplier
      .getByRole("button", { name: /补交步骤原件/ })
      .first()
      .click();
    const form = supplier.locator("[id^=receipt-]").filter({ hasText: "补充引用原件" });
    await form.waitFor();
    const details = supplier.getByRole("region", { name: "步骤详情" });
    await details.getByText("第 2 步 · 报价助手").waitFor();
    await supplier
      .locator(".composer")
      .getByText(/同事待办 · 第 2 步/)
      .waitFor();
    const link = supplier.url();
    assert.match(link, /task=receipt-/);
    await supplier.setViewportSize({ width: 390, height: 844 });
    await supplier.reload();
    await form.waitFor();
    assert.equal(await details.count(), 0);
    await supplier.setViewportSize({ width: 1440, height: 900 });
    await details.waitFor();
    await form
      .getByLabel("补充原件")
      .setInputFiles({ name: "报价回函.txt", buffer: Buffer.from(quote), mimeType: "text/plain" });
    await form.getByRole("button", { name: "上传并查看原句" }).click();
    await form.getByRole("button", { name: /供应商确认含税到厂价/ }).click();
    const confirm = form.getByRole("button", { name: "确认原句并继续回答" });
    await confirm.click();
    const modal = supplier.getByRole("dialog", { name: "核对补件" });
    await modal.getByText("提交者 · 许禾").waitFor();
    await modal.getByText(quote, { exact: true }).waitFor();
    await modal.getByRole("button", { name: "返回核对" }).click();
    assert.equal((await info()).run.receiptRequests.length, 1);
    await confirm.click();
    await capture(supplier, "receipt");
    const submission = supplier.waitForResponse((r) => r.url().endsWith("/lookup-receipts"));
    await modal.getByRole("button", { name: "提交资料并恢复执行" }).click();
    const receipt = await submission;
    assert.ok(receipt.ok(), String(receipt.status()));
    const ready = await waitUntil((p) => p.stage === "review");
    assert.equal(ready.run.id, held.run.id);
    assert.equal(ready.artifacts.length, 4);
    assert.ok(ready.artifacts.find((a) => a.ordinal === 2).body.includes(quote));
    assert.equal(ready.artifacts.find((a) => a.ordinal === 3).id, held.artifacts.find((a) => a.ordinal === 3).id);
    assert.equal(ready.run.attempts.filter((a) => a.step === 3).length, 1);
    assert.equal(ready.run.receiptRequests.length, 0);
    await host
      .locator(".coord-progress")
      .filter({ hasText: /4 \/ 4/ })
      .waitFor();
    await supplier.reload();
    await supplier
      .getByText(/这条待办已更新/)
      .first()
      .waitFor();
    assert.equal(await form.count(), 0);
    assert.equal(await details.count(), 0);
    const pending = await helper.request.get("/api/projects/review-inbox?project=" + id);
    assert.ok(pending.ok());
    assert.equal(
      (await pending.json()).some((t) => ["question", "receipt"].includes(t.kind)),
      false,
    );
    for (const tab of [host, supplier]) {
      await tab.goto("/inbox");
      await tab.waitForLoadState("networkidle");
    }
    await host.close();
    await supplier.close();
    console.log("checked parallel lookup, delegated receipt upload and downstream resumption");
    // The reviewer authorizes a new receipt for a single upstream branch.
    {
      const job = await create(
        "projects",
        {
          goal: "核对包材报价、运费和交期",
          space: team.id,
          collaboration: {
            members: [
              { email: "he@example.test", role: "contributor" },
              { email: "chen@example.test", role: "reviewer" },
            ],
          },
        },
        201,
      );
      const path = "projects/" + job.id;
      const info = async (actor = admin) => (await actor.request.get("/api/" + path)).json();
      await create(path + "/plan", {
        expected: (await info()).revision,
        brief: "核对包材报价、运费和交期",
        agents: ids,
        agentRevisions: [1, 1, 1],
        dependencies: [[], [], [1, 2]],
      });
      const owner = await open(admin);
      await owner.goto("/chat/" + job.id);
      await owner.locator("#authorize-plan input[type=checkbox]").check();
      await owner.locator("#authorize-plan button.primary").click();
      async function review() {
        for (let i = 0; i < 60; i++) {
          const p = await info();
          if (p.stage === "review") return p;
          if (i === 59)
            assert.fail(
              JSON.stringify([
                p.stage,
                p.run?.status,
                p.run?.attempts.map((a) => [a.step, a.status]),
                p.run?.receiptRequests,
              ]),
            );
          await owner.waitForTimeout(300);
        }
      }
      const initial = await review();
      const output = initial.artifacts.find((a) => a.ordinal === 3);
      const url = "/chat/" + job.id + "?artifact=" + output.id + "&version=1";
      await owner.goto(url);
      await owner.locator(".artifact-canvas").waitFor();
      assert.equal(
        await owner.locator(".artifact-canvas").getByRole("button", { name: "要求修改", exact: true }).count(),
        0,
      );
      const audit = await open(reviewer);
      await audit.goto(url);
      const launch = audit.locator(".artifact-canvas").getByRole("button", { name: "要求修改", exact: true });
      await launch.click();
      const dialog = audit.getByRole("dialog", { name: "要求修改并触发局部重算" });
      await dialog.getByLabel("返工范围").selectOption("1");
      await dialog.getByText(/等待 许禾 重传后/).waitFor();
      const instruction = "纸箱报价缺少运费明细，请重传回执";
      await dialog.getByLabel("修改意见").fill(instruction);
      await capture(audit, "return-upstream");
      const endpoint = "/api/" + path + "/artifacts/" + output.id + "/return-upstream";
      const data = {
        expected: initial.revision,
        run: initial.run.id,
        step: 1,
        version: 1,
        assignee: initial.stepCoordinators[0].member,
        authorizeCalls: 2,
        instruction,
      };
      const post = (actor, change = {}, key = crypto.randomUUID()) =>
        actor.request.post(endpoint, { data: { ...data, ...change }, headers: { "Idempotency-Key": key } });
      for (const actor of [admin, helper]) assert.equal((await post(actor)).status(), 403);
      assert.equal((await post(reviewer, { authorizeCalls: 1 })).status(), 422);
      assert.equal((await post(reviewer, { step: 3 })).status(), 409);
      assert.equal((await post(reviewer, { version: 2 })).status(), 409);
      assert.equal((await post(reviewer, { assignee: initial.owner })).status(), 409);
      assert.equal((await info()).revision, initial.revision);
      const action = audit.waitForResponse((r) => r.url().endsWith("/return-upstream"));
      await dialog.getByRole("button", { name: "退回并通知重算" }).click();
      const response = await action;
      assert.equal(response.status(), 202, await response.text());
      const next = (await response.json()).run;
      const key = response.request().headers()["idempotency-key"];
      assert.equal((await (await post(reviewer, {}, key)).json()).run, next);
      assert.equal((await post(reviewer, { step: 2 }, key)).status(), 409);
      assert.equal((await post(reviewer)).status(), 409);
      await dialog.waitFor({ state: "hidden" });
      await audit.reload();
      await audit
        .locator(".coord-map")
        .getByText(/第 1 步 · 等原件/)
        .waitFor();
      await audit
        .locator(".coord-map")
        .getByText(/第 2 步 · 沿用成果/)
        .waitFor();
      const held = await info(helper);
      assert.equal(held.run.id, next);
      assert.equal(held.stage, "running");
      assert.equal(held.run.receiptRequests[0].canSubmit, true);
      assert.equal(held.run.attempts.length, 0);
      assert.ok(held.messages.some((m) => m.body.includes("@许禾 请为第 1 步重传原件")));
      assert.equal((await info(reviewer)).run.receiptRequests[0].canSubmit, false);
      const supplier = await open(helper);
      await supplier.goto("/inbox");
      await supplier.getByLabel("当前空间", { exact: true }).selectOption(team.id);
      await supplier
        .getByRole("button", { name: /补交步骤原件/ })
        .first()
        .click();
      const form = supplier.locator("[id^=receipt-]").filter({ hasText: "补充引用原件" });
      await form.getByText(new RegExp(instruction)).first().waitFor();
      const line = "纸箱运费合计123元。";
      await form
        .getByLabel("补充原件")
        .setInputFiles({
          name: "运费回执.txt",
          mimeType: "text/plain",
          buffer: Buffer.from(line + "\n这句话不允许带入本次模型。"),
        });
      await form.getByRole("button", { name: "上传并查看原句" }).click();
      await form.getByRole("button", { name: /^纸箱运费合计/ }).click();
      await form.getByRole("button", { name: "确认原句并继续回答" }).click();
      const submission = supplier.waitForResponse((r) => r.url().endsWith("/lookup-receipts"));
      await supplier.getByRole("button", { name: "提交资料并恢复执行" }).click();
      const receipt = await submission;
      assert.ok(receipt.ok(), await receipt.text());
      const done = await review();
      assert.equal(done.run.id, next);
      const receiptPost = receipt.request();
      const replay = await helper.request.post(receiptPost.url(), {
        data: receiptPost.postDataJSON(),
        headers: { "Idempotency-Key": receiptPost.headers()["idempotency-key"] },
      });
      assert.equal(replay.status(), 202);
      assert.equal((await info()).revision, done.revision);
      assert.deepEqual(
        done.run.attempts.map((a) => a.step),
        [1, 3],
      );
      assert.deepEqual(
        [1, 2, 3].map((i) => done.artifacts.find((a) => a.ordinal === i).version),
        [2, 1, 2],
      );
      assert.equal(
        done.artifacts.find((a) => a.ordinal === 2).id,
        initial.artifacts.find((a) => a.ordinal === 2).id,
      );
      assert.ok(done.artifacts.find((a) => a.ordinal === 1).body.includes("仅核对选中回执"));
      const result = done.artifacts.find((a) => a.ordinal === 3);
      assert.equal(result.feedback.find((f) => f.body === instruction).state, "verification");
      await audit.goto(url);
      await audit.getByText("v1 · 已退回（只读）").waitFor();
      await audit.getByText(/历史退回意见 · 纸箱报价/).waitFor();
      for (const tab of [owner, audit, supplier]) {
        await tab.goto("/inbox");
        await tab.waitForLoadState("networkidle");
        await tab.close();
      }
      console.log("checked reviewer return, delegated resupply, scoped excerpt, two calls and sibling reuse");
    }
    // Use a separate local TLS listener so a refusal is known to precede any submitted request.
    if (process.env.WORKBENCH_RETRY_PORT) {
      const { createServer } = await import("node:https");
      const { readFile } = await import("node:fs/promises");
      const folder = process.env.WORKBENCH_TEST_TLS;
      const port = Number(process.env.WORKBENCH_RETRY_PORT);
      let hits = 0;
      const server = createServer(
        { key: await readFile(folder + "/key"), cert: await readFile(folder + "/cert") },
        (req, res) => {
          req.resume();
          hits++;
          res.writeHead(200, { "Content-Type": "application/json", Connection: "close" });
          res.end(
            JSON.stringify({
              choices: [{ finish_reason: "stop", message: { role: "assistant", content: "库存核对完成" } }],
              usage: { total_tokens: 16 },
            }),
          );
        },
      );
      const listen = () =>
        new Promise((resolve, reject) => {
          server.once("error", reject);
          server.listen(port, "127.0.0.1", () => {
            server.off("error", reject);
            resolve();
          });
        });
      const stop = () => new Promise((resolve) => server.close(resolve));
      try {
        await listen();
        const resource = await create(
          "resources",
          {
            name: "断线恢复测试",
            endpoint: "https://127.0.0.1:" + port + "/v1",
            model: "fixture",
            key: crypto.randomUUID(),
            estimate: "0.2",
          },
          201,
        );
        const agent = await create(
          "agents",
          { name: "库存核对", instructions: "核对库存", resource: resource.id, resourceRevision: 1 },
          201,
        );
        const trial = await create(
          "agents/" + agent.id + "/validate",
          { revision: 1, input: "核对", expected: "库存核对完成", authorizeOneCall: true },
          200,
        );
        assert.equal(trial.status, "passed");
        await create("agents/" + agent.id + "/publish", { revision: 1 });
        await stop();
        assert.equal(hits, 1);
        const goal = "华东仓安全库存核查";
        const job = await create(
          "projects",
          {
            goal,
            space: team.id,
            collaboration: { members: [{ email: "he@example.test", role: "contributor" }] },
          },
          201,
        );
        const path = "projects/" + job.id;
        const readJob = async () => (await admin.request.get("/api/" + path)).json();
        await create(path + "/plan", {
          expected: (await readJob()).revision,
          brief: goal,
          agents: [agent.id, ...ids.slice(1)],
          agentRevisions: [1, 1, 1],
          dependencies: [[], [], [1, 2]],
        });
        const owner = await open(admin);
        const participant = await open(helper);
        await owner.goto("/chat/" + job.id);
        await owner.locator("#authorize-plan input[type=checkbox]").check();
        await owner.locator("#authorize-plan button.primary").click();
        const failed = owner.locator(".coord-map").getByText(/第 1 步 · 连接失败/);
        await failed.waitFor({ timeout: 20000 });
        await owner
          .locator(".coord-map")
          .getByText(/第 2 步 · 已完成/)
          .waitFor();
        const parked = await readJob();
        assert.equal(parked.run.dispatchWaits[0].reason, "connection_failed");
        assert.deepEqual(
          parked.artifacts.map((a) => a.ordinal),
          [2],
        );
        const endpoint = "/api/runs/" + parked.run.id + "/step-dispatch/recheck";
        const data = {
          step: 1,
          waitRevision: parked.run.dispatchWaits[0].waitRevision,
          expected: parked.run.controlRevision,
        };
        await participant.goto("/chat/" + job.id);
        await participant
          .locator(".coord-map")
          .getByText(/第 1 步 · 连接失败/)
          .click();
        await participant.getByRole("region", { name: "步骤详情" }).waitFor();
        assert.equal(await participant.getByRole("button", { name: "仅重试此步骤" }).count(), 0);
        assert.equal(
          (
            await helper.request.post(endpoint, { data, headers: { "Idempotency-Key": crypto.randomUUID() } })
          ).status(),
          404,
        );
        assert.equal(await failed.locator("..").getAttribute("data-state"), "waiting");
        assert.equal(await owner.locator('.coord-map [data-state="done"]').count(), 1);
        await failed.click();
        const panel = owner.getByRole("region", { name: "步骤详情" });
        await panel.getByText("查看恢复影响").click();
        await panel.getByText(/其他分支已完成的步骤：2/).waitFor();
        await capture(owner, "retry");
        await listen();
        const sent = owner.waitForResponse((r) => r.url().endsWith(endpoint));
        await panel.getByRole("button", { name: "仅重试此步骤" }).click();
        const result = await sent;
        assert.equal(result.status(), 202);
        const key = result.request().headers()["idempotency-key"];
        assert.ok(key);
        const replay = await admin.request.post(endpoint, { data, headers: { "Idempotency-Key": key } });
        assert.equal(replay.status(), 202);
        await owner
          .locator(".coord-progress")
          .filter({ hasText: /3 \/ 3/ })
          .waitFor({ timeout: 20000 });
        await owner.reload();
        await owner.getByText(/已申请单独重试第 1 步/).waitFor();
        const finished = await readJob();
        assert.equal(finished.stage, "review");
        assert.equal(finished.run.id, parked.run.id);
        assert.equal(finished.artifacts.find((a) => a.ordinal === 2).id, parked.artifacts[0].id);
        assert.equal(finished.run.attempts.find((a) => a.step === 1).attempt, 2);
        assert.equal(finished.run.attempts.find((a) => a.step === 2).attempt, 1);
        assert.equal(finished.messages.filter((m) => m.body.includes("已申请单独重试第 1 步")).length, 1);
        assert.equal(hits, 2);
        assert.equal(
          (
            await admin.request.post(endpoint, { data, headers: { "Idempotency-Key": crypto.randomUUID() } })
          ).status(),
          409,
        );
        for (const tab of [owner, participant]) {
          await tab.goto("/inbox");
          await tab.waitForLoadState("networkidle");
          await tab.close();
        }
        console.log("checked real connection refusal, owner-only step retry, replay, sibling reuse and history");
      } finally {
        if (server.listening) await stop();
      }
    }
  }
  // Live inventory queries use an ephemeral OAuth issuer and an ERP fixture.
  if (process.env.WORKBENCH_TEST_VIEW) {
    const endpoint = new URL(process.env.WORKBENCH_FIXTURE_ENDPOINT);
    assert.equal(endpoint.hostname, "127.0.0.1");
    const send = async (method, path, data) => {
      const result = await admin.request.fetch(path, { method, data });
      assert.ok(result.ok(), path + " " + result.status() + " " + (result.ok() ? "" : await result.text()));
      return result;
    };
    const me = (await (await admin.request.get("/api/me")).json()).id;
    const dept = (await (await send("POST", "/api/admin/departments", { name: "仓储测试组" })).json()).id;
    await send("PUT", "/api/admin/members/" + me + "/department", {
      department: dept,
      previous: "",
      reason: "验证当前部门行权限",
    });
    const allow = "/api/admin/integrations/outbound-hosts";
    const hosts = await (await admin.request.get(allow)).json();
    const old = hosts.find((h) => h.host === endpoint.hostname && h.port === Number(endpoint.port));
    await send("PUT", allow, {
      host: endpoint.hostname,
      port: Number(endpoint.port),
      trustedNetworks: ["127.0.0.1/32"],
      enabled: true,
      expectedRevision: old?.revision || 0,
    });
    const connector = crypto.randomUUID();
    const path = base + "/business/connectors/" + connector;
    const param = { type: "string", location: "query", required: true };
    const configureSource = (path, name) =>
      send("PUT", path, {
        name,
        category: "erp",
        provider: "openapi",
        driver: "openapi_rest",
        endpoint: endpoint.origin,
        enabled: true,
        authMode: "obo",
        settings: {
          resources: { obo_employee_param: "employee", obo_department_param: "department" },
          obo: {
            protocol: "rfc8693",
            issuer: endpoint.origin,
            subjectAudience: "team",
            resource: endpoint.origin,
            tokenUrl: endpoint.origin + "/token",
            introspectUrl: endpoint.origin + "/introspect",
          },
        },
        operations: [
          {
            name: "stock",
            description: "仓库盘点",
            method: "GET",
            path: "/stock",
            risk: "read",
            parameters: { employee: param, department: param },
          },
        ],
        credential: { appKey: crypto.randomUUID(), appSecret: crypto.randomUUID() },
      });
    await configureSource(path, "库存台账");
    await send("PUT", path + "/obo-identities/" + me, {
      issuerSubject: "lin",
      employeeNo: "E1",
      departmentCode: "D1",
    });
    await send("POST", path + "/obo", { subjectToken: process.env.WORKBENCH_TEST_SUBJECT });
    const view = base + "/business/views/" + process.env.WORKBENCH_TEST_VIEW;
    await send("PUT", view, {
      connectorId: connector,
      name: "补货周期台账",
      description: "华东仓安全库存",
      operation: "stock",
      enabled: true,
      sensitivity: "internal",
      dimensions: {
        sku: { label: "物料", source: "sku", type: "string" },
        available: { label: "可用库存", source: "available", type: "integer" },
        safety: { label: "安全库存", source: "safety", type: "integer" },
      },
      metrics: {},
      rls: { employee_no: "employee", dept_id: "department" },
    });
    const tab = await open(admin);
    await tab.goto("/chat");
    await tab.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    await tab.getByRole("button", { name: /单步直出/ }).click();
    await tab.getByLabel("模型档位").waitFor();
    await tab.getByRole("button", { name: "发送消息" }).click();
    const answer = tab.locator(".wb-answer");
    await answer
      .getByText(/缺口 23 件/)
      .waitFor({ timeout: 18000 })
      .catch(async (e) => {
        console.log("inventory", await tab.getByRole("alert").allTextContents(), await answer.allTextContents());
        throw e;
      });
    assert.equal(await tab.locator(".coordination, #coordination-plan").count(), 0);
    await answer.getByText(/OBO 身份 · 林岚/).waitFor();
    const badge = answer.getByRole("button", { name: "补货周期台账 · 查看台账摘录" });
    const loaded = tab.waitForResponse((r) => r.url().includes("/business-excerpts/"));
    await badge.click();
    const excerpt = await loaded;
    assert.equal(excerpt.status(), 200, await excerpt.text());
    assert.match(excerpt.headers()["cache-control"], /no-store/);
    const modal = tab.getByRole("dialog", { name: "只读台账摘录" });
    await modal.getByRole("cell", { name: "华东仓纸箱" }).waitFor();
    assert.equal(await modal.locator("tbody tr").count(), 1);
    assert.doesNotMatch(await modal.innerText(), /其他员工数据|其他部门数据|employee|department/);
    await capture(tab, "inventory");
    await modal.getByRole("button", { name: "关闭摘录" }).click();
    assert.equal((await helper.request.get(excerpt.url())).status(), 404);
    assert.equal((await admin.request.get(excerpt.url().replace("version=1", "version=2"))).status(), 404);
    for (const name of ["采购订单", "供应商名录"]) {
      await configureSource(base + "/business/connectors/" + crypto.randomUUID(), name);
    }
    const oldNote = await admin.request.post(base + "/knowledge/documents", {
      data: { title: "旧版包装制度", body: "此制度已过期，不得再引用。" },
      headers: { "Idempotency-Key": crypto.randomUUID() },
    });
    assert.equal(oldNote.status(), 201);
    const noteID = (await oldNote.json()).documentId;
    await send("PUT", base + "/knowledge/documents/" + noteID, {
      expectedVersion: 1,
      docStatus: "deprecated",
      authorityLevel: 2,
      sensitivity: "internal",
    });
    const knowledge = await open(admin);
    await knowledge.goto("/knowledge");
    await knowledge.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    const obsolete = knowledge.getByText("旧版包装制度", { exact: true });
    await obsolete.waitFor();
    await obsolete.locator("..").getByText("已作废", { exact: true }).waitFor();
    assert.equal(await knowledge.getByRole("link", { name: "旧版包装制度" }).count(), 0);
    await knowledge.getByRole("tab", { name: "业务系统与数据视图" }).click();
    const stock = knowledge.getByRole("article").filter({ hasText: "库存台账" });
    await stock.getByRole("button", { name: "测试行权限连通" }).click();
    assert.equal(await knowledge.getByText("OBO 员工及当前部门行权限").count(), 3);
    const purchases = process.env.WORKBENCH_TEST_ERP ? 1 : 0;
    assert.equal(await knowledge.getByText("读 L0 · 系统写回须经 L2 预览确认").count(), 3 + purchases);
    if (purchases) {
      const card = knowledge.getByRole("article").filter({ hasText: "采购测试 ERP" });
      await card.getByText("空间授权只读").waitFor();
      assert.equal(await card.getByRole("button", { name: "撤销本人授权" }).count(), 0);
    }
    await knowledge.getByText(/连通 · 1 行 · 仅限获授权的本人及当前部门记录/).waitFor();
    await knowledge.getByText("补货周期台账", { exact: true }).click();
    await capture(knowledge, "business");
    await stock.getByRole("button", { name: "撤销本人授权" }).click();
    await stock.getByRole("button", { name: "保留授权" }).click();
    assert.equal((await admin.request.get(excerpt.url())).status(), 200);
    await stock.getByRole("button", { name: "撤销本人授权" }).click();
    await stock.getByRole("button", { name: "确认撤销" }).click();
    await stock.getByText(/已撤销本人授权/).waitFor();
    await stock.getByRole("button", { name: "测试行权限连通" }).click();
    await knowledge.getByText("请为当前员工完成 OAuth 授权。").waitFor();
    await knowledge.getByRole("tab", { name: "术语口径与母版" }).click();
    const standards = [
      ["含税到厂价", "到厂价", "含税单价与分摊至每件的运费之和", "docx", "采购报价函"],
      ["安全库存水位", "库存下限", "补货周期内所需的最低可用库存", "xlsx", "安全库存核算表"],
      ["净销售额", "销售净额", "销售收入扣除退货和折让", "pptx", "经营分析简报"],
    ];
    for (const [term, alias, definition] of standards) {
      await knowledge.getByRole("button", { name: "新增术语" }).click();
      const form = knowledge.getByRole("form", { name: "编辑术语口径" });
      await form.getByLabel("术语", { exact: true }).fill(term);
      await form.getByLabel("同义词").fill(alias);
      await form.getByLabel("口径说明").fill(definition);
      await form.getByRole("button", { name: "保存术语" }).click();
      await knowledge.getByRole("rowheader", { name: term, exact: true }).waitFor();
    }
    await knowledge.getByText("上传官方母版").click();
    for (const [, , , ext, name] of standards) {
      await knowledge.getByLabel("母版名称").fill(name);
      await knowledge.getByLabel("母版文件").setInputFiles(process.env.WORKBENCH_TEST_TLS + "/test." + ext);
      await knowledge.getByRole("button", { name: "上传母版" }).click();
      const entry = knowledge.getByRole("listitem").filter({ has: knowledge.getByText(name, { exact: true }) });
      await entry.getByRole("button", { name: "设为空间默认" }).click();
      await entry.getByText(/默认母版/).waitFor();
      const url = await entry.getByRole("link", { name: "下载母版" }).getAttribute("href");
      const file = await helper.request.get(url);
      assert.equal(file.status(), 200);
      assert.equal((await file.body()).subarray(0, 2).toString(), "PK");
    }
    await knowledge.reload();
    await knowledge.getByRole("tab", { name: "术语口径与母版" }).click();
    for (const [term, , , , name] of standards) {
      await knowledge.getByRole("rowheader", { name: term, exact: true }).waitFor();
      await knowledge.getByText(name, { exact: true }).waitFor();
    }
    assert.equal(await knowledge.getByText(/默认母版/).count(), 3);
    await capture(knowledge, "standards");
    await knowledge.getByRole("tab", { name: "空间知识库" }).click();
    const gap = knowledge.getByRole("listitem").filter({ hasText: "冬季冷链包装保温标准" });
    await gap.getByRole("button", { name: "发起补齐对话" }).click();
    await knowledge.waitForURL("**/chat");
    assert.match(
      await knowledge.getByLabel("消息", { exact: true }).inputValue(),
      /整理《冬季冷链包装保温标准》初稿/,
    );
    await knowledge.waitForLoadState("networkidle");
    await knowledge.close();
    console.log("checked business views, glossary and three official template formats");
    assert.equal((await admin.request.get(excerpt.url())).status(), 404);
    const projectPath = "/api/projects/" + tab.url().split("/").at(-1);
    const snapshot = tab.waitForResponse((r) => new URL(r.url()).pathname === projectPath && r.status() === 200);
    await tab.reload();
    assert.doesNotMatch(await (await snapshot).text(), /缺口 23 件|华东仓纸箱/);
    await tab.getByText("即时对话模式").waitFor();
    assert.doesNotMatch(await tab.innerText("body"), /缺口 23 件|查看台账摘录/);
    console.log("checked OBO stock query, row isolation, excerpt and revocation");
    await tab.goto("/inbox");
    await tab.waitForLoadState("networkidle");
    await tab.close();
  }
  // Confirm the exact submitted version before making it selectable in a new plan.
  if (process.env.WORKBENCH_TEST_WORKER) {
    const queue = base + "/team-agents";
    const records = await (await helper.request.get(queue)).json();
    assert.equal(records.length, 1);
    const item = records[0];
    assert.equal(item.state, "pending");
    assert.equal(item.canReview, false);
    const decide = queue + "/" + item.id + "/decision";
    const approve = { action: "approve", digest: item.digest, confirmed: true, trial: crypto.randomUUID() };
    assert.equal((await helper.request.post(decide, { data: approve })).status(), 403);
    assert.equal((await admin.request.post(decide, { data: { ...approve, confirmed: false } })).status(), 422);
    assert.equal((await admin.request.post(decide, { data: { ...approve, digest: "wrong" } })).status(), 409);
    assert.equal((await admin.request.post(decide, { data: approve })).status(), 409);
    const listed = async () =>
      (await (await admin.request.get("/api/agents")).json()).filter((a) => a.id === item.id);
    assert.equal((await listed()).length, 0);
    const recordsURL = "/agents?view=records";
    const member = await open(helper);
    await member.goto(recordsURL);
    await member.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    await member.goto(recordsURL);
    await member.setViewportSize({ width: 390, height: 844 });
    await member.locator(".team-record summary").click();
    assert.equal(await member.getByRole("button", { name: "核对准入" }).count(), 0);
    assert.ok(await member.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await member.close();
    const director = await open(admin);
    const plan = await open(admin);
    await plan.goto(url);
    const edit = plan.getByRole("button", { name: "微调分工", exact: true });
    await edit.click();
    const select = plan.locator(".coord-tweak").getByLabel("步骤 1 执行 Agent");
    await select.waitFor();
    const choice = select.locator("option").filter({ hasText: item.name });
    assert.equal(await choice.count(), 0);
    await director.goto(recordsURL);
    await director.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    await director.goto(recordsURL);
    await director.locator(".team-record summary").click();
    const record = director.locator(".team-record");
    await record.getByRole("button", { name: "核对准入" }).click();
    const admit = record.getByRole("button", { name: "准入此版本" });
    await admit.click();
    await record
      .getByRole("alert")
      .filter({ hasText: /请先核对/ })
      .waitFor();
    await record.getByLabel("验证输入").fill("以样例核对两家报价");
    await record.getByLabel("预期片段").fill("禾森包装");
    await record.getByRole("button", { name: "授权一次模型调用并验证" }).click();
    await record.getByText("验证通过", { exact: true }).waitFor({ timeout: 12000 });
    assert.equal(
      (await admin.request.post("/api/agents/" + item.id + "/publish", { data: { revision: 1 } })).status(),
      409,
    );
    await record.getByLabel("已核对来源、许可与团队适用范围").check();
    await director.setViewportSize({ width: 1440, height: 1380 });
    await director.evaluate(() => window.scrollTo(0, 0));
    await capture(director, "agent-admission");
    const decided = director.waitForResponse((r) => r.url().endsWith(decide));
    await admit.click();
    const decision = await decided;
    assert.equal(decision.status(), 204, decision.ok() ? "" : await decision.text());
    await director.waitForURL("**/agents");
    const payload = decision.request().postDataJSON();
    assert.equal((await admin.request.post(decide, { data: payload })).status(), 204);
    assert.equal(
      (await admin.request.post(decide, { data: { ...payload, trial: crypto.randomUUID() } })).status(),
      409,
    );
    assert.equal((await listed())[0].publishedReady, true);
    await plan.reload();
    await edit.click();
    await choice.waitFor({ state: "attached" });
    await select.selectOption(item.id + "/1");
    await plan.getByRole("button", { name: "保存分工" }).click();
    await select.waitFor({ state: "hidden" });
    await plan.reload();
    await plan.locator("#authorize-plan input[type=checkbox]").check();
    const job = "/api/projects/" + url.split("/").at(-1);
    const getPlan = async () => await (await admin.request.get(job)).json();
    assert.equal((await getPlan()).plan.nodes[0].agent, item.id);
    await plan.locator("#authorize-plan button.primary").click();
    for (let i = 0; i < 60 && (await getPlan()).stage !== "review"; i++) await plan.waitForTimeout(350);
    const finished = await getPlan();
    assert.equal(finished.stage, "review");
    assert.ok(finished.artifacts.some((a) => a.body.includes("已按团队核对要求执行")));
    console.log("checked team admission, exact version, non-admin denial, publication and execution");
  }
  // Catalog snapshots and enterprise scans have independent permissions.
  if (process.env.WORKBENCH_FIXTURE_ENDPOINT) {
    const address = new URL(process.env.WORKBENCH_FIXTURE_ENDPOINT);
    assert.equal(address.hostname, "127.0.0.1");
    const sources = "/api/admin/ecosystem/sources";
    const src = await admin.request.post(sources, {
      data: {
        name: "离线探测",
        kind: "mcp_registry",
        endpoint: address.origin + "/offline",
        cron: "0 0 1 1 *",
        timeZone: "UTC",
        enabled: true,
      },
    });
    assert.equal(src.status(), 201, await src.text());
    const browserTab = await open(admin);
    const outside = [];
    browserTab.on("request", (request) => {
      if (new URL(request.url()).origin !== new URL(baseURL).origin && request.url().startsWith("http"))
        outside.push(new URL(request.url()).origin);
    });
    await browserTab.goto("/agents");
    await browserTab.getByLabel("当前空间", { exact: true }).selectOption(team.id);
    for (const [pageName, kind] of [
      ["agents", "agent"],
      ["tools", "mcp"],
      ["skills", "skill"],
    ]) {
      const catalog = base + "/catalog/" + kind;
      await browserTab.goto("/" + pageName + "?view=ecosystem");
      const section = browserTab.getByRole("region", { name: "在线发现" });
      const items = section.locator("article");
      await items.first().waitFor();
      const count = await items.count();
      assert.ok(count >= 4);
      const sync = section.getByRole("button", { name: "立即同步" });
      await browserTab.waitForLoadState("networkidle");
      const triggered =
        kind === "mcp"
          ? browserTab.waitForResponse((r) => r.url().endsWith("/scan") && r.request().method() === "POST")
          : undefined;
      await sync.click();
      await section
        .getByRole("status")
        .filter({ hasText: kind === "mcp" ? /同步失败/ : /未配置/ })
        .waitFor({ timeout: 18000 });
      assert.equal(await items.count(), count);
      if (triggered) {
        const manual = await triggered;
        assert.equal(manual.status(), 202);
        const check = "/api/admin/ecosystem/manual/" + (await manual.json()).id;
        assert.equal((await (await admin.request.get(check)).json()).status, "failed");
        assert.equal((await helper.request.get(check)).status(), 403);
        await capture(browserTab, "discover");
      }
      if (kind === "skill") {
        await browserTab.setViewportSize({ width: 390, height: 844 });
        assert.ok(await browserTab.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
        await browserTab.setViewportSize({ width: 1440, height: 900 });
      }
      const created = browserTab.waitForResponse(
        (r) => r.url().endsWith(catalog) && r.request().method() === "POST",
      );
      await items.filter({ hasText: "随附快照" }).first().getByRole("button", { name: "申请加入团队" }).click();
      const receipt = await created;
      assert.equal(receipt.status(), 201, await receipt.text());
      const payload = receipt.request().postDataJSON();
      const same = await helper.request.post(catalog, { data: payload });
      assert.equal(same.status(), 200);
      assert.deepEqual(await same.json(), await receipt.json());
      assert.equal(
        (await helper.request.post(catalog, { data: { ...payload, digest: "missing" } })).status(),
        409,
      );
      await browserTab.waitForURL("**/" + pageName + "?view=records");
      await browserTab.reload();
      await browserTab.getByText("待企业核验 · 暂不可执行").waitFor();
      const decide = catalog + "/" + (await receipt.json()).id;
      const data = { digest: payload.digest, action: "approved", confirmed: true };
      assert.equal((await helper.request.post(decide, { data })).status(), 403);
      assert.equal((await admin.request.post(decide, { data })).status(), 409);
      if (kind === "mcp") {
        const read = async () => await (await helper.request.get(catalog)).json();
        const verified = (await read()).items.find((x) => x.name === "库存列校验");
        const approval = await admin.request.post("/api/admin/ecosystem/catalog/" + verified.id + "/approve", {
          data: { expected: verified.digest },
        });
        assert.ok(approval.ok(), await approval.text());
        const pkg = await approval.json();
        const requested = await helper.request.post(catalog, {
          data: { id: verified.id, digest: verified.digest },
        });
        assert.equal(requested.status(), 201);
        await browserTab.reload();
        const entry = browserTab.locator(".team-catalog article").filter({ hasText: "库存列校验" });
        await entry.locator("summary").click();
        const approve = entry.getByRole("button", { name: "准入此版本" });
        assert.ok(await approve.isDisabled());
        await entry.getByRole("checkbox").check();
        await approve.click();
        await entry.getByText(/团队已准入/).waitFor();
        await browserTab.getByRole("link", { name: "团队可用" }).click();
        await entry.waitFor();
        const revoke = await admin.request.post("/api/admin/ecosystem/approved/" + pkg.id + "/revoke", {
          data: { hash: pkg.hash },
        });
        assert.equal(revoke.status(), 204);
        await browserTab.reload();
        await browserTab.waitForLoadState("networkidle");
        assert.equal(await entry.count(), 0);
        assert.equal((await read()).records.find((x) => x.item.id === verified.id).state, "revoked");
      }
    }
    await browserTab.goto("/agents");
    await browserTab.getByRole("link", { name: "创作 Agent" }).click();
    await browserTab.getByRole("button", { name: "创建助手", exact: true }).click();
    await browserTab.getByRole("button", { name: "用大白话示例填充" }).click();
    assert.match(await browserTab.getByLabel("构建需求").inputValue(), /含税单价、运费和交期/);
    await browserTab.goto("/agents");
    await browserTab.getByRole("link", { name: "开发接入" }).click();
    await browserTab.getByRole("button", { name: "A2A", exact: true }).click();
    await browserTab.getByRole("button", { name: "继续", exact: true }).click();
    const card = browserTab.getByRole("button", { name: "读取 Agent Card" });
    assert.ok(await card.isDisabled());
    await browserTab.getByLabel("公开 Agent Card 地址").fill("bad-address");
    await card.click();
    await browserTab.getByRole("alert").filter({ hasText: "HTTPS 地址" }).waitFor();
    assert.deepEqual(outside, []);
    await browserTab.close();
    console.log(
      "checked three catalogs, offline recovery, team approvals, enterprise revocation and creation guidance",
    );
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
