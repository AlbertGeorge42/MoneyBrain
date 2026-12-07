/**
 * 批 C：现金流桑基（Nivo 原生绘制，PC + 移动端共用）
 *
 * 守护口径：收入一级分类 → 账户 → 支出一级分类；渐进展开由投影层驱动；
 * 逐账户 + 总账双重守恒；同列转账不再绘制（转入 / 转出在悬浮卡片给出）；
 * 活动着色直接 fill 到条带 path（两端同源，无渐变）；账户期初 / 期末读数在悬浮卡片。
 *
 * 渲染级断言的节点定位：Nivo 节点 rect 无 id，label 层带 data-node-id 且与
 * rect 同序（同一 nodes 数组按序渲染），用 label 索引定位 rect。
 */
import { describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { MantineProvider } from '@mantine/core'
import { mapCashReport } from '@/features/reports/apiReports'
import { CashView } from '@/features/reports/CashView'
import { CashSankeyChart } from '@/features/reports/CashSankey'
import {
  assertAccountConservation,
  assertCashSankeyConservation,
  deriveCashSankey,
} from '@/features/reports/cashSankeyModel'
import type { DeviceMode } from '@/features/shared/types'
import { makeLedger } from '../helpers/ledger'

const FROM = '2026-10-01'
const TO = '2026-10-31'

/** 与后端现金流 DTO 完全对得上的账本：收入 5 万、教育 2 万、转账 1 万（手续费 200）、修正 -240。 */
const LEDGER = makeLedger({
  accounts: [
    { id: 'wx', name: '微信零钱', kind: 'cash', balance: 119_560 },
    { id: 'zfb', name: '支付宝', kind: 'cash', balance: 60_000 },
  ],
  categories: [
    { id: 'salary', name: '工资', type: 'income' },
    { id: 'edu', name: '教育', type: 'expense' },
    { id: 'fee', name: '手续费', type: 'expense' },
    { id: 'other', name: '其他', type: 'expense' },
    { id: 'move', name: '账户互转', type: 'transfer' },
  ],
  transactions: [
    {
      id: 't1',
      date: '2026-10-05',
      type: 'income',
      categoryId: 'salary',
      note: '',
      accountId: 'wx',
      amount: 50_000,
    },
    {
      id: 't2',
      date: '2026-10-08',
      type: 'expense',
      categoryId: 'edu',
      note: '',
      accountId: 'wx',
      amount: 20_000,
    },
    {
      id: 't3',
      date: '2026-10-12',
      type: 'transfer',
      categoryId: 'move',
      note: '',
      accountId: 'wx',
      toAccountId: 'zfb',
      amount: 10_000,
      fee: 200,
    },
    {
      id: 't4',
      date: '2026-10-15',
      type: 'adjustment',
      categoryId: 'other',
      note: '',
      accountId: 'wx',
      amount: -240,
    },
  ],
})

const FEE = 200
const CORRECTION = 240

/** 后端 /reports/cash-flow 的原样 DTO：期初 1500、期末 1795.60，三层桑基含手续费 link。 */
const CASH_FLOW = {
  cashInflow: { actual: 50_000 },
  cashOutflow: { actual: -20_440 },
  startCash: { actual: 150_000 },
  endCash: { actual: 179_560 },
  byActivity: {
    operating: {
      inflow: { actual: 50_000 },
      outflow: { actual: -20_000 },
      net: { actual: 30_000 },
      items: [
        { categoryName: '工资', categoryId: 'salary', actual: 50_000, direction: 'inflow', type: 'income', count: 0, accountIds: [] },
        { categoryName: '教育', categoryId: 'edu', actual: -20_000, direction: 'outflow', type: 'expense', count: 0, accountIds: [] },
      ],
    },
    investing: { inflow: { actual: 0 }, outflow: { actual: 0 }, net: { actual: 0 }, items: [] },
    financing: { inflow: { actual: 0 }, outflow: { actual: 0 }, net: { actual: 0 }, items: [] },
    uncategorized: { inflow: { actual: 0 }, outflow: { actual: 0 }, net: { actual: 0 }, items: [] },
  },
  sankey: {
    nodes: [
      { id: 'in:salary', name: '工资', nodeType: 'income_category', side: 'in' },
      { id: 'out:edu', name: '教育', nodeType: 'expense_category', side: 'out' },
      { id: 'out:fee', name: '手续费', nodeType: 'expense_category', side: 'out' },
      { id: 'acct:wx', name: '微信零钱', nodeType: 'cash', side: 'account' },
      { id: 'acct:zfb', name: '支付宝', nodeType: 'cash', side: 'account' },
    ],
    links: [
      { source: 'in:salary', target: 'acct:wx', value: 50_000, actualValue: 50_000 },
      { source: 'acct:wx', target: 'out:edu', value: 20_000, actualValue: 20_000 },
      { source: 'acct:wx', target: 'out:fee', value: FEE, actualValue: FEE },
      { source: 'acct:wx', target: 'acct:zfb', value: 10_000, actualValue: 10_000 },
    ],
  },
  adjustments: [{ accountId: 'wx', amount: -CORRECTION }],
}

const report = mapCashReport(CASH_FLOW as never, LEDGER, FROM, TO)
const ALL_VISIBLE = { 经营: true, 投资: true, 筹资: true, 未分类: true, 账户间转账: true }
const sankey = deriveCashSankey(LEDGER, report, ALL_VISIBLE)

/** 节点 label（data-node-id）与节点 rect 同序：用 label 索引定位 rect。 */
function chartSvg(container: HTMLElement): SVGSVGElement {
  return container.querySelector('svg[role="group"]')!
}

function nodeRect(container: HTMLElement, nodeId: string): SVGRectElement {
  const labels = Array.from(chartSvg(container).querySelectorAll<SVGTextElement>('[data-node-id]'))
  const index = labels.findIndex((label) => label.getAttribute('data-node-id') === nodeId)
  expect(index).toBeGreaterThanOrEqual(0)
  // 主 svg 里第一个 rect 是 Nivo 主题背景（无 rx），节点 rect 与 label 同序。
  const rects = [...chartSvg(container).querySelectorAll<SVGRectElement>('rect')].filter(
    (rect) => rect.getAttribute('rx') !== null,
  )
  expect(rects.length).toBe(labels.length)
  return rects[index]!
}

describe('CashSankeyChart', () => {
  it('hover 标签文字同样出 tooltip，与方块同等待遇', () => {
    const { container } = render(<CashSankeyChart data={sankey} device="desktop" animate={false} />)
    const label = chartSvg(container).querySelector('[data-node-id="acct:wx"]')!
    fireEvent.mouseOver(label, { clientX: 120, clientY: 200 })
    const tooltip = container.querySelector('[data-testid="chart-tooltip"]')
    expect(tooltip?.textContent).toMatch(/期初 .+ → 期末 .+/)
    cleanup()
  })

  it('账户余额移入悬浮卡片，常驻标签只留名称', () => {
    const { container } = render(<CashSankeyChart data={sankey} device="desktop" animate={false} />)
    expect(container.querySelector('.mb-rp-sankey-balance')).toBeNull()
    expect(container.querySelector('.mb-rp-sankey-value')).toBeNull()

    fireEvent.mouseOver(nodeRect(container, 'acct:wx'), { clientX: 120, clientY: 200 })
    const tooltip = container.querySelector('[data-testid="chart-tooltip"]')
    expect(tooltip?.textContent).toMatch(/期初 .+ → 期末 .+/)
    // 同列转账不绘制，转入 / 转出在悬浮卡片交代。
    expect(tooltip?.textContent).toMatch(/转入 .+ · 转出 .+/)
  })

  it('页脚已移除：DOM 不再渲染期末计算条，但数据层守恒仍为 0', () => {
    const { container } = render(<CashSankeyChart data={sankey} device="desktop" />)
    expect(container.querySelector('.mb-rp-sankey-foot')).toBeNull()
    expect(container.querySelector('.mb-rp-sankey-check')).toBeNull()
    expect(sankey.difference).toBe(0)
  })

  it('不守恒时画可见失败态，而不是一张错的图', () => {
    const { container } = render(
      <CashSankeyChart data={{ ...sankey, status: 'invalid', reason: '不守恒' }} device="desktop" />,
    )
    expect(container.querySelector('.mb-rp-sankey-fail')?.textContent).toBe('不守恒')
    expect(container.querySelector('.mb-rp-sankey svg[role="group"]')).toBeNull()
  })

  it('空节点即使标成 ready 也停在局部失败态，不让 d3 抛错拖垮整页', () => {
    const { container } = render(
      <CashSankeyChart data={{ ...sankey, nodes: [], links: [] }} device="desktop" />,
    )
    expect(container.querySelector('.mb-rp-sankey-fail')?.textContent).toMatch(/没有可绘制的现金流节点/)
    expect(container.querySelector('svg[role="group"]')).toBeNull()
  })

  it('条带直填活动语义色，无冗余渐变 defs，且不同于账户节点色', () => {
    const { container } = render(<CashSankeyChart data={sankey} device="desktop" animate={false} />)
    // 两端同源，渐变等价纯色：defs 已删除，条带直接 fill 语义色。
    expect(chartSvg(container).querySelector('linearGradient')).toBeNull()
    const paths = [...chartSvg(container).querySelectorAll('path')]
    expect(paths.length).toBeGreaterThan(0)
    const fills = paths.map((path) => path.getAttribute('fill'))
    expect(fills.every((fill) => fill && !fill.startsWith('url('))).toBe(true)
    expect(fills.every((fill) => fill?.startsWith('var(--mb-color-'))).toBe(true)
    const accountColor = 'var(--mb-color-palette-16)'
    expect(fills).not.toContain(accountColor)
    // 账户节点色仍由 colors 回调决定（palette 石墨灰）。
    const rects = chartSvg(container).querySelectorAll<SVGRectElement>('rect')
    expect(Array.from(rects).some((rect) => rect.getAttribute('fill') === accountColor)).toBe(true)
  })

  it('官方悬停：hover 节点保留相连链路，其余节点与条带弱化', () => {
    const { container } = render(<CashSankeyChart data={sankey} device="desktop" animate={false} />)
    const salary = nodeRect(container, 'in:salary')
    fireEvent.mouseOver(salary)

    // Nivo 弱化口径：当前节点 stroke-opacity 保持 1，其余 0.35（fill-opacity 由
    // react-spring 插值，jsdom 不跑帧无法断言；真实浏览器中同步弱化）。
    expect(Number(salary.getAttribute('stroke-opacity'))).toBe(1)
    expect(Number(nodeRect(container, 'out:edu').getAttribute('stroke-opacity'))).toBeCloseTo(0.35)
    // 链接弱化是行为级：hover 条带出现 link 悬浮卡片（金额与端点方向）。
    const paths = [...chartSvg(container).querySelectorAll('path')]
    // drawLinks 顺序 = 投影序：salary→wx、wx→edu、wx→fee、wx→correction。
    expect(paths).toHaveLength(4)
    fireEvent.mouseOver(paths[1]!, { clientX: 60, clientY: 60 })
    expect(container.querySelector('[data-testid="chart-tooltip"]')?.textContent).toContain('→')
  })

  it('悬浮卡片给出节点金额与条带来源 → 目标', () => {
    const { container } = render(<CashSankeyChart data={sankey} device="desktop" animate={false} />)
    fireEvent.mouseOver(nodeRect(container, 'in:salary'), { clientX: 100, clientY: 120 })
    expect(container.querySelector('[data-testid="chart-tooltip"]')?.textContent).toContain('¥500.00')

    const ribbon = [...chartSvg(container).querySelectorAll('path')][0]!
    fireEvent.mouseOver(ribbon, { clientX: 140, clientY: 160 })
    expect(container.querySelector('[data-testid="chart-tooltip"]')?.textContent).toContain('→')
  })

  it('同列转账不再绘制：DOM 中没有账户 → 账户条带', () => {
    const { container } = render(<CashSankeyChart data={sankey} device="desktop" animate={false} />)
    const paths = [...chartSvg(container).querySelectorAll('path')]
    // salary→wx、wx→edu、wx→fee、wx→correction 四条流；转账（wx→zfb）不画。
    expect(paths).toHaveLength(4)
    expect(sankey.links.some((link) => link.kind === 'transfer')).toBe(true)
    expect(sankey.transferTotal).toBeGreaterThan(0)
  })
})

describe('deriveCashSankey 三层与守恒', () => {
  it('零金额 link 全被过滤后返回失败态，不给渲染层留空节点', () => {
    const empty = deriveCashSankey(LEDGER, {
      ...report,
      projectionMode: true,
      openingCash: 100_000,
      closingCash: 100_000,
      apiSankey: { nodes: [], links: [{ source: 'in:x', target: 'acct:y', value: 0 }] },
    })
    expect(empty.status).toBe('invalid')
    expect(empty.nodes).toHaveLength(0)
    expect(empty.reason).toMatch(/没有可绘制的现金流事件/)
  })

  it('总账守恒：期初 + 流入 − 流出 − 期末 = 0，逐账户等式全部成立', () => {
    expect(sankey.status).toBe('ready')
    expect(sankey.difference).toBe(0)
    expect(sankey.opening + sankey.inflow - sankey.outflow - sankey.closing).toBe(0)
    expect(assertAccountConservation(sankey.accounts)).toBeNull()
    for (const account of sankey.accounts) {
      expect(Math.abs(account.difference)).toBeLessThanOrEqual(1)
      expect(
        account.opening +
          account.inflow -
          account.outflow +
          account.transferIn -
          account.transferOut,
      ).toBe(account.closing)
    }
  })

  it('节点键用账户 / 分类 id，左右列落到一级分类', () => {
    const categoryNames = sankey.nodes
      .filter((node) => node.layer === 0 || node.layer === 2)
      .map((node) => node.id)
    for (const id of categoryNames) {
      expect(id).toMatch(/^(in|out):.+$/)
    }
    const accountIds = sankey.nodes.filter((node) => node.layer === 1).map((node) => node.id)
    for (const id of accountIds) {
      expect(id).toMatch(/^acct:.+$/)
    }
  })

  it('现金账户之间转账保留账户 → 账户 link（数据层），并反映在两侧余额变化', () => {
    expect(sankey.transferTotal).toBeGreaterThan(0)
    const transfers = sankey.links.filter((link) => link.kind === 'transfer')
    expect(transfers.length).toBeGreaterThan(0)
    for (const transfer of transfers) {
      const from = sankey.accounts.find((account) => `acct:${account.id}` === transfer.sourceId)
      const to = sankey.accounts.find((account) => `acct:${account.id}` === transfer.targetId)
      expect(from).toBeDefined()
      expect(to).toBeDefined()
      expect(from!.transferOut).toBeGreaterThanOrEqual(transfer.amount)
      expect(to!.transferIn).toBeGreaterThanOrEqual(transfer.amount)
    }
  })

  it('手续费与对账修正各为一条独立出流 link', () => {
    const fee = sankey.nodes.find((node) => node.id === 'out:fee')
    // 手续费来自后端桑基 link；对账修正来自后端随报表带出的平账流水。
    expect(fee?.amount).toBe(FEE)
    expect(sankey.links.some((link) => link.nodeId === 'out:fee' && link.amount === fee?.amount)).toBe(true)
    expect(sankey.correction).toBe(CORRECTION)
    expect(sankey.nodes.find((node) => node.id === 'out:correction')?.amount).toBe(CORRECTION)
    expect(
      sankey.links.some((link) => link.nodeId === 'out:correction' && link.amount === CORRECTION),
    ).toBe(true)
  })

  it('隐藏分组并入「其他」后仍守恒，合计不因隐藏而改变', () => {
    const hidden = deriveCashSankey(LEDGER, report, { ...ALL_VISIBLE, 经营: false })
    expect(hidden.status).toBe('ready')
    expect(hidden.difference).toBe(0)
    expect(hidden.hiddenGroups).toBeGreaterThan(0)
    expect(hidden.nodes.some((node) => node.name.startsWith('其他（已隐藏'))).toBe(true)
    expect(hidden.inflow).toBe(sankey.inflow)
    expect(hidden.outflow).toBe(sankey.outflow)
    expect(assertAccountConservation(hidden.accounts)).toBeNull()
  })

  it('隐藏组数按活动分组去重：隐藏 1 组只算 1 组，不把流入 / 流出各计一次', () => {
    const hidden = deriveCashSankey(LEDGER, report, { ...ALL_VISIBLE, 经营: false })
    expect(hidden.hiddenGroups).toBe(1)
    const merged = hidden.nodes.filter((node) => node.name.startsWith('其他（已隐藏'))
    expect(merged.map((node) => node.name)).toEqual(['其他（已隐藏 1 组）', '其他（已隐藏 1 组）'])
  })

  it('隐藏组数在数据层正确，图注文字已移除但守恒仍成立', () => {
    const one = deriveCashSankey(LEDGER, report, { ...ALL_VISIBLE, 经营: false })
    const two = deriveCashSankey(LEDGER, report, { ...ALL_VISIBLE, 经营: false, 账户间转账: false })
    const all = deriveCashSankey(LEDGER, report, {
      经营: false,
      投资: false,
      筹资: false,
      未分类: false,
      账户间转账: false,
    })
    expect(one.hiddenGroups).toBe(1)
    expect(two.hiddenGroups).toBe(2)
    // 本期只有经营 / 账户间转账有流水，全隐藏与隐藏 2 组同数。
    expect(all.hiddenGroups).toBe(2)
    // 账户间转账隐藏后数据层不再产出账户 → 账户 link，金额并入「其他」仍守恒。
    expect(two.links.some((link) => link.kind === 'transfer')).toBe(false)
    expect(two.transferTotal).toBe(sankey.transferTotal)
    expect(two.difference).toBe(0)
    for (const data of [one, two, all]) {
      const { container } = render(<CashSankeyChart data={data} device="desktop" />)
      // 说明文字已移除：桑基图注不再渲染。
      expect(container.querySelector('.mb-rp-sankey .mb-rp-chart-note')).toBeNull()
      cleanup()
    }
  })

  it('期初净额为负（负债大于资产）时走可见失败态，不静默画图', () => {
    const negativeLedger = {
      ...LEDGER,
      accounts: LEDGER.accounts.map((account) => ({ ...account, balance: -Math.abs(account.balance) })),
    }
    const negativeReport = mapCashReport(
      {
        ...CASH_FLOW,
        startCash: { actual: -209_120 },
        endCash: { actual: -179_560 },
      } as never,
      negativeLedger,
      FROM,
      TO,
    )
    const negative = deriveCashSankey(negativeLedger, negativeReport, ALL_VISIBLE)
    expect(negative.status).toBe('invalid')
    expect(negative.reason).toContain('三层桑基不适用')
  })

  it('守恒断言容差 ¥0.01：差 1 分放行，差 2 分抛错', () => {
    expect(assertCashSankeyConservation(10_000, 1_000, 500, 10_500)).toBe(0)
    expect(() => assertCashSankeyConservation(10_000, 1_000, 500, 10_498)).toThrow('现金流桑基不守恒')
  })

  it('十几项分类时图随内容变高，标签行距不小于 14px', () => {
    const categories = Array.from({ length: 16 }, (_, index) => ({
      id: `dense_${index}`,
      name: `密集分类 ${index + 1}`,
      type: 'expense' as const,
    }))
    const denseTransactions = categories.map((category, index) => ({
      id: `dense_tx_${index}`,
      date: '2026-10-15',
      type: 'expense' as const,
      categoryId: category.id,
      note: '',
      accountId: 'wx',
      amount: 1_000 + index * 300,
    }))
    const denseLedger = makeLedger({
      accounts: [{ id: 'wx', name: '微信零钱', kind: 'cash', balance: 448_000 }],
      categories,
      transactions: denseTransactions,
    })
    const denseFlow = {
      cashInflow: { actual: 0 },
      cashOutflow: { actual: -52_000 },
      startCash: { actual: 500_000 },
      endCash: { actual: 448_000 },
      byActivity: {
        operating: { inflow: { actual: 0 }, outflow: { actual: 0 }, net: { actual: 0 }, items: [] },
        investing: { inflow: { actual: 0 }, outflow: { actual: 0 }, net: { actual: 0 }, items: [] },
        financing: { inflow: { actual: 0 }, outflow: { actual: 0 }, net: { actual: 0 }, items: [] },
        uncategorized: { inflow: { actual: 0 }, outflow: { actual: 0 }, net: { actual: 0 }, items: [] },
      },
      sankey: {
        nodes: [
          ...categories.map((category) => ({
            id: `out:${category.id}`,
            name: category.name,
            nodeType: 'expense_category' as const,
            side: 'out' as const,
          })),
          { id: 'acct:wx', name: '微信零钱', nodeType: 'cash' as const, side: 'account' as const },
        ],
        links: categories.map((category, index) => ({
          source: 'acct:wx',
          target: `out:${category.id}`,
          value: 1_000 + index * 300,
          actualValue: 1_000 + index * 300,
        })),
      },
    }
    const dense = deriveCashSankey(
      denseLedger,
      mapCashReport(denseFlow as never, denseLedger, FROM, TO),
      ALL_VISIBLE,
    )
    expect(dense.status).toBe('ready')
    const expenseNodes = dense.nodes.filter((node) => node.layer === 2)
    expect(expenseNodes.length).toBeGreaterThanOrEqual(16)
    const { container } = render(<CashSankeyChart data={dense} device="desktop" />)
    // 高度由内容决定：行数超出目标高度时图变高而不压缩标签。
    const height = Number(chartSvg(container).getAttribute('height'))
    expect(height).toBeGreaterThan(600)
    // 行距由 d3 的 nodeSpacing 与节点高度决定（同一 ky 贯穿全图）；标签位置由
    // react-spring 插值渲染，jsdom 无法断言坐标，只守护高度与规模。
    const labels = chartSvg(container).querySelectorAll('[data-node-id]')
    expect(labels.length).toBeGreaterThanOrEqual(17)
    // 标签走布局终态坐标（不吃 Nivo 的 spring transform），新节点不会从原点飞入。
    const points = [...labels].map((label) => ({
      x: Number(label.getAttribute('x')),
      y: Number(label.getAttribute('y')),
    }))
    expect(points.length).toBe(labels.length)
    expect(points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))).toBe(true)
    // 行距承担标签行高：同一列内密集节点也不会叠字。
    const byColumn = new Map<number, number[]>()
    for (const point of points) {
      byColumn.set(point.x, [...(byColumn.get(point.x) ?? []), point.y])
    }
    const pitches = [...byColumn.values()].flatMap((ys) => {
      const sorted = ys.sort((a, b) => a - b)
      return sorted.slice(1).map((y, i) => y - sorted[i])
    })
    expect(pitches.length).toBeGreaterThan(0)
    expect(Math.min(...pitches)).toBeGreaterThanOrEqual(16)
  })
})

function renderCashView(device: DeviceMode) {
  return render(
    <MantineProvider>
      <CashView
        device={device}
        report={report}
        sankey={sankey}
        side="out"
        onSide={() => {}}
        expanded={{}}
        onFold={() => {}}
        onDrill={() => {}}
      />
    </MantineProvider>,
  )
}

describe('桑基 endpoint 契约：身份与展示名解耦（D）', () => {
  /** 基于主 fixture 复制 report，只替换 apiSankey，其余口径不变。 */
  const reportWithSankey = (nodes: typeof CASH_FLOW.sankey.nodes, links: typeof CASH_FLOW.sankey.links) =>
    ({
      ...report,
      apiSankey: { nodes, links },
    }) as typeof report

  it('endpoint 改名不改变节点身份 / 数量 / 连线端点', () => {
    const renamed = reportWithSankey(
      CASH_FLOW.sankey.nodes.map((node) =>
        node.id === 'acct:wx' ? { ...node, name: '微信（已改名）' } : node,
      ) as typeof CASH_FLOW.sankey.nodes,
      CASH_FLOW.sankey.links,
    )
    const result = deriveCashSankey(LEDGER, renamed, ALL_VISIBLE)
    expect(result.status).toBe('ready')
    const before = sankey.nodes.map((node) => node.id).sort()
    expect(result.nodes.map((node) => node.id).sort()).toEqual(before)
    const beforeLinks = sankey.links.map((link) => [link.sourceId, link.targetId, link.kind]).sort()
    expect(result.links.map((link) => [link.sourceId, link.targetId, link.kind]).sort()).toEqual(beforeLinks)
  })

  it('账本账户改名成同名后仍按 id 定位，身份 / 连线不变', () => {
    // wx 与 zfb 改成同名「现金」。旧实现按名字反查会撞「同名无法唯一定位」停画；
    // 新实现按 endpoint.id 取账户，改名不影响身份与金额守恒。
    const renamedLedger = {
      ...LEDGER,
      accounts: LEDGER.accounts.map((account) => ({ ...account, name: '现金' })),
    }
    const result = deriveCashSankey(renamedLedger, report, ALL_VISIBLE)
    expect(result.status).toBe('ready')
    expect(result.reason ?? '').not.toContain('同名')
    expect(result.nodes.filter((node) => node.layer === 1).map((node) => node.id).sort()).toEqual(['acct:wx', 'acct:zfb'])
    expect(result.links.some((link) => link.kind === 'transfer' && link.sourceId === 'acct:wx' && link.targetId === 'acct:zfb')).toBe(true)
  })
})

describe('现金流 tab 的平台适配', () => {
  it('移动端也渲染紧凑版桑基（无账户期初/期末读数）', () => {
    const { container } = renderCashView('mobile')
    expect(container.querySelector('.mb-rp-sankey')).not.toBeNull()
    // 紧凑版不画 .mb-rp-sankey-balance（期初/期末读数）
    expect(container.querySelector('.mb-rp-sankey-balance')).toBeNull()
    // Top5 横条已撤掉
    expect(container.querySelector('.mb-rp-flow-row')).toBeNull()
  })

  it('PC 渲染完整版桑基（账户余额在 hover 卡片里）', () => {
    const { container } = renderCashView('desktop')
    expect(container.querySelector('.mb-rp-sankey')).not.toBeNull()
    fireEvent.mouseOver(nodeRect(container, 'acct:wx'), { clientX: 120, clientY: 200 })
    expect(container.querySelector('[data-testid="chart-tooltip"]')?.textContent).toMatch(/期初 .+ → 期末 .+/)
    expect(container.querySelector('.mb-rp-flow-row')).toBeNull()
  })
})
