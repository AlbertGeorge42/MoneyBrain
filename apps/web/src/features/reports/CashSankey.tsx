import { useMemo, useState, type ComponentProps, type KeyboardEvent, type MouseEvent } from 'react'
import { Text } from '@nivo/text'
import {
  Sankey,
  type SankeyAlignFunction,
  type SankeyLabelComponent,
  type SankeyLinkDatum,
  type SankeyMouseHandler,
  type SankeyNodeDatum,
} from '@nivo/sankey'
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

/**
 * 现金流桑基（Nivo 原生）：三层「收入分类 → 现金账户 → 支出分类」。
 *
 * 数据投影（projectCashSankey）与渐进展开状态保留在模型层；布局、绘制、
 * hover 弱化、tooltip 定位全部交给 Nivo Sankey 原生层：
 *   - sort="input"：d3 不重排节点与链接，投影序（活动 → 账户 → 金额）原样呈现；
 *   - align 按节点 layer 强制三列，避免拓扑深度歧义；
 *   - 每条 link 透传 startColor / endColor（活动色）：Nivo 原生链接色恒等于
 *     源节点色，渐变端点是它唯一按链接着色的途径；两端同色，浓度由 linkOpacity 控制；
 *   - labelPosition="outside"：左列标签向左、右列向右，由 Nivo 按节点位置自动定向。
 *
 * 同列账户转账（kind="transfer"）不再绘制：d3 布局按拓扑分层，同层连接无法表达，
 * 转入 / 转出金额改在账户悬浮卡片中给出；账户间转账不改变收支语义。
 * 账户期初 / 期末读数同样移入悬浮卡片（Nivo 无节点下方附注能力）。
 */
/** anchorId 保留业务节点 id（测试 / 无障碍锚点）；id 只在 Nivo 层承担动画 key。 */
type NivoNode = CashSankeyNode & { anchorId?: string }
interface NivoLink {
  source: string
  target: string
  value: number
  kind: CashSankeyLink['kind']
  startColor: string
  endColor: string
}

interface SankeyMetrics {
  width: number
  height: number
  margin: { top: number; right: number; bottom: number; left: number }
  nodeThickness: number
  nodeSpacing: number
  labelPadding: number
}

/**
 * 画布度量：宽度取容器实测（未测量时回落常量）；高度由内容决定——
 * 最大列按 targetContent 定比例尺，列行数超过目标高度时图变高而不压缩标签。
 */
function sankeyMetrics(
  device: DeviceMode,
  measuredWidth: number,
  nodes: CashSankeyNode[],
): SankeyMetrics {
  const mobile = device === 'mobile'
  const width = measuredWidth > 0 ? measuredWidth : mobile ? 360 : 1080
  const padTop = mobile ? 16 : 26
  const padBottom = mobile ? 12 : 20
  const labelSide = mobile ? 64 : 176
  // 行距即标签行高：d3 只按金额分配节点高度， tiny 节点会压到 0.1px，
  // 若 padding 太小标签必然叠在一起。让 nodeSpacing 直接承担一行文字的高度。
  const rowGap = mobile ? 16 : 18
  const labelRow = rowGap
  const targetContent = mobile ? 150 : 180
  const columnAmount = (layer: CashSankeyNode['layer']) =>
    nodes.filter((node) => node.layer === layer).reduce((sum, node) => sum + node.amount, 0)
  const scale = targetContent / Math.max(columnAmount(0), columnAmount(1), columnAmount(2), 1)
  const columnHeight = Math.max(
    ...([0, 1, 2] as const).map((layer) => {
      const list = nodes.filter((node) => node.layer === layer)
      const rows = list.reduce((sum, node) => sum + Math.max(node.amount * scale, labelRow), 0)
      return rows + Math.max(0, list.length - 1) * rowGap
    }),
    1,
  )
  return {
    width,
    height: Math.round(padTop + columnHeight + padBottom),
    margin: { top: padTop, right: labelSide, bottom: padBottom, left: labelSide },
    nodeThickness: mobile ? 12 : 18,
    nodeSpacing: rowGap,
    labelPadding: mobile ? 8 : 10,
  }
}

/**
 * 移动端按活动独立聚合：每个活动保留前 perActivityTop 个组，超出的并成带活动色的
 * 「其他」。聚合基准从细图 data 汇总，与 expanded 无关：展开只在 keep 组内原位
 * 展开，不会让其他节点重排，也不会重算「其他」的成员、金额与名称。PC 不聚合。
 */
function aggregateByActivityForMobile(
  projected: CashSankey,
  data: CashSankey,
  perActivityTop: number,
): { nodes: CashSankeyNode[]; links: CashSankeyLink[] } {
  let nodes = projected.nodes
  let links = projected.links
  if (perActivityTop <= 0) return { nodes, links }

  type Activity = CashSankeyLink['activity']
  const activityRank = (activity: Activity): number =>
    activity === 'operating' ? 0 : activity === 'investing' ? 1 : activity === 'financing' ? 2 : 3
  const merged: CashSankeyNode[] = []
  const redirect = new Map<string, string>()
  for (const layer of [0, 2] as const) {
    const prefix = layer === 0 ? 'in' : 'out'
    // unit = 一个分组（groupId）；组内活动不统一则退 null。从细图 data 汇总。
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
    // 按活动分桶，桶内按金额排序；每桶保留 top N，超出的合并为该活动的「其他」。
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
    // 每个活动一个「其他」：带该活动色，与汇入 ribbon 同色；不可点击、沉底。
    for (const item of hidden) {
      merged.push({
        id: `${prefix}:merged:${item.activity ?? 'neutral'}`,
        name: `其他 (${item.count})`,
        layer,
        tone: layer === 0 ? 'income' : 'expense',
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
  merged.push(...projected.nodes.filter((node) => node.layer === 1)) // 账户层全留
  links = projected.links.map((link) => ({
    ...link,
    sourceId: redirect.get(link.sourceId) ?? link.sourceId,
    targetId: redirect.get(link.targetId) ?? link.targetId,
  }))
  nodes = merged
  return { nodes, links }
}

export function CashSankeyChart({
  data,
  device,
  animate = true,
}: {
  data: CashSankey
  device: DeviceMode
  /** 节点 / 条带保留 Nivo spring；标签固定终态坐标，避免展开时新节点从原点飞入。 */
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
  const aggregated = useMemo(
    () => aggregateByActivityForMobile(projected, data, device === 'mobile' ? 3 : 0),
    [projected, data, device],
  )
  // 同列转账与后端守恒无关，只影响绘制；d3 按拓扑分层无法表达同层连接。
  const drawLinks = useMemo(
    () => aggregated.links.filter((link) => link.kind !== 'transfer'),
    [aggregated],
  )
  const metrics = useMemo(
    () => sankeyMetrics(device, measuredWidth, aggregated.nodes),
    [device, measuredWidth, aggregated],
  )

  const nivoData = useMemo(() => {
    // Nivo 的 spring 只插值「同 key」的组件：组展开成成员时 id 全换，节点与条带
    // 实例被销毁重建，自然没有过渡。让每组展开后的首位成员在**渲染层**沿用组的
    // id 作为动画 key（业务投影 id 不动，anchorId 保留真实 id 供测试 / 无障碍），
    // 组条带就平滑长成第一条成员条带，其余成员原位出现；收起时反向插值。
    const representative = new Map<string, CashSankeyNode>()
    for (const node of aggregated.nodes) {
      if (!node.expandable || node.isGroup || !node.groupId) continue
      const current = representative.get(node.groupId)
      if (!current || (node.memberIndex ?? 0) < (current.memberIndex ?? 0)) {
        representative.set(node.groupId, node)
      }
    }
    const nivoId = new Map<string, string>()
    for (const node of aggregated.nodes) {
      const rep = node.groupId ? representative.get(node.groupId) : undefined
      nivoId.set(node.id, rep === node ? node.groupId! : node.id)
    }
    const idOf = (id: string) => nivoId.get(id) ?? id
    return {
      nodes: aggregated.nodes.map<NivoNode>((node) => ({
        ...node,
        id: idOf(node.id),
        anchorId: node.id,
      })),
      links: drawLinks.map<NivoLink>((link) => {
        const color = sankeyLinkColor(link.activity, link.kind)
        return {
          source: idOf(link.sourceId),
          target: idOf(link.targetId),
          value: link.amount,
          kind: link.kind,
          startColor: color,
          endColor: color,
        }
      }),
    }
  }, [aggregated, drawLinks])

  /** 节点语义色：账户列 palette 石墨灰，其余按活动 / 收支 tone。 */
  const nodeColorOf = (node: NivoNode): string =>
    node.layer === 1
      ? SANKEY_ACCOUNT_NODE_COLOR
      : toneColor(node.activity ?? (node.layer === 0 ? 'income' : 'expense'))

  // d3 的 align 函数返回层号（0..列数-1）；按业务 layer 强制三列。
  // 业务层可能整层为空（如只有账户间转账的账本没有收入 / 支出分类），而 d3 的
  // 列数组不允许空洞（空层会让布局崩溃），因此把实际出现的层压缩成连续列。
  const layerAlign = useMemo<SankeyAlignFunction>(() => {
    const present = [...new Set(aggregated.nodes.map((node) => node.layer))].sort((a, b) => a - b)
    const indexOf = new Map<number, number>(present.map((layer, index) => [layer, index]))
    return ((node: { layer?: number }) => indexOf.get(node.layer ?? 0) ?? 0) as SankeyAlignFunction
  }, [aggregated])

  // 可展开节点的标签承载展开 / 收起：SVG text 上补 button 语义与键盘操作，
  // data-node-id 同时是测试与辅助技术定位节点的锚点。
  //
  // 节点与条带保留 Nivo 的 spring 动画，但标签不走 Nivo 的 transform 插值：
  // 展开时新成员是从零插入的节点，Nivo 会让它们的标签从原点飞入；而未变动节点
  // 的 id / 坐标本来就没变（已逐帧核对），飞入完全来自这段多余插值。这里直接用
  // 布局终态的 x0/x1/y0/y1 定位标签，新标签原位出现，老标签纹丝不动。
  const labelComponent = useMemo<SankeyLabelComponent<NivoNode, NivoLink>>(() => {
    const Label = ({ node, ...attrs }: ComponentProps<SankeyLabelComponent<NivoNode, NivoLink>>) => {
      const datum = node as SankeyNodeDatum<NivoNode, NivoLink> & NivoNode
      const canToggle = datum.expandable === true && Boolean(datum.groupId)
      // 右列判定用布局位置而非业务 layer：空层被 d3 压缩后 layer 可能只剩 0/1，
      // 但最右一列仍应朝右出标签（与 Nivo outside 的半宽判定一致）。
      const innerWidth = metrics.width - metrics.margin.left - metrics.margin.right
      const onRight = datum.x0 >= innerWidth / 2
      const shared = {
        ...attrs,
        'data-node-id': datum.anchorId ?? datum.id,
        x: onRight ? datum.x1 + metrics.labelPadding : datum.x0 - metrics.labelPadding,
        y: (datum.y0 + datum.y1) / 2,
        textAnchor: (onRight ? 'start' : 'end') as 'start' | 'end',
      }
      delete (shared as Record<string, unknown>).transform
      if (!canToggle) {
        return <Text {...shared} />
      }
      const isOpen = datum.isGroup !== true
      const toggle = () => toggleGroup(datum.groupId!)
      return (
        <Text
          {...shared}
          role="button"
          tabIndex={0}
          aria-expanded={isOpen}
          aria-label={`${isOpen ? '收起' : '展开'}${datum.groupName ?? datum.name}`}
          style={{ ...attrs.style, pointerEvents: 'auto', cursor: 'pointer' }}
          onClick={(event: MouseEvent<SVGTextElement>) => {
            event.stopPropagation()
            toggle()
          }}
          onKeyDown={(event: KeyboardEvent<SVGTextElement>) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              toggle()
            }
          }}
        />
      )
    }
    return Label
  }, [metrics])

  // 节点竖条点击同样可展开 / 收起；链接点击不做任何事（下钻走构成环与流水页）。
  const handleClick = useMemo<SankeyMouseHandler<NivoNode, NivoLink>>(
    () =>
      (data) => {
        if ('source' in data) return
        const node = data as SankeyNodeDatum<NivoNode, NivoLink> & NivoNode
        if (node.expandable === true && node.groupId) toggleGroup(node.groupId)
      },
    [],
  )

  const nodeTooltip = ({ node }: { node: SankeyNodeDatum<NivoNode, NivoLink> }) => {
    const datum = node as SankeyNodeDatum<NivoNode, NivoLink> & NivoNode
    const account = datum.account
    return (
      <ChartTooltip>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <TooltipSwatch color={nodeColorOf(datum)} />
          <strong>{datum.name}</strong>
        </div>
        <div style={{ marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{currency(datum.amount)}</div>
        {account && (
          <div style={{ marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
            期初 {currency(account.opening)} → 期末 {currency(account.closing)}
          </div>
        )}
        {account && (account.transferIn > 0 || account.transferOut > 0) && (
          <div style={{ marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>
            转入 {currency(account.transferIn)} · 转出 {currency(account.transferOut)}
          </div>
        )}
      </ChartTooltip>
    )
  }

  const linkTooltip = ({ link }: { link: SankeyLinkDatum<NivoNode, NivoLink> }) => (
    <ChartTooltip>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <TooltipSwatch color={link.startColor} />
        <strong>{link.source.name}</strong>
        <span style={{ margin: '0 4px' }}>→</span>
        <strong>{link.target.name}</strong>
      </div>
      <div style={{ marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{currency(link.value)}</div>
    </ChartTooltip>
  )

  // d3-sankey 不接受空节点数组（columns 长度 NaN → RangeError），
  // 上游模型若漏判，这里也必须停在局部失败态，不能让整页进 ErrorBoundary。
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
      <Sankey<NivoNode, NivoLink>
        data={nivoData}
        width={metrics.width}
        height={metrics.height}
        theme={nivoChartTheme}
        margin={metrics.margin}
        align={layerAlign}
        sort="input"
        colors={(node) => nodeColorOf(node as NivoNode)}
        nodeThickness={metrics.nodeThickness}
        nodeSpacing={metrics.nodeSpacing}
        nodeInnerPadding={0}
        nodeBorderWidth={0}
        nodeBorderRadius={3}
        nodeOpacity={1}
        nodeHoverOpacity={1}
        nodeHoverOthersOpacity={0.35}
        linkOpacity={0.42}
        linkHoverOpacity={0.85}
        linkHoverOthersOpacity={0.2}
        enableLinkGradient
        enableLabels
        label={(node) => (node as NivoNode).name}
        labelPosition="outside"
        labelPadding={metrics.labelPadding}
        labelTextColor="var(--mb-color-text-primary)"
        labelComponent={labelComponent}
        isInteractive
        onClick={handleClick}
        nodeTooltip={nodeTooltip}
        linkTooltip={linkTooltip}
        animate={animate}
        motionConfig="gentle"
        role="img"
        ariaLabel={sankeyAria}
      />
      <div className="mb-rp-sankey-legend" aria-label="现金流活动图例">
        <span className="mb-rp-sankey-legend-item" data-activity="operating">经营</span>
        <span className="mb-rp-sankey-legend-item" data-activity="investing">投资</span>
        <span className="mb-rp-sankey-legend-item" data-activity="financing">筹资</span>
        <span className="mb-rp-sankey-legend-item" data-activity="neutral">其他</span>
      </div>
    </div>
  )
}
