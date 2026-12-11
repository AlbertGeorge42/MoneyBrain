import request from 'supertest'

const { default: app } = await import('../../src/index.js')
const { prisma } = await import('../../src/prisma.js')

const accountCategoryId = 'bk-cat-asset'
const categoryId = 'bk-txcat-expense'

async function createExpense(note: string) {
  const account = await prisma.account.findFirst({ where: { name: 'BK测试账户' } })
  return request(app)
    .post('/api/transactions')
    .send({
      type: 'expense', amount: 100, date: new Date().toISOString(),
      accountId: account!.id, categoryId, note,
    })
}

describe('近期备份：展示 / 手动备份 / 恢复', () => {
  beforeAll(async () => {
    await prisma.$connect()
    await prisma.accountCategory
      .createMany({ data: [{ id: accountCategoryId, name: 'BK现金', type: 'asset', sort: 0 }] })
      .catch(() => {})
    await prisma.transactionCategory
      .createMany({ data: [{ id: categoryId, name: 'BK餐饮', type: 'expense', sort: 0 }] })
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
      data: { name: 'BK测试账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })
  })

  it('列表可读；手动备份后出现在列表里，标记为 manual', async () => {
    const before = await request(app).get('/api/data/backups')
    expect(before.status).toBe(200)
    expect(Array.isArray(before.body.data)).toBe(true)

    const created = await request(app).post('/api/data/backups')
    expect(created.status).toBe(200)
    expect(created.body.data.filename).toMatch(/^moneybrain-manual-\d+\.mbx$/)
    expect(created.body.data.kind).toBe('manual')

    const after = await request(app).get('/api/data/backups')
    expect(after.body.data.some(
      (item: { filename: string }) => item.filename === created.body.data.filename,
    )).toBe(true)
  })

  it('恢复缺确认值被拒；非法文件名被拒', async () => {
    const noConfirm = await request(app).post('/api/data/backups/moneybrain-manual-1.mbx/restore').send({})
    expect(noConfirm.status).toBe(400)

    const traversal = await request(app)
      .post('/api/data/backups/%2E%2E%2Fmoneybrain-manual-1.mbx/restore')
      .send({ confirm: 'restore-backup' })
    expect(traversal.status).toBe(400)
  })

  it('创建备份 → 清空 → 恢复：交易回到账本', async () => {
    await createExpense('待恢复交易')
    // 全链路含加密容器封包 + 覆盖导入 + 回滚点快照，超过默认 10 秒
    expect(await prisma.transaction.count()).toBe(1)

    const backup = await request(app).post('/api/data/backups')
    expect(backup.status).toBe(200)
    const filename = backup.body.data.filename as string

    const cleared = await request(app)
      .delete('/api/data/transactions')
      .send({ confirm: 'clear-transactions' })
    expect(cleared.status).toBe(200)
    expect(await prisma.transaction.count()).toBe(0)

    const restored = await request(app)
      .post(`/api/data/backups/${encodeURIComponent(filename)}/restore`)
      .send({ confirm: 'restore-backup' })
    expect(restored.status).toBe(200)
    expect(restored.body.data.rollbackPointId).toBeTruthy()

    const transactions = await prisma.transaction.findMany()
    expect(transactions).toHaveLength(1)
    expect(transactions[0]!.note).toBe('待恢复交易')
  }, 30_000)
})
