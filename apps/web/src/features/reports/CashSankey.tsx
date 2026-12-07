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
  CASH_ACTIVITY_LABEL,
  aggregateByActivityForMobile,
  projectCashSankey,
  type CashSankey,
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

/** 节点语义色：账户列 palette 石墨灰，其余按活动 / 收支 tone。 */
function nodeColorOf(node: CashSankeyNode): string {
  if (node.layer === 1) return SANKEY_ACCOUNT_NODE_COLOR
  // 无活动的分类节点（手续费 / 优惠券 / 对账修正 / neutral「其他」）用统一中性灰，
  // 不按所在列冒充 income 绿或 expense 红。
  return toneColor(node.activity ?? 'neutral')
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
        activity: business?.activity,
        mergedMembers: business?.mergedMembers,
      }
    })
  }, [frame, nodeById])

  const links: SankeyLinkView[] = useMemo(() => {
    const nodeName = (id: string) => nodeById.get(id)?.name ?? id
    const linkById = new Map(drawLinks.map((link) => [link.id, link]))
    return frame.links.map((geometry) => {
      const business = linkById.get(geometry.id)
      const color = sankeyLinkColor(business?.activity ?? null, business?.kind)
      const fromName = business?.mergedFromName
      // 被合并端显示原分类名，让 ribbon 自己就能区分是哪一个被并入「其他」的分类。
      const sourceMerged = Boolean(nodeById.get(geometry.sourceId)?.mergedMembers?.length)
      return {
        ...geometry,
        color,
        sourceName: fromName && sourceMerged ? fromName : nodeName(geometry.sourceId),
        targetName: fromName && !sourceMerged ? fromName : nodeName(geometry.targetId),
        mergedFromName: fromName,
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
      {node.mergedMembers && node.mergedMembers.length > 0 && (
        <div style={{ marginTop: 6, borderTop: '1px solid currentColor', paddingTop: 4, opacity: 0.85 }}>
          {node.mergedMembers.slice(0, 5).map((member) => (
            <div
              key={member.id}
              style={{ display: 'flex', justifyContent: 'space-between', gap: 16, fontVariantNumeric: 'tabular-nums' }}
            >
              <span>{member.name}</span>
              <span>{currency(member.amount)}</span>
            </div>
          ))}
          {node.mergedMembers.length > 5 && (
            <div style={{ marginTop: 2 }}>等 {node.mergedMembers.length} 项</div>
          )}
        </div>
      )}
    </ChartTooltip>
  )

  const renderLinkTooltip = (link: SankeyLinkView): ReactNode => (
    <ChartTooltip>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <TooltipSwatch color={link.color} />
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
          role="group"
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
        <span className="mb-rp-sankey-legend-item" data-activity="operating">{CASH_ACTIVITY_LABEL.operating}</span>
        <span className="mb-rp-sankey-legend-item" data-activity="investing">{CASH_ACTIVITY_LABEL.investing}</span>
        <span className="mb-rp-sankey-legend-item" data-activity="financing">{CASH_ACTIVITY_LABEL.financing}</span>
        <span className="mb-rp-sankey-legend-item" data-activity="neutral">其他</span>
      </div>
    </div>
  )
}
