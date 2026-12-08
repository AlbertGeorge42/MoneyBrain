/**
 * 图标按钮：Mantine ActionIcon 的项目级封装。
 *
 * 状态、focus 环、loading 与 disabled 全部来自 ActionIcon；
 * 本组件只给三档语义色（neutral / accent / danger）和两档命中区尺寸。
 * 调用方必须提供 aria-label（图标本身无文字）。
 */
import { ActionIcon } from '@mantine/core'
import { forwardRef, type ButtonHTMLAttributes } from 'react'
import './iconButton.css'

export type IconButtonTone = 'neutral' | 'accent' | 'danger'

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'color' | 'size'> {
  /** sm=32px 常规；md=44px 触控目标（shell / 移动端）。 */
  size?: 'sm' | 'md'
  tone?: IconButtonTone
  pressed?: boolean
  loading?: boolean
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    size = 'sm',
    tone = 'neutral',
    pressed,
    loading = false,
    className,
    type = 'button',
    'aria-pressed': ariaPressed,
    ...rest
  },
  ref,
) {
  const classes = [
    'mb-shared-iconbtn',
    `mb-shared-iconbtn--${size}`,
    tone !== 'neutral' ? `mb-shared-iconbtn--${tone}` : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <ActionIcon
      {...rest}
      ref={ref}
      type={type}
      size={size}
      radius="sm"
      variant="subtle"
      color={tone === 'accent' ? 'brand' : tone === 'danger' ? 'danger' : undefined}
      loading={loading}
      aria-pressed={pressed ?? ariaPressed}
      data-pressed={pressed || undefined}
      className={classes}
      vars={() => ({
        root:
          tone === 'danger'
            ? {}
            : {
                '--ai-color': tone === 'accent' ? 'var(--mb-color-accent)' : 'var(--mb-color-text-secondary)',
                '--ai-hover': 'var(--mb-color-surface-hover)',
                '--ai-hover-color': 'var(--mb-color-text-primary)',
              },
      })}
    />
  )
})
