# Agent Alliance vNext 技术架构与工程演进规格

工作树方案 · 2026 年 12 月 15 日

定位：面向企业自部署的多人、多 Agent 协作执行架构（对齐 [协作产品方案](18-vnext-product-ia.md)）

配套资产：[五层高清系统架构图 (SVG)](architecture/vnext-architecture.svg) · [全栈研发路线图 (22-vnext-roadmap-todo.md)](22-vnext-roadmap-todo.md)

---

## 正式应用的执行与统计边界

- 事件命中记录只有项目成员能得到关联项目与运行编号。监控入口要求项目可读、追踪未过期，且当前人为项目所有者或持有有效结构授权。追踪接口独立复核。接入列表仅为草稿创建者返回本人当前版本的活动试用编号，查询与取消复用原任务。
- Office 工具的可选参数 `chart: "column"` 限非母版 XLSX、PPTX。输入为带表头的双列 CSV，含 1 至 40 行数据，禁止用它跳过默认母版。表格锚点改稿仅同步与原文同位置、同内容的单列行。预览容器由 init 回收子进程。
- 迁移 259 补扫符号边界冲突。260 将知识可读性检查限定于固定引用，仍校验空间、权限、有效期、版本、解析结果与片段。261 将通用对话外部动作并入 `monitor_call_facts`，按动作关联账本与最近披露的回执，查询不重复累计，出站前拦截不计入。262 在异步动作首次开始时跳过空旧时间桶。升级与空库实测见[浏览器验收记录](27-browser-acceptance.md)。

- 迁移 263 新增项目只读借用。源空间管理员通过 `/api/spaces/{space}/business/loans` 查询，按授权 UUID 执行 PUT 和 DELETE。同一项目和视图只保留一份未撤销授权，记录期限、视图及连接器版本并审计变更。运行必须晚于授权或与之同时创建，且当前人是执行人及项目成员。列举、访问前后、保存依据与读取历史均校验源团队 OBO 和目标权限。沿用源视图的核定指标，不向其他空间开放连接器接口。
- 迁移 264 将去重键关联到原命中批次。触发器锁内同编号只增加重复投递数，不改变合并窗口或再次调度。新批次 `deliveries = hits + repeated_deliveries`，老批次未知投递数返回空。写回待审批时返回 `approval`，成功须具备审批人及回执。未确认时等待对账，拒绝或失败不可计入成功。
- 通用对话汇总 CSV 时，只从当次请求的独立「字段对应」行读取原列到统一列的显式映射。保留固定来源、版本和原始内容，不接受模型提供的资料替换。按各表表头匹配并由汇总服务校验，歧义和缺列提示重新核对。正式分工步骤沿用原运行的列确认接口。

## 协作任务的执行契约

共享任务沿用项目 ID。人员职责归属于项目，Agent 节点归属于具体方案版本，每次执行绑定一个方案版本。团队空间定义可用知识与业务系统的范围。一次任务从发起到交付按以下契约流转。

| 阶段 | 写入与权限 | 可恢复、可观察的状态 |
| --- | --- | --- |
| 发起 | 在 `POST /api/projects` 传入团队空间和 `collaboration`。其中 `members` 指定成员邮箱及补件或审核角色，`dependencies` 用从 1 开始的步骤编号。只有能在该空间发起项目的成员可提交 | 项目、目标消息、邀请、授权审计和可选初始方案同一事务提交。网页附 UUID 提交键，重复请求返回原项目，内容变化返回冲突 |
| 规划 | 发起人授权一次规划调用。规划器读取已分配的人类职责数量与终审归属，再结合固定资料与可用能力清单，输出分工建议、能力缺口或澄清问题。人工确认后保存方案，也可直接编辑依赖 | 链式计划令每步依赖前一步，独立计划的依赖为空，汇总计划的最后一步依赖全部前序。保存沿用 Agent 修订校验、前序依赖校验和项目修订冲突检测 |
| 执行 | 沿用运行授权、预算和 Temporal 工作流。执行器只收集已声明父节点的成果与固定输入。成员消息可补充任务背景，写消息本身不启动模型 | 工作台从项目快照读取参与人、计划节点和依赖，按相同的方案版本关联运行步骤。项目事件触发重新读取，断线后用快照恢复 |
| 评审 | 沿用版本化成果、反馈和终审交接。内容审核权限与最终确认职责独立，终审变更由受邀者接受 | 快照区分消息作者、步骤状态和当前终审人。审核记录与成果版本共同构成交付依据 |

任务列表使用 `GET /api/collaboration-tasks`，按登录用户的有效项目成员关系筛选，再统计人数与当前方案步骤。团队内已有多人或多步的历史项目也能进入列表。被点名加入的访客通过该列表进入获邀任务。

数据库增量迁移 `241_collaboration_tasks.sql` 给历史项目默认赋值 `collaboration=false`。旧客户端沿用原创建接口。附件独立上传，项目创建成功后可在已有任务中继续处理未完成的资料和方案。幂等键只针对协作任务创建，授权执行沿用已有运行键。

## 团队工作台的实现契约

[工作台原型](../design-lab/workbench/index.html#home)用于验证体验。以下是正式应用的对接要求，实际进度见[研发清单](22-vnext-roadmap-todo.md)。原型在浏览器保存样例、按定时器演示执行，不承担身份认证、任务调度或计费。

### 一个任务，多个入口

| 界面操作 | 数据来源与标识 | 一致性与异常 |
| --- | --- | --- |
| 首页主输入框、全局搜索、协作对话 | 复用用户可见项目集合，按当前空间（个人/团队）筛选后再排序、分页、计数。全局搜索并行聚合对话、已准入 Agent 与空间知识资料；简单 L0 查询可零立项直出，并支持同项目 ID 原地升级多人协作 | 切换身份或空间时清除原范围缓存、关闭订阅并丢弃迟到响应。个人成果移交只发布选定版本的快照，校验源空间所有权、目标成员权及成果可共享性。读取快照时再次检查访问权限和来源状态 |
| 对话改分工 → 确认启动 | 发送目标后保存项目并在共享对话流渲染分工草案卡；用户通过自然语言对话或卡片轻量微调修改方案，确认时校验项目修订、方案版本、依赖无环、角色、资料与能力版本、可用额度 | 运行保存模型主备配置、额度策略版本、能力与输入快照。目录升级和路由编辑只影响后续运行，撤权与当前预算门禁每次调用重验 |
| 共享对话流、内嵌工作流卡、右侧画布、待办 | 正式定位键包含项目、方案版本、步骤序号，追踪执行再带运行和尝试 ID。原型 `#task/042` 进共享对话流，`flow/1` 展开右侧第 1 步子 Agent 画布，`output` 展开右侧成果画布，`activity` 展开成员与记录 | 待办点击按动作类型直达精确卡片或画布。热流按任务主对话流与子步骤分别归并，断线用快照和事件游标恢复。过期链接显示旧版状态与当前入口，禁止将旧操作套到新方案同序号步骤 |
| `@同事` 提问、补件、单步恢复 | 问题归属对话流与指定答复人，补件绑定资料版本。待办按事项标识去重，允许一项任务有多条不同事项 | 重复答复不重复派发。等待资料时释放执行槽，独立步骤继续。补件待办用运行 ID、步骤序号和请求修订号定位。页面核对当前方案、请求及可提交权限，解析失败不回退到同序号步骤。服务端在提交时重验资料版本、原文位置和请求有效性。对 `connection_failed` 的单步重试经 `POST /api/runs/{id}/step-dispatch/recheck` 校验授权、控制修订与等待修订。同一事务写入重试决定和系统消息，同键重放不重复写。重试新建尝试、复用有效输入与兄弟步骤结果，回执不明的外部操作先对账 |
| 成果 Diff 画布、行内批注、终审交接与 L2 写回 | 审核、退回（可选“仅重算汇总”或“退回上游补件”）、行内批注、终审交接与签署均绑定成果版本、操作者、动作及时间；签署后支持归档入知识库与 L2 写回预览确认 | 用预期版本及当前职责做条件写入，冲突时返回最新状态。退回保留原版和意见，新版重审并提供版本差异对比。终审接任前保留原确认人，签署与 L2 写回各自幂等对账 |

当前工作树中 `242–250` 迁移涉及步骤问答与分工、并发与排队、等待原因、操作定位及回执。对接时复用既有记录和版本约束，避免为每个会话另建一份项目。迁移存在仅说明已有对应结构，完整行为需集成验证。

### 工作树接口与快照

- `GET /api/collaboration-tasks?space=…` 与 `GET /api/projects/review-inbox?space=…` 在有效项目成员范围内按空间过滤。保留无空间参数的跨入口查询。团队对话发起人可在无活动运行的需求阶段调用 `POST /api/projects/{id}/collaboration`，校验修订号并沿用项目 ID，重放不重复初始化。
- `POST /api/projects/{id}/steps/{assign|ask}` 绑定方案版本和步骤，改分工还校验项目修订与发起人。协作草案的 `assign` 可同时提交 `contentReviewer`。同一事务锁定项目与审核成员，保留非目标步骤的隐式分工，校验有效任务成员与未决反馈，原子更新补件、期限和审核权，保留终审。已有多名专职审核人时须单独调整。非发起人的草案建议经 `messages` 的 `planSuggestion` 记录，不触发执行。询问以请求 UUID 去重，答复不代替原件。普通文本草案改依赖可保留已指定的协调人。有待答询问时先处理询问。
- `POST /api/projects/{id}/draft` 用 `expected` 和 `planVersion` 校验当前项目与方案。仅限团队协作发起人，先锁项目，再核对步骤数、位置、Agent 修订、依赖和 `options`。替换项须为本团队已发布且可访问的常规文本模型 Agent。模板、检索、工具分支和交付约定保留在完整编辑器。复用 `SavePlan` 保留原资料与偏好版本，在同一事务中复制显式步骤分工，应用可选的 `assignment`、记录回执和审计。任何一项失败均回滚。同修订重复提交返回 409。
- 迁移 254 的 `collaboration_plan_assets` 按项目与方案版本保存场景和内置能力 ID。完整编辑器继续沿用挂载，切到不兼容节点前须先恢复通用协作并取消挂载。Worker 用运行绑定的版本读取配置，校验后才可派发。部署时先迁移并升级 Worker，再开放新入口。旧 Worker 对带配置的方案无法静默跳过能力直接派发。
- 本地解析器只消费目标和本步已捕获的资料，跳过补件全文。表格须有明确列名，按行输出来源位置，限 40 行并限制内容长度。到厂单价采用有理数计算，保留四位小数。解析结果仅进入用户资料上下文，固定的场景与核对规则单独进入提示。无额外外部调用。
- `POST /api/projects/{id}/artifacts/{artifact}/revision-request` 在项目锁内校验审核权、当前方案与成果版本、未决意见、上游和执行资源。提交修改指令及一次调用授权，在同一事务创建反馈和局部运行。相同操作者及幂等键绑定相同请求，复用既有反馈复核流程。审核通过和签署各自校验目标版本与权限。
- `POST /api/projects/{id}/artifacts/{artifact}/return-upstream` 由内容审核人提交当前项目修订、运行、成果版本、直接父步骤、补件人、意见与两次调用授权。锁内重算依赖闭包，仅接受直接父步骤与当前汇总两项，沿用其余分支的来源尝试和版本。相同请求键及内容返回同一运行，异内容或旧版返回 409。批次由审核人授权，沿用计费团队，保留项目发起人与终审人。
- 迁移 [255](../backend/internal/database/schema/255_review_branch_receipts.sql) 将反馈、分支运行和步骤补件请求修订绑定。事务内写入退回意见、待办、通知与调度记录。等待时不调用模型。沿用原件选句与核对流程，派发及采纳答复时复查审核权限，旧 Worker 不可派发新型退回。只在受影响步骤写新版本，汇总产出后反馈进入复核，未重新审核不得交付。
- 对于员工授权的只读查询，溯源元数据仅增加姓名、调用轮次和位置。请求 `GET /api/answers/{id}/business-excerpts/{turn}/{position}?version=…` 时校验当前答复版本、本人身份、项目成员关系、原授权实例、语义视图修订及成果分发权限。仅解密当次成功调用的已过滤结果，仅投影公开或内部视图允许的标量字段，最多 8 行。响应设置 `private, no-store`。拒绝跨人、错版或失效授权的请求，不重查业务系统。项目响应的 `activityReadable` 与进展接口共用审阅和追踪有效期判断。
- 业务连接器可单独加载 `BUSINESS_CA_FILE`，继续校验证书和出站策略。撤销员工授权时在同一事务中写入非空审计详情。已撤销的授权不重复产生审计事件。
- [迁移 258](../backend/internal/database/schema/258_delivery_purchase.sql) 将交付采购申请绑定到交付条目、成果版本及签署人。单独的 ERP 写回策略以 `spec.deliverySupplierField` 指定唯一的字符串写入字段，不暴露为通用 Agent 动作。业务单号为 `PR-{项目 UUID}-v{交付批次}`，与成果版本、随机幂等键分别保存。要求 ERP 可按业务单号读取原值和记录版本。
- `GET /api/projects/{id}/deliveries/{delivery}/purchase` 仅对有终审权的实际签署人返回采购信息。`POST` 同路径校验冻结版本、表格候选、策略和连接器修订，读取原单，复用加密预览。非本人、非最新完整交付、受限来源或已失效版本不能发起。`PUT …/purchase/{mutation}` 携带审批版本、决定和预览幂等键。重复同意不再派发，反向决定冲突。部分唯一索引仅允许拒绝、过期或确定未发送的失败重新预览。
- Worker 领取已批准记录，检查当前授权、原值和版本，写入前再次检查权限。按配置使用服务身份或签署人本人 OBO 身份，携带 `If-Match` 与 `Idempotency-Key`。一旦可能已发送，即使 Worker 中断，也只按原键查询并验证回执。自动对账窗口为七天，超过窗口仍无回执须人工核对。
- [迁移 257](../backend/internal/database/schema/257_team_catalog.sql) 记录团队、候选、版本、摘要、申请快照与处理人。`/api/spaces/{space}/catalog/{kind}` 支持查询、按版本申请和按记录 ID 决策。服务端从[随附元数据](../backend/internal/ecosystem/discovery.json)或非私有来源的已检查记录重建候选。相同申请只记录一次，摘要错配或阻断时拒绝。仅当前团队管理员可准入，需有效且摘要一致的企业核验包，撤回后读取时立即标记失效。随附快照不含执行物或服务凭据。
- 目录点击「立即同步」复用企业管理员的扫描源、出站策略和手动扫描队列。只查询当前操作者的 `GET /api/admin/ecosystem/manual/{id}` 结果。失败或来源停用时保留旧快照，长任务在后台继续。
- [迁移 256](../backend/internal/database/schema/256_team_agent_admission.sql) 冻结团队申请、草稿修订、文本执行版本与构建摘要。`POST /api/spaces/{space}/team-agents/{draft}` 校验本人草稿、当前团队和模型修订。同一草稿修订重放返回原申请，换模型冲突。独立生成文本 Agent，原始对话和 Studio 私有能力不会复制给它。
- `GET /api/spaces/{space}/team-agents` 返回成员可见记录。管理员显式授权调用现有版本验证接口，通过后对 `/{agent}/decision` 提交摘要、试运行 ID 及已核对声明。事务内锁定成员和目标版本，验证最新有效证据属于决策者及对应构建，复用发布校验、发布历史和审计。原有发布入口也拒绝未获准版本。相同决定重放无副作用，退回、换人、换证据或改版后不能覆盖已有决定。团队准入不改变企业管理员身份和其他团队权限。
- 迁移 [251](../backend/internal/database/schema/251_workspace_routing.sql) 在创建运行时记录空间配置修订、默认档主备候选和上限。额度快照供审计。模型网关在每次新预留时按当前上限、空间锁和北京时间自然月核对已结算与预留 Token，使用原结算与释放流程。企业撤销的候选不再调用。月度上限不覆盖另行配置的旧版 Agent 模型资源。
- `/api/spaces/{space}` 下的 `usage-summary`、`workbench` 只聚合项目所属团队的调用，成员仅能打开自己有权查看的项目。 `PUT routing` 要求本空间管理员和预期修订号。企业管理员从原有团队角色接口指定唯一负责人，负责人通过 `PUT roles/{member}` 调整其他在职成员角色，禁止自授或转授负责人。

迁移 [252](../backend/internal/database/schema/252_content_review.sql) 统一内容审核入口、待办收件人与写入权限。存在在职专职内容审核人时，协作项目发起人和最终确认人不能仅凭身份审核通过或直接发起要求修改。没有独立审核人时沿用项目审核授权。应急接管人仍须按接管规则逐项复核。普通终审交接只有在接任人接受后生效。

### 权限与配置边界

- **工作台外壳**。主题偏好与空间业务数据隔离，首次绘制前应用，跨页签同步。原型的 `#admin/*` 表示当前团队，正式企业后台 `/admin/*` 继续单独鉴权。团队管理请求须绑定明确的空间 ID。页面选中状态和角色切换控件均不能作为服务端授权依据。
- **模型和成员**。团队负责人管理授权，团队管理员在企业允许范围内选择默认模型、可选且不同的备用模型、月度 Token 上限。变更记录修订号、操作者及前后值。并发启动按团队与自然月原子预留额度，按唯一用量事件结算、释放余量。回退请求记录实际模型与价格版本，禁止重复扣款。
- **目录**。在线发现、团队创作和开发接入统一按空间、资源类型、来源标识、版本和摘要去重。候选元数据与执行物隔离。管理员核验来源、许可与适用范围后发布指定版本，凭据只保留服务端引用。上游失败返回最近快照及同步状态，禁止自动替换已准入版本。

对有分发读取权限的成员，项目详情按通用运行与最终答复的对应关系返回 `replyTo`，取值为 `general_agent_runs.goal_message_seq`。客户端按消息序号展示首版答复，复用成果正文和引用，不另存一份消息正文。

`POST /api/projects/{id}/collaboration` 接受预期修订号、可选的原指令与分工草案。事务内锁定项目，校验发起人、团队空间、阶段及未结束的运行。可匹配的简单对话复用 `SavePlan` 固定 Agent 版本与依赖。校验失败回滚整次升级，已升级项目重放不再写消息或生成新版本。正文提到姓名不增加成员。个人移交使用独立的 `POST /api/spaces/{id}/promote`，按操作者、源空间与提交键去重。

工作台用 `artifact_comments` 保存批注。正文表格沿用段落编号，在批注中标明首列行名。项目详情的 `recentComments` 按 `artifact_comment_readable` 过滤后取最近 20 条，收到 `comments.changed` 后重取。批注正文不复制到通用消息或模型上下文。新增批注校验预期成果版本，旧版本返回 409。已有评论按独立修订号和当前权限解决或重开，不改变成果内容、版本或审签状态。

### 团队指标口径

首页摘要使用当前团队近 7 天全模型、全 Agent 的同一聚合。运行仪表盘按北京时间自然日选今天、近 7 天、近 30 天。历史筛选按实际请求模型和执行 Agent 取交集，关联运行和成果时分别按运行 ID、成果版本去重。无分母显示「—」。请求明细与任务跳转再次检查可见范围。

| 指标 | 计算与边界 |
| --- | --- |
| Token、估算费用与节省 | 总量为输入加输出，缓存读取已含在输入内。未缓存输入、缓存读取和输出分别乘对应单价，再按价格单位换算汇总。节省为缓存读取量乘普通输入与缓存读取的单价差。账单以实际结算为准 |
| 请求命中率、Token 复用率 | 在有输入的请求中统计读取缓存的请求占比。复用率按缓存读取 Token 总数除以总输入 Token。按原始分子分母汇总，禁止平均每日比率 |
| 使用热力图 | 按请求时间聚合星期 × 6 个四小时时段，区间左闭右开。切换请求次数或总 Token，多周累加。周期外与零用量分开，单元格明细复用同一过滤条件 |
| 任务成功率、审核采纳率 | 成功运行 / 已结束运行，已签收成果版本 / 已审核成果版本。重试请求不增加运行数。保留个人隐式有效率和 L2 写回回执的独立统计 |
| 执行质量 | 首个 Token 等待从发起至首个输出，含重试等待，仅对收到输出的请求计算 P50 / P95。平均任务耗时按已结束运行计算，无人工环节计零人工时长。知识命中按返回可用资料的检索次数 / 检索次数，DLP 按拦截检查次数 |
| 当前协作、月度预算 | 当前工作量按执行分支和人工事项计数，预算按全团队自然月累计。两者均不随历史图表筛选缩小，保留原始团队授权范围 |

迁移 `253_workspace_quality.sql` 为团队检索增加运行与轮次唯一的命中记录，只记时间及是否命中，省略查询和资料内容。DLP 只统计阻断，脱敏放行单独处理。模型请求按操作键关联计费快照，避免同一时刻的多个请求重复计费。执行 Agent 取运行时版本，审核版本按实际产出运行归属，签收以交付清单为准。

## 1. 核心架构演进总览

在已落地的 **通用 Agent Loop、Docker Compose 断网隔离沙箱、内部 6 档位 LLM Gateway、冷热分离 SSE、团队多人协同与生态定期扫描** 基础上，vNext 1.2 针对企业真实生产纵深补齐 **六大企业级底座引擎**：

| 企业纵深领域 | 核心工程痛点 | vNext 1.2 架构解法 |
| :--- | :--- | :--- |
| **空间隔离与资产继承** | 员工私人探索与部门正式资产混杂；员工转岗/离职时要么泄露私聊隐私、要么带走部门配置导致断档 | 建立 **`Personal Space / Team Space / Company Commons` 三级容器模型**；会话自动装配当前空间上下文；离职交接严格执行**个人空间隔离封存 + 团队空间事务级平移** |
| **企业知识库与混合检索** | 单次传附件或单篇文档拉取无法承载企业制度库；跨页表格被切碎、新旧制度打架、不知道员工搜不到什么 | 升级**文件夹/空间级增量同步 + 版面/表格保真切分 + `BM25 + BGE 向量 + Cross-Encoder Rerank` + 实时 ACL/失效阻断 + 知识缺口与冲突雷达** |
| **ERP/CRM/电商与数仓打通** | 大模型裸写 SQL 极易猜错字段算错毛利；共用 AI 易引发越权查他人客户；AI 误写回核心系统风险不可控 | 构建 **Business Connector Hub + 受控业务语义视图（Semantic Layer）+ OBO 用户级行权限透传 + 读 L0 / 写 L2 两阶段变更预览与幂等回执对账** |
| **术语口径与交付格式标准** | 内部黑话缩写搜不到、各部门指标公式不一；沙箱生成的 Word/PPT/Excel 不符合公司红头/VI 模板 | 引入**企业黑话与指标口径中心（Glossary & Metric Hub）**双路注入检索与取数；沙箱只读挂载**官方品牌交付母版库（Brand Kit）**原生套版生成 |
| **业务事件主动唤醒** | 仅有聊天被动响应与固定 Cron 定时，无法在电商差评激增、CRM 大单创建、库存告急时第一时间介入 | 新增 **Event Trigger Gateway**（Webhook 验签 + 防抖去重 + Temporal 唤醒对应团队空间 Agent 备好处置草稿并推飞书拍板） |
| **外部 DLP 脱敏与回归体检** | 打通真实客户与底价数据后，调用外部商业 Agent 存在泄密隐患；切换网关主力模型缺少业务准确性验证 | 在 `policy` 边界内置 **DLP 敏感识别与可逆令牌脱敏网关**（内畅外严）；新增 **Golden Eval 回归体检工作流**护航模型与知识升级 |

---

## 2. 总体系统架构全景

沿用**单企业独立自部署实例**拓扑（Docker Compose 首发，K8s 可选），所有知识、业务连接凭据与审计账本均留在企业内网可控边界内：

```mermaid
flowchart TB
    subgraph Clients["01 · 多端入口与事件触发层"]
        Web["双主题对话工作台 · 首页主输入框 / 共享对话流 + 内嵌工作流卡 / 成果画布<br/>三类目录与三 Tab 知识资料 · 团队管理 · 个人空间与企业后台"]
        IM["企业 IM 移动协同<br/>飞书 / 钉钉 / 企微 / Slack"]
        Hooks["业务事件 Webhook & Open API<br/>ERP / CRM / 电商异常事件主动唤醒"]
    end

    subgraph ControlPlane["02 · Go API 控制面与空间治理"]
        SpaceAuth["Space & Identity Guard<br/>个人/团队/全企三级空间 · OIDC · OBO 行权限 · L0-L2 门禁"]
        StreamHub["Hot/Cold SSE Gateway<br/>多人热流广播 + 冷事实游标重放"]
        Collab["Team Collaboration & L2 Gate<br/>步骤分工与问答 / 版本审签 / 写回确认"]
        StudioEval["Conversational Studio & Eval<br/>左聊右测 + 标杆反推 + 黄金回归体检"]
        TeamAPI["团队管理 API · 成员授权 / 模型配置 / 运行分析"]
        AdminAPI["Enterprise Admin API<br/>监控大盘 / 模型网关 / 连接器 / DLP / 公私分离交接"]
    end

    subgraph RuntimePlane["03 · Go Worker 执行面 + Temporal"]
        Temporal["Temporal Server<br/>持久工作流 + Cron 定时 + Webhook 事件调度"]
        Loop["General Agent Loop<br/>空间上下文自动装配 / AdvanceTurn / ExecuteTool"]
        KBEngine["Hybrid RAG & Gap Radar<br/>表格保真切分 / BM25+向量+Rerank / 口径改写 / 缺口聚类"]
        Gateway["Internal LLM Gateway<br/>6 档位路由 / 主备 Fallback / 微元计价（不对外发 Key）"]
        Crawler["Ecosystem Scanner<br/>Agent、工具、Skill 源扫描 + 许可与安全体检"]
        DLPHub["External Adapter Hub + DLP Guard<br/>Dify/Coze/A2A/Webhook + 可逆脱敏掩码 + 边界监控"]
    end

    subgraph ToolPlane["04 · 隔离沙箱、企业知识与核心业务连接层"]
        Sandbox["Docker Compose 断网沙箱池<br/>Python / 图表 / 套用官方 Word·PPT·Excel 母版"]
        BizConn["Business System & Semantic Hub<br/>金蝶·用友·SAP / CRM / 抖店·千牛 / 只读数仓语义视图"]
        DocSync["多源知识增量同步器<br/>飞书 / 钉钉 / Confluence / SharePoint"]
        Trusted["高可信确定性工具<br/>DuckDB 财务复算 / 隔离预览容器"]
    end

    subgraph DataPlane["05 · 数据、密钥与可观测底座"]
        PG["PostgreSQL + pgvector<br/>空间隔离 / 混合索引 / 口径词典 / L2 幂等写回账本 / 预聚合监控"]
        Obj["私有内容寻址对象卷<br/>资料原件 / 官方品牌母版 / 产物快照 / SHA-256 Skill"]
        HotBus["HotStreamBus & Vault<br/>进程内/Redis 加密热流 + AES-GCM 多版本密钥库"]
        OTel["可观测与合规账本<br/>OTLP Trace / 双轨有效率 / DLP 审计 / 飞书告警"]
    end

    Web & IM & Hooks --> SpaceAuth
    Web <--> StreamHub
    SpaceAuth --> Collab & StudioEval & TeamAPI & AdminAPI & Temporal
    TeamAPI --> PG & OTel
    Collab --> PG & Temporal
    Crawler --> PG & Obj
    Temporal --> Loop & Crawler & DocSync
    Loop --> KBEngine & Gateway & DLPHub
    Loop --> Sandbox & BizConn & Trusted
    KBEngine & DocSync --> PG & Obj
    BizConn --> PG & OTel
    Loop --> PG & Obj & HotBus & OTel
```

---

## 3. 核心子系统技术设计

### 3.1 通用 Agent Loop 与空间上下文自动装配
保留 `harness`（纯决策）与 `runtime`（事务/权限/账本/I/O）分层：
1. **统一模型调用契约**：原生支持 `ModelTier`（`default | fast | reasoning | vision | image | embedding`）、`tool_calls`、`reasoning_content` 与精确微元核算（`PromptTokens / CompletionTokens / CachedPromptTokens / CostMicroCny`）。
2. **空间上下文自动装配（`AdvanceTurnActivity`）**：
   每次进入回合前，按当前会话所属 `space_id` 实时复核成员访问权，并按优先级自动装配上下文：
   `任务短期工作集 → 当前空间（个人知识夹 或 团队共享知识库 + 团队业务数据视图 + 团队术语口径 + 团队红线规则 + 默认交付母版）→ 全企公共底座（Company Commons）`。
3. **停滞检测与安全压缩**：比较 `hash(tool_name + normalized_args + source_revisions + unresolved_objects)` 防死循环；压缩时成对保留 `tool_call/result` 与来源页码锚点，资料或空间撤权后自动触发加密摘要重建。

### 3.2 Docker Compose 断网隔离沙箱与 MCP 层
- **沙箱隔离（`deploy/application.yaml`）**：运行于独立断网网络 `sandbox-internal: internal: true`；只读挂载 `/workspace/inputs:ro` 与当前空间品牌母版 `/workspace/templates:ro`，可写输出 `/workspace/outputs:rw`；只读根、`cap_drop: [ALL]`、零凭据注入、硬限 CPU/RAM/60s 超时。
- **MCP Client Hub**：支持 `Streamable HTTP` 与 `SSE`，工具按空间/团队授权注入，凭据由 `Vault` 代填，区分只读 `L0` 与外部写入 `L2`。

### 3.3 内部全局模型网关（Internal LLM Gateway）
- **职责红线**：仅服务平台内置 Personal Agent、员工自然语言自建 Agent、混合检索重排/向量与构建器推理；**绝不向外部 Agent 签发代理 Key**。
- **核心表结构**：`model_providers`、`model_catalog`（版本化微元单价表）、`model_tier_routes`（6 档主备与 3s 熔断降级）、`budget_policies`（企业 / 团队空间 / 成员三级月度静默扣减与 80%/100% 告警）。

### 3.4 外部 Agent 多协议适配层（Adapter Hub）
- 内置 `openai_compat`（含 **Dify / Coze / FastGPT / LangGraph** 模板）、`a2a_jsonrpc`、`async_webhook` 与 `mcp_server`。
- 动态出站域名白名单 `outbound_host_allowlist` + DNS/IP SSRF 防护；自动注入 `X-Alliance-Run-Id / traceparent` 并解析可选 `usage` / `X-Alliance-Trace-Url`（未上报记 `undisclosed`）。

### 3.5 左聊右测对话式构建器（Conversational Studio）
- Meta-Agent 接收自然语言 + 1–3 份标杆样例（仅提炼大纲/列结构/风格，剥离原始敏感业务行），支持右侧试聊「指哪改哪」生成增量 `Patch Diff`；支持 `personal（零审批即用）/ team（绑定团队空间共享）/ enterprise（冻结依赖清单审批上架）`。

### 3.6 热冷分离 Web SSE 架构
- **冷事实（PostgreSQL）**：关键状态变迁落库并由 `LISTEN/NOTIFY` 唤醒游标重放；
- **热流（`HotStreamBus`：单机进程内 PubSub / 多副本加密 Redis Streams）**：承载 Token/思考 Delta、在线头像栈、行内评论与沙箱日志，零高频轮询写放大。

### 3.7 企业级预聚合监控与团队分析
- 采集轻量隐式正向信号（下载/复制/👍/深化追问）计算 `lightweight_effective_rate`，与按人工签收计算的 `collab_approval_rate` 分列聚合至 `monitor_agent_hourly_stats` 与 `monitor_model_hourly_stats`，L2 回执单独审计。团队分析按[团队指标口径](#团队指标口径)聚合，请求、版本、当前工作量分开读取。

### 3.8 团队多人实时协同引擎
- 单人线程零迁移升级多人任务（`task_participants`：`owner / contributor / reviewer / approver`）；共享 Canvas 支持表格行/段落锚点评论（`artifact_comments`）、`@同事` 推飞书待办、`@Agent` 局部重算及 `expected_version` 乐观锁防覆盖。

### 3.9 正规生态定期扫描与受控加载引擎
- `EcosystemScanWorkflow` 定时拉取官方 MCP Registry、主流 `SKILL.md` 仓库、A2A 目录与企业内网 Git，在隔离容器完成许可证分类与静态安全体检；按资源类型保存候选和准入记录。批准的 Skill 包按 **SHA-256** 固化至 `/data/objects/skills/`，工具与外部 Agent 固定受控连接及版本引用。

---

### 3.10 三级空间管理与公私分离交接引擎（v1.2 新增）

1. **核心数据模型**
   - `spaces(id, kind, owner_member_id, team_id, slug, name, description, custom_instructions, default_template_id, archived_at)`：
     - `kind = 'personal'`：每位在职成员自动拥有唯一默认个人空间，严格校验 `actor == owner_member_id`（管理员审计接口亦默认不可读取个人空间会话正文与私有知识夹）；
     - `kind = 'team'`：对应部门或跨部门专项作战室，挂载共享知识库、业务连接器视图、术语口径、母版与共享任务；
     - `kind = 'commons'`：全企唯一公共底座空间，按可见部门范围向全体在职成员提供只读制度、全局术语与公司官方母版。
   - `space_members(space_id, member_id, role, granted_by, created_at)`：支持 `space_admin`（空间自治管理员）、`member`（空间正式成员）、`guest`（跨部门受邀协作者，仅访问授权子集）。
   - **一键流转事务（Promote to Team Space）**：支持将个人空间的草稿成果或私有 Agent 通过拷贝新不可变版本发布至目标 `team` 空间，自动剥离未显式勾选的个人私密对话上下文。
2. **公私分离的岗位交接事务（升级 `identity/offboarding.go`）**
   - 调岗（移出某 `team` 空间）或离职（`departed_at` 置位）时，在同一 PostgreSQL 串行化锁事务中分流处理：
     - **个人空间资产**：立即吊销其登录会话与外部 OBO 令牌，个人空间私聊与个人草稿置为 `sealed_private` 并按企业合规保留期自动清理，不移交给继任同事；
     - **团队空间资产**：将其在目标团队空间名下的 `kb_documents` 维护权、`business_connector_bindings`（切换为继任者或服务账号授权）、`event_triggers`、`automation_schedules`、`team` 级 Agent 及未结审签单原子平移给已在该空间的继任成员。

---

### 3.11 企业知识库、权限感知混合检索与知识缺口雷达（v1.2 新增）

将现有 `knowledge/`、`knowledgesync/` 与 `retrieval/` 升级为完整的企业级 RAG 底座：

1. **多源目录级增量同步与版面保真解析**
   - `kb_collections(id, space_id, name, sync_provider, remote_root_id, sync_cron, acl_mode, last_synced_at)`：将 `knowledgesync` 从单文档 ID 扩展至飞书知识空间/文件夹、钉钉文档库、Confluence Space、SharePoint/S3 前缀的增量树同步（基于远端 `revision / etag` 仅重算变更文档）。
   - `kb_documents(id, collection_id, space_id, title, doc_status, effective_from, effective_until, authority_level, source_acl_principals, current_object_hash)`：明确维护 `active（现行有效）/ archived（历史归档）/ deprecated（已作废）`。
   - **结构与表格保真切分（`kb_chunks`）**：解析器提取章节面包屑路径（如 `采购制度 > 第四章 比价标准 > 4.2 免招标情形`），对跨页表格与多 Sheet Excel 保持表头与行记录结构完整注入切块，扫描件自动走内置 OCR 管线。
2. **三路混合检索 + 术语改写 + 实时 ACL 复核**
   - **检索前改写**：自动匹配当前空间与全企底座的 `enterprise_glossary` 同义词/缩写扩展查询词；
   - **混合召回与重排**：并行执行 PostgreSQL 全文/BM25 检索（精准命中型号、单号、法条号）与 `pgvector` BGE-M3 稠密向量检索，融合 `authority_level` 与生效期衰减（自动排除 `deprecated` 文档），经本地 Cross-Encoder Rerank 输出 Top-K 证据块与精确页码/行号锚点 `citation_anchor`；
   - **双阶段权限门禁**：SQL 召回阶段强制带 `space_id` 与 `source_acl_principals` 过滤；注入模型前再次实时复核源文档未撤权、未作废。
   手动补录走 `POST /api/spaces/{space}/knowledge/documents`。服务端在事务内锁定空间并验证团队管理权或个人所有权，按需创建「补充资料」手动目录。名称限 60 字，正文限 100 KiB。首写在同一事务保存纯文本版本、切片、关键词索引和审计记录，返回 201 后即可按词检索。向量索引仍由后台处理。按空间、提交人及 UUID 格式的 `Idempotency-Key` 去重。同内容可见时重放返回 200，内容变化或原文不可用返回 409。列表、检索和引用下载各自校验读权。

3. **知识缺口与制度冲突雷达（Knowledge Gap & Conflict Radar）**
   - `kb_gap_events` & 定时聚类任务：当知识检索最高 Rerank 分数低于阈值或模型判定“现有知识库无依据”时，对问题做去隐私化清洗（剥离人名/金额/单号）后按语义向量聚类生成 `kb_gap_clusters(space_id, topic_summary, ask_count, sample_masked_queries, assignee_id, status)`；
   - **冲突巡检**：入库或周期扫描时检测同一空间内两份 `active` 文档在同一实体/阈值上的矛盾表述（如两份差旅文件对住宿上限描述不一致），写入 `kb_conflict_alerts` 供空间管理员一键消歧。

---

### 3.12 企业业务系统打通、语义层与 L2 写回对账引擎（v1.2 新增）

1. **统一连接器与四类驱动（`internal/bizconnectors` + `connectors/`）**
   - `business_connectors(id, space_id, category, driver, name, endpoint, auth_mode, vault_secret_id, health_status)`：
     - `saas_pack`：预置 **ERP**（金蝶云星空、用友 BIP、SAP、聚水潭/旺店通）、**CRM**（纷享销客、销售易、Salesforce、飞书客户）、**电商/工单**（抖店、千牛、京东、Shopify、有赞、售后工单）标准读写操作集；
     - `readonly_sql`：支持 MySQL / PostgreSQL / ClickHouse / StarRocks 只读连接，SQL 执行器内置 AST 语法树强校验（仅允许 `SELECT`，强制附加 `LIMIT` 与 `5s` 查询超时，拒绝系统表探测）；
     - `openapi_rest`：导入 Swagger/OpenAPI 3.0 Schema 自动映射受控工具；
     - `browser_rpa_readonly`：内网老系统受控只读表格采集。
2. **受控业务语义层与企业术语口径中心（Semantic Views & Metric Hub）**
   - `enterprise_glossary(id, space_id, term, aliases, definition, metric_formula, verified_by)`：统一管理企业黑话缩写与核心经营指标公式；
   - `semantic_data_views(id, connector_id, space_id, view_name, business_desc, allowed_dimensions, verified_metrics_json, rls_column_mapping)`：向通用 Loop 暴露业务可读的数据视图而非底层百张裸表；每次取数返回结果自动附带结构化 **`QueryProvenance`（数据源、语义视图名、时间范围、注入的行权限与口径公式）** 渲染为对话内「取数口径说明卡」。
3. **身份透传行级权限（OBO / RLS）与 L2 两阶段幂等写回**
   - **读操作（L0 直达）**：支持员工级 OAuth2 On-Behalf-Of 令牌或将平台认证的 `member_email / employee_no / dept_code` 强制绑定到查询过滤谓词（RLS），模型无法篡改过滤条件；
   - **写操作（L2 强制门禁）**：所有写回业务系统的动作统一落入 `pending_system_mutations(id, run_id, space_id, connector_id, action_name, target_record_key, before_snapshot, proposed_after, idempotency_key, status, approved_by, external_receipt_no)`：
     1. Runtime 生成变更对比预览卡并挂起 Workflow；
     2. 有权责任人在桌面或飞书卡片核对“原值 → 新值”后点击确认；
     3. Worker 携带唯一 `idempotency_key` 调用下游 ERP/CRM/电商写接口，记录返回的正式业务单号 `external_receipt_no`（超时未知状态自动走查询对账，绝不重复下单或重复退款）。

---

### 3.13 官方品牌交付母版引擎（Corporate Templates & Brand Kit）

- 新增 `corporate_templates(id, space_id, doc_type, name, object_hash, theme_palette_json, slot_manifest_json, is_default)`（支持 `.pptx` 演示母版、`.docx` 公文/合同红头模板、`.xlsx` 标准财务/比价样表）。
- 沙箱执行文档生成任务时，Runtime 将当前空间默认或用户 `@` 指定的母版文件按只读方式挂载至 `/workspace/templates/`，内置模板渲染辅助库直接基于母版母页（Slide Layouts / Word Styles / Excel 公式表头）填充内容，确保字体、配色、页眉 Logo 与版式 100% 合规。

---

### 3.14 业务事件驱动唤醒网关（Business Event Triggers）

- 新增 `event_triggers(id, space_id, name, connector_id, webhook_path_token, hmac_secret_vault_id, event_filter_cel, dedup_key_expr, cooldown_sec, agent_id, notify_targets, enabled)`。
- **执行链路**：外部 ERP/CRM/电商推送 Webhook → `POST /api/webhooks/events/{token}` 验签校验 → 提取业务事件去重键与冷却时间窗（防风暴刷屏）→ 启动对应团队空间的 `GeneralAgentWorkflow`（自动拉取知识库 SOP 与关联系统详情）→ 产出分析简报或 L2 写回预览单 → 推送飞书/钉钉交互卡片供负责人一键审批。

---

### 3.15 DLP 敏感数据脱敏护栏与企业黄金回归体检（DLP & Eval Suite）

1. **内外分级的 DLP 敏感护栏（扩展 `internal/policy`）**
   - 内置高性能 `DLPScanner`：结合正则校验和（身份证校验位、银行卡 Luhn、手机号、邮箱）、企业自定义敏感词表（底价字段、未公开代号）及知识库/语义视图的密级标签（`public / internal / confidential / secret`）；
   - **执行策略**：发往企业内网自托管/签约专有网关的模型与断网沙箱按空间权限正常流转；一旦目标为 `Purpose == external_agent`（第三方外部商业 Agent）或跨空间公开导出：
     - `confidential` 数据默认启用**可逆占位符脱敏（Reversible Tokenization）**：出站前将敏感实体替换为 `[CUST_NAME_1]`、`[MOBILE_1]`（映射表加密暂存于当前 `run_id` 内存/PG 作用域），外部返回后在平台内还原展示；
     - `secret` 级数据默认直接阻断外发或强制要求管理员 L2 放行，全量记入 `dlp_egress_audit_logs`。
2. **企业黄金回归体检引擎（`internal/evalsuite`）**
   - `eval_suites(id, space_id, agent_id, name)`、`eval_cases(id, suite_id, input_prompt, fixture_files, expected_facts_json, numeric_tolerance)`、`eval_runs(id, suite_id, candidate_model_id, pass_rate, avg_latency_ms, diff_report_json)`；
   - 支持从团队空间真实满意对话一键脱敏转为体检用例；管理员在切换模型网关主模型或大改知识库前，由 Temporal 并发跑批体检并输出回归对比报告。

---

## 4. 分阶段演进路线（承接已完成底座，推进企业纵深）

下表保留原阶段划分。团队工作台新增的对接范围见[团队工作台落地清单](22-vnext-roadmap-todo.md#团队工作台落地清单)，交付状态按该清单单独验收。

| 阶段 | 状态 | 核心交付范围 | 关键验收门槛 |
| :--- | :--- | :--- | :--- |
| **Phase 1–4 · Personal Agent 与协同/生态底座** | **核心代码已就位**（持续实测加固） | 内部 6 档位 LLM Gateway、预聚合监控与双轨有效率、早期桌面工作区、团队拉人协同与行内评论、通用 Agent Loop + Docker Compose 断网沙箱 + MCP、冷热分离 SSE、左聊右测 Studio、多协议外部接入与生态定期扫描市场 | 供应商真实账单对齐、IM 企业租户实测、沙箱断网隔离压测持续通过 |
| **Phase 5 · 三级空间、企业级混合知识库与标准资产库** | **本轮新增规划** | 落地个人/团队/全企三级空间与侧栏切换器、公私分离调岗/离职交接；升级目录级多源知识增量同步、表格保真切分、`BM25+向量+Rerank` 混合检索、页码溯源、知识缺口与冲突雷达；上线企业术语口径库与官方 Word/PPT/Excel 交付母版引擎 | 个人空间私密零越权；跨页表格与制度问答召回准确率 ≥ 90%；撤权/作废毫秒级阻断；沙箱输出 100% 套用公司母版 |
| **Phase 6 · ERP/CRM/电商连接语义层、事件唤醒、DLP 与回归体检** | **本轮新增规划** | 上线金蝶/用友/CRM/抖店/只读数仓连接器与业务数据语义视图、OBO 行级权限、L2 两阶段幂等写回确认卡；上线业务事件 Webhook 主动唤醒；落地外部 Agent 可逆 DLP 脱敏护栏与黄金回归体检集 | 销售 A 零可能查出销售 B 客户数据；L2 写回 100% 幂等无重单；外部调用敏感字段 100% 脱敏留痕；换模型前一键输出体检对比报告 |
