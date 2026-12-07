import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import request from 'supertest'
import { csvBuffer, TRANSACTION_CSV_HEADER } from '../helpers/csv.js'

const { default: app } = await import('../../src/index.js')
const { prisma } = await import('../../src/prisma.js')
const { exportTransactionsCSV } = await import('../../src/services/export/transaction-export.service.js')
const { createManifest, parseBackupZip } = await import('../../src/services/backup.service.js')
const { previewImport, importBackup } = await import('../../src/services/import/smart-import.service.js')

const accountCategoryId = 'dr-account-category'
const categoryId = 'dr-category'

function row(id: string, date: string, note: string): string[] {
  return [
    id, date, '测试分类', '', '支出', '100.00', 'CNY', '日期账户', '', note,
    '', '0.00', '0.00', 'MoneyBrain', '', '', '', '',
  ]
}

const csv = () => csvBuffer([
  row('d1', '2026-03-01 10:00:00', '范围前'),
  row('d2', '2026-03-03 10:00:00', '范围内一'),
  row('d3', '2026-03-05 10:00:00', '范围内二'),
  row('d4', '2026-03-10 10:00:00', '范围后'),
], { header: TRANSACTION_CSV_HEADER, bom: true })

const range = { startDate: '2026-03-02', endDate: '2026-03-07' }

/** supertest 默认把二进制响应当文本：ZIP 必须自己收字节。 */
function collectBuffer(res: request.Response, callback: (err: Error | null, body?: Buffer) => void): void {
  const chunks: Buffer[] = []
  res.on('data', (chunk: Buffer) => chunks.push(chunk))
  res.on('end', () => callback(null, Buffer.concat(chunks)))
}

async function truncateAll(): Promise<void> {
  await prisma.importBatch.deleteMany()
  await prisma.auditEvent.deleteMany()
  await prisma.transaction.deleteMany()
  await prisma.account.deleteMany()
  await prisma.transactionCategory.deleteMany()
  await prisma.accountCategory.deleteMany()
}

async function seedTransactions(): Promise<void> {
  await prisma.accountCategory.create({
    data: { id: accountCategoryId, name: '日期资产', type: 'asset', sort: 0 },
  })
  const account = await prisma.account.create({
    data: { id: 'dr-account', name: '日期账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
  })
  await prisma.transactionCategory.create({
    data: { id: categoryId, name: '测试分类', type: 'expense', sort: 0 },
  })
  for (const [day, note] of [['2026-03-01', '范围前'], ['2026-03-05', '范围内'], ['2026-03-10', '范围后']] as const) {
    await prisma.transaction.create({
      data: {
        type: 'expense', amount: BigInt(1000), fee: BigInt(0), coupon: BigInt(0),
        date: new Date(`${day}T12:00:00`), accountId: account.id, categoryId, note,
        excludeFromIncomeExpense: false,
      },
    })
  }
}

describe('导入导出日期范围', () => {
  beforeAll(async () => { await prisma.$connect() })
  afterAll(async () => { await prisma.$disconnect() })
  beforeEach(async () => { await truncateAll() })

  it('可读导出与 manifest 计数都按本地日历日闭区间筛选', async () => {
    await seedTransactions()

    const text = await exportTransactionsCSV(range)
    expect(text).toContain('范围内')
    expect(text).not.toContain('范围前')
    expect(text).not.toContain('范围后')

    const manifest = await createManifest(['transactions'], range)
    expect(manifest.range).toEqual(range)
    expect(manifest.stats.transactions).toBe(1)
  })

  it('HTTP 导出走同一筛选，单文件是 CSV，多文件是 .zip 可读包', async () => {
    await seedTransactions()

    const single = await request(app).post('/api/data/export-custom').send({ includes: ['transactions'], ...range })
    expect(single.status).toBe(200)
    expect(single.headers['content-disposition']).toContain('transactions-')
    expect(single.text).toContain('范围内')
    expect(single.text).not.toContain('范围前')

    const multi = await request(app)
      .post('/api/data/export-custom')
      .send({ includes: ['transactions', 'config'], ...range })
      .buffer(true)
      .parse(collectBuffer)
    expect(multi.status).toBe(200)
    expect(multi.headers['content-disposition']).toContain('moneybrain-export-')
    expect(multi.headers['content-disposition']).toContain('.zip')
    const files = await parseBackupZip(multi.body as Buffer)
    expect(files.manifest?.range).toEqual(range)
    expect(files.manifest?.stats.transactions).toBe(1)
  })

  it('日期非法明确报错，不静默丢范围', async () => {
    const res = await request(app)
      .post('/api/data/export-custom')
      .send({ includes: ['transactions'], startDate: '2026-13-01', endDate: '2026-13-31' })
    expect(res.status).toBe(400)
  })

  it('导入预览与正式导入按同一日期范围过滤，并报出过滤行数', async () => {
    const preview = await previewImport(csv(), 'dates.csv', 'merge', undefined, {}, range)
    expect(preview.imported.transactions).toBe(2)
    expect(preview.summary).toMatchObject({ total: 2, dateFilteredRows: 2, dateFrom: '2026-03-03', dateTo: '2026-03-05' })

    const imported = await importBackup(csv(), 'dates.csv', 'merge', undefined, {}, range)
    expect(imported.imported.transactions).toBe(2)
    expect(await prisma.transaction.count()).toBe(2)
    const notes = (await prisma.transaction.findMany({ select: { note: true } })).map((item) => item.note)
    expect(notes).toContain('范围内一')
    expect(notes).not.toContain('范围前')
    expect(notes).not.toContain('范围后')
  })

  it('覆盖导入与日期范围互斥：不会清空全库却只写回一部分', async () => {
    await expect(
      previewImport(csv(), 'dates.csv', 'overwrite', undefined, {}, range),
    ).rejects.toThrow('覆盖导入不支持日期范围')
  })
})
