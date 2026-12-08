import { ChevronRight } from 'lucide-react'
import { Button } from '@/features/shared/Button'
import { amountText } from './format'
import type { Ledger, OverviewSummary } from './model'
import { accountToneOf } from './model'

export function AccountEntry({
  summary,
  ledger,
  onOpen,
}: {
  summary: OverviewSummary
  ledger: Ledger
  onOpen: () => void
}) {
  const visibleAccounts = ledger.accounts.slice(0, 3)
  return (
    <Button
      variant="secondary"
      className="mb-ov-entry"
      aria-label="账户与余额"
      onClick={onOpen}
    >
      <span className="mb-ov-ledger" aria-hidden="true">
        账
      </span>
      <span className="mb-ov-copy">
        <span className="mb-ov-account-title">账户与余额</span>
        <span className="mb-ov-account-meta">
          {ledger.accounts.length} 个账户 · 现金等价 {amountText(summary.liquidAssets)} · 投资{' '}
          {amountText(summary.investmentAssets)}
        </span>
      </span>
      <span className="mb-ov-stack" aria-hidden="true">
        {visibleAccounts.map((account) => (
          <span
            key={account.id}
            className={`mb-ov-dot mb-tone-${accountToneOf(ledger, account.id)}`}
          >
            {account.name.slice(0, 1)}
          </span>
        ))}
      </span>
      <ChevronRight className="mb-ov-chevron" size={18} aria-hidden="true" />
    </Button>
  )
}
