/**
 * 共享页签：Mantine Tabs 的薄封装，只渲染 List。
 *
 * 用于有独立内容区域与导航语义的切换：文字选中态 + 底部指示线，
 * 不使用 Segmented 的胶囊轨道或滑动背景。键盘导航、role=tablist/tab
 * 与激活态全部来自 Mantine；Panel 由 MantineTabs.Panel 提供，业务可只渲染 List，
 * 面板内容自行按当前 tab 管理。样式在 tabs.css，禁止与 Segmented 混用。
 */
import { Tabs as MantineTabs } from '@mantine/core'
import type { ReactNode } from 'react'
import './tabs.css'

export interface TabItem<T extends string> {
  id: T
  label: ReactNode
}

interface TabsProps<T extends string> {
  label: string
  value: T
  items: readonly TabItem<T>[]
  onChange: (next: T) => void
  scrollable?: boolean
  className?: string
}

function TabsRoot<T extends string>({
  label,
  value,
  items,
  onChange,
  scrollable = false,
  className,
}: TabsProps<T>) {
  const rootClass = ['mb-shared-tabs', className].filter(Boolean).join(' ')
  const listClass = [
    'mb-shared-tabs-list',
    scrollable ? 'mb-shared-tabs-list--scrollable' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <MantineTabs
      className={rootClass}
      value={value}
      onChange={(next) => next && onChange(next as T)}
      variant="default"
      radius="sm"
      vars={() => ({
        root: {
          '--tabs-color': 'var(--mb-color-accent)',
        },
      })}
      classNames={{
        list: listClass,
        tab: 'mb-shared-tabs-tab',
      }}
    >
      <MantineTabs.List aria-label={label}>
        {items.map((item) => (
          <MantineTabs.Tab key={item.id} value={item.id}>
            {item.label}
          </MantineTabs.Tab>
        ))}
      </MantineTabs.List>
    </MantineTabs>
  )
}

export const Tabs = Object.assign(TabsRoot, { Panel: MantineTabs.Panel })
