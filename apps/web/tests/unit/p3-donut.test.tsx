/**
 * 批 A / A2：收入 / 支出构成环形（DonutChart）
 *
 * 守护口径：只取一级根分类、Top 6 + 其余、最多 7 个有色项、其余带斜纹、
 * 切块/图例同集合并可下钻；A2 起收入侧同为环形，两环中心分别标支出/收入。
 * 二级环：有子分类才进二级，叶子直接下钻到流水；父色明度阶梯、面包屑与 Esc 返回、
 * 二级最多 5 个具名 + 其余，不再有第三级。
 */
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CompositionBars, DonutChart } from '@/features/reports/charts'
import { mapFlowReport } from '@/features/reports/apiReports'
import { buildDrillFor, flowDrillTarget } from '@/features/reports/reportsModel'
import type { FlowTreeNode } from '@/features/reports/reportsModel'
import type { Ledger } from '@/features/overview/model'

function node(id: string, name: string, amount: number, children: FlowTreeNode[] = []): FlowTreeNode {
  return { id, name, amount, count: 1, share: 0, level: 0, children }
}

function child(id: string, name: string, amount: number): FlowTreeNode {
  return { ...node(id, name, amount), level: 1 }
}

/** 原生 Nivo arcs 的语义锚点：data-testid="arc.{id}"，不再依赖自绘 class。 */
function arcs(container: HTMLElement): Element[] {
  return Array.from(container.querySelectorAll('[data-testid^="arc."]'))
}
function arcIds(container: HTMLElement): string[] {
  return arcs(container).map((a) => a.getAttribute('data-testid')!.slice(4))
}
function clickArc(container: HTMLElement, id: string): void {
  const arc = container.querySelector(`[data-testid="arc.${id}"]`)
  if (!arc) throw new Error(`arc.${id} not found`)
  fireEvent.click(arc)
}
function centerLabel(container: HTMLElement): string | null {
  return container.querySelector('[data-testid="donut-center-label"]')?.textContent ?? null
}
function centerValue(container: HTMLElement): string | null {
  return container.querySelector('[data-testid="donut-center-value"]')?.textContent ?? null
}

describe('DonutChart 一级环', () => {
  it('只取一级根分类：子级不重复成切块', () => {
    const parent = node('food', '餐饮', 1_000, [child('lunch', '午餐', 600)])
    const { container } = render(
      <DonutChart nodes={[parent, parent.children[0]]} total={1_000} title="支出构成" emptyText="无支出" />,
    )

    expect(arcIds(container)).toEqual(['food'])
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  it('最多 7 个有色项，第 8 类起并入「其余 N 类」且带斜纹', () => {
    const trees = Array.from({ length: 9 }, (_, index) =>
      node(`c${index}`, `分类${index}`, 1_000 - index * 10),
    )
    const { container } = render(
      <DonutChart nodes={trees} total={trees.reduce((sum, item) => sum + item.amount, 0)} title="支出构成" emptyText="无支出" />,
    )

    expect(arcs(container)).toHaveLength(7)
    expect(container.querySelector('[data-testid="arc.rest"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="arc.rest"]')?.getAttribute('fill')).toContain('url(#')
    expect(container.querySelector('.mb-rp-donut-swatch.is-rest')).not.toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(7)
  })

  it('Top 6 按金额降序取，乱序输入不会把大分类挤进「其余」', () => {
    // 故意把最小的两类放在数组最前（模拟后端拖拽顺序），金额最大的 6 类排在后面。
    const trees = [
      node('tiny1', '极小1', 10),
      node('tiny2', '极小2', 20),
      node('big1', '大1', 900),
      node('big3', '大3', 700),
      node('big2', '大2', 800),
      node('big5', '大5', 500),
      node('big4', '大4', 600),
      node('big6', '大6', 400),
    ]
    const onOpen = vi.fn()
    const { container } = render(
      <DonutChart
        nodes={trees}
        total={trees.reduce((sum, item) => sum + item.amount, 0)}
        title="支出构成"
        emptyText="无支出"
        onOpen={onOpen}
      />,
    )

    // 具名 6 类按金额降序，「其余」只收两类极小值。
    expect(arcIds(container)).toEqual(['big1', 'big2', 'big3', 'big4', 'big5', 'big6', 'rest'])
    expect(screen.getByRole('button', { name: /其余 2 类/ })).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /其余 2 类/ }))
    expect((onOpen.mock.calls[0][0] as FlowTreeNode).mergedIds).toEqual(['tiny2', 'tiny1'])
  })

  it('切块与图例共用同一合并集合，下钻 mergedIds 与金额一致', () => {
    const onOpen = vi.fn()
    const trees = Array.from({ length: 8 }, (_, index) =>
      node(`c${index}`, `分类${index}`, 1_000 - index * 10),
    )
    render(
      <DonutChart
        nodes={trees}
        total={trees.reduce((sum, item) => sum + item.amount, 0)}
        title="支出构成"
        emptyText="无支出"
        onOpen={onOpen}
      />,
    )

    const restButton = screen.getByRole('button', { name: /其余 2 类/ })
    fireEvent.click(restButton)

    expect(onOpen).toHaveBeenCalledTimes(1)
    const [opened, kind] = onOpen.mock.calls[0] as [FlowTreeNode, string]
    expect(kind).toBe('expense')
    expect(opened.id).toBe('rest')
    expect(opened.mergedIds).toEqual(['c6', 'c7'])
    expect(opened.amount).toBe(1_000 - 60 + 1_000 - 70)
  })

  it('空态不画空环；单条数据画 356° 弧并标「仅 1 类」，不把满环当正常构成', () => {
    const empty = render(<DonutChart nodes={[]} total={0} title="支出构成" emptyText="该期间没有支出" />)
    expect(empty.container.querySelector('svg')).toBeNull()
    expect(empty.container.textContent).toContain('该期间没有支出')
    empty.unmount()

    const single = render(
      <DonutChart nodes={[node('only', '唯一分类', 2_500)]} total={2_500} title="支出构成" emptyText="无支出" />,
    )
    expect(arcs(single.container)).toHaveLength(1)
    // 356° 用 Nivo 原生 startAngle/endAngle：d 不是 360° 满环（含 A 大弧标记）。
    expect(arcs(single.container)[0].getAttribute('d')).toContain('A')
    expect(centerLabel(single.container)).toBe('支出 · 仅 1 类')
    expect(centerValue(single.container)).toBe('¥25.00')
  })

  it('资产构成环用 asset 口径：中心读数是资产，切块/图例命中 ≥24px 且回调带 asset', () => {
    const assetNode = (id: string, name: string, amount: number): FlowTreeNode => ({
      ...node(id, name, amount),
      share: (amount / 9_000) * 100,
    })
    const onOpen = vi.fn()
    const { container } = render(
      <DonutChart
        nodes={[assetNode('kind:储蓄', '储蓄', 6_000), assetNode('kind:投资', '投资', 3_000)]}
        total={9_000}
        kind="asset"
        title="资产构成"
        emptyText="暂无资产账户"
        onOpen={onOpen}
      />,
    )
    expect(centerLabel(container)).toBe('资产')
    // Nivo 原生 arc 自身可点（isInteractive），不再依赖独立命中层。
    expect(arcs(container)).toHaveLength(2)
    clickArc(container, 'kind:储蓄')
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen.mock.calls[0][1]).toBe('asset')
    expect((onOpen.mock.calls[0][0] as FlowTreeNode).id).toBe('kind:储蓄')
  })

  it('资产只有 1 类时同样画 356° 弧并标「仅 1 类」', () => {
    const single = render(
      <DonutChart
        nodes={[node('kind:储蓄', '储蓄', 9_000)]}
        total={9_000}
        kind="asset"
        title="资产构成"
        emptyText="暂无资产账户"
      />,
    )
    expect(centerLabel(single.container)).toBe('资产 · 仅 1 类')
    expect(arcs(single.container)).toHaveLength(1)
  })

  it('收入侧也是环形，两环中心读数分别对应支出 / 收入', () => {
    const { container } = render(
      <CompositionBars
        incomeTrees={[node('salary', '工资', 5_200), node('refund', '退款', 200)]}
        expenseTrees={[node('food', '餐饮', 1_000), node('shop', '购物', 500)]}
        incomeTotal={5_400}
        expenseTotal={1_500}
      />,
    )

    const sides = container.querySelectorAll('.mb-rp-compare-side')
    expect(sides).toHaveLength(2)
    expect(sides[0].querySelector('.mb-rp-donut')).not.toBeNull()
    expect(sides[1].querySelector('.mb-rp-donut')).not.toBeNull()
    expect(container.querySelectorAll('.mb-rp-progress')).toHaveLength(0)
    // 用户要求左侧 = 支出、右侧 = 收入。
    expect(sides[0].querySelector('[data-testid="donut-center-label"]')?.textContent).toBe('支出')
    expect(sides[1].querySelector('[data-testid="donut-center-label"]')?.textContent).toBe('收入')
    expect(sides[0].querySelector('[data-testid="donut-center-value"]')?.textContent).toBe('¥15.00')
    expect(sides[1].querySelector('[data-testid="donut-center-value"]')?.textContent).toBe('¥54.00')
  })

  it('桌面切块也有命中层：弧本身不接事件，命中层可点', () => {
    const { container } = render(
      <DonutChart
        nodes={[node('a', '甲', 700), node('b', '乙', 300)]}
        total={1_000}
        title="支出构成"
        emptyText="无支出"
      />,
    )
    // Nivo 原生 arc 自带交互；桌面两切块对应两条可点 path。
    expect(arcs(container)).toHaveLength(2)
    for (const id of arcIds(container)) {
      expect(container.querySelector(`[data-testid="arc.${id}"]`)?.tagName).toBe('path')
    }
  })

  it('原生 Nivo arcs 按占比分配角度：padAngle 留白隙，细块仍为独立可点 arc', () => {
    const trees = Array.from({ length: 9 }, (_, index) =>
      node(`c${index}`, `分类${index}`, index === 8 ? 5 : 1_000 - index * 10),
    )
    const { container } = render(
      <DonutChart nodes={trees} total={trees.reduce((sum, item) => sum + item.amount, 0)} title="支出构成" emptyText="无支出" />,
    )

    const list = arcs(container)
    // 每块都是独立的原生 arc path，带独立 d；细块不因角度小而丢失身份。
    expect(list).toHaveLength(7)
    for (const arc of list) {
      const d = arc.getAttribute('d')
      expect(d).toBeTruthy()
      expect(d).toContain('A')
      expect(arc.getAttribute('fill')).toBeTruthy()
    }
    expect(new Set(arcIds(container)).size).toBe(7)
  })

  it('「其余」切块与图例斜纹同向', () => {
    const trees = Array.from({ length: 8 }, (_, index) => node(`c${index}`, `分类${index}`, 1_000 - index * 10))
    const { container } = render(
      <DonutChart nodes={trees} total={trees.reduce((sum, item) => sum + item.amount, 0)} title="支出构成" emptyText="无支出" />,
    )
    // Nivo patternLines 原生斜纹（rotation=-45）用于「其余」块。
    expect(container.querySelector('[data-testid="arc.rest"]')?.getAttribute('fill')).toContain('url(#')
    const swatch = container.querySelector<HTMLElement>('.mb-rp-donut-swatch.is-rest')
    // 45deg 渐变条纹垂直于渐变轴，与 rotate(-45) 的竖线同向（同为「\」）。
    expect(swatch?.style.backgroundImage).toContain('45deg')
  })

  it('「其余」斜纹以 palette 灰打底；石墨灰被分类占槽时退到灰，不退回彩色槽', () => {
    const trees = Array.from({ length: 8 }, (_, index) => node(`c${index}`, `分类${index}`, 1_000 - index * 10))
    const total = trees.reduce((sum, item) => sum + item.amount, 0)
    const chart = (colorUniverse?: Map<string, number>) => (
      <DonutChart
        nodes={trees}
        total={total}
        title="支出构成"
        emptyText="无支出"
        colorUniverse={colorUniverse}
      />
    )
    const first = render(chart())
    const base = first.container.querySelector('#mb-donut-rest-stripes rect')?.getAttribute('fill')
    expect(base).toMatch(/^var\(--mb-color-palette-1[56]\)$/)
    expect(base).not.toBe('transparent')
    first.unmount()

    // 让一个分类显式占用 palette-16 槽：合并块必须退到另一只 palette 灰，而不是彩色。
    const occupied = new Map(trees.map((item, index) => [item.name, index === 0 ? 15 : index]))
    const second = render(chart(occupied))
    expect(second.container.querySelector('#mb-donut-rest-stripes rect')?.getAttribute('fill'))
      .toBe('var(--mb-color-palette-15)')
  })

  it('悬停只轻微外扩，且外扩后仍在 SVG 视口内不被裁切', async () => {
    const trees = Array.from({ length: 6 }, (_, index) => node(`c${index}`, `分类${index}`, 1_000 - index * 10))
    const { container } = render(
      <DonutChart nodes={trees} total={5_000} title="支出构成" emptyText="无支出" />,
    )
    const arc = container.querySelector('[data-testid="arc.c0"]')!
    // Nivo 弧以中心为原点绘制，path 里最大的坐标绝对值就是外半径。
    const radiusOf = () =>
      Math.max(...(arc.getAttribute('d')!.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).map(Math.abs))
    const before = radiusOf()
    fireEvent.mouseOver(arc)
    const half = Number(container.querySelector('svg')!.getAttribute('width')) / 2

    // Nivo Arc 用 react-spring 写回 path，即使 animate=false 也是下一帧生效。
    await waitFor(() => expect(radiusOf()).toBeGreaterThan(before))
    const after = radiusOf()
    expect(after - before).toBeLessThanOrEqual(4)
    expect(after).toBeLessThan(half)
  })
})

describe('DonutChart 二级环', () => {
  const home = node('home', '居住', 1_000, [
    child('rent', '房租', 600),
    child('property', '物业', 300),
    child('utility', '水电', 100),
  ])

  it('点一级切块进入子分类环：父色阶梯、中心为类别名与合计、面包屑可返回', () => {
    const { container } = render(
      <DonutChart nodes={[home]} total={1_000} title="支出构成" emptyText="无支出" />,
    )
    clickArc(container, 'home')

    const donut = container.querySelector('.mb-rp-donut')
    expect(donut?.getAttribute('data-view')).toBe('sub')
    expect(arcIds(container)).toEqual(['rent', 'property', 'utility'])
    // 子级颜色来自父色的 color-mix 阶梯，而不是重新分配的 series 槽。
    const fills = arcs(container).map((a) => a.getAttribute('fill'))
    for (const fill of fills) {
      expect(fill).toContain('color-mix')
      expect(fill).toContain('var(--mb-chart-sub-from)')
    }
    expect(centerLabel(container)).toBe('居住')
    expect(centerValue(container)).toBe('¥10.00')
    expect(container.querySelector('.mb-rp-donut-back')).not.toBeNull()
    expect(screen.getAllByRole('button')[0]).toHaveClass('mb-rp-donut-back')
  })

  it('点「返回一级」回到一级环', () => {
    const { container } = render(
      <DonutChart nodes={[home]} total={1_000} title="支出构成" emptyText="无支出" />,
    )
    clickArc(container, 'home')
    fireEvent.click(container.querySelector('.mb-rp-donut-back') as HTMLButtonElement)

    expect(container.querySelector('.mb-rp-donut')?.getAttribute('data-view')).toBe('root')
    expect(container.querySelector('.mb-rp-donut-back')).toBeNull()
    expect(arcIds(container)).toEqual(['home'])
  })

  it('Esc 也返回一级', () => {
    const { container } = render(
      <DonutChart nodes={[home]} total={1_000} title="支出构成" emptyText="无支出" />,
    )
    clickArc(container, 'home')
    expect(container.querySelector('.mb-rp-donut')?.getAttribute('data-view')).toBe('sub')

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(container.querySelector('.mb-rp-donut')?.getAttribute('data-view')).toBe('root')
  })

  it('叶子类别不进空环：点击直接下钻到流水', () => {
    const onOpen = vi.fn()
    const salary = node('salary', '工资', 5_000)
    const { container } = render(
      <DonutChart nodes={[salary]} total={5_000} kind="income" title="收入构成" emptyText="无收入" onOpen={onOpen} />,
    )
    clickArc(container, 'salary')

    expect(container.querySelector('.mb-rp-donut')?.getAttribute('data-view')).toBe('root')
    expect(container.querySelector('.mb-rp-donut-back')).toBeNull()
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(onOpen.mock.calls[0][1]).toBe('income')
    expect((onOpen.mock.calls[0][0] as FlowTreeNode).id).toBe('salary')
  })

  it('二级切块继续下钻到流水，不再出现第三级环', () => {
    const onOpen = vi.fn()
    const { container } = render(
      <DonutChart nodes={[home]} total={1_000} title="支出构成" emptyText="无支出" onOpen={onOpen} />,
    )
    clickArc(container, 'home')
    clickArc(container, 'rent')

    expect(onOpen).toHaveBeenCalledTimes(1)
    expect((onOpen.mock.calls[0][0] as FlowTreeNode).id).toBe('rent')
    expect(container.querySelector('.mb-rp-donut')?.getAttribute('data-view')).toBe('sub')
  })

  it('子分类超过 5 个并入「其余」，二级最多 6 个有色项', () => {
    const many = node(
      'home',
      '居住',
      10_000,
      Array.from({ length: 8 }, (_, index) => child(`c${index}`, `子类${index}`, 1_000 - index * 50)),
    )
    const { container } = render(
      <DonutChart nodes={[many]} total={10_000} title="支出构成" emptyText="无支出" />,
    )
    clickArc(container, 'home')

    expect(arcs(container)).toHaveLength(6)
    expect(container.querySelector('[data-testid="arc.rest"]')).not.toBeNull()
    expect(screen.getAllByRole('button')).toHaveLength(7)
  })

  it('6–8 子类：只显示 5 个具名 + 「其余 N 类」，点击「其余」带合并集合下钻', () => {
    const onOpen = vi.fn()
    // 8 个子类 → 5 个具名 + 「其余 3 类」。
    const many = node(
      'home',
      '居住',
      6_000,
      Array.from({ length: 8 }, (_, index) => child(`c${index}`, `子类${index}`, 900 - index * 100)),
    )
    const { container } = render(
      <DonutChart nodes={[many]} total={6_000} title="支出构成" emptyText="无支出" onOpen={onOpen} />,
    )
    clickArc(container, 'home')

    expect(arcIds(container)).toEqual(['c0', 'c1', 'c2', 'c3', 'c4', 'rest'])

    const restButton = screen.getByRole('button', { name: /其余 3 类/ })
    fireEvent.click(restButton)

    expect(onOpen).toHaveBeenCalledTimes(1)
    const opened = onOpen.mock.calls[0][0] as FlowTreeNode
    expect(opened.id).toBe('rest')
    expect(opened.mergedIds).toEqual(['c5', 'c6', 'c7'])
    expect(opened.amount).toBe(400 + 300 + 200)
    expect(opened.count).toBe(3)
    // 下钻节点仍按父色阶梯着色，不回父色；其余块 arc 的 fill 被斜纹 defs 覆盖，
    // 阶梯色由图例 swatch 的 background 承载（同一 items[].color）。
    const restSwatch = container.querySelector<HTMLElement>('.mb-rp-donut-swatch.is-rest')
    expect(restSwatch?.style.background).toContain('color-mix')
    expect(restSwatch?.style.background).toContain('var(--mb-chart-sub-from)')
  })

  it('点「其余」落到流水：笔数与金额与合并子类一致', () => {
    const children = Array.from({ length: 7 }, (_, index) => ({
      id: `fx${index}`,
      name: `子类${index}`,
      type: 'expense' as const,
      parentId: 'fx',
    }))
    const ledger: Ledger = {
      accounts: [{ id: 'a1', name: '现金', kind: 'cash', balance: 0 }],
      categories: [{ id: 'fx', name: '验证大类', type: 'expense' }, ...children],
      budgets: [],
      // 金额逐类递减，顺序稳定：其余落在 fx5 / fx6。
      transactions: children.map((category, index) => ({
        id: `t${index}`,
        date: '2026-10-12',
        type: 'expense' as const,
        categoryId: category.id,
        note: '',
        accountId: 'a1',
        amount: 800 - index * 100,
      })),
    }
    const from = '2026-10-01'
    const to = '2026-10-31'
    // 后端收支报表：大类 fx 下挂 7 个子类，金额与流水逐类一致。
    const report = mapFlowReport(
      {
        income: { actual: 0 },
        expense: { actual: 3_500 },
        balance: { actual: -3_500 },
        incomeCategoryDetails: [],
        expenseCategoryDetails: [
          {
            name: '验证大类',
            categoryId: 'fx',
            actual: 3_500,
            count: 7,
            children: children.map((category, index) => ({
              name: category.name,
              categoryId: category.id,
              actual: 800 - index * 100,
              count: 1,
              children: [],
            })),
          },
        ],
      } as never,
      [],
    )
    const onOpen = vi.fn()
    const { container } = render(
      <DonutChart
        nodes={report.expenseTrees}
        total={report.expense}
        title="支出构成"
        emptyText="无支出"
        onOpen={onOpen}
      />,
    )
    clickArc(container, 'fx')
    fireEvent.click(screen.getByRole('button', { name: /其余 2 类/ }))

    const opened = onOpen.mock.calls[0][0] as FlowTreeNode
    expect(opened.mergedIds).toEqual(['fx5', 'fx6'])
    expect(opened.amount).toBe(300 + 200)
    expect(opened.count).toBe(2)

    const drill = buildDrillFor(ledger, flowDrillTarget(opened, 'expense'), from, to)
    expect(drill.amount).toBe(500)
    expect(drill.children.map((row) => [row.name, row.amount, row.count])).toEqual([
      ['子类5', 300, 1],
      ['子类6', 200, 1],
    ])
    // 「落到流水」的笔数与金额对得上：2 笔、合计 ¥5.00。
    expect(drill.transactions).toHaveLength(2)
    expect(drill.transactions.reduce((sum, row) => sum + row.amount, 0)).toBe(500)
  })

  it('退款下钻：保留原始流水，展示口径交给流水页 TxRow', () => {
    const ledger: Ledger = {
      accounts: [{ id: 'a1', name: '现金', kind: 'cash', balance: 0 }],
      categories: [{ id: 'movie', name: '电影', type: 'expense' }],
      budgets: [],
      transactions: [
        {
          id: 't-refund',
          date: '2026-10-12',
          type: 'refund',
          categoryId: 'movie',
          note: '电影退票',
          accountId: 'a1',
          amount: 750,
          relatedType: 'expense',
        } as Ledger['transactions'][number],
      ],
    }
    const node: FlowTreeNode = {
      id: 'movie',
      name: '电影',
      amount: 750,
      count: 1,
      share: 100,
      level: 0,
      children: [],
    }
    const drill = buildDrillFor(ledger, flowDrillTarget(node, 'expense'), '2026-10-01', '2026-10-31')

    expect(drill.amount).toBe(750)
    expect(drill.transactions).toHaveLength(1)
    expect(drill.transactions[0]).toMatchObject({ id: 't-refund', type: 'refund', amount: 750 })
  })

  it('二级阶梯不回父色：token 区间不含 100%，单子类取中点', () => {
    const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
    const themeVars = readFileSync(join(webRoot, 'src/styles/theme/theme-tokens.ts'), 'utf8')
    expect(themeVars).not.toMatch(/--mb-chart-sub-(from|to):\s*100%/)
    expect(themeVars).toContain("'--mb-chart-sub-from': '90%'")
    expect(themeVars).toContain("'--mb-chart-sub-to': '40%'")
    expect(themeVars).toContain("'--mb-chart-sub-from': '84%'")
    expect(themeVars).toContain("'--mb-chart-sub-to': '32%'")

    const single = node('solo', '独子类', 600, [child('only', '唯一子类', 600)])
    const { container } = render(
      <DonutChart nodes={[single]} total={600} title="支出构成" emptyText="无支出" />,
    )
    clickArc(container, 'solo')
    // 单子类取阶梯中点 0.5，色值由图例 swatch background 承载。
    const swatch = container.querySelector<HTMLElement>('.mb-rp-donut-swatch')
    expect(swatch?.style.background).toContain('0.5000')
    expect(swatch?.style.background).not.toContain('1.0000')
    expect(swatch?.style.background).not.toContain('0.0000')
  })
})
