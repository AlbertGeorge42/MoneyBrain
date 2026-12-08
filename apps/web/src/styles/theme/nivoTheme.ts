import type { PartialTheme } from '@nivo/theming'

/**
 * 图表样式的唯一来源：把 --mb-* token 映射进 Nivo 原生绘制层。
 *
 * 折线 / 柱状 / 环图都用 Nivo 内置 layers（grid / axes / lines / points /
 * areas / arcs / tooltip）直接绘制，不再自建 class 模仿旧 SVG 样式。
 * 业务语义色通过 series.color / colors 函数按 tone 取 --mb-* 变量。
 * 背景透明，避免深色主题下 Nivo 默认白底覆盖卡片。
 */
export const nivoChartTheme: PartialTheme = {
  background: 'transparent',
  text: {
    fontFamily: 'var(--mb-font-ui)',
    fontSize: 12,
    fill: 'var(--mb-color-text-secondary)',
  },
  axis: {
    domain: { line: { stroke: 'var(--mb-color-border)' } },
    ticks: {
      line: { stroke: 'var(--mb-color-border)' },
      text: { fill: 'var(--mb-color-text-tertiary)', fontSize: 12 },
    },
    legend: { text: { fill: 'var(--mb-color-text-secondary)' } },
  },
  grid: {
    line: { stroke: 'var(--mb-color-border)', strokeWidth: 1 },
  },
  crosshair: {
    line: {
      stroke: 'var(--mb-color-text-tertiary)',
      strokeWidth: 1,
      strokeOpacity: 0.6,
      strokeDasharray: '4 4',
    },
  },
  dots: { text: { fill: 'var(--mb-color-text-secondary)' } },
  labels: { text: { fill: 'var(--mb-color-text-primary)', fontSize: 12 } },
  tooltip: {
    container: {
      background: 'var(--mb-color-surface-raised)',
      color: 'var(--mb-color-text-primary)',
      fontSize: 12,
      borderRadius: 10,
      boxShadow: 'var(--mb-sh-2)',
      padding: '8px 12px',
      border: '1px solid var(--mb-color-border)',
    },
    basic: { color: 'var(--mb-color-text-primary)' },
    chip: { borderRadius: 4 },
    table: {},
    tableCell: { padding: '2px 6px' },
    tableCellValue: { fontWeight: 600 },
  },
}

/** 系列语义色：唯一映射，Nivo colors 回调直接消费。 */
export function toneColor(tone: string | undefined): string {
  switch (tone) {
    case 'income':
    case 'assets':
      return 'var(--mb-color-income)'
    case 'expense':
    case 'liabilities':
      return 'var(--mb-color-expense)'
    case 'net':
      return 'var(--mb-color-accent)'
    case 'transfer':
      return 'var(--mb-color-transfer)'
    case 'operating':
      return 'var(--mb-color-activity-operating)'
    case 'investing':
      return 'var(--mb-color-activity-investing)'
    case 'financing':
      return 'var(--mb-color-activity-financing)'
    case 'neutral':
      // 手续费 / 优惠券 / 对账修正等无活动项：中性灰，不冒充收入绿或支出红。
      return 'var(--mb-color-palette-15)'
    default:
      return 'var(--mb-color-accent)'
  }
}

/**
 * 桑基条带色：与节点色解耦。条带按活动着色；账户间转账用 transfer 色；
 * 账户列节点用 palette 中性灰。色值通过 Sankey link 的 startColor / endColor
 * 透传（Nivo 原生链接色恒等于源节点色，渐变端点是按链接着色的唯一途径）。
 */
export function sankeyLinkColor(activity: string | null, kind?: 'flow' | 'transfer'): string {
  if (kind === 'transfer') return 'var(--mb-color-transfer)'
  return toneColor(activity ?? 'neutral')
}

/**
 * 桑基中间账户节点色：单独可调。用 palette-16 石墨灰——中性、避开所有活动色（绿/蓝/紫），
 * 又比近黑文字色轻，不会在条带汇合处压成一道黑柱。
 */
export const SANKEY_ACCOUNT_NODE_COLOR = 'var(--mb-color-palette-16)'
