/**
 * 页头动作按钮：复用共享 Button 的 ghost 语义。
 * 视觉、尺寸与状态全部由 Button 负责，本文件不再维护独立按钮样式。
 */
import type { ReactNode } from 'react'
import { Button } from './Button'

export function HeadAction({
  children,
  onClick,
  ariaExpanded,
  ariaLabel,
}: {
  children: ReactNode
  onClick: () => void
  ariaExpanded?: boolean
  ariaLabel?: string
}) {
  return (
    <Button variant="ghost" size="sm" aria-expanded={ariaExpanded} aria-label={ariaLabel} onClick={onClick}>
      {children}
    </Button>
  )
}
