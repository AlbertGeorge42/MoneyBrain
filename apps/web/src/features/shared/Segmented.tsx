/**
 * 共享分段切换：Mantine SegmentedControl 的项目级封装。
 *
 * 只用于同一上下文内的互斥选项 / 模式 / 参数切换：按钮同圆角轨道 + 滑动选中背景，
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

/* 三档只决定字号 12 / 13 / 14 与水平内距 6 / 10 / 14（信息密度），高度统一 32px、不随档位或端变化。
   padding-inline 只决定内容宽度；是否铺满统一由 fill 决定，不在档位里臆断长度。 */
const SIZE_VARS: Record<NonNullable<SegmentedProps<string>['size']>, Record<string, string>> = {
  xs: { '--sc-padding': '0 6px', '--sc-font-size': 'var(--mb-font-size-0)' },
  sm: { '--sc-padding': '0 10px', '--sc-font-size': 'var(--mb-font-size-1)' },
  lg: { '--sc-padding': '0 14px', '--sc-font-size': 'var(--mb-font-size-2)' },
}

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = 'sm',
  tone = 'raised',
  fill = false,
  scrollable = false,
  bordered = false,
  className,
}: SegmentedProps<T>) {
  const classes = [
    'mb-shared-seg',
    `mb-shared-seg--${size}`,
    bordered ? 'mb-shared-seg--bordered' : '',
    fill ? 'mb-shared-seg--fill' : '',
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
      radius="var(--mb-radius-sm)"
      withItemsBorders={false}
      vars={() => ({
        root: {
          ...SIZE_VARS[size],
          ...TONE_VARS[tone],
          '--sc-transition-duration': 'var(--mb-dur-2)',
          '--sc-transition-timing-function': 'var(--mb-ease)',
        },
      })}
    />
  )
}
