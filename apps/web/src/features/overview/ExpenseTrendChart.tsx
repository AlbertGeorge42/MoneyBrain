import { Card } from '@/features/shared/Card'
import { TrendLineChart } from '@/features/shared/TrendLineChart'
import type { DeviceMode } from '@/features/shared/types'
import { amountText, trendMonthLabel } from './format'
import type { TrendPoint } from './model'

/**
 * 支出趋势（近 12 个月）：数值来自 /analytics/trends 的按月聚合；
 * 支出方向用颜色与金额标识，负值（退款冲减）与全 0 月份都保留，不截断也不除零。
 * 绘制层统一走 shared/TrendLineChart（Nivo）。
 */
export function ExpenseTrendChart({
  points,
  device,
}: {
  points: TrendPoint[]
  device: DeviceMode
}) {
  const series = [
    {
      id: 'expense',
      label: '支出',
      tone: 'expense' as const,
      points: points.map((point) => ({ x: trendMonthLabel(point.month), y: point.value })),
    },
  ]
  const values = points.map((point) => point.value)

  return (
    <Card className="mb-ov-chart-card">
      <div className="mb-shared-head">
        <div>
          <h2 className="mb-shared-sec-title">支出趋势</h2>
          <p className="mb-shared-sec-desc">近 12 个月 · 按月汇总</p>
        </div>
      </div>
      {points.length === 0 ? (
        <p className="mb-shared-inline">近 12 个月没有支出数据</p>
      ) : (
        <>
          <TrendLineChart
            series={series}
            device={device}
            ariaLabel="近 12 个月支出趋势，单位元"
            domainMode="expense"
            formatValue={amountText}
            showArea
          />
          <p className="mb-shell-hidden">
            近 12 个月支出合计 {amountText(values.reduce((total, value) => total + value, 0))}。
          </p>
        </>
      )}
    </Card>
  )
}
