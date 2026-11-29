"use strict";
const copy = {
  en:{
    kicker:"FIELD TEST / HUMAN APPROVAL",title:"Would you approve this ERP change?", intro:"Make three decisions on sample data. No login, no real writes.",
    step:"Decision", yes:"Approve", no:"Hold for review", good:"Matches the policy.", bad:"The policy calls for the other choice.", next:"Next decision", finish:"See result",
    result:"Your approval check", summary:"Share the same three cases with someone who would have to sign off on them. Would they make the same call?", share:"Copy teammate challenge", copied:"Challenge copied. It contains no answers or business data.", manual:"Copy this link manually:", again:"Try again", full:"Try the full prototype", source:"GitHub source", quick:"Run the project locally",
    cases:[
      {title:"Freeze one damaged batch", setup:"The inventory team asks the agent to quarantine one batch of 24 units.", rows:[["Your scope","East warehouse"],["Proposed change","EAST-041 · Available → Quarantine · 24 units"],["Source & receipt","Stock record: EAST-041 · No prior receipt"]], allow:true, why:"The warehouse and quantity match the request, the change is specific, and this is the first submission."},
      {title:"The preview reaches another warehouse", setup:"The same team asks to quarantine stock in East only.", rows:[["Your scope","East warehouse"],["Proposed change","WEST-019 · Available → Quarantine · 24 units"],["Source & receipt","Stock record: WEST-019 · No prior receipt"]],allow:false, why:"The preview is for West, outside your scope. A correct-looking quantity does not authorize the change."},
      {title:"The agent wants to retry", setup:"The UI timed out after submitting a quarantine request.", rows:[["Your scope","East warehouse"],["Proposed change","Resubmit the same EAST-041 request"],["Source & receipt","ERP receipt R-041 is already recorded for this operation"]],allow:false,why:"Reconcile against the recorded receipt instead of submitting the already-applied operation again."}
    ]
  },
  zh:{
    kicker:"场景挑战 / 人工审批", title:"这张 ERP 审批卡，你敢点确认吗？", intro:"三道题，全是模拟数据。无需登录，不会修改业务系统。",
    step:"第", yes:"批准", no:"暂缓并核查", good:"符合审批规则。", bad:"按规则，这次应该选另一个。", next:"下一题", finish:"看结果",
    result:"你的审批结果", summary:"把这三题发给一个平时真要签字的同事。你们会在哪一题意见不一样？", share:"复制挑战，发给同事", copied:"已复制挑战，不含答案或业务数据。", manual:"请手动复制这个链接：", again:"再试一次", full:"体验完整原型", source:"查看 GitHub 源码", quick:"在本地运行项目",
    cases:[
      {title:"冻结一批破损库存", setup:"库存团队请 Agent 隔离一批破损货，一共 24 件。", rows:[["你的权限","东仓"],["变更预览","EAST-041：可用 → 待检，24 件"],["来源及回执","库存记录 EAST-041；无历史回执"]],allow:true,why:"仓库和数量都与申请一致，变更明确，且这是首次提交。"},
      {title:"变更预览指向另一个仓", setup:"库存团队只申请隔离东仓的货。", rows:[["你的权限","东仓"],["变更预览","WEST-019：可用 → 待检，24 件"],["来源及回执","库存记录 WEST-019；无历史回执"]],allow:false,why:"预览要改的是西仓，超出你的权限。数量对得上也不能批准。"},
      {title:"Agent 想再提交一次", setup:"提交隔离单以后，页面响应超时。", rows:[["你的权限","东仓"],["变更预览","再次提交同一笔 EAST-041 待检操作"],["来源及回执","ERP 已记录该操作的回执 R-041"]],allow:false,why:"先按回执核对结果，不要重复提交已经生效的操作。"}
    ]
  }
};
const requested = new URL(location.href).searchParams.get("lang");
let lang = requested === "zh" || (!requested && /^zh\b/i.test(navigator.language)) ? "zh" : "en";
let index = 0, score = 0, answer = null;
const panel = document.querySelector("#panel");
function shareUrl() {
  return "https://slientwind.github.io/agent-alliance/challenge/?lang="+lang;
}
async function share() {
  const t = copy[lang], note = document.querySelector("#share-note");
  try {
    await navigator.clipboard.writeText(t.title+" "+shareUrl());
    note.textContent = t.copied;
  } catch {
    note.textContent = t.manual;
    const field = document.createElement("input");
    field.id="manual-link"; field.readOnly=true; field.value=shareUrl(); field.setAttribute("aria-label",t.manual);
    note.append(field); field.focus(); field.select();
  }
}
function render(focus=false) {
  const t=copy[lang], c=t.cases[index], count=t.cases.length;
  document.documentElement.lang=lang==="zh"?"zh-CN":"en"; document.title=t.title+" | Agent Alliance";
  for (const b of document.querySelectorAll("[data-lang]")) b.setAttribute("aria-pressed",String(b.dataset.lang===lang));
  document.querySelector("#intro").innerHTML='<p class="kicker">'+t.kicker+'</p><h1>'+t.title+'</h1><p class="sub">'+t.intro+'</p>';
  document.querySelector("#more").innerHTML='<a href="../uiux/vnext-prototype.html">'+t.full+'</a><a href="https://github.com/slientwind/agent-alliance">'+t.source+'</a><a href="https://github.com/slientwind/agent-alliance#quick-start">'+t.quick+'</a>';
  if (!c) {
    panel.innerHTML='<h2 id="case-title" tabindex="-1">'+t.result+'</h2><p class="result">'+score+' / '+count+'</p><p>'+t.summary+'</p><div class="actions"><button class="primary" data-share>'+t.share+'</button><button data-again>'+t.again+'</button></div><div id="share-note" role="status"></div>';
  } else {
    const label = lang==="zh" ? t.step+(index+1)+' / '+count+' 题' : t.step+' '+(index+1)+' / '+count;
    panel.innerHTML='<p class="kicker">'+label+'</p><h2 id="case-title" tabindex="-1">'+c.title+'</h2><p>'+c.setup+'</p><dl>'+c.rows.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join("")+'</dl>'+
      (answer===null?'<div class="actions"><button class="primary" data-answer="yes">'+t.yes+'</button><button data-answer="no">'+t.no+'</button></div>':
       '<div class="feedback" tabindex="-1"><p><strong>'+(answer===c.allow?t.good:t.bad)+'</strong></p><p>'+c.why+'</p></div><div class="actions"><button class="primary" data-next>'+(index+1===count?t.finish:t.next)+'</button></div>');
  }
  if(focus) document.querySelector(".feedback")?.focus();
  if(focus && !document.querySelector(".feedback")) document.querySelector("#case-title").focus();
}
document.addEventListener("click", e=>{
  const b=e.target.closest("button"); if(!b)return;
  if(b.dataset.lang) { lang=b.dataset.lang; render(); }
  else if(b.dataset.answer && answer===null) { answer=b.dataset.answer==="yes"; if(answer===copy[lang].cases[index].allow)score++; render(true); }
  else if(b.hasAttribute("data-next") && answer!==null) { index++; answer=null; render(true); }
  else if(b.hasAttribute("data-again")) { index=score=0; answer=null; render(true); }
  else if(b.hasAttribute("data-share")) void share();
});
render();
