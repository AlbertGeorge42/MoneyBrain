/**
 * 柱状图唯一实现（Nivo 原生绘制）。
 *
 * grid / axes / bars / tooltip 全部由 Nivo 内置 layer 绘制，样式来自唯一
 * nivoTheme；这里只做数据适配与 tooltip 中文文案（Nivo 官方扩展点）。
 */
import { Bar } from '@nivo/bar'
import { compactCurrencyAxisFormatter, currencyAxisFormatter } from '@/utils/format'
import { nivoChartTheme } from '@/styles/theme/nivoTheme'
import { ChartTooltip, TooltipSwatch } from './ChartTooltip'
import { currency } from '@/features/reports/reportsModel'
import { buildChartLayout, estimateLabelWidth, useChartWidth } from './chartLayout'
import type { DeviceMode } from './types'

type BarKey = 'income' | 'expense'

interface BarInput {
  label: string
  income: number
  expense: number
}

type Datum = Record<string, string | number>

export function TrendBarChart({
  series,
  device,
  ariaLabel,
  shownKeys,
}: {
  series: BarInput[]
  device: DeviceMode
  ariaLabel: string
  shownKeys: BarKey[]
}) {
  const [bodyRef, measuredWidth] = useChartWidth()
  const max = Math.max(...series.flatMap((item) => shownKeys.map((key) => item[key])), 1)
  const formatAxis = device === 'mobile' ? compactCurrencyAxisFormatter : currencyAxisFormatter
  const layout = buildChartLayout(device, measuredWidth, [
    device === 'mobile' ? formatAxis(max) : currency(max),
    device === 'mobile' ? formatAxis(0) : currency(0),
  ])
  // 末尾日期标签居中落在绘图区右端，按实际宽度留半个标签，兼顾短日期与长日期。
  const lastLabel = series[series.length - 1]?.label ?? ''
  const padR = device === 'mobile'
    ? Math.max(layout.padR, Math.ceil(estimateLabelWidth(lastLabel, device) / 2) + 4)
    : Math.max(layout.padR, 40)

  if (series.length === 0) return null

  const data: Datum[] = series.map((item) => ({
    label: item.label,
    income: item.income,
    expense: item.expense,
  }))
  // X 轴标签口径与折线图一致：首 / 中 / 尾三个。
  // band scale 的 tickValues 必须是 indexBy 的实际值（label 字符串），传索引会全部落在起点。
  const tickValues = series.length > 2
    ? [series[0].label, series[Math.floor((series.length - 1) / 2)].label, series[series.length - 1].label]
    : undefined

  return (
    <div ref={bodyRef} className="mb-trend-chart">
      {/* Nivo 的 keys 变化不重算 bars，用 key 强制重建（官方切换系列做法）。 */}
      <Bar<Datum>
        key={shownKeys.join(',')}
        width={layout.width}
        height={layout.height}
        data={data}
        theme={nivoChartTheme}
        margin={{ left: layout.padL, right: padR, top: layout.padT, bottom: layout.padB }}
        indexBy="label"
        keys={shownKeys as string[]}
        groupMode="grouped"
        layout="vertical"
        valueScale={{ type: 'linear', min: 0, max, nice: false }}
        indexScale={{ type: 'band', round: false }}
        colors={(bar) => (bar.id === 'income' ? 'var(--mb-color-income)' : 'var(--mb-color-expense)')}
        enableGridX={false}
        enableGridY
        gridYValues={3}
        axisTop={null}
        axisRight={null}
        axisBottom={{ tickValues, tickSize: 0, tickPadding: 12 }}
        axisLeft={{ tickValues: 3, format: (value) => formatAxis(Number(value)), tickSize: 0, tickPadding: 8 }}
        enableLabel={false}
        tooltip={({ id, value, indexValue }) => (
          <ChartTooltip>
            <strong>{String(indexValue)}</strong>
            <div style={{ marginTop: 4 }}>
              <TooltipSwatch color={id === 'income' ? 'var(--mb-color-income)' : 'var(--mb-color-expense)'} />
              {id === 'income' ? '收入' : '支出'} {currency(Number(value ?? 0))}
            </div>
          </ChartTooltip>
        )}
        isInteractive
        animate={false}
        role="img"
        ariaLabel={ariaLabel}
      />
    </div>
  )
}
