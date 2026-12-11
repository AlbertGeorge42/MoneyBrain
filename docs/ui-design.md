# UI 设计与交互规范

> 本文是**界面视觉、交互与「未来报表」口径的唯一来源**：写新页面、改 token、判断某个交互该怎么表现、核对推演数字时看这里。
> 账务口径见 [requirements.md](requirements.md)，代码结构见 [architecture.md](architecture.md)，编码规则见 [dev-guide.md](dev-guide.md)，待办见 [roadmap.md](roadmap.md)。
> 本文只写**规则与理由**，不复述已完成的实现过程；历史在 git 里。文档与代码不一致时，先确认哪个是错的，当场改齐。

## 1. 信息架构

| 平台 | 导航 | 说明 |
|---|---|---|
| PC | 侧栏 5 项：总览 · 流水 · 报表 · 预算 · 设置 | 账户归属在设置的账户分类分区，不独立成页；≥768px 显示完整侧栏，768–1023px 收窄为 64px 图标轨 |
| 移动 | 底部 5 项 + 悬浮「＋」 | 账户从「设置 → 账户分类」进入；<768px 走独立组件树 |

- **设置 6 分区**（以 `features/settings/settingsModel.ts` 为准）：配置中心 3 项（账户分类 / 收支分类 / 现金流分类）+ 通用 3 项（外观主题 / 列表显示 / 数据）。备份由软件内部管理，不在设置里占分区或配置面板；投资资产类型配置已删除——后端无更新载体。
- **期初余额归账户分类**：账户编辑抽屉里填期初余额与日期；已设锚点且有流水时冻结，未设锚点的导入账户仍可补录。数据区分裂出第二套期初表单或导入后强制补录弹窗都不允许。
- **数据分区布局**：三张卡共用同一间距（移动端收紧一档）。① 「导出与导入」合并卡：顶部是共用交易日期范围（预览时只读）作为卡内普通配置行，不另套灰色外框，下方桌面并排 / 移动上下排列导出与导入两栏，标题只写「导出」「导入」，用分隔线而非嵌套卡片，不写「日期同时作用于两者」之类的冗余说明——位置本身表达共用；两栏都是「配置 → 预览 → 确认」两步，都能「上一步」退回，导入文件用共享 `Button` 选择；② 近期备份卡片，默认只显示最近一份摘要与保留份数，双端都直接点这份摘要横条，不再另设入口按钮：桌面在卡片内折叠展开列表（折叠向左、展开向下），移动端以右箭头进入独立备份子页，列表按落盘时间新→旧展示定时 / 清空前 / 手动备份，提供「立即备份」与逐份「恢复」——恢复走覆盖导入链路并逐字输入「恢复备份」确认；③ 危险操作通栏置底。不展示导入记录，卡标题不挂标签、不写重复说明段落。外层设置面板在本分区不套壳，避免卡片套卡片。
- **日期选择全项目唯一**：`features/shared/datePicker/DatePicker`（PC 浮层 / 移动底部面板 / 快捷预设 / 反选自动交换）。数据分区只渲染一份 `DateRangeFields` 适配到整数日范围，导出与导入共用该状态；禁止再出现原生 `input[type=date]`。
- **危险操作两种清空按严重程度递进**：先「清空交易」再「清空账本」，后者用实心态按钮强调；移动端两个按钮用 `sm` 档，说明与按钮同行、按钮靠右，与备份列表项布局一致（共享 Button 不再统一抬到 44px 命中区）；各自一句话说明保留/删除范围、各自确认词。清空前由后端内部自动留一份加密备份，抽屉只提示这一句，不再要求用户手动导出；确认词逐字校验。
- **报表共享一个全局期间**，切换报表不改变期间；同类配置只有一个权威入口，报表页不内嵌配置弹窗，只保留跳转。
- **新功能放哪**：按「这笔钱/这个数字属于哪个象限」判断——Flow 流水、Stock 总览、Plan 预算、Insight 报表；跨页面复用的组件进 `features/shared`，不新建 `pages/`、`queries/`、`ui/`、`hooks/` 目录。
- 页面层级最多三层：页面 → 分区（SectionBlock）→ 卡片 / 设置行。禁止弹窗套弹窗。

## 2. 视觉

### 2.1 token 只有一个来源

| 类别 | 定义处 | 规则 |
|---|---|---|
| 结构（间距 / 字号 / 行高 / 圆角 / 尺寸 / z-index） | `styles/theme/variables.css` | 只用 `--mb-*`；被 `createTheme` 映射的字号 / 行高 / 间距 / 圆角必须定义在 `:root`（Mantine 在 `:root` 注入 `var(--mb-*)`，自定义属性在声明处解析），其余可在 shell 作用域；引用即定义，CSS 引用未定义变量不报错、会静默回退 |
| 颜色 / 阴影 | `styles/theme/theme-tokens.ts` 的 `cssVariablesResolver` | 随 Mantine colorScheme 注入 `:root`；扩展 `brand` / `danger` 两套 10 档色阶，危险文字 / 实心 / 填充直接引用 Mantine 派生变量，只有档位选择无法被派生表达的语义才留 `--mb-*`；业务 CSS/TSX 不得手写色值 |
| 主题状态 | Mantine `createTheme` + `localStorageColorSchemeManager` | `light / dark / auto` 三档，存储键 `moneybrain-theme-mode`；不自建 Context 或第二套 token 表 |

- `--mantine-*` 由 Mantine 注入，业务 CSS 只读、不得自行覆盖（唯一例外是 resolver 统一注入的 `--mantine-color-error` 和 danger 的 filled / outline 派生变量）；`--ant-*` 已随 AntD 移除，引用数必须为 0。
- **不定义纯转发 token**：值完全相同的语义别名一律删掉，业务侧直接引用 Mantine 变量。Mantine 扩展 `brand`（`primaryColor`）与 `danger` 两套 10 档色阶；危险文字 / 描边由 resolver 把 `--mantine-color-error`、`--mantine-color-danger-outline` 按明暗指向 `danger-9` / `danger-5`，实心由 resolver 把 `danger-filled` / `filled-hover` 指向 `danger-8` / `danger-9`，outline hover 指向 `--mb-color-danger-bg`。危险按钮自身不写任何状态色 CSS，全部交给 Mantine Button 的 `variant` 与 `--button-*` 派生。填充面读 `--mantine-primary-color-filled`，focus 环直接读 `--mb-color-accent`。只保留四个档位选择无法被 Mantine 派生规则表达的语义：`accent`（浅 `brand-8` / 深 `brand-5`，Mantine 的 text/filled 恒取 5 档）、`on-accent-fill`（`#0D1005` 不在 10 档内）、`accent-soft`、`danger-bg`（不透明浅底）。中性色只走 `--mb-*` 语义 token。同色系浅底由 `color-mix(in srgb, <语义色> 14%, var(--mb-color-surface-raised))` 派生，accent 交互态由 `--mantine-primary-color-filled` 派生，都不另设 token。
- **字体单栈**：正文 / 标题 / 数字同族，只有 `--mb-font` 一个字体栈；数字靠 `body` 的 `tabular-nums` 对齐，不再分 display / num 别名。字号只取 `--mb-font-size-0…6` 七档（12/13/14/16/20/28/40px，最小 12px），字重只取 400 / 500 / 600。不写 `font-family` 字面量，不用 10/11px。
- **尺寸 token 命名**：统一为 `--mb-{主体}-{属性}[-{变体}]`，属性用完整单词（不用 `w/h/fs/s/lh` 缩写），变体放末尾且用 `xs/sm/md/lg/xl/pill` 或序号。已符合该结构的类别（`radius-*`、`border-width`、`layer-*`）不再另起命名。字间距与单组件专属尺寸（如进度条缺口 8px、Segmented 上限 480px、报表折叠槽 22px）保留局部 CSS 值，不进全局表。
- **尺寸 token 全集（46 个，颜色 / 阴影 / 动效时长另计）**：

  | 类别 | Token | 值 |
  |---|---|---|
  | 字体 | `--mb-font` | 单字体栈 |
  | 字号 7 | `--mb-font-size-0…6` | 12/13/14/16/20/28/40px |
  | 行高 2 | `--mb-line-height-tight/body` | 1.2 / 1.55 |
  | 间距 7 | `--mb-space-1…7` | 4/8/12/16/24/32/48px |
  | 圆角 5 | `--mb-radius-xs/sm/md/lg/pill` | 6/10/14/20/999px |
  | 边框 1 | `--mb-border-width` | 1px |
  | 语义内距 2 | `--mb-card-padding` / `--mb-page-padding-mobile` | 20 / 26px |
  | 控件高度 3 | `--mb-control-height-sm/md/lg` | 32/38/44px |
  | 触控导航 3 | `--mb-touch` / `--mb-mobile-nav-height` / `--mb-mobile-fab-bottom` | 44 / 68 / 76px |
  | 行高底栏 3 | `--mb-table-row-height` / `--mb-dock-height` / `--mb-dock-batch-height` | 29 / 36 / 56px |
  | 布局 6 | `--mb-sidebar-width` / `--mb-sidebar-rail-width` / `--mb-preview-width` / `--mb-overlay-width-sm/md/lg` | 236 / 64 / 390 / 380/440/640px |
  | 层级 6 | `--mb-layer-dock/popover/fab/overlay/sheet/toast` | 50/60/110/160/300/600 |

  新增尺寸必须先判断能否复用现有 token 或直接用局部值；只有跨组件复用且语义稳定的尺寸才进这张表。
- **颜色只表达方向**：收入绿、支出红、转账蓝、退款黄、平账紫；分类色只用于图标与图表，不用于金额文字。金额一律带单位、右对齐、千分位、负号统一。
- 一屏一个主数字（hero），其余降级；暗色不是反色，需单独校验对比度与图表色板。

### 2.2 颜色语义（改色前先看这几条）

1. **accent 双档**：`--mb-color-accent` 只用于文字 / 图标 / 链接 / focus 环（浅 `brand-8`、深 `brand-5`）；`--mantine-primary-color-filled` 只用于填充面。亮色下所有填充面统一 1px 描边 `#356B0C`（填充对页面仅 1.39，形状必须由描边定义），填充上文字用 `on-accent-fill` `#0D1005`，禁止默认白字。hover 由 `--mantine-primary-color-filled` 混 `text-primary` 派生（浅色压暗、深色提亮），pressed 混 `on-accent-fill` 派生，不单独存档。
2. **支出色是硬要求**：`expense` 必须与 `+` / `−` 符号、右对齐金额列同时出现——亮色 deutan 下支出与收入绿 ΔE 仅 3.2，颜色本身不可分。支出禁用橙色 / 正红；不设 `expense-display`，大额金额、图表与 Hero 负向都统一用 `expense`。
3. **danger 只给破坏性动作**（删除 / 清空 / 覆盖 / 退出未保存），且必须「图标 + 动词文案 + 二次确认」；危险按钮统一由 `shared/Button` 的 `danger` / `danger-solid` 变体承载（内部就是 Mantine `Button color="danger"` 的 outline / filled，几何与状态同其他变体共用一套三档规则），Mantine `TextInput` 的 error 态跟随 `colors.danger` 的合格档位；普通错误用 `text-primary` + ⚠。
4. **投资页正负色 = 全局正绿负红**：盈利 `income`、亏损 `expense`，图例写「收入/支出」「盈利/亏损」，禁用「涨/跌」。
5. **主卡随主题切换层级**：浅色 = `surface-raised` + `border` + `sh-1`，暗色 = 高一档底色 + 1px `hero-line` 高光边；不做浅色深底反白卡。
6. **图表只走 1:1 viewBox**：宽度按容器实测写入，高度只由 `features/shared/chartLayout.ts` 的 `CHART_HEIGHT` 提供；禁 `preserveAspectRatio="none"`，`padL` 按最长刻度文字宽度推算。

### 2.2.1 金融语义色分层

颜色 token 按语义分层，**层与层之间不互相借用**；色值只在 `styles/theme/theme-tokens.ts` 定义，明暗各一份。

```text
金融方向   income / expense / transfer          → 金额与资金方向
交易类型   refund / adjustment                  → 只标识「这是什么类型」
现金流活动 activity-operating / -investing / -financing → 分类语义
状态       warning / danger                     → 警示与破坏性操作
分类身份   palette-1…16                       → 分类图标 / 列表 / 图表 / Legend / 账户圆点
图表视觉   grid / chart-sub-*                 → 无业务语义的可视化槽位；axis / tooltip 复用基础 token
```

边界规则：

0. **状态色不借用金额方向色**：`danger` 只给破坏性操作与错误文案，`warning` 只给警示提示；两者都不得用 `expense` 代替。金额方向的红是 `expense`（收支负数），危险操作的红是 `danger`（红色阶），语义层次不同。危险文字 / 描边由 resolver 的 `--mantine-color-error` 与 `--mantine-color-danger-outline` 按明暗指向 `danger-9` / `danger-5`，实心与 hover 由 `danger-filled` / `danger-filled-hover` 指向 `danger-8` / `danger-9` + 白字（`autoContrast={false}`），浅底由 `--mb-color-danger-bg` 与 `danger-outline-hover` 承载。`Button` 的 `danger` / `danger-solid` variant 直接是 Mantine `Button color="danger"` 的 outline / filled，业务 CSS 不写状态色。
1. `refund` 只标记退款类型（badge / 图标 / 辅助文字），**不改变金额方向色**；退款金额仍按冲减方向用 `income` 或 `expense`。
2. `adjustment` 只标记真正的平账 / 调整分录，**不等于通用中性**。普通中性连接、折叠后的中间节点、不属于收支的技术性流用通用中性色（`text-tertiary`），不得借用 `adjustment`。
3. `activity-*` 是现金流活动分类色，**不表达收入 / 支出、盈利 / 亏损或正负方向**。特别注意 `activity-operating` 是橄榄绿，与 `income` 的绿色不是同一语义——不要把它读成「绿色正向」。
4. `activity-*` 不给金额着色。经营活动下 `+¥10,000` 仍用 `income`、`−¥6,000` 仍用 `expense`；投资、筹资同理。节点 / 分类颜色表达「是什么活动」，金额颜色表达「资金方向」。
5. `palette-*` 是统一动态分类身份色池，**不承担金融语义**；同一分类在设置页图标、列表、构成环、Legend、账户圆点取同一槽位。现金流桑基的节点竖条与 ribbon **共用一套活动色调**（经营 / 投资 / 筹资），一条流从源到汇颜色连贯；账户列与无活动的流用普通中性 `text-tertiary`，内部转账用 `transfer`。方向由左右列位置、`+/−` 与右对齐表达，不靠颜色。
6. 颜色永远不是唯一信息载体：金额必须有 `+ / −` 与右对齐；交易类型与活动分类必须有文字标签；图例、图标、固定列位置提供冗余编码，满足色盲场景可读性。

### 2.2.2 统一分类身份色池

- 全项目只有一套动态分类色池：`--mb-color-palette-1~16`，色值沿用原 `chart-series-1~16`；浅 / 深主题各一份且槽位色相一一对应。`cat-1~6` 与 `chart-series-*` 已删除，不再有第二套分类色池。
- 分类身份色由 `shared/seriesColor.ts` 的 `stableSlotMap` / `resolvePaletteSlots` 统一分配：身份按 id 哈希、输入顺序不参与、显式 `colorToken` 优先占槽、自动项避让显式槽；排序不跳色，改名不换色。
- 持久化、API、导入导出统一使用 `palette-N`。`series-N` 已通过一次性数据库迁移全量改名，旧格式备份不再兼容，代码中不保留任何旧值映射或双格式读取。
- `REST_SLOT` 固定为第 16 槽（`palette-16` 石墨灰），用于「其余 N 类」；不额外新增中性色 token。二级环子色是父色的明度阶梯，不是独立色池。
- `asset-*`、`activity-*`、财务方向色与状态色保持独立，即使视觉同值也不合并进 `palette-*`。

### 2.2.3 交互原语与按钮体系

统一分层为 `Feature → shared primitives → Mantine → theme tokens`：业务组件只使用项目共享原语，不直接 import Mantine 交互组件，也不在 feature CSS 里重画按钮。

| 语义 | 共享原语 | Mantine 底层 |
|---|---|---|
| 主 / 次 / 轻量 / 危险 / 链接 / 行内文字 / 导航 | `shared/Button`（`primary / secondary / ghost / danger / danger-solid / link / text / nav`） | `Button` |
| 图标动作、折叠、前后翻页 | `shared/IconButton` | `ActionIcon` |
| 开关 | `shared/Switch` | `Switch` |
| 互斥选项 / 模式 / 参数 | `shared/Segmented` | `SegmentedControl` |
| 独立内容区导航 | `shared/Tabs`（含 `Tabs.Panel` 静态入口） | `Tabs`（`variant="default"`） |
| Toast 动作 | `shared/ToastAction` | `UnstyledButton` |

- Button 三档：`sm 32 / md 38 / lg 44`，字号 `12 / 13 / 14`，内距 `8 / 12 / 16`；圆角统一 `--mb-radius-sm`，图标间距统一 `--mb-space-1`。三档尺寸双端一致，移动端不再统一放大命中区。
- `pressed` 是通用按压态（输出 `aria-pressed` + 共享激活样式），不再保留 `toggle` 变体；互斥选择用 `Segmented`（radio 语义），导航页签用 `Tabs`（tablist 语义），不再用按钮堆出第二套选择控件。
- Button 与 IconButton 的 hover / active / focus / disabled / loading 全由 Mantine 管理；共享 CSS 只放几何、图标间距与通用按压态。Feature CSS 只允许布局 / 定位 / 业务指示条，不得写按钮的 background / border / color / font-size / height / padding / hover。
- Danger 只有 `danger`（描边）和 `danger-solid`（实心）两档，均由 `theme-tokens.ts` 的 resolver 统一给色，业务侧零状态色 CSS。
- Toast Action 三族共用一份无下划线、继承色的轻量文字操作；Shell / Transaction 不再各写一套。

**Segmented / Tabs 使用边界（硬性）**：判断依据是交互语义，不是当前长相。

- `Segmented` 用于**同一上下文内的互斥选项、模式与参数切换**（交易类型筛选、排序、时间粒度、预算周期、主题、账户分组、收支分类等）：底层 Mantine `SegmentedControl`，按钮同圆角轨道 + 滑动选中背景，radio 语义。保留 `tone` / `fill` / `bordered` / `scrollable`，样式只在 `features/shared/segmented.css`。
- Segmented **高度双端统一 `32px`，不随 size 档位或设备变化**：移动端不再抬到 `44px` 触控高度，与桌面端同高，避免同一页里出现高度差；`size` 三档只决定字号 `12 / 13 / 14` 与水平内距 `6 / 10 / 14`（信息密度）。`bordered` 只换边框颜色，轨道用透明 border 占位，不额外抬高 2px。轨道与选中背景圆角统一 `--mb-radius-sm`（10px，与 Button 一致），不用 999px 胶囊。非铺满时宽度由内容决定，`fill` 才铺满并等分每段，上限统一 `480px`（局部值，Segmented 专属，无跨组件复用价值故不设 Token）；feature CSS 不得另设 `max-width` 兜底。滑动选中背景走 Mantine 原生过渡，时长 `--mb-dur-2`（280ms），不做第二套动画。
- `Tabs` 用于**具有独立内容区域与导航语义的切换**（如报表视图）：底层 Mantine `Tabs`，统一 `variant="default"`，文字选中态 + 底部指示线，tablist 语义。保留 `Tabs.List` / `Tabs.Tab` / `Tabs.Panel` 与 Mantine 键盘导航；允许业务层只渲染 List，Panel 由业务组件自行管理。样式只在 `features/shared/tabs.css`，不实现 Segmented 的胶囊轨道、选中背景或滑动动画。
- 禁止把简单互斥选择做成 Tabs，也禁止用 Segmented 承担页面导航；feature CSS 不得给 Tabs 补 Segmented 风格外观。

### 2.3 进度条（面 / 字分离）

条面颜色独立于文字色，**提高彩度而不是压暗**；这些 token **只用于条面，不用于任何文字**。轨道独立为 `--mb-progress-track`（浅 `#A4A8A2` / 暗 `#4A5257`），条高 6px、圆角、无描边。

**验收口径**（旧的「填充对轨道固定 3:1」已作废）：

1. 填充对卡片底色 ≥4.0；
2. 填充对轨道 **≥1.6 明度比且 ΔE00 ≥20**；
3. 状态必须同时有**文字承载**（剩余 / 接近上限 / 已达上限 / 超支 / 还差 / 已达成 / 不计入预算），色条是冗余编码，不能是唯一信息源。

原因：3:1 是给「只能靠颜色理解」的图形用的；我们的状态有文字，卡 3:1 反而逼出反主题的深色。

| Token | 浅色 | 暗色 | 含义 |
|---|---|---|---|
| `--mb-progress-normal` | `#2E8A57` | `#3FA572` | 良好：支出仍在计划内 / 收入已达成（不设第二个绿） |
| `--mb-progress-neutral` | `#425B70` | `#8EA8BF` | 进行中：收入未达成 |
| `--mb-progress-warning` | `#C26600` | `#C9822F` | 接近上限（支出 80–100%） |
| `--mb-progress-over` | `#CA4D40` | `#C9615F` | 超支（支出 >100%） |
| `--mb-progress-track` | `#A4A8A2` | `#4A5257` | 轨道（装饰，不承担状态） |

- **绿只出现两处**：支出仍在计划内、收入已达成。**neutral 有两种用法**：收入进行中画钢色条并保留 100% 刻度；转账 / 不计入预算不渲染条、不渲染刻度缺口（整条只有轨道）。
- **超支表现（0–130% 刻度）**：轨道统一 `--mb-progress-track`；100% 预算位在 76.9231%，画一条 2px 与轨道同色的竖缺口；`percent > 100` 时条面连续跨过缺口。宽度取 `max(真实宽度, calc(76.9231% + 8px))`（8px = 2px 缺口 + 6px 红段），超过 130% 钳在右端。
- 文字规则回到文字体系：名称恒 `primary`，`normal` / `neutral` 状态文字 `secondary`，只有 `warning` / `over` 用语义色并带图标。

### 2.4 双端与断点

PC 与移动是**两套独立结构**，不是同一棵树的响应式缩放：桌面是「浏览与洞察」，移动是「单手快速录入」，信息密度、导航、主动作位置本就不同。

| 阈值 | 行为 |
|---|---|
| `< 768px` | 设备切换：移动组件树 + 底部导航；`DesignApp.tsx` 的 `(max-width: 767px)` 是唯一设备判定 |
| `768–1023px` | 侧栏由 236px 收窄为 **64px 图标轨**（`--mb-sidebar-rail-width`），不是收起、不是单栏降级 |
| `≥ 1024px` | 完整侧栏 236px + 多栏内容 |

- 设备判定只有一个常量 + 一个 hook；CSS 媒体查询阈值不得各写各的裸数字（CSS 自定义属性在 `@media` 条件中不生效，需构建期解析或由单一选择器切换）。
- **浮层宿主：一份内容，两处外壳**——按操作语义选外壳：查看详情 / 编辑详情 / 图表下钻一律用侧滑抽屉（`shared/Sheet.tsx` 的 `variant="report"`，`shared/sheet.css` 全局加载一次），PC 贴右、移动自底部升起；居中对话框只用于就地确认与短表单（批量操作、快速记账），由 `shared/Modal.tsx` 单一配置收口，feature 不再内联 classNames。全项目只有一份交易详情实现：总览最近交易、流水页与图表下钻点行都打开 `TransactionDetailPanel`；总览不再有只读详情弹窗。抽屉与对话框都必须常驻渲染、`opened` 由父级布尔受控——条件挂载 + `opened` 恒 true 会让 Mantine 跳过进入 / 退出动画。`variant="transaction"` 只供筛选 / 显示 / 批量条使用。
- 移动端：表单一律底部 Sheet，保存按钮吸底并避让安全区；触控目标 ≥44×44、列表行高 ≥56；每屏只保留 1 个主图，其余折叠为数字；时间选择全站同一交互（底部抽屉 + 预设 chip）。
- **底部导航**：高度唯一走 `--mb-mobile-nav-height`（`--mb-touch + --mb-space-5` = 68px），44px 导航按钮在 nav 内垂直居中，图标与文字上下留白均衡、不贴顶。FAB 底距与滚动留白统一引用 `--mb-mobile-fab-bottom`（`nav-h + --mb-space-2`），保持 FAB 与导航 8px 固定间隙；报表页通道也引用同一基准，不散落裸 `44 + 24` 计算。
- **Overlay 唯一结构契约**：Sheet 与 Modal 共用 `shared/overlay.css` 的 `frame > scroll + footer`，Header 固定 / Body 独立滚动 / Footer 固定右对齐。**`actions` prop 是唯一 Footer API**，业务组件不得在 children 内自建 footer / actions / sticky / absolute bottom bar。尺寸走语义档位 `--mb-overlay-width-sm/md/lg`（380 / 440 / 640），调用方用 `size="sm|md|lg"`，不散落裸数字；Modal 与 Sheet 共用这套档位，Modal 不再有独立宽度 token（原 600px 已合并到 lg 640px）。**桌面抽屉外观由容器统一**：Sheet 在桌面给 content 加 `is-desktop mb-overlay-shell`，`overlay.css` 一处定义满高（`height:100%; max-height:100vh`）与直角（`border-radius:0`），feature 不再自定桌面圆角 / max-height（预算抽屉曾因此底部被截断、设置抽屉曾留左圆角）。移动端保留底部升起的上圆角。Modal 与 Sheet 同样登记 overlay registry（浮层打开时禁用全局「记一笔」入口）。
- 特殊交互允许 variant 但不得形成第二套结构：记账 PC Modal / Mobile Sheet 共用同一表单与 footer 语义；日期 PC Popover / Mobile Sheet 共用同一 `actions` 节点（Tab 循环范围随之覆盖 Footer）。表单内联的上下文操作（如预算详情的"按实际调整 / 保存限额"）属于表单内容，不是弹窗级 Footer，保留在内联位置。按钮顺序为次要操作（ghost）在前、主操作（primary / danger-solid）在后。
- **交易 ⇄ 退款跳转只有一份视觉**：`shared/TxLink.tsx` + `txLink.css` 是「点此打开另一笔交易」的唯一实现，两个方向（退款→原交易、原交易→退款）必须共用。**不用 accent 黄绿表达可跳转**（与收入绿混淆且过于抢眼），改用中性文字（`--mb-color-text-secondary`）+ 虚线下划线 + 外链箭头，hover 转 primary、下划线转实线；箭头形状而非颜色表达"可跳转"。流水行的行内入口用同一组件，只保留 44px 命中区扩展。
- **总览两端同序**：净资产 → 最近交易 → 本月预算 → 净资产走势 → 支出趋势 → 支出分类。净资产下方的双模块 PC 走 `mb-dp-pair` 两列等宽等高、最近交易在左预算在右；移动端同一组走原生横滑，卡片约 85% 屏宽并露出下一张，隐藏滚动条但保留键盘 / 触摸滚动。两张等高折线图在 PC 并排、支出分类环独占一行并收窄内容居中；移动端图表单列。

### 2.5 骨架原语

四个原语 + 一个允许关系：`PageShell > (Head, ControlRow?, SectionBlock*)`；`SectionBlock > (SectionTitle, Card*, SettingRow*)`；`SettingRow` 是唯一承载「label 在左、控件在右」的行原语。

| 原语 | 职责 | 关键数值 |
|---|---|---|
| `PageShell` | 页面三段（页头 / 控件行 / 内容）的存在与段间距 | 内容左右内距 28（移动 26）、上内距 28（移动 8）、底部留白 28（移动 116）、最大宽 1120；段间距 16 |
| `ControlRow` | 页面级控件唯一容身处，紧跟页头 | 行内控件间距 `--mb-space-3`（12px），与 32–44px 控件高度约 2.7–3.7:1；时间器 / 分段控件 / 筛选器；**页级动作（新增、设置、导出）只能在 Head 右侧** |
| `SettingRow` | label 左、控件右 | 行高与对齐以组件实现为准；侧栏信息块复用 `stack` 变体 |
| `SectionBlock` | 分区标题 + 卡片 / 设置行 | 标题字号、间距、卡片内距以组件实现为准 |

页面根节点不得自写 `padding-top` / `max-width` / `gap`；页头内不得放时间选择器、筛选器、分段控件；禁止负 margin 把后续块顶上来。实现见 `features/shared/skeleton/`。

## 3. 交互

### 3.1 记账与流水

- **3 步内记完一笔**：类型默认上次使用、金额自动聚焦、分类最近优先、账户默认上次、日期默认今天；手续费 / 优惠券 / 不计收支折叠进「更多」。支持连续录入（保存后回到金额输入）。
- **撤销优先**：单条删除不弹确认，改为「已删除 · 撤销」；批量删除、清空、覆盖导入才二次确认，且写明对象与数量。
- **退款**只能从原交易发起，自动带出原账户 / 分类，金额默认原交易金额且允许高于原额；原交易显示「已退款 ¥50」。**转账**转出 / 转入并排，手续费独立并说明「手续费计入支出」。
- 搜索匹配备注、分类、账户、金额；筛选与搜索叠加生效；无结果 ≠ 冷启动，给出可操作的清空条件。「本月」笔数不含未来，未来分组自证。
- 批量操作（改分类 / 删除）必须先看到选中笔数与影响范围，结果可撤销。
- **流水行两段式**：主行是分类名 + 备注，副行是**交易类型 · 账户**；转账也是「交易类型 · 源账户 → 目的账户」，不省掉交易类型。移动端与 PC 用同一个 `TxRow` 组件，只换行距 / 图标尺寸 / 点击区，**字重、字号、颜色完全一致**——移动端同样显示类别。
- **流水分批渲染**：一次只渲染前若干个日期分组，PC 点「查看更多」继续加载，移动端滚动到底自动追加；合计与笔数始终按完整筛选结果算，不随已渲染的分组变化。

### 3.1.1 配置列表（设置页 · 账户分类 / 收支分类 / 现金流分类）

- 三个分区的行结构一致：折叠位 + 图标 + 名称 + 行尾 `⋯` 菜单 + 最右侧拖拽手柄，手柄在所有行末尾对齐。一 / 二级行的图标同一起点，不靠缩进区分层级；层级只用字重表达（一级 600、二级 400），颜色与行高一致。**排序一律拖拽**，只允许竖直方向（水平位移归零），不提供上移 / 下移按钮；手柄即拖拽入口。
- 行内操作统一走 `RowMenu`（编辑 / 移动到… / 删除），删除带二次确认、菜单项只显示文字不放补充说明；账户分组、账户、收支分类、现金流分类共用同一个菜单组件。现金流里资产标记 / 经营活动这类固定一级分组也用同一行结构（内置图标、行尾手柄），但**不提供 `RowMenu`**——它们是固定口径，不可编辑或移动。资产标记图标用固定业务色：现金红、投资蓝、其他灰，不参与用户可自定义的 `palette` 分类身份色；经营活动仍用活动色。
- **所有折叠列表默认收起**：账户分组、收支分类、现金流分类与四张报表的分类 / 分组树都从 `shared/foldState` 取同一口径，只有显式展开过的节点才显示子行。
- 相同语义的按钮视觉一致：分区工具栏里的「新增 X」是 primary + 加号图标，空态里的「新增 X」是 primary + 加号图标，页面级页头动作（显示 / 新增）走共享的 `HeadAction`（内部是 `Button variant="ghost" size="sm"`）。
- **图标选择器独立成抽屉**：编辑抽屉只留当前图标与「选择图标」入口，完整网格（分组 + 搜索）在独立抽屉里展开，避免图标变多后编辑表单被挤出屏幕。

### 3.2 报表

- 统一时间条：`day / week / month / quarter / year` 五粒度，四张报表（资产负债 / 收支 / 现金流 / 投资分析）共用同一时间选择器；投资页只消费派生出的 `from/to`，统计逻辑/Hook/API 不感知时间状态形状。**时间状态只有一份原始选择**：`selectionRange` + `granularity`；资产负债不再是独立单点模型，`point = dateRange.to`（Range 结束日对应粒度桶末），不另存锚点。查询范围 `dateRange = resolveRange(selectionRange, granularity)` 由纯函数派生。切粒度只改粒度，不写原始选择，因此 A → B → A 必然回到同一结果；`resolveRange` 对起止分别对齐自然周期，支持多周期跨度。
- **派生范围驱动查询**：Query Key、API 参数、下钻统一使用派生 `dateRange/point`，`selectionRange` 与 `preset` 不进入缓存键。未来端超出上限时只裁剪派生值、不改原始选择；实际与预测仍按 `today` 分界。相同实际范围可跨不同原始选择复用缓存。
- **日期导航按当前粒度移动整段范围**：上一期 / 下一期按当前粒度平移整个 `selectionRange`，保持周期数量不变（月 10–11 上一期为 9–10；季 Q2–Q3 上一期为 Q1–Q2）。移动时同步更新原始选择，派生范围随之重算。「自选」保留原起止，切回自然粒度按原始选择重新对齐。
- **粒度选择器等权平铺**：单个 `Segmented` 平铺日 / 周 / 月 / 季 / 年五个选项，不分层、不隐藏、不新增第二套粒度控件。
- **统计粒度不等于图表展示粒度**：`displayGranularityOf(dateRange, granularity, today)` 是唯一派生入口，不写回时间状态。用户范围内只有一个统计桶时按 `年→月、季→月、月→日、周→日、日→日` 自动向下展开，并把该桶完整展示（单月闰年 29 天完整出现）；**多个统计桶时直接整段展示用户所选范围，不做默认窗口截断、不改变用户粒度**。未来细化若超出更细粒度的上限则退回统计粒度。自动细化只影响图表数据点与横轴，汇总、分类、表格、`granularity` 显示值都不变，并在图表卡给一行轻量说明。
- **两表图表口径分工**：资产负债走势取各桶末真实快照（三线共用同一组标签）；收支柱状图仅在展示粒度与统计口径不同时补一次图表专用序列请求，合计与分类汇总仍走主报告；现金流与投资分析不参与自动细化。两图的桶标签统一取 domain 的 `bucketLabelOf`（日 = `YYYY-MM-DD`、周 = ISO 周、月 = `YYYY-MM`、季 = `YYYY-Qn`、年 = `YYYY`），前端 `listBuckets` 与收支历史序列都不再另写一份。
- **图表专用请求未返回时留空**：资产负债走势不回退到 bootstrap 的固定月度序列，收支柱状图不回退到与展示粒度不符的粗粒度序列；汇总与分类照常由主报告渲染。时点快照与期间发生额仍是两种不同业务语义，不强行统一。
- **日期选择器按粒度分档**：日看日历网格、周看周列表、月看 12 个月、季看一年 4 季、年看年份窗口；日期显示只到该粒度（月粒度不显示日），快速选择只提供该粒度支持的预设（不支持的不出现，而不是置灰）；预设与徽标这类文字标签一律方角（`--mb-radius-sm`），不用椭圆胶囊，高度固定 32px，双端一致。
- 明细表两组 + 二级项可折叠，**默认全部收起**；列集合固定，不提供显示口径配置。**下钻从报表 → 明细 → 相关流水抽屉**，条件（账户 + 期间 + 分类）全程带上，笔数与金额同源。四张报表的表格行与构成环是同一对象的两个等价入口：一级、二级行点击都开下钻抽屉（折叠箭头有 `stopPropagation`，点箭头只展开、点行才下钻）；现金流环与表格共用 `cashDrillTarget` 构造 `DrillTarget`，避免两处口径漂移。
- **对账差以角标说明**，不常驻整行对账条：`经营净额 不含修正 ¥2.40`。差额必须为 0，见 [requirements.md](requirements.md) §3.6。手续费已由后端计入现金流（桑基单列「手续费」支出节点），前端不再显示「不计」提示。
- 构成图「其余」与下钻同口径；现金流桑基**守恒优先于好看**，流入必须等于流出 + 净额。
- 收支表父子行：子级只做拆分展示，不挂冗余角标；构成环与表格共用同一份分类树。
- **全项目只有一种占比环**：总览支出分类环与收支 / 资产负债 / 现金流构成环都走 `shared/DonutChart` 的同一份绘制与样式——图例恒在环下方（移动端 44px 命中区）、Top 6 + 「其余 N 类」、两级下钻、相同环厚与取色。`mergeTail` **先按金额降序再取 Top 6**，「其余」只收尾部最小类，避免后端拖拽顺序把大分类挤进其余导致占比虚高；取色按分类身份哈希、与顺序无关，排序不跳色。总览不再有右侧可折叠图例的另一种环，其扁平切片 → 环节点适配内联在 `OverviewPage`，没有独立适配文件。预算页的 `Ring` 是单值完成度指示（conic-gradient、不可点），语义不同，不并入占比环。
- **四条环下钻链路统一为「环 → 抽屉 → 可编辑详情」**：收支 / 资产负债 / 现金流 / 总览的环点击都构造同一份 `DrillTarget`，走 `buildDrillFor` + 唯一 `DrillDrawer`，不再跳流水页。抽屉标题就是下钻对象名（不加「· 下钻」后缀），关闭只用右上角 X，不再重复放「关闭」按钮。抽屉统一显示「语义化指标 + 子项栏 + 相关流水」：指标名由 `DrillTarget.amountLabel` 按场景给出——资产负债「时点余额」、收支「所选期间收入 / 支出」、现金流「所选期间流入 / 流出」、总览「近 12 个月支出」，不再一律写「当期合计」。子项栏按环的一级语义命名——收支「二级类别」、资产负债「账户」、现金流「分类」；已是末级（账户 / 二级分类）或总览没有子项时整栏不渲染，不显示「没有下一级」。相关流水用流水页同一个 `TxRow`，靠抽屉自身滚动承载；点行打开 `TransactionDetailPanel` 继续查看 / 编辑 / 删除，关闭详情回到下钻抽屉。**下钻区间按报表语义分流**（`reportsTime.ts` 的 `pointDrillRange` 是时点口径的唯一实现）：资产负债是时点余额，相关流水按当前时间粒度回溯一个桶——月粒度取时点所在月、季度取所在季、年粒度取所在年、周 / 日同理（`point` → 桶起点），含转入该账户的转账，但不铺全历史以免笔数过多；收支 / 现金流是期间发生额，仍按当前所选期间取。切换粒度、期间或 tab 时关闭下钻，避免旧 target 配新区间。
- **账户「其余」按合并集合下钻**：某账户分类下账户 > 5 时二级环出现「其余 N 个账户」合并块，点击后按全部涉及的账户取相关流水；不再有「在流水中查看」按钮与「暂不支持多选」说明。其余三张环的「其余」合并桶同样带 `mergedIds`、按并集下钻。
- **下钻展示细节**：资产负债时点余额用正文色（不是支出红），空态写「该时段没有相关流水」、期间报表写「该期间…」；只有收支「二级类别」子项显示「N 笔」（账户与现金流分类子项的 count 没有笔数语义，不显示）；预测金额与主指标都标「预测」。主金额语义色的 class 是连写的 `mb-rp-drill-amount--<tone>`，不要拆成两个 class（否则 CSS 选择器命中不了）。
- **PC 图表区上下堆叠，移动端构成环跟随分段**：PC 图表区固定单列——走势图在上、构成图在下，双环内部仍左右并排（支出左 / 收入右、资产左 / 负债右）。移动端顶部图表区只留走势图；构成环移到分段选择下方、表格上方，以单环形式只显示当前分段那一侧（收支 / 资产负债 / 现金流三张都跟随分段切换），与 PC 共用同一份 `CompositionDonutSide`。
- **两张目标图各带一个系列切换**：资产负债走势图右上角 `资产 / 负债 / 全部`，收支柱状图右上角 `支出 / 收入 / 全部`，都复用 shared `Segmented`（xs）；切换只过滤图表绘制的系列、图例与 Y 轴刻度，不改统计范围、汇总、分类与表格。两个图表共用同一份 `ChartTooltip` 几何与文字色；tooltip 文字规则必须比通用 `.mb-rp-chart-svg text` 更具体，否则会被坐标轴色覆盖成黑字。tooltip 底/字取 `surface-raised` / `text-primary`，浅深主题各随其变，浅色下补 1px 边框以免白底白卡不可见。单线面积色取所选系列的语义色（`assets` 用收入色、`liabilities` 用支出色、`net` 用强调色），不与线条脱节。
- **资产负债表与收支表同构**：固定四列「分类 / 账户 · 账户数 · 金额 · 占比」，一级是账户分类、二级是该分类下的账户，默认折叠。不再常驻净资产卡与账户覆盖说明，净资产只在指标条呈现。
- **构成环按分类先给占比且与收支同框**：资产、负债两环并排放在**同一个图表框**内（`mb-rp-compare`），不是两张卡；一级扇区是账户分类，点分类下钻到该分类下的账户，点账户落到流水；图表顺序与收支明细一致，**先资产负债三线走势（总资产 / 总负债 / 净资产）、再资产 / 负债构成**；走势窗口由展示粒度与用户 Range 派生，切粒度或切范围即重取重画；汇总指标始终取 Range 结束日的时点快照，不累加多个时点。
- **账户分类按设置平铺**：设置页里每个账户分类都是独立分组（不按父子层级折叠），表格与环图也按账户自己的分类成组，**不把子分类归一到父分类**。「资产」父级下的「现金 / 投资」必须各占一行、各占一个扇区。
- **设置顺序就是报表默认顺序**：后端按 `sort` 返回分类 / 账户，前端不再按金额降序重排（映射层、分组层、持仓层都不排），拖拽排序的结果直接体现为表格与环图的顺序。
- **左右双表强制对齐**：资产负债 / 收支明细 / 现金流统一走 `ReportTablePair`，按较多者补齐行数（空表也补）；所有数据行（折叠行 / 补齐行 / 空态行）固定同一行高、表头固定最小高度，两卡 CSS 等高且说明单行截断，合计行严格同 y。折叠按钮统一用 shared `IconButton`（32px 视觉方块、移动端 44px 命中区），报表 CSS 只扩展表格行内热区，不再覆盖共享按钮的 padding / min-height。
- **收支左右顺序双端统一**：支出在左、收入在右。PC 双表 `left` 为支出构成、`right` 为收入构成，移动端分段「支出」在前，构成环也是支出在左，三处同序；移动端 `flowSide` 默认 `expense`。
- **明细表双端同风格**：四张报表明细行双端共用 `ReportTable` 的同一行结构——固定行高、数字右对齐、合计行走 `tfoot`，色调与下钻交互一致。PC 为左右并排双表；移动端保留分段切换、一次显示一张单表，**所有列一屏内显示，不横滑、不首列吸顶**（窄屏只收紧字号、内距与列宽）。移动端不再降级为另一套卡片行。移动端分段表同样按两段最大行数给 `ReportTable` 传 `minRows` 补齐，切换标签时 `tbody` 行数与合计行位置固定、卡片高度不跳变（与 PC 的 `ReportTablePair` 同一机制）。表格标题下不重复合计说明——金额已在 `tfoot` 合计行呈现。
- 报表设置**只针对当前这张报表且点击直达**：不弹中间层、不列其他报表的分区页签，直接打开唯一依赖的分类管理（资产负债→账户分类、收支明细→收支分类、现金流→现金流分类、投资分析→投资账户），标题即当前报表设置。**不提供任何显示口径配置**（分组口径、列集合、具名类别、活动分组隐藏、目标比例、排序、快照期数全部固定）；收支明细在同一抽屉内带「含不计收支交易」数据范围按压按钮（`Button` 的通用 `pressed` 态），切换立即生效并落 localStorage，没有草稿 / 确认 / 重置流程。分类管理与设置页是同一份组件与 controller，保存立即写库；账户行不再提供对账按钮。
- 报表页自带设置入口（PC 页头按钮 / 移动页头图标），应用级设置在底部导航里，不在页头重复。

### 3.3 预算

- 三类预算互不混用：**支出 = 限额**（超支告警）、**收入 = 目标**（低于目标才是告警方向）、**转账 = 计划跟踪**（不计入告警，标「不计入预算」，进度条保持在轨道不填充）。三类混在一个百分比里会互相稀释，这句话常驻预算页。
- 头部徽标**按单项优先**判定：有单项超支 →「N 项超支」并置顶超支行；无超支但有接近上限 →「N 项接近上限」；都没有才显示总比例「按计划」。
- 总量用环形进度（PC 156px / 移动 108px），中心是百分比，下方「已用 ¥x / ¥y」；分类列表每行三段：名称 / 进度条 / `已用 / 限额`，超支行加标记。
- 使用率返回真实百分比，>100 不截断；进度条宽度可封顶但文本必须显示真实值。调整限额只在单一预算条目内做，超支必须给一个决定（改限额 / 改分类 / 忽略）。

### 3.4 数据、键盘与三态

- 覆盖导入固定三步（选文件 → 预览新增/更新/跳过 → 二次确认），覆盖范围要说清楚；**还原前先再存一个回滚点**。
- 失败要说人话（发生了什么 + 为什么 + 怎么办），三段式；Toast 只承载成功与可撤销动作，字段校验内联，可恢复失败用 `ErrorPanel` + 重试（金额显示 `—` 不显示 `0`），系统级失败用顶部横幅。
- 键盘：Tab 顺序符合视觉顺序、Esc 关闭浮层、关闭后焦点回到触发元素、`:focus-visible` 恒可见；纯键盘能走通主流程。
- 加载 / 空 / 错三态齐全且一致；空态要告诉用户下一步做什么，不用「暂无数据」打发。
- 可访问性：自定义可交互元素有可访问名称与角色，装饰图标 `aria-hidden`，对比度 AA，颜色不是唯一信号，`prefers-reduced-motion` 关闭非必要动画。

## 4. 未来报表（唯一口径）

### 4.1 范围与时间轴

未来区间只覆盖三个视图，且复用已发生区间的同一套组件：资产负债 → `BalanceView`、收支 → `FlowView`、现金流 → `CashView`；投资分析**不做未来版本**，显示空态 +「回到已发生」入口，时间条不禁用。已删除 `Future*View` 简化面板，不再恢复。

| 状态 | 判定 | 含义 |
|---|---|---|
| 已发生 `past` | `to <= asOf` | 只取历史报表 / 真实余额 |
| 混合 `mixed` | 起点在 `asOf` 前、终点在 `asOf` 后 | 桶内分段展示 |
| 全未来 `future` | `from > asOf` | 只展示预测数据源 |

`asOf` 取 `max(客户端今天, 最新流水日)`：有账本快照时今天来自快照，最新流水来自交易摘要；录入未来日期流水时预测起点随之向后，但历史报表仍按服务端今天判定「当天」。五粒度同一套参数 `asOf / from / to / granularity`：day 上限 3 个月、week 6 个月、month 12 个自然月末、quarter 12 个自然季末、year 3 年；不传窗口参数时默认「月粒度、从 `asOf` 所在自然月起连续 12 个月」；超限返回 400 与可操作文案。`fromMonth / months` 已删除，不恢复。

### 4.2 三来源与互斥

未来数字一律由后端合成，前端不写 `actual + planned + committed`：

| 来源 | 定义 |
|---|---|
| `actual` | `date <= asOf` 的真实交易余额；未来日期真实交易不计入起点 |
| `committed` | `asOf < date <= 窗口末` 的真实交易累计增量 |
| `planned` | 同窗口预算展开累计增量，只来自 `generatePredictedOccurrences`，已剔除被覆盖点位 |
| `total` | `actual + committed + planned` |

- **当天不显示预测值**：历史报表的预算预测与 projection 的 `planned` 都从当天（或 projection 的 `asOf`）次日起展开；`asOf` 所在日只显示 `actual`，避免「已发生」视图混入当天预算点位。
- `planned: null` 表示**没有预算来源**，不得用 `0` 冒充，界面显示「—」，分类行标「无预算」（`hasBudget=false`）。
- `covered[]` 只作解释：被真实交易覆盖的计划点位已从 `planned` 剔除、金额只留 `committed`，前端不二次抵扣。
- **同一 occurrence 互斥**：类型相同 + 来源账户相同 + 转入账户相同 + **分类相同** + 真实交易日期落在同一预算周期 `[periodStart, periodEnd]`；一对一配对、**同日优先**、金额不参与匹配。未被匹配的两侧都保留并在明细可见。匹配在 `projection-events.ts`，前端不做抵扣。
- 资产口径只做预算展开 + 已排定交易，不做统计外推、不推定投资收益。现金流 `endCash = startCash + net` 恒成立；现金账户互转本金不计流入/流出、手续费计流出。

### 4.3 端点

| 端点 | 参数 | 返回要点 |
|---|---|---|
| `GET /api/reports/income-expense` | `startDate/endDate`，`includePredictions` / `includeExcluded`；可选 `granularity` | 主合计与分类树；带 `granularity` 时同一次请求附带 `series[].{label,from,to,income,expense}`，前端不再逐桶查询 |
| `GET /api/analytics/asset-projection` | `asOf + from/to + granularity`（`day / week / month / quarter / year`），`includePlanned` / `includeCommitted`（默认 true） | `base{assets,liabilities,netWorth}`；`points[].{actual,planned,committed,total,covered,accounts[],categories[]}` |
| `GET /api/reports/income-expense-projection` | 同上，另支持 `includeExcluded` | `income / expense / balance` 三来源、`incomeCategoryDetails / expenseCategoryDetails`（`actual/committed/planned(null)/total/hasBudget`）、`points[]`、`predictionNote` |
| `GET /api/reports/cash-flow-projection` | 同上 | 窗口级 `cashInflow / cashOutflow / netCashFlow`、`byActivity` 三来源 item、窗口级 `sankey` 默认返回、逐桶 `points[]` |
| `GET /api/budgets/period-plan` | 同上 | 只供预算页使用；报表未来收支**不再**消费 |

- 投资账户：任何真实或已排定现金流事件都进入余额，只是不推演市值涨跌（`valuationNote='transfer_schedule_only'`）；**不为「非 transfer 事件打到投资账户」加过滤开关**，分红记为收入进余额是正确行为。
- 转账按类型默认不计收支、无开关；普通收入/支出/退款继续由 `excludeFromIncomeExpense` 逐笔控制。不新增 `incomeExpenseSide` 三态字段、不引入第二套口径规则。
- 预测编码统一由 `features/reports/prediction.tsx` 产出：含预测的行常驻「预测」文字标记；三来源拆解只作为标记的 hover 详情，不在指标卡里常驻说明行，也不在页面里铺口径说明。不新增颜色、不靠透明度编码。
- 验证：`apps/api/tests/integration/projection.route.test.ts`（26 条）、`projection-detail.route.test.ts`（5 条）、`apps/web/tests/unit/future-reports.test.tsx`（15 条）。

## 5. 反模式（UI 侧）

- ❌ 组件里算钱、写死颜色 / 字号 / 间距字面量、另建 token 表。
- ❌ 把 PC 布局缩放到手机，或用 `Grid.useBreakpoint()` 与自建 hook 两套判定。
- ❌ 失败时渲染 0 / 空列表 /「加载失败」四个字。
- ❌ 弹窗套弹窗；报表页里改配置；页级动作放进控件行。
- ❌ 用颜色作为状态唯一信号；用透明度 / 颜色深浅编码「预测」。
- ❌ 前端推算桶边界、出前端合计、对 `planned=null` 用 0 兜底。
- ❌ 组件里写死用户可见文案（多语言的前提是「组件不写裸字符串」）。
- ❌ 把原型走查脚本或截图基线写进仓库；一次性验证脚本放系统临时目录。
