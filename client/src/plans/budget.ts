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
 * Common doujinshi / Comiket spending tiers (JPY):
 * - <= 1,500: single book tier (neutral)
 * - <= 3,500: multi-book / small set tier (primary blue)
 * - <= 7,000: big set / tapestry tier (amber/warning)
 * - > 7,000: heavy / full-set / dakimakura tier (red/error)
 */
export function budgetTierColor(amount: number | null): string {
  if (amount === null || amount <= 0) return 'text.disabled'
  if (amount <= 1500) return 'text.primary'
  if (amount <= 3500) return 'primary.main'
  if (amount <= 7000) return 'warning.dark'
  return 'error.main'
}
