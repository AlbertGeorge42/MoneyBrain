/**
 * 报表时间条（HF 批次 3 / 未来时间轴 P2）
 *
 * 时点看锚定日，期间看起止；粒度即改即生效。时间状态只保存原始选择，
 * 查询用 point / from / to 全部由 reportsTime 的纯函数按当前粒度派生。
 * 这里负责粒度步进、手动改期、预设装配与五粒度各自的未来上限提示。
 *
 * 三态判定（已发生 / 混合 / 全未来）由 reportsTime 统一计算，时间条只负责显示；
 * 四张报表共用同一条时间条，投资统计逻辑不感知这里的状态形状。
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { DatePicker } from '@/features/shared/datePicker/DatePicker'
import type { DatePresetOption } from '@/features/shared/datePicker/datePickerModel'
import { IconButton } from '@/features/shared/IconButton'
import { Segmented } from '@/features/shared/Segmented'
import type { DeviceMode } from '@/features/shared/types'
import {
  GRANULARITIES,
  GRANULARITY_LABELS,
  PRESETS,
  RANGE_STATE_LABEL,
  futureHorizon,
  normalizeSelection,
  pointRangeState,
  presetLabel,
  presetPoint,
  presetRange,
  presetSupported,
  rangeState,
  resolvePoint,
  resolveRange,
  shiftPoint,
  shiftSelection,
  validateRange,
  type DateRange,
  type Granularity,
  type PresetId,
  type RangeState,
  type ReportTab,
  type ReportTime,
} from './reportsTime'

interface TimeBarProps {
  device: DeviceMode
  tab: ReportTab
  time: ReportTime
  /** 期间锚点：真实今天 / 最新流水。 */
  today: string
  /** 统计范围回显：只展示，不参与控件行排版，不改变行高。 */
  scopeTag?: string
  onChange: (next: ReportTime) => void
  onToast: (message: string) => void
}

/** 时点粒度提示：桶末估值，日粒度不额外标注。 */
const POINT_TAG: Record<Granularity, string | undefined> = {
  day: undefined,
  week: '周末估值',
  month: '月末估值',
  quarter: '季末估值',
  year: '年末估值',
}

/**
 * 预设落到当前粒度的完整自然周期；未来端点按当前粒度上限裁剪。
 * 快速选择只提供当前粒度支持的预设（不支持的直接不出现，而不是置灰）。
 */
function buildPresets(gran: Granularity, isPoint: boolean, today: string): DatePresetOption[] {
  const horizon = futureHorizon(today, gran)
  return PRESETS.filter((preset) => presetSupported(preset.id, gran)).map((preset) => {
    const raw = isPoint
      ? { from: presetPoint(preset.id, gran, today), to: presetPoint(preset.id, gran, today) }
      : presetRange(preset.id, gran, today)
    const range = normalizeSelection(raw.from, raw.to, gran)
    const from = range.from > horizon ? horizon : range.from
    const to = range.to > horizon ? horizon : range.to
    return { id: preset.id, label: preset.label, from, to }
  })
}

/** 原始选择若正好等于某个预设的自然周期，才继续沿用预设徽标。 */
function matchedPresetOf(
  gran: Granularity,
  isPoint: boolean,
  today: string,
  selection: DateRange,
): PresetId | null {
  return (
    (buildPresets(gran, isPoint, today).find(
      (preset) => preset.from === selection.from && preset.to === selection.to,
    )?.id as PresetId | undefined) ?? null
  )
}

export function TimeBar({
  device,
  tab,
  time,
  today,
  scopeTag,
  onChange,
  onToast,
}: TimeBarProps) {
  const isPoint = tab === 'balance'
  const presets = buildPresets(time.gran, isPoint, today)
  const horizon = futureHorizon(today, time.gran)
  const point = resolvePoint(time.pointAnchor, time.gran, today)
  const dateRange = resolveRange(time.selectionRange, time.gran, today)
  const state: RangeState = isPoint
    ? pointRangeState(point, today, time.gran)
    : rangeState(dateRange.from, dateRange.to, today)

  const applyRange = (next: DateRange, presetId: string | null) => {
    const id = presetId as PresetId | null
    if (isPoint) {
      if (next.from > horizon) {
        onToast(`按${GRANULARITY_LABELS[time.gran]}粒度，未来最多查看至 ${horizon}`)
        return
      }
      // 时点面板已按粒度取桶末，这里保存的是原始锚点日，派生值仍随粒度变化。
      onChange({ ...time, pointAnchor: next.from, preset: id })
      onToast(id ? `预设「${presetLabel(id)}」已生效` : `时点已切换至 ${next.from}`)
      return
    }
    const selection = normalizeSelection(next.from, next.to, time.gran)
    const check = validateRange(selection.from, selection.to, time.gran, today)
    if (!check.ok) {
      onToast(check.message ?? '时间范围不合法')
      return
    }
    onChange({ ...time, selectionRange: selection, preset: id })
    onToast(
      id
        ? `预设「${presetLabel(id)}」已生效`
        : `期间已切换至 ${selection.from} ~ ${selection.to}`,
    )
  }

  const changeGran = (next: Granularity) => {
    if (next === time.gran) return
    const nextHorizon = futureHorizon(today, next)
    // 粒度切换只改 gran：原始选择不动，dateRange 由纯函数重新派生。
    const raw = isPoint
      ? { from: time.pointAnchor, to: time.pointAnchor }
      : time.selectionRange
    const natural = normalizeSelection(raw.from, raw.to, next)
    const clamped = natural.to > nextHorizon
    const matched = matchedPresetOf(next, isPoint, today, raw)
    onChange({ ...time, gran: next, preset: matched })
    onToast(
      clamped
        ? `按${GRANULARITY_LABELS[next]}粒度，未来最多查看至 ${nextHorizon}，显示范围已裁剪`
        : matched
          ? `粒度已切换为${GRANULARITY_LABELS[next]}，期间为「${presetLabel(matched)}」`
          : `粒度已切换为${GRANULARITY_LABELS[next]}，已按原选择对齐自然周期`,
    )
  }

  const step = (delta: number) => {
    if (isPoint) {
      const anchor = shiftPoint(time.pointAnchor, time.gran, delta)
      if (resolvePoint(anchor, time.gran, today) > horizon) {
        onToast(`按${GRANULARITY_LABELS[time.gran]}粒度，未来最多查看至 ${horizon}`)
        return
      }
      onChange({ ...time, pointAnchor: anchor, preset: null })
      return
    }
    const selection = shiftSelection(time.selectionRange, time.gran, delta)
    const natural = normalizeSelection(selection.from, selection.to, time.gran)
    if (natural.to > horizon) {
      onToast(`按${GRANULARITY_LABELS[time.gran]}粒度，未来最多查看至 ${horizon}`)
      return
    }
    onChange({ ...time, selectionRange: selection, preset: null })
  }

  return (
    <div className="mb-rp-timebar">
      <div className="mb-rp-time-main">
        <div className="mb-rp-time-picker">
          <IconButton size="sm" aria-label="上一期" onClick={() => step(-1)}>
            <ChevronLeft size={18} />
          </IconButton>
          <DatePicker
            device={device}
            mode={isPoint ? 'point' : 'range'}
            value={
              isPoint ? { from: point, to: point } : { from: dateRange.from, to: dateRange.to }
            }
            onChange={applyRange}
            presets={presets}
            today={today}
            maxDate={horizon}
            disabledNote={`未来可查看至 ${horizon} · ${GRANULARITY_LABELS[time.gran]}粒度`}
            gran={time.gran}
            variant="inline"
            align="left"
            tag={isPoint ? POINT_TAG[time.gran] : undefined}
            sheetTitle="时间范围"
          />
          <IconButton size="sm" aria-label="下一期" onClick={() => step(1)}>
            <ChevronRight size={18} />
          </IconButton>
        </div>
        <span className={`mb-rp-range-state mb-rp-range-state--${state}`} aria-live="polite">
          {RANGE_STATE_LABEL[state]}
        </span>
        <Segmented
          size="xs"
          bordered
          fillMobile
          className="mb-rp-gran"
          label="聚合粒度"
          value={time.gran}
          options={GRANULARITIES.map((gran) => ({ id: gran, label: GRANULARITY_LABELS[gran] }))}
          onChange={changeGran}
        />
        {scopeTag && (
          <span className="mb-rp-scope-tag" title={scopeTag}>
            {scopeTag}
          </span>
        )}
      </div>
    </div>
  )
}
