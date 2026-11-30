# 颜色语义体系重构 · Phase 1 审计报告

> 日期：2026-11-28　｜　性质：**Phase 1 审计，未修改任何代码**，未提交 Git。
> 依据：任务《统一图标与颜色语义体系，并清理旧的冗余实现》第十五节要求先审计、不修改。
> 结论均附源码路径+行号，可逐条核对。

---

## 〇、一句话结论

项目**没有**任务担心的「按 index 动态取色」顽疾，财务色字面值也只在 `theme-tokens.ts` 一份——基础很干净。真正的差距集中在三处：

1. **类别色是两套独立体系**：图标走 `iconKey → tone(cat-1..6)`，图表走 `分类名 hash → chart-series-1..10`；同一分类「餐饮」在设置页是 `cat-1`、在构成环是 `--mb-chart-series-N`，**对不上**。
2. **二级分类环按金额排名动态上色**：`DonutChart.tsx:105-108` 的 `subFill()` 用 `index/(count-1)` 做明度阶梯，index 来自金额降序——金额一变颜色就变，这是全仓唯一真正的动态分配点。
3. **五类交易色只落地三类**：`refund`/`reconciliation`（平账）token 和 Badge tone 已定义但**零调用**；退款/平账实际显示为 income/expense 色；平账连独立 token 都没有（任务里的 `adjustment` 色不存在）。

好消息：数据结构**没有颜色字段**（历史 `color` 列已主动删除），所以任务第五节「不要大改数据库」可以落实——用 `category.id` 确定性 hash 到色板即可，零迁移。

---

## 1. 当前颜色架构（四类角色对照）

| 目标角色 | 现状 | 差距 |
|---|---|---|
| ① 交易类型色 | income/expense/transfer 三色落地（`transactionTone` `model.ts:658-663` → CSS `transactions.css:355-365`）。**退款归 income、平账按正负归 income/expense**；refund/reconciliation token 死置 | 缺 refund、adjustment 两色的真实接线 |
| ② 固定业务类型色 | 现金流活动 operating/investing/financing 有专属 token（`theme-tokens.ts:216-224`）并在 Sankey 生效（`CashSankey.tsx:101-109`） | 设置页活动图标是中性色、未上活动色；Badge `activity-*` 死代码 |
| ③ 类别身份色 | **不存在统一类别色**。图标=iconKey 的 tone（6 槽），图表=name hash 的 chart-series（10 槽），账户圆点=group id hash 的 cat（6 槽） | 三套并存，设置页 ≠ 图表；图表绑定 name 而非 id |
| ④ UI 状态色 | hover/selected/warning/focus 有 `--mb-color-accent*`/`--mb-color-warning` 等，与财务色分离 | 少量业务标记误用 warning（不计收支、退款全额，`badge.css:32-35` 等）——属上一轮审计 P1，非本轮核心 |

## 2. 当前所有颜色来源

| 颜色来源 | 机制 | 绑定键 | 稳定性 | 证据 |
|---|---|---|---|---|
| 财务 token 定义 | 唯一字面量源，`theme-tokens.ts` 浅深各一份 | — | — | `theme-tokens.ts:154-170,266-282` |
| 分类/账户图标色 | `iconKey → registry.tone(cat-1..6) → CSS class` | **图标 key** | 改图标即换色；不同分类同图标同色 | `categoryIcons.ts:190-226`、`category.tsx:10-12`、`overview.css:379-407` |
| 图表一级色 | `stableSlotMap(分类名,10) → SERIES_COLORS` | **分类 name** | 抗排序/金额，但**改名即换色** | `DonutChart.tsx:152-164`、`seriesColor.ts:51-85` |
| 图表二级色 | `subFill(父色, index, count)` 明度阶梯 | **金额排名 index** | **不稳定，真动态** | `DonutChart.tsx:105-108,170`、`mergeTail:58` |
| 账户圆点色 | `stableSlotMap('group:'+id,6) → mb-tone-cat-N` | **分组 id** | 稳定 | `AccountEntry.tsx:23-34,55` |
| 现金流活动色 | `toneOf(activity) → --mb-color-activity-*` | 活动语义键 | 稳定 | `CashSankey.tsx:101-109`、`reports.css:815-825` |
| 交易金额色 | `transactionTone → --income/expense/transfer` | 交易类型 | 稳定（退款/平账归错类） | `model.ts:643-648` |
| 预算状态色 | level→ `--mb-progress-*` | 状态 | 稳定 | `BudgetPage.tsx:116-138` |

## 3. 重复定义审计

**结论：没有重复色值定义。** 财务色字面值只在 `theme-tokens.ts` 一处（浅/深各一），其余 CSS 全部 `var(--mb-*)` 消费。`transactions.css:355-365` 的 `.--income/.--expense/.--transfer` 是**单一定义跨组件复用**，非重复。

需注意的「同语义多入口」不是重复定义，而是**未接线**：
- refund/reconciliation：token+Badge tone 定义在 `theme-tokens.ts:167-170,279-282`、`badge.css:38-47`，零调用。
- activity-* Badge tone：`badge.css:50-63`、`Badge.tsx:14-16`，零调用（Sankey 用的是 CSS class，非 Badge）。

## 4. 图表动态分配位置（任务重点）

全仓 grep `palette[` / `index %` / `getColorByIndex` / `getChartColor` / `seriesColorMap` / `buildColorMap` / `chartColors` 等 12 种模式：

- **真正的按 index 动态取色：仅 1 处** —— `DonutChart.tsx:105-108` `subFill()`，用于二级分类环明度阶梯。index 来自金额降序（`DonutChart.tsx:58` mergeTail 排序）。**同一二级分类金额排名变化即换色。**
- **半稳定：一级环按 name hash**（`DonutChart.tsx:155,164`）——抗排序但改名换色，与「绑定 id 稳定身份」的目标有差距。
- `palette[slot]`（`seriesColor.ts:93`）是 hash 槽位查表，非 index 分配，可接受。
- 其余命中均为测试或数组切分，非产品取色。

## 5. 可复用的现有资产（最小改动的基础）

| 资产 | 位置 | 用途 |
|---|---|---|
| `stableSlotMap(identities, slotCount)` | `seriesColor.ts:51-85` | FNV-1a + 次哈希 + 线性探查，**输入顺序无关**，正是「按 id 稳定分槽」引擎 |
| `CATEGORY_COLORS` = `var(--mb-color-cat-1..6)` | `seriesColor.ts:26-33` | 6 槽类别色板（当前仅 `.length` 被用，值冗余） |
| `SERIES_COLORS` = `var(--mb-chart-series-1..10)` | `seriesColor.ts:13-24` | 10 槽图表色板 |
| `.mb-tone-cat-1..6` CSS | `overview.css:379-407` | 类别色 → 图标容器/文字的现成映射 |
| `AccountEntry` 的 id-hash 样例 | `AccountEntry.tsx:23-34,55` | 「按 `group:${id}` 取 cat 色」的现成写法，可直接推广到分类 |
| `transactionTone()` | `model.ts:643-648` | 交易类型 → tone 的集中语义函数 |

**关键事实**：`stableSlotMap` 是**通用身份引擎，不绑定 id/name**——传 name 就按 name（图表现状），传 id 就按 id（账户圆点现状）。改类别色稳定性只需改「传什么身份串」，无需新算法。

## 6. 必须删除的旧代码（附引用核查）

| 代码 | 位置 | 引用核查 | 处置 |
|---|---|---|---|
| `stableColorMap` | `seriesColor.ts:87-94` | 生产零调用，仅测试 7 处 | 可删（测试改测 `stableSlotMap`） |
| Badge 死 tone：`refund`/`reconciliation`/`activity-*` | `Badge.tsx:11-16`、`badge.css:38-63` | 全仓反查零调用 | **谨慎**：refund/reconciliation 是 Phase 5 要启用的色，不是简单删；activity 可删 |
| `CATEGORY_COLORS` 数组值 | `seriesColor.ts:26-33` | 只取 `.length`，数组中 token 字符串未被当颜色用 | 保留 token 本身（CSS 消费），数组可精简为槽数常量 |
| DonutChart 白色斜纹 2 处 | `DonutChart.tsx:288,380` | UI 装饰，「其余」桶纹理 | 非业务色，可不删；如追求零字面量可提 token |

**不需要删除**：`--mb-chart-series-1..10`、`--mb-progress-*`、`--mb-color-cat-1..6` 均有真实消费点；`expense` 与 `expense-display` 是有意拆分，勿合并。

## 7. 新方案与最小迁移路径

### 7.1 四类颜色角色的目标映射

| 角色 | 色板 | 绑定键 | 落地位置 |
|---|---|---|---|
| ① 交易类型色 | income/expense/transfer/**refund**/**adjustment** | 交易 type | 流水金额、Badge、TxRow |
| ② 固定业务类型色 | `--mb-color-activity-{operating,investing,financing}` | 活动语义键 | 设置页图标 + Sankey + 图例（统一） |
| ③ 类别身份色 | 统一色板（建议 10 槽 chart-series 或 cat，见决策点 A） | **`category.id`** | 设置页图标 + 图表 + 图例（同一处取色） |
| ④ UI 状态色 | accent/warning/danger 等 | 交互状态 | 与财务色分离 |

### 7.2 最小迁移路径（不动数据库）

核心思路：**不持久化 colorToken，用 `category.id` 经 `stableSlotMap` 确定性分槽**。理由：
- 数据结构无颜色字段（历史已删），加字段要动 schema+契约+API+导入导出+同步，违反任务「不要大改数据库」；
- `stableSlotMap` 已提供稳定的 id→色槽映射，重命名分类不换色，满足「分配一次后固定绑定」；
- 影响面收敛到前端展示层。

分阶段（对应任务 Phase 2-6）：

- **Phase 2 统一角色**：确立 `getTransactionTypeColor(type)` / `getCategoryColor(categoryId)` / `getFixedSemanticColor(activity)` 三个薄函数（复用现有 token，不建 ColorManager）。补齐 adjustment token（可复用 reconciliation 灰或新增）。
- **Phase 3 类别色迁移**：设置页分类图标与图表统一走 `getCategoryColor(id)`；二级分类默认继承一级色（取消 `subFill` 的 index 明度阶梯，任务第六节「不提前增加颜色维度」）。
- **Phase 4 现金流迁移**：设置页活动/资产图标上活动色 token，与 Sankey/图例一致。
- **Phase 5 流水迁移**：退款→refund 色、平账→adjustment 色，分类色不覆盖交易类型色（当前 `transactionTone` 已保证流向色，只需把退款/平账从归 income/expense 改为独立 tone）。
- **Phase 6 删旧代码**：删 `stableColorMap`、死 activity Badge tone、精简 `CATEGORY_COLORS`；文档同步（`icon-color-audit-report.md` 中过时描述）。

### 7.3 风险点

1. **颜色数量**：类别色若用 6 槽 cat，收入/支出各十几个分类必然撞色；10 槽 chart-series 更宽裕，但仍是「颜色不足时复用」。任务允许复用。
2. **`stableSlotMap` 需一次传完整集合**：单分类单独调用只能得 hash 首选槽，可能撞色。类别色函数需接收「完整 id 集合」，或在账本级预计算一张 id→slot 表。
3. **退款/平账流水换色是可见变化**：会影响用户对金额颜色的既有认知，需要产品确认。
4. **改名不换色 vs 改图标不换色**：绑定 id 后，现有「改图标换 tone 色」的行为会消失，符合任务意图但属行为变化。

---

## 8. 需要人工决策的问题

以下问题会根本影响实施方案，审计阶段不擅自决定：

### 决策 A：类别身份色用哪个色板？
- **选项 A1**：统一到 `cat-1..6`（语义名就是「分类色」，6 槽）——撞色概率高。
- **选项 A2**：统一到 `chart-series-1..10`（10 槽更宽裕）——需把它从「图表序列色」语义升格为「类别色」。
- **选项 A3**：新建 10 槽 `category-1..10` token（浅深各一），图标与图表共用——最干净但要新增 token（非数据库改动）。
- **审计建议**：A3 或 A2。因任务明确「图表只是使用类别颜色」，`chart-series` 这个名字与「类别色」语义不符，A3 语义最准。

### 决策 B：退款/平账是否启用独立交易色？
- 当前退款显示 income 绿、平账显示 income/expense 方向色。任务第二节明确要求退款→refund、平账→adjustment 独立色。
- **这是用户可见的颜色变化**（流水金额、Badge）。是否按任务要求执行？若执行，平账色用现有 `reconciliation` 灰，还是新建 `adjustment` token？
- **审计建议**：退款启用现成 refund 青色；平账复用 reconciliation 灰作为 adjustment 色（避免新建近乎同义的 token），但需你确认。

### 决策 C：二级分类环是否取消明度阶梯？
- 现状：展开二级时，子分类用父色明度阶梯（按金额排名取 index）。
- 任务第六节「二级默认继承一级颜色、不要提前增加颜色维度」→ 应改为二级与一级同色。
- **审计建议**：取消 `subFill`，二级继承父色。但这会让展开的下钻环视觉区分度下降——确认是否接受。

### 决策 D：现金流活动色是否需要上到设置页图标？
- 现状：设置页活动图标中性色，Sankey 活动色。
- 任务第八节要求三者统一。是否给设置页活动/资产固定图标上对应活动色？
- **审计建议**：上色，与 Sankey 一致（这是任务明确的跨页一致性要求）。

---

## 9. 实施记录（2026-11-28，Phase 2-6 已按决策完成）

用户决策：**A=chart-series；B=退款黄/平账紫独立交易色；C=二级图标继承一级、仅在图中保留明度阶梯；D=活动色上设置页图标**。已实施：

### 新颜色架构（四类角色）

| 角色 | 色板 / token | 落地 |
|---|---|---|
| ① 交易类型色 | income/expense/transfer/**refund 黄**/**adjustment 紫** | `transactionTone()` 五类（`model.ts`）；TxRow/详情的图标与金额 `--{tone}`；Badge tone |
| ② 固定业务类型色 | `--mb-color-activity-{operating,investing,financing}` | 现金流设置页活动图标、Sankey、图例三处同 token |
| ③ 类别身份色 | `--mb-chart-series-1..10`（决策 A） | `categoryToneOf`/`accountToneOf`/`accountGroupToneOf`（按根 id 稳定分槽）；设置页图标 `mb-tone-series-N`；DonutChart 按 `colorId`（根 id）取同一槽；报表树根 id、总览切片 id 同源 |
| ④ UI 状态色 | accent/warning/danger 等 | 与财务色分离；「全额退款」标签由 warning 改为 refund 业务色 |

### 改动要点
- `theme-tokens.ts`：refund 改黄、reconciliation 改为 adjustment 紫（浅深两套）；删 activity 色重复 Badge tone。
- `seriesColor.ts`：新增 `categoryColorSlot` / `categoryTone` / `categoryColorToken`（按 id 全集稳定分槽）。
- `model.ts`：新增收支/账户分类根 id 全集与 tone 助手；`transactionTone` 扩展为五类。
- 设置页（CategoriesSection/AccountsSection/CashflowSection）、流水（TxRow/详情）、图表（DonutChart + 总览/报表适配）按上表接线。
- Badge 删除死 activity tone；「全额退款」用 refund 业务色。

### 删除的旧实现
- Badge 的 `activity-*` tone 类型与 CSS（零调用）；`reconciliation` token/tone 改名 adjustment。
- 图表改按 `colorId` 取色，不再按 name（改名不换色）；`colorUniverse` 从分类名改为根 id 全集。

### 类别色如何保持稳定
`categoryRootIds(ledger)` 一次传入全集 → `stableSlotMap(FNV-1a + 线性探查)` → `SERIES_COLORS[slot]`。
设置页 tone = `series-(slot+1)`，图表色 = `var(--mb-chart-series-(slot+1))`，同一槽；二级传根 id 故继承一级。输入顺序、金额排名、月份都不影响。

### 设置页 / 流水 / 图表职责
- 设置页 / 图表 / 图例：类别身份色（同一 category id 同色）。
- 流水（列表 + 详情）：交易类型色（同一行为同色，分类身份色不覆盖）。
- 现金流活动：固定活动色，三处统一。

### Light / Dark
所有色都是 token 引用，浅深各一套；图标容器用 `color-mix(in srgb, token 14%, surface-raised)` 自动适配。

### 测试与验收
- `typecheck` 全绿；web **57 文件 / 487 用例全绿**（新增 4 用例：五类交易 tone、二级继承、账户随分组、按 id 取色改名不换色）；CSS 变量守卫通过；build 通过。
- 未提交 Git。

### 仍需人工决策
1. 「不计收支」标记仍用 warning 色——它是业务属性而非警告状态，是否改为 neutral 需产品确认。
2. 总览账户圆点（首字头像）仍用 6 槽 cat 色——它是紧凑身份标识，非分类图标；若要与设置页账户图标完全同色，需统一到 10 槽 series（会改变视觉，未擅动）。
3. `IconPickerSheet`/`EditorSheet` 预览保持中性色（无账本上下文），未上类别身份色。

---

## 10. 分类颜色自定义（后续实施，未提交）

在 Phase 2-6 的「按 id 稳定分槽」基础上，追加用户显式颜色身份：

### 规则
- **预设色板扩到 16 色**：`--mb-chart-series-1..16`，Light/Dark 各一套；存受控 token `series-1..16`，绝不存 HEX。
- **可自定义**：收支一级分类、收支二级分类、账户分类；固定语义色（现金流活动、五类交易、UI 状态）不可改。
- **默认**：`colorToken = null` → 系统按 id 稳定分槽；二级 null → 继承一级最终色。
- **显式**：用户选择后长期绑定分类；二级独立色不随一级改变；显式色在图表里优先占槽，自动分类避让，同图不撞色。

### 实现要点
- 数据库：`AccountCategory` / `TransactionCategory` 加 `colorToken String?`，迁移 `20261128110000_add_category_color_token`。
- API：受控校验 `parseOptionalCategoryColorToken`（非法 400 不落库）；配置导入导出支持（旧备份缺省兼容）。
- 前端：编辑抽屉加 16 色选择器（与图标分开，职责单一）；`resolveCategorySlots` 统一解析；`categoryColorSlots` / `accountCategoryColorSlots` 产最终槽位表；图表通过 `colorUniverse` 传 Map，与设置页同口径。
- 契约常量 `CATEGORY_COLOR_TOKENS` 与 `categoryColorSlotOfToken` 在 `packages/contracts/constants.ts` 单一来源。

### 验证
- typecheck 全绿；web **57 文件 / 491 用例全绿**（新增 4 用例：一级显式覆盖/二级独立不随父变/账户分组显式/显式占槽避让）；API **57 文件 / 443 用例全绿**（新增 2 集成用例）；CSS 变量守卫通过；build 通过。
- 未提交 Git。

### 色板区分度校准
初版 11–16 槽与 1–10 槽色相过近（最差 series-15 vs series-3：浅色 ΔE00 仅 3.30、深色 4.72）。用 CIEDE2000 全矩阵重选后：

| 槽 | 浅色 | 深色 | 色相 |
|---|---|---|---|
| 11 | `#66b011` | `#99e147` | 黄绿 |
| 12 | `#59abc0` | `#a6ced8` | 青 |
| 13 | `#b44acf` | `#d39fe0` | 紫 |
| 14 | `#b27924` | `#d6a966` | 金棕 |
| 15 | `#dd513c` | `#e7a298` | 珊瑚红 |
| 16 | `#3bb081` | `#82ceb0` | 青绿 |

全 16 色任意两槽最小 ΔE00：**浅色 3.30 → 11.69，深色 4.72 → 9.68**；浅色对白卡对比度均 ≥ 2.6。色值改动不影响已存 `series-N` 标识——用户数据绑定的是 token，主题映射变化自动生效。新增测试锁定 16 色数量/编号/无重复。

**数据库存储核实**：`dev.db` 里 `transaction_categories` 65 行全部 `colorToken=NULL`（自动分槽），`account_categories` 4 行中 1 行为 `series-1`（显式选择）、3 行 NULL。存的是受控标识或 NULL，**不是固定存 `series-1`**。

### 编辑抽屉重设计
- **顺序**：按「身份 → 外观 → 数值」重排——名称 → 类型 / 归属 / 分组 → 图标 → 颜色 → 期初余额 / 日期 / 当前余额。`category` 的「类型」从末尾提到名称之后。
- **去冗余文案**：删掉 10 段解释性 hint（图标两处、颜色两处、归属长说明、分组「将计入资产」、期初余额两处、当前余额两处、账户顺序提示），只保留 3 类必要警示：口径切换（现金等价 / 投资）、同名分组、期初冻结。图标入口文案简化为「自动 / 已选图标」；图标抽屉底部提示缩为一句。
- **色板**：`mb-set-color-grid` 从 6 列数字格（01–16）改为 **8 列两行纯色块**，选中叠白色对勾（`drop-shadow` 保证浅色块上可见）+ 深色描边；「自动」独立成头部小按钮；色块 tooltip 显示中文色名（蓝 / 珊瑚红 / 青绿…，来自 `SERIES_COLOR_LABELS` 单一来源）。
- **色板按色谱重排**：新增 `SERIES_SWATCH_ORDER`（0-based 槽位数组），展示顺序为红 → 珊瑚红 → 棕 → 橙 → 金棕 → 橄榄 → 黄绿 → 绿 → 青绿 → 青 → 浅青 → 蓝 → 紫 → 浅紫 → 品红 → 灰（置末）。**仅影响选择器 UI，不改 token 编号 / 存储槽位**——已存 `series-N` 不会变色。色块 tooltip 与 aria-label 只显示中文色名，移除 `series-x` 内部标识。
- 验证：typecheck 全绿；web **57 文件 / 493 用例全绿**；CSS 变量守卫通过。新增 1 用例锁定展示顺序是 16 槽完整排列。

#### 色板换为用户色谱 + 微调（最新）
采用用户提供的 16 色框架（编号本身即色相顺序：红→朱红→橙→琥珀→黄绿→绿→青绿→青→青蓝→天蓝→蓝→靛蓝→紫→紫红→灰→石墨灰），微调 3 个色值提升区分度：

| 槽 | 名称 | 原始 Light → 微调后 | 原始 Dark → 微调后 |
|---|---|---|---|
| 9 | 青蓝 | `#147D9B` → `#12728d` | `#50BBD6` → `#44b6d3` |
| 12 | 靛蓝 | `#514FA6` → `#474591` | `#9290E8` → `#7977e3` |
| 14 | 紫红 | `#9145A8` → `#a153b8` | `#C47BD6` → `#ce92dd` |

- 效果：全矩阵最小 ΔE00 **7.03/6.99 → 9.18/8.26**；浅色对白卡最低 3.44、深色对暗卡最低 4.37。
- **连带修正**：原 `REST_SLOT=6` 指向旧色板的灰（series-7），新色板 series-7 是青绿；改为 `REST_SLOT=15`（series-16 石墨灰，中性槽），从 `seriesColor.ts` 导出、DonutChart 引用。灰槽与最近色 ΔE00 14.01/12.22。
- **简化**：token 编号已是色谱顺序，删除 `SERIES_SWATCH_ORDER`，编辑器直接按 `CATEGORY_COLOR_TOKENS` 顺序渲染；tooltip 只显示中文色名。
- **图表口径不变**：Top 6 + 其余（金额降序）保留；一级用最终槽位表取色（含显式色），二级继承父色做明度阶梯衍生。本次只换 token→HEX 映射。

---

## 11. 图表取色与桑基停画排查（未提交）

### 资产负债环与设置不同色
- **根因**：`BalanceComposition` / `BalanceView` 从未传 `colorUniverse`，`buildBalanceTrees` 也没给一级节点写 `colorId`；`DonutChart` 只能按分类名 hash 分槽，绕开了 `accountCategoryColorSlots`（显式 `colorToken` 优先 + 按 id 稳定分槽）。
- **修复**：`buildBalanceGroups` 给分组写根账户分类 id（子分类归到其根），`buildBalanceTrees` 透传为 `colorId`；`ReportsPage` 传 `accountCategoryColorSlots(ledger)`，经 `BalanceComposition` → `CompositionDonutSide` → `DonutChart` 到 PC 双环与移动单环，图例与设置页图标同色。
- **现金流活动环**：一级节点补 `colorId`，`DonutChart` 新增 `colorById` 固定语义色覆盖；`CashView` 按活动分组套 `--mb-color-activity-*`，与桑基 ribbon、设置页活动色一致，二级分类仍继承父色明度阶梯。

### 桑基图停画
- **根因**：API 账本只有当日余额快照、没有历史流水。`deriveCashSankey` 仍用 `accountBalancesAt` 回放，把「当前余额」同时当成区间期初和期末，逐账户差额恰好等于本期净流量；真实账本（2026-10）复现为「期初差 ¥4,606.77」，图被停画。
- **修复**：账本无流水时不再伪造逐账户时点余额——账户层只取本期有流的账户，跳过逐账户余额断言与节点下方假余额读数；总额守恒仍按后端 `startCash` / `endCash` 强校验。自带流水的本地 / 测试账本行为不变。
- 同一真实账本复现结果：`invalid` → `ready`（期初 9,709,302 分、期末 10,169,979 分、流入 4,503,522 分、流出 4,042,845 分、差额 0）。

### 验证
- typecheck 全绿；web 57 文件 / 496 用例全绿（新增 3 用例：资产负债环取设置槽位、活动环取活动色、无流水 API 账本桑基绘制且不画假余额）。
- 已暂存 Git，未提交。
