# 全功能浏览器验收记录

2026 年 12 月 15 日 · [原始规格](23-vnext-browser-test-plan.md) · [工作台逐屏回归](26-workbench-acceptance.md)

**14 个套件，80 条桌面 Web 用例已执行。** 首轮按原规格记录 77 PASS、3 FAIL。完成 TC-043 的借用功能、TC-067 的投递计数与审批状态修复，并按确认后的 TC-072 预算规则复核。最终 80 条脚本断言通过。下方 PASS 指本次覆盖的业务路径，单独列明未实测的细项。受影响路径分批复测，未在最后一次构建上重新初始化整套实例。

## 执行环境和证据

- 在隔离 Compose 实例上通过 Chromium 访问正式前端、API、Worker、PostgreSQL 和 Temporal。管理员、Alice、Bob、Charlie 各用独立 Playwright 上下文。浏览器交互外，脚本与数据库辅助准备数据、核对计数与回执。
- 本次汇总仅限桌面 Web，1440 × 900 下共 173 次布局采样，最大横向溢出 0 px。复核后无未预期脚本或控制台异常。TC-078 调岗成功返回 204 后，旧会话读取项目及身份接口均为 401，认定为预期撤权。首轮窄屏记录仅作历史存档。
- 常规套件按 §0.1 使用受控模型协议，含流式、工具、视觉、图像和故障返回。OAuth、外部 Agent、ERP、邮件使用测试服务。未向实际业务系统写入或投递邮件。仅下述额外验证调用了真实模型。
- 本地打开 `artifacts/qa23/report.html` 查看逐条截图。记录位于 `artifacts/qa23/cases/TC-NNN.json`。表中实屏前缀对应 `artifacts/qa23/screenshots/前缀-desktop.png`，原始日志、测试会话和完整截图集不入库。

## 真实 Flash 工具调用

在单独的空白实例上通过正式 Web 提交合成数据，唯一真实模型为 `deepseek-flash`，请求发往 `https://api.deepseek.com/v1`。除 TC-013 的一次短对话外，还跑了两次双 CSV 交付。下表按实际网关尝试关联结算记录，缓存命中已包含在输入中。没有读取供应商账单，短对话未取得独立的用量明细。

| 桌面交付 | 成功模型请求 | 输入 Token | 输出 Token | 其中缓存输入 | 最终状态 |
| --- | ---: | ---: | ---: | ---: | --- |
| 首次提交两份异构 CSV | 8 | 18,003 | 2,458 | 15,360 | 反复尝试统一字段，两份文件虽生成，运行达到上限，未收到最终答复 |
| 修复后在请求中明确三组字段对应 | 4 | 7,219 | 1,512 | 5,376 | 运行完成，五次工具动作全部成功，三份文件已下载并解析 |

[真实 Flash 桌面实屏](evidence/browser-20261215/TC-015-real-tool-1440.png)中，Agent 两次读取原文，随后汇总 CSV、生成 Excel 和 PowerPoint。原始 6 行中排除 2 行待审核数据，纳入负数冲红。四表核对工作簿合计 195.25 元，两份图表均为 EAST 105.25、WEST 90.00。两个运行共 29,192 个 Token。复测显式提供了原表列与统一列的对应关系，未验证无提示自动对齐，也未把原失败运行计为成功。正式分工的原运行续算见 TC-016。

## 三项首轮差异与处置

| 用例 | 首轮差异 | 按确认规则复验 |
| --- | --- | --- |
| TC-043 | 只有本空间和全企资源，无法授权到指定项目 | 新增项目、只读视图和期限约束。员工仅见本人所在部门数据。第二次取数发出前撤销，源端新增请求 0，旧结果不可见，再授权也不恢复。[撤权实屏](evidence/browser-20261215/TC-043-loan-revoked-desktop.png) |
| TC-067 | 同编号重投被去重，无法展示三次投递。待审不能算作完成 | 分列投递 3 次、去重命中 1 次。旧批次不推算历史重投。审批前无写入，受控 ERP 返回一笔回执后才完成。[待审实屏](evidence/browser-20261215/TC-067-event-wait-approval-desktop.png) |
| TC-072 | 首轮要求项目预算追加解除团队模型月度门禁 | 确认保留企业管理员单独管理模型额度。项目额度从 10 增至 13.01 元，模型仍被拦截。通过管理员接口恢复模型额度后新对话成功，未向项目审批人增授权限 |

## 问题定位、修复与复测

| 关联用例 | 操作与现象 | 根因及修复 | 复测 |
| --- | --- | --- | --- |
| 006、008、012 | 拒绝深链后重复打开原项目，撤权后仍请求旧空间，折叠侧栏定位不稳定 | 路由快照落后于地址栏，空间状态未失效。跳过旧路由，清空旧空间，补全导航可访问名称与展开状态 | 直达拒绝后安全返回，切换、刷新和键盘导航通过 |
| 015、025 | 下载图表缺失或按行改稿后表格仍是旧值 | Office 导出增加受限的双列柱状图输入，表格修订只同步与原文精确匹配的单列行 | 检查下载文件结构、数值与版本，原母版保持不变 |
| 015、048 | 连续预览后出现 422 | LibreOffice 子进程未回收，容器 96 个进程名额中曾有 89 个僵尸进程。为预览服务启用 init | 连续转换同一 XLSX 24 次成功，每次 4 个进程、0 个僵尸 |
| 019、069 | 分次添加图片后超限仍可进入发送流程 | 对话和独立服务入口共用累计校验，整批拒绝超限选择 | 5 张、单张超 3 MiB 和总量边界已核对 |
| 021 | 删除绑定偏好后旧方案仍可点击执行 | 补充失效标记，阻止旧方案确认并提示重新选择或取消采用 | 重新保存后可执行，其他人看不到私人偏好 |
| 031、033 | 归档增多后固定知识校验变慢 | 重复计算无关归档。迁移 260 限定到引用版本，保留权限、有效性、解析状态和原片段校验 | 同一接口两次采样从 10,281 / 8,274 ms 降至 565 / 427 ms，仅为本地样本 |
| 035 | 使用 ≥、≤ 的制度未识别边界冲突 | 统一符号与文字边界，迁移 259 重新扫描存量数据 | 两份原文与确认结果可查 |
| 057 | 刷新后找不到异步测试，页面缺少取消操作 | 接入列表仅向创建者返回对应草稿的活动测试，按适配器能力提供取消 | 查看进度并取消，受控远端返回已取消 |
| 058 | 外部调用有回执但大盘不增长 | 聚合遗漏通用对话动作。迁移 261 按动作选用已披露回执，262 忽略首次启动的空旧时间 | 测试实例重启 Worker 触发汇总，Token 从 14,142 到 14,160，未披露从 3 到 4。拒绝出站不计数 |
| 067 | 管理者点击命中记录进入无权访问的项目 | 触发器管理权与项目读取权分离，非成员不返回项目与运行跳转标识 | 非成员可见合并状态，成员打开对话，审批人确认一次写回 |
| 074 | 重选同一空间导致预检结果消失 | 同值选择不再清空预检状态 | 两次预检报告均可比较 |
| 075–077 | 整数带六位小数触发白屏，部分队列条目点开无权访问 | 金额按精确小数转换，服务端结合项目成员、所有者或有效结构授权及追踪有效期判断入口 | 金额按微元对账，受限账号看不到无效追踪入口 |

## 验证边界

- TC-015 的通用对话不提供任意 Python 执行。浏览器验证文件生成和预览，断网在同一实例的隔离容器内单独验证。图表限非母版输出，PPTX 使用原生图表缓存，不含可打开的嵌套 Excel 工作簿。
- TC-038 通过配置端与 API 验证非法关系标识被拒，未进入下游。另跑 TestReadSQLBindsValuesAndCapsRows，四种数据库方言的参数绑定与行数上限单测通过。未用真实慢查询实测 5 秒超时，也未在浏览器中单独触发底层 AST 路径。TC-055 使用本地测试地址，没有访问云元数据服务。
- TC-045 纠偏写入 S 池，公式回放使用已核准的库存指标 `sum(quantity)`，不据此认定未配置的净毛利公式已召回。TC-067 复测验证计数、权限、审批和写回，未独立评价生成报告对 SOP 的引用质量。TC-019 的选区比较使用受控图像服务，不评价真实模型画质。
- 前端构建和 35 项单测、五组浏览器夹具、Go 全量测试、八组独立 PostgreSQL 测试（含空库与升级）、连接器四项定向测试通过。构建仍有大包提示，Go 1.27 的 sonic 兼容提示未导致失败。
- 正式工作台另跑 `python3 scripts/smoke-workbench.py`，四种宽度各 14 屏。静态原型初测按原规格执行。追加的跨团队借用用例仅执行 `frontend/tests/workbench-prototype.mjs` 的桌面路径，1440 宽通过。原型仅演示工作台，不含正式接入向导、网关和真实文件处理。架构图的服务边界未变化。

## 逐条结果

| 套件 | 用例 | 判定 | 关键证据 | 实屏前缀 |
| --- | --- | --- | --- | --- |
| 01 初始化与登录 | TC-001 | PASS | 初始化拒绝短密码与错误凭证，成功后刷新不再引导 | `TC-001-initial-setup` |
| 01 初始化与登录 | TC-002 | PASS | 首次设置返回 201，六档受控配置生效，生成三份限时邀请 | `TC-002-setup-receipt` |
| 01 初始化与登录 | TC-003 | PASS | 三人注册，四个独立会话，凭证不能复用 | `TC-003-invite-reuse-denied` |
| 01 初始化与登录 | TC-004 | PASS | 停用后登录被拒，恢复后重新签发会话 | `TC-004-restored-session` |
| 01 初始化与登录 | TC-005 | PASS | Keycloak 授权码登录成功，强制 SSO 后普通账号不能应急登录 | `TC-005-oidc-emergency` |
| 01 初始化与登录 | TC-006 | PASS | 双主题与快捷键可用，11 个路由硬刷新返回 200 | `TC-006-admin-governance` |
| 02 空间隔离 | TC-007 | PASS | 个人与采购团队分别恢复输入草稿，对话按空间隔离 | `TC-007-isolated-space-drafts` |
| 02 空间隔离 | TC-008 | PASS | 同事与企业管理员直达私聊均被拒，后台不展示私聊内容 | `TC-008-private-denied-admin` |
| 02 空间隔离 | TC-009 | PASS | 空间管理员可维护资源，普通成员无修改入口 | `TC-009-space-member-readonly` |
| 02 空间隔离 | TC-010 | PASS | 快照发布返回 201，接收人只可读发布版本 | `TC-010-peer-view-of-snapshot` |
| 02 空间隔离 | TC-011 | PASS | 全企术语和母版在个人、团队空间均可见 | `TC-011-commons-in-team` |
| 02 空间隔离 | TC-012 | PASS | 移出团队后原项目与原文请求被拒，空间列表更新 | `TC-012-team-revoked` |
| 03 通用对话 | TC-013 | PASS | 档位、联网开关、换行和发送通过，另用真实 Flash 验证一次对话 | `TC-013-general-reply-activity` |
| 03 通用对话 | TC-014 | PASS | 刷新沿用运行编号，第 1 段保留至第 36 段，另一任务可取消 | `TC-014-cancelled-run` |
| 03 通用对话 | TC-015 | PASS | 两种原生 Office 柱状图可预览下载，另在沙箱验证公网请求失败 | `TC-015-ppt-canvas` |
| 03 通用对话 | TC-016 | PASS | 异构 CSV 合并成四张核对表，东西两区为 105.25 和 90.00 | `TC-016-fields` |
| 03 通用对话 | TC-017 | PASS | 报价差额 4.50，补件沿用运行并追加一次调用 | `TC-017-receipt-complete` |
| 03 通用对话 | TC-018 | PASS | 第 2 页原句回填，课件 v1、v2 均可下载 | `TC-018-slide-v2` |
| 03 通用对话 | TC-019 | PASS | 超限图片被拦截，识图与 PNG 下载通过，选区内变化 7,680 像素、区外 0 | `TC-019-png-exact` |
| 03 通用对话 | TC-020 | PASS | 剪贴板、三类质量信号与带幂等键的重跑均有实测结果 | `TC-020-quality-signals` |
| 03 通用对话 | TC-021 | PASS | 偏好 v1 失效有提示，团队规则换版后按新授权重做 | `TC-021-rule-v2` |
| 04 团队协作与交付 | TC-022 | PASS | 三个分工角色与待接受邀请可见，Esc 关闭并归还焦点 | `TC-022-roles-dialog` |
| 04 团队协作与交付 | TC-023 | PASS | 两端互见头像，另一端无需刷新即可看到流式草稿及成稿 | `TC-023-bob-presence` |
| 04 团队协作与交付 | TC-024 | PASS | 行锚点评论生成待办，跳转后聚焦评论并同步解决状态 | `TC-024-inbox-jumps-to-comment` |
| 04 团队协作与交付 | TC-025 | PASS | 评论委托产出 v2，仍可切回 v1 下载原件 | `TC-025-anchor-agent-versions` |
| 04 团队协作与交付 | TC-026 | PASS | 延迟 Bob 的 v2 请求，Alice 先存 v3，旧请求返回 409 并保留草稿 | `TC-026-conflict-retains-draft` |
| 04 团队协作与交付 | TC-027 | PASS | 首批 ZIP 含清单和 DOCX，修订生成第二批且首批字节不变 | `TC-027-second-formal-delivery-zip` |
| 04 团队协作与交付 | TC-028 | PASS | 撤协作后原项目被拒，资料撤权后原交付下载被阻断 | `TC-028-source-revocation-review-inbox` |
| 05 知识库与雷达 | TC-029 | PASS | 授权目录、全企继承、标题与作废筛选均走实际列表接口 | `TC-029-document-tree-filter` |
| 05 知识库与雷达 | TC-030 | PASS | S3 同步返回 202 后成功，Confluence 测试目录完成同步 | `TC-030-knowledge-source-admin` |
| 05 知识库与雷达 | TC-031 | PASS | 引用显示 4.5% 和第 6 页，原件可打开且 PDF.js 已渲染 | `TC-031-pdf-citation-page-six` |
| 05 知识库与雷达 | TC-032 | PASS | 作废制度不再注入，已引用原文即时返回 404 | `TC-032-citation-withdrawn` |
| 05 知识库与雷达 | TC-033 | PASS | 正式交付清单归档固定版本，重复确认复用原档案 | `TC-033-fixed-reviewed-archive` |
| 05 知识库与雷达 | TC-034 | PASS | 相似问题聚类，显示次数与接手人并隐藏询问人 | `TC-034-gap-assignment` |
| 05 知识库与雷达 | TC-035 | PASS | 两个来源可打开，符号边界冲突消歧后展示确认口径 | `TC-035-knowledge-conflict-resolution` |
| 06 业务连接器与写回 | TC-036 | PASS | 五类连接器可保存，再编辑时凭据框为空 | `TC-036-configured-connectors-and-secret-redaction` |
| 06 业务连接器与写回 | TC-037 | PASS | 维度、行映射和核定指标保存成功，可展开公式 | `TC-037-published-semantic-view` |
| 06 业务连接器与写回 | TC-038 | PASS | 八组无效关系标识在配置阶段被拒，未进入下游，见下方验证边界 | `TC-038-warehouse-rejects-nonrelation` |
| 06 业务连接器与写回 | TC-039 | PASS | 两名员工独立 OAuth，混合上游数据按各自行权限过滤 | `TC-039-obo-row-isolation-west` |
| 06 业务连接器与写回 | TC-040 | PASS | 回答展示来源、OBO 行权限、行数与公式 | `TC-040-business-query-provenance` |
| 06 业务连接器与写回 | TC-041 | PASS | 预览零写入，批准返回 204，受控端一笔回执 | `TC-041-l2-idempotent-receipt` |
| 06 业务连接器与写回 | TC-042 | PASS | 协作者无审批按钮，发起人拒绝后下游零写入 | `TC-042-l2-rejected` |
| 06 业务连接器与写回 | TC-043 | PASS | 指定项目只读借用按员工和部门过滤，撤销后无新增访问，重授权不恢复旧结果 | `TC-043-loan-revoked` |
| 07 术语与母版 | TC-044 | PASS | 四个同义词持久化，停用递增修订，普通成员只读 | `TC-044-glossary-edit-and-disabled` |
| 07 术语与母版 | TC-045 | PASS | S 池纠偏入库，另用库存视图验证核准出库量公式与词典 v1 | `TC-045-approved-terms` |
| 07 术语与母版 | TC-046 | PASS | 母版下载字节一致，取消默认和停用生效，拒绝 TXT | `TC-046-uploaded-default-template` |
| 07 术语与母版 | TC-047 | PASS | 团队与全企默认母版分别生成带对应标记的演示文稿 | `TC-047-team-ppt` |
| 07 术语与母版 | TC-048 | PASS | 两种文件实际生成，团队 Excel 母版保持原样 | `TC-048-sandbox-generated-ppt-and-excel` |
| 08 构建器 | TC-049 | PASS | 标杆 XLSX 生成职责、三个步骤与两项自检，配置不含原件 | `TC-049-studio-build-and-configuration` |
| 08 构建器 | TC-050 | PASS | 五项能力写入草稿，个人 Skill 加载与卸载另见 TC-062 | `TC-050-studio-capability-switches` |
| 08 构建器 | TC-051 | PASS | 试聊产生输出，应用差异后修订递增并保留含税要求 | `TC-051-studio-refine-diff` |
| 08 构建器 | TC-052 | PASS | 已完成对话生成 Studio 草稿，未带入私有附件 | `TC-052-distilled-studio-draft` |
| 08 构建器 | TC-053 | PASS | 个人自用隔离，团队要求试聊确认，企业上架需审批 | `TC-053-enterprise-studio-approval` |
| 08 构建器 | TC-054 | PASS | 第二步接收前序文本，Bob 复用已审核的 v1，原项目保持交付 | `TC-054-version-update` |
| 09 外部接入 | TC-055 | PASS | 动态放行受控 TLS 服务，拒绝未登记域名与未许可回环地址 | `TC-055-rejected-unapproved-authority` |
| 09 外部接入 | TC-056 | PASS | 六种向导模板可进入配置，四种连接落库，测试步骤不保留密钥输入 | `TC-056-external-connection-step3` |
| 09 外部接入 | TC-057 | PASS | 试用名单隔离，审批后扩大可见范围，异步任务可查询和取消 | `TC-057-async-remote-canceled` |
| 09 外部接入 | TC-058 | PASS | 外部 Token 增加 18，未披露用量增加 1，查询和重试不重复计数 | `TC-058-external-usage-monitor` |
| 09 外部接入 | TC-059 | PASS | 受控端只见占位符，严格保密调用未发出 | `TC-059-dlp-secret-blocked` |
| 10 生态市场 | TC-060 | PASS | Temporal 调度四种协议扫描，市场展示结束时间 | `TC-060-ecosystem-scan-finished-market` |
| 10 生态市场 | TC-061 | PASS | 市场六项候选，许可证与静态检查结果可查 | `TC-061-ecosystem-license-and-inspection` |
| 10 生态市场 | TC-062 | PASS | 个人加载后 Studio 可用，卸载后移除，其他成员不受影响 | `TC-062-skill-loaded-private` |
| 10 生态市场 | TC-063 | PASS | 准入收据含 SHA-256，申请人可见加载按钮或退回原因 | `TC-063-ecosystem-approved-and-returned` |
| 10 生态市场 | TC-064 | PASS | 上游变更产生待准入版本，旧包和已有绑定不变 | `TC-064-ecosystem-original-frozen-package` |
| 11 周期任务与事件 | TC-065 | PASS | 周期计划关联真实对话，本地 SMTP 先拒后收，补发不重跑任务 | `TC-065-email-redelivery` |
| 11 周期任务与事件 | TC-066 | PASS | 创建后一次性展示签名参数，重开编辑页无密钥 | `TC-066-event-webhook-configured` |
| 11 周期任务与事件 | TC-067 | PASS | 三次投递、一次命中，批准前零写入，唯一回执后完成 | `TC-067-event-completed-web` |
| 11 周期任务与事件 | TC-068 | PASS | 轮换后旧地址被拒，新地址可用 | `TC-068-webhook-signing-key-rotation` |
| 11 周期任务与事件 | TC-069 | PASS | 双凭据可发起任务，回退后新任务用 v1，存量 v2 保留，撤权阻断 | `TC-069-service-rollback-version-preview` |
| 12 网关与预算 | TC-070 | PASS | 六档配置可保存，备选可提升和恢复，支持一微元单价 | `TC-070-six-model-tiers-and-micro-pricing` |
| 12 网关与预算 | TC-071 | PASS | 受控主端返回 503，备选回复在 1,868 ms 内到达 | `TC-071-model-fallback-user-view` |
| 12 网关与预算 | TC-072 | PASS | 80% 告警、100% 拦截。项目提额不解锁模型，管理员恢复月度额度后可调用 | `TC-072-restored` |
| 12 网关与预算 | TC-073 | PASS | 严格保密字段、手机号与身份证规则命中，密码型输入不回显 | `TC-073-dlp-mobile-id-detection` |
| 12 网关与预算 | TC-074 | PASS | 两次预检生成通过率、响应耗时与差异数 | `TC-074-golden-regression-knowledge` |
| 13 运行监控 | TC-075 | PASS | 六项指标、两类质量口径、四阶漏斗和趋势渲染，筛选请求生效 | `TC-075-monitor-kpis-and-funnel` |
| 13 运行监控 | TC-076 | PASS | 按权限进入运行结构与耗时详情，无预埋私聊正文 | `TC-076-trace-waterfall-metadata-and-privacy` |
| 13 运行监控 | TC-077 | PASS | 受限角色仅见授权团队且不可导出，授权账单逐笔汇总精确到微元 | `TC-077-management-financial-export` |
| 14 人员变动 | TC-078 | PASS | 调岗拒绝无接手人的团队，移交共享资产，私聊和草稿不移交 | `TC-078-transfer-retains-unmoved-team` |
| 14 人员变动 | TC-079 | PASS | 离职后 2,038 ms 回到登录页，旧密码被拒，第二团队项目已交接 | `TC-079-departed-session-and-password-rejected` |
| 14 人员变动 | TC-080 | PASS | 重新入职只恢复个人空间，未恢复旧团队和 OBO，偏好逐项验密 | `TC-080-return-preference-password-restore` |
