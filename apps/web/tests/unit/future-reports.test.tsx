/**
 * 报表未来时间轴（P2 / P4）
 *
 * 覆盖：三态判定、五粒度未来上限、按粒度换算的取数窗口、
 * 时间条统一未来（无视图级禁用），以及预测端点映射回既有视图模型的口径：
 * 三来源、planned=null、无预算标注、窗口级桑基直译。
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MantineProvider } from '@mantine/core'
import type { AssetProjectionResult, CashFlowProjectionResult, IncomeExpenseProjectionResult } from '@contracts/types'
import type { Ledger } from '@/features/overview/model'
import { makeLedger } from '../helpers/ledger'
import {
  mapProjectionBalanceReport,
  mapProjectionCashReport,
  mapProjectionFlowReport,
} from '@/features/reports/apiReports'
import { deriveCashSankey } from '@/features/reports/cashSankeyModel'
import { ReportBarChart, ReportLineChart } from '@/features/reports/charts'
import { TimeBar } from '@/features/reports/TimeBar'
import {
  bucketEndOf,
  bucketStartOf,
  displayGranularityOf,
  futureHorizon,
  futureRange,
  listBuckets,
  normalizeSelection,
  pointRangeState,
  rangeState,
  resolveRange,
  shiftSelection,
  validateRange,
  type Granularity,
  type ReportTime,
} from '@/features/reports/reportsTime'

function pointWindow(point: string, today: string, gran: Granularity) {
  const from = bucketStartOf(today, gran)
  const to = bucketEndOf(point, gran)
  return { asOf: today, granularity: gran, from: from > to ? to : from, to }
}

function periodWindow(from: string, to: string, today: string, gran: Granularity) {
  return { asOf: today, granularity: gran, from, to: bucketEndOf(to, gran) }
}

const TODAY = '2026-11-06'
const WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

function renderWrapped(node: ReactNode) {
  return render(<MantineProvider>{node}</MantineProvider>)
}

function balanceOf(assets: number, liabilities: number) {
  return { assets, liabilities, netWorth: assets - liabilities }
}

function accountOf(
  accountId: string,
  name: string,
  type: 'asset' | 'liability',
  actual: number,
  committed: number,
  planned: number,
  extra: { categoryId?: string; categoryName?: string; isInvestment?: boolean } = {},
) {
  return {
    accountId,
    name,
    type,
    categoryId: extra.categoryId ?? '',
    categoryName: extra.categoryName ?? '',
    isInvestment: extra.isInvestment ?? false,
    actual,
    committed,
    planned,
    total: actual + committed + planned,
    hasFutureEvents: committed !== 0 || planned !== 0,
    valuationNote: extra.isInvestment ? ('transfer_schedule_only' as const) : null,
  }
}

function projectionFixture(): AssetProjectionResult {
  const actual = balanceOf(4_000_00, 100_00)
  const committed = balanceOf(0, 0)
  const planned = balanceOf(600_00, 0)
  return {
    asOf: TODAY,
    granularity: 'month',
    start: '2026-12-01',
    end: '2027-01-31',
    bucketCount: 2,
    base: actual,
    points: [
      {
        granularity: 'month',
        label: '2026-12',
        start: '2026-12-01',
        end: '2026-12-31',
        date: '2026-12-31',
        actual,
        planned,
        committed,
        total: balanceOf(4_600_00, 100_00),
        covered: [],
        accounts: [
          accountOf('a1', '现金', 'asset', 1_000_00, 0, 0, { categoryId: 'cat-cash' }),
          accountOf('a2', '投资', 'asset', 3_000_00, 0, 600_00, {
            categoryId: 'cat-inv',
            isInvestment: true,
          }),
          accountOf('a4', '闲置', 'asset', 0, 0, 0, { categoryId: 'cat-cash' }),
          accountOf('a3', '信用卡', 'liability', 100_00, 0, 0, { categoryId: 'cat-credit' }),
        ],
        categories: [],
      },
    ],
  }
}

function flowOf(actual: number, planned: number, committed: number) {
  return { actual, planned, committed, total: actual + planned + committed }
}

function incomeExpenseFixture(): IncomeExpenseProjectionResult {
  return {
    asOf: TODAY,
    granularity: 'month',
    start: '2026-12-01',
    end: '2027-01-31',
    bucketCount: 2,
    income: flowOf(200_00, 100_00, 80_00),
    expense: flowOf(0, 40_00, 80_00),
    balance: flowOf(200_00, 60_00, 0),
    incomeCategoryDetails: [
      {
        categoryId: 'cat-salary',
        name: '工资',
        hasChildren: false,
        sort: 0,
        actual: 200_00,
        committed: 80_00,
        planned: 100_00,
        total: 380_00,
        hasBudget: true,
        count: 0,
      },
    ],
    expenseCategoryDetails: [
      {
        categoryId: 'cat-food',
        name: '餐饮',
        hasChildren: false,
        sort: 0,
        actual: 0,
        committed: 80_00,
        planned: null,
        total: 80_00,
        hasBudget: false,
        count: 0,
      },
      {
        categoryId: 'cat-rent',
        name: '房租',
        hasChildren: false,
        sort: 1,
        actual: 0,
        committed: 0,
        planned: 40_00,
        total: 40_00,
        hasBudget: true,
        count: 0,
      },
    ],
    points: [
      {
        granularity: 'month',
        label: '2026-12',
        start: '2026-12-01',
        end: '2026-12-31',
        date: '2026-12-31',
        income: flowOf(200_00, 100_00, 80_00),
        expense: flowOf(0, 40_00, 80_00),
        balance: flowOf(200_00, 60_00, 0),
        covered: [],
      },
    ],
  }
}

function cashActivityFixture() {
  const item = (
    categoryId: string,
    categoryName: string,
    type: string,
    direction: string,
    actual: number,
    committed: number,
    planned: number | null,
  ) => ({
    categoryId,
    categoryName,
    parentId: null,
    level: 1,
    type,
    direction,
    actual,
    committed,
    planned,
    total: actual + committed + (planned ?? 0),
  })
  return {
    operating: {
      inflow: flowOf(200_00, 100_00, 80_00),
      outflow: flowOf(0, 40_00, 80_00),
      net: flowOf(200_00, 60_00, 0),
      items: [
        item('cat-salary', '工资', 'income', 'in', 200_00, 80_00, 100_00),
        item('cat-rent', '房租', 'expense', 'out', 0, -80_00, -40_00),
      ],
    },
    investing: {
      inflow: flowOf(0, 0, 0),
      outflow: flowOf(0, 0, 80_00),
      net: flowOf(0, 0, -80_00),
      items: [item('cat-buy', '证券买入', 'transfer', 'out', 0, 0, -80_00)],
    },
    financing: {
      inflow: flowOf(0, 0, 0),
      outflow: flowOf(0, 0, 0),
      net: flowOf(0, 0, 0),
      items: [],
    },
    uncategorized: {
      inflow: flowOf(0, 0, 0),
      outflow: flowOf(0, 0, 0),
      net: flowOf(0, 0, 0),
      items: [],
    },
  }
}

function cashFixture(): CashFlowProjectionResult {
  return {
    asOf: TODAY,
    granularity: 'month',
    start: '2026-12-01',
    end: '2027-01-31',
    bucketCount: 2,
    startCash: 5_000_00,
    endCash: 5_180_00,
    cashInflow: flowOf(200_00, 100_00, 80_00),
    cashOutflow: flowOf(0, 40_00, 160_00),
    netCashFlow: flowOf(200_00, 60_00, -80_00),
    byActivity: cashActivityFixture(),
    sankey: {
      nodes: [
        { id: 'in:salary', name: '工资', nodeType: 'income_category' as const, side: 'in' as const },
        { id: 'acct:a1', name: '现金', nodeType: 'cash' as const, side: 'account' as const },
        { id: 'out:rent', name: '房租', nodeType: 'expense_category' as const, side: 'out' as const },
        { id: 'out:nct:sec', name: '证券买入', nodeType: 'non_cash_target' as const, side: 'out' as const },
      ],
      links: [
        { source: 'in:salary', target: 'acct:a1', value: 380_00 },
        { source: 'acct:a1', target: 'out:rent', value: 120_00 },
        { source: 'acct:a1', target: 'out:nct:sec', value: 80_00 },
      ],
    },
    covered: [],
    points: [
      {
        granularity: 'month',
        label: '2026-12',
        start: '2026-12-01',
        end: '2026-12-31',
        date: '2026-12-31',
        inflow: flowOf(200_00, 100_00, 80_00),
        outflow: flowOf(0, 40_00, 160_00),
        net: flowOf(200_00, 60_00, -80_00),
        startCash: 5_000_00,
        endCash: 5_180_00,
        covered: [],
      },
    ],
  }
}

function ledgerFixture(): Ledger {
  return makeLedger({
    accounts: [
      { id: 'a1', name: '现金', kind: 'cash', balance: 1_000_00, categoryId: 'cat-cash' },
      { id: 'a2', name: '投资', kind: 'investment', balance: 3_000_00, categoryId: 'cat-inv' },
      { id: 'a3', name: '信用卡', kind: 'credit', balance: -100_00, categoryId: 'cat-credit' },
    ],
  })
}

describe('未来时间轴：三态与上限', () => {
  it('已发生 / 混合 / 全未来按今天判定', () => {
    expect(rangeState('2026-10-01', '2026-11-06', TODAY)).toBe('past')
    expect(rangeState('2026-11-01', '2026-11-30', TODAY)).toBe('mixed')
    expect(rangeState('2026-12-01', '2027-01-31', TODAY)).toBe('future')
    expect(pointRangeState('2026-11-30', TODAY, 'month')).toBe('mixed')
    expect(pointRangeState('2026-12-31', TODAY, 'month')).toBe('future')
  })

  it('五粒度未来上限按后端规则：日 3 月 / 周 6 月 / 月 12 月 / 季 12 季 / 年 3 年', () => {
    expect(futureHorizon(TODAY, 'day')).toBe('2027-02-06')
    expect(futureHorizon(TODAY, 'week')).toBe('2027-05-06')
    expect(futureHorizon(TODAY, 'month')).toBe('2027-11-30')
    expect(futureHorizon(TODAY, 'quarter')).toBe('2029-12-31')
    expect(futureHorizon(TODAY, 'year')).toBe('2029-12-31')
    expect(futureRange(TODAY, 3)).toEqual({ from: '2026-12-01', to: '2027-02-28' })
    expect(futureRange(TODAY, 12)).toEqual({ from: '2026-12-01', to: '2027-11-30' })
  })

  it('五种粒度都允许未来，各自按上限校验', () => {
    expect(validateRange('2026-11-07', '2027-02-06', 'day', TODAY).ok).toBe(true)
    expect(validateRange('2026-11-07', '2027-02-07', 'day', TODAY).ok).toBe(false)
    expect(validateRange('2026-11-09', '2027-05-06', 'week', TODAY).ok).toBe(true)
    expect(validateRange('2026-11-09', '2027-05-08', 'week', TODAY).ok).toBe(false)
    expect(validateRange('2026-12-01', '2027-01-31', 'month', TODAY).ok).toBe(true)
    expect(validateRange('2026-12-01', '2027-12-31', 'month', TODAY).ok).toBe(false)
    expect(validateRange('2027-01-01', '2029-12-31', 'quarter', TODAY).ok).toBe(true)
    expect(validateRange('2027-01-01', '2030-01-01', 'quarter', TODAY).ok).toBe(false)
    expect(validateRange('2027-01-01', '2029-12-31', 'year', TODAY).ok).toBe(true)
    expect(validateRange('2027-01-01', '2030-01-01', 'year', TODAY).ok).toBe(false)
  })

  it('周桶按 ISO 周一切分并输出 YYYY-Www 标签', () => {
    expect(listBuckets('2026-11-06', '2026-11-20', 'week')).toEqual([
      { key: '2026-11-02', label: '2026-W45', from: '2026-11-02', to: '2026-11-08' },
      { key: '2026-11-09', label: '2026-W46', from: '2026-11-09', to: '2026-11-15' },
      { key: '2026-11-16', label: '2026-W47', from: '2026-11-16', to: '2026-11-22' },
    ])
  })

  it('选择范围按起止分别对齐到新粒度的完整自然周期', () => {
    const selection = { from: '2026-10-15', to: '2026-11-20' }
    expect(resolveRange(selection, 'day', TODAY)).toEqual(selection)
    expect(resolveRange(selection, 'week', TODAY)).toEqual({
      from: '2026-10-12',
      to: '2026-11-22',
    })
    expect(resolveRange(selection, 'month', TODAY)).toEqual({
      from: '2026-10-01',
      to: '2026-11-30',
    })
    expect(resolveRange(selection, 'quarter', TODAY)).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    })
    expect(resolveRange(selection, 'year', TODAY)).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    })
  })

  it('粒度往返不修改原始选择，dateRange 完全一致', () => {
    const selection = { from: '2026-10-01', to: '2026-11-30' }
    const time: ReportTime = {
      gran: 'month',
      selectionRange: selection,
      preset: null,
    }
    const year = { ...time, gran: 'year' as const }
    const back = { ...year, gran: 'month' as const }
    expect(year.selectionRange).toBe(selection)
    expect(resolveRange(time.selectionRange, time.gran, TODAY)).toEqual(
      resolveRange(back.selectionRange, back.gran, TODAY),
    )
    expect(resolveRange(year.selectionRange, year.gran, TODAY)).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
    })
  })

  it('手动改期规范化为当前粒度的完整自然周期', () => {
    expect(normalizeSelection('2026-08-15', '2026-10-02', 'month')).toEqual({
      from: '2026-08-01',
      to: '2026-10-31',
    })
    expect(normalizeSelection('2026-11-20', '2026-10-15', 'day')).toEqual({
      from: '2026-10-15',
      to: '2026-11-20',
    })
  })

  it('周期导航按当前粒度移动整个范围，保持周期数量', () => {
    expect(shiftSelection({ from: '2026-10-01', to: '2026-11-30' }, 'month', -1)).toEqual({
      from: '2026-09-01',
      to: '2026-10-31',
    })
    expect(shiftSelection({ from: '2026-04-01', to: '2026-09-30' }, 'quarter', -1)).toEqual({
      from: '2026-01-01',
      to: '2026-06-30',
    })
    expect(shiftSelection({ from: '2025-01-01', to: '2026-12-31' }, 'year', -1)).toEqual({
      from: '2024-01-01',
      to: '2025-12-31',
    })
  })

  it('资产负债统计时点取 Range 结束日对应的粒度桶末', () => {
    expect(resolveRange({ from: '2026-10-15', to: '2026-10-15' }, 'month', TODAY).to).toBe('2026-10-31')
    expect(resolveRange({ from: '2026-11-01', to: TODAY }, 'month', TODAY).to).toBe('2026-11-30')
    expect(resolveRange({ from: '2027-01-15', to: '2027-02-10' }, 'quarter', TODAY).to).toBe('2027-03-31')
    expect(resolveRange({ from: '2026-10-31', to: '2026-10-31' }, 'day', TODAY).to).toBe('2026-10-31')
  })

  it('自然周期超出未来上限时只裁剪派生范围', () => {
    const selection = { from: '2030-01-01', to: '2030-12-31' }
    expect(resolveRange(selection, 'year', TODAY)).toEqual({
      from: '2029-12-31',
      to: '2029-12-31',
    })
    expect(selection).toEqual({ from: '2030-01-01', to: '2030-12-31' })
  })

  it('边界日期：月末、闰日、跨月周、跨年周与季末', () => {
    expect(normalizeSelection('2026-01-31', '2026-01-31', 'month')).toEqual({
      from: '2026-01-01',
      to: '2026-01-31',
    })
    expect(normalizeSelection('2028-02-29', '2028-02-29', 'month')).toEqual({
      from: '2028-02-01',
      to: '2028-02-29',
    })
    expect(normalizeSelection('2027-02-28', '2027-02-28', 'day')).toEqual({
      from: '2027-02-28',
      to: '2027-02-28',
    })
    expect(normalizeSelection('2026-12-31', '2026-12-31', 'quarter')).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
    })
    expect(resolveRange({ from: '2026-11-30', to: '2026-12-06' }, 'week')).toEqual({
      from: '2026-11-30',
      to: '2026-12-06',
    })
    expect(resolveRange({ from: '2026-12-28', to: '2027-01-03' }, 'week')).toEqual({
      from: '2026-12-28',
      to: '2027-01-03',
    })
  })

  it('单桶按层级映射自动向下细化：年/季到月、月/周到日、日不变', () => {
    const year = displayGranularityOf({ from: '2026-01-01', to: '2026-12-31' }, 'year')
    expect(year).toMatchObject({ gran: 'month', from: '2026-01-01', to: '2026-12-31', refined: true })
    expect(listBuckets(year.from, year.to, year.gran)).toHaveLength(12)

    const quarter = displayGranularityOf({ from: '2026-10-01', to: '2026-12-31' }, 'quarter')
    expect(quarter).toMatchObject({ gran: 'month', from: '2026-10-01', to: '2026-12-31', refined: true })
    expect(listBuckets(quarter.from, quarter.to, quarter.gran)).toHaveLength(3)

    const month = displayGranularityOf({ from: '2026-11-01', to: '2026-11-30' }, 'month')
    expect(month).toMatchObject({ gran: 'day', from: '2026-11-01', to: '2026-11-30', refined: true })
    expect(listBuckets(month.from, month.to, month.gran)).toHaveLength(30)

    const week = displayGranularityOf({ from: '2026-11-09', to: '2026-11-15' }, 'week')
    expect(week).toMatchObject({ gran: 'day', from: '2026-11-09', to: '2026-11-15', refined: true })
    expect(listBuckets(week.from, week.to, week.gran)).toHaveLength(7)

    const day = displayGranularityOf({ from: '2026-11-15', to: '2026-11-15' }, 'day')
    expect(day).toMatchObject({ gran: 'day', from: '2026-11-15', to: '2026-11-15', refined: false })
  })

  it('细化后不套默认窗口：闰年 2 月 29 天完整展示，且不改原始选择', () => {
    const leap = displayGranularityOf({ from: '2028-02-01', to: '2028-02-29' }, 'month')
    expect(leap).toEqual({ gran: 'day', from: '2028-02-01', to: '2028-02-29', refined: true })
    expect(listBuckets(leap.from, leap.to, leap.gran)).toHaveLength(29)
  })

  it('多桶整段展示用户范围，不做窗口截断', () => {
    const cases: [Granularity, string, string][] = [
      ['day', '2026-01-01', '2026-11-30'],
      ['week', '2026-01-05', '2026-11-29'],
      ['month', '2024-01-01', '2026-11-30'],
      ['quarter', '2024-01-01', '2026-12-31'],
      ['year', '2010-01-01', '2026-12-31'],
    ]
    for (const [gran, from, to] of cases) {
      expect(displayGranularityOf({ from, to }, gran)).toEqual({ gran, from, to, refined: false })
    }
    expect(listBuckets('2026-01-01', '2026-11-30', 'day')).toHaveLength(334)
  })

  it('未来细化超上限时退回统计粒度', () => {
    const future = displayGranularityOf(
      { from: '2027-11-01', to: '2027-11-30' },
      'month',
      TODAY,
    )
    expect(future).toEqual({
      gran: 'month',
      from: '2027-11-01',
      to: '2027-11-30',
      refined: false,
    })
  })

  it('桶标签三处同口径：日 = 完整日期', () => {
    expect(listBuckets('2026-11-15', '2026-11-15', 'day')[0].label).toBe('2026-11-15')
    expect(listBuckets('2026-11-09', '2026-11-15', 'week')[0].label).toBe('2026-W46')
    expect(listBuckets('2026-11-01', '2026-11-30', 'month')[0].label).toBe('2026-11')
    expect(listBuckets('2026-10-01', '2026-12-31', 'quarter')[0].label).toBe('2026-Q4')
    expect(listBuckets('2026-01-01', '2026-12-31', 'year')[0].label).toBe('2026')
  })

  it('资产负债走势映射保留三条线的资产 / 负债 / 净资产', () => {
    const report = mapProjectionBalanceReport(projectionFixture(), ledgerFixture())
    expect(report.trend[0]).toMatchObject({
      label: '2026-12',
      assets: expect.any(Number),
      liabilities: expect.any(Number),
      netWorth: expect.any(Number),
    })
  })

  it('资产负债折线图渲染三条独立折线', () => {
    const points = [{ label: '2026-11', value: 1 }]
    const { container } = renderWrapped(
      <ReportLineChart
        device="desktop"
        title="资产负债走势"
        ariaLabel="总资产、总负债、净资产走势"
        series={[
          { label: '总资产', tone: 'assets', points },
          { label: '总负债', tone: 'liabilities', points },
          { label: '净资产', tone: 'net', points },
        ]}
      />,
    )
    // Nivo 原生点锚点：三条线各有身份，不靠自建 class。
    for (const id of ['总资产', '总负债', '净资产']) {
      expect(container.querySelector(`[data-testid^="line.point.${id}."]`)).toBeTruthy()
    }
    expect(screen.getByText('总资产')).toBeTruthy()
    expect(screen.getByText('总负债')).toBeTruthy()
    expect(screen.getByText('净资产')).toBeTruthy()
  })

  it('资产负债走势可切换资产 / 负债 / 全部，只改图表不改数据', () => {
    const points = [{ label: '2026-11', value: 1 }]
    const { container } = renderWrapped(
      <ReportLineChart
        device="desktop"
        title="资产负债走势"
        ariaLabel="总资产、总负债、净资产走势"
        switchable
        series={[
          { label: '总资产', tone: 'assets', points },
          { label: '总负债', tone: 'liabilities', points },
          { label: '净资产', tone: 'net', points },
        ]}
      />,
    )
    expect(screen.getByRole('radiogroup', { name: '资产负债走势系列' })).toBeTruthy()
    const ids = () => [...container.querySelectorAll('[data-testid^="line.point."]')]
      .map((el) => el.getAttribute('data-testid')!.split('.')[2])
    expect(new Set(ids())).toEqual(new Set(['总资产', '总负债', '净资产']))
    fireEvent.click(screen.getByRole('radio', { name: '资产' }))
    expect(new Set(ids())).toEqual(new Set(['总资产']))
    expect(screen.queryByText('总负债')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: '负债' }))
    expect(new Set(ids())).toEqual(new Set(['总负债']))
    fireEvent.click(screen.getByRole('radio', { name: '全部' }))
    expect(new Set(ids())).toEqual(new Set(['总资产', '总负债', '净资产']))
  })

  it('单线面积色跟随所选系列，不再固定用强调色', () => {
    const points = [
      { label: '2026-10', value: 1 },
      { label: '2026-11', value: 2 },
    ]
    const { container } = renderWrapped(
      <ReportLineChart
        device="desktop"
        title="资产负债走势"
        ariaLabel="总资产、总负债、净资产走势"
        switchable
        series={[
          { label: '总资产', tone: 'assets', points },
          { label: '总负债', tone: 'liabilities', points },
          { label: '净资产', tone: 'net', points },
        ]}
      />,
    )
    // Nivo 原生 area path：多线不画面积；单线面积 fill 跟随该线的 tone 语义色。
    const areaFill = () => [...container.querySelectorAll('svg path')]
      .map((p) => p.getAttribute('fill') || p.style.fill)
      .find((fill) => fill && fill.startsWith('var(--mb-color-'))
    fireEvent.click(screen.getByRole('radio', { name: '全部' }))
    expect(areaFill()).toBeUndefined()
    fireEvent.click(screen.getByRole('radio', { name: '负债' }))
    expect(areaFill()).toBe('var(--mb-color-expense)')
    fireEvent.click(screen.getByRole('radio', { name: '资产' }))
    expect(areaFill()).toBe('var(--mb-color-income)')
  })

  it('收支柱状图可切换支出 / 收入 / 全部，并有 hover 标签', () => {
    const { container } = renderWrapped(
      <ReportBarChart
        device="desktop"
        title="收支走势"
        ariaLabel="本期收支走势"
        switchable
        series={[
          { label: '2026-11', income: 100, expense: 40 },
          { label: '2026-12', income: 120, expense: 50 },
        ]}
      />,
    )
    expect(screen.getByRole('radiogroup', { name: '收支走势系列' })).toBeTruthy()
    const bars = (key: string) => container.querySelectorAll(`[data-testid^="bar.item.${key}."]`)
    expect(bars('income')).toHaveLength(2)
    expect(bars('expense')).toHaveLength(2)

    fireEvent.mouseEnter(bars('income')[0])
    const tip = () => [...document.querySelectorAll('div')].find((el) => el.textContent?.includes('¥1.00') && el.textContent?.includes('收入'))?.textContent ?? ''
    expect(tip()).toContain('收入')
    expect(tip()).toContain('支出')

    fireEvent.click(screen.getByRole('radio', { name: '支出' }))
    expect(bars('income')).toHaveLength(0)
    expect(bars('expense')).toHaveLength(2)
    fireEvent.mouseEnter(bars('expense')[1])
    const tip2 = () => [...document.querySelectorAll('div')].find((el) => el.textContent?.includes('¥0.50') && el.textContent?.includes('支出'))?.textContent ?? ''
    expect(tip2()).toContain('支出')
    fireEvent.click(screen.getByRole('radio', { name: '全部' }))
    expect(bars('income')).toHaveLength(2)
  })

  it('季桶按自然季切分并输出 YYYY-Qn 标签', () => {
    expect(listBuckets('2026-08-01', '2026-12-31', 'quarter')).toEqual([
      { key: '2026-07-01', label: '2026-Q3', from: '2026-07-01', to: '2026-09-30' },
      { key: '2026-10-01', label: '2026-Q4', from: '2026-10-01', to: '2026-12-31' },
    ])
    expect(futureHorizon(TODAY, 'quarter')).toBe('2029-12-31')
  })
})

describe('未来窗口换算：按当前粒度', () => {
  it('资产负债时点从今天所在桶起算，止于所选桶末', () => {
    expect(pointWindow('2026-11-30', TODAY, 'month')).toEqual({
      asOf: TODAY,
      granularity: 'month',
      from: '2026-11-01',
      to: '2026-11-30',
    })
    expect(pointWindow('2026-12-31', TODAY, 'month')).toEqual({
      asOf: TODAY,
      granularity: 'month',
      from: '2026-11-01',
      to: '2026-12-31',
    })
    expect(pointWindow('2026-11-07', TODAY, 'day')).toEqual({
      asOf: TODAY,
      granularity: 'day',
      from: '2026-11-06',
      to: '2026-11-07',
    })
    expect(pointWindow('2026-11-08', TODAY, 'week')).toEqual({
      asOf: TODAY,
      granularity: 'week',
      from: '2026-11-02',
      to: '2026-11-08',
    })
    expect(pointWindow('2029-12-31', TODAY, 'year')).toEqual({
      asOf: TODAY,
      granularity: 'year',
      from: '2026-01-01',
      to: '2029-12-31',
    })
  })

  it('期间窗口保留用户 from，止对齐到当前粒度桶末', () => {
    expect(periodWindow('2026-11-01', '2027-01-31', TODAY, 'month')).toEqual({
      asOf: TODAY,
      granularity: 'month',
      from: '2026-11-01',
      to: '2027-01-31',
    })
    expect(periodWindow('2026-12-01', '2027-03-31', TODAY, 'month')).toEqual({
      asOf: TODAY,
      granularity: 'month',
      from: '2026-12-01',
      to: '2027-03-31',
    })
    expect(periodWindow('2026-11-02', '2026-11-15', TODAY, 'week')).toEqual({
      asOf: TODAY,
      granularity: 'week',
      from: '2026-11-02',
      to: '2026-11-15',
    })
    expect(periodWindow('2026-11-06', '2026-11-20', TODAY, 'day')).toEqual({
      asOf: TODAY,
      granularity: 'day',
      from: '2026-11-06',
      to: '2026-11-20',
    })
  })
})

describe('时间条：未来统一、无视图级禁用', () => {
  const futureTime: ReportTime = {
    gran: 'month',
    selectionRange: { from: '2026-12-01', to: '2026-12-31' },
    preset: 'nextMonth',
  }

  it('月粒度未来区间显示「全未来」状态', () => {
    renderWrapped(
      <TimeBar
        device="desktop"
        time={futureTime}
        today={TODAY}
        onChange={() => undefined}
        onToast={() => undefined}
      />,
    )
    expect(screen.getByText('全未来')).toBeTruthy()
    expect(screen.getByText('周')).toBeTruthy()
  })

  it('三态标记对所有视图常驻，不再按视图隐藏', () => {
    renderWrapped(
      <TimeBar
        device="desktop"
        time={futureTime}
        today={TODAY}
        onChange={() => undefined}
        onToast={() => undefined}
      />,
    )
    expect(screen.getByText('全未来')).toBeTruthy()
  })

  it('粒度切换只更新状态，不弹复述状态的提示', () => {
    const changes: ReportTime[] = []
    const toasts: string[] = []
    renderWrapped(
      <TimeBar
        device="desktop"
        time={futureTime}
        today={TODAY}
        onChange={(next) => changes.push(next)}
        onToast={(message) => toasts.push(message)}
      />,
    )
    fireEvent.click(screen.getByText('周'))
    expect(changes).toHaveLength(1)
    expect(changes[0].gran).toBe('week')
    expect(toasts).toEqual([])
  })
})

describe('资产负债预测映射：账户明细与三来源', () => {
  it('账户行来自账户层，负债正数，0 元账户只计入提示', () => {
    const report = mapProjectionBalanceReport(projectionFixture(), ledgerFixture())
    // 顺序沿用后端账户层（即设置顺序），不再按金额降序重排。
    expect(report.assets.map((row) => [row.name, row.amount])).toEqual([
      ['现金', 1_000_00],
      ['投资', 3_600_00],
    ])
    expect(report.liabilities.map((row) => [row.name, row.amount])).toEqual([['信用卡', 100_00]])
    expect(report.zeroAccountCount).toBe(1)
    expect(report.assetTotal).toBe(4_600_00)
    expect(report.netWorth).toBe(4_500_00)
    expect(report.trend.map((point) => point.label)).toEqual(['2026-12'])
  })

  it('指标行按三来源拆开，不用 0 冒充预算来源', () => {
    const report = mapProjectionBalanceReport(projectionFixture(), ledgerFixture())
    const assetMetric = report.metrics.find((metric) => metric.label === '总资产')
    expect(assetMetric?.prediction?.split).toContain('已发生')
    expect(assetMetric?.prediction?.split).toContain('按预算计划')
    expect(assetMetric?.prediction?.split).toContain('已排定')
    expect(assetMetric?.prediction?.split).toContain('合计')
  })
})

describe('收支预测映射：分类明细与无预算标注', () => {
  it('分类金额取 total，预测部分 = total − actual', () => {
    const report = mapProjectionFlowReport(incomeExpenseFixture())
    expect(report.income).toBe(380_00)
    expect(report.expense).toBe(120_00)
    expect(report.balance).toBe(260_00)
    expect(report.incomeTrees[0].amount).toBe(380_00)
    expect(report.incomeTrees[0].predicted).toBe(180_00)
    expect(report.incomeTrees[0].noBudget).toBeUndefined()
  })

  it('planned=null 的分类标「无预算」，笔数取后端 detail', () => {
    const report = mapProjectionFlowReport(incomeExpenseFixture())
    const food = report.expenseTrees.find((node) => node.name === '餐饮')
    expect(food?.noBudget).toBe(true)
    expect(food?.predicted).toBe(80_00)
    expect(food?.count).toBe(0)
  })

  it('逐桶走势按桶内发生额输出，不累计', () => {
    const report = mapProjectionFlowReport(incomeExpenseFixture())
    expect(report.series).toEqual([{ label: '2026-12', income: 380_00, expense: 120_00 }])
  })
})

describe('现金流预测映射：活动分组、三来源与桑基直译', () => {
  it('活动分组按方向拆分，第二列说明分类数而非笔数', () => {
    const report = mapProjectionCashReport(cashFixture(), '2026-12-01', '2027-01-31')
    expect(report.inflowGroups.map((group) => [group.name, group.total])).toEqual([['经营', 380_00]])
    expect(report.outflowGroups.map((group) => [group.name, group.total])).toEqual([
      ['经营', 120_00],
      ['投资', 80_00],
    ])
    expect(report.inflowGroups[0].meta).toBe('1 个分类')
    expect(report.outflowGroups[1].meta).toBe('1 个分类')
    expect(report.operatingNet).toBe(260_00)
    expect(report.investingNet).toBe(-80_00)
    expect(report.closingCash).toBe(5_180_00)
  })

  it('窗口级桑基直接消费后端 link，不再用账本回放校验', () => {
    const report = mapProjectionCashReport(cashFixture(), '2026-12-01', '2027-01-31')
    const sankey = deriveCashSankey(ledgerFixture(), report, {})
    expect(sankey.status).toBe('ready')
    expect(sankey.opening).toBe(5_000_00)
    expect(sankey.closing).toBe(5_180_00)
    expect(sankey.inflow).toBe(380_00)
    expect(sankey.outflow).toBe(200_00)
    expect(sankey.difference).toBe(0)
    // 现金 → 非现金目标属于流出，不是账户间转账；transferTotal 只统计现金账户之间。
    expect(sankey.transferTotal).toBe(0)
    expect(sankey.nodes).toHaveLength(4)
    expect(sankey.links.map((link) => [link.sourceId, link.targetId])).toEqual([
      ['in:salary', 'acct:a1'],
      ['acct:a1', 'out:rent'],
      ['acct:a1', 'out:nct:sec'],
    ])
    expect(sankey.links[2].kind).toBe('flow')
  })
})

describe('查询参数只使用派生日期范围', () => {
  const apiReports = readFileSync(resolve(WEB_ROOT, 'src/features/reports/apiReports.ts'), 'utf8')

  it('Query Key 与 API 参数使用 from/to，不携带原始选择范围', () => {
    expect(apiReports).not.toContain('selectionRange')
    expect(apiReports).toContain("queryKey: ['hf', 'report', 'flow', from, to, gran, includeExcluded]")
    expect(apiReports).toContain('getIncomeExpense(from, to, true, includeExcluded, gran)')
    expect(apiReports).toContain('getInvestmentAnalysis(from, to)')
  })

  it('图表样式只有一份：Nivo theme 复用基础面/字 token 与语义色', () => {
    const theme = readFileSync(resolve(WEB_ROOT, 'src/styles/theme/nivoTheme.ts'), 'utf8')
    expect(theme).toMatch(/background:\s*'var\(--mb-color-surface-raised\)'/)
    expect(theme).toMatch(/color:\s*'var\(--mb-color-text-primary\)'/)
    expect(theme).toMatch(/case 'liabilities':\s*return 'var\(--mb-color-expense\)'/)
    const tokens = readFileSync(resolve(WEB_ROOT, 'src/styles/theme/theme-tokens.ts'), 'utf8')
    expect(tokens).not.toContain('--mb-color-float-')
    // 旧 feature 私有折线样式已删除，样式不再两处漂移。
    const reportCss = readFileSync(resolve(WEB_ROOT, 'src/features/reports/report-charts.css'), 'utf8')
    expect(reportCss).not.toContain('.mb-rp-chart-area--liabilities')
    expect(reportCss).not.toContain('.mb-rp-chart-tooltip-row')
  })

  it('浮层复用基础面/字 token，旧 chart-tooltip 与 float 别名零残留', () => {
    // 图表 tooltip 样式已统一到 nivoTheme；此处只守 toast 与旧名零残留。
    const toast = readFileSync(resolve(WEB_ROOT, 'src/features/shared/toast.css'), 'utf8')
    expect(toast).toMatch(/var\(--mb-color-surface-raised\)/)
    expect(toast).toMatch(/var\(--mb-color-text-primary\)/)
    for (const rel of [
      'src/styles/theme/nivoTheme.ts',
      'src/features/reports/report-charts.css',
      'src/features/overview/overview.css',
      'src/features/shared/toast.css',
    ]) {
      const source = readFileSync(resolve(WEB_ROOT, rel), 'utf8')
      expect(source).not.toContain('--mb-color-chart-tooltip-')
      expect(source).not.toContain('--mb-color-float-')
    }
    const tokens = readFileSync(resolve(WEB_ROOT, 'src/styles/theme/theme-tokens.ts'), 'utf8')
    expect(tokens).not.toContain('--mb-color-chart-tooltip-')
    expect(tokens).not.toContain('--mb-color-float-')
  })

  it('图表专用序列请求只用派生窗口，不进入主报告缓存键', () => {
    expect(apiReports).toContain("'flow-chart'")
    expect(apiReports).toContain('getIncomeExpense(window.from, window.to, true, includeExcluded, gran)')
    const page = readFileSync(resolve(WEB_ROOT, 'src/features/reports/ReportsPage.tsx'), 'utf8')
    expect(page).toContain('const point = dateRange.to')
    expect(page).toContain('displayGranularityOf(dateRange, time.gran, anchor)')
    // 汇总与分类树沿用主报告，只替换柱状图序列。
    expect(page).toContain('series: resolvedSeries ?? flow.series')
    expect(page).not.toContain('pointAnchor')
    expect(page).not.toContain('WINDOW_SPAN')
  })
})
