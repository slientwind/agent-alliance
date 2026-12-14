"use strict";

const homeStarters = [
  {
    kind: "单步直出 · L0",
    label: "查华东仓安全库存缺口",
    prompt: "帮我查一下华东仓目前低于安全水位的包材物料，给出缺口和补货周期。",
  },
  {
    kind: "多人协作 · 3 步",
    label: "冬季包材供应商比价",
    prompt: "对比冬季包材供应商的含税到厂价与交期，请许禾核对回函、陈序审核，周五前提交采购建议。",
  },
  {
    kind: "经营复盘 · 审签",
    label: "十一月各渠道经营复盘",
    prompt: "复盘十一月各渠道销售明细与结算口径，汇总月度经营简报并提交财务审核。",
  },
];

function homeConvList(list) {
  if (!list.length) return '<p class="empty">当前筛选下没有协作对话。</p>';
  return (
    '<div class="home-conv-list">' +
    list
      .map((task) => {
        const last = task.events?.[0];
        const preview =
          task.kind === "quick"
            ? task.quickSummary || "即时问答 · 可随时升级为多人协作"
            : pendingText(task) + (last ? " · " + last[1] + "：" + last[2] : "");
        return (
          '<button class="home-conv-row" data-act="task:' +
          esc(task.id) +
          '">' +
          '<span class="task-kind">' +
          ico(task.kind === "quick" ? "MessagesSquare" : cat(task).icon, 16) +
          "</span>" +
          '<span class="home-conv-main"><b>' +
          esc(task.title) +
          "</b><small>" +
          esc(preview) +
          "</small></span>" +
          '<span class="home-conv-meta">' +
          tag(task) +
          ico("ChevronRight", 14) +
          "</span></button>"
        );
      })
      .join("") +
    "</div>"
  );
}

function home() {
  const space = currentSpace();
  const visible = filtered().slice(0, 6);
  const running = db.tasks.filter((t) => phase[t.stage] === "执行中").length;
  const review = db.tasks.filter((t) => ["sign", "review"].includes(t.stage)).length;
  const pendingItems =
    questionRows() +
    (todo().length || !allQuestions().length
      ? inboxRows(todo().slice(0, 4))
      : "");

  return (
    '<div class="home-page">' +
    '<section class="home-cover">' +
    '<div class="home-landscape"></div>' +
    '<div class="home-intro">' +
    '<p class="home-date">演示日 · 12 月 3 日　/　星期四</p>' +
    '<h1>' +
    (space.id === "personal"
      ? "我的<em>个人工作台</em>"
      : "今天的<em>团队协作</em>") +
    "</h1>" +
    '<p class="home-summary">' +
    (space.id === "personal"
      ? "私密直达 · 随时可将成熟草稿一键移交至采购协作组。"
      : running + " 项进行中，" + review + " 项等待审签。直接发一句话就能开始。") +
    "</p></div>" +
    '<form id="homeGoalForm" class="home-composer">' +
    '<div class="home-composer-context">' +
    '<span class="space-badge">' +
    ico(space.id === "personal" ? "UserRound" : "Building2", 13) +
    esc(space.context) +
    "</span>" +
    '<span class="home-composer-hint">简单问题直接出答案 · 复杂任务在对话内生成可调分工</span>' +
    "</div>" +
    '<textarea id="homeGoalText" required maxlength="500" placeholder="直接说要做什么，比如「查华东仓缺货物料」或「对比两家包材报价，请许禾补回函、陈序审核」…">' +
    esc(unsentGoal) +
    "</textarea>" +
    '<div class="home-composer-bar">' +
    '<div class="home-composer-tools">' +
    button("home-insert:@许禾 ", "@同事", "chip-btn", "Users") +
    button("home-insert:@报价助手 ", "@Agent", "chip-btn", "Network") +
    button("home-insert:引用《供应商交期台账》", "引用知识", "chip-btn", "BookOpen") +
    "</div>" +
    '<button class="home-send" type="submit">' +
    ico("Send", 14) +
    "开始对话</button>" +
    "</div>" +
    '<div class="home-starters">' +
    homeStarters
      .map(
        (s, i) =>
          '<button type="button" class="starter-chip" data-act="home-starter:' +
          i +
          '"><span>' +
          esc(s.kind) +
          ico("ArrowUpRight", 12) +
          "</span><b>" +
          esc(s.label) +
          "</b></button>",
      )
      .join("") +
    "</div></form></section>" +
    '<div class="home-desk">' +
    '<section class="home-tasklist">' +
    panelHead(
      "最近对话与任务 <sup>" + db.tasks.length + "</sup>",
      button("nav:tasks", "查看全部 " + ico("ArrowUpRight", 13), "link"),
    ) +
    filters() +
    homeConvList(visible) +
    "</section>" +
    '<div class="home-side"><section class="home-inbox">' +
    panelHead(
      "需要我处理 <sup>" + inboxCount() + "</sup>",
      button("nav:inbox", "全部待办 " + ico("ArrowUpRight", 13), "link"),
    ) +
    (inboxCount()
      ? pendingItems
      : '<div class="home-inbox-empty">' +
        ico("CheckCircle2", 16) +
        "当前身份（" +
        esc(people[db.role]) +
        "）暂无待办事项，可直接从上方开启新对话。</div>") +
    "</section></div></div>" +
    '<div class="home-foot">' +
    miniDashboard() +
    '<section class="home-resources">' +
    panelHead(
      "团队资源",
      button("nav:resources", "知识与资料 " + ico("ArrowUpRight", 13), "link"),
    ) +
    resourceStrip() +
    "</section></div>" +
    '<footer class="home-credit"><a href="https://www.nps.gov/places/mills-river-overlook.htm" target="_blank" rel="noopener noreferrer">摄影 · NPS / C.M. Garrison</a></footer></div>'
  );
}
