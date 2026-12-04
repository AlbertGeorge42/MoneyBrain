import { useMemo, useState, type ReactNode } from 'react'
import { Container, SvgWrapper } from '@nivo/core'
import {
  nivoChartTheme,
  toneColor,
  sankeyLinkColor,
  SANKEY_ACCOUNT_NODE_COLOR,
} from '@/styles/theme/nivoTheme'
import type { DeviceMode } from '@/features/shared/types'
import { ChartTooltip, TooltipSwatch } from '@/features/shared/ChartTooltip'
import { useChartWidth } from '@/features/shared/chartLayout'
import { currency } from './reportsModel'
import {
  projectCashSankey,
  type CashSankey,
  type CashSankeyLink,
  type CashSankeyNode,
} from './cashSankeyModel'
import {
  computeSankeyLayout,
  type SankeyLayoutOptions,
} from './cashSankeyGeometry'
import { useSankeyHighlight } from './cashSankeyHighlight'
import {
  LinkLayer,
  NodeLayer,
  type SankeyLinkView,
  type SankeyNodeView,
} from './cashSankeyLayers'

interface SankeyMetrics {
  width: number
  layout: SankeyLayoutOptions
  labelPadding: number
}

/**
 * 旧布局常量（9d976e）：固定三列 x、行高与节点条高分离。
 * 宽度取容器实测；与旧实现不同，桌面也跟随容器，避免窄窗口把标签截断。
 */
function sankeyMetrics(device: DeviceMode, measuredWidth: number): SankeyMetrics {
  const mobile = device === 'mobile'
  const width = measuredWidth > 0 ? measuredWidth : mobile ? 360 : 1080
  const nodeWidth = mobile ? 10 : 14
  const padTop = mobile ? 16 : 26
  const padBottom = mobile ? 12 : 20
  const side = mobile ? 64 : 176
  const leftX = side
  const rightX = width - side - nodeWidth
  return {
    width,
    labelPadding: mobile ? 8 : 10,
    layout: {
      width,
      nodeWidth,
      leftX,
      midX: width / 2 - nodeWidth / 2,
      rightX,
      padTop,
      padBottom,
      rowGap: mobile ? 3 : 6,
      minBandHeight: mobile ? 4 : 5,
      bandGap: 1.5,
      labelRow: mobile ? 24 : 32,
      accountRowMin: mobile ? 28 : 44,
      accountTop: mobile ? 4 : 6,
      accountBottom: mobile ? 4 : 30,
      targetContent: mobile ? 220 : 260,
    },
  }
}

/** 移动端按活动独立聚合：每活动保留 Top N，其余合并为带活动色的「其他」。PC 不聚合。 */
function aggregateByActivityForMobile(
  projected: CashSankey,
  data: CashSankey,
  perActivityTop: number,
): { nodes: CashSankeyNode[]; links: CashSankeyLink[] } {
  const nodes = projected.nodes
  let links = projected.links
  if (perActivityTop <= 0) return { nodes, links }

  type Activity = CashSankeyLink['activity']
  const activityRank = (activity: Activity): number =>
    activity === 'operating' ? 0 : activity === 'investing' ? 1 : activity === 'financing' ? 2 : 3
  const merged: CashSankeyNode[] = []
  const redirect = new Map<string, string>()
  for (const layer of [0, 2] as const) {
    const prefix = layer === 0 ? 'in' : 'out'
    const units = new Map<string, { key: string; amount: number; activity: Activity; rank: number }>()
    for (const node of data.nodes) {
      if (node.layer !== layer) continue
      const key = node.groupId ?? `self:${node.id}`
      const current = units.get(key)
      if (current) {
        current.amount += node.amount
        if (current.activity !== (node.activity ?? null)) current.activity = null
      } else {
        units.set(key, { key, amount: node.amount, activity: node.activity ?? null, rank: node.rank ?? 0 })
      }
    }
    const buckets = new Map<Activity, Array<{ key: string; amount: number; activity: Activity; rank: number }>>()
    for (const unit of units.values()) {
      const list = buckets.get(unit.activity) ?? []
      list.push(unit)
      buckets.set(unit.activity, list)
    }
    const keepKeys = new Set<string>()
    const hidden: Array<{ activity: Activity; keys: string[]; amount: number; count: number }> = []
    for (const [activity, list] of buckets) {
      list.sort((a, b) => b.amount - a.amount || a.rank - b.rank || a.key.localeCompare(b.key))
      list.slice(0, perActivityTop).forEach((unit) => keepKeys.add(unit.key))
      const tail = list.slice(perActivityTop)
      if (tail.length > 0) {
        hidden.push({
          activity,
          keys: tail.map((unit) => unit.key),
          amount: tail.reduce((sum, unit) => sum + unit.amount, 0),
          count: tail.length,
        })
      }
    }
    for (const node of projected.nodes) {
      if (node.layer !== layer) continue
      const key = node.groupId ?? `self:${node.id}`
      if (keepKeys.has(key)) {
        merged.push(node)
        continue
      }
      const bucket = hidden.find((item) => item.keys.includes(key))
      if (bucket) redirect.set(node.id, `${prefix}:merged:${bucket.activity ?? 'neutral'}`)
    }
    for (const item of hidden) {
      merged.push({
        id: `${prefix}:merged:${item.activity ?? 'neutral'}`,
        name: `其他 (${item.count})`,
        layer,
        amount: item.amount,
        children: [],
        isGroup: false,
        expandable: false,
        rank: Number.MAX_SAFE_INTEGER - 10 + activityRank(item.activity),
        memberIndex: 0,
        activity: item.activity,
      })
    }
  }
  merged.push(...projected.nodes.filter((node) => node.layer === 1))
  links = projected.links.map((link) => ({
    ...link,
    sourceId: redirect.get(link.sourceId) ?? link.sourceId,
    targetId: redirect.get(link.targetId) ?? link.targetId,
  }))
  return { nodes: merged, links }
}

/** 节点语义色：账户列 palette 石墨灰，其余按活动 / 收支 tone。 */
function nodeColorOf(node: CashSankeyNode): string {
  return node.layer === 1
    ? SANKEY_ACCOUNT_NODE_COLOR
    : toneColor(node.activity ?? (node.layer === 0 ? 'income' : 'expense'))
}

/**
 * react-spring 的初值来自首次 props。宽度实测前首次 props 用的是 fallback 宽度，
 * 切换数据源时首次 props 用的是上一份数据的几何——两者都会让节点 spring 从旧
 * 坐标插值，而条带 spring 从终态起步，于是出现「首屏水平缩放」和「切换后错位」。
 * 宽度或数据源身份变化时重挂载整图，spring 从终态起步；展开/收起时 data 身份
 * 不变，key 稳定，动画照常。
 */
let nextRenderGeneration = 0
const renderGenerations = new WeakMap<object, number>()
function generationOf(data: object): number {
  let generation = renderGenerations.get(data)
  if (generation === undefined) {
    generation = ++nextRenderGeneration
    renderGenerations.set(data, generation)
  }
  return generation
}

export function CashSankeyChart({
  data,
  device,
  animate = true,
}: {
  data: CashSankey
  device: DeviceMode
  animate?: boolean
}) {
  const [bodyRef, measuredWidth] = useChartWidth()
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set<string>())
  const toggleGroup = (groupId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) next.delete(groupId)
      else next.add(groupId)
      return next
    })
  }

  const projected = useMemo(() => projectCashSankey(data, expanded), [data, expanded])
  const perActivityTop = device === 'mobile' ? 3 : 0
  const aggregated = useMemo(
    () => aggregateByActivityForMobile(projected, data, perActivityTop),
    [projected, data, perActivityTop],
  )
  const drawNodes = aggregated.nodes
  const drawLinks = useMemo(
    () => aggregated.links.filter((link) => link.kind !== 'transfer'),
    [aggregated],
  )

  const metrics = useMemo(
    () => sankeyMetrics(device, measuredWidth),
    [device, measuredWidth],
  )

  // 布局每次基于当前投影重算：展开成员按整列重新排布，图随内容变高，
  // 不把成员挤进折叠组的窄区间；节点高度由自身 ribbon 堆叠反推。
  const frame = useMemo(
    () => computeSankeyLayout({ ...data, nodes: drawNodes, links: drawLinks }, metrics.layout),
    [data, drawNodes, drawLinks, metrics],
  )

  const nodeById = useMemo(() => {
    const map = new Map<string, CashSankeyNode>()
    for (const node of drawNodes) map.set(node.id, node)
    return map
  }, [drawNodes])

  const nodes: SankeyNodeView[] = useMemo(() => {
    return frame.nodes.map((geometry) => {
      const business = nodeById.get(geometry.id)
      return {
        ...geometry,
        name: business?.name ?? geometry.id,
        amount: business?.amount ?? geometry.value,
        color: nodeColorOf(business ?? ({ layer: 0 } as CashSankeyNode)),
        expandable: business?.expandable ?? false,
        isGroup: business?.isGroup ?? false,
        groupId: business?.groupId,
        groupName: business?.groupName,
        account: business?.account,
      }
    })
  }, [frame, nodeById])

  const links: SankeyLinkView[] = useMemo(() => {
    const nodeName = (id: string) => nodeById.get(id)?.name ?? id
    return frame.links.map((geometry) => {
      const business = drawLinks.find((link) => link.id === geometry.id)
      const color = sankeyLinkColor(business?.activity ?? null, business?.kind)
      return {
        ...geometry,
        startColor: color,
        endColor: color,
        sourceName: nodeName(geometry.sourceId),
        targetName: nodeName(geometry.targetId),
      }
    })
  }, [frame, drawLinks, nodeById])

  const renderNodeTooltip = (node: SankeyNodeView): ReactNode => (
    <ChartTooltip>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <TooltipSwatch color={node.color} />
        <strong>{node.name}</strong>
      </div>
      <div style={{ marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{currency(node.amount)}</div>
      {node.account && (
        <div style={{ marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
          期初 {currency(node.account.opening)} → 期末 {currency(node.account.closing)}
        </div>
      )}
      {node.account && (node.account.transferIn > 0 || node.account.transferOut > 0) && (
        <div style={{ marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
          转入 {currency(node.account.transferIn)} · 转出 {currency(node.account.transferOut)}
        </div>
      )}
    </ChartTooltip>
  )

  const renderLinkTooltip = (link: SankeyLinkView): ReactNode => (
    <ChartTooltip>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <TooltipSwatch color={link.startColor} />
        <strong>{link.sourceName}</strong>
        <span style={{ margin: '0 4px' }}>→</span>
        <strong>{link.targetName}</strong>
      </div>
      <div style={{ marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{currency(link.value)}</div>
    </ChartTooltip>
  )

  const highlight = useSankeyHighlight(links)
  const nodeViewById = useMemo(() => {
    const map = new Map<string, SankeyNodeView>()
    for (const node of nodes) map.set(node.id, node)
    return map
  }, [nodes])
  // 布局已给出画布绝对坐标（含 padTop），SvgWrapper 不再加 margin 偏移。
  // NodeLayer 以 x0 >= innerWidth/2 判定标签朝右：传 midX+rightX 作阈值，
  // 使左/中列朝左、右列朝右，与 9d976e 的 anchor 一致。
  const innerWidth = metrics.layout.midX + metrics.layout.rightX

  if (data.status !== 'ready' || aggregated.nodes.length === 0) {
    return (
      <div className="mb-rp-sankey-fail" role="status">
        {data.reason ?? '本窗口没有可绘制的现金流节点，桑基已停画。'}
      </div>
    )
  }

  const sankeyAria = `现金流三层桑基图：收入分类 → ${data.accounts.length} 个账户 → 支出分类；流入 ${currency(data.inflow)}，流出 ${currency(data.outflow)}`

  return (
    <div className="mb-rp-sankey" ref={bodyRef}>
      <Container
        key={`${metrics.width}:${generationOf(data)}`}
        theme={nivoChartTheme}
        animate={animate}
        isInteractive
        motionConfig="gentle"
      >
        <SvgWrapper
          width={metrics.width}
          height={frame.height}
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
          role="img"
          ariaLabel={sankeyAria}
        >
          <LinkLayer
            links={links}
            nodeById={nodeViewById}
            highlightedLinks={highlight.highlightedLinks}
            active={highlight.active}
            onCurrentChange={highlight.setCurrentLinkId}
            renderNodeTooltip={renderNodeTooltip}
            renderLinkTooltip={renderLinkTooltip}
          />
          <NodeLayer
            nodes={nodes}
            highlightedNodes={highlight.highlightedNodes}
            active={highlight.active}
            innerWidth={innerWidth}
            labelPadding={metrics.labelPadding}
            onToggle={toggleGroup}
            onCurrentChange={highlight.setCurrentNodeId}
            renderNodeTooltip={renderNodeTooltip}
            renderLinkTooltip={renderLinkTooltip}
          />
        </SvgWrapper>
      </Container>
      <div className="mb-rp-sankey-legend" aria-label="现金流活动图例">
        <span className="mb-rp-sankey-legend-item" data-activity="operating">经营</span>
        <span className="mb-rp-sankey-legend-item" data-activity="investing">投资</span>
        <span className="mb-rp-sankey-legend-item" data-activity="financing">筹资</span>
        <span className="mb-rp-sankey-legend-item" data-activity="neutral">其他</span>
      </div>
    </div>
  )
}
