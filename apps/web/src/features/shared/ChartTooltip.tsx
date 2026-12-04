/**
 * 图表悬停卡片：Nivo 自定义 tooltip 的唯一外壳。
 *
 * Nivo 的 theme.tooltip.container 只作用于默认 tooltip，自定义 tooltip 返回裸 DOM
 * 时不会套样式（表现为「无背景色」）。这里把 nivoTheme 的 tooltip token 显式套到
 * 自定义 tooltip 上，样式唯一来源仍是 nivoTheme，不另建 class。
 */
import type { ReactNode } from 'react'
import { nivoChartTheme } from '@/styles/theme/nivoTheme'

export function ChartTooltip({ children }: { children: ReactNode }) {
  const container = nivoChartTheme.tooltip?.container as Record<string, string | number> | undefined
  return (
    <div
      data-testid="chart-tooltip"
      style={{
        background: container?.background as string,
        color: container?.color as string,
        fontSize: container?.fontSize as number,
        borderRadius: container?.borderRadius as number,
        boxShadow: container?.boxShadow as string,
        padding: container?.padding as string,
        border: container?.border as string,
      }}
    >
      {children}
    </div>
  )
}

/** tooltip 里的色点：统一语义色，尺寸一致。 */
export function TooltipSwatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: 'inline-block',
        width: 8,
        height: 8,
        borderRadius: 2,
        background: color,
        marginRight: 6,
      }}
    />
  )
}
