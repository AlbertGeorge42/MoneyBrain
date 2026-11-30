/**
 * 报表时间语义（HF 批次 3）
 *
 * 时点 = 某一时刻的余额快照（资产负债）；期间 = 一段时间的发生额（收支 / 现金流）。
 * 粒度与查询区间是两个独立状态：切换粒度时以当前结束日（时点取时点）为锚点，
 * 用纯函数映射到新粒度下最接近的完整自然周期，不使用旧区间做简单截取。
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
 * 时间选择状态：只保存用户原始选择和当前粒度。
 * `point` / `from` / `to` 一律由下方纯函数派生，不在这里重复存一份。
 */
export interface ReportTime {
  gran: Granularity
  /** 用户原始选择范围；自然粒度下已规范化为完整自然周期。 */
  selectionRange: DateRange
  /** 资产负债时点的原始锚点日；派生 point = bucketEndOf(pointAnchor, gran)。 */
  pointAnchor: string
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

/** 按粒度步进一个桶；时点步进后仍锚桶末。 */
export function shiftPoint(value: string, gran: Granularity, delta: number): string {
  if (gran === 'day') return addDays(value, delta)
  if (gran === 'week') return weekEnd(addDays(value, delta * 7))
  if (gran === 'month') return monthEnd(addMonths(monthStart(value), delta))
  if (gran === 'quarter') return quarterEnd(addMonths(quarterStart(value), delta * 3))
  return yearEnd(`${parseDay(value).getUTCFullYear() + delta}-01-01`)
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

/** 从原始锚点派生资产负债时点；未来上限同样只裁剪派生值。 */
export function resolvePoint(anchor: string, gran: Granularity, today?: string): string {
  const point = bucketEndOf(anchor, gran)
  if (!today) return point
  const horizon = futureHorizon(today, gran)
  return point > horizon ? horizon : point
}

/**
 * 按当前粒度移动整段选择范围，保持周期数量不变。
 * 跨度直接用 `spanBuckets` 求得，例如月 10–11 上一期为 8–9。
 */
export function shiftSelection(selection: DateRange, gran: Granularity, delta: number): DateRange {
  const span = spanBuckets(selection.from, selection.to, gran)
  return shiftRange(selection.from, selection.to, gran, delta * span)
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

/** 时点场景下预设取「该预设期间的结束日」并对齐粒度锚点。 */
export function presetPoint(preset: PresetId, gran: Granularity, today: string): string {
  const range = presetRange(preset, gran, today)
  return bucketEndOf(range.to, gran)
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

/** 时点标签：显示截至日（已被 asOf 截断），由时间条另注「桶末估值」。 */
export function formatPointLabel(point: string, gran: Granularity, today: string): string {
  const asOf = clampAsOfPoint(point, today)
  if (gran === 'year') return `${yearOf(asOf)} 年 · 截至 ${asOf.slice(5)}`
  if (gran === 'quarter') {
    return `${yearOf(asOf)} 年 Q${Math.floor((monthOf(asOf) - 1) / 3) + 1} · 截至 ${asOf.slice(5)}`
  }
  if (gran === 'month') return `${yearOf(asOf)} 年 ${monthOf(asOf)} 月 · 截至 ${asOf.slice(5)}`
  if (gran === 'week') return `${isoWeekLabel(asOf)} · 截至 ${asOf.slice(5)}`
  return `${yearOf(asOf)} 年 ${monthOf(asOf)} 月 ${dayOfMonth(asOf)} 日`
}

function shortDate(value: string, gran: Granularity): string {
  if (gran === 'day') return value.slice(5)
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
