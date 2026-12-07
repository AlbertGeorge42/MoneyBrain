/**
 * 导入预览摘要 + 问题清单。
 *
 * 导入不再单独开向导抽屉：文件、预览、确认都在「导入」卡内完成，
 * 与导出卡同构。摘要同时供最近一次导入的结果复用。
 */
import type { ImportFileSummary, ImportPreview } from '@contracts/types'
import { formatCurrency } from '@/utils/format'
import { minor } from '@domain/index'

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
          <div className="mb-set-preview-row">
            <span>期间跨度</span>
            <b>
              {summary.dateFrom && summary.dateTo
                ? `${summary.dateFrom} ~ ${summary.dateTo}`
                : '未识别到日期'}
            </b>
          </div>
          <div className="mb-set-preview-row">
            <span>文件笔数</span>
            <b>{summary.total} 笔</b>
          </div>
          <div className="mb-set-preview-row">
            <span>金额合计</span>
            <b>{formatCurrency(minor(summary.amountTotal))}</b>
          </div>
          <div className="mb-set-preview-row">
            <span>疑似重复</span>
            <b>{summary.duplicates} 笔（将跳过）</b>
          </div>
        </>
      ) : (
        <p>服务端未返回文件摘要，仅显示导入计数。</p>
      )}
      <div className="mb-set-preview-row">
        <span>将导入</span>
        <b>{value.result.imported.transactions} 笔</b>
      </div>
      <div className="mb-set-preview-row">
        <span>将跳过</span>
        <b>{value.result.skipped.transactions} 笔</b>
      </div>
      {(summary?.dateFilteredRows ?? 0) > 0 && (
        <div className="mb-set-preview-row">
          <span>按日期过滤</span>
          <b>{summary!.dateFilteredRows} 笔（未导入）</b>
        </div>
      )}
      {summary && (
        <>
          <div className="mb-set-preview-note">
            <span>无法识别的账户（导入时新建）</span>
            <b>{summary.unknownAccounts.length ? summary.unknownAccounts.join('、') : '无'}</b>
          </div>
          <div className="mb-set-preview-note">
            <span>无法识别的分类（导入时新建）</span>
            <b>{summary.unknownCategories.length ? summary.unknownCategories.join('、') : '无'}</b>
          </div>
          <ImportIssues summary={summary} />
        </>
      )}
    </div>
  )
}
