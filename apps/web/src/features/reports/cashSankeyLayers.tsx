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
import { useCallback, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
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
}

export interface SankeyLinkView extends ResolvedLinkGeometry {
  startColor: string
  endColor: string
  sourceName: string
  targetName: string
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

/**
 * 复刻 Nivo 0.99 sankeyLinkHorizontal：monotoneX 闭合带，contract 固定为 0。
 * 渐变 id 用稳定逻辑 link id 派生，但不能含 % 转义：CSS 的 url(#...) 会解码
 * 百分号，导致引用与 DOM id 不匹配（条带整片不可见）。
 */
function gradientId(linkId: string): string {
  return `mb-link-${linkId.replace(/[^a-zA-Z0-9_-]/g, '_')}`
}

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

interface LabelViewProps {
  node: SankeyNodeView
  x: AnimatedCoord
  y: AnimatedCoord
  textAnchor: 'start' | 'end'
  onToggle: (groupId: string) => void
}

/** 单个标签：与节点共用 spring 派生出的 x/y，因此跟随节点动画。 */
function LabelView({ node, x, y, textAnchor, onToggle }: LabelViewProps) {
  const shared = {
    'data-node-id': node.id,
    x,
    y,
    textAnchor,
    dominantBaseline: 'central' as const,
    style: labelStyle,
  }
  if (!node.expandable || !node.groupId) {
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
  onEnter: (node: SankeyNodeView, event: MouseEvent<SVGRectElement>) => void
  onMove: (node: SankeyNodeView, event: MouseEvent<SVGRectElement>) => void
  onLeave: () => void
}

function useNodeHandlers(
  onToggle: (groupId: string) => void,
  onCurrentChange: (id: string | null) => void,
  renderNodeTooltip: (node: SankeyNodeView) => ReactNode,
): NodeHandlers {
  const { showTooltipFromEvent, hideTooltip } = useTooltip()
  const onEnter = useCallback(
    (node: SankeyNodeView, event: MouseEvent<SVGRectElement>) => {
      onCurrentChange(node.id)
      showTooltipFromEvent(<>{renderNodeTooltip(node)}</>, event, 'left')
    },
    [onCurrentChange, renderNodeTooltip, showTooltipFromEvent],
  )
  const onMove = useCallback(
    (node: SankeyNodeView, event: MouseEvent<SVGRectElement>) => {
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
              onMouseEnter={(event) => handlers.onEnter(node, event)}
              onMouseMove={(event) => handlers.onMove(node, event)}
              onMouseLeave={handlers.onLeave}
              onClick={() => {
                if (node.expandable && node.groupId) handlers.onToggle(node.groupId)
              }}
            />
            <LabelView
              node={node}
              x={onRight ? node.x1 + labelPadding : node.x0 - labelPadding}
              y={(node.y0 + node.y1) / 2}
              textAnchor={onRight ? 'start' : 'end'}
              onToggle={handlers.onToggle}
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
  const opacity = style.opacity.to((value) =>
    Math.min(1, Math.max(0, value)) * (!active || highlighted ? NODE_OPACITY : NODE_OTHERS_OPACITY),
  )
  const labelX = to(
    [style.x0, style.width],
    (x, width) => (onRight ? x + width + labelPadding : x - labelPadding),
  )
  const labelY = to([style.y0, style.height], (y, height) => y + height / 2)
  return (
    <g>
      <animated.rect
        x={style.x0}
        y={style.y0}
        width={style.width}
        height={style.height}
        rx={3}
        ry={3}
        fill={node.color}
        fillOpacity={opacity}
        strokeWidth={0}
        strokeOpacity={opacity}
        onMouseEnter={(event) => onEnter(node, event)}
        onMouseMove={(event) => onMove(node, event)}
        onMouseLeave={onLeave}
        onClick={() => {
          if (node.expandable && node.groupId) onToggle(node.groupId)
        }}
      />
      <LabelView
        node={node}
        x={labelX}
        y={labelY}
        textAnchor={onRight ? 'start' : 'end'}
        onToggle={onToggle}
      />
    </g>
  )
}

function AnimatedNodes(props: NodeRenderProps) {
  const { config } = useMotionConfig()
  const handlers = useNodeHandlers(props.onToggle, props.onCurrentChange, props.renderNodeTooltip)
  const transitions = useTransition(props.nodes, {
    keys: (node) => node.id,
    from: (node) => ({
      x0: node.x0,
      y0: node.y0,
      width: Math.max(0, node.x1 - node.x0),
      height: Math.max(0, node.y1 - node.y0),
      opacity: 0,
    }),
    enter: { opacity: 1 },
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
      {transitions((style: SpringValues<NodeSpring>, node, _key, phase) => {
        if (String(phase) === 'leave') return null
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

interface LinkDefsProps {
  links: readonly SankeyLinkView[]
}

function LinkDefs({ links }: LinkDefsProps) {
  return (
    <defs>
      {links.map((link) => (
        <linearGradient
          key={link.id}
          id={gradientId(link.id)}
          x1="0%"
          x2="100%"
          y1="0%"
          y2="0%"
          spreadMethod="pad"
        >
          <stop offset="0%" stopColor={link.startColor} />
          <stop offset="100%" stopColor={link.endColor} />
        </linearGradient>
      ))}
    </defs>
  )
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
      <LinkDefs links={links} />
      {links.map((link) => {
        const source = nodeById.get(link.sourceId)
        const target = nodeById.get(link.targetId)
        if (!source || !target) return null
        const opacity = !active || highlightedLinks.has(link.id)
          ? LINK_OPACITY
          : highlightedLinks.has(link.id)
            ? LINK_HOVER_OPACITY
            : LINK_OTHERS_OPACITY
        return (
          <path
            key={link.id}
            d={sankeyLinkPath(link, source.x1, target.x0)}
            fill={`url("#${gradientId(link.id)}")`}
            fillOpacity={opacity}
            onMouseEnter={(event) => handlers.onEnter(link, event)}
            onMouseMove={(event) => handlers.onMove(link, event)}
            onMouseLeave={handlers.onLeave}
            style={{ mixBlendMode: 'multiply' }}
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
  const geometry = useSpring({
    pos0: link.pos0,
    pos1: link.pos1,
    thickness: link.thickness,
    sourceX1,
    targetX0,
    config,
  })
  const path = to(
    [geometry.pos0, geometry.pos1, geometry.thickness, geometry.sourceX1, geometry.targetX0],
    (p0, p1, t, x1, x0) => sankeyLinkPath({ pos0: p0, pos1: p1, thickness: t }, x1, x0),
  )
  const opacity = style.opacity.to((value) =>
    Math.min(1, Math.max(0, value)) * (!active ? LINK_OPACITY : highlighted ? LINK_HOVER_OPACITY : LINK_OTHERS_OPACITY),
  )
  return (
    <animated.path
      d={path}
      fill={`url("#${gradientId(link.id)}")`}
      fillOpacity={opacity}
      onMouseEnter={(event) => onEnter(link, event)}
      onMouseMove={(event) => onMove(link, event)}
      onMouseLeave={onLeave}
      style={{ mixBlendMode: 'multiply' }}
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
      <LinkDefs links={props.links} />
      {transitions((style: SpringValues<{ opacity: number }>, link, _key, phase) => {
        if (String(phase) === 'leave') return null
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
