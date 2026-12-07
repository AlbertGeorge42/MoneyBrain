/**
 * 设置页数据区（API 模式）
 *
 * 覆盖本批的安全底线：
 * - 数据区不暴露备份配置：备份由后端内部管理；
 * - 导出与导入共用一个日期选择器，预览阶段只读；
 * - 导入必须先进预览、确认后才写库，成功后显示本批笔数；
 * - 两种清空只调用各自的端点，确认词逐字校验。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MantineProvider } from '@mantine/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LedgerProvider } from '@/features/overview/LedgerContext'
import { ToastProvider } from '@/features/shared/toast'
import { SettingsPage } from '@/features/settings/SettingsPage'
import type { Ledger } from '@/features/overview/model'

const mocks = vi.hoisted(() => ({
  exportCustom: vi.fn(),
  previewImport: vi.fn(),
  importBackup: vi.fn(),
  clearAll: vi.fn(),
  clearTransactions: vi.fn(),
}))

vi.mock('@/services/api', () => ({
  dataApi: {
    exportCustom: mocks.exportCustom,
    previewImport: mocks.previewImport,
    importBackup: mocks.importBackup,
    clearAll: mocks.clearAll,
    clearTransactions: mocks.clearTransactions,
  },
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

const ok = <T,>(data: T) => ({ data: { success: true, data } })

const previewResult = {
  imported: { transactions: 5, accounts: 1, accountCategories: 0, transactionCategories: 1, budgets: 0, investmentSnapshots: 0, investmentItems: 0 },
  updated: {},
  skipped: { transactions: 0 },
  errors: [],
  summary: {
    total: 5,
    amountTotal: 50_000,
    dateFrom: '2026-03-01',
    dateTo: '2026-03-05',
    unknownAccounts: ['新账户'],
    unknownCategories: ['测试分类'],
    duplicates: 0,
    skippedRows: [],
    autoFixedRows: 0,
  },
}

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MantineProvider defaultColorScheme="auto">
        <LedgerProvider initialLedger={ledger}>
          <ToastProvider>
            <SettingsPage device="desktop" dataState="normal" onRetry={() => {}} />
          </ToastProvider>
        </LedgerProvider>
      </MantineProvider>
    </QueryClientProvider>,
  )
}

async function openDataSection() {
  fireEvent.click(screen.getByRole('button', { name: /^数据$/ }))
}

/** 全页只有一个日期选择器：打开起始日期浮层，选快捷预设并应用。 */
async function applyDatePreset(preset: string) {
  fireEvent.click(screen.getByRole('button', { name: /起始日期/ }))
  const panel = await screen.findByRole('dialog', { name: '选择日期区间' })
  fireEvent.click(within(panel).getByRole('button', { name: preset }))
  fireEvent.click(screen.getByRole('button', { name: '应用' }))
}

function chooseFile() {
  const file = new File(['x'], 'sample.csv', { type: 'text/csv' })
  fireEvent.change(screen.getByTestId('import-file-input'), { target: { files: [file] } })
  return file
}

describe('设置页数据区（API 模式）', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset())
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock'),
      revokeObjectURL: vi.fn(),
    })
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('数据页按导出 → 导入 → 危险操作分组，日期选择器只有一份', async () => {
    renderPage()
    await openDataSection()

    const exportData = screen.getByRole('heading', { name: '导出', level: 3 })
    const importData = screen.getByRole('heading', { name: '导入', level: 3 })
    const danger = screen.getByRole('heading', { name: '危险操作', level: 3 })
    const order = [exportData, importData, danger]
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING)
        .toBeGreaterThan(0)
    }

    expect(screen.getAllByRole('button', { name: /起始日期/ })).toHaveLength(1)
    expect(screen.getByText('交易日期范围（留空为全部）')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '选择文件' })).toBeInTheDocument()
    expect(screen.queryByText('导入记录')).not.toBeInTheDocument()
    expect(screen.queryByText('明文')).not.toBeInTheDocument()
    expect(screen.queryByText('可撤销')).not.toBeInTheDocument()
  })

  it('数据区不暴露备份配置与期初余额：备份由后端内部管理', async () => {
    renderPage()
    await openDataSection()

    expect(screen.queryByRole('heading', { name: '备份' })).not.toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /备份账本|自动备份/ })).not.toBeInTheDocument()
    expect(screen.queryByText('账户期初')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /补录期初余额/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '清空账本' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText('系统会在清空前自动留一份备份。')).toBeInTheDocument()
    expect(within(sheet).queryByRole('button', { name: /导出备份/ })).not.toBeInTheDocument()
  })

  it('清空账本：确认词不符不写库，逐字匹配后调用 clearAll', async () => {
    renderPage()
    await openDataSection()

    fireEvent.click(screen.getByRole('button', { name: '清空账本' }))
    const sheet = await screen.findByRole('dialog')
    mocks.clearAll.mockResolvedValue(ok({ message: '所有数据已清空' }))

    fireEvent.change(within(sheet).getByPlaceholderText('清空账本'), {
      target: { value: '清空账' },
    })
    fireEvent.click(within(sheet).getByRole('button', { name: '确认清空' }))
    expect(mocks.clearAll).not.toHaveBeenCalled()

    fireEvent.change(within(sheet).getByPlaceholderText('清空账本'), {
      target: { value: '清空账本' },
    })
    fireEvent.click(within(sheet).getByRole('button', { name: '确认清空' }))
    await waitFor(() => expect(mocks.clearAll).toHaveBeenCalledTimes(1))
  })

  it('清空交易是独立入口：说明保留范围，确认词不同，只调用 clearTransactions', async () => {
    renderPage()
    await openDataSection()

    fireEvent.click(screen.getByRole('button', { name: '清空交易' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByText(/账户、分类、预算与快照保留/)).toBeInTheDocument()
    expect(within(sheet).getByText('输入「清空交易」确认')).toBeInTheDocument()

    fireEvent.change(within(sheet).getByPlaceholderText('清空交易'), {
      target: { value: '清空交易' },
    })
    mocks.clearTransactions.mockResolvedValue(ok({ message: '交易数据已清空' }))
    fireEvent.click(within(sheet).getByRole('button', { name: '确认清空' }))

    await waitFor(() => expect(mocks.clearTransactions).toHaveBeenCalledTimes(1))
    expect(mocks.clearAll).not.toHaveBeenCalled()
  })

  it('导入先预览再确认，成功后只显示本批笔数，不再有导入记录', async () => {
    mocks.previewImport.mockResolvedValue(ok({ result: previewResult, willOverwrite: [] }))
    mocks.importBackup.mockResolvedValue(ok({ ...previewResult, importId: 'batch-1' }))

    renderPage()
    await openDataSection()
    const file = chooseFile()
    expect(screen.getByText('sample.csv')).toBeInTheDocument()

    // 预览前不写库
    expect(mocks.importBackup).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '解析并预览' }))

    const preview = await screen.findByTestId('import-preview')
    expect(preview.textContent).toContain('2026-03-01 ~ 2026-03-05')
    expect(preview.textContent).toContain('新账户')
    expect(preview.textContent).toContain('测试分类')
    // 预览阶段共用日期只读，避免预览条件与执行条件不一致。
    expect(screen.queryByRole('button', { name: /起始日期/ })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))
    await waitFor(() => expect(mocks.importBackup).toHaveBeenCalledWith(file, expect.any(Object)))
    await waitFor(() => expect(screen.getAllByText(/这批导入了 5 笔/).length).toBeGreaterThan(0))
    expect(screen.queryByText('sample.csv')).not.toBeInTheDocument()
    expect(screen.queryByText('导入记录')).not.toBeInTheDocument()
  })

  it('可读导出按勾选类型与交易日期范围调用独立端点', async () => {
    mocks.exportCustom.mockResolvedValue({
      data: new Blob(['csv']),
      headers: { 'content-disposition': 'attachment; filename=moneybrain-transactions-2026-12-07.csv' },
    })
    renderPage()
    await openDataSection()

    fireEvent.click(screen.getByLabelText('账户与分类（JSON）'))
    await applyDatePreset('本月')
    fireEvent.click(screen.getByRole('button', { name: '预览导出' }))
    expect(screen.getByTestId('export-preview').textContent).toContain('账户与分类（JSON）')
    fireEvent.click(screen.getByRole('button', { name: '确认导出' }))

    await waitFor(() =>
      expect(mocks.exportCustom).toHaveBeenCalledWith(
        expect.objectContaining({
          includes: expect.arrayContaining(['transactions', 'config']),
          startDate: expect.any(String),
          endDate: expect.any(String),
        }),
      ),
    )
  })

  it('导入把共用日期范围交给预览与正式导入，步骤与导出对称', async () => {
    mocks.previewImport.mockResolvedValue(
      ok({ result: { ...previewResult, summary: { ...previewResult.summary, dateFilteredRows: 2 } }, willOverwrite: [] }),
    )
    mocks.importBackup.mockResolvedValue(ok({ ...previewResult, importId: 'batch-2' }))
    renderPage()
    await openDataSection()

    chooseFile()
    await applyDatePreset('本月')
    fireEvent.click(screen.getByRole('button', { name: '解析并预览' }))

    await waitFor(() =>
      expect(mocks.previewImport).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({ startDate: expect.any(String), endDate: expect.any(String) }),
      ),
    )
    expect((await screen.findByTestId('import-preview')).textContent).toContain('按日期过滤')
    expect(screen.getAllByRole('button', { name: '上一步' })).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))
    await waitFor(() =>
      expect(mocks.importBackup).toHaveBeenCalledWith(
        expect.any(File),
        expect.objectContaining({ startDate: expect.any(String), endDate: expect.any(String) }),
      ),
    )
  })
})
