'use server'

import { prisma, rawPrisma } from '@/lib/prisma'
import { getShopScope, scopeWhere, scopeShopIdForWrite } from '@/lib/getShopScope'
import { sessionHasPermission } from '@/lib/serverPermissions'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logActivity } from '@/lib/auditLog'
import { assertInstalmentsEnabled } from '@/lib/instalments/guard'
import { createPlan, receivePayment, validateParty, type NewPlan } from '@/lib/instalments/core'
import { buildPlan, pkDay, fillMessage, whatsappLink, DEFAULT_DUE_MESSAGE, DEFAULT_OVERDUE_MESSAGE, type Frequency, type MarkupType } from '@/lib/instalments/schedule'
import { encryptSecret, decryptSecret, maskSecret } from '@/lib/fbr/secret'
import { warrantyLabel, warrantyStatus } from '@/lib/warranty'

const num = (v: unknown) => Number(v ?? 0)
const ymd = (d: Date) => d.toISOString().slice(0, 10)
type R<T> = { success: true; data: T } | { success: false; message: string }
const fail = (e: unknown): { success: false; message: string } => ({ success: false, message: e instanceof Error ? e.message : String(e) })

async function who() {
  const s = await getServerSession(authOptions)
  return (s?.user?.name || s?.user?.email || 'Staff') as string
}

/* ------------------------------------------------------------------ new instalment sale */

export type InstalmentSalePayload = {
  cart: { product_id: number; qty: number; price: number; tax_amount?: number; serial?: string }[]
  discount: number
  customer_id?: number | null
  buyer: { name: string; phone: string; cnic?: string; email?: string; address?: string }
  guarantor?: { name?: string; phone?: string; cnic?: string; address?: string }
  down_payment: number; down_method?: string
  markup_type: MarkupType; markup_value: number
  count: number; frequency: Frequency; first_due: string
  late_fee: number; late_fee_after_days: number; notes?: string
}

/**
 * One step for the shop: records the SALE (stock out, invoice — the normal sale code) and the INSTALMENT PLAN on it.
 * The plan terms are checked before anything is saved, so a mistake never leaves a half-saved sale.
 */
export async function CreateInstalmentSale(p: InstalmentSalePayload): Promise<R<{ plan_id: number; plan_no: string; order_number: string | null }>> {
  try {
    await assertInstalmentsEnabled()
    if (!(await sessionHasPermission('/dashboard/instalments/new'))) throw new Error('You are not allowed to make instalment sales.')
    if (!p.cart?.length) throw new Error('Add at least one product.')
    const by = await who()
    const scope = await getShopScope()
    const shopId = scopeShopIdForWrite(scope)

    // price the cart on the server (same rule as the POS: tax from the product's tax rule)
    const products = await prisma.tbl_product.findMany({ where: { product_id: { in: p.cart.map((c) => c.product_id) } }, include: { tax: true } })
    const pm = new Map(products.map((x) => [x.product_id, x]))
    let total = 0
    const names: string[] = []
    for (const c of p.cart) {
      const pr = pm.get(c.product_id); if (!pr) throw new Error('A product in the cart was not found.')
      if (!(c.qty > 0) || !(c.price >= 0)) throw new Error('Check quantities and prices.')
      const rate = num(pr.tax?.tax_rate), type = pr.tax?.tax_type ?? 1
      const tax = type === 1 ? (c.price * c.qty * rate) / 100 : rate * c.qty
      total += c.price * c.qty + tax
      const sn = String(c.serial || '').replace(/\s+/g, ' ').trim()
      names.push(`${pr.product_name} x${c.qty}${sn ? ` (SN ${sn})` : ''}`)
    }
    total = Math.round((total - num(p.discount)) * 100) / 100

    const plan: NewPlan = {
      shopId, orderId: null, customerId: p.customer_id || null,
      buyer: p.buyer, guarantor: p.guarantor, itemSummary: names.join(', '),
      cashPrice: total, downPayment: num(p.down_payment), downMethod: p.down_method || 'cash',
      markupType: p.markup_type, markupValue: num(p.markup_value), count: Math.trunc(num(p.count)), frequency: p.frequency, firstDue: p.first_due,
      lateFee: num(p.late_fee), lateFeeAfterDays: Math.trunc(num(p.late_fee_after_days)), notes: p.notes || null, createdBy: by,
    }
    validateParty(plan)
    buildPlan({ cashPrice: plan.cashPrice, downPayment: plan.downPayment, markupType: plan.markupType, markupValue: plan.markupValue, count: plan.count, frequency: plan.frequency, firstDue: plan.firstDue })
    if (plan.firstDue < pkDay(new Date())) throw new Error('The first instalment date cannot be in the past.')

    // The buyer becomes (or already is) a customer of the shop, so the sale shows in their customer history.
    let customerId = p.customer_id || null
    if (customerId) {
      if (!(await prisma.tbl_customer.findFirst({ where: { customer_id: customerId }, select: { customer_id: true } }))) throw new Error('Customer not found.')
    } else {
      const digits = p.buyer.phone.replace(/\D/g, '').replace(/^92/, '0')
      const found = (await prisma.tbl_customer.findMany({ where: { phone: { contains: digits.slice(-7) } }, select: { customer_id: true, phone: true } }))
        .find((c) => c.phone.replace(/\D/g, '').replace(/^92/, '0') === digits)
      if (found) customerId = found.customer_id
      else {
        const last = await prisma.tbl_customer.findFirst({ orderBy: { customer_code: 'desc' }, select: { customer_code: true } })
        const created = await prisma.tbl_customer.create({ data: { customer_code: (last?.customer_code ?? 1000) + 1, customer_name: p.buyer.name.trim().slice(0, 100), email: p.buyer.email?.trim() || 'null', phone: p.buyer.phone.trim(), address: p.buyer.address?.trim() || 'null', discount: '0', shop_id: shopId } })
        customerId = created.customer_id
      }
    }
    plan.customerId = customerId

    const { AddOrder } = await import('@/components/OrderProcess/actions/AddOrder')
    const sale: any = await AddOrder({
      sales_person: by, customer_id: customerId, sale_ref: 'Instalment sale', payment_method: 'instalment',
      paid_amount: plan.downPayment, discount: num(p.discount), cart: p.cart.map((c) => ({ ...c, serial: String(c.serial || '').trim().slice(0, 300) || undefined })), shop_id_override: scope.isSuperAdmin ? shopId : undefined,
    } as any)
    if (!sale?.success) throw new Error(sale?.message || 'The sale could not be saved.')
    plan.orderId = sale.order.order_id
    plan.cashPrice = num(sale.order.grand_total) // exactly what the sale recorded
    const created = await createPlan(prisma, plan)
    await logActivity({ action: 'instalment.create', entityType: 'instalment_plan', entityId: created.plan_id, description: `Instalment sale ${created.plan_no} to ${plan.buyer.name}: price ${plan.cashPrice}, down ${plan.downPayment}, ${plan.count} × ${plan.frequency}`, shopIdOverride: shopId })
    return { success: true, data: { plan_id: created.plan_id, plan_no: created.plan_no, order_number: sale.order.order_number ?? null } }
  } catch (e) { return fail(e) }
}

/** Live preview for the form (no saving). */
export async function PreviewPlan(input: { cashPrice: number; downPayment: number; markupType: MarkupType; markupValue: number; count: number; frequency: Frequency; firstDue: string }) {
  try { return { success: true as const, data: buildPlan(input) } } catch (e) { return fail(e) }
}

/* ------------------------------------------------------------------ recovery lists */

export type DueRow = { instalment_id: number; plan_id: number; plan_no: string; seq: number; count: number; due: string; owed: number; late_fee: number; status: string; buyer_name: string; buyer_phone: string; days: number; whatsapp: string | null }

export async function FetchRecovery(view: 'today' | 'overdue' | 'upcoming', search = ''): Promise<R<{ rows: DueRow[]; summary: { receivable: number; overdue: number; dueToday: number; collectedMonth: number; activePlans: number } }>> {
  try {
    await assertInstalmentsEnabled()
    const scope = await getShopScope()
    const today = pkDay(new Date())
    const plans = await prisma.tbl_instalment_plan.findMany({ where: { ...scopeWhere(scope), status: { in: ['active', 'defaulted'] } }, select: { plan_id: true } })
    const ids = plans.map((x) => x.plan_id)
    const all = ids.length ? await rawPrisma.tbl_instalment.findMany({ where: { plan_id: { in: ids }, status: { not: 'paid' } }, include: { plan: { include: { shop: { select: { shop_name: true } } } } }, orderBy: [{ due_date: 'asc' }, { seq: 'asc' }] }) : []
    const s = await prisma.tbl_instalment_setting.findFirst()
    const q = search.trim().toLowerCase()
    const rows: DueRow[] = []
    let receivable = 0, overdue = 0, dueToday = 0
    for (const i of all) {
      const due = ymd(i.due_date), owed = num(i.amount) + num(i.late_fee) - num(i.paid_amount)
      const days = Math.round((Date.parse(due) - Date.parse(today)) / 86_400_000)
      receivable += owed; if (days < 0) overdue += owed; if (days === 0) dueToday += owed
      const inView = view === 'today' ? days === 0 : view === 'overdue' ? days < 0 : days > 0 && days <= 30
      if (!inView) continue
      if (q && !(`${i.plan.buyer_name} ${i.plan.buyer_phone} ${i.plan.plan_no} ${i.plan.buyer_cnic ?? ''}`.toLowerCase().includes(q))) continue
      const msg = fillMessage(days < 0 ? s?.message_overdue || DEFAULT_OVERDUE_MESSAGE : s?.message_due || DEFAULT_DUE_MESSAGE, { name: i.plan.buyer_name, seq: i.seq, amount: owed, due, plan: i.plan.plan_no, shop: i.plan.shop.shop_name })
      rows.push({ instalment_id: i.instalment_id, plan_id: i.plan_id, plan_no: i.plan.plan_no, seq: i.seq, count: i.plan.instalment_count, due, owed, late_fee: num(i.late_fee), status: i.status, buyer_name: i.plan.buyer_name, buyer_phone: i.plan.buyer_phone, days, whatsapp: whatsappLink(i.plan.buyer_phone, msg) })
    }
    const monthStart = new Date(today.slice(0, 8) + '01T00:00:00+05:00')
    const coll = ids.length ? await rawPrisma.tbl_instalment_payment.aggregate({ where: { plan_id: { in: ids.length ? (await prisma.tbl_instalment_plan.findMany({ where: scopeWhere(scope), select: { plan_id: true } })).map((x) => x.plan_id) : [] }, received_at: { gte: monthStart } }, _sum: { amount: true } }) : { _sum: { amount: 0 } }
    const r2 = (x: number) => Math.round(x * 100) / 100
    return { success: true, data: { rows, summary: { receivable: r2(receivable), overdue: r2(overdue), dueToday: r2(dueToday), collectedMonth: num(coll._sum.amount), activePlans: ids.length } } }
  } catch (e) { return fail(e) }
}

export async function FetchPlans(search = '', status = 'all'): Promise<R<any[]>> {
  try {
    await assertInstalmentsEnabled()
    const scope = await getShopScope()
    const q = search.trim()
    const rows = await prisma.tbl_instalment_plan.findMany({
      where: { ...scopeWhere(scope), ...(status !== 'all' ? { status } : {}), ...(q ? { OR: [{ buyer_name: { contains: q } }, { buyer_phone: { contains: q } }, { plan_no: { contains: q } }, { buyer_cnic: { contains: q } }] } : {}) },
      include: { instalments: { select: { amount: true, late_fee: true, paid_amount: true, status: true, due_date: true } } },
      orderBy: { plan_id: 'desc' }, take: 300,
    })
    const today = pkDay(new Date())
    return { success: true, data: rows.map((p) => {
      const owed = p.instalments.reduce((a, i) => a + num(i.amount) + num(i.late_fee) - num(i.paid_amount), 0)
      const next = p.instalments.filter((i) => i.status !== 'paid').sort((a, b) => +a.due_date - +b.due_date)[0]
      return { plan_id: p.plan_id, plan_no: p.plan_no, buyer_name: p.buyer_name, buyer_phone: p.buyer_phone, item_summary: p.item_summary, total_payable: num(p.total_payable), balance: Math.round(owed * 100) / 100, status: p.status, next_due: next ? ymd(next.due_date) : null, overdue: Boolean(next && ymd(next.due_date) < today), paid_count: p.instalments.filter((i) => i.status === 'paid').length, count: p.instalment_count, created_at: p.created_at.toISOString() }
    }) }
  } catch (e) { return fail(e) }
}

export async function FetchPlan(planId: number): Promise<R<any>> {
  try {
    await assertInstalmentsEnabled()
    const scope = await getShopScope()
    const p = await prisma.tbl_instalment_plan.findFirst({ where: { plan_id: planId, ...scopeWhere(scope) }, include: { instalments: { orderBy: { seq: 'asc' } }, payments: { orderBy: { payment_id: 'asc' } }, shop: { select: { shop_name: true, address: true, phone: true } } } })
    if (!p) throw new Error('Plan not found.')
    const s = await prisma.tbl_instalment_setting.findFirst()
    const order = p.order_id ? await prisma.tbl_order.findFirst({ where: { order_id: p.order_id }, select: { order_number: true, order_id: true } }) : null
    // the goods on the sale, with serial and warranty (what the buyer can claim later)
    const lines = p.order_id ? await prisma.tbl_order_details.findMany({ where: { order_id: p.order_id }, select: { order_details_id: true, product_name: true, product_quantity: true, selling_price: true, serial_no: true, warranty_until: true, warranty_label: true, product: { select: { warranty_terms: true } } }, orderBy: { order_details_id: 'asc' } }) : []
    const items = lines.map((l) => {
      const w = warrantyStatus(l.warranty_until)
      return { order_details_id: l.order_details_id, product_name: l.product_name, qty: num(l.product_quantity), price: num(l.selling_price), serial_no: l.serial_no || '', warranty_label: l.warranty_label || (l.warranty_until ? 'warranty' : ''),
        warranty_until: l.warranty_until ? ymd(l.warranty_until) : null, warranty_terms: l.warranty_until ? l.product?.warranty_terms || '' : '', covered: w.covered, days_left: w.daysLeft }
    })
    const profile = await prisma.tbl_business_profile.findFirst({ where: { shop_id: p.shop_id }, select: { company_name: true, address: true, phone: true } })
    const today = pkDay(new Date())
    const insts = p.instalments.map((i) => {
      const owed = num(i.amount) + num(i.late_fee) - num(i.paid_amount), due = ymd(i.due_date)
      const late = due < today && owed > 0
      return { instalment_id: i.instalment_id, seq: i.seq, due, amount: num(i.amount), late_fee: num(i.late_fee), paid: num(i.paid_amount), owed: Math.round(owed * 100) / 100, status: i.status, late,
        whatsapp: owed > 0 ? whatsappLink(p.buyer_phone, fillMessage(late ? s?.message_overdue || DEFAULT_OVERDUE_MESSAGE : s?.message_due || DEFAULT_DUE_MESSAGE, { name: p.buyer_name, seq: i.seq, amount: owed, due, plan: p.plan_no, shop: profile?.company_name || p.shop.shop_name })) : null,
        last_reminder: i.last_reminder, last_reminder_at: i.last_reminder_at?.toISOString() ?? null }
    })
    const balance = insts.reduce((a, i) => a + i.owed, 0)
    return { success: true, data: {
      ...p, cash_price: num(p.cash_price), down_payment: num(p.down_payment), markup_value: num(p.markup_value), markup_amount: num(p.markup_amount), total_payable: num(p.total_payable), late_fee_amount: num(p.late_fee_amount),
      first_due_date: ymd(p.first_due_date), created_at: p.created_at.toISOString(), updated_at: p.updated_at.toISOString(),
      instalments: insts, payments: p.payments.map((x) => ({ ...x, amount: num(x.amount), received_at: x.received_at.toISOString() })),
      balance: Math.round(balance * 100) / 100, paid_total: Math.round((p.payments.reduce((a, x) => a + num(x.amount), 0)) * 100) / 100,
      order_number: order?.order_number ?? null, items, business: profile ? { name: profile.company_name, address: profile.address, phone: profile.phone } : { name: p.shop.shop_name, address: p.shop.address, phone: p.shop.phone },
    } }
  } catch (e) { return fail(e) }
}

/* ------------------------------------------------------------------ money */

export async function ReceiveInstalment(planId: number, amount: number, method: string, note?: string): Promise<R<{ receipt_no: string; payment_id: number; completed: boolean }>> {
  try {
    await assertInstalmentsEnabled()
    if (!(await sessionHasPermission('action:receive-instalment'))) throw new Error('You are not allowed to receive instalment payments.')
    const scope = await getShopScope()
    const p = await prisma.tbl_instalment_plan.findFirst({ where: { plan_id: planId, ...scopeWhere(scope) }, select: { plan_id: true, shop_id: true, plan_no: true } }) // tenant + shop check
    if (!p) throw new Error('Plan not found.')
    const r = await receivePayment(rawPrisma, planId, Math.round(num(amount) * 100) / 100, method, note || null, await who())
    await logActivity({ action: 'instalment.payment', entityType: 'instalment_plan', entityId: planId, description: `Received PKR ${amount} (${method}) on ${p.plan_no} — receipt ${r.payment.receipt_no}`, shopIdOverride: p.shop_id })
    return { success: true, data: { receipt_no: r.payment.receipt_no, payment_id: r.payment.payment_id, completed: r.completed } }
  } catch (e) { return fail(e) }
}

/** Owner / admin: mark defaulted, cancel, or re-open a plan. */
export async function SetPlanStatus(planId: number, status: 'active' | 'defaulted' | 'cancelled', reason?: string): Promise<R<null>> {
  try {
    await assertInstalmentsEnabled()
    if (!(await sessionHasPermission('/dashboard/instalments/settings', 'admin'))) throw new Error('Only the shop owner/admin can change a plan status.')
    const scope = await getShopScope()
    const p = await prisma.tbl_instalment_plan.findFirst({ where: { plan_id: planId, ...scopeWhere(scope) } })
    if (!p) throw new Error('Plan not found.')
    if (p.status === 'completed') throw new Error('This plan is fully paid.')
    await prisma.tbl_instalment_plan.update({ where: { plan_id: planId }, data: { status, notes: reason ? `${p.notes ? p.notes + '\n' : ''}[${pkDay(new Date())}] ${status}: ${reason}` : p.notes } })
    await logActivity({ action: 'instalment.status', entityType: 'instalment_plan', entityId: planId, description: `${p.plan_no} → ${status}${reason ? `: ${reason}` : ''}`, shopIdOverride: p.shop_id })
    return { success: true, data: null }
  } catch (e) { return fail(e) }
}

/** Marks that a WhatsApp reminder was sent by hand (so the list shows "reminded today"). */
export async function LogManualReminder(instalmentId: number): Promise<R<null>> {
  try {
    await assertInstalmentsEnabled()
    const scope = await getShopScope()
    const i = await rawPrisma.tbl_instalment.findUnique({ where: { instalment_id: instalmentId }, select: { plan_id: true } })
    if (!i || !(await prisma.tbl_instalment_plan.findFirst({ where: { plan_id: i.plan_id, ...scopeWhere(scope) }, select: { plan_id: true } }))) throw new Error('Not found.')
    await rawPrisma.tbl_instalment.update({ where: { instalment_id: instalmentId }, data: { last_reminder_at: new Date() } })
    return { success: true, data: null }
  } catch (e) { return fail(e) }
}

/* ------------------------------------------------------------------ settings */

export async function FetchInstalmentSettings(): Promise<R<any>> {
  try {
    await assertInstalmentsEnabled()
    const s = await prisma.tbl_instalment_setting.findFirst()
    const url = decryptSecret(s?.sms_url_enc)
    return { success: true, data: {
      remind_days_before: s?.remind_days_before ?? 2, remind_on_due_day: s?.remind_on_due_day ?? true, overdue_every_days: s?.overdue_every_days ?? 3, overdue_max: s?.overdue_max ?? 5,
      email_enabled: s?.email_enabled ?? true, sms_enabled: s?.sms_enabled ?? false, sms_method: s?.sms_method ?? 'GET', sms_body: s?.sms_body ?? '',
      sms_url_hint: url ? url.replace(/([?&](?:key|apikey|api_key|token|password|pass|secret)=)[^&]*/gi, '$1••••') : '', has_sms_url: Boolean(url),
      message_due: s?.message_due || DEFAULT_DUE_MESSAGE, message_overdue: s?.message_overdue || DEFAULT_OVERDUE_MESSAGE,
      default_markup: num(s?.default_markup), default_late_fee: num(s?.default_late_fee), mask: maskSecret(url),
    } }
  } catch (e) { return fail(e) }
}

export async function SaveInstalmentSettings(b: any): Promise<R<null>> {
  try {
    await assertInstalmentsEnabled()
    if (!(await sessionHasPermission('/dashboard/instalments/settings', 'admin'))) throw new Error('Only the shop owner/admin can change these settings.')
    const int = (v: unknown, min: number, max: number) => Math.min(max, Math.max(min, Math.trunc(num(v))))
    const smsUrl = typeof b.sms_url === 'string' ? b.sms_url.trim() : ''
    if (smsUrl && !/^https:\/\/.+\{phone\}.*|^https:\/\/.+\{message\}.*/i.test(smsUrl)) throw new Error('The SMS address must start with https:// and contain {phone} and {message}.')
    if (smsUrl && !(smsUrl.includes('{phone}') && (smsUrl.includes('{message}') || (b.sms_method === 'POST' && String(b.sms_body || '').includes('{message}'))))) throw new Error('The SMS address must contain {phone} and {message} (or put {message} in the POST body).')
    const existing = await prisma.tbl_instalment_setting.findFirst()
    const data = {
      remind_days_before: int(b.remind_days_before, 0, 30), remind_on_due_day: Boolean(b.remind_on_due_day), overdue_every_days: int(b.overdue_every_days, 0, 60), overdue_max: int(b.overdue_max, 1, 30),
      email_enabled: Boolean(b.email_enabled), sms_enabled: Boolean(b.sms_enabled), sms_method: b.sms_method === 'POST' ? 'POST' : 'GET', sms_body: String(b.sms_body || '').slice(0, 2000) || null,
      sms_url_enc: smsUrl ? encryptSecret(smsUrl) : existing?.sms_url_enc ?? null,
      message_due: String(b.message_due || '').slice(0, 1000) || null, message_overdue: String(b.message_overdue || '').slice(0, 1000) || null,
      default_markup: Math.max(0, num(b.default_markup)), default_late_fee: Math.max(0, num(b.default_late_fee)),
    }
    if (data.sms_enabled && !data.sms_url_enc) throw new Error('Add the SMS gateway address before turning SMS on.')
    if (existing) await prisma.tbl_instalment_setting.update({ where: { setting_id: existing.setting_id }, data })
    else await prisma.tbl_instalment_setting.create({ data })
    return { success: true, data: null }
  } catch (e) { return fail(e) }
}

/** Sends a test SMS to the given number with the saved gateway. */
export async function TestSms(phone: string): Promise<R<null>> {
  try {
    await assertInstalmentsEnabled()
    if (!(await sessionHasPermission('/dashboard/instalments/settings', 'admin'))) throw new Error('Only the shop owner/admin can do this.')
    const s = await prisma.tbl_instalment_setting.findFirst()
    if (!s?.sms_url_enc) throw new Error('Save the SMS gateway address first.')
    const { sendSmsVia } = await import('@/lib/instalments/core')
    const ok = await sendSmsVia(s, phone, 'Test message from your shop (Invexa instalment reminders).')
    if (!ok) throw new Error('The SMS gateway did not accept the message. Check the address, API key and your SMS balance.')
    return { success: true, data: null }
  } catch (e) { return fail(e) }
}

export async function FetchSaleProducts() {
  await assertInstalmentsEnabled()
  const scope = await getShopScope()
  const FetchProduct = (await import('@/components/Product/actions/FetchProduct')).default
  const res: any[] = await FetchProduct(scope.shopId ?? undefined)
  return (res || []).map((p: any) => ({ product_id: p.product_id, product_code: p.product_code, product_name: p.product_name, price: num(p.prices?.[0]?.selling_price), stock: num(p.inventories?.[0]?.product_quantity), tax_rate: num(p.tax?.tax_rate), tax_type: p.tax?.tax_type ?? 1,
    warranty: warrantyLabel(p.warranty_type, p.warranty_months, p.warranty_unit) }))
}
