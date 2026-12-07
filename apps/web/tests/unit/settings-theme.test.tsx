/**
 * 设置页：外观主题。
 *
 * 主题三档是真实控件：切换立即改写 Mantine 的 colorScheme（data-mantine-color-scheme + localStorage），
 * 不是只写 localStorage 不改页面。数据分区由 settings-data.test.tsx 覆盖。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MantineProvider, useComputedColorScheme, useMantineColorScheme } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mbColorSchemeManager } from '@/styles/theme/theme-tokens'
import { LedgerProvider } from '@/features/overview/LedgerContext'
import { ToastProvider } from '@/features/shared/toast'
import { SettingsPage } from '@/features/settings/SettingsPage'
import type { Ledger } from '@/features/overview/model'

vi.mock('@/services/api', () => ({
  dataApi: {},
  accountApi: {},
  transactionCategoryApi: {},
  auditEventApi: {},
  transactionApi: {
    getRecycleBin: vi.fn().mockResolvedValue({
      data: { success: true, data: { list: [], accounts: [], categories: [] } },
    }),
  },
}))

const ledger: Ledger = {
  accounts: [{ id: 'a1', name: '招商储蓄卡', kind: 'deposit', balance: 100_000 }],
  categories: [{ id: 'food', name: '餐饮', type: 'expense' }],
  budgets: [],
  transactions: [],
}

function ThemeProbe() {
  const { colorScheme } = useMantineColorScheme()
  const resolved = useComputedColorScheme('light')
  return (
    <span data-testid="theme-probe">
      {`${colorScheme === 'auto' ? 'system' : colorScheme}:${resolved}`}
    </span>
  )
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MantineProvider defaultColorScheme="auto" colorSchemeManager={mbColorSchemeManager}>
        <LedgerProvider initialLedger={ledger}>
          <ToastProvider>
            <SettingsPage device="desktop" dataState="normal" onRetry={() => {}} />
            <ThemeProbe />
          </ToastProvider>
        </LedgerProvider>
      </MantineProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  window.localStorage.clear()
  document.documentElement.removeAttribute('data-mantine-color-scheme')
})

afterEach(() => {
  cleanup()
})

describe('外观主题', () => {
  it('三档切换立即生效：data-mantine-color-scheme、Mantine colorScheme 与 localStorage 同步', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '外观主题' }))

    const group = screen.getByRole('radiogroup', { name: '外观主题' })
    const dark = within(group).getByRole('radio', { name: '深色' })
    const system = within(group).getByRole('radio', { name: '跟随系统' })

    // 默认跟随系统；测试环境 prefers-color-scheme 非深色，解析为浅色。
    expect(screen.getByTestId('theme-probe').textContent).toBe('system:light')

    fireEvent.click(dark)
    expect(dark).toHaveAttribute('aria-checked', 'true')
    expect(within(group).getByRole('radio', { name: '浅色' })).toHaveAttribute('aria-checked', 'false')
    expect(document.documentElement).toHaveAttribute('data-mantine-color-scheme', 'dark')
    expect(window.localStorage.getItem('moneybrain-theme-mode')).toBe('dark')
    expect(screen.getByTestId('theme-probe').textContent).toBe('dark:dark')

    // 键盘可达：真实 button[role=radio] 可获得焦点并被 Enter 触发的浏览器默认行为覆盖。
    dark.focus()
    expect(dark).toHaveFocus()

    fireEvent.click(system)
    expect(system).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement).toHaveAttribute('data-mantine-color-scheme', 'light')
    expect(window.localStorage.getItem('moneybrain-theme-mode')).toBe('auto')
    expect(screen.getByTestId('theme-probe').textContent).toBe('system:light')
  })
})
