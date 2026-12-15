// Run against the static workbench using an isolated browser profile.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const origin = process.env.PROTOTYPE_ORIGIN || "http://127.0.0.1:8417";
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "light" });
page.setDefaultTimeout(2500);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (e) => {
  if (e.type() === "error") errors.push(e.text());
});
page.on("request", (r) => {
  if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(origin).origin) errors.push(r.url());
});
const go = async (path) => {
  await page.goto(origin + "/#" + path);
  await page.waitForFunction((route) => location.hash === "#" + route, path);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
};
const action = (id) => page.locator('[data-act="' + id + '"]:visible').first();
const click = (id) => action(id).click();
const prefix = (id) =>
  page
    .locator('[data-act^="' + id + '"]:visible')
    .first()
    .click();
const say = async (text) => {
  await page.fill("#chatInput", text);
  await page.press("#chatInput", "Enter");
};
const role = async (n) => {
  await page.locator('[aria-label="账号与演示身份"]').first().click();
  await click("role:" + n);
};
async function captureCheck(id, name) {
  const box = await page.locator("#" + id).boundingBox();
  assert.ok(box && box.width <= 22 && box.height <= 22, "复选框应与标签同排且尺寸正常");
  if (process.env.WORKBENCH_PREVIEWS) {
    await page.screenshot({
      path: process.env.WORKBENCH_PREVIEWS + "/" + name + ".jpg",
      quality: 88,
      animations: "disabled",
    });
  }
}
async function measure() {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 1, page.url() + " overflow " + overflow);
}
try {
  await go("home");
  await measure();
  assert.equal(await page.locator(".starter-chip").count(), 3);
  await page.locator(".home-send").click();
  assert.equal(new URL(page.url()).hash, "#home");
  await click("home-starter:1");
  const goal = await page.inputValue("#homeGoalText");
  assert.match(goal, /包材/);
  for (const [name, count] of [
    ["执行中", 2],
    ["待审签", 2],
    ["已交付", 1],
    ["全部", 5],
  ]) {
    await click("filter:" + name);
    assert.equal(await page.locator(".home-conv-row").count(), count);
    assert.equal(await page.inputValue("#homeGoalText"), goal);
  }
  await page.keyboard.press("Control+k");
  await page.fill("#query", "库存");
  await page
    .locator("#searchResults")
    .getByText(/库存助手/)
    .first()
    .waitFor();
  assert.match(await page.innerText("#searchResults"), /华东仓安全库存核查/);
  assert.match(await page.innerText("#searchResults"), /华东仓安全库存与补货周期台账/);
  await page.keyboard.press("Escape");
  await click("spaces");
  await click("space:personal");
  assert.doesNotMatch(await page.innerText("body"), /冬季包材供应商比价.*执行中/);
  await click("home-starter:0");
  await page.locator(".home-send").click();
  await say("顺便对比一下缓冲纸的近期消耗趋势，保留个人备注");
  const original = page.url();
  await click("run-promote-team");
  await click("run-publish-summary:quick");
  assert.equal(page.url(), original);
  await page.check("#shareSummary");
  await captureCheck("shareSummary", "transfer-light");
  await click("run-publish-summary:quick");
  await page.getByText(/仅共享所选成果快照/).waitFor();
  const transferred = page.url();
  assert.notEqual(transferred, original);
  await page.reload();
  await page.getByText(/仅共享所选成果快照/).waitFor();
  assert.doesNotMatch(await page.innerText("body"), /顺便对比一下缓冲纸的近期消耗趋势，保留个人备注|行级只读/);
  await page.goto(original);
  await page.getByText("顺便对比一下缓冲纸的近期消耗趋势，保留个人备注", { exact: true }).first().waitFor();
  await role(1);
  await page.reload();
  assert.doesNotMatch(await page.innerText("body"), /顺便对比一下缓冲纸的近期消耗趋势，保留个人备注/);
  await role(0);
  await page.goto(transferred);
  await click("run-upgrade-collab");
  await page.reload();
  await page.waitForSelector("#card-plan");
  await say("改为依次接力");
  assert.match(await page.innerText("#card-plan"), /依次接力/);
  await say("改为分头汇总");
  assert.match(await page.innerText("#card-plan"), /分头/);
  await say("挂载报价单解析和到厂价核算");
  const roles = page.locator("#card-plan .meta-chip b");
  assert.match(await page.innerText("#card-plan"), /报价单解析/);
  assert.match(await page.innerText("#card-plan"), /到厂价核算/);
  await say("挂载库存只读视图和未知能力");
  assert.doesNotMatch(await page.innerText("#card-plan"), /库存只读视图/);
  await say("取消挂载到厂价核算");
  assert.doesNotMatch(await page.innerText("#card-plan"), /到厂价核算/);
  await say("挂载到厂价核算");
  assert.match(await page.innerText("#card-plan"), /到厂价核算/);
  await say("把补件人改成林岚，审核人改成许禾");
  assert.deepEqual((await roles.allTextContents()).slice(0, 3), ["林岚", "许禾", "林岚"]);
  await say("把补件人改成许禾，审核人改成未知成员");
  assert.deepEqual((await roles.allTextContents()).slice(0, 3), ["林岚", "许禾", "林岚"]);
  await say("把补件人改回许禾，审核人改回陈序");
  assert.deepEqual((await roles.allTextContents()).slice(0, 3), ["许禾", "陈序", "林岚"]);
  await click("run-toggle-tweak");
  const day = page.locator('[data-plan="day"]');
  await day.fill("2026-12-06");
  const asset = page.locator("[data-asset]").first();
  const checked = await asset.isChecked();
  await asset.click();
  await page.reload();
  await click("run-toggle-tweak");
  assert.equal(await day.inputValue(), "2026-12-06");
  assert.equal(await asset.isChecked(), !checked);
  assert.deepEqual((await roles.allTextContents()).slice(0, 3), ["许禾", "陈序", "林岚"]);
  const heights = await page
    .locator(".plan-tweak select,.plan-tweak input[type=date]")
    .evaluateAll((fields) => fields.map((el) => el.getBoundingClientRect().height));
  assert.ok(heights.length >= 8 && heights.every((h) => Math.abs(h - 34) <= 1), heights.join(","));
  for (const n of [1, 2]) {
    await role(n);
    assert.equal(await action("run-launch").count(), 0);
    assert.equal(await action("run-toggle-tweak").count(), 0);
    await say("改为依次接力并确认启动");
    assert.match(await page.innerText("#card-plan"), /分头/);
    assert.match(await page.innerText("body"), /已记录你的建议/);
  }
  await role(0);
  await click("run-launch");
  await page.waitForSelector("#card-workflow");
  await measure();
  console.log("checked home, search, conversation and plan");
  await go("task/040/flow/1");
  await click("simulateFail");
  await role(1);
  assert.equal(await action("retry").count(), 0);
  await role(0);
  await go("task/040/flow/1");
  await click("retry");
  await page.reload();
  await page
    .getByText(/已发起单步重试/)
    .first()
    .waitFor();
  await go("task/042/flow/1");
  await page.reload();
  await page.waitForSelector('section[aria-label="上下文工作画布"]');
  await measure();
  await click("run-ask");
  await page.selectOption("#askTo", "2");
  await page.fill("#askBody", "本次运费按千件分摊是否符合财务口径？");
  await click("run-confirmask");
  await say("@许禾 禾森包装的盖章报价回函大概几点能补齐？");
  await role(1);
  await prefix("run-answer:");
  await page.fill("#answerText", "刚拿到盖章扫描件，马上上传");
  await prefix("run-reply:");
  await page.waitForSelector("#card-missing");
  await click("supply");
  await click("submitFile");
  for (let i = 0; i < 3 && (await action("advance").count()); i++) await click("advance");
  await go("task/042/output");
  await page.waitForSelector("#version");
  assert.equal(await action("sign").count(), 0);
  await role(2);
  await say("请按含税到厂价排序并补充千件总价");
  for (let i = 0; i < 3 && (await action("advance").count()); i++) await click("advance");
  await go("task/042/output");
  await click("run-toggle-diff");
  await prefix("run-row-comment:");
  await page.fill("#rowCommentText", "已核对含税到厂价与千件总价公式，符合财务口径");
  await prefix("run-row-comment-save:");
  await page.selectOption("#version", "1");
  assert.equal(await action("sign").count(), 0);
  assert.equal(await page.locator('[data-act^="run-row-comment:"]').count(), 0);
  await page
    .getByText(/历史退回意见/)
    .first()
    .waitFor();
  await page.selectOption("#version", "2");
  assert.ok(await page.locator('[data-act^="run-row-comment:"]').count());
  await go("task/039/output");
  await click("changes");
  await page.getByText(/重传后上游与汇总各调用一次/).waitFor();
  await page.selectOption("#feedback [name=scope]", "upstream");
  await page.fill("#feedback [name=reason]", "请重传回执");
  await click("return");
  await page.waitForSelector("#card-missing");
  await go("task/042/output");
  await say("核对无误，审核通过");
  await role(0);
  await go("task/042/activity");
  await click("run-handoff-open");
  await page.selectOption("#handoffTo", "1");
  await click("run-handoff-send");
  await role(1);
  await click("run-handoff-decline");
  await role(0);
  await click("sign");
  await click("confirmSign");
  await page.reload();
  await click("run-archive-kb");
  await role(1);
  assert.equal(await action("run-writeback-preview").count(), 0);
  await role(0);
  for (const cancel of [true, false]) {
    await click("run-writeback-preview");
    await page.selectOption("#purchaseSupplier", { label: "禾森包装" });
    await click("run-writeback-read");
    await page.getByText(/PR-042-v2/).first().waitFor();
    if (cancel) await prefix("run-writeback-cancel:");
  }
  await page.reload();
  await click("run-writeback-preview");
  await page.check("#receiptDelay");
  await captureCheck("receiptDelay", "purchase-light");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.locator("#dialog").evaluate((el) => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1440, height: 900 });
  await prefix("run-writeback-confirm:");
  await page.reload();
  assert.equal(await action("run-writeback-preview").count(), 0);
  await click("run-writeback-check");
  await page.getByText(/PO-20261203-042/).first().waitFor();
  await page.reload();
  assert.equal(await action("run-writeback-preview").count(), 0);
  console.log("checked question, supply, v2, diff, handoff decline, delivery and simulated writeback");
  await say("把本次比价流程沉淀成团队 Agent");
  await click("lib-submit");
  await role(1);
  await go("agents");
  await click("lib-tab:2");
  await prefix("lib-detail:local-");
  assert.equal(await page.locator('[data-act^="lib-review:"]').count(), 0);
  await page.keyboard.press("Escape");
  await role(0);
  await go("agents");
  await click("lib-tab:2");
  await prefix("lib-detail:local-");
  await prefix("lib-review:");
  await prefix("lib-allow:");
  await page.check("#admitCheck");
  await prefix("lib-allow:");
  await prefix("lib-trial:");
  await page.getByText(/验证通过 · 本版/).waitFor();
  await prefix("lib-allow:");
  await prefix("lib-detail:local-");
  await page.keyboard.press("Escape");
  for (const kind of ["agents","tools","skills"]) {
    await go(kind);
    await click("lib-tab:1");
    await prefix("lib-detail:up-");
    await prefix("lib-request:");
    await prefix("lib-detail:up-");
    await page.getByText("待企业核验 · 暂不可执行").waitFor();
    assert.equal(await page.locator('[data-act^="lib-review:"]').count(),0);
    await page.keyboard.press("Escape");
  }
  await go("agents");
  await click("lib-form:author");
  await click("lib-prefill");
  assert.ok((await page.inputValue("#assetForm [name=body]")).length>0);
  await page.keyboard.press("Escape");
  await click("lib-form:import");
  await click("lib-submit");
  await page.locator("#assetForm").waitFor();
  for(const [field,value] of Object.entries({name:"候选服务",desc:"核对",body:"核对内容",license:"团队授权",url:"http://example.test"})){
    await page.fill("#assetForm [name="+field+"]",value);
  }
  await click("lib-submit");
  await page.locator("#assetForm").waitFor();
  await page.keyboard.press("Escape");
  await go("admin/models");
  await click("mg-edit");
  const model = await page.inputValue("#routeForm [name=model]");
  await page.selectOption("#routeForm [name=fallback]", model);
  await click("mg-save");
  await page
    .getByText(/默认模型与备用模型需要不同/)
    .first()
    .waitFor();
  await page.selectOption("#routeForm [name=fallback]", "-1");
  await page.fill("#routeForm [name=cap]", "765000");
  await click("mg-save");
  await page.reload();
  await click("mg-edit");
  assert.equal(await page.inputValue("#routeForm [name=cap]"), "765000");
  await page.keyboard.press("Escape");
  await go("admin/members");
  await click("mg-member:1");
  await click("mg-toggle:1");
  await role(1);
  await go("admin/models");
  await action("mg-edit").waitFor();
  await role(0);
  await go("admin/members");
  await click("mg-member:1");
  await click("mg-toggle:1");
  await role(2);
  await go("admin/models");
  assert.equal(await action("mg-edit").count(), 0);
  await role(0);
  console.log("checked admission, model validation and role delegation");
  await go("resources");
  await click("res-tab:0");
  await click("kb-upload");
  await page.fill("#kbForm [name=title]", "团队验收资料");
  await page.fill("#kbForm [name=summary]", "一份内部文档");
  await click("kb-save");
  await page.reload();
  await page.getByText("团队验收资料", { exact: true }).waitFor();
  await role(1);
  assert.equal(await action("kb-upload").count(), 0);
  await role(0);
  await click("kb-gap-assign");
  await page.waitForSelector("#homeGoalText");
  assert.match(await page.inputValue("#homeGoalText"), /冷链包装/);
  await click("spaces");
  await click("space:personal");
  await go("resources");
  assert.doesNotMatch(await page.innerText("body"), /团队验收资料/);
  await click("kb-upload");
  await page.fill("#kbForm [name=title]", "个人验收资料");
  await page.fill("#kbForm [name=summary]", "个人笔记");
  await click("kb-save");
  await page.getByText("个人验收资料", { exact: true }).waitFor();
  await role(1);
  assert.doesNotMatch(await page.innerText("body"), /个人验收资料/);
  await role(0);
  await click("spaces");
  await click("space:team");
  await go("resources");
  assert.doesNotMatch(await page.innerText("body"), /个人验收资料/);
  await go("home");
  await click("home-starter:0");
  await page.locator(".home-send").click();
  await page.getByText(/OBO 身份/).first().waitFor();
  const stockURL = page.url();
  await go("resources");
  await click("res-tab:1");
  await click("loan-open");
  await page.fill("#loanForm [name=expires]", "2099-01-01T12:00");
  await click("loan-save");
  await click("loan-check");
  await page.getByText(/项目只读借用有效/).waitFor();
  await click("conn-test:1");
  await click("conn-revoke:1");
  await click("conn-confirm:1");
  await action("conn-authorize:1").waitFor();
  await click("loan-check");
  await page.getByText(/授权已变化，请重新核对执行条件/).waitFor();
  await click("loan-revoke");
  await action("loan-open").waitFor();
  await role(1);
  await click("res-tab:1");
  await action("conn-test:1").waitFor();
  assert.equal(await action("loan-open").count(), 0);
  await role(0);
  await click("res-tab:1");
  await click("conn-authorize:1");
  await page.goto(stockURL);
  await page.reload();
  await page.getByText("本人授权已撤销，无法读取原答复。").waitFor();
  assert.doesNotMatch(await page.innerText("body"), /1,240 卷|补货周期台账 · 现行有效/);
  console.log("checked scoped knowledge, text entry, gap handoff and grant revocation");
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    for (const path of [
      "home",
      "tasks",
      "inbox",
      "task/042",
      "task/042/flow/1",
      "task/042/output",
      "task/042/activity",
      "agents",
      "tools",
      "skills",
      "resources",
      "admin",
      "admin/usage",
      "admin/quality",
      "admin/models",
      "admin/members",
    ]) {
      await go(path);
      await measure();
      if (["agents", "tools", "skills", "resources"].includes(path)) {
        for (const n of [1, 2, 0]) {
          await click((path === "resources" ? "res-tab:" : "lib-tab:") + n);
          await measure();
        }
      }
    }
    console.log("checked", width);
  }
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(
    page.url(),
    await page.locator("button[data-act]:visible")
      .evaluateAll((ns) => ns.slice(-28).map((n) => n.dataset.act))
      .catch(() => []),
    errors,
  );
  throw e;
} finally {
  await browser.close();
}
