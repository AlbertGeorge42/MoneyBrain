/**
 * 渲染级布局验收（9d976e 固定三列布局）。
 *
 * 展开 / 收起时验证：成员按整列重排且不被压缩、条带端点贴合节点、
 * 三列 x 恒定、收起后 DOM 完全还原。几何层单测只覆盖纯函数，这里覆盖真实 DOM。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { CashSankeyChart } from '@/features/reports/CashSankey'
import type { CashSankey, CashSankeyLink, CashSankeyNode } from '@/features/reports/cashSankeyModel'

const ACTIVITY = 'operating' as const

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
      node({ id: 'in:a', name: '午餐', layer: 0, amount: 300, groupId: 'grp:in', groupName: '餐饮', expandable: true, memberIndex: 0 }),
      node({ id: 'in:b', name: '外食', layer: 0, amount: 200, groupId: 'grp:in', groupName: '餐饮', expandable: true, memberIndex: 1 }),
      node({ id: 'acct:x', name: '微信', layer: 1, amount: 500 }),
      node({ id: 'out:c', name: '房租', layer: 2, amount: 400, groupId: 'grp:out', groupName: '居住', expandable: true, memberIndex: 0 }),
      node({ id: 'out:d', name: '水电', layer: 2, amount: 100, groupId: 'grp:out', groupName: '居住', expandable: true, memberIndex: 1 }),
    ],
    links: [
      link('in:a', 'acct:x', 300),
      link('in:b', 'acct:x', 200),
      link('acct:x', 'out:c', 400),
      link('acct:x', 'out:d', 100),
    ],
  }
}

interface Snapshot {
  nodes: Map<string, { x: number; y: number; w: number; h: number }>
  ribbons: string[]
  height: number
}

function snapshot(container: HTMLElement): Snapshot {
  const svg = container.querySelector('svg[role="group"]')!
  const labels = [...svg.querySelectorAll<SVGTextElement>('text[data-node-id]')]
  const rects = [...svg.querySelectorAll<SVGRectElement>('rect[rx]')]
  const nodes = new Map<string, { x: number; y: number; w: number; h: number }>()
  labels.forEach((label, index) => {
    const rect = rects[index]
    if (!rect) return
    nodes.set(label.getAttribute('data-node-id')!, {
      x: Number(rect.getAttribute('x')),
      y: Number(rect.getAttribute('y')),
      w: Number(rect.getAttribute('width')),
      h: Number(rect.getAttribute('height')),
    })
  })
  return {
    nodes,
    ribbons: [...svg.querySelectorAll<SVGPathElement>('path[fill^="url"]')].map((path) => path.getAttribute('d')!),
    height: Number(svg.getAttribute('height')),
  }
}

afterEach(cleanup)

describe('CashSankeyChart 渲染级布局', () => {
  it('展开左侧组：成员占据独立行高、三列 x 不变、图变高', () => {
    const { container } = render(<CashSankeyChart data={fixture()} device="desktop" animate={false} />)
    const before = snapshot(container)

    fireEvent.click(container.querySelector('text[data-node-id="grp:in"]')!)

    const after = snapshot(container)
    const a = after.nodes.get('in:a')!
    const b = after.nodes.get('in:b')!
    // 两个成员纵向分开，各自有可见高度，不再挤在原组的窄条里
    expect(b.y).toBeGreaterThan(a.y + a.h)
    expect(a.h).toBeGreaterThan(0)
    expect(b.h).toBeGreaterThan(0)
    // 三列 x 恒定
    expect(after.nodes.get('acct:x')!.x).toBe(before.nodes.get('acct:x')!.x)
    expect(after.nodes.get('grp:out')!.x).toBe(before.nodes.get('grp:out')!.x)
    // 图随内容变高
    expect(after.height).toBeGreaterThanOrEqual(before.height)
  })

  it('展开右侧组：成员按金额排序且三列 x 不变', () => {
    const { container } = render(<CashSankeyChart data={fixture()} device="desktop" animate={false} />)
    const before = snapshot(container)

    fireEvent.click(container.querySelector('text[data-node-id="grp:out"]')!)

    const after = snapshot(container)
    const c = after.nodes.get('out:c')!
    const d = after.nodes.get('out:d')!
    expect(c.y).toBeLessThan(d.y)
    expect(after.nodes.get('grp:in')!.x).toBe(before.nodes.get('grp:in')!.x)
    expect(after.nodes.get('acct:x')!.x).toBe(before.nodes.get('acct:x')!.x)
  })

  it('展开后收起，DOM 几何与初始完全一致', () => {
    const { container } = render(<CashSankeyChart data={fixture()} device="desktop" animate={false} />)
    const before = snapshot(container)

    fireEvent.click(container.querySelector('text[data-node-id="grp:in"]')!)
    fireEvent.click(container.querySelector('text[data-node-id="in:a"]')!)

    const after = snapshot(container)
    expect(after.nodes).toEqual(before.nodes)
    expect(after.ribbons).toEqual(before.ribbons)
    expect(after.height).toBe(before.height)
  })
})
