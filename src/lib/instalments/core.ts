import { buildPlan, allocate, lateFeeTargets, reminderKeyFor, pkDay, dayDate, fillMessage, normalizePkMobile, DEFAULT_DUE_MESSAGE, DEFAULT_OVERDUE_MESSAGE, type Frequency, type MarkupType, type Inst } from './schedule'
import { decryptSecret } from '../fbr/secret'

/** Database clients are passed in (scoped client in a request, raw client in the daily job / tests). */
type Db = any
const n = (v: unknown) => Number(v ?? 0)
const ymd = (d: Date) => d.toISOString().slice(0, 10) // DATE columns come back as UTC midnight

export type NewPlan = {
  shopId: number; orderId: number | null; customerId: number | null
  buyer: { name: string; phone: string; cnic?: string | null; email?: string | null; address?: string | null }
  guarantor?: { name?: string | null; phone?: string | null; cnic?: string | null; address?: string | null }
  itemSummary: string; cashPrice: number; downPayment: number; downMethod?: string
  markupType: MarkupType; markupValue: number; count: number; frequency: Frequency; firstDue: string
  lateFee: number; lateFeeAfterDays: number; notes?: string | null; createdBy: string
}

const CNIC = /^\d{5}-?\d{7}-?\d$/
export function validateParty(p: NewPlan) {
  if ((p.buyer.name || '').trim().length < 2) throw new Error("Enter the buyer's name.")
  if (!normalizePkMobile(p.buyer.phone)) throw new Error("Enter the buyer's mobile number, e.g. 0300 1234567.")
  if (p.buyer.cnic && !CNIC.test(p.buyer.cnic.trim())) throw new Error('Buyer CNIC should be 13 digits, e.g. 35202-1234567-1.')
  if (p.guarantor?.cnic && !CNIC.test(p.guarantor.cnic.trim())) throw new Error('Guarantor CNIC should be 13 digits.')
  if (p.guarantor?.phone && !normalizePkMobile(p.guarantor.phone)) throw new Error("Guarantor's mobile number looks wrong.")
  if (p.buyer.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.buyer.email)) throw new Error("Buyer's email looks wrong.")
  if (!(p.lateFee >= 0) || !(p.lateFeeAfterDays >= 0)) throw new Error('Late fee settings cannot be negative.')
}

async function nextPlanNo(db: Db, shopId: number): Promise<string> {
  const last = await db.tbl_instalment_plan.findFirst({ where: { shop_id: shopId, plan_no: { startsWith: 'INS-' } }, orderBy: { plan_id: 'desc' }, select: { plan_no: true } })
  const num = last ? parseInt(String(last.plan_no).slice(4), 10) || 0 : 0
  return `INS-${String(num + 1).padStart(4, '0')}`
}

/** Creates the plan, its schedule and (if any) the down-payment receipt in ONE write. */
export async function createPlan(db: Db, p: NewPlan) {
  validateParty(p)
  const calc = buildPlan({ cashPrice: p.cashPrice, downPayment: p.downPayment, markupType: p.markupType, markupValue: p.markupValue, count: p.count, frequency: p.frequency, firstDue: p.firstDue })
  if (p.firstDue < pkDay(new Date())) throw new Error('The first instalment date cannot be in the past.')
  for (let attempt = 0; attempt < 3; attempt++) {
    const plan_no = await nextPlanNo(db, p.shopId)
    try {
      return await db.tbl_instalment_plan.create({
        data: {
          shop_id: p.shopId, plan_no, order_id: p.orderId, customer_id: p.customerId,
          buyer_name: p.buyer.name.trim().slice(0, 120), buyer_phone: p.buyer.phone.trim().slice(0, 30), buyer_cnic: p.buyer.cnic?.trim() || null,
          buyer_email: p.buyer.email?.trim() || null, buyer_address: p.buyer.address?.trim() || null,
          guarantor_name: p.guarantor?.name?.trim() || null, guarantor_phone: p.guarantor?.phone?.trim() || null,
          guarantor_cnic: p.guarantor?.cnic?.trim() || null, guarantor_address: p.guarantor?.address?.trim() || null,
          item_summary: p.itemSummary.slice(0, 500), cash_price: p.cashPrice, down_payment: p.downPayment,
          markup_type: p.markupType, markup_value: p.markupValue, markup_amount: calc.markupAmount, total_payable: calc.totalPayable,
          instalment_count: p.count, frequency: p.frequency, first_due_date: dayDate(p.firstDue),
          late_fee_amount: p.lateFee, late_fee_after_days: Math.trunc(p.lateFeeAfterDays), notes: p.notes?.trim() || null, created_by: p.createdBy,
          instalments: { create: calc.schedule.map((s) => ({ seq: s.seq, due_date: dayDate(s.due), amount: s.amount })) },
          ...(p.downPayment > 0 ? { payments: { create: [{ receipt_no: `${plan_no}-R0`, amount: p.downPayment, method: p.downMethod || 'down_payment', note: 'Down payment', received_by: p.createdBy }] } } : {}),
        },
        include: { instalments: true },
      })
    } catch (e: any) {
      if (e?.code === 'P2002' && attempt < 2) continue // two plans saved at the same moment: take the next number
      throw e
    }
  }
}

const toInst = (i: any): Inst => ({ id: i.instalment_id, seq: i.seq, due: ymd(i.due_date), amount: n(i.amount), lateFee: n(i.late_fee), paid: n(i.paid_amount) })

/**
 * Receive money against a plan. The plan row is locked for the duration, so two people pressing "Receive"
 * at the same time cannot both apply the same balance. Oldest instalment first.
 */
export async function receivePayment(raw: Db, planId: number, amount: number, method: string, note: string | null, by: string) {
  const METHODS = ['cash', 'bank', 'easypaisa', 'jazzcash', 'card', 'cheque']
  if (!METHODS.includes(method)) throw new Error('Choose how the money was received.')
  return raw.$transaction(async (tx: Db) => {
    await tx.$queryRawUnsafe('SELECT plan_id FROM tbl_instalment_plan WHERE plan_id = ? FOR UPDATE', planId)
    const plan = await tx.tbl_instalment_plan.findUnique({ where: { plan_id: planId }, include: { instalments: true, payments: { select: { payment_id: true } } } })
    if (!plan) throw new Error('Plan not found.')
    if (plan.status !== 'active' && plan.status !== 'defaulted') throw new Error(`This plan is ${plan.status}.`)
    const parts = allocate(plan.instalments.map(toInst), amount)
    const now = new Date()
    for (const pt of parts) {
      await tx.tbl_instalment.update({ where: { instalment_id: pt.id }, data: { paid_amount: pt.newPaid, status: pt.full ? 'paid' : 'partial', ...(pt.full ? { paid_at: now } : {}) } })
    }
    const receipt_no = `${plan.plan_no}-R${plan.payments.length + (n(plan.down_payment) > 0 ? 0 : 1)}`
    const pay = await tx.tbl_instalment_payment.create({ data: { plan_id: planId, receipt_no, amount, method, note: note?.slice(0, 300) || null, received_by: by } })
    const remaining = await tx.tbl_instalment.count({ where: { plan_id: planId, status: { not: 'paid' } } })
    if (remaining === 0) await tx.tbl_instalment_plan.update({ where: { plan_id: planId }, data: { status: 'completed' } })
    else if (plan.status === 'defaulted') await tx.tbl_instalment_plan.update({ where: { plan_id: planId }, data: { status: 'active' } })
    return { payment: pay, applied: parts, completed: remaining === 0 }
  }, { timeout: 20000 })
}

/** Daily: add the plan's late fee once to each instalment overdue longer than the grace days. */
export async function applyLateFees(raw: Db, today = pkDay(new Date())): Promise<number> {
  const plans = await raw.tbl_instalment_plan.findMany({ where: { status: 'active', late_fee_amount: { gt: 0 }, shop: { tenant: { instalments_enabled: true } } }, include: { instalments: { where: { status: { not: 'paid' } } } } })
  let count = 0
  for (const p of plans) {
    const ids = lateFeeTargets(p.instalments.map(toInst), today, n(p.late_fee_amount), p.late_fee_after_days)
    if (ids.length) count += (await raw.tbl_instalment.updateMany({ where: { instalment_id: { in: ids }, late_fee: 0 }, data: { late_fee: n(p.late_fee_amount) } })).count
  }
  return count
}

export type Senders = {
  email?: (tenantId: number, to: string, subject: string, text: string) => Promise<boolean>
  sms?: (setting: any, phone: string, text: string) => Promise<boolean>
}

/** Daily: send the automatic reminders that are due today (email and/or SMS). Never the same one twice. */
export async function runReminders(raw: Db, senders: Senders, today = pkDay(new Date())) {
  const out = { checked: 0, sent: 0, email: 0, sms: 0, skipped: 0 }
  const tenants = await raw.tbl_tenant.findMany({ where: { instalments_enabled: true, status: { in: ['trial', 'active', 'past_due'] } }, select: { tenant_id: true, business_name: true } })
  for (const t of tenants) {
    const s = (await raw.tbl_instalment_setting.findUnique({ where: { tenant_id: t.tenant_id } })) || { remind_days_before: 2, remind_on_due_day: true, overdue_every_days: 3, overdue_max: 5, email_enabled: true, sms_enabled: false, message_due: null, message_overdue: null }
    const rules = { daysBefore: s.remind_days_before, onDueDay: s.remind_on_due_day, overdueEvery: s.overdue_every_days, overdueMax: s.overdue_max }
    const insts = await raw.tbl_instalment.findMany({
      where: { status: { not: 'paid' }, plan: { status: { in: ['active', 'defaulted'] }, shop: { tenant_id: t.tenant_id } } },
      include: { plan: { include: { shop: { select: { shop_name: true } } } } },
    })
    for (const i of insts) {
      out.checked++
      const owed = n(i.amount) + n(i.late_fee) - n(i.paid_amount)
      const key = reminderKeyFor(ymd(i.due_date), today, owed, i.last_reminder, rules, i.last_reminder_at ? pkDay(i.last_reminder_at) : null)
      if (!key) continue
      const tpl = key.startsWith('overdue') ? s.message_overdue || DEFAULT_OVERDUE_MESSAGE : s.message_due || DEFAULT_DUE_MESSAGE
      const text = fillMessage(tpl, { name: i.plan.buyer_name, seq: i.seq, amount: owed, due: ymd(i.due_date), plan: i.plan.plan_no, shop: i.plan.shop.shop_name || t.business_name })
      let sent = false
      if (s.email_enabled && i.plan.buyer_email && senders.email) {
        const subject = key.startsWith('overdue') ? `Instalment overdue — ${i.plan.plan_no}` : `Instalment reminder — ${i.plan.plan_no}`
        if (await senders.email(t.tenant_id, i.plan.buyer_email, subject, text).catch(() => false)) { sent = true; out.email++ }
      }
      if (s.sms_enabled && senders.sms) {
        if (await senders.sms(s, i.plan.buyer_phone, text).catch(() => false)) { sent = true; out.sms++ }
      }
      // remember it even if no channel could send it, so the next run does not retry all day
      await raw.tbl_instalment.updateMany({ where: { instalment_id: i.instalment_id, OR: [{ last_reminder: null }, { last_reminder: { not: key } }] }, data: { last_reminder: key, last_reminder_at: new Date() } })
      if (sent) out.sent++; else out.skipped++
    }
  }
  return out
}

/** Sends one SMS through the shop's own SMS gateway (any provider with a URL API). */
export async function sendSmsVia(setting: { sms_url_enc?: string | null; sms_method?: string; sms_body?: string | null }, phone: string, text: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const tpl = decryptSecret(setting.sms_url_enc)
  const to = normalizePkMobile(phone)
  if (!tpl || !to) return false
  const url = tpl.replace(/\{phone\}/g, encodeURIComponent(to)).replace(/\{message\}/g, encodeURIComponent(text))
  if (!/^https:\/\//i.test(url)) return false
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 15000)
  try {
    const res = setting.sms_method === 'POST'
      ? await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: (setting.sms_body || '{"to":"{phone}","message":"{message}"}').replace(/\{phone\}/g, to).replace(/\{message\}/g, JSON.stringify(text).slice(1, -1)), signal: ctl.signal })
      : await fetchImpl(url, { method: 'GET', signal: ctl.signal })
    return res.ok
  } catch { return false } finally { clearTimeout(timer) }
}
