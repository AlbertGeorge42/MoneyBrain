/**
 * 应用唯一主题来源（Mantine）
 *
 * 三件事集中在这里，避免出现多套并行的主题系统：
 * 1. Mantine 主题（色阶 / 字号 / 间距 / 圆角 / 阴影），供 Mantine 组件消费；
 * 2. `cssVariablesResolver`：把设计资产映射成业务 CSS 使用的 `--mb-*` 变量，
 *    按 Mantine 的 colorScheme（light / dark / auto）在 `:root` 上切换；
 * 3. 颜色方案持久化（沿用旧键 `moneybrain-theme-mode`，值改用 Mantine 的 light/dark/auto）。
 *
 * 色值来源：docs/ui-design.md §2。图表序列色、分类色、进度条语义色
 * 是对比度实测过的设计资产，保留为本地常量（无法由 10 档色阶无损表达）。
 */
import {
  createTheme,
  localStorageColorSchemeManager,
  type CSSVariablesResolver,
  type MantineColorsTuple,
} from '@mantine/core'

const brand: MantineColorsTuple = [
  '#F5FCE8',
  '#E9F7CE',
  '#D5F0A6',
  '#C0E878',
  '#B0E352',
  '#A3E635',
  '#8FCF26',
  '#6BA414',
  '#356B0C',
  '#244A06',
]

const gray: MantineColorsTuple = [
  '#FFFFFF',
  '#F7F7F5',
  '#EFEFEC',
  '#E4E5E1',
  '#D5D7D2',
  '#B9BDB6',
  '#8D938C',
  '#6A7069',
  '#404540',
  '#14161A',
]

const dark: MantineColorsTuple = [
  '#F3F4F4',
  '#E4E6E6',
  '#C7CBCB',
  '#A5AAAB',
  '#83898A',
  '#1D2226',
  '#16191B',
  '#0D0F10',
  '#08090A',
  '#050607',
]

const danger: MantineColorsTuple = [
  '#FFF1EF',
  '#FFE0DD',
  '#FFC5C1',
  '#FF9E9A',
  '#F2555A',
  '#E5484D',
  '#B42318',
  '#7A1220',
  '#6C1019',
  '#4E0F0F',
]

export const appTheme = createTheme({
  colors: { brand, gray, dark, danger },
  primaryColor: 'brand',
  primaryShade: { light: 5, dark: 5 },
  autoContrast: true,
  fontFamily: 'var(--mb-font-ui)',
  headings: {
    fontFamily: 'var(--mb-font-display)',
    fontWeight: '600',
  },
  fontSizes: {
    xs: 'var(--mb-fs-0)',
    sm: 'var(--mb-fs-1)',
    md: 'var(--mb-fs-2)',
    lg: 'var(--mb-fs-3)',
    xl: 'var(--mb-fs-4)',
  },
  lineHeights: {
    xs: 'var(--mb-lh-body)',
    sm: 'var(--mb-lh-body)',
    md: 'var(--mb-lh-body)',
    lg: 'var(--mb-lh-tight)',
    xl: 'var(--mb-lh-tight)',
  },
  spacing: {
    xs: 'var(--mb-s-1)',
    sm: 'var(--mb-s-2)',
    md: 'var(--mb-s-3)',
    lg: 'var(--mb-s-4)',
    xl: 'var(--mb-s-5)',
  },
  radius: {
    xs: 'var(--mb-radius-xs)',
    sm: 'var(--mb-radius-sm)',
    md: 'var(--mb-radius-md)',
    lg: 'var(--mb-radius-lg)',
    xl: 'var(--mb-radius-lg)',
  },
  shadows: {
    xs: 'var(--mb-sh-1)',
    sm: 'var(--mb-sh-1)',
    md: 'var(--mb-sh-2)',
    lg: 'var(--mb-sh-2)',
    xl: 'var(--mb-sh-3)',
  },
  defaultRadius: 'md',
  cursorType: 'pointer',
  focusRing: 'auto',
})

/** 沿用旧存储键，老用户的选择不会丢；值为 Mantine 的 light / dark / auto。 */
export const mbColorSchemeManager = localStorageColorSchemeManager({
  key: 'moneybrain-theme-mode',
})

type MbColorVars = Record<string, string>

const LIGHT_COLOR_VARS: MbColorVars = {
  /* ===== 表面 / 文本 / 边框 ===== */
  '--mb-color-surface': '#f6f6f4',
  '--mb-color-surface-sunken': '#ededea',
  '--mb-color-surface-raised': '#ffffff',
  '--mb-color-surface-hover': '#efefec',
  '--mb-color-surface-overlay': 'rgba(20, 22, 26, 0.45)',
  '--mb-color-text-primary': '#14161a',
  '--mb-color-text-secondary': '#565a60',
  '--mb-color-text-tertiary': '#63686e',
  '--mb-color-text-inverse': '#f7fbef',
  '--mb-color-border': '#dfe1dd',
  '--mb-color-border-strong': '#cbcec8',

  /* ===== 强调色 ===== */
  '--mb-color-accent': '#356b0c',
  '--mb-color-accent-fill': '#a3e635',
  '--mb-color-on-accent-fill': '#0d1005',
  '--mb-color-accent-fill-hover': '#93d12a',
  '--mb-color-accent-fill-pressed': '#84be1f',
  '--mb-color-accent-soft': '#e4f0d7',
  '--mb-color-focus': '#356b0c',
  '--mb-color-skeleton': '#e7e8e3',

  /* ===== 财务语义色 ===== */
  '--mb-color-income': '#1b7a48',
  '--mb-color-income-bg': '#e7f3eb',
  '--mb-color-expense': '#a64d56',
  '--mb-color-expense-display': '#b65b62',
  '--mb-color-expense-bg': '#f9e7e3',
  '--mb-color-transfer': '#1d6d8e',
  '--mb-color-transfer-bg': '#e5f0f4',
  '--mb-color-danger-solid': '#6c1019',
  '--mb-color-danger-bg': '#fae8e6',
  '--mb-color-on-danger': '#ffe9e7',
  '--mb-color-warning': '#8a5a00',

  /* 交易类型语义色：标识「这是什么行为」，与金额方向色（income / expense）分离。
     退款=黄、平账/调整=紫，均与收入绿/支出红/转账青及 warning 橙拉开。 */
  '--mb-color-refund': '#8a6d00',
  '--mb-color-refund-bg': '#fbf6d0',
  '--mb-color-adjustment': '#7c3aed',
  '--mb-color-adjustment-bg': '#f1e9ff',

  /* 进度条填充专属：只用于条面，不参与文字色；对卡片底 ≥4.0、
     对轨道 ≥1.6 明度比且 ΔE00 ≥20（实测见 design-tokens §2.7）。
     绿只表示「良好」：支出仍在计划内、收入已达成；收入进行中用中性钢色。 */
  '--mb-progress-normal': '#2e8a57',
  '--mb-progress-neutral': '#425b70',
  '--mb-progress-warning': '#c26600',
  '--mb-progress-over': '#ca4d40',
  '--mb-progress-track': '#a4a8a2',
  /* 超支宽度由组件内联覆盖；这里的默认值只给 CSS 变量守卫与兜底。 */
  '--mb-fill-width': '0%',
  '--mb-over-min': 'calc(76.9231% + 8px)',

  /* ===== 分类图标 / 图表序列（设计资产） ===== */
  '--mb-color-cat-1': '#3f7d0f',
  '--mb-color-cat-2': '#0f7d6a',
  '--mb-color-cat-3': '#1b6fa8',
  '--mb-color-cat-4': '#6d4fd6',
  '--mb-color-cat-5': '#c25383',
  '--mb-color-cat-6': '#b07a0b',
  /* 图表序列色只用于图表填充（环形 / 堆叠条 / 桑基），不用于分类图标；
     前 7 槽按色盲 ΔE 排序后保持不动，8–10 槽补齐红 / 绿 / 棕；
     构成图仍按 6 具名 +「其余」合并，总览等展示全部分类时同图最多 10 色不重复。 */
  '--mb-chart-series-1': '#C44545',
  '--mb-chart-series-2': '#C85A32',
  '--mb-chart-series-3': '#C87524',
  '--mb-chart-series-4': '#A98216',
  '--mb-chart-series-5': '#718F22',
  '--mb-chart-series-6': '#39834A',
  '--mb-chart-series-7': '#25866B',
  '--mb-chart-series-8': '#147F83',
  '--mb-chart-series-9': '#12728d',
  '--mb-chart-series-10': '#367FAF',
  /* 11–16 槽：黄绿 / 青 / 紫 / 金棕 / 珊瑚红 / 青绿，色相与前 10 槽错开；
     经 CIEDE2000 全矩阵校验，任意两槽最小 ΔE00 ≥ 11、浅色对白卡 ≥ 2.6；
     作为分类身份色可持久化到 colorToken，浅深两套保持同一色相语义。 */
  '--mb-chart-series-11': '#315FA8',
  '--mb-chart-series-12': '#474591',
  '--mb-chart-series-13': '#7049B2',
  '--mb-chart-series-14': '#a153b8',
  '--mb-chart-series-15': '#858B91',
  '--mb-chart-series-16': '#59636D',
  /* 二级环（子分类）在父色相上做明度阶梯：浅色只向深调，整段区间不含 100%，
     任何子级都不等于父色（父色只作锚点），相邻子级跨 7 槽实测 ΔE00 ≥ 3.0、对白卡 ≥ 3.8。 */
  '--mb-chart-sub-from': '90%',
  '--mb-chart-sub-to': '40%',
  '--mb-chart-sub-tint': '#14161a',
  '--mb-color-chart-axis': '#63686e',
  '--mb-color-chart-grid': '#e3e5e0',
  /* tooltip 跟随主题：浅色用白底深字，暗色用深底浅字；不在两套主题里写死深色。 */
  '--mb-color-chart-tooltip-bg': 'var(--mb-color-surface-raised)',
  '--mb-color-chart-tooltip-ink': 'var(--mb-color-text-primary)',
  '--mb-color-chart-annot-pos': '#1b7a48',
  '--mb-color-chart-annot-neg': '#a64d56',

  /* 现金流活动分类色：分类语义，不表达收入 / 支出、盈利 / 亏损或正负方向，不给金额着色。
     提明度 + 提彩度，与高明度的品牌黄绿同一调性；operating 走黄绿邻色（与主题深浅呼应、
     与 income 绿拉开），investing 宝蓝（区别于 transfer 青蓝），financing 品红紫。 */
  '--mb-color-activity-operating': '#7a9014',
  '--mb-color-activity-operating-bg': '#f1f7e2',
  '--mb-color-activity-investing': '#5888e2',
  '--mb-color-activity-investing-bg': '#eef4ff',
  '--mb-color-activity-financing': '#ab7acd',
  '--mb-color-activity-financing-bg': '#f8f0ff',

  /* 现金流设置里的资产标记固定分组：现金红、投资蓝、其他灰。
     属固定业务语义，不参与用户可自定义的 chart-series 分类身份色。 */
  '--mb-color-asset-cash': '#C44545',
  '--mb-color-asset-cash-bg': '#f9eaea',
  '--mb-color-asset-investment': '#315FA8',
  '--mb-color-asset-investment-bg': '#eaf0fa',
  '--mb-color-asset-other': '#6B7280',
  '--mb-color-asset-other-bg': '#eff0f1',

  /* 主卡随主题切换层级：浅色 = surface-raised 卡片（不常驻深底），靠尺寸与排版做焦点。
     涨跌色直接取文字档语义色，保证 12px chip 在白底 ≥ 4.5:1。 */
  '--mb-color-hero-bg': 'var(--mb-color-surface-raised)',
  '--mb-color-hero-ink': 'var(--mb-color-text-primary)',
  '--mb-color-hero-muted': 'var(--mb-color-text-secondary)',
  '--mb-color-hero-line': 'var(--mb-color-border)',
  '--mb-color-hero-pos': 'var(--mb-color-income)',
  '--mb-color-hero-neg': 'var(--mb-color-expense)',

  /* ===== 阴影 ===== */
  '--mb-sh-1': '0 1px 2px rgba(20, 22, 26, 0.05), 0 8px 24px rgba(20, 22, 26, 0.06)',
  '--mb-sh-2': '0 2px 6px rgba(20, 22, 26, 0.07), 0 16px 40px rgba(20, 22, 26, 0.09)',
  '--mb-sh-3': '0 4px 12px rgba(20, 22, 26, 0.09), 0 32px 64px rgba(20, 22, 26, 0.12)',
}

const DARK_COLOR_VARS: MbColorVars = {
  /* ===== 表面 / 文本 / 边框 ===== */
  '--mb-color-surface': '#0d0f10',
  '--mb-color-surface-sunken': '#08090a',
  '--mb-color-surface-raised': '#16191b',
  '--mb-color-surface-hover': '#1d2226',
  '--mb-color-surface-overlay': 'rgba(0, 0, 0, 0.65)',
  '--mb-color-text-primary': '#eceeef',
  '--mb-color-text-secondary': '#9ca3a8',
  '--mb-color-text-tertiary': '#7f878d',
  '--mb-color-text-inverse': '#14161a',
  '--mb-color-border': '#242a2e',
  '--mb-color-border-strong': '#333a3f',

  /* ===== 强调色 ===== */
  '--mb-color-accent': '#a3e635',
  '--mb-color-accent-fill': '#a3e635',
  '--mb-color-on-accent-fill': '#0d1005',
  '--mb-color-accent-fill-hover': '#b0e352',
  '--mb-color-accent-fill-pressed': '#93d12a',
  '--mb-color-accent-soft': '#1c2611',
  '--mb-color-focus': '#a3e635',
  '--mb-color-skeleton': '#1a1e20',

  /* ===== 财务语义色 ===== */
  '--mb-color-income': '#4ade80',
  '--mb-color-income-bg': '#0f2417',
  '--mb-color-expense': '#f0a4ab',
  '--mb-color-expense-display': '#f0a4ab',
  '--mb-color-expense-bg': '#2a1615',
  '--mb-color-transfer': '#4c9fc4',
  '--mb-color-transfer-bg': '#13252d',
  '--mb-color-danger-solid': '#6c1019',
  '--mb-color-danger-bg': '#241114',
  '--mb-color-on-danger': '#ffe9e7',
  '--mb-color-warning': '#e5b54a',

  /* 交易类型语义色：标识「这是什么行为」，与金额方向色（income / expense）分离。
     退款=黄、平账/调整=紫，暗色提亮保彩度。 */
  '--mb-color-refund': '#f2d024',
  '--mb-color-refund-bg': '#3a3008',
  '--mb-color-adjustment': '#b9a0f5',
  '--mb-color-adjustment-bg': '#2b1d4a',

  /* 暗色提亮但保留彩度（不是浅色反相），口径同浅色 */
  '--mb-progress-normal': '#3fa572',
  '--mb-progress-neutral': '#8ea8bf',
  '--mb-progress-warning': '#c9822f',
  '--mb-progress-over': '#c9615f',
  '--mb-progress-track': '#4a5257',

  /* ===== 分类图标 / 图表序列（设计资产） ===== */
  '--mb-color-cat-1': '#a3e635',
  '--mb-color-cat-2': '#4cc9e8',
  '--mb-color-cat-3': '#a78bfa',
  '--mb-color-cat-4': '#d9a21b',
  '--mb-color-cat-5': '#34d399',
  '--mb-color-cat-6': '#ff7ab6',
  /* 图表序列色：暗色另调一套（沿用浅色档会失去对暗底对比），规则同浅色；
     8–10 槽与浅色槽位一一对应：红 / 绿 / 棕，只提亮不改色相语义。 */
  '--mb-chart-series-1': '#F07878',
  '--mb-chart-series-2': '#F08A62',
  '--mb-chart-series-3': '#EBA04F',
  '--mb-chart-series-4': '#D7B84F',
  '--mb-chart-series-5': '#A8C95A',
  '--mb-chart-series-6': '#65C982',
  '--mb-chart-series-7': '#55C6A0',
  '--mb-chart-series-8': '#4BC4BE',
  '--mb-chart-series-9': '#44b6d3',
  '--mb-chart-series-10': '#72B6E5',
  '--mb-chart-series-11': '#7298E3',
  '--mb-chart-series-12': '#7977e3',
  '--mb-chart-series-13': '#AD8AE8',
  '--mb-chart-series-14': '#ce92dd',
  '--mb-chart-series-15': '#A0A6AD',
  '--mb-chart-series-16': '#77838E',
  /* 二级环：暗色只向浅调，整段区间不含 100%，子级全部比父色浅且互不相同；
     相邻子级跨 7 槽实测 ΔE00 ≥ 2.24（最差为亮青 #45C9C0），对暗卡 ≥ 6.9，对比度只增不减。 */
  '--mb-chart-sub-from': '84%',
  '--mb-chart-sub-to': '32%',
  '--mb-chart-sub-tint': '#ffffff',
  '--mb-color-chart-axis': '#7f878d',
  '--mb-color-chart-grid': '#242a2e',
  '--mb-color-chart-tooltip-bg': 'var(--mb-color-surface-raised)',
  '--mb-color-chart-tooltip-ink': 'var(--mb-color-text-primary)',
  '--mb-color-chart-annot-pos': '#4ade80',
  '--mb-color-chart-annot-neg': '#f0a4ab',

  /* 现金流活动分类色：暗色独立调，非浅色反相；提明度保彩度，避免荧光感。 */
  '--mb-color-activity-operating': '#a4bc4d',
  '--mb-color-activity-operating-bg': '#262c11',
  '--mb-color-activity-investing': '#82adfe',
  '--mb-color-activity-investing-bg': '#1d293f',
  '--mb-color-activity-financing': '#d29df2',
  '--mb-color-activity-financing-bg': '#302239',

  /* 资产标记固定分组色：暗色独立提亮保彩度，口径同浅色。 */
  '--mb-color-asset-cash': '#F07878',
  '--mb-color-asset-cash-bg': '#3a1f1f',
  '--mb-color-asset-investment': '#7298E3',
  '--mb-color-asset-investment-bg': '#1f2b45',
  '--mb-color-asset-other': '#A0A6AD',
  '--mb-color-asset-other-bg': '#2a2f34',

  /* 暗色主卡比普通卡片高一档（raised #16191B → #1D2226），靠底色与 1px 高光边分层 */
  '--mb-color-hero-bg': '#1d2226',
  '--mb-color-hero-ink': '#eceeef',
  '--mb-color-hero-muted': '#9ca3a8',
  '--mb-color-hero-line': 'rgba(255, 255, 255, 0.16)',
  /* 涨跌色取文字档语义色；暗色两者均已提亮，小字 chip 也 ≥ 4.5:1 */
  '--mb-color-hero-pos': 'var(--mb-color-income)',
  '--mb-color-hero-neg': 'var(--mb-color-expense-display)',

  /* ===== 阴影 — 深色：顶亮线 + 大黑晕 ===== */
  '--mb-sh-1': '0 1px 0 rgba(255, 255, 255, 0.03), 0 10px 28px rgba(0, 0, 0, 0.45)',
  '--mb-sh-2': '0 2px 0 rgba(255, 255, 255, 0.04), 0 20px 46px rgba(0, 0, 0, 0.55)',
  '--mb-sh-3': '0 8px 20px rgba(0, 0, 0, 0.55), 0 40px 80px rgba(0, 0, 0, 0.6)',

  /* 与 light 同键：超支宽度运行时由 BudgetProgress 内联覆盖，这里只给守卫与兜底。 */
  '--mb-fill-width': '0%',
  '--mb-over-min': 'calc(76.9231% + 8px)',
}

/**
 * `--mb-*` 颜色 / 阴影清单（纯函数）。
 * Mantine 的 `cssVariablesResolver` 与 CSS 变量守卫（tests/unit/css-vars-guard.test.ts）共用，
 * 避免「CSS 里引用了但没人定义」的静默回退。
 */
export function buildMbColorVars(isDark: boolean): MbColorVars {
  return isDark ? DARK_COLOR_VARS : LIGHT_COLOR_VARS
}

export function buildMbColorVarNames(isDark = false): string[] {
  return Object.keys(buildMbColorVars(isDark))
}

export const mbCssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: buildMbColorVars(false),
  dark: buildMbColorVars(true),
})
