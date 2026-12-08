/**
 * 共享按钮：跨 feature 单一实现。
 *
 * DOM 契约：默认 type="button"，原样透传 ref / disabled / aria-* / data-* 与事件。
 * 视觉统一在 button.css，差异用明确 props 表达，不再由各 feature 复制基础样式：
 * - variant：primary / secondary / ghost / danger / danger-solid / clear / toggle / link / text
 * - size：md（默认）/ sm
 * - pressed：toggle 激活态（输出 aria-pressed 驱动激活样式）
 * - armed：danger 待确认态
 * - boxed：link 的带边框命中区变体（原 settings 的 textbtn--boxed）
 * danger / danger-solid 直接是 Mantine Button 的 outline / filled，档位由 resolver 统一选，
 * 不再由业务 CSS 覆盖状态色；其余变体是原生 button。
 */
import { Button as MantineButton } from '@mantine/core'
import { forwardRef, type ButtonHTMLAttributes } from 'react'
import './button.css'

type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'danger-solid'
  | 'clear'
  | 'toggle'
  | 'link'
  | 'text'

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'mb-shared-btn--primary',
  secondary: 'mb-shared-btn--secondary',
  ghost: 'mb-shared-btn--ghost',
  danger: 'mb-shared-btn--danger',
  'danger-solid': 'mb-shared-btn--danger-solid',
  clear: 'mb-shared-btn--clear',
  toggle: 'mb-shared-btn--toggle',
  link: 'mb-shared-link-btn',
  // 行内文字按钮：详情/流水里的可点链接，不占控件高度，各 feature 只补业务色。
  text: 'mb-shared-text-btn',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** 视觉族；省略则用调用方 className 决定（兼容历史一次性样式）。 */
  variant?: ButtonVariant
  size?: 'md' | 'sm'
  /** toggle 激活态，输出 aria-pressed。 */
  pressed?: boolean
  /** danger 待确认态。 */
  armed?: boolean
  /** link 的带边框命中区变体。 */
  boxed?: boolean
  /** link 嵌在说明文字后时补行内间距。 */
  inline?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant, size, pressed, armed, boxed, inline, className, children, type = 'button', ...rest },
  ref,
) {
  const classes = [
    // 基类提供 flex 居中与统一排版；variant 在 CSS 中位于其后，仅覆盖视觉。
    // 缺了基类时带图标的按钮会退化为 inline-block 的基线对齐，图标与文字错位。
    'mb-shared-btn',
    variant ? VARIANT_CLASS[variant] : '',
    boxed && variant === 'link' ? 'mb-shared-link-btn--boxed' : '',
    inline && variant === 'link' ? 'mb-shared-link-btn--inline' : '',
    size === 'sm' ? 'mb-shared-btn--sm' : '',
    armed ? 'is-armed' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ')
  const ariaPressed = variant === 'toggle' ? pressed ?? false : rest['aria-pressed']

  if (variant === 'danger' || variant === 'danger-solid') {
    const solid = variant === 'danger-solid'
    return (
      <MantineButton
        {...rest}
        ref={ref}
        type={type}
        color="danger"
        variant={solid ? 'filled' : 'outline'}
        autoContrast={false}
        radius="sm"
        // 几何与字体对齐共享原生按钮：Mantine 默认档（42/36px、14/12px、600）与项目
        // （38/32px、13px、500/600）不同。vars 在 varsResolver 之后合并，优先级最高。
        vars={() => ({
          root: {
            '--button-height': size === 'sm' ? 'var(--mb-btn-h-sm)' : 'var(--mb-control-h)',
            '--button-padding-x': size === 'sm' ? 'var(--mb-s-2)' : 'var(--mb-s-3)',
            '--button-fz': 'var(--mb-fs-1)',
          },
        })}
        fw={solid ? 600 : 500}
        className={[VARIANT_CLASS[variant], className].filter(Boolean).join(' ') || undefined}
      >
        {children}
      </MantineButton>
    )
  }

  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-pressed={ariaPressed}
      className={classes || undefined}
    >
      {children}
    </button>
  )
})
