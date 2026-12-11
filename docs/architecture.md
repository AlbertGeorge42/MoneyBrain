# MoneyBrain 架构（当前实现）

> 本文回答**现在代码是怎么组织的**。待办与目标态见 [roadmap.md](roadmap.md)，编码约定见 [dev-guide.md](dev-guide.md)，账务口径见 [requirements.md](requirements.md)。
> 本文只描述**已落地**的事实；不写计划，不写历史。

## 1. 分层总览

```
React SPA (apps/web)
   │  TanStack Query + Axios
   ▼
Express API (apps/api)
   │  参数校验 / 用例编排 / 事务
   ▼
packages/domain（财务领域计算引擎，算钱的唯一位置）
   │  现有模块见 §2，边界约定见 §2.7
   ▼
Prisma → SQLite
```

领域层不依赖 React、Express、Prisma、Node API，也不依赖 `packages/contracts`。
API 负责数据库查询、数据映射、用例编排、事务与 DTO 转换；Domain 接收明确的领域输入、
返回结构化财务结果；表格、图表、颜色与格式由 Web 决定。

### 依赖方向

```text
apps/web  →  packages/contracts, packages/domain（仅类型/纯函数）
apps/api  →  packages/contracts, packages/domain, packages/sync
packages/sync → 无外部依赖（记录级合并，不依赖文件系统 / 网盘 SDK）
packages/domain → 不依赖 Express / Prisma / SQLite / apps 代码 / contracts
                   唯一允许的第三方 runtime 依赖：xirr（XIRR 求解，封装在 investment/ 内）
```

当前后端用相对路径导入领域包（`../../../../packages/domain/src/index.js`），避免开发期额外构建步骤；`tsc` 会把 `packages/domain` 一起编译到 `apps/api/dist/packages/domain`。

## 2. 记账内核（packages/domain）

| 模块 | 职责 |
|---|---|
| `money.ts` | 整数分金额 `Minor`；`add/sub/neg/sum/min/max`、`fromMajor/toMajor`、`parseAmount` |
| `date.ts` | `LocalDate`（`YYYY-MM-DD`）；`localDate/today/compare/isBefore`、期间 `periodOf`、半开区间工具 |
| `ledger/types.ts` | `LedgerTransaction`、`TransactionKind`、`Posting`、`OpeningBalance` |
| `ledger/postings.ts` | **交易 → 分录**：`postingsOf`（re-export 自 `rules.ts`）、`accountDelta`、`balanceAt`、`balanceBefore` |
| `ledger/summary.ts` | **分录 → 报表**：`summarizeFlows`、`flowByCategory` |
| `ledger/rules.ts` | **固定内核唯一来源**：`postingsOf` / `transferOutflow` / `transferInflow` / `transferNet`、退款冲减、预算范围判定 |

分录规则（口径定义见 [requirements.md](requirements.md) §3.1，实现见 `ledger/rules.ts` 的 `postingsOf`）：

```text
income      账户 +amount      分类 −amount
expense     账户 −amount      分类 +amount
transfer    转出 −(X+f)       转入 +(X+c)   平衡 +(f−c)
refund      支出退款 账户 +amount；收入退款 账户 −amount
adjustment  账户 +amount      权益 −amount
```

设计不变量（12 条）的定义见 [requirements.md](requirements.md) §3.8，测试覆盖见 [testing.md](testing.md) §5.1 / §5.3。

> 领域层与后端之间的适配在 `apps/api/src/services/ledger.adapter.ts`（Prisma `BigInt` 分 ↔ 领域类型）。

## 2.5 共享契约层（packages/contracts）

前后端都要用、且**必须一致**的东西放这里。任何一方各写一份的常量都会随两边演化悄悄漂移。

| 位置 | 职责 |
|---|---|
| `types/index.ts` | 共享 DTO 类型（报表结构、实体、导入导出结果） |
| `constants.ts` | 跨端字面量：`CLEAR_CONFIRM`（破坏性操作的确认值）、`BACKUP_DATA_TYPES`（备份类型） |
| `utils/tree.ts` | 分类树构建（后端 `common/tree.ts` 转出，前端共用） |

前端通过 `@contracts/*` 别名引用（`tsconfig.json` 与 `vite.config.ts` 都配了），
后端用相对路径（与 domain 一样，避免开发期额外构建步骤）。

后端日期格式化由 `common/date.ts` 委托给领域层的 `fromDate`；前端 `apps/web/src/utils/date.ts` 是 `packages/domain/src/date.ts` 的薄转发层，只做 `string / Date ↔ LocalDate` 类型适配，全部日历运算（含 UTC 零点、ISO 周、月末溢出）都在 Domain 一份实现里，`reportsTime` / `datePickerModel` 等消费它而不自带算法。

## 2.6 同步层（packages/sync）

记录级合并的唯一实现，与端无关：不读文件、不碰网盘 SDK、不认识具体实体类型。

| 位置 | 职责 |
|---|---|
| `version-vector.ts` | 版本向量编解码与比较（`compareVersionVectors` / `maxVersionVectors`），不用设备时钟判先后 |
| `merge.ts` / `records.ts` | `mergeRecord` / `mergeRecords`：稳定全序选出生效版本，输的一版作为冲突返回；结果与到达顺序无关且可重复应用 |
| `references.ts` | 合并后的引用校验：悬空引用进入待补全，补齐后转正常；墓碑引用不静默复活 |
| `canonical.ts` | 内容指纹与稳定序列化（固定向量测试的基准） |
| `apply.ts` | 纯函数分拣 + `mergeRecords`：已知实体进入合并、未知实体跳过；**不碰数据库**，逐记录落库属 G 批未落地部分 |
| `local-fields.ts` | 本机字段（`ledgerId` / `deviceId` 等）不随记录同步 |
| `container.ts` | 加密容器（`.mbx`）：Argon2id 派生密钥 + XChaCha20-Poly1305，备份/同步共用；AAD 绑定 `formatVersion\|ledgerId`；格式见 [sync-container-format.md](sync-container-format.md) |
| `test-vectors/merge-vectors.json` | 跨端共用的合并固定向量 |

`apps/api` 侧：六类可同步实体（账户分类、账户、收支分类、交易、预算、投资快照）各带
`rev` / `vv`；`db/sync-identity.ts` 在数据库同目录的 `sync-identity.json` 持久化
`ledgerId` / `deviceId`（容器 AAD 用 `formatVersion|ledgerId`）；`db/sync-version.ts`
在写入时递增 `rev` 并刷新 `vv`；输的一版落 `sync_conflicts` 表。

**未落地**：传输适配、同步端点与跨设备搬运，见 [roadmap.md](roadmap.md) §3 的 G 批。
现有「应用」链路是容器 / 文件导入：`apps/api/src/services/import/smart-import.service.ts` 的 `runImport` 在事务收口调 `relinkSnapshots` 重算快照前链；G 批逐记录落库上线后须复用同一入口。

## 2.7 领域计算引擎的边界约定

> 本节只写**结构约束**与模块现状，不是进度记录；`budget/` / `statements/` /
> `projection/` / `investment/` 均已落地。
> 编码时的可执行规则见 [dev-guide.md](dev-guide.md) §3.5。

| 模块 | 应承载的职责 | 归属说明 |
|---|---|---|
| `money.ts` | 整数分金额表示、安全加减与舍入、导入 / 展示边界的解析与格式化 | 值对象，不是工具函数集合 |
| `date.ts` | `LocalDate`、半开区间、财务期间与投影分桶边界、日历拆解与 UTC 桥 | 不单独建 `calendar`；前端 `utils/date.ts` 只做转发，不写第二套算法 |
| `ledger/` | 账务口径唯一来源、交易 → 分录、余额、收支汇总、退款冲减方向 | 不单独建 `transaction`；交易类型与规则都在 `ledger/types.ts` / `rules.ts` |
| `budget/` | 预算额度、计入口径、使用率、达成率、预算周期展开 | 不含预测值合成 |
| `projection/` | 预测期间分桶、actual / committed / planned 数据合成、资产与现金流推演 | 不依赖具体报表实现 |
| `statements/` | 资产负债表、收支表、现金流量表的完整计算 | 不依赖具体 API service 或 Prisma 类型；`aggregates.ts` 只放真正跨报表共享的领域计算，不做万能工具文件 |
| `investment/` | XIRR / TWR / 年化、收益指标、资产配置、再平衡、快照链 | `xirr` 只在本模块内封装 |

- **依赖方向**：Domain 定义自己的输入输出类型，不 import `packages/contracts`、`@prisma/client`、Express、SQLite 或任何 `apps/**` 代码；Prisma Model / `GetPayload` 不得直接作为 Domain 入参。`index.ts` 仍是唯一出口，且只再导出**当前有实际消费方**的符号（实现文件与类型定义保留在各自模块里，需要时补一行导出即可）。
- **边界适配只有一层**：前端 `utils/date.ts`（日期）与 `utils/money.ts`（金额输入）是 Domain 原语的唯一 UI 适配层；`utils/format.ts` 的默认货币格式直接委托 Domain 的 `formatCurrency`。前端本地账本的转账两侧金额、余额回放、编辑/删除回滚一律消费 `transferOutflow` / `transferInflow`，`coupon` 由 API 映射带进页面模型，不再手写 `-amount-fee` 或另做手续费补偿。
- **完整算法而非原语**：下沉的是整条计算流程（分类树聚合、四活动桶、三来源合成、桑基链路、收益率求解），不是把 `add()` / `sub()` 包一层。
- **预测点位解释引擎唯一**：预算点位由 API 映射成 `LedgerTransaction` 后统一走 `postingsOf`；基础报表 `predicted` 字段与 `projection/` 推演端点共用同一套口径，Domain 内不保留手写符号表。取数窗口（起点恒为今天）与展示文案留在 API。
- **SQL 预聚合路径必须保留**：统计接口继续用 `groupBy` 聚合行交给 `summarizeAggregatedFlows`（[dev-guide.md](dev-guide.md) §3.1），并验证聚合行与明细计算结果一致；不得为对齐 Domain 而改读整表明细。
- **第三方库封装**：`xirr` 的依赖与类型声明归 `packages/domain`，API 不再直接调用第三方 XIRR；第三方类型不出现在 Domain 的导出面上，须有真实运行测试覆盖 CJS / ESM 互操作与数值结果。
- **投资分析落点**：`investment/` 内 `xirr.ts` 封装求解器，`returns.ts` / `twr.ts` / `allocation.ts` 承载纯计算，`snapshot-chain.ts` 是快照前链唯一规则；API 只做取数、Prisma → 领域输入映射与 DTO 组装，TWR 的余额查表以回调注入。前端 `apiReports.ts` 直接消费 `mergeCategoryItems`；快照前链的落库重算统一由 `apps/api/src/db/repositories/snapshot-chain.repository.ts` 的 `relinkSnapshots` 调用 `resolvePreviousSnapshotIds`，导入事务与批次回滚都接它，两处都不再自带口径。
- **不可改变的既有约束**：金额全链路整数分、期间半开、派生值不落库、账务口径只有 `ledger/rules.ts` 一份（[roadmap.md](roadmap.md) §5 决策 2 / 3 / 4）。
- **不建空模块、不长期双实现**：某个模块只在对应迁移阶段创建；旧实现通过回归测试后当场删除（[dev-guide.md](dev-guide.md) §5.1）。
- **账户领域输入类型不单独成模块**：按实际使用场景归属到 `statements/` 或 `investment/`，不建 `account/`。

## 3. 后端模块（apps/api/src）

| 位置 | 职责 |
|---|---|
| `routes/*.route.ts` | 参数解析、校验、委托 service；不写业务判断、不算钱 |
| `services/account*.service.ts` | 账户与账户分类 CRUD、级联清理 |
| `services/transaction.service.ts` | 交易创建/更新/删除；退款无累计上限，只校验目标类型为收入/支出且金额为正 |
| `services/balance.service.ts` | 批量余额（走 `balanceBefore` / `postingsOf`） |
| `services/budget.service.ts` | 预算 CRUD、SQL 预聚合取数、预测编排与 DTO；计入口径 / 状态 / 用量 / 下钻 / 周期展开调用 `domain/budget/`，期间计划点位调用 `domain/projection/` |
| `services/projection.service.ts`、`services/projection-events.ts` | 推演取数、BalanceCache、Prisma→领域映射、occurrence 装载与 20,000 事件阈值、DTO 序列化；分桶 / 三来源 / 资产与现金流推演全部走 `domain/projection/` |
| `services/analytics.service.ts` | 首页汇总、趋势、分类占比（走 `summarizeFlows` / `flowByCategory`） |
| `services/report/*` | 四张报表；`report/bucket.ts` 只留未来上限的 HTTP 校验与文案，分桶算法在 `domain/projection/`；资产负债表走 `domain/statements/balance-sheet.ts`，收支表与三来源投影走 `domain/statements/{category-tree,income-expense,income-expense-projection}.ts`，现金流量表四活动桶 / 平账 / 报表主体 / 桑基走 `domain/statements/cash-flow/`。`report/prediction-source.ts` 只承载预测取数窗口、提示文案与 DTO→领域事件映射，无金额算法；service 只留查库、Prisma→领域映射、余额快照与 DTO |
| `services/import/*`、`services/export/*` | 备份/CSV/钱迹 xlsx 导入导出；xlsx 在 `import/shared.ts` 与 `readCsvRecords` 并列做表格归一，`transaction-import.service` 沿用 CSV 的解析与入库，幂等键、范围过滤、覆盖保护共用一套；导出预览条数在 `export/index.ts` 复用同一批导出函数统计 |
| `services/internal-backup.service.ts`、`services/long-task.ts` | 内部备份固定策略（数据库同级 `auto-backups/`、24 小时、保留 7 份、按落盘时间清理、清空前额外留一份）+ 长任务串行队列；启动评估后按到期时间挂一次性定时器，不轮询；`backup-state.json` 只记运行状态，不提供配置端点 |
| `services/ledger.adapter.ts` | Prisma `BigInt` 分 ↔ 领域类型适配 |
| `common/` | 错误、HTTP 信封、请求 ID、日期、校验器、日志、树工具 |

## 4. 前端数据流（apps/web/src）

```
features/<domain>/Page → api<Domain>.ts（或 LedgerContext）
                         → services/api.ts → Axios → Express
                         ← ApiResponse<T>（判别联合，apiResult.unwrapApiData 解包）
```

| 位置 | 职责 |
|---|---|
| `app/design/DesignApp.tsx` | 唯一页面装配：路由（`/design` 与 `*` 均渲染它）、设备判定、全局 Provider |
| `features/overview/` | 总览、快速记账、`LedgerContext` / `apiLedger.ts`（共享账本状态与写操作） |
| `features/transactions/` | 流水、详情、批量；`apiTransactions.ts`；`TransactionDetailPanel.tsx` 是全项目唯一的交易详情（`useDetailActions.ts` 收口写动作），`shared/Modal.tsx` 是居中对话框唯一配置 |
| `features/reports/` | 四张报表、图表、下钻；`apiReports.ts`；`reportRows.ts` 的 `flattenTreeRows` 是分类树到表格行的唯一展开实现；左右双表统一由 `ReportTable.tsx` 的 `ReportTablePair` 补齐行数并对齐合计行；`reportsModel.ts` 的 `buildDrillFor` + `DrillDrawer.tsx` 是四条环下钻链路（收支 / 资产负债 / 现金流 / 总览）的唯一数据与抽屉实现，统一为「环 → 抽屉 → 可编辑详情」：抽屉用 `shared/TxRow` 渲染相关流水、点行复用 `transactions/TransactionDetailPanel`，写动作统一走 `transactions/useDetailActions.ts` |
| `features/budgets/` | 预算列表/编辑、状态、推演；`budgetModel.ts` |
| `features/ledger-config/` | 账户分组 / 收支分类 / 现金流分类的共享配置抽屉与 controller（设置页与报表页同源）；`LedgerConfigSection.tsx` 是两处共用的唯一内容组件，宿主只换外壳；`drag.ts` 提供竖直拖拽传感器、官方 sortable 行样式与同级碰撞检测 |
| `features/settings/` | 6 分区设置；数据页含「导出与导入」合并卡（共用日期范围在卡内顶部，两端分栏）/ 近期备份（最近摘要 + 桌面折叠列表 / 移动子页、手动备份、恢复）/ 危险区；备份策略由后端固定，UI 不暴露间隔 / 份数 / 目录 |
| `features/shell/` | 桌面侧栏 / 移动底栏与浮层宿主 |
| `features/shared/` | Button、Sheet、Segmented、Switch、Tabs、HeadAction、Card、toast、StateViews、chartLayout、datePicker；`foldState.ts` 是全仓折叠列表的唯一默认口径（默认收起） |
| `services/api.ts` | Axios 实例 + 响应拦截器（统一归一化错误） |
| `services/apiError.ts` / `apiResult.ts` | `ApiClientError`；`unwrapApiData(res)` 是唯一解包入口 |

**报表展示口径固定**：`reportSettings.ts` 只持久化「含不计收支交易」数据范围，不再保存分组方式 / 列集合 / 比例 / 排序等展示配置。报表页点「设置」直接打开 `ledger-config/LedgerConfigManager` 的单一分区（由 `ReportsPage` 的 `REPORT_CONFIG` 固定 tab 与标题），没有中间层弹窗，也不带跨分区页签；收支明细的数据范围开关作为 `extra` 与分类管理同处一层。设置页的二级页与报表设置抽屉都渲染 `LedgerConfigSection`，移动端触控口径由 `.mb-set-config[data-device='mobile']` 统一，宿主页面不得再按自身前缀覆盖这组控件。

资产负债表的「账户分类 → 账户」层级由 `reportsModel.ts` 的 `buildBalanceGroups` 派生（缺分类元数据时按后端节点名兜底）：账户按自己的 `categoryId` 成组，**不做子分类向父分类归一**——设置页把每个账户分类平铺成分组，报表同口径，否则父级「资产」下的「现金 / 投资」会并成一组。`buildBalanceTrees` 再转成四张报表共用的 `FlowTreeNode`：PC 双表、移动分段表与资产 / 负债构成环都消费这一份树。构成环与收支构成共用 `charts.tsx` 的 `DonutCompare`（一个 `ChartCard` 内左右两环同尺寸），`BalanceComposition` 与 `CompositionBars` 只是两侧配置不同。环的绘制唯一实现在 `features/shared/DonutChart.tsx` + `donut.css`：`charts.tsx` 只 re-export，总览的扁平切片 → 环节点适配内联在 `OverviewPage.tsx`（无独立适配文件），两处都不再自己画弧。`CompositionDonutSide` 是唯一的单侧环包装：PC 双环的两侧与移动端分段单环都复用它；PC 图表区单列上下堆叠，移动端构成环移到分段下、表格上并按 side 只渲染一侧（现金流由 `CashGroup` 适配成环节点、下钻回 `categoryIds`）。四个视图共用 `foldState` 决定展开状态（默认收起）。

**顺序与对齐**：后端按 `sort` 返回分类 / 账户，映射层（`apiReports.ts`）、分组层（`reportsModel.ts`）与投资持仓层都不再按金额重排，设置里的拖拽顺序即报表默认顺序。一级与二级共用同一个扁平 `SortableContext`，按 `sortScope` 只与同级兄弟碰撞；被拖的只是 44px 行本身；拖到已展开的一级节点时，通过 `useTemporaryDragCollapse` 复用现有展开集合 setter 真正折叠子级（`flushSync` 保证 DOM 在碰撞检测前更新），排序完成 / 取消 / 异常后恢复原展开状态。不另建折叠状态、不写持久化、不用 CSS 模拟折叠；`MeasuringStrategy.Always` 让 dnd-kit 按折叠后的新布局重新测量，碰撞只取同 scope 的一级兄弟。折叠动画统一走 `features/shared/Collapse.tsx`：高度 + 透明度过渡，缓动用 `--mb-ease`，无弹簧；正常折叠 180ms、拖拽临时折叠 120ms、拖拽结束恢复 170ms（三档写在主题变量里），`prefers-reduced-motion` 下归零。组件只负责挂载 / 卸载子行与过渡，展开状态仍只有调用方那一份；中途反向切换从当前高度续接，`transitionend` 不触发时由定时兜底收尾。动画期间若指针停留不动 dnd-kit 不会自行重算碰撞，因此每段动画 `onSettled` 都经 `CollapseRemeasure` 调用 `measureDroppableContainers` 刷新最终布局，避免松手沿用动画中途的 rect。左右双表用固定数据行高 + 固定表头最小高度 + `ReportTablePair` 补齐行数，保证合计行同 y。

**缓存失效**：派生数据来自同一份交易；写操作后由 `DesignApp` 集中失效 `['hf', …]` 领域键，
不在各页面散写。`queries/` 目录已不存在；不要重新引入。

**错误处理**：拦截器把任何失败归一化为 `ApiClientError`；页面用 `features/shared/StateViews.tsx`
的 `ErrorPanel` 展示原因与重试，金额失败显示 `—` 而不是 `0`。

## 5. 数据库模型

Prisma + SQLite，`apps/api/prisma/schema.prisma`。金额字段为 `BigInt`（整数分），ID 为 `uuid`。

**schema 演进走版本化迁移**（`apps/api/prisma/migrations/`）：改 schema 执行 `npm run db:migrate`，
生成的 SQL 提交进仓库；`npm run db:status` 查看当前库与迁移的差异。
测试库在系统临时目录按运行唯一创建：`tests/global-setup.ts` 用同一套迁移重建模板，各测试文件复制独占副本，跑完删除。

备份文件带 `schemaVersion`（导出时最新一条已应用的迁移名）：比当前应用新的备份会被拒绝导入，
更旧的在兼容模式下导入并记一条警告。

| 模型 | 说明 |
|---|---|
| `AccountCategory` | 账户分类（资产/负债），树形；`isCashEquivalent`、`isInvestment` |
| `Account` | 账户；`initialBalance` + `initialBalanceDate` 即期初余额 |
| `TransactionCategory` | 收支分类（收入/支出），树形；`cashFlowType` 决定现金流量表归类 |
| `Transaction` | 交易；`type` 五选一；`fee`/`coupon` 独立；`importKey` 唯一用于导入幂等；`relatedTransactionId` 关联退款；`excludeFromIncomeExpense` 表示不计收支 |
| `Budget` | 预算；账户 + 分类 + 周期 + 额度 |
| `InvestmentAssetClass` | 投资资产类型与目标比例 |
| `InvestmentAllocationSnapshot` | 投资快照；`previousSnapshotId` 为派生链，写入后重排 |
| `InvestmentAllocationItem` | 快照内的持仓市值与期间净流入 |
| `SyncConflict` | 合并冲突留存（`sync_conflicts`）：生效版本与输的一版各存整条 JSON，`resolvedAt` 标记是否待处理；不进容器、不参与同步 |

六类可同步实体（`AccountCategory` / `Account` / `TransactionCategory` / `Transaction` / `Budget` / `InvestmentAllocationSnapshot`）各带 `rev`（本设备修订号）与 `vv`（版本向量 JSON）；`ledgerId` / `deviceId` 不落库，存在数据库同目录的 `sync-identity.json`（见 §2.6）。

数据库不存派生值：余额、预算百分比、收益率按需计算。快照链是显式例外——`previousSnapshotId` 入库并在写入后重排，供「按期间取前链」用。

**固定内核**：账务口径只在 `packages/domain/src/ledger/rules.ts` 定义一份，全库交易按同一套规则解释，
不设 `ruleVersion`、不留版本注册表。口径变更直接改这一份并对全库生效，初期开发阶段不维护历史数字的第二套解释。

**金额表示**：金额列是 `BigInt`（整数分），契约与前端用 `Minor`（branded number），
`ledger.adapter.ts` 负责 `BigInt ↔ Minor`。元只出现在用户输入框与文件（CSV / 备份）两个边界。

**CSV 往返**：金额 / 手续费 / 优惠券逐字段直出，导出不含口径版本列；外部账单在适配层归一到 X / f / c。

## 6. 错误与请求链路

```
前端拦截器 → ApiClientError(code, message, details, requestId)
                    ▲
后端 errorHandler ← AppError / Prisma 错误映射
   请求头 x-request-id ──→ 响应头 x-request-id ──→ 错误体 error.requestId ──→ 后端日志
```

- 每个请求由 `common/request-id.ts` 分配 ID（复用上游 `x-request-id`，否则生成 UUID）。
- 错误码只有 `packages/contracts` 里的 `ApiErrorCode` 几种，前后端共用。
- 未匹配的 `/api/*` 路径也返回同一信封（`NOT_FOUND`），不返回 HTML。

## 7. 对账与自检

本文不维护技术债清单，只记录跨模块的现状事实；待办见 [roadmap.md](roadmap.md) §3 与 §7。

- 收入支出表 API 返回 `reconciliation`（期初 + 净收入 − 净支出 + 其他 = 期末，差额应为 0）；
  前端不常驻对账条，差异以角标说明（[ui-design.md](ui-design.md) §3.2）。
- `npm run db:verify` 用同一套规则离线复核整本账；`npm run db:drill` 验证备份能还原出同样的余额。

## 8. 端口与运行

- 后端 `3001`，前端 `3002`（Vite 代理 `/api` → `127.0.0.1:3001`）；生产预览 `vite preview` 用 `4173`。
- API 默认只监听 `127.0.0.1`；需要局域网访问时显式设置 `HOST=0.0.0.0`，并用 `CORS_ORIGINS` 配置允许来源（逗号分隔）。
- 根目录 `npm run build` 由 `scripts/build.mjs` 串行构建；在 Windows 上把 `TEMP`/`TMP` 指向仓库内临时目录，避开 esbuild 清理系统临时目录的权限问题。

## 9. 桌面端（Electron）

`apps/desktop/` 是唯一的桌面打包链路，与 `apps/api` / `apps/web` 解耦、不参与 `npm run dev`：

| 位置 | 职责 |
|---|---|
| `src/main.cjs` | `BrowserWindow` 主进程；空闲随机端口 + `ELECTRON_RUN_AS_NODE` 子进程启动 API；`WEB_DIST` 让 API 同端口托管前端产物；`requestSingleInstanceLock()` 保证单实例；`before-quit` 停 API |
| `electron-builder.yml` | `nsis` 安装包 + `portable` 免安装目录；配置卸载不删账本 |
| `scripts/stage-app.mjs` / `after-pack.cjs` | 暂存应用目录 / 打包后补齐运行所需文件 |

- 账本固定在 `app.getPath('userData')/data/moneybrain.db`，启动时执行 `prisma migrate deploy` 幂等迁移；**不读取仓库里的 `apps/api/prisma/dev.db`**。
- 未知 `/api/*` 路径仍由 `apps/api/src/index.ts` 的 `notFoundHandler` 返回 JSON 信封，不返回 HTML。
- 旧 `scripts/desktop.mjs`（Edge `--app`、固定 3001/4173、9333 调试端口与临时 profile 锁）只作开发态快捷入口，与 Electron 链路并存但不是一个东西。
- 代码签名、自动更新、安装包真机分发验收未做，见 [roadmap.md](roadmap.md) §7。
