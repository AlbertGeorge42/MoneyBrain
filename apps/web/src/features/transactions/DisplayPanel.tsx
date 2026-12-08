import { Button } from '@/features/shared/Button'
import { FieldLabel } from '@/features/shared/FieldLabel'
import { Segmented } from '@/features/shared/Segmented'
import { Sheet } from '@/features/shared/Sheet'
import { Switch } from '@/features/shared/Switch'
import type { DeviceMode } from '@/features/shared/types'
import { SORT_OPTIONS, type DisplaySettings } from './displaySettings'

function Fields({
  value,
  onChange,
}: {
  value: DisplaySettings
  onChange: (next: DisplaySettings) => void
}) {
  return (
    <div className="mb-tx-display">
      <div className="mb-tx-display-block">
        <FieldLabel>显示列</FieldLabel>
        <Switch
          checked={value.showNote}
          onChange={(showNote) => onChange({ ...value, showNote })}
          text="备注"
        />
        <Switch
          checked={value.showAccount}
          onChange={(showAccount) => onChange({ ...value, showAccount })}
          text="账户"
        />
      </div>

      <div className="mb-tx-display-block">
        <FieldLabel>排序</FieldLabel>
        <Segmented
          label="排序方式"
          value={value.sort}
          options={SORT_OPTIONS.map((option) => ({ id: option.value, label: option.label }))}
          onChange={(sort) => onChange({ ...value, sort })}
        />
      </div>
    </div>
  )
}

export function DesktopDisplayPanel({
  value,
  onChange,
  onReset,
  onClose,
}: {
  value: DisplaySettings
  onChange: (next: DisplaySettings) => void
  onReset: () => void
  onClose: () => void
}) {
  return (
    <div className="mb-tx-filter-panel" id="mb-tx-display-panel">
      <div className="mb-tx-filter-head">
        <span className="mb-tx-filter-title">显示</span>
      </div>
      <Fields value={value} onChange={onChange} />
      <div className="mb-tx-filter-actions">
        <Button variant="ghost" onClick={onReset}>
          恢复默认
        </Button>
        <Button variant="secondary" onClick={onClose}>
          关闭
        </Button>
      </div>
    </div>
  )
}

export function MobileDisplayDrawer({
  opened,
  device,
  value,
  onChange,
  onReset,
  onClose,
}: {
  opened: boolean
  device: DeviceMode
  value: DisplaySettings
  onChange: (next: DisplaySettings) => void
  onReset: () => void
  onClose: () => void
}) {
  if (device !== 'mobile') return null
  return (
    <Sheet
      variant="transaction"
      device={device}
      opened={opened}
      onClose={onClose}
      title="显示"
      actions={
        <>
          <Button variant="ghost" onClick={onReset}>
            恢复默认
          </Button>
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        </>
      }
    >
      <Fields value={value} onChange={onChange} />
    </Sheet>
  )
}
