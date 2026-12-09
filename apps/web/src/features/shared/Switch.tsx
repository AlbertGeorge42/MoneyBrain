/**
 * 共享开关：Mantine Switch 的项目级封装。
 *
 * 只承载真正是「开关」的场景（预算启停）。配置筛选里的按压态属于动作按钮，
 * 用 Button 的通用 pressed 状态，不再伪装成开关。
 */
import { Switch as MantineSwitch } from '@mantine/core'
import type { ReactNode } from 'react'
import './switch.css'

export function Switch({
  checked,
  onChange,
  disabled,
  ariaLabel,
  text,
  description,
}: {
  checked: boolean
  onChange: (next: boolean) => void
  disabled?: boolean
  ariaLabel?: string
  text?: ReactNode
  description?: ReactNode
}) {
  return (
    <MantineSwitch
      className="mb-shared-switch"
      checked={checked}
      onChange={(event) => onChange(event.currentTarget.checked)}
      disabled={disabled}
      aria-label={ariaLabel}
      label={text}
      description={description}
      size="sm"
      radius="xl"
      color="brand"
      vars={() => ({
        root: {
          '--switch-width': '34px',
          '--switch-height': '20px',
          '--switch-thumb-size': '14px',
        },
      })}
      styles={{ label: { fontSize: 'var(--mb-font-size-0)', color: checked ? 'var(--mb-color-accent)' : 'var(--mb-color-text-secondary)' } }}
    />
  )
}
