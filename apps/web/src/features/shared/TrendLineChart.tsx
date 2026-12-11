/**
 * 折线图唯一实现（Nivo 原生绘制）。
 *
 * grid / axes / lines / areas / points / tooltip 全部由 Nivo 内置 layer 绘制，
 * 样式来自唯一 nivoTheme（--mb-* token）；这里只做数据适配与 sliceTooltip
 * 的中文文案（Nivo 官方扩展点），不再自建 class 模仿 SVG。
 */
import { Line } from '@nivo/line'
import { compactCurrencyAxisFormatter, currencyAxisFormatter } from '@/utils/format'
import { nivoChartTheme, toneColor } from '@/styles/theme/nivoTheme'
import { ChartTooltip, TooltipSwatch } from './ChartTooltip'
import { buildChartLayout, estimateLabelWidth, useChartWidth } from './chartLayout'
import type { DeviceMode } from './types'

export type LineTone = 'accent' | 'income' | 'expense' | 'assets' | 'liabilities' | 'net'

export interface TrendPointInput {
  x: string
  y: number
}

export interface TrendLineInput {
  id: string
  label: string
  tone?: LineTone
  points: TrendPointInput[]
}

type DomainMode = 'expense' | 'networth' | 'report'

function computeDomain(values: number[], mode: DomainMode): [number, number] {
  if (values.length === 0) return [0, 1]
  const rawMax = mode === 'report' ? Math.max(...values, 1) : Math.max(...values)
  const rawMin = mode === 'report' ? Math.min(...values, 0) : Math.min(...values)
  const headroom = (rawMax - rawMin || 1) * 0.08
  if (mode === 'expense') {
    return [rawMin - (rawMin < 0 ? headroom : 0), rawMax + (rawMax > 0 ? headroom : 0)]
  }
  return [rawMin - headroom, rawMax + headroom]
}

export function TrendLineChart({
  series,
  device,
  ariaLabel,
  domainMode,
  formatValue,
  showArea = false,
}: {
  series: TrendLineInput[]
  device: DeviceMode
  ariaLabel: string
  /** 零基线 / 自动域口径；调用方声明，不在视图层猜测。 */
  domainMode: DomainMode
  formatValue: (value: number) => string
  showArea?: boolean
}) {
  const [bodyRef, measuredWidth] = useChartWidth()
  const labels = series[0]?.points.map((point) => point.x) ?? []
  const values = series.flatMap((item) => item.points.map((point) => point.y))
  const domain = computeDomain(values, domainMode)

  if (series.length === 0 || labels.length === 0) return null

  const single = labels.length === 1
  const toneById = new Map(series.map((item) => [item.id, item.tone]))
  const labelById = new Map(series.map((item) => [item.id, item.label]))
  const data = series.map((item) => ({
    id: item.id,
    data: item.points.map((point, index) => ({ x: single ? 0.5 : index, y: point.y })),
  }))
  // 轴标签允许 headroom 浮点；移动端用紧凑刻度，避免长标签撑宽左侧留白。
  const formatAxis = device === 'mobile' ? compactCurrencyAxisFormatter : currencyAxisFormatter
  const layout = buildChartLayout(device, measuredWidth, [
    formatAxis(domain[0]),
    formatAxis(domain[1]),
  ])
  // 末尾日期标签居中落在绘图区右端，超出部分只有半个标签宽；
  // 移动端按实际标签宽度算，短日期（26.12）少留、长日期（2026-12-31）不裁切。
  const lastLabel = labels[labels.length - 1] ?? ''
  const padR = device === 'mobile'
    ? Math.max(layout.padR, Math.ceil(estimateLabelWidth(lastLabel, device) / 2) + 4)
    : Math.max(layout.padR, 40)

  return (
    <div ref={bodyRef} className="mb-trend-chart">
      {/* data series 数量变化会改变线数，key 强制 Nivo 重建以同步内部缓存。 */}
      <Line
        key={series.map((item) => item.id).join(',')}
        width={layout.width}
        height={layout.height}
        data={data}
        theme={nivoChartTheme}
        margin={{ left: layout.padL, right: padR, top: layout.padT, bottom: layout.padB }}
        xScale={{ type: 'linear', min: 0, max: Math.max(1, labels.length - 1) }}
        yScale={{ type: 'linear', min: domain[0], max: domain[1], stacked: false, nice: false }}
        areaBaselineValue={domainMode === 'expense' ? 0 : domain[0]}
        curve="linear"
        colors={(item) => toneColor(toneById.get(String(item.id)))}
        lineWidth={2}
        enableArea={showArea && labels.length > 1}
        areaOpacity={0.14}
        enablePoints
        pointSize={6}
        pointColor={{ theme: 'background' }}
        pointBorderWidth={2}
        pointBorderColor={{ from: 'seriesColor' }}
        enableGridX={false}
        enableGridY
        gridYValues={3}
        axisTop={null}
        axisRight={null}
        axisBottom={{
          tickValues: labels.length > 2 ? [0, Math.floor((labels.length - 1) / 2), labels.length - 1] : undefined,
          format: (value) => labels[Number(value)] ?? '',
          tickSize: 0,
          tickPadding: 12,
        }}
        axisLeft={{
          tickValues: 3,
          format: (value) => formatAxis(Number(value)),
          tickSize: 0,
          tickPadding: 8,
        }}
        enableSlices="x"
        sliceTooltip={({ slice }) => {
          const index = Number(slice.points[0]?.data.x ?? 0)
          return (
            <ChartTooltip>
              <strong>{labels[index]}</strong>
              <table>
                <tbody>
                  {slice.points.map((point) => (
                    <tr key={point.id}>
                      <td>
                        <TooltipSwatch color={point.seriesColor} />
                        {labelById.get(String(point.seriesId)) ?? String(point.seriesId)}
                      </td>
                      <td style={{ textAlign: 'right', paddingLeft: 12 }}>
                        {formatValue(Number(point.data.y))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ChartTooltip>
          )
        }}
        isInteractive
        animate={false}
        role="img"
        ariaLabel={ariaLabel}
      />
    </div>
  )
}
