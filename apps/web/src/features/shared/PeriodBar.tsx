/**
 * 期间条：报表时间条与预算月份条共用的外壳。
 *
 * 只负责「上一期 / 当前值 / 下一期」的 DOM 与视觉，不参与任何时间派生。
 * 前后导航统一走 IconButton（Mantine ActionIcon），视觉由共享原语负责。
 */
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from './Button'
import { IconButton } from './IconButton'
import './periodBar.css'

interface PeriodBarProps {
  groupLabel: string
  label: ReactNode
  prevLabel: string
  nextLabel: string
  onPrev: () => void
  onNext: () => void
  nextDisabled?: boolean
  disabledReason?: string
  note?: ReactNode
  resetLabel?: string
  onReset?: () => void
}

export function PeriodBar({
  groupLabel,
  label,
  prevLabel,
  nextLabel,
  onPrev,
  onNext,
  nextDisabled = false,
  disabledReason,
  note,
  resetLabel,
  onReset,
}: PeriodBarProps) {
  return (
    <div className="mb-shared-period" role="group" aria-label={groupLabel}>
      <div className="mb-shared-bar">
        <IconButton size="sm" aria-label={prevLabel} onClick={onPrev}>
          <ChevronLeft size={16} />
        </IconButton>
        <span className="mb-shared-bar-label">{label}</span>
        <IconButton
          size="sm"
          aria-label={nextLabel}
          disabled={nextDisabled}
          title={nextDisabled ? disabledReason : undefined}
          onClick={onNext}
        >
          <ChevronRight size={16} />
        </IconButton>
      </div>
      {note && <span className="mb-shared-bar-note">{note}</span>}
      {onReset && resetLabel && (
        <Button variant="link" size="sm" onClick={onReset}>
          {resetLabel}
        </Button>
      )}
    </div>
  )
}
