/**
 * 数据交换预览摘要：导入与导出共用同一套行结构。
 *
 * 两边都是「配置 → 预览 → 确认」，预览卡片沿用相同标签/值排版，
 * 让用户在两个面板间切换时不必重新适应信息布局。
 * 具体数字仍各自定义：导入读文件摘要，导出读当前账本。
 */
import type { ReactNode } from 'react'
import type { BackupDataType } from '@contracts/constants'
import type { ExportPreview, ImportFileSummary, ImportPreview } from '@contracts/types'

/** 统一的一行：左标签、右值。 */
function Row({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="mb-set-preview-row">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  )
}

/** 统一的脚注行：左标签、右多行值（如无法识别的账户/分类）。 */
function Note({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="mb-set-preview-note">
      <span>{label}</span>
      <b>{children}</b>
    </div>
  )
}

/** 导入/导出共用的「期间跨度」文本。 */
function dateSpan(from: string | null, to: string | null): string {
  return from && to ? `${from} ~ ${to}` : '未识别到日期'
}

export function ImportIssues({ summary }: { summary: ImportFileSummary | undefined }) {
  if (!summary) return null
  const skippedRows = summary.skippedRows ?? []
  const autoFixedRows = summary.autoFixedRows ?? 0
  if (skippedRows.length === 0 && autoFixedRows === 0) return null
  return (
    <div className="mb-set-preview-issues" data-testid="import-issues">
      {autoFixedRows > 0 && (
        <p>已自动修正 {autoFixedRows} 行（金额浮点尾差已四舍五入到分）</p>
      )}
      {skippedRows.length > 0 && (
        <>
          <p>跳过 {skippedRows.length} 行（未写入账本）：</p>
          <ul>
            {skippedRows.map((row) => (
              <li key={`${row.rowNumber}-${row.reason}`}>
                第 {row.rowNumber} 行：{row.reason}
                {Object.keys(row.raw).length > 0 && (
                  <span className="mb-set-preview-issue-raw">
                    原值 {Object.entries(row.raw).map(([key, value]) => `${key}=${value}`).join('；')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

export function ImportPreviewSummary({ value }: { value: ImportPreview }) {
  const summary = value.result.summary
  return (
    <div className="mb-set-preview" data-testid="import-preview">
      {summary ? (
        <>
          <Row label="期间跨度">{dateSpan(summary.dateFrom, summary.dateTo)}</Row>
          <Row label="文件笔数">{summary.total} 笔</Row>
          <Row label="疑似重复">{summary.duplicates} 笔（将跳过）</Row>
        </>
      ) : (
        <p>服务端未返回文件摘要，仅显示导入计数。</p>
      )}
      <Row label="将导入">{value.result.imported.transactions} 笔</Row>
      <Row label="将跳过">{value.result.skipped.transactions} 笔</Row>
      {(summary?.dateFilteredRows ?? 0) > 0 && (
        <Row label="按日期过滤">{summary!.dateFilteredRows} 笔（未导入）</Row>
      )}
      {summary && (
        <>
          <Note label="无法识别的账户（导入时新建）">
            {summary.unknownAccounts.length ? summary.unknownAccounts.join('、') : '无'}
          </Note>
          <Note label="无法识别的分类（导入时新建）">
            {summary.unknownCategories.length ? summary.unknownCategories.join('、') : '无'}
          </Note>
          <ImportIssues summary={summary} />
        </>
      )}
    </div>
  )
}

/** 导出侧与导入侧同构：交易四行 + 各数据类型的脚注，只列勾选的类型。 */
export function ExportPreviewSummary({
  value,
  kinds,
}: {
  value: ExportPreview
  kinds: BackupDataType[]
}) {
  const { counts } = value
  return (
    <div className="mb-set-preview" data-testid="export-preview">
      {kinds.includes('transactions') && (
        <>
          <Row label="期间跨度">{dateSpan(value.dateFrom, value.dateTo)}</Row>
          <Row label="文件笔数">{counts.transactions} 笔</Row>
        </>
      )}
      {kinds.includes('config') && (
        <Note label="账户与分类">
          账户 {counts.accounts} 个 · 分类 {counts.accountCategories + counts.transactionCategories} 个 ·
          资产类别 {counts.investmentAssetClasses} 个
        </Note>
      )}
      {kinds.includes('budgets') && <Note label="预算">{counts.budgets} 个</Note>}
      {kinds.includes('snapshots') && (
        <Note label="投资快照">
          {counts.investmentSnapshots} 个（持仓 {counts.investmentItems} 条）
        </Note>
      )}
    </div>
  )
}
