/**
 * 设置 · 数据分区：导出 / 导入 / 危险操作。
 *
 * 备份由软件内部管理（定时加密容器 + 清空前自动留一份），这里不暴露备份配置。
 * 导出与导入同构：配置 → 预览 → 确认，交易日期范围共用一份选择器。
 */
import { useRef } from 'react'
import { AlertTriangle, FileSpreadsheet, FolderInput } from 'lucide-react'
import { Button } from '@/features/shared/Button'
import { FieldLabel } from '@/features/shared/FieldLabel'
import type { BackupDataType } from '@contracts/constants'
import type { DataDateRange, ImportBackupResult, ImportPreview } from '@contracts/types'
import type { DeviceMode } from '@/features/shared/types'
import { DateRangeFields } from './DateRangeFields'
import { ImportIssues, ImportPreviewSummary } from './ImportSummary'
import type { ClearMode, DataBusy } from './settingsData'
import './settings-data.css'

const EXPORT_KINDS: ReadonlyArray<{ id: BackupDataType; label: string }> = [
  { id: 'transactions', label: '交易流水（CSV）' },
  { id: 'config', label: '账户与分类（JSON）' },
  { id: 'budgets', label: '预算（JSON）' },
  { id: 'snapshots', label: '投资快照（CSV）' },
]

/** 导出与导入共用的一组状态：配置 → 预览 → 确认，步骤一一对应。 */
export interface ExchangeProps {
  kinds: BackupDataType[]
  onKindsChange: (kinds: BackupDataType[]) => void
  range: DataDateRange
  onRangeChange: (range: DataDateRange) => void
  exportReviewed: boolean
  exportError: string | null
  onPreviewExport: () => void
  onExport: () => void
  importFile: File | null
  onFileChange: (file: File | null) => void
  preview: ImportPreview | null
  importError: string | null
  onPreviewImport: () => void
  onImport: () => void
  onBack: () => void
}

interface DataSectionProps {
  device: DeviceMode
  dataBusy: DataBusy
  lastImport: ImportBackupResult | null
  exchange: ExchangeProps
  onOpenClearSheet: (mode: ClearMode) => void
}

export function DataSection({ device, dataBusy, lastImport, exchange, onOpenClearSheet }: DataSectionProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const inPreview = exchange.exportReviewed || Boolean(exchange.preview)

  const toggleKind = (id: BackupDataType) => {
    exchange.onKindsChange(
      exchange.kinds.includes(id)
        ? exchange.kinds.filter((item) => item !== id)
        : [...exchange.kinds, id],
    )
  }

  const exportPreview = exchange.exportReviewed ? (
    <div className="mb-set-preview" data-testid="export-preview">
      <div className="mb-set-preview-row">
        <span>导出内容</span>
        <b>
          {exchange.kinds.length
            ? EXPORT_KINDS.filter((kind) => exchange.kinds.includes(kind.id))
                .map((kind) => kind.label)
                .join('、')
            : '未选择'}
        </b>
      </div>
      <p className="mb-set-hint">明文文件，不能用来恢复账本。</p>
    </div>
  ) : (
    <div className="mb-set-export-kinds">
      {EXPORT_KINDS.map((kind) => (
        <label className="mb-set-check" key={kind.id}>
          <input
            type="checkbox"
            checked={exchange.kinds.includes(kind.id)}
            onChange={() => toggleKind(kind.id)}
          />
          {kind.label}
        </label>
      ))}
    </div>
  )

  return (
    <div className="mb-set-data">
      {/* 日期只筛交易流水，导出与导入共用同一份状态与同一个选择器。 */}
      <div className="mb-set-range-band">
        <DateRangeFields
          device={device}
          value={exchange.range}
          onChange={exchange.onRangeChange}
          readOnly={inPreview}
        />
      </div>

      <div className="mb-set-exchange-grid">
        <section className="mb-set-block" aria-labelledby="mb-data-export-title">
          <header className="mb-set-block-head">
            <div className="mb-set-block-title">
              <FileSpreadsheet size={18} />
              <h3 id="mb-data-export-title">导出</h3>
            </div>
          </header>
          {exportPreview}
          <div className="mb-set-exchange-actions">
            {exchange.exportReviewed && (
              <Button variant="ghost" onClick={exchange.onBack}>
                上一步
              </Button>
            )}
            {exchange.exportReviewed ? (
              <Button variant="primary" onClick={exchange.onExport}>
                确认导出
              </Button>
            ) : (
              <Button
                variant="secondary"
                disabled={exchange.kinds.length === 0 || Boolean(dataBusy)}
                onClick={exchange.onPreviewExport}
              >
                预览导出
              </Button>
            )}
          </div>
          {exchange.exportError && (
            <p className="mb-set-error" role="alert">
              {exchange.exportError}
            </p>
          )}
        </section>

        <section className="mb-set-block" aria-labelledby="mb-data-import-title">
          <header className="mb-set-block-head">
            <div className="mb-set-block-title">
              <FolderInput size={18} />
              <h3 id="mb-data-import-title">导入</h3>
            </div>
          </header>
          {exchange.preview ? (
            <ImportPreviewSummary value={exchange.preview} />
          ) : (
            <div className="mb-set-file-field">
              <FieldLabel as="span">文件（.mbx / .zip / .csv / .json）</FieldLabel>
              <div className="mb-set-file-row">
                <input
                  ref={fileInputRef}
                  data-testid="import-file-input"
                  type="file"
                  accept=".mbx,.zip,.csv,.json"
                  hidden
                  disabled={Boolean(dataBusy)}
                  onChange={(event) => exchange.onFileChange(event.target.files?.[0] ?? null)}
                />
                <Button
                  variant="secondary"
                  disabled={Boolean(dataBusy)}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <FolderInput size={16} />
                  选择文件
                </Button>
                {exchange.importFile && (
                  <span className="mb-set-file-name">{exchange.importFile.name}</span>
                )}
              </div>
            </div>
          )}
          <div className="mb-set-exchange-actions">
            {exchange.preview && (
              <Button variant="ghost" onClick={exchange.onBack}>
                上一步
              </Button>
            )}
            {exchange.preview ? (
              <Button variant="primary" onClick={exchange.onImport}>
                确认导入
              </Button>
            ) : (
              <Button variant="secondary" onClick={exchange.onPreviewImport}>
                解析并预览
              </Button>
            )}
          </div>
          {exchange.importError && (
            <p className="mb-set-error" role="alert">
              {exchange.importError}
            </p>
          )}
          {lastImport && (
            <>
              <p>这批导入了 {lastImport.imported.transactions} 笔</p>
              <ImportIssues summary={lastImport.summary} />
            </>
          )}
        </section>
      </div>

      <section className="mb-set-block" aria-labelledby="mb-data-danger-title">
        <header className="mb-set-block-head">
          <div className="mb-set-block-title">
            <AlertTriangle size={18} />
            <h3 id="mb-data-danger-title">危险操作</h3>
          </div>
        </header>
        <div className="mb-set-clear-list">
          <div className="mb-set-clear-item">
            <div>
              <h4>清空交易</h4>
              <p>保留账户、分类、预算与快照。</p>
            </div>
            <Button variant="danger" onClick={() => onOpenClearSheet('transactions')}>
              清空交易
            </Button>
          </div>
          <div className="mb-set-clear-item">
            <div>
              <h4>清空账本</h4>
              <p>删除全部数据。</p>
            </div>
            <Button variant="danger-solid" onClick={() => onOpenClearSheet('ledger')}>
              清空账本
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
