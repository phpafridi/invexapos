import type { PrismaClient } from '@prisma/client'
import { computeAccess, nextPeriod, planDailyAction, reminderKey, addMonths, DAY_MS, type BillingCycle } from './access'
import { priceFor, monthsFor, newReference, isCycle } from './pricing'

/**
 * All subscription state changes go through here. Every function takes an optional `db`
 * (defaults to the unscoped client) so tests can run against a throw-away database.
 * Billing is platform-level, so it deliberately uses the UNSCOPED client.
 */
type Db = PrismaClient

// Lazy so tests (and scripts) can import this module without constructing the app's default client.
async function raw(): Promise<Db> {
  return (await import('../prisma')).rawPrisma
}

async function logEvent(db: Db, tenantId: number, type: string, message: string, actor: string) {
  await db.tbl_subscription_event.create({ data: { tenant_id: tenantId, type, message: message.slice(0, 500), actor: actor.slice(0, 150) } })
  liveTenant(tenantId)
}

/** The customer's open screens refresh their session / billing at once (live updates; nothing polls). */
function liveTenant(tenantId: number) {
  import('../realtime/notify').then(m => m.notifyTenant(tenantId, ['session', 'billing'])).catch(() => {})
}

/* ------------------------------------------------------------------ checkout */

export async function createPendingPayment(args: {
  tenantId: number; planCode: string; cycle: string; gateway: string; createdBy: string; proofNote?: string | null; db?: Db
}) {
  const db = args.db ?? (await raw())
  if (!isCycle(args.cycle)) throw new Error('Invalid billing cycle')
  const plan = await db.tbl_plan.findUnique({ where: { plan_code: args.planCode } })
  if (!plan || !plan.is_active) throw new Error('That plan is not available')
  const amount = priceFor(plan, args.cycle)
  if (amount <= 0) throw new Error('This plan has no price configured')
  return db.tbl_payment.create({
    data: {
      reference: newReference(args.tenantId),
      tenant_id: args.tenantId,
      plan_id: plan.plan_id,
      billing_cycle: args.cycle,
      months: monthsFor(args.cycle as BillingCycle),
      amount,
      gateway: args.gateway,
      status: 'pending',
      created_by: args.createdBy,
      proof_note: args.proofNote?.slice(0, 500) ?? null,
    },
  })
}

/* ------------------------------------------------------------------ the one place money becomes access */

export type PaidResult =
  | { ok: true; alreadyProcessed: false; tenantId: number; periodEnd: Date }
  | { ok: true; alreadyProcessed: true; tenantId: number }
  | { ok: false; error: string }

/**
 * Marks a pending payment as paid and extends the subscription — exactly once.
 * The status flip is a conditional UPDATE (pending -> paid); only the caller that wins that race
 * extends the period, so duplicate webhooks / double clicks / retries are harmless.
 * `paidAmount`, when the gateway reports one, must equal what we asked for.
 */
export async function markPaymentPaid(args: {
  reference: string; gatewayTxnId?: string | null; payload?: unknown; confirmedBy: string; paidAmount?: number | null; now?: Date; db?: Db
}): Promise<PaidResult> {
  const db = args.db ?? (await raw())
  const now = args.now ?? new Date()
  const payment = await db.tbl_payment.findUnique({ where: { reference: args.reference } })
  if (!payment) return { ok: false, error: 'Unknown payment reference' }
  if (payment.status === 'paid') return { ok: true, alreadyProcessed: true, tenantId: payment.tenant_id }
  if (payment.status !== 'pending') return { ok: false, error: `Payment is ${payment.status}` }

  if (args.paidAmount != null && Math.abs(args.paidAmount - Number(payment.amount)) > 0.009) {
    await logEvent(db, payment.tenant_id, 'amount_mismatch', `Payment ${payment.reference}: gateway reported ${args.paidAmount}, expected ${payment.amount}. Not activated.`, args.confirmedBy)
    return { ok: false, error: 'Paid amount does not match the invoice' }
  }

  const result = await db.$transaction(async (tx) => {
    const tenant = await tx.tbl_tenant.findUnique({ where: { tenant_id: payment.tenant_id } })
    if (!tenant) return { ok: false as const, error: 'Tenant not found' }
    const { start, end } = nextPeriod({ current_period_end: tenant.current_period_end, status: tenant.status }, payment.months, now)

    const flipped = await tx.tbl_payment.updateMany({
      where: { payment_id: payment.payment_id, status: 'pending' },
      data: {
        status: 'paid', paid_at: now, confirmed_by: args.confirmedBy.slice(0, 150), period_start: start, period_end: end,
        gateway_txn_id: args.gatewayTxnId ?? payment.gateway_txn_id,
        gateway_payload: args.payload === undefined ? undefined : (args.payload as any),
      },
    })
    if (flipped.count === 0) return { ok: true as const, alreadyProcessed: true as const, tenantId: tenant.tenant_id } // lost the race

    await tx.tbl_tenant.update({
      where: { tenant_id: tenant.tenant_id },
      data: {
        status: 'active', plan_id: payment.plan_id ?? tenant.plan_id, billing_cycle: payment.billing_cycle,
        current_period_start: start, current_period_end: end, trial_ends_at: null, suspended_at: null, suspend_reason: null,
      },
    })
    await tx.tbl_subscription_event.create({
      data: {
        tenant_id: tenant.tenant_id, type: tenant.status === 'suspended' ? 'reactivated' : 'payment_paid',
        message: `Payment ${payment.reference} PKR ${payment.amount} via ${payment.gateway}; active until ${end.toISOString().slice(0, 10)}`,
        actor: args.confirmedBy.slice(0, 150),
      },
    })
    return { ok: true as const, alreadyProcessed: false as const, tenantId: tenant.tenant_id, periodEnd: end }
  })
  // Paying never changes the account's layout. A one-shop owner on a multi-shop plan adds a branch themselves
  // (Settings → Add a branch); only then is the Head Office created.
  if (result.ok && 'tenantId' in result && result.tenantId) liveTenant(result.tenantId)
  return result
}

/* ------------------------------------------------------------------ platform-admin actions */

export async function suspendTenant(tenantId: number, reason: string, actor: string, db0?: Db) {
  const db = db0 ?? (await raw())
  await db.tbl_tenant.update({ where: { tenant_id: tenantId }, data: { status: 'suspended', suspended_at: new Date(), suspend_reason: reason.slice(0, 255) } })
  await logEvent(db, tenantId, 'suspended', reason || 'Suspended by admin', actor)
}

/** Lifts a suspension. If the paid period already ended, grants `days` of access so the owner isn't instantly re-blocked. */
export async function reactivateTenant(tenantId: number, actor: string, days = 7, now = new Date(), db0?: Db) {
  const db = db0 ?? (await raw())
  const t = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: tenantId } })
  const stillPaid = t.current_period_end && t.current_period_end.getTime() + t.grace_days * DAY_MS > now.getTime()
  await db.tbl_tenant.update({
    where: { tenant_id: tenantId },
    data: {
      status: 'active', suspended_at: null, suspend_reason: null,
      ...(stillPaid ? {} : { current_period_end: new Date(now.getTime() + days * DAY_MS), current_period_start: now }),
    },
  })
  await logEvent(db, tenantId, 'reactivated', stillPaid ? 'Reactivated by admin' : `Reactivated by admin with ${days} day(s) courtesy access`, actor)
}

export async function extendTenant(tenantId: number, opts: { days?: number; months?: number }, actor: string, now = new Date(), db0?: Db) {
  const db = db0 ?? (await raw())
  const t = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: tenantId } })
  // the date access currently runs to: the trial end for a trial, otherwise the paid-until date
  const currentEnd: Date | null = t.status === 'trial' ? t.trial_ends_at : t.current_period_end
  const removing = (opts.months ?? 0) < 0 || (opts.days ?? 0) < 0
  // adding starts from today if access already ran out; removing always counts back from the current end
  const from = removing ? (currentEnd ?? now) : currentEnd && currentEnd > now ? currentEnd : now
  const end = opts.months ? addMonths(from, opts.months) : new Date(from.getTime() + (opts.days ?? 0) * DAY_MS)
  await db.tbl_tenant.update({
    where: { tenant_id: tenantId },
    data: { status: t.status === 'trial' ? 'trial' : 'active', current_period_end: end, ...(t.status === 'trial' ? { trial_ends_at: end } : {}), suspended_at: null, suspend_reason: null },
  })
  await logEvent(db, tenantId, removing ? 'shortened' : 'extended', `Access ${removing ? 'shortened' : 'extended'} to ${end.toISOString().slice(0, 10)}`, actor)
  return end
}

/** Platform owner sets the exact date access ends (to correct a mistake, or to give a specific date). */
export async function setAccessEnd(tenantId: number, end: Date, actor: string, db0?: Db) {
  const db = db0 ?? (await raw())
  const t = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: tenantId } })
  await db.tbl_tenant.update({
    where: { tenant_id: tenantId },
    data: t.status === 'trial' ? { trial_ends_at: end } : { current_period_end: end, status: t.status === 'suspended' || t.status === 'cancelled' ? t.status : 'active' },
  })
  await logEvent(db, tenantId, 'end_date_set', `Access end date set to ${end.toISOString().slice(0, 10)}`, actor)
  return end
}

/* ------------------------------------------------------------------ nightly job */

export type DailySummary = { checked: number; markedPastDue: number[]; suspended: number[]; reminders: { tenantId: number; key: string }[] }

/**
 * Run once a day (cron). Idempotent: a second run the same day changes nothing.
 * `sendReminder` is injected so the job stays testable; it's only called once per milestone per tenant.
 */
export async function runDailyBilling(opts: {
  now?: Date; db?: Db; notifySuspended?: (t: { tenant_id: number; business_name: string; owner_email: string; owner_name: string | null }) => Promise<void>; sendReminder?: (t: { tenant_id: number; business_name: string; owner_email: string; owner_name: string | null }, key: string, daysLeft: number | null) => Promise<void>
} = {}): Promise<DailySummary> {
  const db = opts.db ?? (await raw())
  const now = opts.now ?? new Date()
  const tenants = await db.tbl_tenant.findMany({ where: { status: { in: ['trial', 'active', 'past_due'] }, auto_block: true } })
  const summary: DailySummary = { checked: tenants.length, markedPastDue: [], suspended: [], reminders: [] }

  for (const t of tenants) {
    const act = planDailyAction(t, now)
    if (act.action === 'suspend') {
      await db.tbl_tenant.update({ where: { tenant_id: t.tenant_id }, data: { status: 'suspended', suspended_at: now, suspend_reason: act.reason } })
      await logEvent(db, t.tenant_id, 'suspended', `Auto-blocked: ${act.reason}`, 'system:cron')
      summary.suspended.push(t.tenant_id)
      if (opts.notifySuspended) await opts.notifySuspended(t).catch((e) => console.error('Suspension notice failed for tenant', t.tenant_id, e))
      continue
    }
    if (act.action === 'mark_past_due') {
      await db.tbl_tenant.update({ where: { tenant_id: t.tenant_id }, data: { status: 'past_due' } })
      await logEvent(db, t.tenant_id, 'past_due', act.reason, 'system:cron')
      summary.markedPastDue.push(t.tenant_id)
    }

    const key = reminderKey(t, now)
    if (key && opts.sendReminder) {
      const already = await db.tbl_subscription_event.findFirst({ where: { tenant_id: t.tenant_id, type: 'reminder_sent', message: key } })
      if (!already) {
        try {
          await opts.sendReminder(t, key, computeAccess(t, now).daysLeft)
          await logEvent(db, t.tenant_id, 'reminder_sent', key, 'system:cron')
          summary.reminders.push({ tenantId: t.tenant_id, key })
        } catch (e) {
          console.error('Reminder failed for tenant', t.tenant_id, e) // never let one bad email abort the billing run
        }
      }
    }
  }
  return summary
}

/* ------------------------------------------------------------------ plan limits */

/** Throws a friendly error when adding another shop/user would exceed the customer's plan. */
export async function assertWithinPlan(tenantId: number, kind: 'shops' | 'users', db0?: Db) {
  const db = db0 ?? (await raw())
  const t = await db.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, include: { plan: true } })
  // Free demo: its own small limits (Super Admin → Settings → Demo & signup), whatever plan it was created with.
  if (t?.is_demo && t.status === 'trial') {
    const { settingNum } = await import('../platformSettings')
    if (kind === 'shops') {
      const max = settingNum('DEMO_MAX_SHOPS', 2, 1, 10)
      const used = await db.tbl_shop.count({ where: { tenant_id: tenantId, is_head_office: false, is_warehouse: false } })
      if (used >= max) throw new Error(`The free demo plan allows ${max} shop${max > 1 ? 's' : ''}. Choose a plan to add more.`)
    } else {
      const max = settingNum('DEMO_MAX_STAFF', 4, 0, 50)
      const used = await db.user.count({ where: { tenant_id: tenantId, NOT: [{ email: t.owner_email }, { email: { endsWith: '@shop.local' } }, { email: { endsWith: '@warehouse.local' } }] } })
      if (used >= max) throw new Error(`The free demo plan allows ${max} staff login${max === 1 ? '' : 's'}. Choose a plan to add more.`)
    }
    return
  }
  if (!t?.plan) return // no plan (trial / legacy tenant) = no limit
  const max = kind === 'shops' ? t.plan.max_shops : t.plan.max_users
  if (max <= 0) return // 0 = unlimited
  const used = kind === 'shops'
    ? await db.tbl_shop.count({ where: { tenant_id: tenantId, is_head_office: false } }) // the Head Office itself is not a billable shop
    : await db.user.count({ where: { tenant_id: tenantId } })
  if (used >= max) {
    throw new Error(`Your ${t.plan.name} plan allows ${max} ${kind === 'shops' ? 'shop(s)' : 'user(s)'}. Upgrade your plan to add more.`)
  }
}
