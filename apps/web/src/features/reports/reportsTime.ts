/**
 * 报表时间语义（HF 批次 3）
 *
 * 四张报表统一只存一份原始选择：selectionRange + gran，资产负债不再是独立单点模型，
 * 其统计时点取 Range 结束日。查询范围、时点与图表展示范围全部由本文件的纯函数派生。
 * 用户统计粒度与图表展示粒度严格分离：单桶时图表自动向下细化，多桶时按自然上层窗口截断。
 * 预设 × 粒度兼容矩阵、跨度校验与未来上限也只在这里实现。
 */

import {
  addDays,
  addMonths,
  dayOfMonth,
  formatDay,
  isoWeekLabel,
  monthEnd,
  monthOf,
  monthStart,
  parseDay,
  quarterEnd,
  quarterStart,
  weekEnd,
  weekStart,
  yearEnd,
  yearOf,
  yearStart,
} from '@/utils/date'

export type Granularity = 'day' | 'week' | 'month' | 'quarter' | 'year'
export type ReportTab = 'balance' | 'flow' | 'cash' | 'invest'
export type PresetId =
  | 'today'
  | 'last7'
  | 'thisMonth'
  | 'lastMonth'
  | 'last3m'
  | 'thisQuarter'
  | 'thisYear'
  | 'last12m'
  | 'nextMonth'
  | 'next3m'
  | 'next6m'
  | 'next12m'

/** 区间相对今天的三种状态：已发生 / 混合（跨今天）/ 全未来。 */
export type RangeState = 'past' | 'mixed' | 'future'

/** 状态的可见文案：时间条徽标与页头副标题共用同一份表述。 */
export const RANGE_STATE_LABEL: Record<RangeState, string> = {
  past: '已发生',
  mixed: '混合区间 · 含未来',
  future: '全未来',
}

export interface DateRange {
  from: string
  to: string
}

/**
 * 时间选择状态：只保存用户原始选择和当前统计粒度。
 * 资产负债的统计时点、期间报表的查询区间、图表展示范围都由下方纯函数派生。
 */
export interface ReportTime {
  gran: Granularity
  /** 用户原始选择范围；自然粒度下已规范化为完整自然周期。 */
  selectionRange: DateRange
  /** 已生效预设；null = 自定义 */
  preset: PresetId | null
}

export const GRANULARITIES: readonly Granularity[] = ['day', 'week', 'month', 'quarter', 'year']
export const GRANULARITY_LABELS: Record<Granularity, string> = {
  day: '日',
  week: '周',
  month: '月',
  quarter: '季',
  year: '年',
}

export const PRESETS: readonly { id: PresetId; label: string }[] = [
  { id: 'today', label: '今天' },
  { id: 'last7', label: '近 7 天' },
  { id: 'thisMonth', label: '本月' },
  { id: 'lastMonth', label: '上月' },
  { id: 'last3m', label: '近 3 个月' },
  { id: 'thisQuarter', label: '本季' },
  { id: 'thisYear', label: '今年' },
  { id: 'last12m', label: '近 12 个月' },
  // 未来预设只允许月粒度：日 / 年粒度下禁用并给出原因。
  { id: 'nextMonth', label: '下月' },
  { id: 'next3m', label: '未来 3 个月' },
  { id: 'next6m', label: '未来 6 个月' },
  { id: 'next12m', label: '未来 12 个月' },
]

/** 预设 × 粒度兼容矩阵（PRESET_GRAN_OK）：不兼容者在面板内置灰。 */
const ANY_GRAN: readonly Granularity[] = ['day', 'week', 'month', 'quarter', 'year']
const PRESET_GRAN: Record<PresetId, readonly Granularity[]> = {
  today: ['day'],
  last7: ['day'],
  // 固定预设：任何粒度都可点，起止由 presetRange 给出，再由日期选择器按当前粒度吸附。
  thisMonth: ANY_GRAN,
  lastMonth: ANY_GRAN,
  last3m: ANY_GRAN,
  thisQuarter: ['month', 'quarter'],
  thisYear: ANY_GRAN,
  last12m: ['year'],
  nextMonth: ['month'],
  next3m: ['month'],
  next6m: ['month'],
  next12m: ['month'],
}

export function presetSupported(preset: PresetId, gran: Granularity): boolean {
  return PRESET_GRAN[preset].includes(gran)
}

export function presetLabel(preset: PresetId): string {
  return PRESETS.find((item) => item.id === preset)?.label ?? ''
}

/** 桶起点：日 = 当日；周 = 周一；月 = 1 日；季 = 季初；年 = 1-01。 */
export function bucketStartOf(value: string, gran: Granularity): string {
  if (gran === 'week') return weekStart(value)
  if (gran === 'month') return monthStart(value)
  if (gran === 'quarter') return quarterStart(value)
  if (gran === 'year') return yearStart(value)
  return value
}

/**
 * 时点下钻的流水回溯区间：取时点所在的粒度桶（月→当月、年→当年、周→当周、日→当日）。
 * 资产负债余额是累计量，但下钻明细不铺全历史——按当前时间粒度只显示一个桶，
 * 月粒度看最近一个月、年粒度看最近一年。非时点报表（收支 / 现金流）仍用所选期间。
 */
export function pointDrillRange(point: string, gran: Granularity): { from: string; to: string } {
  return { from: bucketStartOf(point, gran), to: point }
}

/** 桶终点：日 = 当日；周 = 周日；月 = 月末；季 = 季末；年 = 12-31。 */
export function bucketEndOf(value: string, gran: Granularity): string {
  if (gran === 'week') return weekEnd(value)
  if (gran === 'month') return monthEnd(value)
  if (gran === 'quarter') return quarterEnd(value)
  if (gran === 'year') return yearEnd(value)
  return value
}

/**
 * 未来窗口上限（与后端 `futureLimitOf` 同一规则）：
 * 日 3 个月 / 周 6 个月 / 月 12 个自然月末 / 季 12 个自然季末 / 年 3 年。
 * 例：asOf = 2026-11-06，月粒度 → 2027-11-30；季粒度 → 2029-12-31。
 */
export function futureHorizon(today: string, gran: Granularity): string {
  if (gran === 'day') return addMonths(today, 3)
  if (gran === 'week') return addMonths(today, 6)
  if (gran === 'quarter') return quarterEnd(addMonths(quarterStart(today), 36))
  if (gran === 'year') return `${parseDay(today).getUTCFullYear() + 3}-12-31`
  return monthEnd(addMonths(monthStart(today), 12))
}

/** 期间相对今天的状态：止 ≤ 今天为已发生，起 > 今天为全未来，其余为跨今天的混合区间。 */
export function rangeState(from: string, to: string, today: string): RangeState {
  if (from > to) return 'past'
  if (to <= today) return 'past'
  if (from > today) return 'future'
  return 'mixed'
}

/**
 * 时点状态：今天及以前为已发生；正处于今天所在粒度桶（如本月）为混合；
 * 晚于该桶为全未来。资产负债用月末时点，本月选中即「已发生 + 剩余天数推演」。
 */
export function pointRangeState(point: string, today: string, gran: Granularity): RangeState {
  if (point <= today) return 'past'
  if (bucketKey(point, gran) === bucketKey(today, gran)) return 'mixed'
  return 'future'
}

/** 期间按粒度整体平移一个桶（起止同移，保持跨度）。 */
export function shiftRange(
  from: string,
  to: string,
  gran: Granularity,
  delta: number,
): { from: string; to: string } {
  if (gran === 'day') return { from: addDays(from, delta), to: addDays(to, delta) }
  if (gran === 'week') {
    return {
      from: weekStart(addDays(from, delta * 7)),
      to: weekEnd(addDays(to, delta * 7)),
    }
  }
  if (gran === 'month') {
    const start = parseDay(from)
    const end = parseDay(to)
    return {
      from: formatDay(new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + delta, 1))),
      to: monthEnd(
        formatDay(new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + delta, 1))),
      ),
    }
  }
  if (gran === 'quarter') {
    return {
      from: addMonths(quarterStart(from), delta * 3),
      to: quarterEnd(addMonths(quarterStart(to), delta * 3)),
    }
  }
  const startYear = parseDay(from).getUTCFullYear() + delta
  const endYear = parseDay(to).getUTCFullYear() + delta
  return {
    from: formatDay(new Date(Date.UTC(startYear, 0, 1))),
    to: formatDay(new Date(Date.UTC(endYear, 11, 31))),
  }
}

/**
 * 把用户所选范围规范化为当前粒度的完整自然周期：
 * 起点向下对齐到周期起点，终点向下对齐到周期终点。
 */
export function normalizeSelection(from: string, to: string, gran: Granularity): DateRange {
  const start = from <= to ? from : to
  const end = from <= to ? to : from
  return { from: bucketStartOf(start, gran), to: bucketEndOf(end, gran) }
}

/**
 * 从稳定选择范围派生实际查询范围。
 *
 * 起点/终点分别按当前粒度对齐，可保留多周期跨度；粒度切换不修改 selectionRange，
 * 因此 A → B → A 能回到同一份查询结果。未来端按粒度上限裁剪，但裁剪只作用于派生值。
 */
export function resolveRange(selection: DateRange, gran: Granularity, today?: string): DateRange {
  const range = normalizeSelection(selection.from, selection.to, gran)
  if (!today) return range
  const horizon = futureHorizon(today, gran)
  const from = range.from > horizon ? horizon : range.from
  const to = range.to > horizon ? horizon : range.to
  return { from: from > to ? to : from, to }
}

/**
 * 按当前粒度把整段选择范围平移一个自然周期，起止同移、周期数量不变。
 * 例如季 Q2–Q3 上一期为 Q1–Q2，年 2025–2026 上一期为 2024–2025。
 */
export function shiftSelection(selection: DateRange, gran: Granularity, delta: number): DateRange {
  return shiftRange(selection.from, selection.to, gran, delta)
}

/** 未来预设：从「下月月初」起连续 N 个自然月（不含今天所在月）。 */
export function futureRange(today: string, months: number): { from: string; to: string } {
  const start = addMonths(monthStart(today), 1)
  const last = addMonths(start, months - 1)
  return { from: start, to: monthEnd(last) }
}

export function presetRange(
  preset: PresetId,
  gran: Granularity,
  today: string,
): { from: string; to: string } {
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'last7':
      return { from: addDays(today, -6), to: today }
    case 'thisMonth':
      return { from: monthStart(today), to: today }
    case 'lastMonth': {
      const previous = addDays(monthStart(today), -1)
      return { from: monthStart(previous), to: monthEnd(previous) }
    }
    case 'last3m': {
      const date = parseDay(today)
      const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 2, 1))
      return { from: formatDay(start), to: today }
    }
    case 'thisQuarter': {
      const date = parseDay(today)
      const quarterStart = Math.floor(date.getUTCMonth() / 3) * 3
      return {
        from: formatDay(new Date(Date.UTC(date.getUTCFullYear(), quarterStart, 1))),
        to: today,
      }
    }
    case 'thisYear':
      return { from: yearStart(today), to: today }
    case 'last12m': {
      const date = parseDay(today)
      const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 11, 1))
      return { from: formatDay(start), to: today }
    }
    case 'nextMonth':
      return futureRange(today, 1)
    case 'next3m':
      return futureRange(today, 3)
    case 'next6m':
      return futureRange(today, 6)
    case 'next12m':
      return futureRange(today, 12)
  }
  return normalizeSelection(today, today, gran)
}

/** 桶序号：用于「跨度 ≥ 一个聚合桶」校验。 */
function bucketIndex(value: string, gran: Granularity): number {
  if (gran === 'week') return Math.round(parseDay(weekStart(value)).getTime() / (7 * 86_400_000))
  const date = parseDay(value)
  if (gran === 'day') return Math.round(date.getTime() / 86_400_000)
  if (gran === 'month') return date.getUTCFullYear() * 12 + date.getUTCMonth()
  if (gran === 'quarter') {
    return date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3)
  }
  return date.getUTCFullYear()
}

export function spanBuckets(from: string, to: string, gran: Granularity): number {
  return bucketIndex(to, gran) - bucketIndex(from, gran) + 1
}

/**
 * 单桶时图表自动向下展开的展示粒度。
 * 不是线性层级：季在年与月之间、周在月与日之间，各有自己的下一层。
 */
export const DISPLAY_DOWN: Record<Granularity, Granularity> = {
  year: 'month',
  quarter: 'month',
  month: 'day',
  week: 'day',
  day: 'day',
}

export interface ChartDisplay {
  /** 图表实际使用的展示粒度，可能与用户统计粒度不同。 */
  gran: Granularity
  /** 图表数据请求的完整范围，等于横轴展示范围。 */
  from: string
  to: string
  /** 是否因用户范围只有一个统计桶而自动向下细化。 */
  refined: boolean
}

/**
 * 由用户 Range 与统计粒度派生图表展示范围。纯函数，不写回任何状态。
 *
 * 单个统计桶：按 DISPLAY_DOWN 展开到该桶的完整自然范围，不截断（闰年 2 月 29 天完整展示）。
 * 多个统计桶：整段展示用户所选范围，不做窗口截断，也不改变用户粒度。
 * 未来细化若超出更细粒度的上限则退回统计粒度，避免后端 400。
 */
export function displayGranularityOf(
  range: DateRange,
  gran: Granularity,
  today?: string,
): ChartDisplay {
  const down = DISPLAY_DOWN[gran]
  const single = spanBuckets(range.from, range.to, gran) === 1
  const withinHorizon = !today || range.to <= futureHorizon(today, down)
  if (single && gran !== 'day' && withinHorizon) {
    return {
      gran: down,
      from: bucketStartOf(range.from, down),
      to: bucketEndOf(range.to, down),
      refined: true,
    }
  }
  return { gran, from: range.from, to: range.to, refined: false }
}

export interface TimeValidation {
  ok: boolean
  message: string | null
}

export function validateRange(
  from: string,
  to: string,
  gran: Granularity,
  today?: string,
): TimeValidation {
  if (from > to) return { ok: false, message: '起需早于或等于止' }
  if (spanBuckets(from, to, gran) < 1) {
    return { ok: false, message: `按${GRANULARITY_LABELS[gran]}粒度的期间需不短于一个${GRANULARITY_LABELS[gran]}` }
  }
  if (today && to > today) {
    const horizon = futureHorizon(today, gran)
    if (to > horizon || from > horizon) {
      return {
        ok: false,
        message: `按${GRANULARITY_LABELS[gran]}粒度，未来最多查看至 ${horizon}`,
      }
    }
  }
  return { ok: true, message: null }
}

/** 时点不得晚于数据截止日；月末锚点在「本月」会被 asOf 截断。 */
export function clampAsOfPoint(point: string, today: string): string {
  return point > today ? today : point
}

/**
 * 统一期间表述：三个 tab 使用同一控件的语义，都读这一处。
 * 单月显示「YYYY 年 M 月 · 截至 MM-DD」；单日、跨月、跨年各有明确写法。
 */
export function formatRangeLabel(range: DateRange, gran: Granularity): string {
  const { from, to } = range
  if (from === to) {
    return `${yearOf(from)} 年 ${monthOf(from)} 月 ${dayOfMonth(from)} 日`
  }
  if (gran === 'week' && bucketKey(from, 'week') === bucketKey(to, 'week')) {
    return `${isoWeekLabel(from)} · 截至 ${to.slice(5)}`
  }
  if (gran === 'month' && bucketKey(from, 'month') === bucketKey(to, 'month')) {
    return `${yearOf(from)} 年 ${monthOf(from)} 月 · 截至 ${to.slice(5)}`
  }
  if (gran === 'quarter' && bucketKey(from, 'quarter') === bucketKey(to, 'quarter')) {
    return `${yearOf(from)} 年 Q${Math.floor((monthOf(from) - 1) / 3) + 1} · 截至 ${to.slice(5)}`
  }
  if (gran === 'year' && yearOf(from) === yearOf(to)) {
    return `${yearOf(from)} 年 · 截至 ${to.slice(5)}`
  }
  return `${from} ~ ${to}`
}

/** 桶标签与 domain bucketLabelOf 同口径：日 = 完整日期，避免同一桶两种叫法。 */
function shortDate(value: string, gran: Granularity): string {
  if (gran === 'day') return value
  if (gran === 'week') return isoWeekLabel(value)
  if (gran === 'month') return value.slice(0, 7)
  if (gran === 'quarter') return `${value.slice(0, 4)}-Q${Math.floor((Number(value.slice(5, 7)) - 1) / 3) + 1}`
  return value.slice(0, 4)
}

/** 期间按粒度分桶：返回桶起点、终点与轴标签（周 = ISO 周一至周日）。 */
export function listBuckets(from: string, to: string, gran: Granularity): { key: string; label: string; from: string; to: string }[] {
  if (from > to) return []
  const buckets: { key: string; label: string; from: string; to: string }[] = []
  let cursor = bucketStartOf(from, gran)
  const guard = 4000
  let steps = 0
  while (cursor <= to && steps < guard) {
    const end = bucketEndOf(cursor, gran)
    buckets.push({ key: cursor, label: shortDate(cursor, gran), from: cursor, to: end })
    cursor = addDays(end, 1)
    steps += 1
  }
  return buckets
}

export function bucketKey(value: string, gran: Granularity): string {
  if (gran === 'day') return value
  if (gran === 'week') return isoWeekLabel(value)
  if (gran === 'month') return value.slice(0, 7)
  if (gran === 'quarter') return `${value.slice(0, 4)}-Q${Math.floor((Number(value.slice(5, 7)) - 1) / 3) + 1}`
  return value.slice(0, 4)
}
