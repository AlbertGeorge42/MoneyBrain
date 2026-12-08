/**
 * 构成环（唯一实现）：总览支出分类环与报表收支 / 资产负债构成环共用这一份。
 *
 * 绘制交给 Nivo Pie 原生 arcs；本地只做功能扩展：Top 6 + 「其余 N 类」合并、
 * 稳定配色、下级阶梯色、点击下钻、面包屑与 Esc、中心读数。
 * 「其余」块叠 45° 斜纹并保留文字图例，不靠颜色单独编码。
 * 空态不画环；单条数据画 356° 弧 +「仅 1 类」，不把 360° 满环当成正常构成。
 *
 * 金额与分类树都从调用方传入：总览用 category-breakdown 的扁平切片适配成树，
 * 报表用 report 的分类树。环不认识「流水 / 账户」等概念，只消费 id / name / amount。
 */
import { useEffect, useState } from 'react'
import { Pie, type PieCustomLayerProps } from '@nivo/pie'
import { nivoChartTheme } from '@/styles/theme/nivoTheme'
import { minor } from '@domain/index'
import { formatCurrency } from '@/utils/format'
import { Button } from './Button'
import { ChartTooltip, TooltipSwatch } from './ChartTooltip'
import { REST_SLOT, REST_FALLBACK_SLOT, PALETTE_COLORS, stableSlotMap, type CategoryColorUniverse } from './seriesColor'
import { useChartWidth } from './chartLayout'
import type { DeviceMode } from './types'
import './donut.css'

/** 环的一棵节点：id 为展示 id，children 非空表示可下钻到二级环。 */
export interface DonutNode {
  id: string
  name: string
  amount: number
  count: number
  share: number
  level: 0 | 1
  children: DonutNode[]
  mergedIds?: string[]
  /** 金额中的预测部分；下钻据此标「预测」。 */
  predicted?: number
  /** 类别身份 id（根分类 id）；提供时图表按它与设置页共用同一类别色。 */
  colorId?: string
}

export type DonutKind = 'income' | 'expense' | 'asset' | 'liability'

/** 合并尾部小类：金额最大的 keep 个具名分类 + 1 个「其余 N 类」，最多 keep + 1 个切块。 */
function mergeTail(nodes: DonutNode[], keep: number): DonutNode[] {
  // 必须先按金额降序再切：报表树是后端拖拽顺序，直接 slice 会把排靠后的大分类
  // 误并进「其余」，让其余切块虚高。取色按分类身份哈希、与这里顺序无关，不会跳色。
  const sorted = [...nodes].sort((left, right) => right.amount - left.amount)
  if (sorted.length <= keep) return sorted
  const visible = sorted.slice(0, keep)
  const rest = sorted.slice(keep)
  const amount = rest.reduce((sum, node) => sum + node.amount, 0)
  const count = rest.reduce((sum, node) => sum + node.count, 0)
  return [
    ...visible,
    {
      id: 'rest',
      // 与根分类「其他」区分：这里的金额是多个小类之和，不是同名分类本身。
      name: `其余 ${rest.length} 类`,
      amount,
      count,
      share: visible.length ? 100 - visible.reduce((sum, node) => sum + node.share, 0) : 100,
      level: 0,
      // 与下钻同口径：被并入的根分类原样带过去，点开金额一致。
      children: rest.map((node) => ({ ...node, level: 1 as const, children: [] })),
      mergedIds: rest.map((node) => node.id),
    },
  ]
}

/**
 * 二级环配色：父色只作锚点，子级明度阶梯整段不含 100%（任一子级都不等于父色）。
 * 浅色向深调（90%→40%），暗色向浅调（84%→32%）；只有 1 个子类时取阶梯中点。
 */
function subFill(parentColor: string, index: number, count: number): string {
  const fraction = count <= 1 ? 0.5 : index / (count - 1)
  return `color-mix(in srgb, ${parentColor} calc(var(--mb-chart-sub-from) + (var(--mb-chart-sub-to) - var(--mb-chart-sub-from)) * ${fraction.toFixed(4)}), var(--mb-chart-sub-tint))`
}

const currency = (value: number) => formatCurrency(minor(value))

/** Nivo Pie 的原始 datum：业务字段随数据透传，供 colors / onClick 读取。 */
interface SliceDatum {
  id: string
  value: number
  node: DonutNode
  color: string
  rest: boolean
  share: number
}

/**
 * 中心读数是 Nivo Pie 没有的原生能力，作为唯一功能扩展层保留；
 * 只画文案，不画弧、不接管配色（配色仍由原生 arcs + colors 决定）。
 */
function centerLayer(label: string, value: string, aria: string) {
  const Layer = ({ centerX, centerY }: PieCustomLayerProps<SliceDatum>) => (
    <g role="img" aria-label={aria} pointerEvents="none">
      <text
        data-testid="donut-center-label"
        x={centerX}
        y={centerY - 2}
        textAnchor="middle"
        fill="var(--mb-color-text-primary)"
        style={{ fontSize: 13 }}
      >
        {label}
      </text>
      <text
        data-testid="donut-center-value"
        x={centerX}
        y={centerY + 17}
        textAnchor="middle"
        fill="var(--mb-color-text-primary)"
        style={{ fontSize: 15, fontWeight: 600 }}
      >
        {value}
      </text>
    </g>
  )
  return Layer
}

export function DonutChart({
  nodes,
  total,
  device = 'desktop',
  onOpen,
  kind = 'expense',
  title,
  emptyText,
  namedCount = 6,
  colorUniverse,
  colorById,
}: {
  nodes: DonutNode[]
  total: number
  device?: DeviceMode
  onOpen?: (node: DonutNode, kind: DonutKind) => void
  kind?: DonutKind
  title: string
  emptyText: string
  /** 一级具名类别上限（固定 6）；其余并入「其余 N 类」。 */
  namedCount?: number
  /** 全账本分类身份 id 或已解析槽位表（含用户显式色）；跨页共用同一口径。 */
  colorUniverse?: CategoryColorUniverse
  /** 固定语义色覆盖（如现金流活动色）；按 identityOf 命中，优先于类别身份色。 */
  colorById?: ReadonlyMap<string, string>
}) {
  const [bodyRef, measuredWidth] = useChartWidth()
  const [drillId, setDrillId] = useState<string | null>(null)
  // 只取一级根分类；0 金额分类不进环。
  const roots = mergeTail(
    nodes.filter((node) => node.level === 0 && node.amount > 0),
    namedCount,
  )
  const drilled = drillId ? roots.find((node) => node.id === drillId) ?? null : null
  const subChildren = drilled
    ? drilled.children.filter((child) => child.level === 1 && child.amount > 0)
    : []
  const isDrilled = Boolean(drilled && subChildren.length > 0)
  const levelNodes = isDrilled ? mergeTail(subChildren, 5) : roots
  // 一级具名分类按身份 id 取色（与设置页 categoryToneOf 同一口径），金额排序不参与；
  // 未提供 colorId 的历史调用退回按 name，仍保持同一张图内稳定。
  const identityOf = (node: DonutNode) => (node.colorId ?? node.name.trim())
  const rootSlots =
    colorUniverse instanceof Map
      ? new Map(colorUniverse)
      : stableSlotMap(
          [
            ...((colorUniverse ?? []) as readonly string[]),
            ...roots.filter((node) => node.id !== 'rest').map(identityOf),
          ],
          PALETTE_COLORS.length,
        )
  const usedSlots = new Set(rootSlots.values())
  // 合并块只在两个 palette 灰槽之间选：石墨灰被分类占掉就用灰，不退回彩色槽。
  const restSlot = !usedSlots.has(REST_SLOT)
    ? REST_SLOT
    : !usedSlots.has(REST_FALLBACK_SLOT)
      ? REST_FALLBACK_SLOT
      : REST_SLOT
  const rootColorOf = (node: DonutNode) => {
    if (node.id === 'rest') return PALETTE_COLORS[restSlot]
    const identity = identityOf(node)
    return colorById?.get(identity) ?? PALETTE_COLORS[rootSlots.get(identity) ?? restSlot]
  }
  const parentColor = drilled ? rootColorOf(drilled) : PALETTE_COLORS[REST_SLOT]
  const amountSum = levelNodes.reduce((sum, node) => sum + node.amount, 0)
  const denom = amountSum > 0 ? amountSum : drilled?.amount ?? total
  const items = levelNodes.map((node, index) => ({
    node,
    color: isDrilled ? subFill(parentColor, index, levelNodes.length) : rootColorOf(node),
    share: denom > 0 ? (node.amount / denom) * 100 : 0,
    rest: node.id === 'rest',
  }))
  // 一级类别：有子分类进二级环；叶子与「其余 N 类」直接下钻到流水。
  const activate = (node: DonutNode) => {
    if (!isDrilled && node.id !== 'rest') {
      const children = node.children.filter((child) => child.level === 1 && child.amount > 0)
      if (children.length > 0) {
        setDrillId(node.id)
        return
      }
    }
    onOpen?.(node, kind)
  }
  useEffect(() => {
    if (!isDrilled) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setDrillId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isDrilled])
  const cap = device === 'mobile' ? 232 : 260
  const size = Math.max(140, Math.min(cap, measuredWidth || (device === 'mobile' ? cap : 200)))
  const isSingle = items.length === 1
  const sideLabel =
    kind === 'income' ? '收入' : kind === 'asset' ? '资产' : kind === 'liability' ? '负债' : '支出'
  const centerLabel = isDrilled && drilled
    ? drilled.name
    : isSingle
      ? `${sideLabel} · 仅 1 类`
      : sideLabel
  const centerValue = currency(isDrilled && drilled ? drilled.amount : denom)
  const aria = `${isDrilled && drilled ? `${drilled.name}构成` : title}：${items.map((item) => `${item.node.name} ${item.share.toFixed(1)}%`).join('，')}`
  const data: SliceDatum[] = items.map((item) => ({
    id: String(item.node.id),
    value: item.node.amount,
    node: item.node,
    color: item.color,
    rest: item.rest,
    share: item.share,
  }))
  // 单条数据画 356°（留 4° 缺口表明「仅 1 类」）。Nivo Pie 的 startAngle/endAngle
  // 用「度」为单位（默认 0→360），不是弧度。
  const startAngle = -90
  const endAngle = isSingle ? startAngle + 356 : startAngle + 360
  // 「其余」块用 Nivo 原生 patternLines 叠斜纹；pattern 的 background 必须显式给底色，
  // 否则透明底会盖掉原生 colors 的填充，切块看起来「没有颜色」。
  const restColor = items.find((item) => item.rest)?.color ?? PALETTE_COLORS[restSlot]

  return (
    <div
      ref={bodyRef}
      className={device === 'mobile' ? 'mb-rp-donut is-mobile' : 'mb-rp-donut'}
      data-view={isDrilled ? 'sub' : 'root'}
    >
      {items.length === 0 ? (
        <p className="mb-rp-donut-empty">{emptyText}</p>
      ) : (
        <>
          {/* 面包屑槽位常驻：任一侧下钻时，两侧环形顶部仍对齐。 */}
          <div className="mb-rp-donut-crumb">
            {isDrilled && drilled && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mb-rp-donut-back"
                  onClick={() => setDrillId(null)}
                  aria-label={`返回${title}一级`}
                >
                  <span aria-hidden="true">‹</span> 返回一级
                </Button>
                <span className="mb-rp-donut-crumb-name">{drilled.name}</span>
              </>
            )}
          </div>
          <div className="mb-rp-donut-chart">
            {/* 外扩留白 ≥ 外扩量：SVG 默认裁切视图边界，margin 太小悬停时切块会被切掉；
                外扩幅度取小值，悬停只做轻微提示，不做大幅放大。 */}
            <Pie<SliceDatum>
              key={items.map((item) => item.node.id).join(',')}
              data={data}
              width={size}
              height={size}
              theme={nivoChartTheme}
              margin={{ top: 8, right: 8, bottom: 8, left: 8 }}
              innerRadius={device === 'mobile' ? 0.58 : 0.62}
              padAngle={2}
              cornerRadius={4}
              activeOuterRadiusOffset={3}
              sortByValue={false}
              startAngle={startAngle}
              endAngle={endAngle}
              isInteractive
              animate={false}
              enableArcLabels
              arcLabelsSkipAngle={12}
              arcLabel={(datum) => `${(datum.data as SliceDatum).share.toFixed(0)}%`}
              arcLabelsTextColor="var(--mb-color-text-primary)"
              enableArcLinkLabels={false}
              colors={(datum) => datum.data.color}
              defs={[
                {
                  id: 'mb-donut-rest-stripes',
                  type: 'patternLines',
                  background: restColor,
                  color: 'rgba(255,255,255,0.62)',
                  lineWidth: 2,
                  spacing: 6,
                  rotation: -45,
                },
              ]}
              fill={[{ id: 'mb-donut-rest-stripes', match: (datum) => datum.data.rest }]}
              onClick={(datum) => activate(datum.data.node)}
              tooltip={({ datum }) => (
                <ChartTooltip>
                  <div style={{ display: 'flex', alignItems: 'center' }}>
                    <TooltipSwatch color={datum.data.color} />
                    <strong>{datum.data.node.name}</strong>
                  </div>
                  <div style={{ marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>
                    {currency(datum.data.node.amount)} · {datum.data.share.toFixed(1)}%
                  </div>
                </ChartTooltip>
              )}
              layers={['arcs', 'arcLabels', centerLayer(centerLabel, centerValue, aria)]}
            />
          </div>
          <div className="mb-rp-donut-legend">
            {items.map((item) => (
              <Button
                key={item.node.id}
                className="mb-rp-compare-row is-interactive mb-rp-donut-legend-row"
                aria-label={`查看 ${item.node.name} ${currency(item.node.amount)} 的下钻`}
                onClick={() => activate(item.node)}
              >
                <span className="mb-rp-compare-row-head">
                  <span className="mb-rp-compare-name">
                    <span
                      className={item.rest ? 'mb-rp-donut-swatch is-rest' : 'mb-rp-donut-swatch'}
                      style={{
                        background: item.color,
                        backgroundImage: item.rest
                          ? 'repeating-linear-gradient(45deg, transparent 0 2px, rgba(255,255,255,0.62) 2px 3px)'
                          : undefined,
                      }}
                      aria-hidden="true"
                    />
                    {item.node.name}
                  </span>
                  <span className="mb-rp-donut-meta">
                    <span className="mb-rp-compare-amount">{currency(item.node.amount)}</span>
                    <span className="mb-rp-donut-pct">{item.share.toFixed(1)}%</span>
                  </span>
                </span>
              </Button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
