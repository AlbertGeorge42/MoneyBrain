/**
 * 共享按钮：项目级语义 → Mantine Button 的唯一映射。
 *
 * Mantine 负责 DOM、hover / active / focus / disabled / loading 与焦点环；
 * 本组件只负责三件事：
 * 1. 把项目 variant 映射到 Mantine variant / color；
 * 2. 用 Mantine `vars` 把中性语义色接到项目 token（不改组件内部状态规则）；
 * 3. 用一份 shared CSS 统一三档几何、图标间距与行内链接布局。
 *
 * DOM 契约不变：默认 type="button"，ref / disabled / aria-* / 事件原样透传。
 */
import { Button as MantineButton } from '@mantine/core'
import { forwardRef, type ButtonHTMLAttributes } from 'react'
import './button.css'

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'danger-solid'
  | 'link'
  | 'text'
  | 'nav'

export type ButtonSize = 'sm' | 'md' | 'lg'

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'color' | 'size'> {
  /** 业务语义；不传按 secondary，不再由 feature class 决定外观。 */
  variant?: ButtonVariant
  size?: ButtonSize
  /** 通用按压态：输出 aria-pressed，并由 shared CSS 给统一激活反馈。 */
  pressed?: boolean
  /** 仅 link：需要明确命中区时加边框。 */
  boxed?: boolean
  /** 仅 link：嵌在说明文字后时补行内间距。 */
  inline?: boolean
  loading?: boolean
}

type MantineButtonVariant = 'filled' | 'default' | 'subtle' | 'outline'

interface VariantConfig {
  mantineVariant: MantineButtonVariant
  color?: string
  fw: number | 'inherit'
}

const VARIANT_CONFIG: Record<ButtonVariant, VariantConfig> = {
  primary: { mantineVariant: 'filled', color: 'brand', fw: 600 },
  secondary: { mantineVariant: 'default', fw: 500 },
  ghost: { mantineVariant: 'subtle', fw: 500 },
  danger: { mantineVariant: 'outline', color: 'danger', fw: 500 },
  'danger-solid': { mantineVariant: 'filled', color: 'danger', fw: 600 },
  link: { mantineVariant: 'subtle', color: 'brand', fw: 500 },
  text: { mantineVariant: 'subtle', fw: 'inherit' },
  nav: { mantineVariant: 'subtle', fw: 500 },
}

/** 只覆盖 Mantine 由色阶推导、但项目已有明确语义 token 的变体。 */
function variantVars(variant: ButtonVariant): Record<string, string> {
  switch (variant) {
    case 'secondary':
      return {
        '--button-bg': 'var(--mb-color-surface-raised)',
        '--button-bd': 'var(--mb-border-width) var(--mb-border-style) var(--mb-color-border)',
        '--button-color': 'var(--mb-color-text-secondary)',
        '--button-hover': 'var(--mb-color-surface-hover)',
        '--button-hover-color': 'var(--mb-color-text-primary)',
      }
    case 'ghost':
    case 'nav':
      return {
        '--button-color': 'var(--mb-color-text-secondary)',
        '--button-hover': 'var(--mb-color-surface-hover)',
        '--button-hover-color': 'var(--mb-color-text-primary)',
      }
    case 'link':
      return {
        '--button-color': 'var(--mb-color-accent)',
        '--button-hover': 'transparent',
        '--button-hover-color': 'var(--mb-color-text-primary)',
      }
    case 'text':
      return {
        '--button-bg': 'transparent',
        '--button-hover': 'transparent',
        '--button-bd': 'none',
        '--button-color': 'inherit',
        '--button-hover-color': 'inherit',
      }
    case 'danger':
    case 'danger-solid':
    case 'primary':
    default:
      // danger 的描边 / 填充 / hover 档位全部由 theme-tokens 的 resolver 统一给出。
      return {}
  }
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    pressed,
    boxed = false,
    inline = false,
    loading = false,
    className,
    children,
    type = 'button',
    'aria-pressed': ariaPressed,
    ...rest
  },
  ref,
) {
  const config = VARIANT_CONFIG[variant]
  const classes = [
    'mb-shared-btn',
    `mb-shared-btn--${variant}`,
    size === 'sm' ? 'mb-shared-btn--sm' : '',
    size === 'lg' ? 'mb-shared-btn--lg' : '',
    boxed && variant === 'link' ? 'mb-shared-btn--boxed' : '',
    inline && variant === 'link' ? 'mb-shared-btn--inline' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <MantineButton
      {...rest}
      ref={ref}
      type={type}
      variant={config.mantineVariant}
      color={config.color}
      // 危险色填充档是亮红，theme 的 autoContrast 会误判成黑字；危险按钮固定白字。
      autoContrast={variant === 'danger' || variant === 'danger-solid' ? false : undefined}
      size={size}
      radius="sm"
      fw={config.fw}
      loading={loading}
      aria-pressed={pressed ?? ariaPressed}
      data-pressed={pressed || undefined}
      className={classes}
      classNames={{ label: 'mb-shared-btn-label' }}
      vars={() => ({ root: variantVars(variant) })}
    >
      {children}
    </MantineButton>
  )
})
