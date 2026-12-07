/**
 * 现金流桑基布局层（纯函数，不依赖 Nivo / React）。
 *
 * 沿用 9d976e「切换 Nivo 之前」的布局：固定三列 x，节点竖条高度由挂在它上面的
 * ribbon 堆叠算出，条带按「外列端点」纵向顺序铺设。这样：
 * - 标签行高与节点条高分离，展开成员按整列重排、图变高，不会挤在原组的窄区间里；
 * - 条带顺序跟随外列节点顺序，不会交叉；
 * - 节点高度 = 自身 ribbon 堆叠高度，端点严格落在节点内，不会悬空。
 *
 * 布局每次基于当前投影重算；x 恒由三列常量给出，不参与任何布局竞争。
 * 几何层不重复业务投影规则：可见集合由 projectCashSankey / 移动端聚合决定。
 */
import type { CashSankey, CashSankeyLink, CashSankeyNode } from './cashSankeyModel'

export interface SankeyLayoutOptions {
  width: number
  nodeWidth: number
  leftX: number
  midX: number
  rightX: number
  padTop: number
  padBottom: number
  rowGap: number
  /** ribbon 之间以及节点条的最小可视高度。 */
  minBandHeight: number
  /** ribbon 堆叠内部的细缝。 */
  bandGap: number
  /** 分类列两行文字所需最小行高。 */
  labelRow: number
  /** 账户列最小行高（桌面端另有余额读数）。 */
  accountRowMin: number
  accountTop: number
  accountBottom: number
  targetContent: number
}

export interface ResolvedNodeGeometry {
  id: string
  x0: number
  x1: number
  y0: number
  y1: number
  value: number
}

export interface ResolvedLinkGeometry {
  id: string
  sourceId: string
  targetId: string
  /** 源端点中心 y。 */
  pos0: number
  /** 目标端点中心 y。 */
  pos1: number
  thickness: number
  value: number
}

export interface ResolvedFrame {
  nodes: ResolvedNodeGeometry[]
  links: ResolvedLinkGeometry[]
  height: number
}

/** 节点在列内的几何：条高 h、行高 row、条在行内的偏移 top。 */
interface Metric {
  h: number
  row: number
  top: number
}

interface Placed {
  node: CashSankeyNode
  x: number
  y: number
  h: number
}

interface LaidLink {
  link: CashSankeyLink
  y1: number
  y2: number
  height: number
}

/** 稳定视图排序：活动主序 → 账户/分类 → 金额降序 → id，与 rank/memberIndex 同源。 */
function byStableOrder(left: CashSankeyNode, right: CashSankeyNode): number {
  if ((left.rank ?? 0) !== (right.rank ?? 0)) return (left.rank ?? 0) - (right.rank ?? 0)
  if ((left.memberIndex ?? 0) !== (right.memberIndex ?? 0)) {
    return (left.memberIndex ?? 0) - (right.memberIndex ?? 0)
  }
  return right.amount - left.amount || left.id.localeCompare(right.id)
}

/**
 * 计算当前投影帧的布局。
 *
 * 与旧实现一致：节点高度由 ribbon 堆叠反推，列高由各列行高求和取最大，
 * 图随展开变高而不是压缩成员。条带按外列端点排序，避免交叉。
 */
export function computeSankeyLayout(view: CashSankey, options: SankeyLayoutOptions): ResolvedFrame {
  if (view.status !== 'ready') {
    return { nodes: [], links: [], height: options.padTop + options.padBottom }
  }
  const nodes = view.nodes
  const links = view.links.filter((link) => link.amount > 0 && link.kind !== 'transfer')
  const income = nodes.filter((node) => node.layer === 0).sort(byStableOrder)
  const accounts = nodes.filter((node) => node.layer === 1).sort(byStableOrder)
  const expense = nodes.filter((node) => node.layer === 2).sort(byStableOrder)
  if (income.length === 0 && accounts.length === 0 && expense.length === 0) {
    return { nodes: [], links: [], height: options.padTop + options.padBottom }
  }

  const maxColumnAmount = Math.max(
    income.reduce((sum, node) => sum + node.amount, 0),
    expense.reduce((sum, node) => sum + node.amount, 0),
    accounts.reduce((sum, node) => sum + node.amount, 0),
    1,
  )
  const scale = options.targetContent / maxColumnAmount
  const bandHeightOf = (link: CashSankeyLink): number =>
    Math.max(options.minBandHeight, link.amount * scale)

  // 一次建索引，避免 stackHeightOf 对每个节点线性扫全部 link（O(N·L)）。
  const bySource = new Map<string, CashSankeyLink[]>()
  const byTarget = new Map<string, CashSankeyLink[]>()
  for (const link of links) {
    const out = bySource.get(link.sourceId) ?? []
    out.push(link)
    bySource.set(link.sourceId, out)
    const into = byTarget.get(link.targetId) ?? []
    into.push(link)
    byTarget.set(link.targetId, into)
  }

  const stackHeightOf = (node: CashSankeyNode, direction: 'in' | 'out'): number => {
    const attached = direction === 'in'
      ? byTarget.get(node.id) ?? []
      : bySource.get(node.id) ?? []
    if (attached.length === 0) return 0
    return attached.reduce((sum, link) => sum + bandHeightOf(link), 0)
      + (attached.length - 1) * options.bandGap
  }

  const metricOf = (node: CashSankeyNode): Metric => {
    const bandStack = node.layer === 1
      ? Math.max(stackHeightOf(node, 'in'), stackHeightOf(node, 'out'))
      : stackHeightOf(node, node.layer === 0 ? 'out' : 'in')
    const h = Math.max(options.minBandHeight, bandStack)
    if (node.layer === 1) {
      return {
        h,
        row: Math.max(h + options.accountTop + options.accountBottom, options.accountRowMin),
        top: options.accountTop,
      }
    }
    const row = Math.max(h, options.labelRow)
    return { h, row, top: (row - h) / 2 }
  }
  const metrics = new Map<string, Metric>(nodes.map((node) => [node.id, metricOf(node)]))

  const columnSpan = (list: CashSankeyNode[]): number =>
    list.reduce((sum, node) => sum + (metrics.get(node.id)?.row ?? options.labelRow), 0)
      + Math.max(0, list.length - 1) * options.rowGap
  const columnHeight = Math.max(columnSpan(income), columnSpan(accounts), columnSpan(expense), 1)

  const placeColumn = (list: CashSankeyNode[], x: number): Placed[] => {
    const total = columnSpan(list)
    let cursor = options.padTop + Math.max(0, (columnHeight - total) / 2)
    const placed: Placed[] = []
    for (const node of list) {
      const metric = metrics.get(node.id) ?? {
        h: options.minBandHeight,
        row: options.labelRow,
        top: 0,
      }
      placed.push({ node, x, y: cursor + metric.top, h: metric.h })
      cursor += metric.row + options.rowGap
    }
    return placed
  }

  const placed = new Map<string, Placed>()
  for (const item of [
    ...placeColumn(income, options.leftX),
    ...placeColumn(accounts, options.midX),
    ...placeColumn(expense, options.rightX),
  ]) {
    placed.set(item.node.id, item)
  }

  // ribbon 在节点上的堆叠顺序跟随外列端点纵向位置：左→中看左列，中→右看右列。
  // 金额只作为同外列端点下的次级键，避免同一对端的多条 ribbon 交叉。
  const outerYOf = (link: CashSankeyLink): number => {
    const source = placed.get(link.sourceId)
    const target = placed.get(link.targetId)
    const outer = source?.node.layer === 1 ? target : source
    return outer?.y ?? 0
  }
  const outCursors = new Map<string, number>()
  const inCursors = new Map<string, number>()
  for (const [id, item] of placed) {
    outCursors.set(id, item.y)
    inCursors.set(id, item.y)
  }

  const laidLinks: LaidLink[] = links
    .slice()
    .sort((a, b) => {
      const delta = outerYOf(a) - outerYOf(b)
      if (delta !== 0) return delta
      if (a.amount !== b.amount) return b.amount - a.amount
      return a.id.localeCompare(b.id)
    })
    .map((link) => {
      const source = placed.get(link.sourceId)
      const target = placed.get(link.targetId)
      if (!source || !target) return null
      const outY = outCursors.get(link.sourceId) ?? source.y
      outCursors.set(link.sourceId, outY + bandHeightOf(link))
      const inY = inCursors.get(link.targetId) ?? target.y
      inCursors.set(link.targetId, inY + bandHeightOf(link))
      return { link, y1: outY, y2: inY, height: bandHeightOf(link) }
    })
    .filter((item): item is LaidLink => item !== null)

  return {
    nodes: [...placed.values()].map((item) => ({
      id: item.node.id,
      x0: item.x,
      x1: item.x + options.nodeWidth,
      y0: item.y,
      y1: item.y + item.h,
      value: item.node.amount,
    })),
    links: laidLinks.map((item) => ({
      id: item.link.id,
      sourceId: item.link.sourceId,
      targetId: item.link.targetId,
      pos0: item.y1 + item.height / 2,
      pos1: item.y2 + item.height / 2,
      thickness: item.height,
      value: item.link.amount,
    })),
    height: options.padTop + columnHeight + options.padBottom,
  }
}
