/**
 * Pure subscription rules — who may use the app right now, and what the daily job should do.
 * No database, no Next.js: everything takes plain objects + a `now`, so it is fully unit-tested.
 */

export type TenantStatus = 'trial' | 'active' | 'past_due' | 'suspended' | 'cancelled'
export type BillingCycle = 'monthly' | 'semiannual' | 'yearly'

export const CYCLE_MONTHS: Record<BillingCycle, number> = { monthly: 1, semiannual: 6, yearly: 12 }
export const DAY_MS = 86_400_000

export type TenantBillingFields = {
  status: string
  trial_ends_at: Date | null
  current_period_end: Date | null
  grace_days: number
  auto_block: boolean
  is_demo?: boolean
}

export type AccessState =
  | 'trial'            // free trial running
  | 'active'           // paid up
  | 'grace'            // period ended, still inside grace days — usable, nag the owner
  | 'trial_expired'    // blocked
  | 'expired'          // blocked: unpaid beyond grace
  | 'suspended'        // blocked manually by the platform admin
  | 'cancelled'        // blocked

export type Access = {
  allowed: boolean
  state: AccessState
  /** whole days until access ends (negative once ended); null = never expires */
  daysLeft: number | null
  /** the moment access ends (period end + grace, or trial end); null = never */
  accessUntil: Date | null
  message: string
}

/** Add calendar months, clamping the day (31 Jan + 1 month = 28/29 Feb, not 3 Mar). */
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date.getTime())
  const day = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()
  d.setUTCDate(Math.min(day, lastDay))
  return d
}

function wholeDays(ms: number) {
  return ms >= 0 ? Math.floor(ms / DAY_MS) : -Math.ceil(-ms / DAY_MS)
}

export function computeAccess(t: TenantBillingFields, now: Date = new Date()): Access {
  if (t.status === 'suspended') {
    return { allowed: false, state: 'suspended', daysLeft: null, accessUntil: null, message: 'This account is suspended. Please renew your subscription or contact support.' }
  }
  if (t.status === 'cancelled') {
    return { allowed: false, state: 'cancelled', daysLeft: null, accessUntil: null, message: 'This subscription was cancelled.' }
  }

  // Exempt accounts (partners/free) never expire on dates.
  if (!t.auto_block) {
    return { allowed: true, state: t.status === 'trial' ? 'trial' : 'active', daysLeft: null, accessUntil: null, message: 'Active.' }
  }

  if (t.status === 'trial') {
    if (!t.trial_ends_at) return { allowed: true, state: 'trial', daysLeft: null, accessUntil: null, message: 'Free trial.' }
    const left = wholeDays(t.trial_ends_at.getTime() - now.getTime())
    return now.getTime() <= t.trial_ends_at.getTime()
      ? { allowed: true, state: 'trial', daysLeft: left, accessUntil: t.trial_ends_at, message: t.is_demo ? 'You are using the free demo.' : `Free trial: ${left} day(s) left.` }
      : { allowed: false, state: 'trial_expired', daysLeft: left, accessUntil: t.trial_ends_at, message: t.is_demo ? 'Your free demo has ended. Choose a plan below to keep using your shop — everything you entered is kept.' : 'Your free trial has ended. Please subscribe to continue.' }
  }

  // active | past_due
  if (!t.current_period_end) return { allowed: true, state: 'active', daysLeft: null, accessUntil: null, message: 'Active.' }
  const end = t.current_period_end
  const hardEnd = new Date(end.getTime() + t.grace_days * DAY_MS)
  if (now.getTime() <= end.getTime()) {
    const left = wholeDays(end.getTime() - now.getTime())
    return { allowed: true, state: 'active', daysLeft: left, accessUntil: hardEnd, message: `Subscription active: ${left} day(s) left.` }
  }
  if (now.getTime() <= hardEnd.getTime()) {
    const left = wholeDays(hardEnd.getTime() - now.getTime())
    return { allowed: true, state: 'grace', daysLeft: left, accessUntil: hardEnd, message: `Your subscription has expired. Renew within ${left} day(s) to avoid being blocked.` }
  }
  return { allowed: false, state: 'expired', daysLeft: wholeDays(hardEnd.getTime() - now.getTime()), accessUntil: hardEnd, message: 'Your subscription has expired. Please renew to continue — your data is safe.' }
}

export type DailyAction =
  | { action: 'none' }
  | { action: 'mark_past_due'; reason: string }
  | { action: 'suspend'; reason: string }

/** What the nightly job should do to a tenant right now. Idempotent: running twice changes nothing the 2nd time. */
export function planDailyAction(t: TenantBillingFields, now: Date = new Date()): DailyAction {
  if (t.status === 'suspended' || t.status === 'cancelled' || !t.auto_block) return { action: 'none' }
  const a = computeAccess(t, now)
  if (!a.allowed) {
    return { action: 'suspend', reason: a.state === 'trial_expired' ? 'Trial ended without payment' : 'Subscription expired and grace period ended' }
  }
  if (a.state === 'grace' && t.status !== 'past_due') return { action: 'mark_past_due', reason: 'Subscription period ended; in grace period' }
  return { action: 'none' }
}

/** Reminder milestones: days before expiry we email the owner, and "overdue" nudges after. */
export const REMINDER_DAYS_BEFORE = [7, 3, 1]

export function reminderKey(t: TenantBillingFields, now: Date = new Date()): string | null {
  if (!t.auto_block || t.status === 'suspended' || t.status === 'cancelled') return null
  const end = t.status === 'trial' ? t.trial_ends_at : t.current_period_end
  if (!end) return null
  const days = Math.ceil((end.getTime() - now.getTime()) / DAY_MS)
  if (days < 0) return `overdue:${end.toISOString().slice(0, 10)}`
  if (REMINDER_DAYS_BEFORE.includes(days)) return `d${days}:${end.toISOString().slice(0, 10)}`
  return null
}

/** New period after a payment: renewals stack on top of unused time instead of wasting it. */
export function nextPeriod(t: { current_period_end: Date | null; status: string }, months: number, now: Date = new Date()) {
  const base = t.current_period_end && t.current_period_end.getTime() > now.getTime() && t.status !== 'suspended' ? t.current_period_end : now
  return { start: base, end: addMonths(base, months) }
}
