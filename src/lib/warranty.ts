// Warranty / guarantee rules (pure, unit-tested). Used by sales, instalments, receipts, Warranty Check and claims.

export type WarrantyType = 'warranty' | 'guarantee'
export type WarrantyUnit = 'days' | 'months' | 'years'
export const WARRANTY_UNITS: WarrantyUnit[] = ['days', 'months', 'years']
export const MAX_PERIOD: Record<WarrantyUnit, number> = { days: 3650, months: 120, years: 10 }

export const CLAIM_STATUS = ['received', 'sent', 'ready', 'returned', 'rejected'] as const
export type ClaimStatus = typeof CLAIM_STATUS[number]
export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = {
  received: 'Received from customer', sent: 'Sent to company / repair', ready: 'Ready — call the customer', returned: 'Given back to customer', rejected: 'Claim refused',
}
export const CLAIM_ACTIONS = ['repair', 'replace', 'refund', 'check'] as const
export type ClaimAction = typeof CLAIM_ACTIONS[number]
export const CLAIM_ACTION_LABEL: Record<ClaimAction, string> = { repair: 'Repair', replace: 'Replace', refund: 'Refund', check: 'Check only' }

export const normType = (t: unknown): WarrantyType => (t === 'guarantee' ? 'guarantee' : 'warranty')
export const normUnit = (u: unknown): WarrantyUnit => (u === 'days' || u === 'years' ? u : 'months')

/** Clamp a period to its unit's limit (0 = none). */
export function clampPeriod(value: unknown, unit: unknown): number {
  const n = Math.floor(Number(value) || 0)
  return Math.max(0, Math.min(MAX_PERIOD[normUnit(unit)], n))
}

/** End date of the warranty for a sale on `saleDate`, or null when there is none. */
export function warrantyEnd(saleDate: Date | string, value: number | null | undefined, unit: unknown = 'months'): Date | null {
  const n = Math.floor(Number(value || 0))
  if (n <= 0) return null
  const d = new Date(saleDate)
  const u = normUnit(unit)
  if (u === 'days') { d.setDate(d.getDate() + n); return d }
  const months = u === 'years' ? n * 12 : n
  const day = d.getDate()
  d.setMonth(d.getMonth() + months)
  if (d.getDate() < day) d.setDate(0) // 31 Jan + 1 month → 28/29 Feb
  return d
}

/** "1 year warranty", "6 months guarantee", "7 days warranty"; '' when none. */
export function warrantyLabel(type: unknown, value: number | null | undefined, unit: unknown = 'months'): string {
  const n = Math.floor(Number(value || 0))
  if (n <= 0) return ''
  const u = normUnit(unit)
  const word = u === 'days' ? (n === 1 ? 'day' : 'days') : u === 'years' ? (n === 1 ? 'year' : 'years') : (n === 1 ? 'month' : 'months')
  return `${n} ${word} ${normType(type)}`
}

/** Days left (negative = expired) and whether it is still covered, on `today` (Pakistan date). */
export function warrantyStatus(until: Date | string | null | undefined, today: Date = new Date()): { covered: boolean | null; daysLeft: number | null } {
  if (!until) return { covered: null, daysLeft: null }
  const pk = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d)
  const end = typeof until === 'string' ? until.slice(0, 10) : until.toISOString().slice(0, 10)
  const days = Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(pk(today) + 'T00:00:00Z')) / 86400000)
  return { covered: days >= 0, daysLeft: days }
}

/** Next claim number for a shop: WC-0001, WC-0002… */
export function nextClaimNo(last: string | null | undefined): string {
  const n = Number(String(last || '').replace(/\D/g, '')) || 0
  return `WC-${String(n + 1).padStart(4, '0')}`
}

/** What the claim can move to next. */
export function nextStatuses(s: ClaimStatus): ClaimStatus[] {
  switch (s) {
    case 'received': return ['sent', 'ready', 'returned', 'rejected']
    case 'sent': return ['ready', 'rejected']
    case 'ready': return ['returned']
    default: return []
  }
}
