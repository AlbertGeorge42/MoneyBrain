/**
 * 交易日期范围：导出与导入共用项目统一的期间选择器。
 *
 * 只筛交易流水；预览阶段改为只读文本，避免预览内容与执行条件不一致。
 * PC 是浮层、移动端是底部面板，带快捷预设；反选自动交换。
 */
import { FieldLabel } from '@/features/shared/FieldLabel'
import { DatePicker } from '@/features/shared/datePicker/DatePicker'
import { datePresets } from '@/features/shared/datePicker/datePickerModel'
import { todayLocal } from '@/features/overview/apiLedger'
import type { DeviceMode } from '@/features/shared/types'
import type { DataDateRange } from '@contracts/types'

interface DateRangeFieldsProps {
  device: DeviceMode
  value: DataDateRange
  onChange: (range: DataDateRange) => void
  readOnly?: boolean
}

function rangeLabel(range: DataDateRange): string {
  if (range.startDate && range.endDate) return `${range.startDate} ~ ${range.endDate}`
  if (range.startDate) return `${range.startDate} 起`
  if (range.endDate) return `截至 ${range.endDate}`
  return '全部'
}

export function DateRangeFields({ device, value, onChange, readOnly = false }: DateRangeFieldsProps) {
  const today = todayLocal()
  return (
    <div className="mb-set-date-fields">
      <FieldLabel as="span">交易日期范围（留空为全部）</FieldLabel>
      {readOnly ? (
        <p className="mb-set-date-readonly">{rangeLabel(value)}</p>
      ) : (
        <DatePicker
          device={device}
          value={{ from: value.startDate ?? '', to: value.endDate ?? '' }}
          onChange={(next) =>
            onChange({
              ...(next.from ? { startDate: next.from } : {}),
              ...(next.to ? { endDate: next.to } : {}),
            })
          }
          optional
          placeholder="全部"
          presets={datePresets(today)}
          today={today}
          sheetTitle="选择交易日期范围"
        />
      )}
    </div>
  )
}
