import { describe, it, expect } from 'vitest'
import {
  validateIdParam,
  parseOptionalCashFlowType,
  validateBatchSort,
  validateDateRange,
  validateDateQuery,
  validateTypeQuery,
  requireClearConfirm,
} from '../../src/common/validators.js'
import { ValidationError } from '../../src/common/error.js'
import { CLEAR_CONFIRM } from '../../../../packages/contracts/constants.js'

describe('validators', () => {
  describe('validateIdParam', () => {
    it('有效的 id 不应该抛出错误', () => {
      const req = { params: { id: '123' } } as any
      expect(() => validateIdParam(req)).not.toThrow()
    })

    it('缺失的 id 应该抛出 ValidationError', () => {
      const req = { params: {} } as any
      expect(() => validateIdParam(req)).toThrow(ValidationError)
    })

    it('空字符串 id 应该抛出 ValidationError', () => {
      const req = { params: { id: '' } } as any
      expect(() => validateIdParam(req)).toThrow(ValidationError)
    })

    it('null id 应该抛出 ValidationError', () => {
      const req = { params: { id: null } } as any
      expect(() => validateIdParam(req)).toThrow(ValidationError)
    })

    it('undefined id 应该抛出 ValidationError', () => {
      const req = { params: { id: undefined } } as any
      expect(() => validateIdParam(req)).toThrow(ValidationError)
    })
  })

  describe('validateBatchSort', () => {
    it('有效的 items 数组不应该抛出错误', () => {
      const req = { body: { items: [{ id: '1', sort: 0 }] } } as any
      expect(() => validateBatchSort(req)).not.toThrow()
    })

    it('缺失 items 应该抛出 ValidationError', () => {
      const req = { body: {} } as any
      expect(() => validateBatchSort(req)).toThrow(ValidationError)
    })

    it('非数组 items 应该抛出 ValidationError', () => {
      const req = { body: { items: 'not-array' } } as any
      expect(() => validateBatchSort(req)).toThrow(ValidationError)
    })

    it('null items 应该抛出 ValidationError', () => {
      const req = { body: { items: null } } as any
      expect(() => validateBatchSort(req)).toThrow(ValidationError)
    })
  })

  describe('validateDateRange', () => {
    it('有效的日期范围不应该抛出错误', () => {
      const req = { query: { startDate: '2024-01-01', endDate: '2024-01-31' } } as any
      expect(() => validateDateRange(req)).not.toThrow()
    })

    it('缺失 startDate 应该抛出 ValidationError', () => {
      const req = { query: { endDate: '2024-01-31' } } as any
      expect(() => validateDateRange(req)).toThrow(ValidationError)
    })

    it('缺失 endDate 应该抛出 ValidationError', () => {
      const req = { query: { startDate: '2024-01-01' } } as any
      expect(() => validateDateRange(req)).toThrow(ValidationError)
    })

    it('空字符串日期应该抛出 ValidationError', () => {
      const req = { query: { startDate: '', endDate: '' } } as any
      expect(() => validateDateRange(req)).toThrow(ValidationError)
    })

    it('无效的日期格式应该抛出 ValidationError', () => {
      const req = { query: { startDate: 'invalid', endDate: '2024-01-31' } } as any
      expect(() => validateDateRange(req)).toThrow(ValidationError)
    })

    it('startDate 晚于 endDate 应该抛出 ValidationError', () => {
      const req = { query: { startDate: '2024-02-01', endDate: '2024-01-31' } } as any
      expect(() => validateDateRange(req)).toThrow(ValidationError)
    })

    it('不存在的日历日应该抛出 ValidationError', () => {
      const req = { query: { startDate: '2024-01-01', endDate: '2024-02-31' } } as any
      expect(() => validateDateRange(req)).toThrow(ValidationError)
    })

    it('未来日期应该被允许（不会抛出错误）', () => {
      const futureDate = new Date()
      futureDate.setFullYear(futureDate.getFullYear() + 1)
      const futureDateStr = futureDate.toISOString().split('T')[0]
      
      const req = { query: { startDate: '2024-01-01', endDate: futureDateStr } } as any
      expect(() => validateDateRange(req)).not.toThrow()
    })
  })

  describe('validateDateQuery', () => {
    it('有效的日期参数不应该抛出错误', () => {
      const req = { query: { date: '2024-01-01' } } as any
      expect(() => validateDateQuery(req)).not.toThrow()
    })

    it('资产负债端点接受 YYYY-MM 与 YYYY 时点', () => {
      expect(() => validateDateQuery({ query: { date: '2024-02' } } as any)).not.toThrow()
      expect(() => validateDateQuery({ query: { date: '2024' } } as any)).not.toThrow()
    })

    it('不存在的日历日与非法月份应该抛出 ValidationError', () => {
      expect(() => validateDateQuery({ query: { date: '2024-02-31' } } as any)).toThrow(ValidationError)
      expect(() => validateDateQuery({ query: { date: '2024-13' } } as any)).toThrow(ValidationError)
    })

    it('缺失 date 应该抛出 ValidationError', () => {
      const req = { query: {} } as any
      expect(() => validateDateQuery(req)).toThrow(ValidationError)
    })

    it('空字符串 date 应该抛出 ValidationError', () => {
      const req = { query: { date: '' } } as any
      expect(() => validateDateQuery(req)).toThrow(ValidationError)
    })
  })

  describe('validateTypeQuery', () => {
    it('有效的 type 参数不应该抛出错误', () => {
      const req = { query: { type: 'income' } } as any
      expect(() => validateTypeQuery(req)).not.toThrow()
    })

    it('缺失 type 应该抛出 ValidationError', () => {
      const req = { query: {} } as any
      expect(() => validateTypeQuery(req)).toThrow(ValidationError)
    })

    it('空字符串 type 应该抛出 ValidationError', () => {
      const req = { query: { type: '' } } as any
      expect(() => validateTypeQuery(req)).toThrow(ValidationError)
    })
  })

  describe('requireClearConfirm', () => {
    it('缺少确认值时应该抛出 ValidationError', () => {
      expect(() => requireClearConfirm({ body: undefined } as any, CLEAR_CONFIRM.all)).toThrow(ValidationError)
      expect(() => requireClearConfirm({ body: {} } as any, CLEAR_CONFIRM.all)).toThrow(ValidationError)
    })

    it('确认值不匹配时应该抛出 ValidationError', () => {
      expect(() =>
        requireClearConfirm({ body: { confirm: 'clear-transactions' } } as any, CLEAR_CONFIRM.all),
      ).toThrow(ValidationError)
      expect(() => requireClearConfirm({ body: { confirm: true } } as any, CLEAR_CONFIRM.all)).toThrow(ValidationError)
    })

    it('确认值正确时不应该抛出错误', () => {
      expect(() =>
        requireClearConfirm({ body: { confirm: CLEAR_CONFIRM.all } } as any, CLEAR_CONFIRM.all),
      ).not.toThrow()
      expect(() =>
        requireClearConfirm({ body: { confirm: CLEAR_CONFIRM.transactions } } as any, CLEAR_CONFIRM.transactions),
      ).not.toThrow()
    })
  })

  describe('parseOptionalCashFlowType', () => {
    it('缺省保持 undefined（更新时不修改）', () => {
      expect(parseOptionalCashFlowType(undefined)).toBeUndefined()
    })

    it('null 与空串归一为 null（未分配）', () => {
      expect(parseOptionalCashFlowType(null)).toBeNull()
      expect(parseOptionalCashFlowType('')).toBeNull()
    })

    it('三个合法活动值原样保留', () => {
      expect(parseOptionalCashFlowType('operating')).toBe('operating')
      expect(parseOptionalCashFlowType('investing')).toBe('investing')
      expect(parseOptionalCashFlowType('financing')).toBe('financing')
    })

    it('非法值明确报错，不静默落库', () => {
      for (const bad of ['OPERATING', 'unknown', 'uncategorized', 'unassigned', 0, {}, true]) {
        expect(() => parseOptionalCashFlowType(bad)).toThrow(ValidationError)
      }
    })
  })
})
