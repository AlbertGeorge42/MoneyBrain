/**
 * 清空交易 / 清空账本共用的确认抽屉。
 *
 * 清空前的加密备份由软件内部完成，用户只需确认动作并逐字输入确认词。
 */
import { Button } from '@/features/shared/Button'
import { FieldLabel } from '@/features/shared/FieldLabel'
import { SettingsSheetHead } from '@/features/shared/SettingsSheetHead'
import { Sheet } from '@/features/shared/Sheet'
import type { DeviceMode } from '@/features/shared/types'
import { CLEAR_WORD, type ClearMode } from './settingsData'

interface ClearSheetProps {
  device: DeviceMode
  mode: ClearMode
  opened: boolean
  clearing: boolean
  clearWord: string
  error: string | null
  onClose: () => void
  onWordChange: (word: string) => void
  onConfirm: () => void
}

export function ClearSheet({
  device,
  mode,
  opened,
  clearing,
  clearWord,
  error,
  onClose,
  onWordChange,
  onConfirm,
}: ClearSheetProps) {
  const clearWordExpected = CLEAR_WORD[mode]
  const description =
    mode === 'transactions'
      ? '删除所有交易（含回收站），账户、分类、预算与快照保留。'
      : '删除全部数据，含回收站与审计记录。'

  return (
    <Sheet
      variant="settings"
      device={device}
      opened={opened}
      onClose={() => {
        if (clearing) return
        onClose()
      }}
      size="md"
      header={<SettingsSheetHead title={clearWordExpected} onClose={onClose} />}
      actions={
        <>
          <Button variant="secondary" disabled={clearing} onClick={onClose}>
            取消
          </Button>
          <Button variant="danger" disabled={clearing} onClick={onConfirm}>
            {clearing ? '清空中…' : '确认清空'}
          </Button>
        </>
      }
    >
      <div className="mb-set-sheet-body">
        <p className="mb-set-danger-note">{description}</p>
        <p className="mb-set-hint">系统会在清空前自动留一份备份。</p>

        <label className="mb-set-field">
          <FieldLabel>输入「{clearWordExpected}」确认</FieldLabel>
          <input
            className="mb-shared-input"
            value={clearWord}
            placeholder={clearWordExpected}
            onChange={(event) => onWordChange(event.target.value)}
          />
        </label>

        {error && (
          <p className="mb-set-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  )
}
