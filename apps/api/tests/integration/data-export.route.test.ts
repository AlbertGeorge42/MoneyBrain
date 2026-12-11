import request from 'supertest'

const { default: app } = await import('../../src/index.js')
const { prisma } = await import('../../src/prisma.js')

const accountCategoryId = 'a6-cat-asset'
const categoryId = 'a6-txcat-expense'

async function createExpense(date: Date, note: string) {
  const account = await prisma.account.findFirst({ where: { name: 'A6测试账户' } })
  return request(app)
    .post('/api/transactions')
    .send({ type: 'expense', amount: 100, date: date.toISOString(), accountId: account!.id, categoryId, note })
}

describe('A6 导出范围与最早日期（本地日历日）', () => {
  beforeAll(async () => {
    await prisma.$connect()
    await prisma.accountCategory
      .createMany({ data: [{ id: accountCategoryId, name: 'A6现金', type: 'asset', sort: 0 }] })
      .catch(() => {})
    await prisma.transactionCategory
      .createMany({ data: [{ id: categoryId, name: 'A6餐饮', type: 'expense', sort: 0 }] })
      .catch(() => {})
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    await prisma.auditEvent.deleteMany()
    await prisma.transaction.deleteMany()
    await prisma.account.deleteMany()
    await prisma.account.create({
      data: { name: 'A6测试账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })
  })

  it('earliest 返回交易所在的本地日历日', async () => {
    await createExpense(new Date(2026, 2, 1, 0, 30, 0), '凌晨单')

    const res = await request(app).get('/api/transactions/earliest')

    expect(res.status).toBe(200)
    expect(res.body.data.date).toBe('2026-03-01')
  })

  it('导出预览按日期范围统计条数，与实际导出的行数一致', async () => {
    await createExpense(new Date(2026, 2, 1, 10, 0, 0), '范围内')
    await createExpense(new Date(2026, 3, 1, 10, 0, 0), '范围外')
    const params = { includes: ['transactions', 'config'], startDate: '2026-03-01', endDate: '2026-03-31' }

    const preview = await request(app).post('/api/data/export-preview').send(params)
    expect(preview.status).toBe(200)
    expect(preview.body.data.counts.transactions).toBe(1)
    expect(preview.body.data.counts.accounts).toBe(1)
    expect(preview.body.data.dateFrom).toBe('2026-03-01')
    expect(preview.body.data.dateTo).toBe('2026-03-01')

    const exported = await request(app).post('/api/data/export-custom').send({
      includes: ['transactions'],
      startDate: params.startDate,
      endDate: params.endDate,
    })
    expect(exported.status).toBe(200)
    const rows = exported.text.replace(/^\uFEFF/, '').trim().split('\n')
    expect(rows.length - 1).toBe(preview.body.data.counts.transactions)
  })
})
