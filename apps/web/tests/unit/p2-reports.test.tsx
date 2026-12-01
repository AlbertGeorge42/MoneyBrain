/**
 * P2 #10 / #16（报表）
 *
 * #10 三个 tab 共用一套期间措辞，时点不得晚于数据截止日；
 * #16 卡片合并桶「其余 N 类」与下钻同一聚合口径；子级行只做拆分展示。
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fireEvent, render } from '@testing-library/react'
import { CompositionBars } from '@/features/reports/charts'
import { flattenTreeRows } from '@/features/reports/reportRows'
import { mapBalanceReport } from '@/features/reports/apiReports'
import {
  buildDrillFor,
  flowDrillTarget,
  type FlowTreeNode,
} from '@/features/reports/reportsModel'
import {
  clampAsOfPoint,
  formatRangeLabel,
  pointDrillRange,
} from '@/features/reports/reportsTime'
import { TODAY } from '@/features/overview/model'
import { createTestLedger } from '@/test-fixtures/ledger'

const MONTH_RANGE = { from: '2026-10-01', to: '2026-10-28' }
const MONTH_POINT = '2026-10-31'

const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

describe('报表设置直达分类抽屉：移动端全屏、toast 不压「完成」', () => {
  const reports = readFileSync(
    resolve(WEB_ROOT, 'src/features/ledger-config/ledger-config-editors.css'),
    'utf8',
  )
  const toast = readFileSync(resolve(WEB_ROOT, 'src/features/shared/toast.css'), 'utf8')

  it('中间层 380px 设置弹窗已移除，配置抽屉在移动端占满高度', () => {
    expect(reports).not.toContain('mb-rp-sheet-settings')
    expect(reports).toMatch(
      /\.mb-rp-page\[data-device='mobile'\] \.mb-set-ledger-sheet\.mb-set-sheet\s*\{[^}]*height:\s*100%/,
    )
  })

  it('抽屉打开时 toast 抬到动作区之上，不遮住底部「完成」', () => {
    expect(toast).toMatch(
      /\.mb-rp-toast-stack\.is-over-sheet\s*\{[^}]*bottom:\s*calc\(var\(--mb-touch\)/,
    )
  })
})

describe('#10 期间措辞统一', () => {
  it('资产负债时点由 Range 结束日派生，措辞与期间标签一致', () => {
    expect(formatRangeLabel(MONTH_RANGE, 'month')).toBe('2026 年 10 月 · 截至 10-28')
    expect(
      formatRangeLabel(
        { from: '2026-10-01', to: clampAsOfPoint(MONTH_POINT, TODAY) },
        'month',
      ),
    ).toBe('2026 年 10 月 · 截至 10-28')
  })

  it('时点不晚于 asOf（10-31 截到 10-28）', () => {
    expect(clampAsOfPoint('2026-10-31', TODAY)).toBe(TODAY)
    const balance = mapBalanceReport(
      {
        date: clampAsOfPoint('2026-10-31', TODAY),
        assets: { actual: 0, predicted: 0 },
        liabilities: { actual: 0, predicted: 0 },
        netWorth: { actual: 0, predicted: 0 },
        assetNodes: [],
        liabilityNodes: [],
      } as never,
      [],
      createTestLedger(),
    )
    expect(balance.point <= TODAY).toBe(true)
    expect(formatRangeLabel({ from: '2026-10-01', to: balance.point }, 'month')).toBe(
      '2026 年 10 月 · 截至 10-28',
    )
  })
})

function node(id: string, name: string, amount: number, count = 1): FlowTreeNode {
  return { id, name, amount, count, share: 0, level: 0, children: [] }
}

describe('#16 卡片「其余」合并桶与下钻同口径', () => {
  const trees = [
    node('food', '餐饮', 10_000),
    node('shop', '购物', 9_000),
    node('home', '居住', 8_000),
    node('fun', '娱乐', 7_000),
    node('edu', '教育', 6_000),
    node('health', '医疗', 3_000),
    node('transit', '交通', 2_000),
    node('other', '其他', 490),
  ]
  // 环形为一级根分类 Top 6 + 「其余」，因此 8 类时只合并最后 2 类。
  const rest = trees.slice(6)
  const restNode: FlowTreeNode = {
    id: 'rest',
    name: '其余 2 类',
    amount: 2_490,
    count: 2,
    share: 0,
    level: 0,
    children: rest.map((item) => ({ ...item, level: 1 as const, children: [] })),
    mergedIds: rest.map((item) => item.id),
  }

  it('合并桶「其余 2 类」金额与下钻同口径，不列构成说明', () => {
    const { container } = render(
      <CompositionBars
        incomeTrees={[]}
        expenseTrees={trees}
        incomeTotal={0}
        expenseTotal={trees.reduce((sum, item) => sum + item.amount, 0)}
      />,
    )
    const rows = Array.from(container.querySelectorAll('.mb-rp-compare-row'))
    const row = rows.find((item) =>
      item.querySelector('.mb-rp-compare-name')?.textContent?.includes('其余'),
    )
    // 合并桶不再叫「其他」，避免与根分类「其他 ¥2.40」重名。
    expect(row?.querySelector('.mb-rp-compare-name')?.textContent).toContain('其余 2 类')
    expect(row?.querySelector('.mb-rp-compare-hint')).toBeNull()
    expect(row?.querySelector('.mb-rp-compare-amount')?.textContent).toBe('¥24.90')
  })

  it('点进「其余」的下钻金额与被点行一致', () => {
    const drill = buildDrillFor(createTestLedger(), flowDrillTarget(restNode, 'expense'), '2026-10-01', '2026-10-28')
    expect(drill.title).toBe('其余 2 类')
    expect(drill.amount).toBe(2_490)
    expect(drill.children.reduce((sum, child) => sum + child.amount, 0)).toBe(2_490)
  })

  it('子级行只做拆分展示，不挂冗余角标', () => {
    const parent: FlowTreeNode = {
      ...node('food', '餐饮', 1_300, 2),
      share: 100,
      children: [{ ...node('lunch', '午餐', 300), level: 1 }],
    }
    // 折叠列表默认收起：只有显式展开过的父级才出子级行。
    const options = { unit: '笔' }
    expect(flattenTreeRows([parent], {}, () => {}, options).map((row) => row.cells[0])).toEqual([
      '餐饮',
    ])
    const rows = flattenTreeRows([parent], { food: true }, () => {}, options)
    expect(rows.map((row) => row.cells[0])).toEqual(['餐饮', '午餐'])
    expect(rows[1].hint).toBeUndefined()
    expect(rows[0].hint).toBeUndefined()
    // 父级金额已含子级：子级只是拆分展示，不是额外一笔。
    expect(rows[0].cells[2]).toBe('¥13.00')
    expect(rows[1].cells[2]).toBe('¥3.00')
  })

  it('卡片每一行可点，点「其余」打开与被点金额一致的下钻', () => {
    const onOpen = vi.fn()
    const { container } = render(
      <CompositionBars
        incomeTrees={[]}
        expenseTrees={trees}
        incomeTotal={0}
        expenseTotal={trees.reduce((sum, item) => sum + item.amount, 0)}
        onOpen={onOpen}
      />,
    )
    const rows = Array.from(container.querySelectorAll<HTMLButtonElement>('.mb-rp-compare-row'))
    expect(rows.every((row) => row.tagName === 'BUTTON')).toBe(true)

    const other = rows.find((row) =>
      row.querySelector('.mb-rp-compare-name')?.textContent?.includes('其余'),
    )
    expect(other).toBeDefined()
    fireEvent.click(other as HTMLButtonElement)

    expect(onOpen).toHaveBeenCalledTimes(1)
    const [openedNode, kind] = onOpen.mock.calls[0] as [FlowTreeNode, string]
    expect(kind).toBe('expense')
    expect(openedNode.id).toBe('rest')
    expect(openedNode.amount).toBe(2_490)
    expect(openedNode.mergedIds).toEqual(rest.map((item) => item.id))
  })
})


describe('时点下钻按粒度回溯一个桶', () => {
  const point = '2026-10-31'

  it('月粒度取当月、年粒度取当年、日粒度取当日、周粒度取当周', () => {
    expect(pointDrillRange(point, 'month')).toEqual({ from: '2026-10-01', to: point })
    expect(pointDrillRange(point, 'year')).toEqual({ from: '2026-01-01', to: point })
    expect(pointDrillRange(point, 'day')).toEqual({ from: point, to: point })
    expect(pointDrillRange('2026-10-28', 'week')).toEqual({ from: '2026-10-26', to: '2026-10-28' })
  })

  it('回溯区间只收桶内流水，桶外更早流水不进下钻', () => {
    const seed = createTestLedger()
    const ledgerWithHistory = {
      ...seed,
      transactions: [
        ...seed.transactions,
        { id: 'ancient', date: '2024-01-05', type: 'expense' as const, categoryId: seed.categories[0].id, accountId: seed.accounts[0].id, note: '', amount: 100 },
      ],
    }
    const range = pointDrillRange('2026-10-31', 'month')
    const drill = buildDrillFor(
      ledgerWithHistory,
      {
        type: 'account',
        title: '现金',
        amountLabel: '时点余额',
        amount: 0,
        childTitle: '',
        children: [],
        ids: [ledgerWithHistory.accounts[0].id],
      },
      range.from,
      range.to,
    )
    expect(drill.transactions.map((item) => item.id)).not.toContain('ancient')
    expect(drill.transactions.every((item) => item.date >= range.from && item.date <= range.to)).toBe(true)
  })
})
