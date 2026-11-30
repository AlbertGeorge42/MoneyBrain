import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from 'react'
import { Search, SlidersHorizontal, X } from 'lucide-react'
import { useLedger } from '@/features/overview/ledgerStore'
import {
  CURRENT_MONTH_LABEL,
  TODAY,
  getCategory,
  getCategoryName,
} from '@/features/overview/model'
import { EMPTY_LEDGER } from '@/features/overview/apiLedger'
import { ColdStartGuide, ErrorPanel, LoadingSkeleton } from '@/features/shared/StateViews'
import { Card } from '@/features/shared/Card'
import { Button } from '@/features/shared/Button'
import { ControlRow } from '@/features/shared/skeleton/ControlRow'
import { PageShell } from '@/features/shared/skeleton/PageShell'
import { ToastViewport } from '@/features/shared/toast'
import { useToast } from '@/features/shared/toastContext'
import type { DataState, DeviceMode } from '@/features/shared/types'
import { BatchBar } from './BatchBar'
import { BatchCategoryDialog, BatchDeleteDialog } from './BatchDialogs'
import {
  DesktopDisplayPanel,
  MobileDisplayDrawer,
} from './DisplayPanel'
import { DEFAULT_DISPLAY, readDisplaySettings, writeDisplaySettings, type DisplaySettings } from './displaySettings'
import {
  DesktopFilterPanel,
  MobileFilterDrawer,
} from './FilterPanel'
import { TransactionDetailPanel } from './TransactionDetailPanel'
import { useDetailActions } from './useDetailActions'
import { TransactionsList } from './TransactionsList'
import { useTransactionDetail, useTransactionQuery } from './transactionQuery'
import type { LedgerMutationOutcome } from '@/features/overview/ledgerStore'
import {
  EMPTY_ADVANCED,
  TYPE_OPTIONS,
  filterChips,
  groupTransactions,
  hasActiveFilters,
  readFiltersFromSearch,
  splitTotalsByToday,
  writeFiltersToSearch,
  type AdvancedFilters,
  type TypeFilter,
} from './filters'
import './transactions.css'
import './transactions-detail.css'
import './transactions-touch.css'

interface TransactionsPageProps {
  device: DeviceMode
  dataState: DataState
  batchMode: boolean
  onBatchModeChange: (next: boolean) => void
  displayOpen: boolean
  onDisplayToggle: () => void
  onRetry: () => void
  onCreateAccount: () => void
  /** 记一笔：打开快速记账（引导第二步）。 */
  onRecord: () => void
  onImport: () => void
  /** 打开报表页（引导第三步）。 */
  onOpenReports: () => void
}

function PageHead({
  device,
  dataState,
  count,
  periodLabel,
}: {
  device: DeviceMode
  dataState: DataState
  count: number
  periodLabel: string
}) {
  // 页头「共 N 笔」已是本月口径（不含未来）；未来记录在列表里以「未来」分组自证。
  const note =
    dataState === 'normal'
      ? `共 ${count} 笔`
      : dataState === 'loading'
        ? '正在读取本地账本'
        : dataState === 'empty'
          ? '尚未开始记账'
          : '本地账本读取失败'

  if (device === 'mobile') {
    return (
      <p className="mb-shell-page-meta">
        {periodLabel} · {note}
      </p>
    )
  }

  return (
    <div className="mb-shell-page-head">
      <h1 className="mb-shell-page-title">流水</h1>
      <span className="mb-shell-meta">{periodLabel}</span>
      <p className="mb-shell-sub">{note}</p>
    </div>
  )
}

function Toolbar({
  query,
  type,
  advancedOpen,
  batchMode,
  displayOpen,
  showDisplay,
  onQuery,
  onType,
  onAdvancedToggle,
  onBatchToggle,
  onDisplayToggle,
  searchRef,
}: {
  query: string
  type: TypeFilter
  advancedOpen: boolean
  batchMode: boolean
  displayOpen: boolean
  showDisplay: boolean
  onQuery: (next: string) => void
  onType: (next: TypeFilter) => void
  onAdvancedToggle: () => void
  onBatchToggle: () => void
  onDisplayToggle: () => void
  searchRef: Ref<HTMLInputElement>
}) {
  return (
    <section className="mb-tx-toolbar" aria-label="流水工具栏">
      <div className="mb-tx-toolbar-row">
        <label className="mb-tx-search" htmlFor="mb-tx-search-input">
          <Search size={16} className="mb-tx-search-icon" aria-hidden="true" />
          <input
            ref={searchRef}
            id="mb-tx-search-input"
            className="mb-tx-search-input"
            type="search"
            placeholder="搜索备注、账户、分类…"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            autoComplete="off"
          />
          {query && (
            <Button
              className="mb-tx-search-clear"
              aria-label="清空搜索"
              onClick={() => onQuery('')}
            >
              <X size={14} />
            </Button>
          )}
        </label>

        <div className="mb-tx-type-group" role="group" aria-label="类型筛选">
          {TYPE_OPTIONS.map((option) => (
            <Button
              key={option.value}
              className={option.value === type ? 'mb-tx-type is-active' : 'mb-tx-type'}
              aria-pressed={option.value === type}
              onClick={() => onType(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <div className="mb-tx-actions">
          <Button
            variant="toggle" pressed={advancedOpen}
            aria-expanded={advancedOpen}
            aria-controls="mb-tx-filter-panel"
            onClick={onAdvancedToggle}
          >
            <SlidersHorizontal size={15} />
            {advancedOpen ? '收起筛选' : '高级筛选'}
          </Button>
          <Button
            variant="toggle" pressed={batchMode}
            aria-pressed={batchMode}
            onClick={onBatchToggle}
          >
            {batchMode ? '退出批量' : '批量'}
          </Button>
          {showDisplay && (
            <Button
              variant="toggle" pressed={displayOpen}
              aria-expanded={displayOpen}
              aria-controls="mb-tx-display-panel"
              onClick={onDisplayToggle}
            >
              显示
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}

function FilterChips({
  chips,
  onClear,
}: {
  chips: { key: string; label: string }[]
  onClear: (key: string) => void
}) {
  if (chips.length === 0) return null
  return (
    <div className="mb-tx-chips" aria-label="当前生效条件">
      {chips.map((chip) => (
        <Button key={chip.key} className="mb-tx-chip" onClick={() => onClear(chip.key)}>
          {chip.label}
          <X size={12} />
        </Button>
      ))}
      <Button
        className="mb-tx-chip-clear"
        onClick={() => onClear('all')}
      >
        清除条件
      </Button>
    </div>
  )
}

export function TransactionsPage({
  device,
  dataState,
  batchMode,
  onBatchModeChange,
  displayOpen,
  onDisplayToggle,
  onRetry,
  onCreateAccount,
  onRecord,
  onImport,
  onOpenReports,
}: TransactionsPageProps) {
  const { ledger, deleteTransactions, setTransactionCategory, undo } = useLedger()
  const { handleSave, handleDelete: deleteDetail, handleLinkRefund, handleCreateRefund } = useDetailActions()
  // 引导进度：empty 态按定义没有账户与流水；否则按账本实际内容派生。
  const hasAccount = dataState !== 'empty' && ledger.accounts.length > 0
  // 筛选写入 URL：返回列表（含报表下钻）时还原分类/期间，避免静默丢失。
  // API 账本异步到达：分类/账户要等账本就绪才能校验。先冻结进入时的 query，
  // 待分类可用后一次性初始化——否则深链里的分类会被误判为无效，随后 URL 回写把它抹掉。
  const initialSearch = useRef(typeof window === 'undefined' ? '' : window.location.search)
  const [hydrated, setHydrated] = useState(false)
  const [query, setQuery] = useState('')
  const [type, setType] = useState<TypeFilter>('all')
  const [advanced, setAdvanced] = useState<AdvancedFilters>(EMPTY_ADVANCED)
  const [restoreNotice, setRestoreNotice] = useState<string[]>([])
  const [includeExcluded, setIncludeExcluded] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [display, setDisplay] = useState<DisplaySettings>(readDisplaySettings)
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [detailId, setDetailId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<'category' | 'delete' | null>(null)
  const { notify: pushToast } = useToast()
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!batchMode) setSelected(new Set())
  }, [batchMode])

  useEffect(() => {
    writeDisplaySettings(display)
  }, [display])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT'
      if (event.key === '/' && !typing) {
        event.preventDefault()
        searchRef.current?.focus()
      }
      if (event.key === 'Escape') {
        if (dialog) {
          setDialog(null)
          return
        }
        if (displayOpen) {
          onDisplayToggle()
          return
        }
        if (advancedOpen) {
          setAdvancedOpen(false)
          return
        }
        if (batchMode) onBatchModeChange(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [advancedOpen, batchMode, dialog, displayOpen, onBatchModeChange, onDisplayToggle])

  const filters = useMemo(() => ({ query, type, advanced }), [query, type, advanced])

  useEffect(() => {
    setSelected((current) => (current.size > 0 ? new Set() : current))
  }, [filters])

  // 深链还原：账本就绪后一次性初始化筛选，并回到列表顶部（不沿用上一页滚动位置）。
  // dataState 翻到 normal 的那一帧，LedgerProvider 可能还持有上一帧的
  // EMPTY_LEDGER（initialLedger 通过 effect 同步），此时分类为空，深链分类会被误丢。
  // 用「已脱离空占位账本」判断就绪，确保 hydration 读到的是同一份分类。
  const ledgerReady = ledger !== EMPTY_LEDGER

  useEffect(() => {
    if (hydrated || !ledgerReady) return
    const restored = readFiltersFromSearch(initialSearch.current, ledger)
    setQuery(restored.filters.query)
    setType(restored.filters.type)
    setAdvanced(restored.filters.advanced)
    setRestoreNotice(restored.dropped)
    setHydrated(true)
    if (hasActiveFilters(restored.filters)) {
      window.scrollTo(0, 0)
      const mobileScroll = document.querySelector('.mb-shell-scroll')
      if (mobileScroll instanceof HTMLElement) mobileScroll.scrollTop = 0
    }
  }, [hydrated, ledgerReady, ledger])

  // URL 是筛选状态的唯一持久层：切页回来、报表下钻都从同一组 query 键还原。
  useEffect(() => {
    if (!hydrated) return
    const search = writeFiltersToSearch(window.location.search, filters)
    const next = `${window.location.pathname}${search}`
    if (next === `${window.location.pathname}${window.location.search}`) return
    window.history.replaceState(window.history.state, '', next)
  }, [filters, hydrated])

  // Transaction Query 是流水页唯一交易数据源：首屏只取 page 1，后续按需加载。
  // 只等 hydration（深链筛选还原）与 metadata，不再等 Ledger 全量就绪。
  const transactions = useTransactionQuery(filters, ledger, hydrated)
  const filtered = transactions.items
  // 是否存在交易以当前查询 total 为准，不再依赖 Ledger 全量集合。
  const hasEntry = dataState !== 'empty' && transactions.total > 0
  const sorted =
    display.sort === 'amount'
      ? [...filtered].sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount))
      : filtered
  // 「本月/未来」以真实账本的今天为准；无快照时退回固定 TODAY 兜底。
  const today = ledger.snapshot?.today ?? TODAY
  const periodLabel = ledger.snapshot?.periodLabel ?? CURRENT_MONTH_LABEL
  const groups = groupTransactions(sorted, today)
  const { current: monthTotals, future: futureTotals } = splitTotalsByToday(filtered, today, {
    includeExcluded,
  })
  const excludedCount = filtered.filter((transaction) => transaction.excludeFromIncomeExpense).length
  const chips = filterChips(ledger, filters)
  // 详情优先命中已加载行（含内嵌关联）；关联方不在本页时才按 id 取单笔。
  // 不再拼接 Ledger 全量交易，也不再递归全量查找。
  const { detail } = useTransactionDetail(detailId, filtered)
  const categoryRoots = ledger.categories.filter(
    (category) =>
      !category.parentId && (category.type === 'expense' || category.type === 'income'),
  )
  const selectedTransactions = filtered.filter((transaction) => selected.has(transaction.id))
  const selectedTypes = new Set(selectedTransactions.map((transaction) => transaction.type))
  const selectedType = selectedTypes.size === 1 ? [...selectedTypes][0] : null
  const canBatchCategory = selectedType === 'expense' || selectedType === 'income'
  const batchCategoryRoots = canBatchCategory
    ? categoryRoots.filter((category) => category.type === selectedType)
    : []
  const batchCategoryHint =
    selected.size > 0 && !canBatchCategory
      ? '含转账 / 退款 / 调整，或混选收支类型，不能批量改分类'
      : undefined
  // 批量条要指出「异类」是谁，而不是只给一句概括理由。
  const excludedFromBatch = selectedTransactions
    .filter((transaction) => transaction.type !== 'expense')
    .map((transaction) => ({
      id: transaction.id,
      label: getCategoryName(ledger, transaction.categoryId),
      reason:
        TYPE_OPTIONS.find((option) => option.value === transaction.type)?.label ?? transaction.type,
    }))
  const selectExpenseOnly = () => {
    setSelected(
      new Set(
        selectedTransactions
          .filter((transaction) => transaction.type === 'expense')
          .map((transaction) => transaction.id),
      ),
    )
  }

  const notify = useCallback(
    (message: string, undo?: () => void) => {
      pushToast(message, {
        variant: 'stack',
        action: undo ? { label: '撤销', run: undo } : undefined,
      })
    },
    [pushToast],
  )

  const clearKey = (key: string) => {
    if (key === 'all') {
      setQuery('')
      setType('all')
      setAdvanced(EMPTY_ADVANCED)
      return
    }
    if (key === 'type') {
      setType('all')
      return
    }
    if (key === 'account') {
      setAdvanced((current) => ({ ...current, accountId: '' }))
      return
    }
    if (key === 'category') {
      setAdvanced((current) => ({ ...current, categoryId: '', categoryIds: [] }))
      return
    }
    if (key === 'amount') {
      setAdvanced((current) => ({ ...current, amountMin: '', amountMax: '' }))
      return
    }
    if (key === 'date') {
      setAdvanced((current) => ({ ...current, dateFrom: '', dateTo: '' }))
    }
  }

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const runUndo = (token: string, message: string) => {
    void undo(token).then((result) =>
      notify(result.ok ? message : `撤销失败：${result.error ?? '请重试'}`),
    )
  }

  const handleDelete = async (id: string): Promise<LedgerMutationOutcome> => {
    const result = await deleteDetail(id)
    if (result.ok) setDetailId(null)
    return result
  }

  const handleOpenRelated = (transaction: { id: string }) => {
    setDetailId(transaction.id)
  }

  const confirmBatchDelete = async (): Promise<LedgerMutationOutcome> => {
    const ids = [...selected]
    const result = await deleteTransactions(ids)
    if (!result.ok) {
      // 部分成功时把选中集合收敛到失败条目，重试只处理剩余流水。
      if (result.succeeded > 0) setSelected(new Set(result.failedIds))
      return result
    }
    setDialog(null)
    onBatchModeChange(false)
    notify(
      `已删除 ${result.succeeded} 笔流水`,
      result.undoToken ? () => runUndo(result.undoToken!, '已撤销批量删除') : undefined,
    )
    return result
  }

  const pickBatchCategory = async (categoryId: string): Promise<LedgerMutationOutcome> => {
    const category = getCategory(ledger, categoryId)
    const ids = [...selected]
    const result = await setTransactionCategory(ids, categoryId)
    if (!result.ok) return result
    setDialog(null)
    notify(
      `已将 ${result.succeeded} 笔改为「${category?.name ?? '新分类'}」`,
      result.undoToken ? () => runUndo(result.undoToken!, '已撤销分类修改') : undefined,
    )
    return result
  }

  // Ledger 层的显式错误 / 空态优先于 query 加载态，避免被 hydration 阻塞。
  if (dataState === 'empty') {
    return (
      <PageShell head={<PageHead device={device} dataState={dataState} count={0} periodLabel={periodLabel} />}>
        <ColdStartGuide
          variant="transactions"
          hasAccount={hasAccount}
          hasEntry={hasEntry}
          onCreateAccount={onCreateAccount}
          onRecord={onRecord}
          onImport={onImport}
          onOpenReports={onOpenReports}
        />
      </PageShell>
    )
  }

  if (dataState === 'error' || transactions.status === 'error') {
    return (
      <PageShell head={<PageHead device={device} dataState={dataState} count={0} periodLabel={periodLabel} />}>
        <ErrorPanel
          onRetry={() => {
            transactions.refetch()
            onRetry()
          }}
        />
      </PageShell>
    )
  }

  if (dataState === 'loading' || !hydrated || transactions.status === 'initialLoading') {
    return (
      <PageShell head={<PageHead device={device} dataState={dataState} count={0} periodLabel={periodLabel} />}>
        <LoadingSkeleton device={device} variant="transactions" />
      </PageShell>
    )
  }

  if (transactions.total === 0) {
    return (
      <PageShell head={<PageHead device={device} dataState={dataState} count={0} periodLabel={periodLabel} />}>
        <ColdStartGuide
          variant="transactions"
          hasAccount={hasAccount}
          hasEntry={hasEntry}
          onCreateAccount={onCreateAccount}
          onRecord={onRecord}
          onImport={onImport}
          onOpenReports={onOpenReports}
        />
      </PageShell>
    )
  }

  const noResults = filtered.length === 0 && transactions.total > 0

  return (
    <PageShell
      head={<PageHead device={device} dataState={dataState} count={monthTotals.count} periodLabel={periodLabel} />}
      controls={
        <ControlRow>
          <Toolbar
            query={query}
            type={type}
            advancedOpen={advancedOpen}
            batchMode={batchMode}
            displayOpen={displayOpen}
            showDisplay={device === 'desktop'}
            onQuery={setQuery}
            onType={setType}
            onAdvancedToggle={() => setAdvancedOpen((open) => !open)}
            onBatchToggle={() => onBatchModeChange(!batchMode)}
            onDisplayToggle={onDisplayToggle}
            searchRef={searchRef}
          />
        </ControlRow>
      }
    >

      {device === 'desktop' && advancedOpen && (
        <DesktopFilterPanel
          device={device}
          today={today}
          ledger={ledger}
          value={advanced}
          onChange={setAdvanced}
          includeExcluded={includeExcluded}
          excludedCount={excludedCount}
          onIncludeExcludedChange={() => setIncludeExcluded((current) => !current)}
          onReset={() => setAdvanced(EMPTY_ADVANCED)}
          onClose={() => setAdvancedOpen(false)}
        />
      )}

      {device === 'desktop' && displayOpen && (
        <DesktopDisplayPanel
          value={display}
          onChange={setDisplay}
          onReset={() => setDisplay(DEFAULT_DISPLAY)}
          onClose={onDisplayToggle}
        />
      )}

      <MobileFilterDrawer
        opened={device === 'mobile' && advancedOpen}
        device={device}
        today={today}
        ledger={ledger}
        value={advanced}
        onChange={setAdvanced}
        includeExcluded={includeExcluded}
        excludedCount={excludedCount}
        onIncludeExcludedChange={() => setIncludeExcluded((current) => !current)}
        onReset={() => setAdvanced(EMPTY_ADVANCED)}
        onClose={() => setAdvancedOpen(false)}
      />

      <MobileDisplayDrawer
        opened={device === 'mobile' && displayOpen}
        device={device}
        value={display}
        onChange={setDisplay}
        onReset={() => setDisplay(DEFAULT_DISPLAY)}
        onClose={onDisplayToggle}
      />

      {restoreNotice.length > 0 && (
        <div className="mb-tx-restore-note" role="status">
          部分筛选条件未能还原：{restoreNotice.join('、')}。
        </div>
      )}
      <FilterChips chips={chips} onClear={clearKey} />

      {noResults ? (
        <Card className="mb-tx-noresult">
          <span className="mb-tx-noresult-mark" aria-hidden="true">
            <Search size={22} />
          </span>
          <h2 className="mb-tx-noresult-title">没有匹配的记录</h2>
          <p className="mb-tx-noresult-desc">
            试试更短的关键词，或清除类型、账户、日期、金额条件。
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setQuery('')
              setType('all')
              setAdvanced(EMPTY_ADVANCED)
            }}
          >
            清空筛选
          </Button>
        </Card>
      ) : (
        <TransactionsList
          device={device}
          groups={groups}
          ledger={ledger}
          batchMode={batchMode}
          display={display}
          selected={selected}
          onToggle={toggleSelected}
          onOpenDetail={setDetailId}
          onOpenRelated={handleOpenRelated}
          hasMoreRemote={transactions.hasMore}
          loadingMore={transactions.status === 'pageLoading'}
          onLoadMoreRemote={transactions.loadMore}
        />
      )}

      {batchMode && (
        <BatchBar
          device={device}
          count={selected.size}
          excluded={excludedFromBatch}
          categoryDisabled={!canBatchCategory}
          categoryHint={batchCategoryHint}
          onCategory={() => setDialog('category')}
          onDelete={() => setDialog('delete')}
          onSelectExpenseOnly={selectExpenseOnly}
          onExit={() => onBatchModeChange(false)}
        />
      )}

      <TransactionDetailPanel
        transaction={detail}
        ledger={ledger}
        device={device}
        onClose={() => setDetailId(null)}
        onSave={handleSave}
        onDelete={handleDelete}
        onOpenTransaction={handleOpenRelated}
        onLinkRefund={handleLinkRefund}
        onCreateRefund={handleCreateRefund}
      />

      <BatchCategoryDialog
        opened={dialog === 'category'}
        device={device}
        count={selected.size}
        categories={batchCategoryRoots}
        onPick={pickBatchCategory}
        onClose={() => setDialog(null)}
      />

      <BatchDeleteDialog
        opened={dialog === 'delete'}
        device={device}
        count={selected.size}
        onConfirm={confirmBatchDelete}
        onClose={() => setDialog(null)}
      />

      <ToastViewport variant="stack" />

      <span className="mb-shell-hidden" aria-live="polite">
        当前筛选 {monthTotals.count} 笔
        {futureTotals.count > 0 ? `，另有 ${futureTotals.count} 笔未来不计入本月` : ''}，共{' '}
        {transactions.total} 笔
      </span>
    </PageShell>
  )
}
