import { describe, it, expect, beforeEach, afterEach } from 'vitest'

const { prisma } = await import('../../src/prisma.js')
const {
  previewImport,
  importBackup,
  resolveOverwriteScope,
} = await import('../../src/services/import/smart-import.service.js')

import { csvBuffer, TRANSACTION_CSV_HEADER } from '../helpers/csv.js'
import { xlsxBuffer } from '../helpers/xlsx.js'
import { detectFileIncludes, detectFileType } from '../../src/services/backup.service.js'
import { readXlsxTables, readXlsxTransactionRecords, xlsxIncludes } from '../../src/services/import/shared.js'

/**
 * 预览与正式导入的一致性测试。
 *
 * 预览跑的是同一个 runImport，只是事务最后回滚——
 * 所以这里的断言就是「预览数字必须等于实际结果」这条不变量的守卫。
 */

const makeCsv = (rows: string[][]) => csvBuffer(rows, { header: TRANSACTION_CSV_HEADER })

async function cleanAll() {
  await prisma.$transaction([
    prisma.investmentAllocationItem.deleteMany(),
    prisma.investmentAllocationSnapshot.deleteMany(),
    prisma.investmentAssetClass.deleteMany(),
    prisma.budget.deleteMany(),
    prisma.transaction.deleteMany(),
    prisma.account.deleteMany(),
    prisma.transactionCategory.deleteMany(),
    prisma.accountCategory.deleteMany(),
  ])
}

describe('导入预览', () => {
  beforeEach(async () => {
    await cleanAll()
  })

  afterEach(async () => {
    await cleanAll()
  })

  it('预览的数字与正式导入的结果一致', async () => {
    const csv = makeCsv([
      ['csv1', '2026/1/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '现金', '', '午饭', '', '0', '0', '', '', '', '', '', ''],
      ['csv2', '2026/1/16 10:00:00', '餐饮', '', '支出', '30', 'CNY', '现金', '', '咖啡', '', '0', '0', '', '', '', '', '', ''],
    ])

    const preview = await previewImport(csv, 'transactions.csv', 'overwrite')

    // 预览跑完就回滚了：库里不该留下任何东西
    expect(await prisma.transaction.count()).toBe(0)

    const actual = await importBackup(csv, 'transactions.csv', 'overwrite')

    expect(preview.imported).toEqual(actual.imported)
    expect(preview.updated).toEqual(actual.updated)
    expect(preview.skipped).toEqual(actual.skipped)
    expect(preview.errors).toEqual(actual.errors)
  })

  it('预览不会改动已有数据', async () => {
    const account = await prisma.account.create({
      data: { name: '现金', type: 'asset', initialBalance: 0n, sort: 1 },
    })
    await prisma.transaction.create({
      data: {
        type: 'expense',
        amount: 1000n,
        date: new Date('2026-01-01'),
        accountId: account.id,
        note: '原有交易',
      },
    })

    const csv = makeCsv([
      ['csv1', '2026/2/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '现金', '', '新交易', '', '0', '0', '', '', '', '', '', ''],
    ])

    await previewImport(csv, 'transactions.csv', 'overwrite')

    // 覆盖预览会把原有交易清掉再导入，但回滚后必须原样还在
    expect(await prisma.transaction.count()).toBe(1)
    const remaining = await prisma.transaction.findFirst()
    expect(remaining?.note).toBe('原有交易')
    expect(remaining?.amount).toBe(1000n)
  })

  it('合并模式的预览同样不改动数据', async () => {
    const account = await prisma.account.create({
      data: { name: '现金', type: 'asset', initialBalance: 0n, sort: 1 },
    })
    const csv = makeCsv([
      ['csv1', '2026/2/15 10:00:00', '餐饮', '', '支出', '50', 'CNY', '现金', '', '新交易', '', '0', '0', '', '', '', '', '', ''],
    ])

    const preview = await previewImport(csv, 'transactions.csv', 'merge')

    expect(preview.imported.transactions).toBe(1)
    expect(await prisma.transaction.count()).toBe(0)
  })

  it('CSV 导入的覆盖范围只含交易，不含预算与快照', async () => {
    const csv = makeCsv([])
    const scope = await resolveOverwriteScope(csv, 'transactions.csv')
    expect(scope).toEqual(['transactions'])
  })

  it('JSON 备份文件的覆盖范围按文件类型判定', async () => {
    const configJson = Buffer.from(JSON.stringify({ type: 'config', data: {} }), 'utf-8')
    const budgetsJson = Buffer.from(JSON.stringify({ type: 'budgets', data: { budgets: [] } }), 'utf-8')

    expect(await resolveOverwriteScope(configJson, 'config.json')).toEqual(['config'])
    expect(await resolveOverwriteScope(budgetsJson, 'budgets.json')).toEqual(['budgets'])
  })

  it('选定的范围与文件类型不匹配时覆盖范围为空', async () => {
    const csv = makeCsv([])
    const scope = await resolveOverwriteScope(csv, 'transactions.csv', ['budgets'])
    expect(scope).toEqual([])
  })

  it('钱迹 xlsx 的预览、正式导入与重复导入一致', async () => {
    const xlsx = await xlsxBuffer([{
      name: '账单',
      rows: [
        ['ID', '时间', '分类', '类型', '金额', '账户1', '备注', '手续费', '优惠券'],
        ['qj-1', '2026-01-15 10:00:00', '餐饮', '支出', '50', '现金', '午饭', '0', '0'],
        ['qj-2', '2026-01-16 10:00:00', '工资', '收入', '100', '现金', '工资', '0', '0'],
      ],
    }])

    const preview = await previewImport(xlsx, 'qianji.xlsx', 'overwrite')
    expect(preview.imported.transactions).toBe(2)
    expect(await prisma.transaction.count()).toBe(0)

    const imported = await importBackup(xlsx, 'qianji.xlsx', 'overwrite')
    expect(imported.imported.transactions).toBe(2)
    const rows = await prisma.transaction.findMany()
    expect(rows).toHaveLength(2)
    expect(rows.find((row) => row.note === '午饭')?.amount).toBe(5000n)
    expect(await prisma.account.findFirst({ where: { name: '现金' } })).not.toBeNull()

    const again = await importBackup(xlsx, 'qianji.xlsx', 'merge')
    expect(again.imported.transactions).toBe(0)
    expect(await prisma.transaction.count()).toBe(2)
  })

  it('xlsx 覆盖导入只清空交易，日期范围只过滤交易', async () => {
    const xlsx = await xlsxBuffer([{
      name: '账单',
      rows: [
        ['ID', '时间', '分类', '类型', '金额', '账户1'],
        ['qj-3', '2026-03-01 09:00:00', '餐饮', '支出', '6', '现金'],
        ['qj-4', '2026-04-01 09:00:00', '餐饮', '支出', '8', '现金'],
      ],
    }])

    expect(await resolveOverwriteScope(xlsx, 'qianji.xlsx')).toEqual(['transactions'])
    expect(await resolveOverwriteScope(xlsx, 'qianji.xlsx', ['budgets'])).toEqual([])

    const result = await importBackup(xlsx, 'qianji.xlsx', 'merge', undefined, {}, {
      startDate: '2026-04-01',
      endDate: '2026-04-30',
    })
    expect(result.imported.transactions).toBe(1)
    expect(await prisma.transaction.count()).toBe(1)
  })

  it('xlsx 非交易表头不伪装成可导入数据，扩展名识别大小写不敏感', async () => {
    const file = await xlsxBuffer([{
      name: '快照',
      rows: [['账户名称', '快照日期', '账户余额'], ['现金', '2026-01-01', '100.00']],
    }])

    expect(detectFileType('QianJi_账单.XLSX')).toBe('xlsx')
    expect(xlsxIncludes(await readXlsxTables(file))).toEqual([])
    expect(await detectFileIncludes(file, 'xlsx')).toEqual([])
    await expect(readXlsxTransactionRecords(file)).rejects.toThrow(/未找到钱迹账单表头/)
  })
})
