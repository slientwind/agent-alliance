# Agent Alliance 文档总索引（Single Source of Truth）

最后更新：2026 年 12 月 15 日

当前演进基线：**以团队工作台为入口的多人、多 Agent 协作** · 当前已发布代码基线：**v0.2.1**

`docs/` 收录当前方案、专项评审与运维文档。团队主原型位于 [design-lab/workbench](../design-lab/workbench/)，历史版本见[归档](archive/)。

---

**协作规则**　[仓库协作指南](../AGENTS.md)要求每次修改产品方案、技术方案、交互原型或 AGENTS.md 时检查其余三项，在同一次变更中同步所有受影响的内容。

**待评审专项**　[多 Agent 调度与多人协作方案](24-orchestration-collaboration-design.md) · [采购比价交互原型](uiux/coordination-room.html)。覆盖并行分工、单步恢复、跨人待办、按版本返工与终审交接。

**团队体验基线**　[工作台首页](../design-lab/workbench/index.html#home) · [共享对话与内嵌工作流](../design-lab/workbench/index.html#task/042/flow/1) · [团队分析](../design-lab/workbench/index.html#admin) · [本地启动](../AGENTS.md) · [实屏与规范](21-vnext-uiux-spec.md)。对话做唯一主轴，工作流与审签降维为对话内嵌活组件与右侧按需画布；设计基线与正式应用的实现进度分别维护。

## 一、当前生效：vNext 活文档体系（`docs/` 顶层）

后续产品评审、交互设计、前端演进与后端开发均以以下文档为准：

| 序号 | 文档 / 资产 | 职责与核心内容 |
| :--- | :--- | :--- |
| **1** | [产品方案与信息架构](18-vnext-product-ia.md) | 目标与分工、多人协作、成果审签、三类目录与知识资料、团队运行管理、三级空间与企业治理 |
| **2** | **[vNext 专项调研增补 (19-vnext-research-addendum.md)](19-vnext-research-addendum.md)** | 覆盖六大调研专题：非研发构建器、企业模型网关治理、团队多人协同、目录发现与准入、**企业空间/知识库/业务系统语义层对照**，以及面向非技术员工的 **10 场景无引导可用性测试方案** |
| **3** | [技术架构与工程演进](20-vnext-technical-architecture.md) · [系统架构图](architecture/vnext-architecture.svg) | 任务与步骤定位、权限、方案与运行快照、单步恢复、目录准入、监控指标和企业能力 |
| **4** | [交互与视觉规范](21-vnext-uiux-spec.md) | 共用外壳、浅深主题、响应式组件、团队工作流、管理与个人和企业扩展场景 |
| **5** | [团队工作台交互原型](../design-lab/workbench/index.html#home) | 首页、协作会话、分工、待办、审签、三类目录及团队管理。保留[单文件场景演示](uiux/vnext-prototype.html)补充个人空间、企业后台、L2 写回等，团队体验以工作台为准 |
| **6** | **[代码 Review 与 vNext 完整研发 TODO List (22-vnext-roadmap-todo.md)](22-vnext-roadmap-todo.md)** | 全栈代码基线追踪与完整研发清单：覆盖 Phase 1–6 全量模块完成追踪与真实环境验收待办 |
| **7** | **[全功能集中浏览器测试与验收规格书 (23-vnext-browser-test-plan.md)](23-vnext-browser-test-plan.md)** | 工作台原型 WB 走查与正式系统测试分开验收，后者覆盖 4 角色隔离上下文、14 大测试域、**80 条全功能 E2E 用例（`TC-001`～`TC-080`）** 及一键执行提示词模板 |
| **8** | **[对话驱动工作台端到端集成测试 Case (25-conversational-e2e-test-cases.md)](25-conversational-e2e-test-cases.md)** | 面向最新对话驱动方案的 **10 大套件、32 条端到端浏览器验收 Case（`E2E-01`～`E2E-32`）**，含精确 DOM/ARIA 定位器、正负向权限断言、三视口/双主题核验、双模式映射及可直接复制给浏览器 Agent 的执行 Prompt |

---

## 工作树验收

[全功能浏览器验收记录](27-browser-acceptance.md)按 14 个套件列出 80 条正式应用用例、实屏位置、真实 Flash 交付证据、问题修复与三项规则复测。

[正式应用与工作台原型逐屏验收记录](26-workbench-acceptance.md)按 E2E-01 至 E2E-32 区分已联调路径、原型演示和未验证范围，附可复跑命令及实屏预览。

## 二、部署、运维与合规基础目录

| 文档 / 目录 | 说明 |
| :--- | :--- |
| [操作手册 (USER-GUIDE.md)](USER-GUIDE.md) | 部署、模型配置、渠道接入、密钥轮换与日常操作指南 |
| [企业备份与恢复 (17-enterprise-recovery.md)](17-enterprise-recovery.md) | 单企业自部署实例的备份、撤权不复活与恢复演练步骤 |
| `docs/research/` · `docs/evidence/` · `docs/uiux/assets/` | 上游开源许可声明（`NOTICE` 引用）、集成验收夹具（回归脚本引用）与 Lucide 图标素材 |

---

## 三、历史归档目录（`docs/archive/`）

> 以下内容完整保留了 v0.1.0–v0.1.52 的演进历史、前期调研与早期原型；若与顶层 vNext 文档冲突，**一律以顶层 vNext 文档为准**。

| 归档文档 / 目录 | 历史角色与说明 |
| :--- | :--- |
| [archive/16-personal-agent-execution.md](archive/16-personal-agent-execution.md) | 11 款主流 Personal Agent（OpenClaw / Hermes / OpenManus / nanobot / CowAgent / QwenPaw / Work / Cowork / Manus / Kimi / Muse）的 Harness 与 Runtime 深度拆解 |
| [archive/12-enterprise-research.md](archive/12-enterprise-research.md) · [archive/01-research.md](archive/01-research.md) | 早期企业采用背景、开源控制面选型与许可证核查 |
| [archive/10-product-blueprint.md](archive/10-product-blueprint.md) | 历史产品蓝图（v76），已被 `18-vnext-product-ia.md` 收敛取代 |
| [archive/11-technical-blueprint.md](archive/11-technical-blueprint.md) | 历史技术蓝图（v33，第 26.2 节保留 v0.1.52 代码基线记录），已被 `20-vnext-technical-architecture.md` 取代 |
| [archive/14-uiux-design.md](archive/14-uiux-design.md) · [archive/uiux/](archive/uiux/execution-review.html) | 历史交互规格与早期单栏/采购样例原型，已被 `21-vnext-uiux-spec.md` 与团队工作台取代 |
| [archive/architecture/](archive/architecture/agent-kernel/README.md) | 历史单画布全景图与 Agent Kernel 十二页架构图集 |
| [archive/13-acceptance-spec.md](archive/13-acceptance-spec.md) · [archive/15-rebuild.md](archive/15-rebuild.md) · `archive/02–09` | 历史验收规格、合成重建记录与初代原型文档 |
