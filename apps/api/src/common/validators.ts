import type { Request } from 'express'
import {
  addDays,
  addMonths,
  CASH_FLOW_ACTIVITIES,
  isLocalDate,
  minor,
  startOfMonth,
  today,
  type CashFlowActivityKey,
  type LocalDate,
  type Minor,
} from '../../../../packages/domain/src/index.js'
import { isCategoryColorToken, isCategoryIconKey } from '../../../../packages/contracts/constants.js'
import type { DataDateRange, ProjectionGranularity } from '../../../../packages/contracts/types/index.js'
import { ValidationError } from './error.js'
import { hasValue } from './utils.js'

/** 传输层金额上限：9e15 分（90 万亿元），远大于个人账本，且不越过 2^53。 */
const MAX_MONEY_MINOR = 9_000_000_000_000_000

/**
 * 校验请求体里的金额：必须是整数分。
 * 不做任何换算——前端送什么单位，这里就收什么单位。
 */
export const parseMoney = (value: unknown, fieldName: string): Minor => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || Math.abs(value) > MAX_MONEY_MINOR) {
    throw new ValidationError(`${fieldName}必须是整数分（单位：分，绝对值不超过 ${MAX_MONEY_MINOR}）`)
  }
  return minor(value)
}

export const validateIdParam = (req: Request): void => {
  if (!hasValue(req.params.id)) {
    throw new ValidationError('id不能为空')
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * 客户端预生成的同步 ID（UUID）。缺省时返回 undefined，让 Prisma 继续生成；
 * 一旦提供就必须是合法 UUID——否则同一记录会拿到两个无法对齐的标识。
 */
export const parseOptionalUuid = (value: unknown, fieldName = 'id'): string | undefined => {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new ValidationError(`${fieldName}必须是 UUID`)
  }
  return value
}

/**
 * 可选的分类图标 key。
 * - 缺省：不修改（更新场景）
 * - null / 空串：清空，回退到按名称映射
 * - 其他：必须命中受控枚举，否则明确报错，绝不静默落库
 */
export const parseOptionalIconKey = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (!isCategoryIconKey(value)) {
    throw new ValidationError('图标取值不在允许集合内；可用图标见设置页的图标选择器')
  }
  return value
}

/**
 * 可选的分类身份色 token。
 * - 缺省：不修改（更新场景）
 * - null / 空串：清空，一级由 id 稳定分槽、二级继承一级
 * - 其他：必须命中受控 16 色色板，绝不静默落库 HEX
 */
export const parseOptionalCategoryColorToken = (value: unknown): string | null | undefined => {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (!isCategoryColorToken(value)) {
    throw new ValidationError('颜色取值不在允许集合内；可用颜色见设置页的预设色板')
  }
  return value
}

/**
 * 现金流活动归属（分类的 cashFlowType）。
 * - 缺省 undefined：不修改（更新场景）
 * - null / 空串：清空为未分配，落库 null
 * - 三个合法活动值：保留
 * - 其它：明确报错，绝不静默落库后被报表归到 uncategorized
 */
export const parseOptionalCashFlowType = (
  value: unknown,
): CashFlowActivityKey | null | undefined => {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (typeof value === 'string' && (CASH_FLOW_ACTIVITIES as readonly string[]).includes(value)) {
    return value as CashFlowActivityKey
  }
  throw new ValidationError('现金流活动取值不在允许集合内：operating / investing / financing，或留空表示未分配')
}

export const validateBatchSort = (req: Request): void => {
  if (!Array.isArray(req.body?.items)) {
    throw new ValidationError('参数格式错误')
  }
}

/** 期间端点只接受完整、真实存在的日历日；Domain 是 LocalDate 校验的唯一实现。 */
function requireFullDate(value: unknown, label: string): LocalDate {
  if (typeof value !== 'string' || !isLocalDate(value)) {
    throw new ValidationError(`${label}格式无效，请使用 YYYY-MM-DD 格式`)
  }
  return value
}

export const validateDateRange = (req: Request): void => {
  if (!hasValue(req.query.startDate) || !hasValue(req.query.endDate)) {
    throw new ValidationError('请提供开始日期和结束日期')
  }

  const startDateStr = requireFullDate(req.query.startDate, '开始日期')
  const endDateStr = requireFullDate(req.query.endDate, '结束日期')

  if (startDateStr > endDateStr) {
    throw new ValidationError('开始日期必须早于或等于结束日期')
  }
}

/**
 * 导入/导出的可选交易日期范围：两个日期要么都给、要么都不给。
 * 这里只认 Domain 的 LocalDate 校验，不在 HTTP 层另写日期规则。
 */
export const parseOptionalDataDateRange = (source: Record<string, unknown> | undefined): DataDateRange => {
  const start = source?.startDate
  const end = source?.endDate
  if (start === undefined && end === undefined) return {}

  const startDate = requireFullDate(start, '开始日期')
  const endDate = requireFullDate(end, '结束日期')
  if (startDate > endDate) throw new ValidationError('开始日期必须早于或等于结束日期')
  return { startDate, endDate }
}

export const validateDateQuery = (req: Request): void => {
  if (!hasValue(req.query.date)) {
    throw new ValidationError('请提供日期参数')
  }
  const value = String(req.query.date)
  if (isLocalDate(value) || /^\d{4}$/.test(value)) return
  const month = /^(\d{4})-(\d{2})$/.exec(value)
  if (month && Number(month[2]) >= 1 && Number(month[2]) <= 12) return
  throw new ValidationError('日期格式无效，请使用 YYYY-MM-DD、YYYY-MM 或 YYYY')
}

export const validateTypeQuery = (req: Request): void => {
  if (!hasValue(req.query.type)) {
    throw new ValidationError('请指定类型(income/expense)')
  }
}

/**
 * 破坏性操作必须带确认值。
 * 浏览器弹窗只是第一道防线，服务端这一道才是保证。
 */
export const requireClearConfirm = (req: Request, expected: string): void => {
  const confirm = (req.body as { confirm?: unknown } | undefined)?.confirm
  if (confirm !== expected) {
    throw new ValidationError('缺少确认值，操作已取消')
  }
}

// ===== 推演参数 =====

/** 推演起点：YYYY-MM-DD 日历日（缺省今天）。 */
export const parseAsOfQuery = (value: unknown): LocalDate => {
  if (value === undefined || value === null || value === '') return today()
  if (typeof value !== 'string' || !isLocalDate(value)) {
    throw new ValidationError('asOf 必须是 YYYY-MM-DD')
  }
  return value
}

/** 可选参考日查询参数：YYYY-MM-DD；缺省 undefined（由调用方决定默认值）。 */
export const parseOptionalDateQuery = (
  value: unknown,
  fieldName = 'date',
): LocalDate | undefined => {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string' || !isLocalDate(value)) {
    throw new ValidationError(`${fieldName} 必须是 YYYY-MM-DD`)
  }
  return value
}

/** 推演来源开关：缺省 true，只接受 true / false。 */
export const parseBooleanQuery = (value: unknown, fieldName: string, fallback: boolean): boolean => {
  if (value === undefined || value === null || value === '') return fallback
  if (value === 'true') return true
  if (value === 'false') return false
  throw new ValidationError(`${fieldName} 只能是 true 或 false`)
}

/** 推演桶粒度：day / week / month / quarter / year（缺省 month）。 */
export const parseProjectionGranularity = (value: unknown): ProjectionGranularity => {
  if (value === undefined || value === null || value === '') return 'month'
  if (value === 'day' || value === 'week' || value === 'month' || value === 'quarter' || value === 'year') {
    return value
  }
  throw new ValidationError('granularity 只支持 day / week / month / quarter / year')
}

export interface ProjectionWindowQuery {
  granularity: ProjectionGranularity
  from: LocalDate
  to: LocalDate
}

/**
 * 推演窗口参数（两个投影端点与 period-plan 共用）。
 *
 * `from/to + granularity` 是唯一入口；不传任何窗口参数时保持旧默认：
 * 月粒度、从 asOf 所在自然月起连续 12 个月。
 */
export const parseProjectionWindowQuery = (
  query: Record<string, unknown>,
  asOf: LocalDate,
): ProjectionWindowQuery => {
  const granularity = parseProjectionGranularity(query.granularity)
  const from = parseOptionalDateQuery(query.from, 'from')
  const to = parseOptionalDateQuery(query.to, 'to')

  if (from || to) {
    if (!from || !to) throw new ValidationError('from 与 to 必须同时提供')
    if (from > to) throw new ValidationError('from 必须早于或等于 to')
    return { granularity, from, to }
  }

  if (granularity !== 'month') {
    throw new ValidationError('day / week / quarter / year 粒度必须提供 from 与 to')
  }

  const monthStart = startOfMonth(asOf)
  return {
    granularity,
    from: monthStart,
    to: addDays(addMonths(monthStart, 12), -1),
  }
}
