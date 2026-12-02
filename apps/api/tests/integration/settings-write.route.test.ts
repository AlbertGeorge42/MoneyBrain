import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import request from 'supertest'

const { default: app } = await import('../../src/index.js')
const { prisma } = await import('../../src/prisma.js')

const today = () => new Date().toISOString().split('T')[0]
const accountCategoryId = 's-cat-asset'
const foodId = 's-txcat-food'
const shopId = 's-txcat-shop'
const moveRootId = 's-txcat-root'
const moveChildId = 's-txcat-child'

describe('设置页账户 / 分类真实读写', () => {
  beforeAll(async () => {
    await prisma.$connect()
    await prisma.accountCategory
      .createMany({
        data: [{ id: accountCategoryId, name: '设置页现金', type: 'asset', sort: 0 }],
      })
      .catch(() => {})
    await prisma.transactionCategory
      .createMany({
        data: [
          { id: foodId, name: '设置页餐饮', type: 'expense', sort: 0 },
          { id: shopId, name: '设置页购物', type: 'expense', sort: 1 },
          { id: moveRootId, name: '设置页一级', type: 'expense', sort: 2 },
          { id: moveChildId, name: '设置页二级', type: 'expense', sort: 3 },
        ],
      })
      .catch(() => {})
    // 清掉上一轮遗留：接口新建的「临时分类」与移动过的二级分类父级。
    await prisma.transactionCategory.deleteMany({ where: { name: '临时分类' } })
    await prisma.transactionCategory.deleteMany({ where: { name: '图标分类测试' } })
    await prisma.transactionCategory.deleteMany({ where: { name: '颜色分类测试' } })
    await prisma.accountCategory.deleteMany({ where: { name: '临时账户分类' } })
    await prisma.accountCategory.deleteMany({ where: { name: '颜色账户分类测试' } })
    await prisma.transactionCategory.updateMany({
      where: { id: moveChildId },
      data: { parentId: null },
    })
  })

  afterAll(async () => {
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    await prisma.budget.deleteMany()
    await prisma.auditEvent.deleteMany()
    await prisma.transaction.deleteMany()
    await prisma.account.deleteMany()
    await prisma.transactionCategory.deleteMany({
      where: { id: { in: ['s-cat-budget-only', 's-cat-budget-tx', 's-cat-cascade'] } },
    })
  })

  it('账户排序落库：sort/batch 后 GET 顺序一致', async () => {
    const first = await prisma.account.create({
      data: {
        name: '排序A',
        type: 'asset',
        initialBalance: 0,
        categoryId: accountCategoryId,
        sort: 0,
      },
    })
    const second = await prisma.account.create({
      data: {
        name: '排序B',
        type: 'asset',
        initialBalance: 0,
        categoryId: accountCategoryId,
        sort: 1,
      },
    })

    const sort = await request(app)
      .put('/api/accounts/sort/batch')
      .send({
        items: [
          { id: second.id, sort: 0, categoryId: accountCategoryId },
          { id: first.id, sort: 1, categoryId: accountCategoryId },
        ],
      })
    expect(sort.status).toBe(200)

    const list = await request(app).get('/api/accounts')
    expect(list.body.data.map((account: { id: string }) => account.id)).toEqual([
      second.id,
      first.id,
    ])
  })

  it('账户删除返回 auditEventId；撤销后回收站清空、账户复原', async () => {
    const account = await prisma.account.create({
      data: { name: '待撤销账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })

    const del = await request(app).delete(`/api/accounts/${account.id}`)
    expect(del.status).toBe(200)
    expect(del.body.data.auditEventId).toBeTruthy()

    const bin = await request(app).get('/api/transactions/recycle-bin')
    expect(bin.body.data.accounts).toHaveLength(1)
    expect(bin.body.data.accounts[0]).toMatchObject({
      entity: 'account',
      entityId: account.id,
      name: '待撤销账户',
      canRestore: true,
    })

    const undo = await request(app).post(
      `/api/audit-events/${del.body.data.auditEventId}/undo`,
    )
    expect(undo.status).toBe(200)
    expect(await prisma.account.findUnique({ where: { id: account.id } })).not.toBeNull()

    const after = await request(app).get('/api/transactions/recycle-bin')
    expect(after.body.data.accounts).toHaveLength(0)
  })

  it('账户有交易时删除被拒，原因可读', async () => {
    const account = await prisma.account.create({
      data: { name: '有交易账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })
    await prisma.transaction.create({
      data: { type: 'expense', amount: 100, accountId: account.id, categoryId: foodId, date: new Date() },
    })

    const del = await request(app).delete(`/api/accounts/${account.id}`)
    expect(del.status).toBe(400)
    expect(del.body.error.message).toContain('交易')
  })

  it('分类删除返回 auditEventId；回收站列表与恢复可用', async () => {
    const created = await request(app)
      .post('/api/transaction-categories')
      .send({ name: '临时分类', type: 'expense' })
    expect(created.status).toBe(201)
    const categoryId = created.body.data.id

    const del = await request(app).delete(`/api/transaction-categories/${categoryId}`)
    expect(del.status).toBe(200)
    expect(del.body.data.auditEventId).toBeTruthy()

    const bin = await request(app).get('/api/transactions/recycle-bin')
    const item = bin.body.data.categories.find(
      (category: { entityId: string }) => category.entityId === categoryId,
    )
    expect(item).toBeTruthy()
    expect(item.name).toBe('临时分类')

    const undo = await request(app).post(`/api/audit-events/${del.body.data.auditEventId}/undo`)
    expect(undo.status).toBe(200)
    const restored = await prisma.transactionCategory.findUnique({ where: { id: categoryId } })
    expect(restored?.name).toBe('临时分类')
  })

  it('分类图标 iconKey 受控：合法值落库、空值清空、非法值 400 且不落库', async () => {
    const created = await request(app)
      .post('/api/transaction-categories')
      .send({ name: '图标分类测试', type: 'expense', iconKey: 'food' })
    expect(created.status).toBe(201)
    expect(created.body.data.iconKey).toBe('food')
    const categoryId = created.body.data.id

    const updated = await request(app)
      .put(`/api/transaction-categories/${categoryId}`)
      .send({ iconKey: 'salary' })
    expect(updated.status).toBe(200)
    expect(updated.body.data.iconKey).toBe('salary')

    // 扩容后的新 key 同样可落库。
    const expanded = await request(app)
      .put(`/api/transaction-categories/${categoryId}`)
      .send({ iconKey: 'coffee' })
    expect(expanded.status).toBe(200)
    expect(expanded.body.data.iconKey).toBe('coffee')

    const cleared = await request(app)
      .put(`/api/transaction-categories/${categoryId}`)
      .send({ iconKey: null })
    expect(cleared.status).toBe(200)
    expect(cleared.body.data.iconKey).toBeNull()

    const invalid = await request(app)
      .put(`/api/transaction-categories/${categoryId}`)
      .send({ iconKey: 'rocket' })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error.message).toContain('不在允许集合内')

    const persisted = await prisma.transactionCategory.findUnique({ where: { id: categoryId } })
    expect(persisted?.iconKey).toBeNull()
  })

  it('分类身份色 colorToken 受控：合法值落库、空值清空、非法值 400 且不落库', async () => {
    const created = await request(app)
      .post('/api/transaction-categories')
      .send({ name: '颜色分类测试', type: 'expense', colorToken: 'palette-16' })
    expect(created.status).toBe(201)
    expect(created.body.data.colorToken).toBe('palette-16')
    const categoryId = created.body.data.id

    const updated = await request(app)
      .put(`/api/transaction-categories/${categoryId}`)
      .send({ colorToken: 'palette-11' })
    expect(updated.status).toBe(200)
    expect(updated.body.data.colorToken).toBe('palette-11')

    const cleared = await request(app)
      .put(`/api/transaction-categories/${categoryId}`)
      .send({ colorToken: null })
    expect(cleared.status).toBe(200)
    expect(cleared.body.data.colorToken).toBeNull()

    const invalid = await request(app)
      .put(`/api/transaction-categories/${categoryId}`)
      .send({ colorToken: '#ff0000' })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error.message).toContain('不在允许集合内')

    const persisted = await prisma.transactionCategory.findUnique({ where: { id: categoryId } })
    expect(persisted?.colorToken).toBeNull()
  })

  it('账户分类身份色 colorToken 受控：合法值落库、非法值 400 且不落库', async () => {
    const created = await request(app)
      .post('/api/account-categories')
      .send({ name: '颜色账户分类测试', type: 'asset', colorToken: 'palette-12' })
    expect(created.status).toBe(201)
    expect(created.body.data.colorToken).toBe('palette-12')
    const categoryId = created.body.data.id

    const invalid = await request(app)
      .put(`/api/account-categories/${categoryId}`)
      .send({ colorToken: 'palette-99' })
    expect(invalid.status).toBe(400)

    const persisted = await prisma.accountCategory.findUnique({ where: { id: categoryId } })
    expect(persisted?.colorToken).toBe('palette-12')
  })

  it('账户分类图标 iconKey 受控：合法值落库、非法值 400 且不落库', async () => {
    const created = await request(app)
      .post('/api/account-categories')
      .send({ name: '临时账户分类', type: 'asset', iconKey: 'inv' })
    expect(created.status).toBe(201)
    expect(created.body.data.iconKey).toBe('inv')
    const categoryId = created.body.data.id

    const invalid = await request(app)
      .put(`/api/account-categories/${categoryId}`)
      .send({ iconKey: 'rocket' })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error.message).toContain('不在允许集合内')

    const persisted = await prisma.accountCategory.findUnique({ where: { id: categoryId } })
    expect(persisted?.iconKey).toBe('inv')
  })

  it('账户图标 iconKey 受控：合法值落库、空值清空、非法值 400 且不落库', async () => {
    const created = await request(app)
      .post('/api/accounts')
      .send({ name: '图标账户测试', type: 'asset', categoryId: accountCategoryId, initialBalance: 0, iconKey: 'wallet' })
    expect(created.status).toBe(201)
    expect(created.body.data.iconKey).toBe('wallet')
    const accountId = created.body.data.id

    const updated = await request(app)
      .put(`/api/accounts/${accountId}`)
      .send({ iconKey: 'bank' })
    expect(updated.status).toBe(200)
    expect(updated.body.data.iconKey).toBe('bank')

    const cleared = await request(app)
      .put(`/api/accounts/${accountId}`)
      .send({ iconKey: null })
    expect(cleared.status).toBe(200)
    expect(cleared.body.data.iconKey).toBeNull()

    const invalid = await request(app)
      .put(`/api/accounts/${accountId}`)
      .send({ iconKey: 'rocket' })
    expect(invalid.status).toBe(400)
    expect(invalid.body.error.message).toContain('不在允许集合内')

    const persisted = await prisma.account.findUnique({ where: { id: accountId } })
    expect(persisted?.iconKey).toBeNull()
  })

  it('分类带交易时转移后删除；撤销恢复分类与原归属', async () => {
    const account = await prisma.account.create({
      data: { name: '转移账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })
    await prisma.transactionCategory.deleteMany({ where: { id: 's-txcat-tmp' } })
    const source = await prisma.transactionCategory.create({
      data: { id: 's-txcat-tmp', name: '待转移分类', type: 'expense', sort: 20 },
    })
    const tx = await prisma.transaction.create({
      data: { type: 'expense', amount: 500, accountId: account.id, categoryId: source.id, date: new Date() },
    })

    const del = await request(app)
      .delete(`/api/transaction-categories/${source.id}`)
      .query({ transferToCategoryId: foodId })
    expect(del.status).toBe(200)
    expect(del.body.data.auditEventId).toBeTruthy()
    expect(del.body.data.transferredTransactions).toBe(1)

    const moved = await prisma.transaction.findUnique({ where: { id: tx.id } })
    expect(moved?.categoryId).toBe(foodId)

    const undo = await request(app).post(`/api/audit-events/${del.body.data.auditEventId}/undo`)
    expect(undo.status).toBe(200)
    const restoredCategory = await prisma.transactionCategory.findUnique({ where: { id: source.id } })
    expect(restoredCategory?.name).toBe('待转移分类')
    const back = await prisma.transaction.findUnique({ where: { id: tx.id } })
    expect(back?.categoryId).toBe(source.id)
  })

  it('分类带交易与预算：转移删除后交易和预算都归目标，撤销一起回位', async () => {
    const account = await prisma.account.create({
      data: { name: '预算转移账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })
    const source = await prisma.transactionCategory.create({
      data: { id: 's-cat-budget-tx', name: '预算转移分类', type: 'expense', sort: 30 },
    })
    const tx = await prisma.transaction.create({
      data: { type: 'expense', amount: 500, accountId: account.id, categoryId: source.id, date: new Date() },
    })
    const budget = await prisma.budget.create({
      data: {
        id: 's-budget-transfer',
        name: '预算转移预算',
        type: 'expense',
        amount: 1000,
        period: 'monthly',
        startDate: new Date('2026-11-01'),
        accountId: account.id,
        categoryId: source.id,
      },
    })

    const before = {
      transactionCount: await prisma.transaction.count(),
      transactionAmount: (await prisma.transaction.aggregate({ _sum: { amount: true } }))._sum.amount,
      budgetCount: await prisma.budget.count(),
      budgetAmount: (await prisma.budget.aggregate({ _sum: { amount: true } }))._sum.amount,
    }

    const del = await request(app)
      .delete(`/api/transaction-categories/${source.id}`)
      .query({ transferToCategoryId: foodId })
    expect(del.status).toBe(200)
    expect(del.body.data.transferredTransactions).toBe(1)
    expect(del.body.data.transferredBudgets).toBe(1)

    expect((await prisma.transaction.findUnique({ where: { id: tx.id } }))?.categoryId).toBe(foodId)
    expect((await prisma.budget.findUnique({ where: { id: budget.id } }))?.categoryId).toBe(foodId)
    const after = {
      transactionCount: await prisma.transaction.count(),
      transactionAmount: (await prisma.transaction.aggregate({ _sum: { amount: true } }))._sum.amount,
      budgetCount: await prisma.budget.count(),
      budgetAmount: (await prisma.budget.aggregate({ _sum: { amount: true } }))._sum.amount,
    }
    expect(after).toEqual(before)

    const undo = await request(app).post(`/api/audit-events/${del.body.data.auditEventId}/undo`)
    expect(undo.status).toBe(200)
    expect((await prisma.transactionCategory.findUnique({ where: { id: source.id } }))?.name).toBe(
      '预算转移分类',
    )
    expect((await prisma.transaction.findUnique({ where: { id: tx.id } }))?.categoryId).toBe(source.id)
    expect((await prisma.budget.findUnique({ where: { id: budget.id } }))?.categoryId).toBe(source.id)
  })

  it('级联删交易后撤销必须被拒：与 canRestore=false 语义一致', async () => {
    const account = await prisma.account.create({
      data: { name: '级联账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })
    const source = await prisma.transactionCategory.create({
      data: { id: 's-cat-cascade', name: '级联分类', type: 'expense', sort: 32 },
    })
    await prisma.transaction.create({
      data: { type: 'expense', amount: 700, accountId: account.id, categoryId: source.id, date: new Date() },
    })

    const del = await request(app)
      .delete(`/api/transaction-categories/${source.id}`)
      .query({ deleteTransactions: 'true' })
    expect(del.status).toBe(200)
    expect(del.body.data.deletedTransactions).toBe(1)

    const bin = await request(app).get('/api/transactions/recycle-bin')
    const item = bin.body.data.categories.find(
      (category: { entityId: string }) => category.entityId === source.id,
    )
    expect(item?.canRestore).toBe(false)

    const undo = await request(app).post(`/api/audit-events/${del.body.data.auditEventId}/undo`)
    expect(undo.status).toBe(400)
    expect(undo.body.error.message).toContain('已级联删除 1 笔交易')
    expect(undo.status).not.toBe(200)
    expect(await prisma.transactionCategory.findUnique({ where: { id: source.id } })).toBeNull()
  })

  it('分类只被预算引用且未选转移：拒绝文案精确，不再 FOREIGN_KEY_ERROR', async () => {
    const account = await prisma.account.create({
      data: { name: '预算账户', type: 'asset', initialBalance: 0, categoryId: accountCategoryId },
    })
    const source = await prisma.transactionCategory.create({
      data: { id: 's-cat-budget-only', name: '仅预算分类', type: 'expense', sort: 31 },
    })
    await prisma.budget.create({
      data: {
        id: 's-budget-only',
        name: '仅预算',
        type: 'expense',
        amount: 1000,
        period: 'monthly',
        startDate: new Date('2026-11-01'),
        accountId: account.id,
        categoryId: source.id,
      },
    })

    const del = await request(app).delete(`/api/transaction-categories/${source.id}`)
    expect(del.status).toBe(400)
    expect(del.body.error.message).toContain('1 个预算')
    expect(del.body.error.message).toContain('转移')
    expect(del.body.error.message).not.toContain('FOREIGN_KEY')
    expect(await prisma.transactionCategory.findUnique({ where: { id: source.id } })).not.toBeNull()
  })

  it('父子移动落库：move 后 parentId 改变', async () => {
    const moved = await request(app)
      .put(`/api/transaction-categories/${moveChildId}/move`)
      .send({ newParentId: moveRootId })
    expect(moved.status).toBe(200)

    const category = await prisma.transactionCategory.findUnique({ where: { id: moveChildId } })
    expect(category?.parentId).toBe(moveRootId)
  })

  it('账户余额口径：改期初后 balance-at 与目标一致', async () => {
    const account = await prisma.account.create({
      data: { name: '余额账户', type: 'asset', initialBalance: 1000, categoryId: accountCategoryId },
    })
    // 设置页「当前余额」编辑 = 期初差额修正
    const updated = await request(app)
      .put(`/api/accounts/${account.id}`)
      .send({ initialBalance: 3000 })
    expect(updated.status).toBe(200)

    const balance = await request(app)
      .get(`/api/accounts/${account.id}/balance-at`)
      .query({ date: today() })
    expect(balance.body.data.balance).toBe(3000)
  })
})
