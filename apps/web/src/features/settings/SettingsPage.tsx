/**
 * 设置页（HF 批次 4）
 *
 * 结构以 concept-design「设置信息架构」为准：
 * - PC：左导航 + 右内容，同一时间只显示一个分区；
 * - 移动：入口列表 → 全屏二级页（页头 ‹ 返回）；
 * - 分区渲染在 Section 组件内，页面只持有跨分区状态与写操作；
 * - 配置行统一模板：⠿ 占位 + 图标 + 名称（摘要）+ 行尾 ⋯ 菜单。
 */
import { useEffect, useState } from 'react'
import { useComputedColorScheme, useMantineColorScheme } from '@mantine/core'
import { useToast, type ToastOptions } from '@/features/shared/toastContext'
import { Button } from '@/features/shared/Button'
import { EmptyState } from '@/features/shared/EmptyState'
import { ChevronLeft, Plus, Wallet } from 'lucide-react'
import type { ThemeMode } from '@/features/shared/types'
import { downloadBlob, todayFilename } from '@/utils/download'
import { dataApi } from '@/services/api'
import type { DataDateRange, ExportPreview, ImportBackupResult, ImportPreview } from '@contracts/types'
import type { BackupDataType } from '@contracts/constants'
import { getApiErrorMessage } from '@/services/apiError'
import { unwrapApiData } from '@/services/apiResult'
import { useLedger } from '@/features/overview/ledgerStore'
import type { TxType } from '@/features/overview/model'
import { ErrorPanel, LoadingSkeleton } from '@/features/shared/StateViews'
import { PageShell } from '@/features/shared/skeleton/PageShell'
import type { DataState, DeviceMode } from '@/features/shared/types'
import {
  readDisplaySettings,
  writeDisplaySettings,
  type DisplaySettings,
} from '@/features/transactions/displaySettings'
import { sectionMeta, type SectionId } from './settingsModel'
import { accountGroupCount } from '@/features/ledger-config/model'
import { LedgerConfigSheets } from '@/features/ledger-config/LedgerConfigSheets'
import { useLedgerConfigController } from '@/features/ledger-config/useLedgerConfigController'
import { LedgerConfigSection } from '@/features/ledger-config/LedgerConfigSection'
import { AppearanceSection } from './AppearanceSection'
import { DisplaySection } from './DisplaySection'
import { DataSection } from './DataSection'
import { SettingsDesktopNav, SettingsMobileList } from './SettingsNav'
import { ClearSheet } from './ClearSheet'
import { CLEAR_WORD, type ClearMode, type DataBusy } from './settingsData'
import './settings.css'

interface SettingsPageProps {
  device: DeviceMode
  dataState: DataState
  onRetry: () => void
}

function countByType(categories: readonly { type: TxType }[], type: TxType): number {
  return categories.filter((category) => category.type === type).length
}

export function SettingsPage({ device, dataState, onRetry }: SettingsPageProps) {
  const { ledger } = useLedger()
  const [active, setActive] = useState<SectionId>('accounts')
  const [openSection, setOpenSection] = useState<SectionId | null>(null)
  const { notify: pushToast } = useToast()
  const notify = (message: string, options?: ToastOptions) => {
    pushToast(message, options)
  }
  const [display, setDisplay] = useState<DisplaySettings>(readDisplaySettings)
  const config = useLedgerConfigController({ notify })

  /* ===== 外观主题：直接读写 Mantine 的 colorScheme（light / dark / auto） ===== */
  const { colorScheme, setColorScheme } = useMantineColorScheme()
  const currentTheme = useComputedColorScheme('light')
  const themeMode: ThemeMode = colorScheme === 'auto' ? 'system' : colorScheme

  /* ===== 数据：导入 / 导出 / 清空（备份由后端内部管理） ===== */
  const [dataBusy, setDataBusy] = useState<DataBusy>(null)
  // 导出与导入同构：配置 → 预览 → 确认，共用一份交易日期范围。
  const [exportKinds, setExportKinds] = useState<BackupDataType[]>(['transactions'])
  const [exportReviewed, setExportReviewed] = useState(false)
  const [exportPreview, setExportPreview] = useState<ExportPreview | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exchangeRange, setExchangeRange] = useState<DataDateRange>({})
  const [importFile, setImportFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const [lastImport, setLastImport] = useState<ImportBackupResult | null>(null)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearMode, setClearMode] = useState<ClearMode>('ledger')
  const [clearWord, setClearWord] = useState('')
  const [clearError, setClearError] = useState<string | null>(null)

  const resetTransient = config.resetTransient
  useEffect(() => {
    resetTransient()
  }, [active, openSection, resetTransient])

  useEffect(() => {
    writeDisplaySettings(display)
  }, [display])

  /** 导出预览与正式导出共用 includes / 日期范围；条数由后端按导出内容统计。 */
  const runExportPreview = async () => {
    if (dataBusy || exportKinds.length === 0) return
    setDataBusy('preview')
    setExportError(null)
    setExportPreview(null)
    try {
      const response = await dataApi.previewExport({ includes: exportKinds, ...exchangeRange })
      setExportPreview(unwrapApiData(response))
      setExportReviewed(true)
    } catch (error) {
      setExportError(getApiErrorMessage(error, '导出预览失败，请重试'))
    } finally {
      setDataBusy(null)
    }
  }

  /** 可读导出：明文 CSV / JSON / ZIP，日期只筛交易，不能替代备份。 */
  const exportReadable = async (includes: BackupDataType[], range: DataDateRange) => {
    if (dataBusy || includes.length === 0) return
    setDataBusy('export-readable')
    setExportError(null)
    try {
      const response = await dataApi.exportCustom({ includes, ...range })
      const disposition = String(response.headers['content-disposition'] ?? '')
      const matched = /filename="?([^";]+)"?/i.exec(disposition)
      const filename = matched?.[1] ?? todayFilename('moneybrain-export', 'zip')
      await downloadBlob(response.data, filename)
      notify(`已导出 ${filename}`)
      setExportReviewed(false)
      setExportPreview(null)
      setExchangeRange({})
    } catch (error) {
      setExportError(getApiErrorMessage(error, '导出失败，请重试'))
    } finally {
      setDataBusy(null)
    }
  }

  const backExchange = () => {
    setExportReviewed(false)
    setExportPreview(null)
    setPreview(null)
    setImportError(null)
    setExportError(null)
  }

  /** 日期是导出与导入共用的配置；一改就作废两侧预览，避免预览与实际执行条件不一致。 */
  const changeRange = (range: DataDateRange) => {
    setExchangeRange(range)
    backExchange()
  }

  const runImportPreview = async () => {
    if (!importFile) {
      setImportError('请选择要导入的备份文件')
      return
    }
    if (dataBusy) return
    setDataBusy('preview')
    setImportError(null)
    setPreview(null)
    try {
      const response = await dataApi.previewImport(importFile, { mode: 'merge', ...exchangeRange })
      setPreview(unwrapApiData(response))
    } catch (error) {
      setImportError(getApiErrorMessage(error, '解析失败，请检查文件后重试'))
    } finally {
      setDataBusy(null)
    }
  }

  const confirmImport = async () => {
    if (!importFile || !preview || dataBusy) return
    setDataBusy('import')
    setImportError(null)
    try {
      const response = await dataApi.importBackup(importFile, { mode: 'merge', ...exchangeRange })
      const result = unwrapApiData(response)
      setLastImport(result)
      setImportFile(null)
      setExchangeRange({})
      setPreview(null)
      const created = result.summary?.unknownAccounts ?? []
      notify(
        created.length > 0
          ? `这批导入了 ${result.imported.transactions} 笔；新建账户请到「账户分类」设置期初余额`
          : `这批导入了 ${result.imported.transactions} 笔`,
      )
      onRetry()
    } catch (error) {
      setImportError(getApiErrorMessage(error, '导入失败，数据没有写入，可重试'))
    } finally {
      setDataBusy(null)
    }
  }

  const openClearSheet = (mode: ClearMode) => {
    setClearMode(mode)
    setClearOpen(true)
    setClearWord('')
    setClearError(null)
  }

  const confirmClear = async () => {
    if (dataBusy) return
    const expected = CLEAR_WORD[clearMode]
    if (clearWord.trim() !== expected) {
      setClearError(`请输入「${expected}」以确认`)
      return
    }
    setDataBusy(`clear:${clearMode}`)
    setClearError(null)
    try {
      if (clearMode === 'transactions') {
        await dataApi.clearTransactions()
        notify('交易已清空')
      } else {
        await dataApi.clearAll()
        notify('账本已清空')
      }
      setClearOpen(false)
      setClearWord('')
      onRetry()
    } catch (error) {
      setClearError(getApiErrorMessage(error, '清空失败，数据没有变化，可重试'))
    } finally {
      setDataBusy(null)
    }
  }

  /* ===== 分区内容 ===== */

  const renderSection = (id: SectionId) => {
    switch (id) {
      case 'accounts':
      case 'categories':
      case 'cashflow':
        return <LedgerConfigSection ledger={ledger} controller={config} tab={id} device={device} />
      case 'appearance':
        return (
          <AppearanceSection
            themeMode={themeMode}
            currentTheme={currentTheme}
            onThemeChange={(mode) => setColorScheme(mode === 'system' ? 'auto' : mode)}
          />
        )
      case 'display':
        return (
          <DisplaySection
            display={display}
            onChange={(patch) => setDisplay((current) => ({ ...current, ...patch }))}
          />
        )
      case 'data':
        return (
          <DataSection
            device={device}
            dataBusy={dataBusy}
            lastImport={lastImport}
            exchange={{
              kinds: exportKinds,
              onKindsChange: setExportKinds,
              range: exchangeRange,
              onRangeChange: changeRange,
              exportReviewed,
              exportPreview,
              exportError,
              onPreviewExport: () => void runExportPreview(),
              onExport: () => void exportReadable(exportKinds, exchangeRange),
              onFileChange: (file) => {
                setImportFile(file)
                setPreview(null)
                setImportError(null)
              },
              importFile,
              preview,
              importError,
              onPreviewImport: () => void runImportPreview(),
              onImport: () => void confirmImport(),
              onBack: backExchange,
            }}
            onOpenClearSheet={openClearSheet}
            onRestored={onRetry}
          />
        )
      default:
        return null
    }
  }

  /* ===== 导航 ===== */

  const summaries: Record<SectionId, string> = {
    accounts: `资产 ${config.assetGroups.reduce((sum, group) => sum + accountGroupCount(group), 0)} · 负债 ${config.liabilityGroups.reduce((sum, group) => sum + accountGroupCount(group), 0)}`,
    categories: `收入 ${countByType(ledger.categories, 'income')} · 支出 ${countByType(ledger.categories, 'expense')}`,
    cashflow: '3 组标记 · 4 类活动',
    appearance: themeMode === 'system' ? '跟随系统' : themeMode === 'dark' ? '深色' : '浅色',
    display: '列显隐 · 排序',
    data: '导入 · 导出 · 近期备份',
  }

  if (dataState === 'loading') {
    return (
      <PageShell>
        <LoadingSkeleton device={device} variant="settings" />
      </PageShell>
    )
  }
  if (dataState === 'error') {
    return (
      <PageShell>
        <ErrorPanel onRetry={onRetry} />
      </PageShell>
    )
  }

  const empty = dataState === 'empty'

  const body = empty ? (
    <EmptyState
      icon={<Wallet size={28} />}
      title="还没有账户"
      description="账本为空时设置也可以先配好：从第一个账户开始，分类与现金流标记随后补齐。"
      action={
        <Button
          variant="primary"
          onClick={() => config.setEditor({ kind: 'account', mode: 'create', preset: 'deposit' })}
        >
          <Plus size={16} />
          新增账户
        </Button>
      }
    />
  ) : device === 'desktop' ? (
    <div className="mb-set-layout">
      <SettingsDesktopNav active={active} onSelect={setActive} />
      <section
        className={active === 'data' ? 'mb-set-panel mb-set-panel--data' : 'mb-set-panel'}
        aria-labelledby="mb-set-panel-title"
      >
        <div className="mb-set-panel-head">
          <h2 id="mb-set-panel-title" className="mb-shared-sec-title">
            {sectionMeta(active).label}
          </h2>
        </div>
        {renderSection(active)}
      </section>
    </div>
  ) : (
    <>
      <SettingsMobileList onOpen={setOpenSection} summaries={summaries} />
      {openSection && (
        <div className="mb-set-overlay" role="dialog" aria-label={sectionMeta(openSection).label}>
          <header className="mb-set-overlay-head">
            <Button
              className="mb-set-back"
              onClick={() => setOpenSection(null)}
            >
              <ChevronLeft size={18} />
              返回
            </Button>
            <h2 className="mb-set-overlay-title">{sectionMeta(openSection).label}</h2>
            <span className="mb-set-back-space" aria-hidden="true" />
          </header>
          <div className="mb-set-overlay-body">{renderSection(openSection)}</div>
        </div>
      )}
    </>
  )

  return (
    <div className="mb-set-page mb-settings-host" data-device={device}>
      <PageShell
        head={
          empty || device !== 'desktop' ? undefined : (
            <header className="mb-set-head">
              <h1 className="mb-set-title">设置</h1>
            </header>
          )
        }
      >
        {body}
      </PageShell>
      <LedgerConfigSheets controller={config} device={device} ledger={ledger} />
      <ClearSheet
        device={device}
        mode={clearMode}
        opened={clearOpen}
        clearing={dataBusy === `clear:${clearMode}`}
        clearWord={clearWord}
        error={clearError}
        onClose={() => setClearOpen(false)}
        onWordChange={(word) => {
          setClearWord(word)
          setClearError(null)
        }}
        onConfirm={() => void confirmClear()}
      />
    </div>
  )
}
