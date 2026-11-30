/**
 * 报表页（HF 批次 3）
 *
 * 四视图共用一条时间条与一套指标条：资产负债看时点，收支 / 现金流 / 投资看期间。
 * PC 双列表格、移动卡片行；结构以 concept-design 的报表章节为准，视觉只用 design-tokens。
 *
 * 本文件只留期间状态、视图切换、数据请求编排与拼装；
 * 四张报表、下钻抽屉、设置抽屉与页面外壳各自独立成文件。
 */
import { useEffect, useMemo, useState } from 'react'
import { useLedger } from '@/features/overview/ledgerStore'
import { accountCategoryColorSlots, categoryColorSlots, ledgerAnchorDay } from '@/features/overview/model'
import { ErrorPanel, LoadingSkeleton } from '@/features/shared/StateViews'
import { FieldLabel } from '@/features/shared/FieldLabel'
import { EmptyState } from '@/features/shared/EmptyState'
import { Button } from '@/features/shared/Button'
import { ControlRow } from '@/features/shared/skeleton/ControlRow'
import { PageShell } from '@/features/shared/skeleton/PageShell'
import { ToastViewport } from '@/features/shared/toast'
import { useToast, type ToastOptions } from '@/features/shared/toastContext'
import { markReportsVisited } from '@/features/shared/onboardingState'
import type { DataState, DeviceMode } from '@/features/shared/types'
import { LedgerConfigManager, type LedgerConfigTab } from '@/features/ledger-config/LedgerConfigManager'
import { useLedgerConfigController } from '@/features/ledger-config/useLedgerConfigController'
import { Switch } from '@/features/shared/Switch'
import {
  useApiAssetProjection,
  useApiBalanceReport,
  useApiCashProjection,
  useApiCashReport,
  useApiFlowReport,
  useApiIncomeExpenseProjection,
  useApiInvestReport,
} from './apiReports'
import { deriveCashSankey } from './cashSankeyModel'
import { PageHead, ReportsEmpty, ReportsSeedNotice } from './ReportPageChrome'
import { toggleFold } from '@/features/shared/foldState'
import {
  loadReportSettings,
  saveReportSettings,
  type ReportViewSettings,
} from './reportSettings'
import {
  buildDrillFor,
  flowDrillTarget,
  type DrillData,
  type DrillTarget,
} from './reportsModel'
import {
  RANGE_STATE_LABEL,
  bucketEndOf,
  bucketStartOf,
  clampAsOfPoint,
  formatPointLabel,
  formatRangeLabel,
  pointDrillRange,
  pointRangeState,
  presetRange,
  rangeState,
  type Granularity,
  type ReportTab,
  type ReportTime,
} from './reportsTime'
import { monthStart } from '@/utils/date'
import { TimeBar } from './TimeBar'
import { BalanceView } from './BalanceView'
import { FlowView } from './FlowView'
import { CashView } from './CashView'
import { InvestView } from './InvestView'
import { DrillDrawer } from './DrillDrawer'
import { useDrillTransactions } from './useDrillTransactions'
import './reports-page.css'
import './report-table.css'
import './report-charts.css'
import './cash-sankey.css'
import './report-drill.css'
import './report-shared.css'

/** 推演窗口：资产负债看时点，收支 / 现金流看期间；桶边界由后端计算。 */
function pointWindow(point: string, today: string, gran: Granularity) {
  const from = bucketStartOf(today, gran)
  const to = bucketEndOf(point, gran)
  return { asOf: today, granularity: gran, from: from > to ? to : from, to }
}

function periodWindow(from: string, to: string, today: string, gran: Granularity) {
  return { asOf: today, granularity: gran, from, to: bucketEndOf(to, gran) }
}

type DrillState = DrillTarget

function initialReportTime(anchor: string): ReportTime {
  return { gran: 'month', point: anchor, from: monthStart(anchor), to: anchor, preset: 'thisMonth' }
}

/** 预算页「查看未来报表」入口：落到未来 3 个月的收支预算计划。 */
function initialFutureReportTime(anchor: string): ReportTime {
  const range = presetRange('next3m', 'month', anchor)
  return { gran: 'month', point: anchor, ...range, preset: 'next3m' }
}

/**
 * 报表「设置」直达当前报表依赖的分类管理分区：不弹中间层、不列其他报表的分区。
 * 标题就是抽屉标题，避免用户以为还有一层设置。
 */
const REPORT_CONFIG: Record<ReportTab, { title: string; tab: LedgerConfigTab }> = {
  balance: { title: '资产负债设置', tab: 'accounts' },
  flow: { title: '收支明细设置', tab: 'categories' },
  cash: { title: '现金流设置', tab: 'cashflow' },
  invest: { title: '投资分析设置', tab: 'accounts' },
}

export function ReportsPage({
  device,
  dataState,
  onRetry,
  onImport,
  initialFuture = false,
}: {
  device: DeviceMode
  dataState: DataState
  onRetry: () => void
  onImport: () => void
  /** 从预算页跳转：初始落在未来区间的收支视图。 */
  initialFuture?: boolean
}) {
  const { ledger } = useLedger()
  const { notify: pushToast } = useToast()
  const [tab, setTab] = useState<ReportTab>(() => (initialFuture ? 'flow' : 'balance'))
  // API 模式用真实今天 / 最新流水做锚点；用户改过时间后不再跟随账本刷新。
  const apiMode = Boolean(ledger.snapshot)
  const anchor = ledgerAnchorDay(ledger)
  const [timeOverride, setTimeOverride] = useState<ReportTime | null>(() =>
    initialFuture ? initialFutureReportTime(anchor) : null,
  )
  const time = timeOverride ?? initialReportTime(anchor)
  const setTime = (next: ReportTime) => setTimeOverride(next)
  const [drill, setDrill] = useState<DrillState | null>(null)
  // 折叠列表默认收起：集合里只记用户显式展开过的节点。
  const [expandedFlow, setExpandedFlow] = useState<Record<string, boolean>>({})
  const [expandedCash, setExpandedCash] = useState<Record<string, boolean>>({})
  const [flowSide, setFlowSide] = useState<'income' | 'expense'>('expense')
  const [cashSide, setCashSide] = useState<'in' | 'out'>('in')
  const [balanceSide, setBalanceSide] = useState<'assets' | 'liabilities'>('assets')
  // 数据范围随展示配置落 localStorage；即时生效，不走草稿。
  const [viewSettings, setViewSettings] = useState<ReportViewSettings>(() => loadReportSettings())
  // 点设置直接打开当前报表对应的分类管理，不经过中间弹窗。
  const [ledgerConfigOpen, setLedgerConfigOpen] = useState(false)
  const includeExcluded = viewSettings.dataScope.includeExcluded
  const setIncludeExcluded = (next: boolean) => {
    const value = { ...viewSettings, dataScope: { includeExcluded: next } }
    saveReportSettings(value)
    setViewSettings(value)
  }

  // 已发生区间仍按数据截止日截断；混合 / 全未来时点交给推演端点，按当前粒度出桶。
  const balanceState = pointRangeState(time.point, anchor, time.gran)
  const balancePoint = balanceState === 'past' ? clampAsOfPoint(time.point, anchor) : time.point
  const assetWindow = pointWindow(balancePoint, anchor, time.gran)
  const cashState = rangeState(time.from, time.to, anchor)
  const flowState = rangeState(time.from, time.to, anchor)
  const investState = rangeState(time.from, time.to, anchor)
  const cashWindow = periodWindow(time.from, time.to, anchor, time.gran)
  // 类别身份色：与设置页共用同一份最终槽位表（显式 colorToken 优先，其余按 id 分槽），
  // 按收支拆成两张子表，同一分类在设置页 / 图表 / 图例共用颜色，月份切换不换色。
  const categoryUniverse = useMemo(() => {
    const slots = categoryColorSlots(ledger)
    const roots = (type: string) =>
      ledger.categories.filter((category) => !category.parentId && category.type === type)
    const submap = (type: string) =>
      new Map(roots(type).map((category) => [category.id, slots.get(category.id) ?? 0]))
    return { income: submap('income'), expense: submap('expense') }
  }, [ledger])
  // 账户分类身份色：资产负债环与设置页账户分类图标共用同一张最终槽位表。
  const accountUniverse = useMemo(() => accountCategoryColorSlots(ledger), [ledger])

  // API 模式：合计口径全部来自后端报表端点，查询自身也有加载 / 失败态。
  const apiReady = apiMode && dataState === 'normal'
  const balanceApi = useApiBalanceReport(
    balancePoint,
    ledger,
    apiReady && tab === 'balance' && balanceState === 'past',
  )
  const flowApi = useApiFlowReport(time.from, time.to, time.gran, includeExcluded, apiReady && tab === 'flow')
  const cashApi = useApiCashReport(
    time.from,
    time.to,
    ledger,
    apiReady && tab === 'cash' && cashState === 'past',
  )
  const investApi = useApiInvestReport(time.from, time.to, apiReady && tab === 'invest' && investState === 'past')
  const assetProjectionApi = useApiAssetProjection(
    assetWindow,
    ledger,
    apiReady && tab === 'balance' && balanceState !== 'past',
  )
  const cashProjectionApi = useApiCashProjection(
    cashWindow,
    apiReady && tab === 'cash' && cashState !== 'past',
  )
  // 收支未来明细：与现金流投影共用同一套窗口，三来源由后端合成。
  const flowProjectionApi = useApiIncomeExpenseProjection(
    cashWindow,
    includeExcluded,
    apiReady && tab === 'flow' && flowState !== 'past',
  )

  // 当前 tab 对应的报表查询：账本写成功后重取这一份，而不是整页刷新。
  const activeReportApi =
    tab === 'balance'
      ? balanceState === 'past'
        ? balanceApi
        : assetProjectionApi
      : tab === 'flow'
        ? flowState === 'past'
          ? flowApi
          : flowProjectionApi
        : tab === 'cash'
          ? cashState === 'past'
            ? cashApi
            : cashProjectionApi
          : investApi

  const ledgerConfig = useLedgerConfigController({
    notify: (message: string, options?: ToastOptions) => {
      pushToast(message, { variant: 'reports', ...options })
    },
    onAfterWrite: () => {
      // 账户 / 分类变了，旧下钻与展开键可能指向已删除或已换组的对象。
      setDrill(null)
      setExpandedFlow({})
      setExpandedCash({})
      if (apiReady) void activeReportApi.refetch()
    },
  })

  const closeLedgerConfig = () => {
    ledgerConfig.resetTransient()
    setLedgerConfigOpen(false)
  }

  const balance = balanceApi.data
  const flow = flowApi.data
  const cash = cashState === 'past' ? cashApi.data : cashProjectionApi.data
  const invest = investApi.data
  // 桑基三层布局在 PC / 移动端都渲染；移动端在组件内做每层节点聚合。
  const sankey = useMemo(
    () => (cash ? deriveCashSankey(ledger, cash) : null),
    [ledger, cash],
  )
  // 资产负债是时点余额：下钻明细按当前粒度回溯一个桶（月→当月 / 年→当年），
  // 不铺全历史以免笔数过多；转入该账户的转账仍算余额来源。
  // 收支 / 现金流是期间发生额，仍按当前所选期间。
  const drillRange = useMemo(
    () =>
      drill?.type === 'account'
        ? pointDrillRange(balancePoint, time.gran)
        : { from: time.from, to: time.to },
    [drill?.type, balancePoint, time.gran, time.from, time.to],
  )
  const drillTransactions = useDrillTransactions(drill, drillRange.from, drillRange.to, apiReady)
  const drillData = useMemo<DrillData | null>(() => {
    if (!drill) return null
    return buildDrillFor(
      ledger,
      drill,
      drillRange.from,
      drillRange.to,
      includeExcluded,
      drillTransactions.transactions,
    )
  }, [drill, ledger, drillRange.from, drillRange.to, includeExcluded, drillTransactions.transactions])

  useEffect(() => {
    setDrill(null)
    setExpandedFlow({})
    setExpandedCash({})
  }, [tab, time.from, time.to, time.point, time.gran])

  // 引导第三步「看报表」的完成判定：进过报表页就算看过。
  useEffect(() => {
    markReportsVisited()
  }, [])

  const notify = (message: string) => pushToast(message, { variant: 'reports' })
  const toggleFlowFold = (id: string) => setExpandedFlow((current) => toggleFold(current, id))
  const toggleCashFold = (id: string) => setExpandedCash((current) => toggleFold(current, id))

  // 投资视图的空状态入口：保留当前粒度，把期间收回到当前桶内、截至今天。
  const backToActual = () =>
    setTime({
      ...time,
      point: anchor,
      from: bucketStartOf(anchor, time.gran),
      to: anchor,
      preset: null,
    })

  const activeApi =
    tab === 'balance'
      ? balanceState !== 'past'
        ? assetProjectionApi
        : balanceApi
      : tab === 'flow'
        ? flowState !== 'past'
          ? flowProjectionApi
          : flowApi
        : tab === 'cash'
          ? cashState !== 'past'
            ? cashProjectionApi
            : cashApi
          : investApi
  const reportPageState =
    apiReady && activeApi.status === 'error' ? (
      <ErrorPanel
        onRetry={() => {
          activeApi.refetch()
          onRetry()
        }}
      />
    ) : apiReady && activeApi.status === 'loading' ? (
      <LoadingSkeleton device={device} variant="reports" />
    ) : null

  const pageState =
    !apiMode ? (
      <ReportsSeedNotice />
    ) : dataState === 'loading' ? (
      <LoadingSkeleton device={device} variant="reports" />
    ) : dataState === 'error' ? (
      <ErrorPanel onRetry={onRetry} />
    ) : dataState === 'empty' ? (
      <ReportsEmpty onImport={onImport} />
    ) : (
      reportPageState
    )

  // 页头三层：标题 / 区间上下文 / 相对今天的状态，与时间条共用同一套判定，避免两处口径分叉。
  const headRange =
    tab === 'balance'
      ? formatPointLabel(time.point, time.gran, anchor)
      : formatRangeLabel(time)
  const headState =
    RANGE_STATE_LABEL[
      tab === 'balance'
        ? pointRangeState(time.point, anchor, time.gran)
        : rangeState(time.from, time.to, anchor)
    ]

  const content = (
    <PageShell
      head={
        <PageHead
          device={device}
          tab={tab}
          range={headRange}
          state={headState}
          onTab={(next) => {
            setTab(next)
            setLedgerConfigOpen(false)
          }}
          onOpenSettings={() => setLedgerConfigOpen(true)}
        />
      }
      controls={
        pageState ? undefined : (
          <ControlRow>
            <TimeBar
              device={device}
              tab={tab}
              time={time}
              today={anchor}
              scopeTag={tab === 'flow' && includeExcluded ? '含不计收支' : undefined}
              onChange={setTime}
              onToast={notify}
            />
          </ControlRow>
        )
      }
    >
      {pageState ?? (
        <>
          {tab === 'balance' && balanceState === 'past' && balance && (
            <BalanceView
              device={device}
              report={balance}
              categories={ledger.accountCategories}
              side={balanceSide}
              onSide={setBalanceSide}
              onDrill={setDrill}
              colorUniverse={accountUniverse}
            />
          )}
          {tab === 'balance' && balanceState !== 'past' && (
            apiMode && assetProjectionApi.data ? (
              <BalanceView
                device={device}
                report={assetProjectionApi.data}
                categories={ledger.accountCategories}
                side={balanceSide}
                onSide={setBalanceSide}
                onDrill={setDrill}
                trendDesc="预测窗口逐点"
                colorUniverse={accountUniverse}
              />
            ) : (
              <EmptyState
                variant="report"
                title="未来推演需要连接后端账本"
                description="当前为本地演示数据；连接 API 后可按月查看净资产、预算计划与已排定交易构成。"
              />
            )
          )}
          {tab === 'flow' && flowState === 'past' && flow && (
            <FlowView
              device={device}
              report={flow}
              side={flowSide}
              onSide={setFlowSide}
              expanded={expandedFlow}
              onFold={toggleFlowFold}
              onDrill={(node, kind) => {
                if (kind === 'income' || kind === 'expense') setDrill(flowDrillTarget(node, kind))
              }}
              colorUniverse={categoryUniverse}
            />
          )}
          {tab === 'flow' && flowState !== 'past' && (
            apiMode && flowProjectionApi.data ? (
              <FlowView
                device={device}
                report={flowProjectionApi.data}
                side={flowSide}
                onSide={setFlowSide}
                expanded={expandedFlow}
                onFold={toggleFlowFold}
                onDrill={(node, kind) => {
                  if (kind === 'income' || kind === 'expense') setDrill(flowDrillTarget(node, kind))
                }}
                colorUniverse={categoryUniverse}
              />
            ) : (
              <EmptyState
                variant="report"
                title="未来收支明细需要连接后端账本"
                description="当前为本地演示数据；连接 API 后可查看已发生、按预算计划与已排定的分类明细。"
              />
            )
          )}
          {tab === 'cash' && cashState === 'past' && cash && (
            <CashView
              device={device}
              report={cash}
              sankey={sankey}
              side={cashSide}
              onSide={setCashSide}
              expanded={expandedCash}
              onFold={toggleCashFold}
              onDrill={setDrill}
            />
          )}
          {tab === 'cash' && cashState !== 'past' && (
            apiMode && cash ? (
              <CashView
                device={device}
                report={cash}
                sankey={sankey}
                side={cashSide}
                onSide={setCashSide}
                expanded={expandedCash}
                onFold={toggleCashFold}
                onDrill={setDrill}
              />
            ) : (
              <EmptyState
                variant="report"
                title="未来推演需要连接后端账本"
                description="当前为本地演示数据；连接 API 后可查看未来现金流的逐桶流入、流出与期末现金。"
              />
            )
          )}
          {tab === 'invest' && investState === 'past' && invest && (
            <InvestView device={device} report={invest} />
          )}
          {tab === 'invest' && investState === 'past' && apiMode && investApi.status === 'success' && investApi.data === null && (
              <EmptyState
                variant="report"
                title="暂无投资账户"
                description="投资分析只统计标记为「投资资产」的账户；当前账本没有可分析的投资持仓。"
              />
          )}
          {tab === 'invest' && investState !== 'past' && (
              <EmptyState
                variant="report"
                title="该视图暂无未来数据源"
                description="投资分析只覆盖已发生的持仓与收益；未来区间不提供推演数据。 时间条仍可继续切换，改回已发生区间即可查看。"
                action={
                  <Button variant="ghost" onClick={backToActual}>
                    回到已发生
                  </Button>
                }
              />
          )}
        </>
      )}
    </PageShell>
  )

  return (
    <div className="mb-rp-page" data-device={device}>
      {content}

      <DrillDrawer device={device} data={drillData} onClose={() => setDrill(null)} />

      <LedgerConfigManager
        opened={ledgerConfigOpen}
        tab={REPORT_CONFIG[tab].tab}
        title={REPORT_CONFIG[tab].title}
        extra={
          tab === 'flow' ? (
            <>
              <FieldLabel>数据范围</FieldLabel>
              <Switch
                variant="toggle"
                text="含不计收支交易"
                stateText={includeExcluded ? '已含' : '不含'}
                checked={includeExcluded}
                onChange={setIncludeExcluded}
              />
              <p className="mb-set-hint">
                开启后收支明细、指标与分类合计并入标记为「不计收支」的流水；不影响其他报表。
              </p>
            </>
          ) : undefined
        }
        onClose={closeLedgerConfig}
        device={device}
        ledger={ledger}
        controller={ledgerConfig}
      />

      <ToastViewport
        variant="reports"
        className={ledgerConfigOpen && device === 'mobile' ? 'is-over-sheet' : undefined}
      />
    </div>
  )
}
