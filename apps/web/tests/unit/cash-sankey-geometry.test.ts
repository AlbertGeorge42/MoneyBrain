/**
 * 现金流桑基布局层单测（9d976e 固定三列布局）。
 *
 * 核心验收：节点行高不因展开被压缩、条带按外列节点顺序铺设不交叉、
 * 条带端点严格落在节点内、三列 x 恒定、布局确定且不修改入参。
 * 本文件不渲染组件，只验证几何层自身。
 */
import { describe, expect, it } from 'vitest'
import {
  computeSankeyLayout,
  type SankeyLayoutOptions,
} from '@/features/reports/cashSankeyGeometry'
import {
  projectCashSankey,
  type CashSankey,
  type CashSankeyLink,
  type CashSankeyNode,
} from '@/features/reports/cashSankeyModel'

const ACTIVITY = 'operating' as const
const OPTIONS: SankeyLayoutOptions = {
  width: 600,
  nodeWidth: 14,
  leftX: 100,
  midX: 293,
  rightX: 486,
  padTop: 20,
  padBottom: 16,
  rowGap: 6,
  minBandHeight: 5,
  bandGap: 1.5,
  labelRow: 32,
  accountRowMin: 44,
  accountTop: 6,
  accountBottom: 30,
  targetContent: 260,
}

function node(partial: Partial<CashSankeyNode> & Pick<CashSankeyNode, 'id' | 'name' | 'layer' | 'amount'>): CashSankeyNode {
  return {
    children: [],
    groupId: `self:${partial.id}`,
    groupName: partial.name,
    expandable: false,
    origin: partial.layer === 1 ? 'account' : 'category',
    rank: 0,
    memberIndex: 0,
    activity: ACTIVITY,
    ...partial,
  }
}

function link(sourceId: string, targetId: string, amount: number): CashSankeyLink {
  return {
    id: `${sourceId}>${targetId}|flow|${ACTIVITY}`,
    sourceId,
    targetId,
    nodeId: sourceId,
    amount,
    tone: 'income',
    kind: 'flow',
    activity: ACTIVITY,
  }
}

/** 左组（2 成员）→ 中间账户 → 右组（2 成员），所有组可展开。 */
function fixture(): CashSankey {
  return {
    status: 'ready',
    opening: 100_000,
    closing: 100_000,
    inflow: 500,
    outflow: 500,
    correction: 0,
    difference: 0,
    hiddenGroups: 0,
    transferTotal: 0,
    accounts: [],
    nodes: [
      node({ id: 'in:a', name: '午餐', layer: 0, amount: 300, groupId: 'grp:in', groupName: '餐饮', expandable: true, rank: 0, memberIndex: 0 }),
      node({ id: 'in:b', name: '外食', layer: 0, amount: 200, groupId: 'grp:in', groupName: '餐饮', expandable: true, rank: 0, memberIndex: 1 }),
      node({ id: 'acct:x', name: '微信', layer: 1, amount: 500, rank: 1 }),
      node({ id: 'out:c', name: '房租', layer: 2, amount: 400, groupId: 'grp:out', groupName: '居住', expandable: true, rank: 2, memberIndex: 0 }),
      node({ id: 'out:d', name: '水电', layer: 2, amount: 100, groupId: 'grp:out', groupName: '居住', expandable: true, rank: 2, memberIndex: 1 }),
    ],
    links: [
      link('in:a', 'acct:x', 300),
      link('in:b', 'acct:x', 200),
      link('acct:x', 'out:c', 400),
      link('acct:x', 'out:d', 100),
    ],
  }
}

const view = (data: CashSankey, expanded: string[] = []) => projectCashSankey(data, new Set(expanded))
const layout = (data: CashSankey, expanded: string[] = []) => computeSankeyLayout(view(data, expanded), OPTIONS)
const byId = (data: CashSankey, expanded: string[] = []) => {
  const result = layout(data, expanded)
  return { ...result, nodesById: new Map(result.nodes.map((n) => [n.id, n])) }
}

describe('computeSankeyLayout：基础性质', () => {
  it('同一输入产生确定性布局，字段落在画布内', () => {
    const data = fixture()
    const a = layout(data)
    const b = layout(data)
    expect(a).toEqual(b)
    expect(a.nodes.length).toBeGreaterThan(0)
    for (const n of a.nodes) {
      expect(n.x0).toBeGreaterThanOrEqual(0)
      expect(n.x1).toBeLessThanOrEqual(OPTIONS.width)
      expect(n.y0).toBeGreaterThanOrEqual(0)
      expect(n.y1).toBeLessThanOrEqual(a.height)
      expect(n.y1).toBeGreaterThan(n.y0)
    }
  })

  it('不修改入参，空图返回空布局', () => {
    const data = fixture()
    const before = JSON.stringify(data)
    layout(data)
    expect(JSON.stringify(data)).toBe(before)
    const empty = computeSankeyLayout({ ...data, nodes: [], links: [] }, OPTIONS)
    expect(empty.nodes).toHaveLength(0)
    expect(empty.links).toHaveLength(0)
  })

  it('三列 x 恒定，不随展开变化', () => {
    const data = fixture()
    for (const expanded of [[], ['grp:in'], ['grp:out'], ['grp:in', 'grp:out']]) {
      const current = layout(data, expanded)
      const xs = new Set(current.nodes.map((n) => n.x0))
      expect([...xs].sort((a, b) => a - b)).toEqual([OPTIONS.leftX, OPTIONS.midX, OPTIONS.rightX])
    }
  })

  it('两侧节点按 rank（活动主序→金额）排列，与输入数组顺序无关', () => {
    const data = fixture()
    const shuffled = { ...data, nodes: data.nodes.slice().reverse() }
    const a = layout(data)
    const b = layout(shuffled)
    expect(a.nodes.map((n) => n.id)).toEqual(b.nodes.map((n) => n.id))
    const left = a.nodes.filter((n) => n.x0 === OPTIONS.leftX)
    expect(left.map((n) => n.y0)).toEqual([...left.map((n) => n.y0)].sort((a, b) => a - b))
  })

  it('条带在中间节点的连接顺序与两侧节点顺序一致，不发生交叉', () => {
    const data = fixture()
    // 展开两侧组，让每条 ribbon 的端点对应一个具体成员节点，便于断言顺序
    const current = byId(data, ['grp:in', 'grp:out'])
    const linkOf = (s: string, t: string) => current.links.find((l) => l.id === `${s}>${t}|flow|${ACTIVITY}`)!
    // 出边 pos0 在中间账户上，按右侧成员自上而下（out:c 金额 400 > out:d 100）
    expect(current.nodesById.get('out:c')!.y0).toBeLessThan(current.nodesById.get('out:d')!.y0)
    expect(linkOf('acct:x', 'out:c').pos0).toBeLessThan(linkOf('acct:x', 'out:d').pos0)
    // 入边 pos1 在中间账户上，按左侧成员自上而下（in:a 金额 300 > in:b 200）
    expect(current.nodesById.get('in:a')!.y0).toBeLessThan(current.nodesById.get('in:b')!.y0)
    expect(linkOf('in:a', 'acct:x').pos1).toBeLessThan(linkOf('in:b', 'acct:x').pos1)
  })
})

describe('computeSankeyLayout：展开与密度', () => {
  it('展开成员按整列重排，每个成员仍有 labelRow 行高且图变高', () => {
    const data = fixture()
    const collapsed = byId(data)
    const expanded = byId(data, ['grp:in'])
    const group = collapsed.nodesById.get('grp:in')!
    const members = expanded.nodes.filter((n) => n.id === 'in:a' || n.id === 'in:b')

    const ys = members.map((n) => n.y0).sort((a, b) => a - b)
    expect(ys[1] - ys[0]).toBeGreaterThanOrEqual(OPTIONS.labelRow)
    expect(expanded.height).toBeGreaterThanOrEqual(collapsed.height)
    expect(Math.min(...members.map((m) => m.y0))).toBeLessThanOrEqual(group.y1)
  })

  it('展开后条带端点仍落在节点区间内，不悬空', () => {
    const data = fixture()
    for (const groups of [[], ['grp:in'], ['grp:out'], ['grp:in', 'grp:out']]) {
      const current = byId(data, groups)
      for (const link of current.links) {
        const source = current.nodesById.get(link.sourceId)
        const target = current.nodesById.get(link.targetId)
        if (!source || !target) continue
        expect(link.pos0).toBeGreaterThanOrEqual(source.y0 - 1e-6)
        expect(link.pos0).toBeLessThanOrEqual(source.y1 + 1e-6)
        expect(link.pos1).toBeGreaterThanOrEqual(target.y0 - 1e-6)
        expect(link.pos1).toBeLessThanOrEqual(target.y1 + 1e-6)
      }
    }
  })

  it('展开后立即收起得到完全相同的布局', () => {
    const data = fixture()
    const collapsed = layout(data)
    const roundTrip = layout(data, ['grp:in', 'grp:out'])
    const restored = layout(data, [])
    expect(restored).toEqual(collapsed)
    expect(roundTrip.nodes).toHaveLength(data.nodes.length)
  })

  it('合并条带厚度之和等于细图条带之和', () => {
    const data = fixture()
    const collapsed = layout(data)
    const expanded = layout(data, ['grp:in'])
    const merged = collapsed.links.find((l) => l.id === 'grp:in>acct:x|flow|operating')!
    const parts = expanded.links.filter((l) => l.id.endsWith('>acct:x|flow|operating'))
    expect(parts).toHaveLength(2)
    expect(merged.thickness).toBeCloseTo(parts.reduce((sum, l) => sum + l.thickness, 0), 6)
    expect(merged.value).toBeCloseTo(parts.reduce((sum, l) => sum + l.value, 0), 6)
  })

  it('极小金额成员仍获得 minBandHeight 的可见高度', () => {
    const data = fixture()
    data.nodes.push(node({ id: 'in:tiny', name: '极小', layer: 0, amount: 1, groupId: 'grp:in', groupName: '餐饮', expandable: true, rank: 0, memberIndex: 2 }))
    data.links.push(link('in:tiny', 'acct:x', 1))
    const current = byId(data, ['grp:in'])
    const tiny = current.nodesById.get('in:tiny')!
    expect(tiny.y1 - tiny.y0).toBeGreaterThanOrEqual(OPTIONS.minBandHeight)
  })

  it('invalid 数据返回空帧', () => {
    const data = fixture()
    const invalid = computeSankeyLayout({ ...data, status: 'invalid' }, OPTIONS)
    expect(invalid.nodes).toHaveLength(0)
    expect(invalid.links).toHaveLength(0)
  })
})
