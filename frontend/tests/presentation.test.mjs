import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

let server;
before(async () => {
  server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false } });
});
after(async () => { await server.close(); });

test("picture limits count the entire selection and ignore documents", async () => {
  const { pictureLimitError } = await server.ssrLoadModule("/src/attachment-data.ts");
  const picture = { name: "标签.PNG", size: 3 * 1024 * 1024 };
  const small = { name: "label.jpeg", size: 1 };
  assert.equal(pictureLimitError([picture, picture, { name: "a.pdf", size: picture.size }]), "");
  assert.equal(pictureLimitError(Array(4).fill(small)), "");
  assert.match(pictureLimitError(Array(5).fill(small)), /4 张/);
  assert.match(pictureLimitError([picture, picture, small]), /6 MiB/);
  assert.match(pictureLimitError([{ ...picture, size: picture.size + 1 }]), /3 MiB/);
});

test("model prices round trip in micro-yuan without binary floating point", async () => {
  const { exactCny, microCny } = await server.ssrLoadModule("/src/format-money.ts");
  assert.equal(microCny("9007199254.740993"), "9007199254740993");
  assert.equal(exactCny("9007199254740993"), "¥9,007,199,254.740993");
  assert.equal(exactCny("12600.000000"), "¥0.012600");
  assert.equal(exactCny("-9007199254740993.00"), "−¥9,007,199,254.740993");
  assert.equal(exactCny("0.000000"), "¥0.000000");
  assert.equal(exactCny("123.45"), "—");
  assert.equal(exactCny(""), "—");
  assert.equal(microCny("0"), "0");
  assert.throws(() => microCny("1.0000001"), /6 位/);
  assert.throws(() => microCny("-0.01"));
});

test("Markdown renders tables and highlighted code without loading embedded content", async () => {
  const { MarkdownText } = await server.ssrLoadModule("/src/markdown-text.tsx");
  const body = [
    "| 名称 | 金额 |",
    "| --- | ---: |",
    "| 采购 | 27 |",
    "",
    "```js",
    "const amount = 27;",
    "```",
    "",
    "<img src=\"https://example.test/private.png\">",
    "",
    "![图说明](https://example.test/tracking.png)",
    "",
    "[虚假链接](javascript:alert(1))",
  ].join("\n");
  const markup = renderToStaticMarkup(createElement(MarkdownText, { content: body }));
  assert.match(markup, /<table>/);
  assert.match(markup, /<td[^>]*>27<\/td>/);
  assert.match(markup, /hljs-keyword[^>]*>const/);
  assert.match(markup, /图说明/);
  assert.doesNotMatch(markup, /private\.png|tracking\.png|javascript:|<img/);
});

test("the chart provides an accessible name and leaves gaps for missing observations", async () => {
  const { Sparkline } = await server.ssrLoadModule("/src/sparkline.tsx");
  const markup = renderToStaticMarkup(createElement(Sparkline, { values: [3, 2, NaN, 1], label: "任务量" }));
  assert.match(markup, /<svg[^>]*aria-label="任务量"/);
  assert.equal((markup.match(/M\d+/g) || []).length, 2);
  assert.match(markup, /<circle/);
  assert.doesNotMatch(markup, /NaN/);
  const empty = renderToStaticMarkup(createElement(Sparkline, { values: [], label: "任务量" }));
  assert.match(empty, /任务量暂无数据/);
});

test("the selected theme persists and still applies when storage is blocked", async () => {
  const { applyTheme, readTheme, themeKey } = await server.ssrLoadModule("/src/theme.ts");
  const preferences = new Map();
  const storage = { getItem: key => preferences.get(key), setItem: (key, value) => preferences.set(key, value) };
  const root = { dataset: {} };
  assert.equal(readTheme(storage), "light");
  applyTheme("dark", root, storage);
  assert.equal(root.dataset.theme, "dark");
  assert.equal(preferences.get(themeKey), "dark");
  assert.equal(readTheme(storage), "dark");
  applyTheme("light", root, { setItem() { throw Error("storage blocked"); } });
  assert.equal(root.dataset.theme, "light");
  assert.equal(readTheme({ getItem: () => "unknown" }), "light");
});

test("review status uses Lucide icons alongside the business label", async () => {
  const { StatusIcon } = await server.ssrLoadModule("/src/status-icon.tsx");
  const pending = renderToStaticMarkup(createElement(StatusIcon, { tone: "pending" }));
  assert.match(pending, /lucide-clock3/);
  assert.match(pending, /aria-hidden="true"/);
  const completed = renderToStaticMarkup(createElement(StatusIcon, { tone: "success" }));
  assert.match(completed, /lucide-circle-check/);
});

test("artifact revision conflicts show both versions and require explicit rebase", async () => {
  const { ArtifactEditor } = await server.ssrLoadModule("/src/artifact-editor.tsx");
  const markup = renderToStaticMarkup(createElement(ArtifactEditor, {
    project: { id: "project", stage: "review", canReview: true, artifacts: [] },
    artifact: { id: "artifact", name: "采购", ordinal: 1, version: 2, body: "同事提交的新版" },
    draft: { base: 1, body: "我准备提交的正文", reason: "更新", file: null },
    busy: false, perform: () => {}, refresh: () => {}, update: () => {},
  }));
  assert.match(markup, /aria-label="当前 v2".*同事提交的新版/);
  assert.match(markup, /aria-label="基于 v1 的草稿".*我准备提交的正文/);
  assert.match(markup, /<button disabled="">保存新版本<\/button>/);
  assert.match(markup, /已核对新版，继续编辑草稿/);
});

test("the artifact panel offers anchors that match the file format", async () => {
  const { artifactAnchorKind } = await server.ssrLoadModule("/src/artifact-canvas.tsx");
  assert.equal(artifactAnchorKind(null), "paragraph");
  assert.equal(artifactAnchorKind("分析.DOCX"), "paragraph");
  assert.equal(artifactAnchorKind("采购.xlsx"), "row");
  assert.equal(artifactAnchorKind("明细.csv"), "row");
  assert.equal(artifactAnchorKind("汇报.pptx"), "page");
  assert.equal(artifactAnchorKind("收据.pdf"), "page");
  assert.equal(artifactAnchorKind("图片.png"), undefined);
});

test("the conversation composer exposes attachments, Agent selection and send", async () => {
  const { Composer } = await server.ssrLoadModule("/src/composer.tsx");
  const markup = renderToStaticMarkup(createElement(Composer, {
    draft: "", setDraft: () => {}, files: [{ key: "1", file: { name: "采购.csv" } }],
    addFiles: () => {}, removeFile: () => {}, start: true, hidden: false, busy: false,
    sendDisabled: true, send: () => {}, chooseAgent: () => {},
  }));
  for (const label of ["消息", "附资料", "选择或创建 Agent", "移除附件 采购.csv", "发送消息"]) {
    assert.ok(markup.includes('aria-label="' + label + '"'));
  }
  assert.doesNotMatch(markup, /type="checkbox"|最多两次模型调用/);
  assert.match(markup, /aria-label="发送消息" disabled=""/);
});

test("reasoning and fast routes use available tiers and preserve explicit Agent plans", async () => {
  const { conversationTier, usesGeneralConversation } = await server.ssrLoadModule("/src/conversation-models.tsx");
  assert.equal(conversationTier(["fast", "default"], "reasoning"), "default");
  assert.equal(conversationTier(["fast", "default"], "fast"), "fast");
  assert.equal(conversationTier([]), undefined);
  const project = { owner: "me", stage: "brief", planVersion: 0 };
  assert.ok(usesGeneralConversation(project, "me", false, false));
  assert.equal(usesGeneralConversation(project, "me", true, false), false);
  assert.equal(usesGeneralConversation(project, "me", false, true), false);
  assert.equal(usesGeneralConversation(project, "other", false, false), false);
  assert.equal(usesGeneralConversation({ ...project, run: { status: "paused", general: true } }, "me", false, false), false);
});

test("delivery readiness only appears for collaborative review and uses plain status", async () => {
  const { CoverageReview } = await server.ssrLoadModule("/src/delivery-coverage.tsx");
  const { AgentTeamField } = await server.ssrLoadModule("/src/agent-team.tsx");
  const review = { stage: "review", artifacts: [], canReview: false, deliveryCoverage: {
    items: [{ item: 1, label: "采购预算", state: "covered" }, { item: 2, label: "报价有效期", state: "missing" }],
    allowPartial: false,
  } };
  const render = project => renderToStaticMarkup(createElement(CoverageReview, { project, busy: false, save: () => {} }));
  assert.match(render(review), /交付清单（已齐 1\/2）/);
  assert.doesNotMatch(render(review), /覆盖断言|必交项核对/);
  assert.equal(render({ ...review, stage: "brief" }), "");
  const membership = { id: "purchasing", name: "采购", joined: true, default: true };
  const single = renderToStaticMarkup(createElement(AgentTeamField, { teams: [membership] }));
  assert.match(single, /type="hidden"/);
  assert.doesNotMatch(single, /承担|支付/);
  const two = renderToStaticMarkup(createElement(AgentTeamField, { teams: [membership, { id: "sales", name: "市场", joined: true, default: false }] }));
  assert.match(two, /所属团队/);
  assert.doesNotMatch(two, /归属及费用承担团队/);
});
