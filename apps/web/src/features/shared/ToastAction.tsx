/**
 * 轻提示里的文字操作：Mantine UnstyledButton 的项目级封装。
 * 三族 toast 共用同一份无下划线、继承色的轻量视觉。
 */
import { UnstyledButton } from '@mantine/core'
import type { ReactNode } from 'react'
import './toast.css'

export function ToastAction({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <UnstyledButton className="mb-shared-toast-action" type="button" onClick={onClick}>
      {children}
    </UnstyledButton>
  )
}
