/**
 * 共享分段切换：Mantine SegmentedControl 的项目级封装。
 *
 * 只用于同一上下文内的互斥选项 / 模式 / 参数切换：胶囊轨道 + 滑动选中背景，
 * 语义是单选组（radio），不输出 aria-pressed。tone 只决定选中块的颜色，
 * 尺寸、填充与移动端命中区在 segmented.css 一处维护；不与 Tabs 混用。
 */
import { SegmentedControl } from '@mantine/core'
import type { ReactNode } from 'react'
import './segmented.css'

export interface SegmentedOption<T extends string> {
  id: T
  label: ReactNode
}

export type SegmentedTone = 'raised' | 'accent' | 'solid'

export interface SegmentedProps<T extends string> {
  label: string
  value: T
  options: readonly SegmentedOption<T>[]
  onChange: (next: T) => void
  size?: 'xs' | 'sm' | 'lg'
  tone?: SegmentedTone
  fill?: boolean
  /** 仅移动端等宽铺满（时间粒度：桌面按内容、移动端均分整行）。 */
  fillMobile?: boolean
  /** 容器可横向滚动（移动端页签）；行为归属 Segmented 自身。 */
  scrollable?: boolean
  bordered?: boolean
  className?: string
}

const TONE_VARS: Record<SegmentedTone, Record<string, string>> = {
  raised: {
    '--sc-color': 'var(--mb-color-surface-raised)',
    '--sc-label-color': 'var(--mb-color-text-primary)',
    '--sc-shadow': 'var(--mb-sh-1)',
  },
  accent: {
    '--sc-color': 'var(--mb-color-surface-raised)',
    '--sc-label-color': 'var(--mb-color-accent)',
    '--sc-shadow': 'var(--mb-sh-1)',
  },
  solid: {
    '--sc-color': 'var(--mantine-primary-color-filled)',
    '--sc-label-color': 'var(--mb-color-on-accent-fill)',
    '--sc-shadow': 'none',
  },
}

const SIZE_VARS: Record<NonNullable<SegmentedProps<string>['size']>, Record<string, string>> = {
  xs: { '--sc-padding': '0 6px', '--sc-font-size': 'var(--mb-fs-0)' },
  sm: { '--sc-padding': '0 10px', '--sc-font-size': 'var(--mb-fs-1)' },
  lg: { '--sc-padding': '0 14px', '--sc-font-size': 'var(--mb-fs-1)' },
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'sm',
  tone = 'raised',
  fill = false,
  fillMobile = false,
  scrollable = false,
  bordered = false,
  className,
}: SegmentedProps<T>) {
  const classes = [
    'mb-shared-seg',
    `mb-shared-seg--${size}`,
    bordered ? 'mb-shared-seg--bordered' : '',
    fill ? 'mb-shared-seg--fill' : '',
    fillMobile ? 'mb-shared-seg--fill-mobile' : '',
    scrollable ? 'mb-shared-seg--scrollable' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <SegmentedControl
      className={classes}
      classNames={{ label: 'mb-shared-seg-btn' }}
      data={options.map((option) => ({ value: option.id, label: option.label }))}
      value={value}
      onChange={(next) => onChange(next as T)}
      aria-label={label}
      size="sm"
      radius="var(--mb-radius-pill)"
      withItemsBorders={false}
      vars={() => ({
        root: {
          ...SIZE_VARS[size],
          ...TONE_VARS[tone],
          '--sc-transition-duration': 'var(--mb-dur-1)',
          '--sc-transition-timing-function': 'var(--mb-ease)',
        },
      })}
    />
  )
}
