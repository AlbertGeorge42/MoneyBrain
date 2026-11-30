/**
 * 设置页编辑抽屉：账户 / 账户分组 / 收支分类共用。
 *
 * 表单初值由 editor 与账本派生，保存动作按 editor.kind 由页面分发；
 * 抽屉本身只负责输入与校验，不直接改账本。
 */
import { useEffect, useState } from 'react'
import { Check, ChevronRight, Trash2 } from 'lucide-react'
import { Button } from '@/features/shared/Button'
import { FieldLabel } from '@/features/shared/FieldLabel'
import { SettingsSheetHead } from '@/features/shared/SettingsSheetHead'
import { Sheet } from '@/features/shared/Sheet'
import { useAccountHasTransactions } from '@/features/transactions/transactionQuery'
import type { DeviceMode } from '@/features/shared/types'
import { todayLocal } from '@/features/overview/apiLedger'
import { parseMoneyInput } from '@/utils/money'
import { resolveCategoryIcon, type CategoryIconGroupId } from '@/features/overview/categoryIcons'
import { CATEGORY_COLOR_TOKENS } from '@contracts/constants'
import { SERIES_COLORS, SERIES_COLOR_LABELS } from '@/features/shared/seriesColor'
import type { AccountKind, Ledger, TxType } from '@/features/overview/model'
import { CATEGORY_TABS } from './model'
import { IconPickerSheet } from './IconPickerSheet'

export type Editor =
  | {
      kind: 'account'
      mode: 'create' | 'edit'
      accountId?: string
      preset: AccountKind
      /** 新建时预选的分组 id；编辑时以账户当前分组为准。 */
      groupId?: string
    }
  | {
      kind: 'accountGroup'
      mode: 'create' | 'edit'
      type: 'asset' | 'liability'
      groupId?: string
    }
  | { kind: 'category'; mode: 'create' | 'edit'; type: TxType; parentId?: string; categoryId?: string }

export interface EditorSaveValue {
  name: string
  kind: AccountKind
  /** 选中分组 id；null = 未分组；undefined = 保留原值。 */
  categoryId?: string | null
  /** 当前余额 / 新建时的初始余额（分）。 */
  balance: number
  /** 期初余额（分）。 */
  initialBalance: number
  /** 期初余额日期（YYYY-MM-DD）。 */
  initialBalanceDate: string
  /** 受控图标 key；账户 / 分类 / 账户分组通用，null = 自动。 */
  iconKey?: string | null
  /** 受控身份色 token；分类 / 账户分组专用，null = 系统分槽 / 继承一级。 */
  colorToken?: string | null
}

export function EditorSheet({
  editor,
  device,
  ledger,
  error,
  saving,
  onClose,
  onSave,
  onDelete,
}: {
  editor: Editor | null
  device: DeviceMode
  ledger: Ledger
  error: string | null
  saving: boolean
  onClose: () => void
  onSave: (value: EditorSaveValue) => void
  onDelete?: () => void
}) {
  const account =
    editor?.kind === 'account' && editor.mode === 'edit'
      ? ledger.accounts.find((item) => item.id === editor.accountId)
      : undefined
  const category =
    editor?.kind === 'category' && editor.mode === 'edit'
      ? ledger.categories.find((item) => item.id === editor.categoryId)
      : undefined
  const group =
    editor?.kind === 'accountGroup' && editor.mode === 'edit'
      ? (ledger.accountCategories ?? []).find((item) => item.id === editor.groupId)
      : undefined
  const initialKind =
    editor?.kind === 'account' ? (account?.kind ?? editor.preset) : ('deposit' as AccountKind)
  // 账户性质由所属分组决定，所以分组下拉只列同一归属的一级分组。
  const groupType = initialKind === 'credit' ? 'liability' : 'asset'
  const groupOptions = (ledger.accountCategories ?? []).filter((item) => item.type === groupType)
  /** 分组重名在真实库里很常见（导入残留），下拉里也用尾号区分。 */
  const groupOptionLabel = (item: (typeof groupOptions)[number]) => {
    const duplicated = groupOptions.filter((other) => other.name === item.name).length > 1
    return `${item.name}${duplicated ? ` · #${item.id.slice(-4)}` : ''}`
  }
  const defaultGroupId = editor?.kind === 'account' ? editor.groupId : undefined
  const initialGroupId = account?.categoryId ?? defaultGroupId ?? ''

  // 有流水后期初余额冻结：按账户查 total，不再扫 Ledger 全量交易。
  const accountHasTransactions = useAccountHasTransactions(
    editor?.kind === 'account' && editor.mode === 'edit' ? account?.id : null,
  )
  const initialName = account?.name ?? category?.name ?? group?.name ?? ''
  const currentBalance = account ? account.balance / 100 : 0
  const openingBalance = account?.initialBalance !== undefined ? account.initialBalance / 100 : currentBalance
  const openingDate = account?.initialBalanceDate ?? todayLocal()
  // 账户、分类与一级账户分组都可配图标；空串表示「自动」（回退所属分组），保存时转成 null。
  const initialIconKey = account?.iconKey ?? category?.iconKey ?? group?.iconKey ?? ''
  // 分类与一级账户分组可自定义身份色；空串表示「自动」（一级分槽 / 二级继承一级）。
  const initialColorToken = category?.colorToken ?? group?.colorToken ?? ''

  const [name, setName] = useState(initialName)
  const [kind, setKind] = useState<AccountKind>(initialKind)
  const [groupId, setGroupId] = useState(initialGroupId)
  const [balance, setBalance] = useState(String(currentBalance))
  const [initialBalance, setInitialBalance] = useState(String(openingBalance))
  const [initialBalanceDate, setInitialBalanceDate] = useState(openingDate)
  const [iconKey, setIconKey] = useState(initialIconKey)
  const [colorToken, setColorToken] = useState(initialColorToken)
  const [iconPickerOpen, setIconPickerOpen] = useState(false)

  const currentCategory = account?.categoryId
    ? (ledger.accountCategories ?? []).find((item) => item.id === account.categoryId)
    : undefined
  const selectedGroup = groupId
    ? (ledger.accountCategories ?? []).find((item) => item.id === groupId)
    : undefined
  // 后端口径落差：现金等价 / 投资标识挂在 AccountCategory 上，换分组就是换标识。
  // 界面上不曝光这两个开关，但改动前必须提示数值口径会变，不能静默。
  const flagChanged =
    editor?.kind === 'account' &&
    editor.mode === 'edit' &&
    Boolean(selectedGroup) &&
    (Boolean(currentCategory?.effectiveIsCashEquivalent) !== Boolean(selectedGroup?.effectiveIsCashEquivalent) ||
      Boolean(currentCategory?.effectiveIsInvestment) !== Boolean(selectedGroup?.effectiveIsInvestment))

  useEffect(() => {
    setName(initialName)
    setKind(initialKind)
    setGroupId(initialGroupId)
    setBalance(String(currentBalance))
    setInitialBalance(String(openingBalance))
    setInitialBalanceDate(openingDate)
    setIconKey(initialIconKey)
    setIconPickerOpen(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor])

  if (!editor) return null

  const title =
    editor.kind === 'account'
      ? editor.mode === 'create'
        ? '新增账户'
        : '编辑账户'
      : editor.kind === 'accountGroup'
        ? editor.mode === 'create'
          ? `新增${editor.type === 'liability' ? '负债' : '资产'}分组`
          : '编辑分组'
        : editor.mode === 'create'
          ? editor.parentId
            ? '新增子分类'
            : '新增一级分类'
          : '编辑分类'

  const dateValid = /^\d{4}-\d{2}-\d{2}$/.test(initialBalanceDate)
  // 负债 / 期初反推会给出负余额，0 也合法；解析内核统一走 Domain，表单只判 null。
  const balanceCents = parseMoneyInput(balance, { allowNegative: true, allowZero: true })
  const initialBalanceCents = parseMoneyInput(initialBalance, { allowNegative: true, allowZero: true })
  const valid =
    name.trim().length > 0 &&
    (editor.kind !== 'account' ||
      (editor.mode === 'edit' || groupId !== '') &&
      (balanceCents !== null && initialBalanceCents !== null && dateValid))

  const handleSave = () => {
    if (balanceCents === null || initialBalanceCents === null) return
    onSave({
      name: name.trim(),
      kind,
      categoryId:
        editor.kind === 'account'
          ? groupId === ''
            ? editor.mode === 'edit'
              ? null
              : undefined
            : groupId
          : undefined,
      balance:
        editor.kind === 'account' && editor.mode === 'create'
          ? initialBalanceCents
          : balanceCents,
      initialBalance: initialBalanceCents,
      initialBalanceDate,
      iconKey: iconKey || null,
      colorToken: editor.kind === 'category' || editor.kind === 'accountGroup' ? colorToken || null : undefined,
    })
  }

  const duplicateGroup =
    editor.kind === 'accountGroup'
      ? (ledger.accountCategories ?? []).filter(
          (item) =>
            item.type === editor.type &&
            item.id !== editor.groupId &&
            item.name.trim() === name.trim(),
        )
      : []
  // 推荐逻辑：账户与其分组优先展示账户类（钱包 / 银行卡 / 房产 / 股票 / 基金 / 负债），
  // 收入分类优先展示收入类。只调整分组顺序并标注「推荐」，不预选任何值——默认仍是「自动」。
  const recommendedGroup: CategoryIconGroupId | null =
    editor.kind === 'account' || editor.kind === 'accountGroup'
      ? 'account'
      : editor.kind === 'category' && editor.type === 'income'
        ? 'income'
        : null
  // 当前图标：选了具体 key 就用它，否则回退到通用图标。
  const currentIcon = resolveCategoryIcon(iconKey || null)
  const CurrentIcon = currentIcon.icon

  return (
    <Sheet
      variant="settings"
      device={device}
      opened
      onClose={onClose}
      size="sm"
      header={<SettingsSheetHead title={title} onClose={onClose} />}
      actions={
        <>
          {onDelete && (
            <Button variant="danger" disabled={saving} onClick={onDelete}>
              <Trash2 size={15} />
              {editor.kind === 'accountGroup' ? '删除分组' : '删除账户'}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            取消
          </Button>
          <Button variant="primary" disabled={!valid || saving} onClick={handleSave}>
            {saving ? '保存中…' : '保存'}
          </Button>
        </>
      }
    >
      <div className="mb-set-sheet-body">
        <label className="mb-set-field">
          <FieldLabel>名称</FieldLabel>
          <input
            className="mb-shared-input mb-shared-input--lg"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={
              editor.kind === 'account'
                ? '如「招商储蓄卡」'
                : editor.kind === 'accountGroup'
                  ? '如「短期现金」'
                  : '如「餐饮」'
            }
          />
        </label>

        {editor.kind === 'category' && (
          <div className="mb-set-field">
            <FieldLabel>类型</FieldLabel>
            <div className="mb-set-static">
              {CATEGORY_TABS.find((tab) => tab.type === editor.type)?.label}
              {editor.parentId ? ' · 二级' : ' · 一级'}
            </div>
          </div>
        )}

        {editor.kind === 'accountGroup' && (
          <div className="mb-set-field">
            <FieldLabel>归属</FieldLabel>
            <div className="mb-set-static">
              {editor.type === 'liability' ? '负债' : '资产'}
            </div>
          </div>
        )}

        {editor.kind === 'account' && (
          <label className="mb-set-field">
            <FieldLabel>分组</FieldLabel>
            <select
              className="mb-shared-input mb-shared-input--lg"
              value={groupId}
              onChange={(event) => setGroupId(event.target.value)}
            >
              <option value="">{editor.mode === 'create' ? '选择分组' : '未分组'}</option>
              {groupOptions.map((item) => (
                <option key={item.id} value={item.id}>
                  {groupOptionLabel(item)}
                </option>
              ))}
            </select>
          </label>
        )}

        {(editor.kind === 'account' || editor.kind === 'category' || editor.kind === 'accountGroup') && (
          <div className="mb-set-field">
            <FieldLabel>图标</FieldLabel>
            <Button
              className="mb-set-icon-current"
              aria-label="选择图标"
              onClick={() => setIconPickerOpen(true)}
            >
              <span className="mb-set-icon-current-mark" aria-hidden="true">
                <CurrentIcon size={18} strokeWidth={1.8} />
              </span>
              <span className="mb-set-icon-current-text">
                {iconKey ? '已选图标' : '自动'}
              </span>
              <ChevronRight size={16} />
            </Button>
          </div>
        )}

        {(editor.kind === 'category' || editor.kind === 'accountGroup') && (
          <div className="mb-set-field">
            <div className="mb-set-color-head">
              <FieldLabel>颜色</FieldLabel>
              <button
                type="button"
                className={`mb-set-color-auto${colorToken === '' ? ' is-selected' : ''}`}
                aria-pressed={colorToken === ''}
                onClick={() => setColorToken('')}
              >
                自动
              </button>
            </div>
            <div className="mb-set-color-grid" role="group" aria-label="预设颜色">
              {CATEGORY_COLOR_TOKENS.map((token, slot) => (
                <button
                  key={token}
                  type="button"
                  className={`mb-set-color-chip${colorToken === token ? ' is-selected' : ''}`}
                  style={{ ['--chip-color' as string]: SERIES_COLORS[slot] }}
                  aria-label={SERIES_COLOR_LABELS[slot]}
                  title={SERIES_COLOR_LABELS[slot]}
                  aria-pressed={colorToken === token}
                  onClick={() => setColorToken(token)}
                >
                  {colorToken === token && <Check size={16} strokeWidth={2.5} />}
                </button>
              ))}
            </div>
          </div>
        )}

        {editor.kind === 'account' && (
          <>
            <label className="mb-set-field">
              <FieldLabel>期初余额（元）</FieldLabel>
              <input
                className="mb-shared-input mb-shared-input--lg"
                inputMode="decimal"
                value={initialBalance}
                onChange={(event) => setInitialBalance(event.target.value)}
                placeholder="0.00"
                disabled={accountHasTransactions}
              />
            </label>
            <label className="mb-set-field">
              <FieldLabel>期初日期</FieldLabel>
              <input
                className="mb-shared-input mb-shared-input--lg"
                type="date"
                value={initialBalanceDate}
                onChange={(event) => setInitialBalanceDate(event.target.value)}
                disabled={accountHasTransactions}
              />
            </label>
            {editor.mode === 'edit' && (
              <label className="mb-set-field">
                <FieldLabel>当前余额（元）</FieldLabel>
                <input
                  className="mb-shared-input mb-shared-input--lg"
                  inputMode="decimal"
                  value={balance}
                  onChange={(event) => setBalance(event.target.value)}
                  placeholder="0.00"
                />
              </label>
            )}
            {accountHasTransactions && (
              <p className="mb-set-hint">已有流水，期初余额冻结；改当前余额会生成平账记录。</p>
            )}
          </>
        )}

        {flagChanged && (
          <p className="mb-set-hint mb-set-hint--warning">
            切换分组会改变现金等价 / 投资标识，现金流与投资占比将重算。
          </p>
        )}
        {duplicateGroup.length > 0 && (
          <p className="mb-set-hint mb-set-hint--warning">
            已有同名分组 #{duplicateGroup[0].id.slice(-4)}，保存后并存。
          </p>
        )}
        {error && <p className="mb-tx-form-error" role="alert">{error}</p>}
      </div>

      <IconPickerSheet
        opened={iconPickerOpen}
        device={device}
        value={iconKey}
        recommendedGroup={recommendedGroup}
        hint={editor.kind === 'account' ? '选「自动」时跟随所属分组的图标' : undefined}
        onSelect={setIconKey}
        onClose={() => setIconPickerOpen(false)}
      />
    </Sheet>
  )
}
