/**
 * Runs the real billing service against a real MySQL/MariaDB.
 *   TEST_DB=mysql://root@127.0.0.1:3306/mig_test npm test
 * Skipped automatically when TEST_DB is not set.
 * (Uses Prisma's engine-free driver adapter; the production app uses the normal engine.)
 */
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { createPendingPayment, markPaymentPaid, runDailyBilling, suspendTenant, reactivateTenant, extendTenant, assertWithinPlan } from '../src/lib/billing/service'
import { computeAccess } from '../src/lib/billing/access'

const url = process.env.TEST_DB
const skip = !url
let db: PrismaClient
const d = (s: string) => new Date(s + 'T12:00:00Z')

before(async () => {
  if (skip) return
  const u = new URL(url!)
  db = new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1), connectionLimit: 10 }) } as any)
})
after(async () => { if (db) await db.$disconnect() })
beforeEach(async () => {
  if (skip) return
  for (const t of ['tbl_subscription_event', 'tbl_payment', 'tbl_tenant']) await db.$executeRawUnsafe(`DELETE FROM ${t}`)
  await db.$executeRawUnsafe('DELETE FROM tbl_shop'); await db.$executeRawUnsafe('DELETE FROM `user`')
})

async function mkTenant(over: Record<string, unknown> = {}) {
  return db.tbl_tenant.create({ data: { tenant_code: 't' + Math.random().toString(36).slice(2, 8), business_name: 'Shop', owner_email: 'o@x.com', ...over } as any })
}
const plan = (code = 'starter') => db.tbl_plan.findUniqueOrThrow({ where: { plan_code: code } })

test('payment price comes from the plan on the server, never from the client', { skip }, async () => {
  const t = await mkTenant()
  const p = await createPendingPayment({ tenantId: t.tenant_id, planCode: 'starter', cycle: 'semiannual', gateway: 'manual', createdBy: 'u', db })
  assert.equal(Number(p.amount), 16200); assert.equal(p.months, 6); assert.equal(p.status, 'pending')
  assert.match(p.reference, /^I\d+\d{6}[0-9a-f]{6}$/); assert.ok(p.reference.length <= 20)
  await assert.rejects(createPendingPayment({ tenantId: t.tenant_id, planCode: 'starter', cycle: 'weekly', gateway: 'manual', createdBy: 'u', db }), /Invalid billing cycle/)
  await assert.rejects(createPendingPayment({ tenantId: t.tenant_id, planCode: 'nope', cycle: 'monthly', gateway: 'manual', createdBy: 'u', db }), /not available/)
})

test('paying activates the tenant and sets the period', { skip }, async () => {
  const t = await mkTenant({ status: 'suspended', suspended_at: new Date(), suspend_reason: 'x' })
  const p = await createPendingPayment({ tenantId: t.tenant_id, planCode: 'business', cycle: 'monthly', gateway: 'jazzcash', createdBy: 'u', db })
  const now = d('2026-11-10')
  const r = await markPaymentPaid({ reference: p.reference, gatewayTxnId: 'TX1', confirmedBy: 'system:webhook', paidAmount: 7000, now, db })
  assert.equal(r.ok, true)
  const after = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })
  assert.equal(after.status, 'active'); assert.equal(after.suspended_at, null)
  assert.equal(after.current_period_end!.toISOString().slice(0, 10), '2026-12-10')
  assert.equal(after.billing_cycle, 'monthly')
  assert.equal(computeAccess(after, d('2026-11-11')).allowed, true)
})

test('a repeated webhook does NOT extend twice', { skip }, async () => {
  const t = await mkTenant()
  const p = await createPendingPayment({ tenantId: t.tenant_id, planCode: 'starter', cycle: 'monthly', gateway: 'easypaisa', createdBy: 'u', db })
  const now = d('2026-11-10')
  const a = await markPaymentPaid({ reference: p.reference, confirmedBy: 'w', now, db })
  const b = await markPaymentPaid({ reference: p.reference, confirmedBy: 'w', now, db })
  assert.equal(a.ok && !a.alreadyProcessed, true); assert.equal(b.ok && b.alreadyProcessed, true)
  const after = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })
  assert.equal(after.current_period_end!.toISOString().slice(0, 10), '2026-12-10') // one month, not two
})

test('20 simultaneous webhooks for one payment extend exactly once', { skip }, async () => {
  const t = await mkTenant()
  const p = await createPendingPayment({ tenantId: t.tenant_id, planCode: 'starter', cycle: 'yearly', gateway: 'safepay', createdBy: 'u', db })
  const now = d('2026-11-10')
  const results = await Promise.all(Array.from({ length: 20 }, () => markPaymentPaid({ reference: p.reference, confirmedBy: 'w', now, db }).catch((e) => ({ ok: false, error: String(e) }))))
  const winners = results.filter((r: any) => r.ok && r.alreadyProcessed === false)
  assert.equal(winners.length, 1, JSON.stringify(results.map((r: any) => r.alreadyProcessed ?? r.error)))
  const after = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })
  assert.equal(after.current_period_end!.toISOString().slice(0, 10), '2027-11-10')
  assert.equal(await db.tbl_payment.count({ where: { status: 'paid' } }), 1)
})

test('wrong paid amount is refused and the account stays inactive', { skip }, async () => {
  const t = await mkTenant({ status: 'suspended' })
  const p = await createPendingPayment({ tenantId: t.tenant_id, planCode: 'pro', cycle: 'monthly', gateway: 'jazzcash', createdBy: 'u', db })
  const r = await markPaymentPaid({ reference: p.reference, confirmedBy: 'w', paidAmount: 100, db })
  assert.equal(r.ok, false)
  assert.equal((await db.tbl_payment.findUniqueOrThrow({ where: { payment_id: p.payment_id } })).status, 'pending')
  assert.equal((await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })).status, 'suspended')
  assert.ok(await db.tbl_subscription_event.findFirst({ where: { tenant_id: t.tenant_id, type: 'amount_mismatch' } }))
})

test('unknown reference / already-cancelled payment are rejected', { skip }, async () => {
  assert.equal((await markPaymentPaid({ reference: 'nope', confirmedBy: 'w', db })).ok, false)
  const t = await mkTenant()
  const p = await createPendingPayment({ tenantId: t.tenant_id, planCode: 'starter', cycle: 'monthly', gateway: 'manual', createdBy: 'u', db })
  await db.tbl_payment.update({ where: { payment_id: p.payment_id }, data: { status: 'cancelled' } })
  assert.equal((await markPaymentPaid({ reference: p.reference, confirmedBy: 'w', db })).ok, false)
})

test('early renewal stacks on remaining time', { skip }, async () => {
  const t = await mkTenant({ status: 'active', current_period_end: d('2026-11-30') })
  const p = await createPendingPayment({ tenantId: t.tenant_id, planCode: 'starter', cycle: 'monthly', gateway: 'manual', createdBy: 'u', db })
  await markPaymentPaid({ reference: p.reference, confirmedBy: 'admin@x', now: d('2026-11-20'), db })
  const after = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })
  assert.equal(after.current_period_end!.toISOString().slice(0, 10), '2026-12-30')
})

test('nightly job: blocks the overdue, warns the grace, spares the paid & exempt, and is idempotent', { skip }, async () => {
  const now = d('2026-12-10')
  const paid = await mkTenant({ status: 'active', current_period_end: d('2026-12-25') })
  const grace = await mkTenant({ status: 'active', current_period_end: d('2026-12-08') })               // 2 days over, grace 3
  const overdue = await mkTenant({ status: 'active', current_period_end: d('2026-11-30') })             // 10 days over
  const wasPastDue = await mkTenant({ status: 'past_due', current_period_end: d('2026-12-01') })        // 9 days over
  const trialDead = await mkTenant({ status: 'trial', trial_ends_at: d('2026-12-01') })
  const trialLive = await mkTenant({ status: 'trial', trial_ends_at: d('2026-12-20') })
  const exempt = await mkTenant({ status: 'active', current_period_end: d('2025-01-01'), auto_block: false })
  const manual = await mkTenant({ status: 'suspended', current_period_end: d('2026-12-25') })

  const sent: string[] = []
  const run1 = await runDailyBilling({ now, db, sendReminder: async (t, key) => { sent.push(`${t.tenant_id}:${key}`) } })
  const st = async (id: number) => (await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: id } })).status
  assert.equal(await st(paid.tenant_id), 'active')
  assert.equal(await st(grace.tenant_id), 'past_due')
  assert.equal(await st(overdue.tenant_id), 'suspended')
  assert.equal(await st(wasPastDue.tenant_id), 'suspended')
  assert.equal(await st(trialDead.tenant_id), 'suspended')
  assert.equal(await st(trialLive.tenant_id), 'trial')
  assert.equal(await st(exempt.tenant_id), 'active')
  assert.equal(await st(manual.tenant_id), 'suspended')
  assert.deepEqual(run1.suspended.sort(), [overdue.tenant_id, wasPastDue.tenant_id, trialDead.tenant_id].sort())

  const eventsAfter1 = await db.tbl_subscription_event.count()
  const run2 = await runDailyBilling({ now, db, sendReminder: async (t, key) => { sent.push(`${t.tenant_id}:${key}`) } })
  assert.deepEqual([run2.suspended, run2.markedPastDue, run2.reminders], [[], [], []]) // second run: nothing new
  assert.equal(await db.tbl_subscription_event.count(), eventsAfter1)
})

test('reminders go out once per milestone, even if the job runs twice a day', { skip }, async () => {
  const t = await mkTenant({ status: 'active', current_period_end: d('2026-12-10') })
  const sent: string[] = []
  const send = async (_t: any, key: string) => { sent.push(key) }
  await runDailyBilling({ now: d('2026-12-07'), db, sendReminder: send })   // 3 days before
  await runDailyBilling({ now: d('2026-12-07'), db, sendReminder: send })
  await runDailyBilling({ now: d('2026-12-09'), db, sendReminder: send })   // 1 day before
  assert.deepEqual(sent, ['d3:2026-12-10', 'd1:2026-12-10'])
  void t
})

test('a failing reminder email never aborts the billing run', { skip }, async () => {
  await mkTenant({ status: 'active', current_period_end: d('2026-12-10') })
  const gone = await mkTenant({ status: 'active', current_period_end: d('2026-11-01') })
  const r = await runDailyBilling({ now: d('2026-12-07'), db, sendReminder: async () => { throw new Error('smtp down') } })
  assert.deepEqual(r.suspended, [gone.tenant_id])
})

test('suspend → pay → active again; reactivate gives courtesy days only when expired', { skip }, async () => {
  const t = await mkTenant({ status: 'active', current_period_end: d('2026-11-01') })
  await suspendTenant(t.tenant_id, 'unpaid', 'admin@x', db)
  assert.equal(computeAccess(await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } }), d('2026-11-10')).allowed, false)
  await reactivateTenant(t.tenant_id, 'admin@x', 7, d('2026-11-10'), db)
  const r = await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })
  assert.equal(r.status, 'active'); assert.equal(r.current_period_end!.toISOString().slice(0, 10), '2026-11-17')

  const t2 = await mkTenant({ status: 'suspended', current_period_end: d('2026-12-30') })
  await reactivateTenant(t2.tenant_id, 'admin@x', 7, d('2026-11-10'), db)
  assert.equal((await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t2.tenant_id } })).current_period_end!.toISOString().slice(0, 10), '2026-12-30') // untouched
})

test('extend by days or months', { skip }, async () => {
  const t = await mkTenant({ status: 'active', current_period_end: d('2026-11-30') })
  await extendTenant(t.tenant_id, { months: 1 }, 'a', d('2026-11-10'), db)
  assert.equal((await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })).current_period_end!.toISOString().slice(0, 10), '2026-12-30')
  await extendTenant(t.tenant_id, { days: 5 }, 'a', d('2026-11-10'), db)
  assert.equal((await db.tbl_tenant.findUniqueOrThrow({ where: { tenant_id: t.tenant_id } })).current_period_end!.toISOString().slice(0, 10), '2027-01-04')
})

test('plan limits: shops and users', { skip }, async () => {
  const starter = await plan('starter') // 1 shop, 3 users
  const t = await mkTenant({ plan_id: starter.plan_id })
  await assertWithinPlan(t.tenant_id, 'shops', db) // 0 used
  await db.$executeRawUnsafe(`INSERT INTO tbl_shop(shop_code, tenant_id) VALUES ('A1', ${t.tenant_id})`)
  await assert.rejects(assertWithinPlan(t.tenant_id, 'shops', db), /allows 1 shop/)
  // the Head Office is not a billable shop: a Business customer (3 shops) can still add 3 franchises under it
  const biz = await plan('business')
  const t2 = await mkTenant({ plan_id: biz.plan_id })
  await db.$executeRawUnsafe(`INSERT INTO tbl_shop(shop_code, tenant_id, is_head_office) VALUES ('H1', ${t2.tenant_id}, 1),('F1', ${t2.tenant_id}, 0),('F2', ${t2.tenant_id}, 0)`)
  await assertWithinPlan(t2.tenant_id, 'shops', db)
  await db.$executeRawUnsafe(`INSERT INTO tbl_shop(shop_code, tenant_id) VALUES ('F3', ${t2.tenant_id})`)
  await assert.rejects(assertWithinPlan(t2.tenant_id, 'shops', db), /allows 3 shop/)
  const pro = await plan('pro') // unlimited
  await db.tbl_tenant.update({ where: { tenant_id: t.tenant_id }, data: { plan_id: pro.plan_id } })
  await assertWithinPlan(t.tenant_id, 'shops', db)
  const noPlan = await mkTenant()
  await assertWithinPlan(noPlan.tenant_id, 'users', db)
})
