/**
 * 应用唯一主题来源（Mantine）
 *
 * 三件事集中在这里，避免出现多套并行的主题系统：
 * 1. Mantine 主题（品牌色阶 / 字号 / 间距 / 圆角 / 阴影），供 Mantine 组件消费；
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

/** 危险色阶沿用主流 red 10 档；实心取第 8 档配白字，hover 取第 9 档。 */
const danger: MantineColorsTuple = [
  '#fff5f5',
  '#ffe3e3',
  '#ffc9c9',
  '#ffa8a8',
  '#ff8787',
  '#ff6b6b',
  '#fa5252',
  '#f03e3e',
  '#e03131',
  '#c92a2a',
]

/** Mantine 扩展 brand 与 danger 两套色阶；主色与危险色走同一套管理方式。 */
export const appTheme = createTheme({
  colors: { brand, danger },
  primaryColor: 'brand',
  primaryShade: { light: 5, dark: 5 },
  autoContrast: true,
  fontFamily: 'var(--mb-font)',
  headings: {
    fontFamily: 'var(--mb-font)',
    fontWeight: '600',
  },
  fontSizes: {
    xs: 'var(--mb-font-size-0)',
    sm: 'var(--mb-font-size-1)',
    md: 'var(--mb-font-size-2)',
    lg: 'var(--mb-font-size-3)',
    xl: 'var(--mb-font-size-4)',
  },
  lineHeights: {
    xs: 'var(--mb-line-height-body)',
    sm: 'var(--mb-line-height-body)',
    md: 'var(--mb-line-height-body)',
    lg: 'var(--mb-line-height-tight)',
    xl: 'var(--mb-line-height-tight)',
  },
  spacing: {
    xs: 'var(--mb-space-1)',
    sm: 'var(--mb-space-2)',
    md: 'var(--mb-space-3)',
    lg: 'var(--mb-space-4)',
    xl: 'var(--mb-space-5)',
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
  /* 文字取 brand-8（白底 6.44:1），填充取 brand-5；Mantine 的 text/filled 派生固定取 5 档，
     亮黄绿不能当文字，故这一档选择保留在语义层，但色值只引用 colors.brand。 */
  '--mb-color-accent': 'var(--mantine-color-brand-8)',
  '--mb-color-on-accent-fill': '#0d1005',
  '--mb-color-accent-soft': '#e4f0d7',
  '--mb-color-skeleton': '#e7e8e3',

  /* ===== 财务语义色 ===== */
  '--mb-color-income': '#1b7a48',
  '--mb-color-income-bg': '#e7f3eb',
  '--mb-color-expense': '#a64d56',
  '--mb-color-expense-bg': '#f9e7e3',
  '--mb-color-transfer': '#1d6d8e',
  '--mb-color-transfer-bg': '#e5f0f4',
  /* 危险文字 / 描边走 --mantine-color-error，实心走 --mantine-color-danger-8 + 白字；
     只有浅底无法由 Mantine 的 rgba 派生表达，保留这一档语义。 */
  '--mb-color-danger-bg': 'var(--mantine-color-danger-1)',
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

  /* ===== 分类身份色（设计资产） ===== */
  /* 分类身份色用于分类图标、列表、图表填充与 Legend（环形 / 堆叠条 / 桑基），不用于分类图标；
     前 7 槽按色盲 ΔE 排序后保持不动，8–10 槽补齐红 / 绿 / 棕；
     构成图仍按 6 具名 +「其余」合并，总览等展示全部分类时同图最多 10 色不重复。 */
  '--mb-color-palette-1': '#C44545',
  '--mb-color-palette-2': '#C85A32',
  '--mb-color-palette-3': '#C87524',
  '--mb-color-palette-4': '#A98216',
  '--mb-color-palette-5': '#718F22',
  '--mb-color-palette-6': '#39834A',
  '--mb-color-palette-7': '#25866B',
  '--mb-color-palette-8': '#147F83',
  '--mb-color-palette-9': '#12728d',
  '--mb-color-palette-10': '#367FAF',
  /* 11–16 槽：黄绿 / 青 / 紫 / 金棕 / 珊瑚红 / 青绿，色相与前 10 槽错开；
     经 CIEDE2000 全矩阵校验，任意两槽最小 ΔE00 ≥ 11、浅色对白卡 ≥ 2.6；
     作为分类身份色可持久化到 colorToken，浅深两套保持同一色相语义。 */
  '--mb-color-palette-11': '#315FA8',
  '--mb-color-palette-12': '#474591',
  '--mb-color-palette-13': '#7049B2',
  '--mb-color-palette-14': '#a153b8',
  '--mb-color-palette-15': '#858B91',
  '--mb-color-palette-16': '#59636D',
  /* 二级环（子分类）在父色相上做明度阶梯：浅色只向深调，整段区间不含 100%，
     任何子级都不等于父色（父色只作锚点），相邻子级跨 7 槽实测 ΔE00 ≥ 3.0、对白卡 ≥ 3.8。 */
  '--mb-chart-sub-from': '90%',
  '--mb-chart-sub-to': '40%',
  '--mb-chart-sub-tint': '#14161a',

  /* 现金流活动分类色：分类语义，不表达收入 / 支出、盈利 / 亏损或正负方向，不给金额着色。
     提明度 + 提彩度，与高明度的品牌黄绿同一调性；operating 走黄绿邻色（与主题深浅呼应、
     与 income 绿拉开），investing 宝蓝（区别于 transfer 青蓝），financing 品红紫。 */
  '--mb-color-activity-operating': '#7a9014',
  '--mb-color-activity-investing': '#5888e2',
  '--mb-color-activity-financing': '#ab7acd',

  /* 现金流设置里的资产标记固定分组：现金红、投资蓝、其他灰。
     属固定业务语义，不参与用户可自定义的 palette 分类身份色。 */
  '--mb-color-asset-cash': '#C44545',
  '--mb-color-asset-investment': '#315FA8',
  '--mb-color-asset-other': '#6B7280',

  /* 主卡随主题切换层级：浅色 = surface-raised 卡片（不常驻深底），靠尺寸与排版做焦点。
     涨跌 chip 直接用 income / expense 文字档语义色，保证 12px 在白底 ≥ 4.5:1。 */
  '--mb-color-hero-bg': 'var(--mb-color-surface-raised)',
  '--mb-color-hero-line': 'var(--mb-color-border)',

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
  /* 暗底文字取 brand-5（暗卡 11.71:1），与浅色文字档不同，故保留语义层选择。 */
  '--mb-color-accent': 'var(--mantine-color-brand-5)',
  '--mb-color-on-accent-fill': '#0d1005',
  '--mb-color-accent-soft': '#1c2611',
  '--mb-color-skeleton': '#1a1e20',

  /* ===== 财务语义色 ===== */
  '--mb-color-income': '#4ade80',
  '--mb-color-income-bg': '#0f2417',
  '--mb-color-expense': '#f0a4ab',
  '--mb-color-expense-bg': '#2a1615',
  '--mb-color-transfer': '#4c9fc4',
  '--mb-color-transfer-bg': '#13252d',
  '--mb-color-danger-bg': 'color-mix(in srgb, var(--mantine-color-danger-8) 14%, var(--mb-color-surface-raised))',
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

  /* ===== 分类身份色（设计资产） ===== */
  /* 分类身份色：暗色另调一套（沿用浅色档会失去对暗底对比），规则同浅色；
     8–10 槽与浅色槽位一一对应：红 / 绿 / 棕，只提亮不改色相语义。 */
  '--mb-color-palette-1': '#F07878',
  '--mb-color-palette-2': '#F08A62',
  '--mb-color-palette-3': '#EBA04F',
  '--mb-color-palette-4': '#D7B84F',
  '--mb-color-palette-5': '#A8C95A',
  '--mb-color-palette-6': '#65C982',
  '--mb-color-palette-7': '#55C6A0',
  '--mb-color-palette-8': '#4BC4BE',
  '--mb-color-palette-9': '#44b6d3',
  '--mb-color-palette-10': '#72B6E5',
  '--mb-color-palette-11': '#7298E3',
  '--mb-color-palette-12': '#7977e3',
  '--mb-color-palette-13': '#AD8AE8',
  '--mb-color-palette-14': '#ce92dd',
  '--mb-color-palette-15': '#A0A6AD',
  '--mb-color-palette-16': '#77838E',
  /* 二级环：暗色只向浅调，整段区间不含 100%，子级全部比父色浅且互不相同；
     相邻子级跨 7 槽实测 ΔE00 ≥ 2.24（最差为亮青 #45C9C0），对暗卡 ≥ 6.9，对比度只增不减。 */
  '--mb-chart-sub-from': '84%',
  '--mb-chart-sub-to': '32%',
  '--mb-chart-sub-tint': '#ffffff',

  /* 现金流活动分类色：暗色独立调，非浅色反相；提明度保彩度，避免荧光感。 */
  '--mb-color-activity-operating': '#a4bc4d',
  '--mb-color-activity-investing': '#82adfe',
  '--mb-color-activity-financing': '#d29df2',

  /* 资产标记固定分组色：暗色独立提亮保彩度，口径同浅色。 */
  '--mb-color-asset-cash': '#F07878',
  '--mb-color-asset-investment': '#7298E3',
  '--mb-color-asset-other': '#A0A6AD',

  /* 暗色主卡比普通卡片高一档（raised #16191B → #1D2226），靠底色与 1px 高光边分层 */
  '--mb-color-hero-bg': '#1d2226',
  '--mb-color-hero-line': 'rgba(255, 255, 255, 0.16)',
  /* 涨跌 chip 直接用 income / expense 文字档语义色；暗色两者均已提亮，小字也 ≥ 4.5:1 */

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

/**
 * Mantine 默认填充档是 danger-5（亮红，autoContrast 会判黑字），error 默认档对比度也不足。
 * 这里统一选档，让 Mantine Button 自带的 hover 规则直接取到合格颜色，业务 CSS 不再覆盖：
 * error / outline 取 danger-9（浅）/ danger-5（深），filled 取 danger-8、hover 取 danger-9。
 */
function withDangerVars(vars: MbColorVars, error: string): MbColorVars {
  return {
    ...vars,
    '--mantine-color-error': error,
    '--mantine-color-danger-filled': 'var(--mantine-color-danger-8)',
    '--mantine-color-danger-filled-hover': 'var(--mantine-color-danger-9)',
    '--mantine-color-danger-outline': error,
    '--mantine-color-danger-outline-hover': 'var(--mb-color-danger-bg)',
  }
}

export const mbCssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {},
  light: withDangerVars(buildMbColorVars(false), 'var(--mantine-color-danger-9)'),
  dark: withDangerVars(buildMbColorVars(true), 'var(--mantine-color-danger-5)'),
})
