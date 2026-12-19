export function formatBudgetDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (!digits) return ''
  return Number(digits).toLocaleString('en-US')
}

export function parseBudgetDigits(raw: string): number | null {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return null
  const value = Number(digits)
  return Number.isSafeInteger(value) ? value : null
}

export function formatYen(amount: number | null): string {
  if (amount === null || amount <= 0) return '—'
  return `¥${amount.toLocaleString('en-US')}`
}

/**
 * Budget tiers (JPY):
 * - < 3,000: black (text.primary)
 * - >= 3,000 and < 10,000: blue (primary.main)
 * - >= 10,000: green (success.main)
 */
export function budgetTierColor(amount: number | null): string {
  if (amount === null || amount <= 0) return 'text.disabled'
  if (amount < 3000) return 'text.primary'
  if (amount < 10000) return 'primary.main'
  return 'success.main'
}
