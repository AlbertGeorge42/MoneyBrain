/**
 * 总览数据模型单测（HF 第一批）
 *
 * 覆盖净资产、本月收支、储蓄率、环比、预算（含账户过滤与超支）、走势末端联动、
 * 最近流水日分组，以及记账后账本与总览数字的联动。
 */
import { describe, expect, it } from 'vitest'
import { CATEGORY_ICON_KEYS } from '@contracts/constants'
import {
  addTransaction,
  deriveBudgets,
  deriveNetWorthTrend,
  deriveOverview,
  accountGroupToneOf,
  accountToneOf,
  categoryToneOf,
  categoryColorSlots,
  getAccountIconKey,
  getCategoryIconKey,
  groupRecentTransactions,
  transactionTone,
} from '@/features/overview/model'
import {
  CATEGORY_ICON_GROUPS,
  CATEGORY_ICON_REGISTRY,
  searchCategoryIcons,
} from '@/features/overview/categoryIcons'
import { createTestLedger } from '@/test-fixtures/ledger'

describe('分类图标回退', () => {
  it('注册表与契约枚举一一对应', () => {
    expect(CATEGORY_ICON_REGISTRY.map((option) => option.key)).toEqual([...CATEGORY_ICON_KEYS])
  })

  it('图标库扩容到 60 个，且原有 13 个 key 一个不少', () => {
    const legacy = [
      'food',
      'traffic',
      'home',
      'shop',
      'fun',
      'health',
      'edu',
      'other',
      'salary',
      'inv',
      'gift',
      'refund',
      'move',
    ]
    expect(CATEGORY_ICON_REGISTRY).toHaveLength(60)
    expect(CATEGORY_ICON_REGISTRY.length - legacy.length).toBe(47)
    for (const key of legacy) {
      expect(CATEGORY_ICON_KEYS).toContain(key)
      expect(CATEGORY_ICON_REGISTRY.some((option) => option.key === key)).toBe(true)
    }
  })

  it('11 个语义分组都有图标，且每个图标都带中英文关键词', () => {
    expect(CATEGORY_ICON_GROUPS.map((group) => group.id)).toHaveLength(11)
    for (const group of CATEGORY_ICON_GROUPS) {
      expect(CATEGORY_ICON_REGISTRY.some((option) => option.group === group.id)).toBe(true)
    }
    for (const option of CATEGORY_ICON_REGISTRY) {
      expect(option.keywords.length).toBeGreaterThan(0)
    }
  })

  it('搜索支持中文与英文关键词，大小写与空查询都按预期', () => {
    const keysFor = (query: string) => searchCategoryIcons(query).map((option) => option.key)
    expect(keysFor('咖啡')).toContain('coffee')
    expect(keysFor('coffee')).toContain('coffee')
    expect(keysFor('COFFEE')).toContain('coffee')
    expect(keysFor('打车')).toContain('car')
    expect(keysFor('银行卡')).toContain('bank')
    expect(keysFor('')).toHaveLength(CATEGORY_ICON_REGISTRY.length)
    expect(keysFor('不存在的图标')).toHaveLength(0)
  })

  it('自身 iconKey 优先，其次父级 iconKey，最后交给名称映射', () => {
    const base = createTestLedger()
    expect(getCategoryIconKey(base, 'food_lunch')).toBeUndefined()

    const parentIcon = {
      ...base,
      categories: base.categories.map((category) =>
        category.id === 'food' ? { ...category, iconKey: 'gift' } : category,
      ),
    }
    expect(getCategoryIconKey(parentIcon, 'food_lunch')).toBe('gift')

    const childIcon = {
      ...parentIcon,
      categories: parentIcon.categories.map((category) =>
        category.id === 'food_lunch' ? { ...category, iconKey: 'salary' } : category,
      ),
    }
    expect(getCategoryIconKey(childIcon, 'food_lunch')).toBe('salary')
  })

  it('账户图标自身优先，未设时回退所属分组图标，都没有则 undefined', () => {
    const base = createTestLedger()
    expect(getAccountIconKey(base, 'cmb')).toBeUndefined()

    const groupIcon = {
      ...base,
      accountCategories: base.accountCategories.map((category) =>
        category.id === 'grp-cash' ? { ...category, iconKey: 'bank' } : category,
      ),
    }
    expect(getAccountIconKey(groupIcon, 'cmb')).toBe('bank')

    const accountIcon = {
      ...groupIcon,
      accounts: groupIcon.accounts.map((account) =>
        account.id === 'cmb' ? { ...account, iconKey: 'wallet' } : account,
      ),
    }
    expect(getAccountIconKey(accountIcon, 'cmb')).toBe('wallet')

    expect(getAccountIconKey(accountIcon, '不存在的账户')).toBeUndefined()
  })
})

describe('总览数字', () => {
  const ledger = createTestLedger()
  const summary = deriveOverview(ledger)

  it('净资产 = 所有账户余额之和', () => {
    expect(summary.netWorth).toBe(13_738_835)
    expect(summary.previousNetWorth).toBe(13_390_000)
    expect(summary.netWorthChangePct).toBeCloseTo(2.6, 1)
  })

  it('现金等价与投资资产按账户类型拆分', () => {
    expect(summary.liquidAssets).toBe(482_620)
    expect(summary.investmentAssets).toBe(8_645_000)
  })

  it('本月收入、支出、结余与储蓄率（关联退款冲减原侧，不计收入）', () => {
    expect(summary.income).toBe(1_850_000)
    expect(summary.expense).toBe(737_510)
    expect(summary.balance).toBe(1_112_490)
    expect(summary.savingsRate).toBeCloseTo(60.13, 1)
  })

  it('收支环比', () => {
    expect(summary.incomeChangePct).toBeCloseTo(7.45, 1)
    expect(summary.expenseChangePct).toBeCloseTo(1.3, 1)
  })
})

describe('未来记录', () => {
  const ledger = createTestLedger()
  const planned = addTransaction(ledger, {
    type: 'expense',
    categoryId: 'food',
    accountId: 'cmb',
    amount: 1_000,
    note: '计划晚餐',
    date: '2026-10-31',
  })
  const before = deriveOverview(ledger)
  const after = deriveOverview(planned)

  it('晚于今天的记录不计入总览本月收支，与流水页口径一致', () => {
    expect(after.expense).toBe(before.expense)
    expect(after.balance).toBe(before.balance)
    expect(after.income).toBe(before.income)
  })

  it('未来记录仍扣账户余额，只是不进入本月口径', () => {
    const account = planned.accounts.find((item) => item.id === 'cmb')
    const previous = ledger.accounts.find((item) => item.id === 'cmb')
    expect(account?.balance).toBe((previous?.balance ?? 0) - 1_000)
    expect(planned.transactions.find((item) => item.id === 't14')?.date).toBe('2026-10-31')
  })
})

describe('预算', () => {
  const ledger = createTestLedger()
  const budgets = deriveBudgets(ledger)

  it('本月预算总量与占比只含月度启用预算（90.4%）', () => {
    // 周度 b_traffic（¥100）与年度 b_edu（¥2,000）不再并入「本月预算」。
    expect(budgets.used).toBe(722_220)
    expect(budgets.limit).toBe(799_000)
    expect(budgets.percent).toBeCloseTo(90.4, 1)
  })

  it('账户过滤生效：餐饮只统计招商储蓄卡', () => {
    const food = budgets.rows.find((row) => row.id === 'b_food')
    expect(food?.used).toBe(28_600)
  })

  it('超支预算标记为 over，100% 归 warning', () => {
    const shop = budgets.rows.find((row) => row.id === 'b_shop')
    const home = budgets.rows.find((row) => row.id === 'b_home')
    expect(shop?.used).toBe(125_720)
    expect(shop?.level).toBe('over')
    expect(home?.level).toBe('warning')
  })
})

describe('走势与最近流水', () => {
  it('走势固定 12 个点，末端与净资产联动', () => {
    const points = deriveNetWorthTrend(13_738_835)
    expect(points).toHaveLength(12)
    expect(points[0].value).toBe(10_850_000)
    expect(points[points.length - 2].value).toBe(13_390_000)
    expect(points[points.length - 1].value).toBe(13_738_835)
  })

  it('最近流水按日期倒序并按日分组', () => {
    const groups = groupRecentTransactions(createTestLedger().transactions, 3)
    expect(groups).toHaveLength(2)
    expect(groups[0].date).toBe('2026-10-28')
    expect(groups[0].label).toBe('今天 · 2026年10月28日 周三')
    expect(groups[0].items).toHaveLength(2)
    expect(groups[1].date).toBe('2026-10-27')
  })
})

describe('记账浮层：五种类型', () => {
  const ledger = createTestLedger()
  const balanceOf = (target: typeof ledger, id: string) =>
    target.accounts.find((account) => account.id === id)?.balance ?? 0

  it('转账同时改两个账户，手续费从转出方扣', () => {
    const next = addTransaction(ledger, {
      type: 'transfer',
      categoryId: 'move',
      accountId: 'cmb',
      toAccountId: 'wx',
      amount: 20_000,
      fee: 250,
      note: '转到零钱',
    })
    expect(balanceOf(next, 'cmb')).toBe(balanceOf(ledger, 'cmb') - 20_250)
    expect(balanceOf(next, 'wx')).toBe(balanceOf(ledger, 'wx') + 20_000)
    expect(next.transactions[0].toAccountId).toBe('wx')
    expect(next.transactions[0].fee).toBe(250)
  })

  it('调整保留符号：调减直接减记余额', () => {
    const next = addTransaction(ledger, {
      type: 'adjustment',
      categoryId: 'other',
      accountId: 'cmb',
      amount: -5_000,
      note: '调减',
    })
    expect(balanceOf(next, 'cmb')).toBe(balanceOf(ledger, 'cmb') - 5_000)
    expect(next.transactions[0].amount).toBe(-5_000)
  })

  it('退款记入正向余额，自定义日期写入流水', () => {
    const next = addTransaction(ledger, {
      type: 'refund',
      categoryId: 'refund',
      accountId: 'zfb',
      amount: 3_000,
      note: '退款',
      date: '2026-10-20',
    })
    expect(balanceOf(next, 'zfb')).toBe(balanceOf(ledger, 'zfb') + 3_000)
    expect(next.transactions[0].date).toBe('2026-10-20')
  })
})

describe('记账联动', () => {
  const ledger = createTestLedger()
  const next = addTransaction(ledger, {
    type: 'expense',
    categoryId: 'food',
    accountId: 'cmb',
    amount: 10_000,
    note: '测试午餐',
  })
  const before = deriveOverview(ledger)
  const after = deriveOverview(next)
  const afterBudgets = deriveBudgets(next)

  it('新增支出从账户余额扣除，净资产同步下降', () => {
    const account = next.accounts.find((item) => item.id === 'cmb')
    expect(account?.balance).toBe(4_813_055)
    expect(after.netWorth).toBe(before.netWorth - 10_000)
  })

  it('本月支出增加、结余减少，收入不变', () => {
    expect(after.expense).toBe(before.expense + 10_000)
    expect(after.balance).toBe(before.balance - 10_000)
    expect(after.income).toBe(before.income)
  })

  it('新流水落在今天并进入餐饮预算', () => {
    expect(next.transactions[0].date).toBe('2026-10-28')
    expect(next.transactions[0].id).toBe('t14')
    const food = afterBudgets.rows.find((row) => row.id === 'b_food')
    expect(food?.used).toBe(38_600)
  })

  it('走势末端跟随记账后的净资产', () => {
    const points = deriveNetWorthTrend(after.netWorth)
    expect(points[points.length - 1].value).toBe(after.netWorth)
  })
})

describe('颜色角色语义', () => {
  it('交易类型色：五类交易各有独立 tone，退款/平账不再归入收入/支出', () => {
    const base = createTestLedger().transactions[0]
    const toneOf = (type: string, amount = 1000) =>
      transactionTone({ ...base, type: type as typeof base.type, amount })
    expect(toneOf('income')).toBe('income')
    expect(toneOf('expense')).toBe('expense')
    expect(toneOf('transfer')).toBe('transfer')
    expect(toneOf('refund')).toBe('refund')
    expect(toneOf('adjustment')).toBe('adjustment')
    expect(toneOf('adjustment', -1000)).toBe('adjustment')
  })

  it('类别身份色：二级继承一级，设置页 tone 与图表槽位同口径', () => {
    const base = createTestLedger()
    // 二级 food_lunch 与一级 food 同色（按根 id 分槽）。
    expect(categoryToneOf(base, 'food_lunch')).toBe(categoryToneOf(base, 'food'))
    // 同一根 id 在稳定分槽里得到同一槽位，与传入顺序无关。
    expect(categoryToneOf(base, 'food')).toMatch(/^palette-\d+$/)
  })

  it('账户身份色：账户跟随所属分组，与分组 tone 一致', () => {
    const base = createTestLedger()
    expect(accountToneOf(base, 'cmb')).toBe(accountGroupToneOf(base, 'grp-cash'))
    expect(accountGroupToneOf(base, 'grp-cash')).toMatch(/^palette-\d+$/)
  })
})

describe('分类自定义颜色', () => {
  it('一级显式 colorToken 覆盖自动分槽，且长期绑定分类', () => {
    const base = createTestLedger()
    const auto = categoryToneOf(base, 'food')
    const explicit: typeof base = {
      ...base,
      categories: base.categories.map((c) => (c.id === 'food' ? { ...c, colorToken: 'palette-3' } : c)),
    }
    expect(categoryToneOf(explicit, 'food')).toBe('palette-3')
    expect(categoryToneOf(explicit, 'food')).not.toBe(auto)
    // 二级继承一级的显式色。
    expect(categoryToneOf(explicit, 'food_lunch')).toBe('palette-3')
  })

  it('二级独立 colorToken 不随一级改变', () => {
    const base = createTestLedger()
    const withChild: typeof base = {
      ...base,
      categories: base.categories.map((c) =>
        c.id === 'food_lunch' ? { ...c, colorToken: 'palette-11' } : c,
      ),
    }
    expect(categoryToneOf(withChild, 'food_lunch')).toBe('palette-11')

    // 一级后来改色，二级独立色保持 palette-11。
    const changedParent: typeof withChild = {
      ...withChild,
      categories: withChild.categories.map((c) =>
        c.id === 'food' ? { ...c, colorToken: 'palette-5' } : c,
      ),
    }
    expect(categoryToneOf(changedParent, 'food')).toBe('palette-5')
    expect(categoryToneOf(changedParent, 'food_lunch')).toBe('palette-11')
  })

  it('账户分类显式色覆盖分槽，账户跟随分组', () => {
    const base = createTestLedger()
    const explicit: typeof base = {
      ...base,
      accountCategories: (base.accountCategories ?? []).map((c) =>
        c.id === 'grp-cash' ? { ...c, colorToken: 'palette-12' } : c,
      ),
    }
    expect(accountGroupToneOf(explicit, 'grp-cash')).toBe('palette-12')
    expect(accountToneOf(explicit, 'cmb')).toBe('palette-12')
  })

  it('显式色占槽：自动分类避让，同一张图内不撞色', () => {
    const base = createTestLedger()
    const explicit: typeof base = {
      ...base,
      categories: base.categories.map((c) => (c.id === 'food' ? { ...c, colorToken: 'palette-3' } : c)),
    }
    const slots = categoryColorSlots(explicit)
    const assigned = [...slots.values()]
    expect(assigned.filter((slot) => slot === 2).length).toBe(1) // 仅 food 占 palette-3
    expect(new Set(assigned).size).toBe(assigned.length) // 无重复
  })
})
