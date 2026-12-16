/**
 * Instalment (qist) module.
 *  - pure tests (always run): schedule, rounding, dates, allocation, late fees, reminder timing, phone numbers, messages
 *  - integration (TEST_FBR_DB — a database with the full schema): create plan, receive payments (with row locking),
 *    late fees, automatic reminders
 */
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || 'test-secret-test-secret-test-secret'
import { buildPlan, addMonthsYmd, allocate, lateFeeTargets, reminderKeyFor, normalizePkMobile, fillMessage, whatsappLink, daysBetween, addDays, type Inst } from '../src/lib/instalments/schedule'

test('plan: markup on the financed balance; totals add up exactly; last instalment takes the rounding', () => {
  const r = buildPlan({ cashPrice: 100000, downPayment: 20000, markupType: 'percent', markupValue: 15, count: 7, frequency: 'monthly', firstDue: '2026-12-05' })
  assert.equal(r.markupAmount, 12000)                     // 15% of 80,000
  assert.equal(r.financed, 92000); assert.equal(r.totalPayable, 112000)
  assert.equal(r.perInstalment, 13142)                    // whole rupees
  assert.equal(r.schedule.reduce((a, s) => a + s.amount, 0), 92000)
  assert.equal(r.schedule[6].amount, 92000 - 13142 * 6)
  assert.equal(r.schedule[0].due, '2026-12-05'); assert.equal(r.schedule[1].due, '2027-01-05'); assert.equal(r.schedule[6].due, '2027-06-05')
  const f = buildPlan({ cashPrice: 50000, downPayment: 0, markupType: 'fixed', markupValue: 5000, count: 10, frequency: 'monthly', firstDue: '2026-12-01' })
  assert.equal(f.totalPayable, 55000); assert.equal(f.perInstalment, 5500)
})

test('plan: weekly / every-2-weeks dates; month ends never drift', () => {
  assert.deepEqual(buildPlan({ cashPrice: 7000, downPayment: 0, markupType: 'percent', markupValue: 0, count: 3, frequency: 'weekly', firstDue: '2026-12-28' }).schedule.map((s) => s.due), ['2026-12-28', '2027-01-04', '2027-01-11'])
  assert.deepEqual(buildPlan({ cashPrice: 7000, downPayment: 0, markupType: 'percent', markupValue: 0, count: 2, frequency: 'biweekly', firstDue: '2026-12-28' }).schedule.map((s) => s.due), ['2026-12-28', '2027-01-11'])
  assert.deepEqual([0, 1, 2, 3].map((i) => addMonthsYmd('2027-01-31', i)), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30'])
  assert.equal(addMonthsYmd('2027-12-15', 1), '2028-01-15'); assert.equal(addDays('2027-02-27', 2), '2027-03-01'); assert.equal(daysBetween('2027-01-01', '2027-01-31'), 30)
})

test('plan: refuses impossible terms', () => {
  const base = { cashPrice: 10000, downPayment: 0, markupType: 'percent' as const, markupValue: 10, count: 5, frequency: 'monthly' as const, firstDue: '2026-12-01' }
  assert.throws(() => buildPlan({ ...base, downPayment: 10000 }), /cash sale/)
  assert.throws(() => buildPlan({ ...base, downPayment: -1 }), /negative/)
  assert.throws(() => buildPlan({ ...base, count: 0 }), /1 to 120/)
  assert.throws(() => buildPlan({ ...base, cashPrice: 0 }), /more than zero/)
  assert.throws(() => buildPlan({ ...base, markupValue: 500 }), /typing mistake/)
  assert.throws(() => buildPlan({ ...base, frequency: 'daily' as any }), /monthly/)
})

const insts = (): Inst[] => [
  { id: 1, seq: 1, due: '2026-12-01', amount: 5000, lateFee: 500, paid: 0 },
  { id: 2, seq: 2, due: '2027-01-01', amount: 5000, lateFee: 0, paid: 0 },
  { id: 3, seq: 3, due: '2027-02-01', amount: 5000, lateFee: 0, paid: 0 },
]
test('payments: oldest first (with its late fee), part payments, no overpaying', () => {
  const a = allocate(insts(), 7000)
  assert.deepEqual(a.map((x) => [x.id, x.add, x.full]), [[1, 5500, true], [2, 1500, false]])
  assert.throws(() => allocate(insts(), 15501), /more than the remaining balance \(PKR 15,500\)/)
  assert.throws(() => allocate(insts(), 0), /more than zero/)
  const partial = insts(); partial[0].paid = 5500; partial[1].paid = 4999.5
  assert.deepEqual(allocate(partial, 0.5).map((x) => [x.id, x.newPaid, x.full]), [[2, 5000, true]])
})

test('late fee: only after the grace days, only once, only if unpaid', () => {
  const list = insts().map((i) => ({ ...i, lateFee: 0 })); list[1].paid = 5000
  assert.deepEqual(lateFeeTargets(list, '2026-12-04', 300, 3), [])          // 3 days late = still within grace
  assert.deepEqual(lateFeeTargets(list, '2026-12-05', 300, 3), [1])
  assert.deepEqual(lateFeeTargets(list, '2027-01-10', 300, 3), [1])         // #2 is paid
  assert.deepEqual(lateFeeTargets([{ ...list[0], lateFee: 300 }], '2027-01-10', 300, 3), []) // already charged
  assert.deepEqual(lateFeeTargets(list, '2027-01-10', 0, 3), [])            // no late fee on this plan
})

test('reminders: before, on the day, then every N days late — each exactly once', () => {
  const R = { daysBefore: 2, onDueDay: true, overdueEvery: 3, overdueMax: 3 }
  const due = '2026-12-10'
  assert.equal(reminderKeyFor(due, '2026-12-07', 5000, null, R), null)
  assert.equal(reminderKeyFor(due, '2026-12-08', 5000, null, R), 'before-2')
  assert.equal(reminderKeyFor(due, '2026-12-08', 5000, 'before-2', R), null)  // already sent today
  assert.equal(reminderKeyFor(due, '2026-12-09', 5000, 'before-2', R), null)
  assert.equal(reminderKeyFor(due, '2026-12-10', 5000, 'before-2', R), 'due')
  assert.equal(reminderKeyFor(due, '2026-12-10', 5000, 'due', R), null)
  assert.equal(reminderKeyFor(due, '2026-12-11', 5000, 'due', R, '2026-12-10'), 'overdue-1')
  assert.equal(reminderKeyFor(due, '2026-12-13', 5000, 'overdue-1', R, '2026-12-11'), null)       // only 2 days since the last
  assert.equal(reminderKeyFor(due, '2026-12-14', 5000, 'overdue-1', R, '2026-12-11'), 'overdue-2')
  assert.equal(reminderKeyFor(due, '2026-12-17', 5000, 'overdue-2', R, '2026-12-14'), 'overdue-3')
  assert.equal(reminderKeyFor(due, '2026-12-30', 5000, 'overdue-3', R, '2026-12-17'), null)       // max reached
  assert.equal(reminderKeyFor(due, '2026-12-10', 0, null, R), null)                                 // paid → nothing
  assert.equal(reminderKeyFor(due, '2026-12-10', 10, null, { ...R, onDueDay: false }), null)
  assert.equal(reminderKeyFor(due, '2026-12-20', 10, 'overdue-1', { ...R, overdueEvery: 0 }, '2026-12-11'), null) // "only once"
})

test('reminders catch up: a buyer already late gets the first late reminder even if the job missed day 1', () => {
  const R = { daysBefore: 2, onDueDay: true, overdueEvery: 3, overdueMax: 5 }
  assert.equal(reminderKeyFor('2026-12-10', '2026-12-15', 100, null, R), 'overdue-1')
  assert.equal(reminderKeyFor('2026-12-10', '2026-12-15', 100, 'before-2', R, '2026-12-08'), 'overdue-1')
})

test('phone numbers, WhatsApp links and messages', () => {
  for (const v of ['03001234567', '0300-1234567', '+92 300 1234567', '923001234567', '3001234567']) assert.equal(normalizePkMobile(v), '923001234567', v)
  for (const v of ['042-35761234', '12345', '', null]) assert.equal(normalizePkMobile(v as any), null, String(v))
  const m = fillMessage('Hi {name}, #{seq} PKR {amount} due {due} ({plan}, {shop})', { name: 'Bilal', seq: 3, amount: 13142, due: '2027-02-05', plan: 'INS-0007', shop: 'Al Noor' })
  assert.equal(m, 'Hi Bilal, #3 PKR 13,142 due 5 Feb 2027 (INS-0007, Al Noor)')
  assert.equal(whatsappLink('0300 1234567', 'a b&c'), 'https://wa.me/923001234567?text=a%20b%26c')
  assert.equal(whatsappLink('042-111', 'x'), null)
})

// ───────────────────────── integration ─────────────────────────
const url = process.env.TEST_FBR_DB
const skip = !url
let db: any
before(async () => {
  if (skip) return
  const { PrismaClient } = await import('@prisma/client')
  const { PrismaMariaDb } = await import('@prisma/adapter-mariadb')
  const u = new URL(url!)
  db = new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1), connectionLimit: 5 }) } as any)
})
after(async () => { if (db) await db.$disconnect() })
async function seed() {
  // children first, own ids (tenant 2 / shop 20) so other test files sharing this database are not touched
  for (const t of ['tbl_instalment_payment', 'tbl_instalment', 'tbl_instalment_plan', 'tbl_instalment_setting']) await db.$executeRawUnsafe(`DELETE FROM ${t}`)
  await db.$executeRawUnsafe('DELETE FROM tbl_shop WHERE shop_id = 20')
  await db.$executeRawUnsafe("DELETE FROM tbl_shop WHERE shop_code = 'QIST-T2'")
  await db.$executeRawUnsafe("DELETE FROM tbl_tenant WHERE tenant_id = 2 OR tenant_code = 'qist-t2'")
  await db.tbl_tenant.create({ data: { tenant_id: 2, tenant_code: 'qist-t2', business_name: 'Qist Mart', owner_email: 'o@q.pk', instalments_enabled: true, status: 'active' } })
  await db.tbl_shop.create({ data: { shop_id: 20, shop_code: 'QIST-T2', shop_name: 'Qist Mart Main', tenant_id: 2 } })
}
beforeEach(async (t: any) => { if (!skip && !/^(plan|payments|late fee:|reminders: before|phone)/.test(t.name)) await seed() })
import * as core from '../src/lib/instalments/core'
import { pkDay, addDays as plus } from '../src/lib/instalments/schedule'
const today = pkDay(new Date())
const planInput = (over: any = {}) => ({ shopId: 20, orderId: 77, customerId: null, buyer: { name: 'Bilal Ahmed', phone: '0300 1234567', cnic: '35202-1234567-1', email: 'bilal@x.pk' }, guarantor: { name: 'Usman', phone: '0321 7654321', cnic: '3520212345671' },
  itemSummary: 'LED TV x1', cashPrice: 60000, downPayment: 10000, markupType: 'percent', markupValue: 20, count: 5, frequency: 'monthly', firstDue: plus(today, 1), lateFee: 500, lateFeeAfterDays: 2, createdBy: 'Ali', ...over })

test('create plan: schedule + down-payment receipt saved together; numbering per shop', { skip }, async () => {
  const p = await core.createPlan(db, planInput())
  assert.equal(p.plan_no, 'INS-0001'); assert.equal(Number(p.total_payable), 70000); assert.equal(p.instalments.length, 5)
  assert.equal(await db.tbl_instalment_payment.count({ where: { plan_id: p.plan_id } }), 1)
  const p2 = await core.createPlan(db, planInput({ downPayment: 0 }))
  assert.equal(p2.plan_no, 'INS-0002'); assert.equal(await db.tbl_instalment_payment.count({ where: { plan_id: p2.plan_id } }), 0)
  await assert.rejects(core.createPlan(db, planInput({ buyer: { name: 'Xavier', phone: '12' } })), /mobile/)
  await assert.rejects(core.createPlan(db, planInput({ buyer: { name: 'Bilal', phone: '03001234567', cnic: '123' } })), /CNIC/)
  await assert.rejects(core.createPlan(db, planInput({ firstDue: plus(today, -1) })), /past/)
})

test('receive: oldest first, receipts numbered, plan completes; overpay refused', { skip }, async () => {
  const p = await core.createPlan(db, planInput())
  const r1 = await core.receivePayment(db, p.plan_id, 15000, 'cash', null, 'Ali')
  assert.equal(r1.payment.receipt_no, 'INS-0001-R1'); assert.deepEqual(r1.applied.map((x: any) => x.full), [true, false])
  await assert.rejects(core.receivePayment(db, p.plan_id, 50000, 'cash', null, 'Ali'), /more than the remaining balance \(PKR 45,000\)/)
  await assert.rejects(core.receivePayment(db, p.plan_id, 10, 'bitcoin', null, 'Ali'), /how the money/)
  const r2 = await core.receivePayment(db, p.plan_id, 45000, 'bank', 'TID 1', 'Ali')
  assert.equal(r2.completed, true); assert.equal(r2.payment.receipt_no, 'INS-0001-R2')
  assert.equal((await db.tbl_instalment_plan.findUnique({ where: { plan_id: p.plan_id } })).status, 'completed')
  await assert.rejects(core.receivePayment(db, p.plan_id, 1, 'cash', null, 'Ali'), /completed/)
})

test('two people receiving at the same moment cannot over-collect', { skip }, async () => {
  const p = await core.createPlan(db, planInput({ count: 1 }))     // one instalment of 60,000
  const results = await Promise.allSettled([core.receivePayment(db, p.plan_id, 60000, 'cash', null, 'A'), core.receivePayment(db, p.plan_id, 60000, 'cash', null, 'B')])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const paid = await db.tbl_instalment_payment.aggregate({ where: { plan_id: p.plan_id, method: 'cash' }, _sum: { amount: true } })
  assert.equal(Number(paid._sum.amount), 60000)
})

test('late fees are added once, after the grace days, only for modules that are on', { skip }, async () => {
  const p = await core.createPlan(db, planInput())
  await db.tbl_instalment.updateMany({ where: { plan_id: p.plan_id, seq: 1 }, data: { due_date: new Date(plus(today, -3) + 'T00:00:00Z') } })
  await db.tbl_instalment.updateMany({ where: { plan_id: p.plan_id, seq: 2 }, data: { due_date: new Date(plus(today, -2) + 'T00:00:00Z') } })
  assert.equal(await core.applyLateFees(db, today), 1)   // 3 days late > 2 grace; 2 days late = still in grace
  assert.equal(await core.applyLateFees(db, today), 0)   // never twice
  assert.equal(Number((await db.tbl_instalment.findFirst({ where: { plan_id: p.plan_id, seq: 1 } })).late_fee), 500)
  await db.tbl_tenant.update({ where: { tenant_id: 2 }, data: { instalments_enabled: false } })
  assert.equal(await core.applyLateFees(db, plus(today, 5)), 0)
})

test('reminders: right ones sent by email + SMS, never twice, skipped when paid', { skip }, async () => {
  const p = await core.createPlan(db, planInput())
  await db.tbl_instalment_setting.create({ data: { tenant_id: 2, remind_days_before: 1, sms_enabled: true } })
  const sent: string[] = []
  const senders = { email: async (_t: number, to: string, subject: string) => { sent.push(`email:${to}:${subject}`); return true }, sms: async (_s: any, phone: string, text: string) => { sent.push(`sms:${phone}:${text.slice(0, 20)}`); return true } }
  const r1 = await core.runReminders(db, senders, today)          // #1 is due tomorrow → "before-1"
  assert.equal(r1.sent, 1); assert.equal(r1.email, 1); assert.equal(r1.sms, 1)
  assert.ok(sent.some((x) => x.startsWith('email:bilal@x.pk:Instalment reminder')))
  assert.equal((await core.runReminders(db, senders, today)).sent, 0)   // same day again → nothing
  assert.equal((await core.runReminders(db, senders, plus(today, 1))).sent, 1) // due day
  await core.receivePayment(db, p.plan_id, 12000, 'cash', null, 'A')    // pays #1
  assert.equal((await core.runReminders(db, senders, plus(today, 2))).sent, 0)  // nothing late any more
  await db.tbl_tenant.update({ where: { tenant_id: 2 }, data: { instalments_enabled: false } })
  assert.equal((await core.runReminders(db, senders, plus(today, 31))).checked, 0) // module off → no messages
})

test('SMS gateway: number + text filled into the URL, https only, key encrypted at rest', { skip }, async () => {
  const { encryptSecret } = await import('../src/lib/fbr/secret')
  const calls: string[] = []
  const f: any = async (u: string) => { calls.push(u); return new Response('OK', { status: 200 }) }
  assert.equal(await core.sendSmsVia({ sms_url_enc: encryptSecret('https://sms.pk/send?key=K1&to={phone}&msg={message}'), sms_method: 'GET' }, '0300 1234567', 'Qist due', f), true)
  assert.equal(calls[0], 'https://sms.pk/send?key=K1&to=923001234567&msg=Qist%20due')
  assert.equal(await core.sendSmsVia({ sms_url_enc: encryptSecret('http://sms.pk/send?to={phone}&msg={message}') }, '03001234567', 'x', f), false)
  assert.equal(await core.sendSmsVia({ sms_url_enc: encryptSecret('https://sms.pk/send?to={phone}&msg={message}') }, '042111', 'x', f), false)
})
