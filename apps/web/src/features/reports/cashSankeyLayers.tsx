/**
 * 现金流桑基的轻量 SVG 绘制层。
 *
 * 几何来自冻结布局；动画复用 react-spring，对节点/条带的几何数值插值。
 * 节点、条带、标签共用同一套 spring 节奏：标签坐标由节点 spring 派生，
 * 因此动画时同步跟随；key 用真实 node id 与稳定逻辑 link id，不用数组下标。
 *
 * animate=false 走纯静态分支：既服务 reduced-motion，也让测试环境（不跑帧）
 * 拿到确定的 DOM；animate=true 才进入 spring 分支。
 */
import { useCallback, useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import {
  animated,
  to,
  useSpring,
  useTransition,
  type Interpolation,
  type SpringValue,
  type SpringValues,
} from '@react-spring/web'
import { useMotionConfig } from '@nivo/core'
import { line, curveMonotoneX } from 'd3-shape'
import { useTooltip } from '@nivo/tooltip'
import type { TextStyle } from '@nivo/theming'
import { nivoChartTheme } from '@/styles/theme/nivoTheme'
import type {
  ResolvedLinkGeometry,
  ResolvedNodeGeometry,
} from './cashSankeyGeometry'
import type { CashSankeyAccount } from './cashSankeyModel'

export interface SankeyNodeView extends ResolvedNodeGeometry {
  name: string
  amount: number
  color: string
  expandable: boolean
  isGroup: boolean
  groupId?: string
  groupName?: string
  account?: CashSankeyAccount
  /** 现金流活动，仅用于「其他」tooltip 标注来源分组；渲染色仍走 color。 */
  activity?: string | null
  /** 「其他+活动」的聚合成员摘要，仅用于 tooltip 追溯。 */
  mergedMembers?: readonly { id: string; name: string; amount: number }[]
}

export interface SankeyLinkView extends ResolvedLinkGeometry {
  /** 条带色：活动 / transfer 语义色，直接填色（两端同源，渐变无意义）。 */
  color: string
  sourceName: string
  targetName: string
  /** 来自移动端「其他」聚合时，被合并的原分类名，用于 tooltip 溯源。 */
  mergedFromName?: string
}

interface LayerCommon {
  renderNodeTooltip: (node: SankeyNodeView) => ReactNode
  renderLinkTooltip: (link: SankeyLinkView) => ReactNode
}

const NODE_OPACITY = 1
const NODE_OTHERS_OPACITY = 0.35
const LINK_OPACITY = 0.42
const LINK_HOVER_OPACITY = 0.85
const LINK_OTHERS_OPACITY = 0.2

/** 与 Nivo 原生 label 一致：主题 label 样式 + 固定文字色。 */
const labelStyle: TextStyle = {
  ...(nivoChartTheme.text as TextStyle),
  ...(nivoChartTheme.labels?.text as TextStyle | undefined),
  fill: 'var(--mb-color-text-primary)',
  outlineColor: '',
  outlineWidth: 0,
  outlineOpacity: 0,
}

/** 复刻 Nivo 0.99 sankeyLinkHorizontal：monotoneX 闭合带，contract 固定为 0。 */
function sankeyLinkPath(
  geometry: { pos0: number; pos1: number; thickness: number },
  sourceX1: number,
  targetX0: number,
): string {
  const half = Math.max(1, geometry.thickness) / 2
  const pad = (targetX0 - sourceX1) * 0.12
  const points: [number, number][] = [
    [sourceX1, geometry.pos0 - half],
    [sourceX1 + pad, geometry.pos0 - half],
    [targetX0 - pad, geometry.pos1 - half],
    [targetX0, geometry.pos1 - half],
    [targetX0, geometry.pos1 + half],
    [targetX0 - pad, geometry.pos1 + half],
    [sourceX1 + pad, geometry.pos0 + half],
    [sourceX1, geometry.pos0 + half],
    [sourceX1, geometry.pos0 - half],
  ]
  return line<[number, number]>().curve(curveMonotoneX)(points) + 'Z'
}

interface NodeSpring {
  x0: number
  y0: number
  width: number
  height: number
  opacity: number
}

type AnimatedCoord = number | SpringValue<number> | Interpolation<number>

/** 节点是否可点击展开/收起：标签的 role/aria/手型与方块共用同一口径，避免漂移。 */
function canToggleNode(node: SankeyNodeView): boolean {
  return Boolean(node.expandable && node.groupId)
}

interface LabelViewProps {
  node: SankeyNodeView
  x: AnimatedCoord
  y: AnimatedCoord
  textAnchor: 'start' | 'end'
  onToggle: (groupId: string) => void
  onEnter: (node: SankeyNodeView, event: MouseEvent<SVGElement>) => void
  onMove: (node: SankeyNodeView, event: MouseEvent<SVGElement>) => void
  onLeave: () => void
}

/** 单个标签：与节点共用 spring 派生出的 x/y，因此跟随节点动画。 */
function LabelView({ node, x, y, textAnchor, onToggle, onEnter, onMove, onLeave }: LabelViewProps) {
  const shared = {
    'data-node-id': node.id,
    x,
    y,
    textAnchor,
    dominantBaseline: 'central' as const,
    // 标签与方块同等待遇：hover 出 tooltip，键盘聚焦时 role/aria 语义保留。
    onMouseEnter: (event: MouseEvent<SVGTextElement>) => onEnter(node, event),
    onMouseMove: (event: MouseEvent<SVGTextElement>) => onMove(node, event),
    onMouseLeave: onLeave,
    style: { ...labelStyle, pointerEvents: 'auto' as const },
  }
  if (!canToggleNode(node)) {
    return <animated.text {...shared}>{node.name}</animated.text>
  }
  const toggle = () => onToggle(node.groupId!)
  const isOpen = !node.isGroup
  return (
    <animated.text
      {...shared}
      role="button"
      tabIndex={0}
      aria-expanded={isOpen}
      aria-label={`${isOpen ? '收起' : '展开'}${node.groupName ?? node.name}`}
      style={{ ...labelStyle, pointerEvents: 'auto', cursor: 'pointer' }}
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
    >
      {node.name}
    </animated.text>
  )
}

interface NodeHandlers {
  onToggle: (groupId: string) => void
  /** 事件类型放宽到 SVGElement：节点方块与标签文字共用同一套 tooltip handlers。 */
  onEnter: (node: SankeyNodeView, event: MouseEvent<SVGElement>) => void
  onMove: (node: SankeyNodeView, event: MouseEvent<SVGElement>) => void
  onLeave: () => void
}

function useNodeHandlers(
  onToggle: (groupId: string) => void,
  onCurrentChange: (id: string | null) => void,
  renderNodeTooltip: (node: SankeyNodeView) => ReactNode,
): NodeHandlers {
  const { showTooltipFromEvent, hideTooltip } = useTooltip()
  const onEnter = useCallback(
    (node: SankeyNodeView, event: MouseEvent<SVGElement>) => {
      onCurrentChange(node.id)
      showTooltipFromEvent(<>{renderNodeTooltip(node)}</>, event, 'left')
    },
    [onCurrentChange, renderNodeTooltip, showTooltipFromEvent],
  )
  const onMove = useCallback(
    (node: SankeyNodeView, event: MouseEvent<SVGElement>) => {
      showTooltipFromEvent(<>{renderNodeTooltip(node)}</>, event, 'left')
    },
    [renderNodeTooltip, showTooltipFromEvent],
  )
  const onLeave = useCallback(() => {
    onCurrentChange(null)
    hideTooltip()
  }, [onCurrentChange, hideTooltip])
  return { onToggle, onEnter, onMove, onLeave }
}

interface NodeRenderProps extends LayerCommon {
  nodes: readonly SankeyNodeView[]
  highlightedNodes: Set<string>
  active: boolean
  innerWidth: number
  labelPadding: number
  onToggle: (groupId: string) => void
  onCurrentChange: (id: string | null) => void
}

function StaticNodes({
  nodes,
  highlightedNodes,
  active,
  innerWidth,
  labelPadding,
  onToggle,
  onCurrentChange,
  renderNodeTooltip,
}: NodeRenderProps) {
  const handlers = useNodeHandlers(onToggle, onCurrentChange, renderNodeTooltip)
  return (
    <g>
      {nodes.map((node) => {
        const opacity = !active || highlightedNodes.has(node.id) ? NODE_OPACITY : NODE_OTHERS_OPACITY
        const onRight = node.x0 >= innerWidth / 2
        return (
          <g key={node.id}>
            <rect
              x={node.x0}
              y={node.y0}
              width={Math.max(0, node.x1 - node.x0)}
              height={Math.max(0, node.y1 - node.y0)}
              rx={3}
              ry={3}
              fill={node.color}
              fillOpacity={opacity}
              strokeWidth={0}
              strokeOpacity={opacity}
              style={{ cursor: canToggleNode(node) ? 'pointer' : 'default' }}
              onMouseEnter={(event) => handlers.onEnter(node, event)}
              onMouseMove={(event) => handlers.onMove(node, event)}
              onMouseLeave={handlers.onLeave}
              onClick={() => {
                if (canToggleNode(node)) handlers.onToggle(node.groupId!)
              }}
            />
            <LabelView
              node={node}
              x={onRight ? node.x1 + labelPadding : node.x0 - labelPadding}
              y={(node.y0 + node.y1) / 2}
              textAnchor={onRight ? 'start' : 'end'}
              onToggle={handlers.onToggle}
              onEnter={handlers.onEnter}
              onMove={handlers.onMove}
              onLeave={handlers.onLeave}
            />
          </g>
        )
      })}
    </g>
  )
}

interface AnimatedNodeItemProps extends NodeHandlers {
  style: SpringValues<NodeSpring>
  node: SankeyNodeView
  highlighted: boolean
  active: boolean
  onRight: boolean
  labelPadding: number
}

/** 独立组件承载节点 spring；标签 x/y 由同一 spring 派生，动画完全同步。 */
function AnimatedNodeItem({
  style,
  node,
  highlighted,
  active,
  onRight,
  labelPadding,
  onToggle,
  onEnter,
  onMove,
  onLeave,
}: AnimatedNodeItemProps) {
  const { config } = useMotionConfig()
  // hover 弱化目标值交给 spring 插值（Nivo 官方口径）：active 时当前节点保持
  // NODE_OPACITY、其余降到 NODE_OTHERS_OPACITY，目标变化由弹簧平滑过渡，
  // 不再随 highlighted/active 瞬时跳变。enter/leave 的淡入淡出仍由 transition
  // 的 style.opacity 控制，两者相乘互不干扰。
  const targetOpacity = !active || highlighted ? NODE_OPACITY : NODE_OTHERS_OPACITY
  const hover = useSpring({ opacity: targetOpacity, config })
  const opacity = to(
    [style.opacity, hover.opacity],
    (enter, hoverOpacity) =>
      Math.min(1, Math.max(0, enter)) * Math.min(1, Math.max(0, hoverOpacity)),
  )
  // gentle spring 会过冲：宽高收敛到小值时可能穿过 0 变负，SVG rect 拒绝负尺寸。
  const width = style.width.to((value) => Math.max(0, value))
  const height = style.height.to((value) => Math.max(0, value))
  const labelX = to(
    [style.x0, width],
    (x, w) => (onRight ? x + w + labelPadding : x - labelPadding),
  )
  const labelY = to([style.y0, height], (y, h) => y + h / 2)
  return (
    <g>
      <animated.rect
        x={style.x0}
        y={style.y0}
        width={width}
        height={height}
        rx={3}
        ry={3}
        fill={node.color}
        fillOpacity={opacity}
        strokeWidth={0}
        strokeOpacity={opacity}
        style={{ cursor: canToggleNode(node) ? 'pointer' : 'default' }}
        onMouseEnter={(event) => onEnter(node, event)}
        onMouseMove={(event) => onMove(node, event)}
        onMouseLeave={onLeave}
        onClick={() => {
          if (canToggleNode(node)) onToggle(node.groupId!)
        }}
      />
      <LabelView
        node={node}
        x={labelX}
        y={labelY}
        textAnchor={onRight ? 'start' : 'end'}
        onToggle={onToggle}
        onEnter={onEnter}
        onMove={onMove}
        onLeave={onLeave}
      />
    </g>
  )
}

/**
 * 组↔成员桥接：记住上一帧按 groupId 归拢的几何范围。
 * 展开时新成员从旧组节点的位置散开，收起时组节点从成员范围聚拢，
 * 比「原地淡入」更连贯。退出项不渲染，所以只需给进入项提供起点。
 */
function useGroupAnchors(nodes: readonly SankeyNodeView[]) {
  const anchors = useRef(new Map<string, { x0: number; y0: number; width: number; height: number }>())
  useEffect(() => {
    const next = new Map<string, { x0: number; y0: number; width: number; height: number }>()
    const groups = new Map<string, SankeyNodeView[]>()
    for (const node of nodes) {
      const key = node.groupId && !node.groupId.startsWith('self:') ? node.groupId : node.id
      const list = groups.get(key) ?? []
      list.push(node)
      groups.set(key, list)
    }
    for (const [key, list] of groups) {
      next.set(key, {
        x0: list[0]!.x0,
        y0: Math.min(...list.map((n) => n.y0)),
        width: Math.max(0, list[0]!.x1 - list[0]!.x0),
        height: Math.max(0, Math.max(...list.map((n) => n.y1)) - Math.min(...list.map((n) => n.y0))),
      })
    }
    anchors.current = next
  }, [nodes])
  return anchors
}

function AnimatedNodes(props: NodeRenderProps) {
  const { config } = useMotionConfig()
  const anchors = useGroupAnchors(props.nodes)
  const handlers = useNodeHandlers(props.onToggle, props.onCurrentChange, props.renderNodeTooltip)
  const transitions = useTransition(props.nodes, {
    keys: (node) => node.id,
    from: (node) => {
      const key = node.groupId && !node.groupId.startsWith('self:') ? node.groupId : node.id
      const anchor = anchors.current.get(key)
      const targetHeight = Math.max(0, node.y1 - node.y0)
      return {
        x0: anchor?.x0 ?? node.x0,
        y0: anchor?.y0 ?? node.y0,
        width: anchor?.width ?? Math.max(0, node.x1 - node.x0),
        // 桥接起点限制在终态的 1.15 倍内：成员范围总高含间隙，直接用作组节点
        // 起点会让 gentle spring 过冲出明显高度抖动。
        height: Math.min(anchor?.height ?? targetHeight, targetHeight * 1.15),
        opacity: 0,
      }
    },
    // enter 必须给出几何终态：from 提供了散开起点，若这里只写 opacity，
    // 新成员会永远停在 from 的组位置，不会展开到自己的目标区间。
    enter: (node) => ({
      x0: node.x0,
      y0: node.y0,
      width: Math.max(0, node.x1 - node.x0),
      height: Math.max(0, node.y1 - node.y0),
      opacity: 1,
    }),
    update: (node) => ({
      x0: node.x0,
      y0: node.y0,
      width: Math.max(0, node.x1 - node.x0),
      height: Math.max(0, node.y1 - node.y0),
      opacity: 1,
    }),
    leave: { opacity: 0 },
    config,
  })
  return (
    <g>
      {transitions((style: SpringValues<NodeSpring>, node, transition) => {
        if (transition.phase === 'leave') return null
        return (
          <AnimatedNodeItem
            key={node.id}
            style={style}
            node={node}
            highlighted={props.highlightedNodes.has(node.id)}
            active={props.active}
            onRight={node.x0 >= props.innerWidth / 2}
            labelPadding={props.labelPadding}
            onToggle={handlers.onToggle}
            onEnter={handlers.onEnter}
            onMove={handlers.onMove}
            onLeave={handlers.onLeave}
          />
        )
      })}
    </g>
  )
}

export type NodeLayerProps = NodeRenderProps

export function NodeLayer(props: NodeLayerProps) {
  const { animate } = useMotionConfig()
  return animate ? <AnimatedNodes {...props} /> : <StaticNodes {...props} />
}

interface LinkHandlers {
  onEnter: (link: SankeyLinkView, event: MouseEvent<SVGPathElement>) => void
  onMove: (link: SankeyLinkView, event: MouseEvent<SVGPathElement>) => void
  onLeave: () => void
}

function useLinkHandlers(
  onCurrentChange: (id: string | null) => void,
  renderLinkTooltip: (link: SankeyLinkView) => ReactNode,
): LinkHandlers {
  const { showTooltipFromEvent, hideTooltip } = useTooltip()
  const onEnter = useCallback(
    (link: SankeyLinkView, event: MouseEvent<SVGPathElement>) => {
      onCurrentChange(link.id)
      showTooltipFromEvent(<>{renderLinkTooltip(link)}</>, event, 'left')
    },
    [onCurrentChange, renderLinkTooltip, showTooltipFromEvent],
  )
  const onMove = useCallback(
    (link: SankeyLinkView, event: MouseEvent<SVGPathElement>) => {
      showTooltipFromEvent(<>{renderLinkTooltip(link)}</>, event, 'left')
    },
    [renderLinkTooltip, showTooltipFromEvent],
  )
  const onLeave = useCallback(() => {
    onCurrentChange(null)
    hideTooltip()
  }, [onCurrentChange, hideTooltip])
  return { onEnter, onMove, onLeave }
}

interface LinkRenderProps extends LayerCommon {
  links: readonly SankeyLinkView[]
  nodeById: ReadonlyMap<string, SankeyNodeView>
  highlightedLinks: Set<string>
  active: boolean
  onCurrentChange: (id: string | null) => void
}

function StaticLinks({
  links,
  nodeById,
  highlightedLinks,
  active,
  onCurrentChange,
  renderLinkTooltip,
}: LinkRenderProps) {
  const handlers = useLinkHandlers(onCurrentChange, renderLinkTooltip)
  return (
    <g>
      {links.map((link) => {
        const source = nodeById.get(link.sourceId)
        const target = nodeById.get(link.targetId)
        if (!source || !target) return null
        const opacity = !active
          ? LINK_OPACITY
          : highlightedLinks.has(link.id)
            ? LINK_HOVER_OPACITY
            : LINK_OTHERS_OPACITY
        return (
          <path
            key={link.id}
            d={sankeyLinkPath(link, source.x1, target.x0)}
            fill={link.color}
            fillOpacity={opacity}
            onMouseEnter={(event) => handlers.onEnter(link, event)}
            onMouseMove={(event) => handlers.onMove(link, event)}
            onMouseLeave={handlers.onLeave}
          />
        )
      })}
    </g>
  )
}

interface AnimatedLinkItemProps extends LinkHandlers {
  style: SpringValues<{ opacity: number }>
  link: SankeyLinkView
  sourceX1: number
  targetX0: number
  highlighted: boolean
  active: boolean
}

/**
 * 独立组件承载条带 spring。
 *
 * 不用 Nivo 的 useAnimatedPath：它对整条 path 字符串做 d3 interpolateString，
 * 要求前后数字个数一致；展开/切换时条带端点结构变化会让数字错位配对，产生
 * 退化路径（起点=终点），表现为条带与节点不对齐。改为对 pos0/pos1/thickness
 * 数值插值，再用 to() 生成路径，端点始终贴合节点几何。
 */
function AnimatedLinkItem({
  style,
  link,
  sourceX1,
  targetX0,
  highlighted,
  active,
  onEnter,
  onMove,
  onLeave,
}: AnimatedLinkItemProps) {
  const { config } = useMotionConfig()
  // hover 弱化目标值并入几何 spring：与节点同节奏平滑过渡，不再瞬时跳变。
  // active 时当前条带升到 LINK_HOVER_OPACITY、其余降到 LINK_OTHERS_OPACITY。
  const targetOpacity = !active
    ? LINK_OPACITY
    : highlighted
      ? LINK_HOVER_OPACITY
      : LINK_OTHERS_OPACITY
  const geometry = useSpring({
    pos0: link.pos0,
    pos1: link.pos1,
    thickness: link.thickness,
    sourceX1,
    targetX0,
    opacity: targetOpacity,
    config,
  })
  const path = to(
    [geometry.pos0, geometry.pos1, geometry.thickness, geometry.sourceX1, geometry.targetX0],
    (p0, p1, t, x1, x0) => sankeyLinkPath({ pos0: p0, pos1: p1, thickness: t }, x1, x0),
  )
  // transition 的 style.opacity 负责 enter/leave 淡入淡出，geometry.opacity 负责 hover 弱化。
  const opacity = to(
    [style.opacity, geometry.opacity],
    (enter, hoverOpacity) =>
      Math.min(1, Math.max(0, enter)) * Math.min(1, Math.max(0, hoverOpacity)),
  )
  return (
    <animated.path
      d={path}
      fill={link.color}
      fillOpacity={opacity}
      onMouseEnter={(event) => onEnter(link, event)}
      onMouseMove={(event) => onMove(link, event)}
      onMouseLeave={onLeave}
    />
  )
}

function AnimatedLinks(props: LinkRenderProps) {
  const { config } = useMotionConfig()
  const handlers = useLinkHandlers(props.onCurrentChange, props.renderLinkTooltip)
  const transitions = useTransition(props.links, {
    keys: (link) => link.id,
    from: { opacity: 0 },
    enter: { opacity: 1 },
    update: { opacity: 1 },
    leave: { opacity: 0 },
    config,
  })
  return (
    <g>
      {transitions((style: SpringValues<{ opacity: number }>, link, transition) => {
        if (transition.phase === 'leave') return null
        const source = props.nodeById.get(link.sourceId)
        const target = props.nodeById.get(link.targetId)
        if (!source || !target) return null
        return (
          <AnimatedLinkItem
            key={link.id}
            style={style}
            link={link}
            sourceX1={source.x1}
            targetX0={target.x0}
            highlighted={props.highlightedLinks.has(link.id)}
            active={props.active}
            onEnter={handlers.onEnter}
            onMove={handlers.onMove}
            onLeave={handlers.onLeave}
          />
        )
      })}
    </g>
  )
}

export type LinkLayerProps = LinkRenderProps

export function LinkLayer(props: LinkLayerProps) {
  const { animate } = useMotionConfig()
  return animate ? <AnimatedLinks {...props} /> : <StaticLinks {...props} />
}
