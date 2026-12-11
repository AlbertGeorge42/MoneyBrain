import { describe, it, expect, vi, beforeEach } from 'vitest'
import { importTransactionsFromCsv } from '../../src/services/import/transaction-import.service.js'
import {
  createImportSummaryCollector,
  readXlsxTables,
  readXlsxTransactionRecords,
  toImportFileSummary,
} from '../../src/services/import/shared.js'

vi.mock('../../src/prisma.js', () => {
  const mockPrisma = {
    $transaction: vi.fn((callback) => callback(mockPrisma)),
    account: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      update: vi.fn(),
    },
    accountCategory: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
      create: vi.fn(),
    },
    transactionCategory: {
      findFirst: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      update: vi.fn(),
    },
    investmentAssetClass: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    transaction: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn(),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
      deleteMany: vi.fn(),
    },
    budget: { deleteMany: vi.fn() },
    investmentAllocationItem: { deleteMany: vi.fn() },
    investmentAllocationSnapshot: { deleteMany: vi.fn() },
  }

  return {
    prisma: mockPrisma,
  }
})

import { prisma } from '../../src/prisma.js'
import { csvBuffer } from '../helpers/csv.js'
import { xlsxBuffer } from '../helpers/xlsx.js'

const mockPrisma = prisma as any

const IMPORT_CSV_HEADER = ['ID', '时间', '分类', '二级分类', '类型', '金额', '币种', '账户1', '账户2', '备注', '已报销', '手续费', '优惠券', '记账者', '账单标记', '标签', '账单图片', '关联账单']

const makeCsvBuffer = (rows: string[][]): Buffer =>
  csvBuffer(rows, { header: IMPORT_CSV_HEADER })

describe('import.service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // ensureTransferCategory 修复脏 cashFlowType / 别名时走 repo.update；
    // 默认回显传入字段，让修复路径返回可用的分类行。
    mockPrisma.transactionCategory.update.mockImplementation(({ where, data }: any) =>
      Promise.resolve({ id: where.id, ...data }))
  })

  describe('importTransactionsFromCsv', () => {
    it('导入层只写数据，清空由编排层负责', async () => {
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockResolvedValue({
        id: 'acc-1',
        type: 'asset',
        categoryId: 'acat-1',
      })
      mockPrisma.accountCategory.findFirst.mockResolvedValue({
        id: 'acat-1',
        name: '资产',
        type: 'asset',
        parentId: null,
      })
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockResolvedValue({
        id: 'tcat-1',
        name: '餐饮',
        type: 'expense',
        parentId: null,
      })

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(1)
      expect(mockPrisma.transaction.createMany).toHaveBeenCalled()
      // 清空由编排层（smart-import）在同一事务里统一执行，
      // 导入层不再自己清空——否则预览无法整体回滚。
      expect(mockPrisma.transaction.deleteMany).not.toHaveBeenCalled()
      expect(mockPrisma.budget.deleteMany).not.toHaveBeenCalled()
      expect(mockPrisma.investmentAllocationSnapshot.deleteMany).not.toHaveBeenCalled()
    })

    it('优惠券只存展示值，不从支出金额扣减；浮点尾差四舍五入到分', async () => {
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockResolvedValue({
        id: 'acc-1',
        type: 'asset',
        categoryId: 'acat-1',
      })
      mockPrisma.accountCategory.findFirst.mockResolvedValue({
        id: 'acat-1',
        name: '资产',
        type: 'asset',
        parentId: null,
      })
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockResolvedValue({
        id: 'tcat-1',
        name: '餐饮',
        type: 'expense',
        parentId: null,
      })

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '736.43', 'CNY', '现金', '', '', '', '0', '30', '', '', '', '', ''],
        ['csv2', '2025/1/16 10:00:00', '餐饮', '', '支出', '53.43', 'CNY', '现金', '', '', '', '0', '9.969999999999999', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(2)
      const rows = mockPrisma.transaction.createMany.mock.calls[0][0].data
      // 金额是实付值：736.43 / 53.43 原样保留，优惠券不参与扣减
      expect(rows[0].amount).toBe(73643n)
      expect(rows[0].coupon).toBe(3000n)
      expect(rows[1].amount).toBe(5343n)
      // 浮点尾差归一为 9.97，不再整行丢弃
      expect(rows[1].coupon).toBe(997n)
    })

    it('负债账户先出普通交易后出还款交易时应该修正账户类型', async () => {
      let accountIdCounter = 0
      mockPrisma.account.findFirst.mockResolvedValue(null)

      mockPrisma.account.create.mockImplementation(({ data }: any) => {
        accountIdCounter++
        return Promise.resolve({
          id: `acc-${accountIdCounter}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      })

      mockPrisma.account.update.mockImplementation(({ data }: any) => {
        return Promise.resolve({
          id: 'acc-1',
          name: '信用卡A',
          type: data.type,
          categoryId: data.categoryId,
        })
      })

      mockPrisma.accountCategory.findFirst.mockResolvedValue({
        id: 'acat-1',
        name: '资产',
        type: 'asset',
        parentId: null,
      })

      mockPrisma.transactionCategory.findFirst.mockResolvedValue({
        id: 'tcat-1',
        name: '餐饮',
        type: 'expense',
        parentId: null,
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) => {
        return Promise.resolve({ id: `tx-${Date.now()}`, ...data })
      })

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '200', 'CNY', '信用卡A', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv2', '2025/1/16 10:00:00', '还款', '', '还款', '500', 'CNY', '储蓄卡', '信用卡A', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(2)

      const createCalls = mockPrisma.account.create.mock.calls as any[]
      const accountTypes = createCalls.map((c: any) => c[0].data.type)
      expect(accountTypes).toContain('asset')
      expect(accountTypes).toContain('asset')

      expect(mockPrisma.account.update).toHaveBeenCalledTimes(1)
      const updateCall = (mockPrisma.account.update.mock.calls as any[])[0]
      expect(updateCall[0].data.type).toBe('liability')
      expect(updateCall[0].where.id).toBe('acc-1')
    })

    it('负债账户先出还款交易后出普通交易时应保持负债类型', async () => {
      let accountIdCounter = 0
      mockPrisma.account.findFirst.mockResolvedValue(null)

      mockPrisma.account.create.mockImplementation(({ data }: any) => {
        accountIdCounter++
        return Promise.resolve({
          id: `acc-${accountIdCounter}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      })

      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        return Promise.resolve({
          id: where.type === 'liability' ? 'lcat-1' : 'acat-1',
          name: where.type === 'liability' ? '负债' : '资产',
          type: where.type,
          parentId: null,
        })
      })

      mockPrisma.transactionCategory.findFirst.mockResolvedValue({
        id: 'tcat-1',
        name: '还款',
        type: 'transfer',
        parentId: null,
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) => {
        return Promise.resolve({ id: `tx-${Date.now()}`, ...data })
      })

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '还款', '', '还款', '500', 'CNY', '储蓄卡', '信用卡A', '', '', '0', '0', '', '', '', '', ''],
        ['csv2', '2025/1/16 10:00:00', '餐饮', '', '支出', '200', 'CNY', '信用卡A', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(2)
      expect(mockPrisma.account.update).not.toHaveBeenCalled()

      const createCalls = mockPrisma.account.create.mock.calls as any[]
      const creditCardCreate = createCalls.find((c: any) => c[0].data.name === '信用卡A')
      expect(creditCardCreate[0].data.type).toBe('liability')
    })

    it('普通 asset 账户不应被错误修改', async () => {
      let accountIdCounter = 0
      mockPrisma.account.findFirst.mockResolvedValue(null)

      mockPrisma.account.create.mockImplementation(({ data }: any) => {
        accountIdCounter++
        return Promise.resolve({
          id: `acc-${accountIdCounter}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      })

      mockPrisma.accountCategory.findFirst.mockResolvedValue({
        id: 'acat-1',
        name: '资产',
        type: 'asset',
        parentId: null,
      })

      mockPrisma.transactionCategory.findFirst.mockResolvedValue({
        id: 'tcat-1',
        name: '餐饮',
        type: 'expense',
        parentId: null,
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) => {
        return Promise.resolve({ id: `tx-${Date.now()}`, ...data })
      })

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv2', '2025/1/15 11:00:00', '餐饮', '', '支出', '100', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(2)
      expect(mockPrisma.account.update).not.toHaveBeenCalled()
    })

    it('账户已在 DB 中存在且类型不匹配时应该更新', async () => {
      mockPrisma.account.findFirst.mockResolvedValue({
        id: 'existing-acc',
        name: '信用卡A',
        type: 'asset',
        categoryId: 'acat-1',
      })

      mockPrisma.account.update.mockImplementation(({ data }: any) => {
        return Promise.resolve({
          id: 'existing-acc',
          name: '信用卡A',
          type: data.type,
          categoryId: data.categoryId,
        })
      })

      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        return Promise.resolve({
          id: where.type === 'liability' ? 'lcat-1' : 'acat-1',
          name: where.type === 'liability' ? '负债' : '资产',
          type: where.type,
          parentId: null,
        })
      })

      mockPrisma.transactionCategory.findFirst.mockResolvedValue({
        id: 'tcat-1',
        name: '还款',
        type: 'transfer',
        parentId: null,
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) => {
        return Promise.resolve({ id: `tx-${Date.now()}`, ...data })
      })

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '还款', '', '还款', '500', 'CNY', '储蓄卡', '信用卡A', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(1)
      expect(mockPrisma.account.update).toHaveBeenCalledTimes(1)
      const updateCall = (mockPrisma.account.update.mock.calls as any[])[0]
      expect(updateCall[0].data.type).toBe('liability')
    })

    it('当 category1 为空、category2 为"餐饮"时，不应创建空名父分类', async () => {
      // 模拟完全空的 DB
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })

      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))

      // 交易分类查不到任何东西
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)

      const createdCategories: any[] = []
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => {
        createdCategories.push(data)
        return Promise.resolve({ id: `tcat-${createdCategories.length}`, ...data })
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tx-${Math.random()}`, ...data })
      )

      // CSV 中只有"二级分类"为"餐饮"，"分类"留空
      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '', '餐饮', '支出', '100', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(1)

      // 关键断言：不应该创建空名父分类
      // 创建的分类中，name 不能为空字符串
      for (const cat of createdCategories) {
        expect(cat.name).not.toBe('')
      }

      // 也不应创建两个分类（一个空父 + 一个子），只应创建"餐饮"这一个
      const expenseCreates = createdCategories.filter(c => c.type === 'expense')
      expect(expenseCreates.length).toBe(1)
      expect(expenseCreates[0].name).toBe('餐饮')
      // 应该是顶层分类（无父分类）
      expect(expenseCreates[0].parentId).toBeNull()
    })

    it('transfer 行应正确解析账户后再决定分类（还款 vs 借款 vs 转账）', async () => {
      // 准备：储蓄卡（asset）和信用卡（asset）两个账户
      const accountMap: Record<string, any> = {}
      mockPrisma.account.findFirst.mockImplementation(({ where }: any) => {
        return Promise.resolve(accountMap[where.name] || null)
      })
      mockPrisma.account.create.mockImplementation(({ data }: any) => {
        const acc = {
          id: `acc-${data.name}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        }
        accountMap[data.name] = acc
        return Promise.resolve(acc)
      })
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)

      const createdCategories: any[] = []
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => {
        createdCategories.push(data)
        return Promise.resolve({ id: `tcat-${createdCategories.length}`, ...data })
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tx-${Math.random()}`, ...data })
      )

      // 测试1: 储蓄卡 → 信用卡（应识别为"还款"，对应 type=transfer + toAccount=liability）
      // 但 credit card 现在是 asset 类型，所以先创建为 asset
      // 关键：先出普通行（让信用卡先被创建为 asset），再出还款行（应触发账户类型修正为 liability）
      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '200', 'CNY', '信用卡A', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv2', '2025/1/16 10:00:00', '还款', '', '还款', '500', 'CNY', '储蓄卡', '信用卡A', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(2)

      // 创建的 transfer 类型分类中应有"还款"
      const transferCreates = createdCategories.filter(c => c.type === 'transfer')
      const names = transferCreates.map(c => c.name)
      expect(names).toContain('还款')
    })

    it('转账分类落库修复：DB 中 cashFlowType 错误的转账分类在导入时纠正', async () => {
      // 导入器与普通新建 / 编辑共用 ensureTransferCategory：
      // 找到同名转账分类但活动归属错误时，应 update 修正为 domain 固定值。
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `acc-${data.name}`, name: data.name, type: data.type, categoryId: data.categoryId }))
      mockPrisma.accountCategory.findFirst.mockResolvedValue({
        id: 'acat-1', name: '资产', type: 'asset', parentId: null,
      })
      // DB 里已有「转账」分类，但 cashFlowType 被写成 investing（脏数据）。
      mockPrisma.transactionCategory.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(where.name === '转账' && where.type === 'transfer'
          ? { id: 'tcat-dirty', name: '转账', type: 'transfer', parentId: null, cashFlowType: 'investing' }
          : null))
      mockPrisma.transactionCategory.findUnique.mockResolvedValue({ rev: 1, vv: null })
      mockPrisma.transaction.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tx-${Math.random()}`, ...data }))

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '账户互转', '', '转账', '500', 'CNY', '储蓄卡', '微信', '', '', '0', '0', '', '', '', '', ''],
      ])
      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(1)
      // 普通转账活动归属由 domain 固定为 operating，脏值 investing 应被纠正。
      expect(mockPrisma.transactionCategory.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'tcat-dirty' },
          data: expect.objectContaining({ name: '转账', cashFlowType: 'operating' }),
        }),
      )
    })

    it('新分类的 sort 应该是递增的且不重复（内存 sort 计数器）', async () => {
      // 模拟完全空的 DB
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })

      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))

      // 关键：只有当 name 匹配时返回 null（即不在 DB 中），其他返回 null
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)

      const createdCategories: any[] = []
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => {
        createdCategories.push(data)
        return Promise.resolve({ id: `tcat-${createdCategories.length}`, ...data })
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tx-${Math.random()}`, ...data })
      )

      // 多次创建不同顶层 expense 分类，应有递增的 sort
      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv2', '2025/1/15 11:00:00', '交通', '', '支出', '30', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv3', '2025/1/15 12:00:00', '购物', '', '支出', '100', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv4', '2025/1/15 13:00:00', '娱乐', '', '支出', '80', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv5', '2025/1/15 14:00:00', '工资', '', '收入', '5000', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv6', '2025/1/15 15:00:00', '奖金', '', '收入', '1000', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(6)

      // 收集 expense 类型顶层分类的 sort
      const expenseTopLevel = createdCategories
        .filter(c => c.type === 'expense' && c.parentId === null)
        .sort((a, b) => a.sort - b.sort)
      expect(expenseTopLevel.map(c => c.name)).toEqual(['餐饮', '交通', '购物', '娱乐'])

      // sort 应该是 1, 2, 3, 4（严格递增）
      expect(expenseTopLevel.map(c => c.sort)).toEqual([1, 2, 3, 4])

      // income 类型顶层分类
      const incomeTopLevel = createdCategories
        .filter(c => c.type === 'income' && c.parentId === null)
        .sort((a, b) => a.sort - b.sort)
      expect(incomeTopLevel.map(c => c.name)).toEqual(['工资', '奖金'])
      // sort 应该是 1, 2
      expect(incomeTopLevel.map(c => c.sort)).toEqual([1, 2])
    })

    it('同一分类在多次出现时只创建一次（缓存命中不再查 SQL）', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        return Promise.resolve(null)
      })

      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))

      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)

      const createdCategories: any[] = []
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => {
        createdCategories.push(data)
        return Promise.resolve({ id: `tcat-${createdCategories.length}`, ...data })
      })

      mockPrisma.transaction.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tx-${Math.random()}`, ...data })
      )

      // 5 行都用同一个分类"餐饮"
      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv2', '2025/1/15 11:00:00', '餐饮', '', '支出', '30', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv3', '2025/1/15 12:00:00', '餐饮', '', '支出', '100', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv4', '2025/1/15 13:00:00', '餐饮', '', '支出', '80', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
        ['csv5', '2025/1/15 14:00:00', '餐饮', '', '支出', '60', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(5)

      // 关键断言：只创建了 1 个分类（缓存命中，不再查 SQL）
      const expenseCreates = createdCategories.filter(c => c.type === 'expense')
      expect(expenseCreates.length).toBe(1)
      expect(expenseCreates[0].name).toBe('餐饮')
      expect(expenseCreates[0].sort).toBe(1)
    })

    it('账单标记为「不计收支」的行解析为 excludeFromIncomeExpense=true，普通行为 false', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })

      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))

      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => ({
        id: `tcat-${data.name}`,
        ...data,
      }))

      const csv = makeCsvBuffer([
        // 带首尾空格的「不计收支」也应识别（trim 容错）
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '200', 'CNY', '现金', '', '', '', '0', '0', '', ' 不计收支 ', '', '', ''],
        // 普通行：无标记 → false
        ['csv2', '2025/1/16 10:00:00', '交通', '', '支出', '50', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(2)

      const createManyCalls = mockPrisma.transaction.createMany.mock.calls as any[]
      expect(createManyCalls).toHaveLength(1)
      const data = createManyCalls[0][0].data as any[]
      expect(data).toHaveLength(2)
      expect(data[0].excludeFromIncomeExpense).toBe(true)
      expect(data[1].excludeFromIncomeExpense).toBe(false)
    })

    it('退款行继承原交易的「不计收支」标记', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })

      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))

      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => ({
        id: `tcat-${data.name}`,
        ...data,
      }))

      const csv = makeCsvBuffer([
        // 原交易：账单标记为「不计收支」
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '200', 'CNY', '现金', '', '', '', '0', '0', '', '不计收支', '', '', ''],
        // 退款行自身无标记，但应继承原交易的 excludeFromIncomeExpense=true
        ['csv2', '2025/1/16 10:00:00', '餐饮', '', '退款', '200', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', 'csv1'],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(2)

      const createManyCalls = mockPrisma.transaction.createMany.mock.calls as any[]
      // 第一次 createMany 是普通交易，第二次是退款交易
      expect(createManyCalls).toHaveLength(2)
      const refundData = createManyCalls[1][0].data as any[]
      expect(refundData).toHaveLength(1)
      expect(refundData[0].type).toBe('refund')
      expect(refundData[0].relatedTransactionId).toBeTruthy()
      expect(refundData[0].excludeFromIncomeExpense).toBe(true)
    })

    it('退款行找不到原交易时回退到自身解析值', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })

      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))

      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => ({
        id: `tcat-${data.name}`,
        ...data,
      }))

      // 关联账单指向不存在的 csv9：原交易不在本次导入中
      const csv = makeCsvBuffer([
        ['csv2', '2025/1/16 10:00:00', '餐饮', '', '退款', '200', 'CNY', '现金', '', '', '', '0', '0', '', '不计收支', '', '', 'csv9'],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(1)

      const createManyCalls = mockPrisma.transaction.createMany.mock.calls as any[]
      expect(createManyCalls).toHaveLength(1)
      const refundData = createManyCalls[0][0].data as any[]
      expect(refundData).toHaveLength(1)
      expect(refundData[0].type).toBe('refund')
      expect(refundData[0].relatedTransactionId).toBeNull()
      expect(refundData[0].excludeFromIncomeExpense).toBe(true)
    })
    it('调整行保留方向且不创建交易分类', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))

      const csv = makeCsvBuffer([
        ['adj1', '2025/1/15 10:00:00', '', '', '调整', '-100', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(1)

      const data = (mockPrisma.transaction.createMany.mock.calls[0][0].data as any[])[0]
      expect(data.type).toBe('adjustment')
      expect(data.amount).toBe(-10000n)
      expect(data.categoryId).toBeNull()
      expect(mockPrisma.transactionCategory.create).not.toHaveBeenCalled()
    })

    it('备份还原保留负号金额，用户 CSV 导入仍按正数归一', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => ({
        id: `tcat-${data.name}`,
        ...data,
      }))

      // 历史脏数据：支出金额为负，备份还原必须原样回来
      const csv = makeCsvBuffer([
        ['neg1', '2026-11-05 00:00:00', '餐饮', '', '支出', '-28.00', 'CNY', '钱包', '', '生产冷启动', '', '0', '0', '', '', '', '', ''],
      ])

      await importTransactionsFromCsv(csv, mockPrisma)
      const normalized = (mockPrisma.transaction.createMany.mock.calls[0][0].data as any[])[0]
      expect(normalized.amount).toBe(2800n)

      await importTransactionsFromCsv(csv, mockPrisma, undefined, { amountSign: 'preserve' })
      const preserved = (mockPrisma.transaction.createMany.mock.calls[1][0].data as any[])[0]
      expect(preserved.amount).toBe(-2800n)
    })

    it('同名多分类节点时按规范规则选父节点，不再被最后一个同名节点覆盖', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.type === 'liability'
            ? { id: 'lcat-1', name: '负债', type: 'liability', parentId: null }
            : { id: 'acat-1', name: '资产', type: 'asset', parentId: null }
        )
      )
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          id: `acc-${data.name}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      )

      // 两个同名「餐饮」根：root-real 有子分类（真实在用），root-empty 是空壳。
      // 数组顺序刻意为「真实根在前、空壳在后」，旧实现 last-wins 会选空壳。
      mockPrisma.transactionCategory.findMany.mockResolvedValueOnce([
        { id: 'root-real', name: '餐饮', type: 'expense', parentId: null, sort: 9, createdAt: new Date('2025-02-01') },
        { id: 'child-existing', name: '外卖', type: 'expense', parentId: 'root-real', sort: 1, createdAt: new Date('2025-02-02') },
        { id: 'root-empty', name: '餐饮', type: 'expense', parentId: null, sort: 1, createdAt: new Date('2025-01-01') },
      ])
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)

      const createdCategories: any[] = []
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => {
        createdCategories.push(data)
        return Promise.resolve({ id: `tcat-${createdCategories.length}`, ...data })
      })

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '新子类', '支出', '50', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(1)
      expect(createdCategories).toHaveLength(1)
      expect(createdCategories[0].name).toBe('新子类')
      // 规范节点规则：子节点更多者优先 → root-real，而不是数组最后的 root-empty
      expect(createdCategories[0].parentId).toBe('root-real')
      expect(createdCategories[0].parentId).not.toBe('root-empty')
    })

    it('ensureDefaultCategory 按 name+type 取「资产」根，不借用第一个资产分类「现金」', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          // 旧实现只按 type 查会先拿到「现金」；新实现带 name 时必须拿到「资产」
          if (where.name === '资产') {
            return Promise.resolve({ id: 'acat-asset', name: '资产', type: 'asset', parentId: null })
          }
          return Promise.resolve({ id: 'acat-cash', name: '现金', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          id: `acc-${data.name}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      )
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tcat-${data.name}`, ...data })
      )

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '新账户', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(1)

      const accountCreate = mockPrisma.account.create.mock.calls.find(
        (call: any) => call[0].data.name === '新账户'
      )
      expect(accountCreate[0].data.categoryId).toBe('acat-asset')
      expect(accountCreate[0].data.categoryId).not.toBe('acat-cash')
    })

    it('ensureDefaultCategory 查不到 name+type 时新建同名顶层分类，不借用其他分类', async () => {
      mockPrisma.accountCategory.findFirst.mockResolvedValue(null)
      mockPrisma.accountCategory.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `acat-${data.name}`, ...data })
      )
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          id: `acc-${data.name}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      )
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tcat-${data.name}`, ...data })
      )

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '新账户', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(1)

      const createdCategoryNames = mockPrisma.accountCategory.create.mock.calls.map(
        (call: any) => call[0].data.name
      )
      expect(createdCategoryNames).toContain('资产')
      const accountCreate = mockPrisma.account.create.mock.calls.find(
        (call: any) => call[0].data.name === '新账户'
      )
      expect(accountCreate[0].data.categoryId).toBe('acat-资产')
    })

    it('同名资产/负债账户并存时按 type 精确命中，还款目标落到负债账户', async () => {
      mockPrisma.account.findMany.mockResolvedValueOnce([
        { id: 'acc-asset', name: '信用卡A', type: 'asset', categoryId: 'acat-1', sort: 1, createdAt: new Date('2025-01-01'), category: { isInvestment: false } },
        { id: 'acc-liability', name: '信用卡A', type: 'liability', categoryId: 'lcat-1', sort: 2, createdAt: new Date('2025-01-02'), category: { isInvestment: false } },
      ])
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          id: `acc-${data.name}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      )
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.type === 'liability'
            ? { id: 'lcat-1', name: '负债', type: 'liability', parentId: null }
            : { id: 'acat-1', name: '资产', type: 'asset', parentId: null }
        )
      )
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tcat-${data.name}`, ...data })
      )

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '还款', '', '还款', '500', 'CNY', '储蓄卡', '信用卡A', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)
      expect(result.imported).toBe(1)

      const data = (mockPrisma.transaction.createMany.mock.calls[0][0].data as any[])[0]
      expect(data.toAccountId).toBe('acc-liability')
      expect(data.toAccountId).not.toBe('acc-asset')
      // 精确命中后不应再触发类型纠偏
      expect(mockPrisma.account.update).not.toHaveBeenCalled()
    })

    it('同名资产/负债账户并存且行内无类型信息时，明确跳过并给出原因，不猜账户', async () => {
      mockPrisma.account.findMany.mockResolvedValueOnce([
        { id: 'acc-asset', name: '信用卡A', type: 'asset', categoryId: 'acat-1', sort: 1, createdAt: new Date('2025-01-01'), category: { isInvestment: false } },
        { id: 'acc-liability', name: '信用卡A', type: 'liability', categoryId: 'lcat-1', sort: 2, createdAt: new Date('2025-01-02'), category: { isInvestment: false } },
      ])
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.type === 'liability'
            ? { id: 'lcat-1', name: '负债', type: 'liability', parentId: null }
            : { id: 'acat-1', name: '资产', type: 'asset', parentId: null }
        )
      )

      const summary = createImportSummaryCollector()
      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '信用卡A', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma, summary)
      expect(result.imported).toBe(0)
      expect(result.skipped).toBe(1)

      const issues = toImportFileSummary(summary).skippedRows
      expect(issues).toHaveLength(1)
      expect(issues[0].rowNumber).toBe(2)
      expect(issues[0].reason).toContain('同时存在资产与负债两个同名账户')
      expect(issues[0].raw['账户1']).toBe('信用卡A')
    })

    it('解析失败行不再静默丢弃：记录行号/原因/原值，并统计自动修正行数', async () => {
      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          id: `acc-${data.name}`,
          name: data.name,
          type: data.type,
          categoryId: data.categoryId,
        })
      )
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) =>
        Promise.resolve(
          where.type === 'liability'
            ? { id: 'lcat-1', name: '负债', type: 'liability', parentId: null }
            : { id: 'acat-1', name: '资产', type: 'asset', parentId: null }
        )
      )
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) =>
        Promise.resolve({ id: `tcat-${data.name}`, ...data })
      )

      const summary = createImportSummaryCollector()
      const csv = makeCsvBuffer([
        // 第 2 行：合法，优惠券带浮点尾差 → 自动修正 1 行
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '53.43', 'CNY', '现金', '', '', '', '0', '9.969999999999999', '', '', '', '', ''],
        // 第 3 行：优惠券列非法 → 解析阶段跳过
        ['csv2', '2025/1/16 10:00:00', '餐饮', '', '支出', '20', 'CNY', '现金', '', '', '', '0', 'abc', '', '', '', '', ''],
        // 第 4 行：时间非法 → 入库解析阶段跳过
        ['csv3', '不是日期', '餐饮', '', '支出', '30', 'CNY', '现金', '', '', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma, summary)
      expect(result.imported).toBe(1)
      expect(result.skipped).toBe(2)

      const fileSummary = toImportFileSummary(summary)
      expect(fileSummary.skippedRows).toHaveLength(2)
      expect(fileSummary.skippedRows[0].rowNumber).toBe(3)
      expect(fileSummary.skippedRows[0].reason).toContain('金额格式无效')
      expect(fileSummary.skippedRows[0].raw['优惠券']).toBe('abc')
      expect(fileSummary.skippedRows[1].rowNumber).toBe(4)
      expect(fileSummary.skippedRows[1].reason).toContain('时间无法解析')
      expect(fileSummary.autoFixedRows).toBe(1)
    })

    it('重复导入同一 CSV 源 ID 时应跳过，不重复插入', async () => {
      mockPrisma.accountCategory.findFirst.mockImplementation(({ where }: any) => {
        if (where.type === 'asset' && where.parentId === null) {
          return Promise.resolve({ id: 'acat-1', name: '资产', type: 'asset', parentId: null })
        }
        if (where.type === 'liability' && where.parentId === null) {
          return Promise.resolve({ id: 'lcat-1', name: '负债', type: 'liability', parentId: null })
        }
        return Promise.resolve(null)
      })

      mockPrisma.account.findFirst.mockResolvedValue(null)
      mockPrisma.account.create.mockImplementation(({ data }: any) => ({
        id: `acc-${data.name}`,
        name: data.name,
        type: data.type,
        categoryId: data.categoryId,
      }))
      mockPrisma.transactionCategory.findFirst.mockResolvedValue(null)
      mockPrisma.transactionCategory.create.mockImplementation(({ data }: any) => ({
        id: `tcat-${data.name}`,
        ...data,
      }))
      mockPrisma.transaction.findMany.mockResolvedValue([
        { id: 'existing-tx', importKey: 'csv:csv1' },
      ])

      const csv = makeCsvBuffer([
        ['csv1', '2025/1/15 10:00:00', '餐饮', '', '支出', '100', 'CNY', '现金', '', '午饭', '', '0', '0', '', '', '', '', ''],
      ])

      const result = await importTransactionsFromCsv(csv, mockPrisma)

      expect(result.imported).toBe(0)
      expect(result.skipped).toBe(1)
      expect(mockPrisma.transaction.createMany).not.toHaveBeenCalled()
    })
  })
})

describe('钱迹 xlsx 交易记录归一', () => {
  const QIANJI_HEADER = [
    '账单ID', '交易时间', '一级分类', '二级分类', '收支', '金额(元)',
    '账户', '转入账户', '说明', '手续费(元)', '优惠券(元)', '账单标记',
  ]

  it('别名表头归一到交易 CSV 契约名，单元格按列位置还原', async () => {
    const file = await xlsxBuffer([{
      name: '账单',
      rows: [
        QIANJI_HEADER,
        ['qj-1', new Date(Date.UTC(2026, 0, 15, 10, 30, 0)), '餐饮', '三餐', '支出', 12.34, '支付宝', '', '午饭', 0.5, '', ''],
      ],
    }])

    const [table] = await readXlsxTables(file)
    expect(table!.headers.slice(0, 9)).toEqual([
      'ID', '时间', '分类', '二级分类', '类型', '金额', '账户1', '账户2', '备注',
    ])
    expect(table!.rows[0]).toMatchObject({
      ID: 'qj-1',
      时间: '2026-01-15 10:30:00',
      类型: '支出',
      金额: '12.34',
      账户1: '支付宝',
      备注: '午饭',
      手续费: '0.5',
    })
  })

  it('CSV 契约原名优先，别名只在缺列时兜底', async () => {
    const file = await xlsxBuffer([{
      name: '账单',
      rows: [
        ['时间', '类型', '收支', '金额', '账户1'],
        ['2026-01-16 08:00:00', '收入', '支出', '9.99', '微信'],
      ],
    }])

    const records = await readXlsxTransactionRecords(file)
    expect(records[0]).toMatchObject({ 类型: '收入', 金额: '9.99', 账户1: '微信' })
  })

  it('跳过说明页，定位到带交易表头的工作表', async () => {
    const file = await xlsxBuffer([
      { name: '说明', rows: [['导出口径'], ['钱迹导出账单']] },
      { name: '账单', rows: [QIANJI_HEADER, ['qj-2', '2026-02-01 09:00:00', '交通', '', '支出', '6', '现金', '', '地铁', '', '', '']] },
    ])

    const records = await readXlsxTransactionRecords(file)
    expect(records).toHaveLength(1)
    expect(records[0]?.ID).toBe('qj-2')
  })

  it('损坏文件给出明确错误', async () => {
    await expect(readXlsxTransactionRecords(Buffer.from('not a workbook'))).rejects.toThrow(/xlsx 文件解析失败/)
  })
})
