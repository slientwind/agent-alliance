# Agent Alliance 协作指南

本文件适用于整个仓库。Agent Alliance 面向中小企业，让多人围绕一个交付目标分工，由多个 Agent 按依赖执行，最终由有权限的成员审核、确认交付。默认使用简体中文沟通，沿用所在文件的语言、术语和代码风格。

## 必须执行：产品、技术、交互原型与 AGENTS.md 四方联动

**每次新增、修改、移动或删除四项中的任意一项，都必须检查其余三项。凡受影响的内容，必须在同一次变更中同步修改并验证。** 从原型或本文件发起的变更也适用。联动修改引出新影响时，继续核对，直到四项对同一行为的描述一致。

1. **改前定位。** 从[文档索引](docs/README.md)确认当前基线、评审范围和目标原型。用同一业务场景核对四项，找出涉及的角色、入口、状态、权限、数据和验收条件。
2. **改时同步。** 按下表逐项落实变更。涉及共用概念时，搜索旧名称、旧路径和旧规则，检查其他入口、图示、示例数据、操作手册与验收用例。只改受影响的内容，纯排版或错字修正也要检查其余三项，无实质影响可保留原文。
3. **交付前复核。** 沿同一条用户路径核对正常结果和关键异常。交付说明逐项列出产品、技术、原型、AGENTS.md 的同步位置或无影响的理由，并写明验证结果。若存在冲突或缺项，说明具体差异、阻塞和待决事项，不能将未同步的变更标记为完成。

| 检查项 | 主要入口 | 需要保持一致的内容 |
| --- | --- | --- |
| 产品方案 | [产品与信息架构](docs/18-vnext-product-ia.md) | 用户目标、角色职责、业务规则、术语、功能范围和验收标准 |
| 技术方案 | [技术架构](docs/20-vnext-technical-architecture.md)、[架构图](docs/architecture/vnext-architecture.svg) | 接口与事件、数据归属、状态转换、鉴权、并发、幂等、恢复和指标计算 |
| 交互原型 | [交互规范](docs/21-vnext-uiux-spec.md)及下列对应原型 | 入口与操作、可见范围、文案、状态反馈、异常恢复和演示数据。交互行为有变化时，同步更新规范与可操作页面 |
| AGENTS.md | 仓库根目录本文件 | 长期约束、文档和原型入口、工程约定、验证方法。业务细节放在对应方案中，本文件指向其依据 |

例如，新增“终审交接需接任者接受”时，产品方案写清生效时点，技术方案明确接受前后的权限与并发处理，原型让双方体验待接受、已接受及过期操作，并核对本文件的审签约束与验证要求。仅调整原型间距时，检查业务行为、技术契约和协作规则是否仍适用即可。

## 方案与原型的使用范围

- [团队工作台](design-lab/workbench/index.html#home)是对话驱动的产品交互与全站视觉基线（首页主输入框、共享主对话流与内嵌分工/工作流/审签活组件、右侧按需画布、三类目录与三 Tab 知识资料、团队管理）。导航、组件、浅深主题与响应式行为遵循[交互规范](docs/21-vnext-uiux-spec.md)。改动公共组件时同时核对首页、对话室、目录知识与团队管理，保留单一账号入口。
- 从仓库根目录运行 `python3 -m http.server 8417 --bind 127.0.0.1 --directory design-lab/workbench`，打开 [首页](http://127.0.0.1:8417/#home)、[报价步骤对话室](http://127.0.0.1:8417/#task/042/flow/1) 或 [团队运行分析](http://127.0.0.1:8417/#admin)。原型的 `#admin` 限当前团队，正式企业后台 `/admin` 单独鉴权。演示身份切换只用于走查。
- [单文件演示](docs/uiux/vnext-prototype.html)仅补充企业后台、独立构建器与事件触发器等扩展场景；[调度与多人协作评审稿](docs/24-orchestration-collaboration-design.md)及[采购比价专项原型](docs/uiux/coordination-room.html)保留为专项设计依据（终审交接、L2 写回预览、个人/团队空间切换与三 Tab 知识资料已收编至团队工作台主原型）。避免沿用旧版团队导航和样式。
- [研发清单](docs/22-vnext-roadmap-todo.md)跟踪实现进度，[浏览器验收规格](docs/23-vnext-browser-test-plan.md)与[对话驱动 E2E Case](docs/25-conversational-e2e-test-cases.md)记录测试场景（前者含全栈 `TC-001`～`TC-080`，后者含最新对话工作台 32 条端到端 Case 与 Agent 一键执行 Prompt）。区分已发布行为、当前工作树实现和待评审设计。原型演示数据只用于走查，实际能力以代码和验证结果为据。历史资料见 `docs/archive/`。

## 工程与业务约束

- 开始前查看 `git status --short` 和目标文件的差异，保留已有工作。优先复用现有组件、领域逻辑和接口，避免无关重构、批量格式化和依赖更新。
- `frontend/` 是 React、TypeScript 与 Vite 应用。正式界面与静态原型分别维护。共用导航、主题和组件时，检查浅色、深色、桌面和窄屏，确保键盘可操作、状态可辨认。
- `backend/` 包含 Go API 与 Worker。修改数据结构时在 `backend/internal/database/schema/` 追加有序迁移，保留已应用迁移的内容与校验和，验证历史数据升级和新建库路径。
- 成员职责、Agent 步骤、运行尝试和成果版本分别处理。区分执行成功、内容审核和最终交付。授权、重试、交接与审签须核对当前权限和目标版本，重复提交不得重复产生业务效果。外部写回回执未知时先对账。
- 服务端校验空间隔离、资源访问和代表用户访问业务数据的行级权限。外部写回遵守 L2 预览与人工确认。保护凭据和敏感数据，禁止在代码、日志、截图或提交中暴露密钥、令牌和 `.env.local` 内容。

## 开发与验证

在仓库根目录执行以下命令，按变更范围选择。环境与服务依赖见[操作手册](docs/USER-GUIDE.md)，贡献要求见[贡献指南](CONTRIBUTING.md)。

| 范围 | 操作 |
| --- | --- |
| 本地开发 | 首次运行 `npm ci --prefix frontend`。执行 `make infra` 后，分终端运行 `make api`、`make worker`、`make web`。按需启动 `make tools`、`make preview`、`make retrieval` |
| 后端 | 对修改的 Go 文件执行 `gofmt`，在 `backend/` 中运行 `go test ./...`。数据库迁移对照测试使用独立空白 pgvector 测试库，见 `ALLIANCE_MIGRATION_TEST_DATABASE` |
| 前端 | `npm --prefix frontend run build` 和 `npm --prefix frontend test`。浏览器交互另行走查，多人权限用独立身份上下文验证。团队工作台联调运行 `python3 scripts/smoke-workbench.py`，环境、覆盖范围与实屏见[逐屏验收记录](docs/26-workbench-acceptance.md) |
| 服务与集成 | 在对应 Python 环境中运行受影响的 `connectors/`、`preview/`、`retrieval/` 或 `sandbox/` 测试。跨服务流程按需运行 `make smoke`，预先准备 Docker Compose、`soffice` 和 `pdftotext` |
| 方案与原型 | 检查相对链接、术语、状态和四方联动结果。原型改动用浏览器从实际入口完成关键操作，按 [WB 走查用例](docs/23-vnext-browser-test-plan.md#团队工作台原型走查)与 [对话驱动 E2E Case](docs/25-conversational-e2e-test-cases.md)检查刷新恢复、异常反馈、控制台错误与布局溢出。界面发生可见变化时同步受影响的实屏预览 |

全功能验收按[原始规格](docs/23-vnext-browser-test-plan.md)逐条判定，证据范围和复测记录见[全功能浏览器验收记录](docs/27-browser-acceptance.md)。脚本断言与原业务条件有差异时，保留原预期并单独说明差异。验收规则经确认变更后，在记录里区分首轮与复测，分别写明真实模型请求、受控协议和可核对的产物。

工作台自动回归见[逐屏验收记录](docs/26-workbench-acceptance.md)。原型服务就绪后运行 `node frontend/tests/workbench-prototype.mjs`。正式应用用 `python3 scripts/smoke-workbench.py` 启动隔离的数据库、Temporal 及本地模型、OAuth 与 ERP 替身，验证四个账号的操作。两类结果分开记录，不以模拟回执证明外部系统已写入。

交付前检查 `git diff --check` 和 `git status --short`，单独核对新增文件。报告实际执行的检查、未验证的范围及原因。
