/**
 * 数据分区 · 近期备份卡片。
 *
 * 展示软件内部保留的加密备份（定时 / 清空前 / 手动），支持手动备份与从某份备份恢复。
 * 默认只展示最近一份摘要：桌面在卡片内折叠展开，移动端以独立导航入口进入备份子页；
 * 恢复会用备份覆盖当前账本，走覆盖导入的同一条链路（含回滚点），并要求逐字输入确认词。
 */
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, ChevronLeft, ChevronRight, DatabaseBackup, RotateCcw } from 'lucide-react'
import { dataApi } from '@/services/api'
import { getApiErrorMessage } from '@/services/apiError'
import { unwrapApiData } from '@/services/apiResult'
import { useToast } from '@/features/shared/toastContext'
import { Button } from '@/features/shared/Button'
import { FieldLabel } from '@/features/shared/FieldLabel'
import { SettingsSheetHead } from '@/features/shared/SettingsSheetHead'
import { Sheet } from '@/features/shared/Sheet'
import type { DeviceMode } from '@/features/shared/types'
import type { BackupFileInfo } from '@contracts/types'

const RESTORE_WORD = '恢复备份'

const KIND_LABEL: Record<BackupFileInfo['kind'], string> = {
  scheduled: '定时备份',
  'before-clear': '清空前备份',
  manual: '手动备份',
}

function formatBackupTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  }).format(date)
}

function backupSize(sizeBytes: number): string {
  return `${(sizeBytes / 1024).toFixed(1)} KB`
}

interface RecentBackupsCardProps {
  device: DeviceMode
  /** 恢复成功后刷新账本与报表（与清空后的刷新同源）。 */
  onRestored: () => void
}

export function RecentBackupsCard({ device, onRestored }: RecentBackupsCardProps) {
  const queryClient = useQueryClient()
  const { notify } = useToast()
  const query = useQuery({
    queryKey: ['hf', 'backups'],
    queryFn: () => dataApi.listBackups().then(unwrapApiData),
  })

  const [expanded, setExpanded] = useState(false)
  const [listOpened, setListOpened] = useState(false)
  const [restoring, setRestoring] = useState<BackupFileInfo | null>(null)
  const [word, setWord] = useState('')
  const [error, setError] = useState('')

  const backupMutation = useMutation({
    mutationFn: () => dataApi.createBackup().then(unwrapApiData),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hf', 'backups'] })
      notify('备份已创建')
    },
    onError: (err) => notify(`备份失败：${getApiErrorMessage(err)}`),
  })

  const restoreMutation = useMutation({
    mutationFn: (filename: string) => dataApi.restoreBackup(filename).then(unwrapApiData),
  })

  const closeRestore = () => {
    if (restoreMutation.isPending) return
    setRestoring(null)
  }

  const closeList = () => {
    if (restoreMutation.isPending) return
    setListOpened(false)
  }

  const openRestore = (backup: BackupFileInfo) => {
    setRestoring(backup)
    setWord('')
    setError('')
  }

  const confirmRestore = async () => {
    if (!restoring || restoreMutation.isPending) return
    if (word.trim() !== RESTORE_WORD) {
      setError(`请输入「${RESTORE_WORD}」以确认`)
      return
    }
    setError('')
    try {
      await restoreMutation.mutateAsync(restoring.filename)
      setRestoring(null)
      setWord('')
      setExpanded(false)
      setListOpened(false)
      notify('备份已恢复')
      onRestored()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['hf', 'backups'] }),
        queryClient.invalidateQueries({ queryKey: ['hf', 'overview', 'ledger'] }),
        queryClient.invalidateQueries({ queryKey: ['hf', 'transactions'] }),
        queryClient.invalidateQueries({ queryKey: ['hf', 'report'] }),
      ])
    } catch (err) {
      setError(getApiErrorMessage(err, '恢复失败，当前数据未变化，可重试'))
    }
  }

  const backups = query.data ?? []
  const latest = backups[0]

  const summaryInfo = query.isPending
    ? { title: '正在读取备份…', detail: '' }
    : query.isError
      ? { title: '备份列表读取失败', detail: getApiErrorMessage(query.error) }
      : !latest
        ? { title: '暂无备份', detail: '每 24 小时自动留一份，清空前额外备份。' }
        : {
            title: '最近备份',
            detail: `${KIND_LABEL[latest.kind]} · ${formatBackupTime(latest.createdAt)} · ${backupSize(latest.sizeBytes)}`,
          }

  // 摘要横条本身就是入口：桌面点开折叠列表，移动直接进入备份管理子页。
  const summary = (
    <Button
      variant="text"
      className="mb-set-backup-summary"
      disabled={query.isPending || backupMutation.isPending || restoreMutation.isPending}
      aria-expanded={device === 'desktop' ? expanded : undefined}
      onClick={() => device === 'desktop' ? setExpanded((value) => !value) : setListOpened(true)}
    >
      <span className="mb-set-backup-summary-text">
        <strong>{summaryInfo.title}</strong>
        {summaryInfo.detail && <span>{summaryInfo.detail}</span>}
      </span>
      {latest && <span className="mb-set-backup-count">共 {backups.length} 份</span>}
      {device === 'desktop' ? (
        expanded
          ? <ChevronDown size={16} className="mb-set-backup-chevron" />
          : <ChevronLeft size={16} className="mb-set-backup-chevron" />
      ) : (
        <ChevronRight size={16} className="mb-set-backup-chevron" />
      )}
    </Button>
  )

  const list = query.isPending ? (
    <div className="mb-set-clear-item"><p>正在读取备份…</p></div>
  ) : query.isError ? (
    <div className="mb-set-clear-item">
      <p>备份列表读取失败</p>
      <Button variant="ghost" onClick={() => void query.refetch()}>重试</Button>
    </div>
  ) : backups.length === 0 ? (
    <div className="mb-set-clear-item"><p>还没有备份，保险副本会在清空前与到期后自动生成。</p></div>
  ) : (
    <div className="mb-set-clear-list" data-testid="backup-list">
      {backups.map((backup) => (
        <div className="mb-set-clear-item" key={backup.filename}>
          <div>
            <h4>{KIND_LABEL[backup.kind]}</h4>
            <p>{formatBackupTime(backup.createdAt)} · {backupSize(backup.sizeBytes)}</p>
          </div>
          <Button
            variant="secondary"
            disabled={restoreMutation.isPending || backupMutation.isPending}
            onClick={() => openRestore(backup)}
          >
            <RotateCcw size={16} />
            恢复
          </Button>
        </div>
      ))}
    </div>
  )

  return (
    <>
      <section className="mb-set-block" aria-labelledby="mb-data-backups-title" data-testid="recent-backups">
        <header className="mb-set-block-head">
          <div className="mb-set-block-title">
            <DatabaseBackup size={18} />
            <h3 id="mb-data-backups-title">近期备份</h3>
          </div>
        </header>
        {summary}
        {device === 'desktop' && expanded && list}
        <div className="mb-set-exchange-actions">
          <Button
            variant="secondary"
            disabled={backupMutation.isPending || restoreMutation.isPending || query.isPending}
            onClick={() => backupMutation.mutate()}
          >
            <DatabaseBackup size={16} />
            {backupMutation.isPending ? '备份中…' : '立即备份'}
          </Button>
          {query.isError && (
            <Button variant="ghost" onClick={() => void query.refetch()}>重试</Button>
          )}
        </div>
      </section>

      {device === 'mobile' && listOpened && (
        <div className="mb-set-overlay mb-set-backup-page" role="dialog" aria-label="备份管理">
          <header className="mb-set-overlay-head">
            <Button className="mb-set-back" onClick={closeList}>
              <ChevronLeft size={18} />
              返回
            </Button>
            <h2 className="mb-set-overlay-title">备份管理</h2>
            <span className="mb-set-back-space" aria-hidden="true" />
          </header>
          <div className="mb-set-overlay-body">
            <section className="mb-set-block">{list}</section>
          </div>
        </div>
      )}

      <Sheet
        variant="settings"
        device={device}
        opened={restoring !== null}
        onClose={closeRestore}
        size="md"
        header={<SettingsSheetHead title={RESTORE_WORD} onClose={closeRestore} />}
        actions={
          <>
            <Button variant="secondary" disabled={restoreMutation.isPending} onClick={closeRestore}>
              取消
            </Button>
            <Button variant="danger" disabled={restoreMutation.isPending} onClick={() => void confirmRestore()}>
              {restoreMutation.isPending ? '恢复中…' : '确认恢复'}
            </Button>
          </>
        }
      >
        <div className="mb-set-sheet-body">
          <p className="mb-set-danger-note">
            将用 {restoring ? formatBackupTime(restoring.createdAt) : ''} 的备份覆盖当前账本，当前数据会被替换。
            恢复前会先留一份回滚点。
          </p>
          <label className="mb-set-field">
            <FieldLabel>输入「{RESTORE_WORD}」确认</FieldLabel>
            <input
              className="mb-shared-input"
              value={word}
              placeholder={RESTORE_WORD}
              onChange={(event) => {
                setWord(event.target.value)
                setError('')
              }}
            />
          </label>
          {error && <p className="mb-set-error" role="alert">{error}</p>}
        </div>
      </Sheet>
    </>
  )
}
