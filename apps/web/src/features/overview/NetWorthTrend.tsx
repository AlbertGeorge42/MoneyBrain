import { Card } from '@/features/shared/Card'
import { TrendLineChart } from '@/features/shared/TrendLineChart'
import type { DeviceMode } from '@/features/shared/types'
import { amountText, percentText, trendChangePct, trendMonthLabel } from './format'
import type { TrendPoint } from './model'

export function NetWorthTrend({ points, device }: { points: TrendPoint[]; device: DeviceMode }) {
  const values = points.map((point) => point.value)
  const rawMax = Math.max(...values)
  const rawMin = Math.min(...values)
  const change = trendChangePct(points)
  const series = [
    {
      id: 'net',
      label: '净资产',
      tone: 'accent' as const,
      points: points.map((point) => ({ x: trendMonthLabel(point.month), y: point.value })),
    },
  ]

  return (
    <Card className="mb-ov-trend-card">
      <div className="mb-shared-head">
        <div>
          <h2 className="mb-shared-sec-title">净资产走势</h2>
          <p className="mb-shared-sec-desc">近 12 个月</p>
        </div>
        <span
          className={
            change === null
              ? 'mb-ov-trend-delta'
              : change >= 0
                ? 'mb-ov-trend-delta mb-ov-trend-delta--positive'
                : 'mb-ov-trend-delta mb-ov-trend-delta--negative'
          }
        >
          {change === null ? '基期无数据，无法计算涨幅' : percentText(change)}
        </span>
      </div>
      <TrendLineChart
        series={series}
        device={device}
        ariaLabel="近 12 个月净资产走势，单位元"
        domainMode="networth"
        formatValue={amountText}
        showArea
      />
      <p className="mb-shell-hidden">
        近 12 个月净资产从 {amountText(rawMin)} 变化到 {amountText(rawMax)}。
      </p>
    </Card>
  )
}
