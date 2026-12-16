'use server'
// Purchases & Suppliers for restaurants and bakeries: purchase invoices (many items, supplier bill no., discount,
// paid now / balance due), supplier list with what is owed, payments to suppliers, supplier statement.
import { guardDelete, logDelete } from '@/lib/secureDelete'
import { prisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { restCtx, fail, num, type R } from '@/lib/restaurant/ctx'
import { asBase, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { createPurchaseInvoice, paySupplier as pay, deletePurchaseInvoice, type InvoiceLine } from '@/lib/restaurant/purchases'

// buying and paying suppliers is its own permission (Staff → Restaurant / Bakery → Purchases & Suppliers)
const PERMS = ['/dashboard/restaurant/purchases', '/dashboard/bakery/purchases', '/dashboard/manage-purchase/purchase/new-purchase']
const pctx = () => restCtx(PERMS, 'kitchen')
const r2 = (n: number) => Math.round(n * 100) / 100
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s)
const dayStart = (d: string) => new Date(`${d}T00:00:00+05:00`)
const dayEnd = (d: string) => new Date(`${d}T23:59:59+05:00`)
const isRaw = (c?: string | null) => /^raw\s*materials?$/i.test(c || '')
const qtyText = (q: number, b: BaseUnit) => (b === 'pcs' ? `${r2(q)} pcs` : q >= 1000 ? `${r2(q / 1000)} ${b === 'g' ? 'kg' : 'litre'}` : `${r2(q)} ${b}`)

export type InvoiceRow = { id: number; number: string; bill_no: string; date: string; supplier_id: number; supplier: string; items: string; lines: number; total: number; paid: number; due: number; status: 'paid' | 'partly' | 'unpaid'; due_date: string | null; overdue: boolean }
export type SupplierRow = { id: number; name: string; company: string; phone: string; address: string; bills: number; total: number; paid: number; due: number; last: string | null }
export type StockPick = { id: number; name: string; base: BaseUnit; kind: 'ingredient' | 'ready'; cost: number; stock: number }
export type PurchasingData = { invoices: InvoiceRow[]; period: { total: number; paid: number; due: number; count: number }; owedAll: number; suppliers: SupplierRow[]; items: StockPick[]; trackStock: boolean }

const status = (total: number, paid: number): InvoiceRow['status'] => (paid >= total - 0.005 ? 'paid' : paid > 0 ? 'partly' : 'unpaid')

export async function getPurchasing(from: string, to: string, supplierId?: number | null): Promise<R<PurchasingData>> {
  try {
    const { shopId } = await pctx()
    if (!isDay(from) || !isDay(to)) throw new Error('Pick the dates.')
    const ps = await prisma.tbl_purchase.findMany({
      where: { shop_id: shopId, datetime: { gte: dayStart(from), lte: dayEnd(to) }, ...(supplierId ? { supplier_id: supplierId } : {}) },
      orderBy: { purchase_id: 'desc' }, take: 500,
      select: { purchase_id: true, purchase_order_number: true, purchase_ref: true, supplier_id: true, supplier_name: true, grand_total: true, amount_paid: true, datetime: true, due_date: true, details: { select: { product_id: true, product_name: true, qty: true } } },
    })
    const units = new Map((await prisma.tbl_product.findMany({ where: { product_id: { in: Array.from(new Set(ps.flatMap(p => p.details.map(d => d.product_id)))) } }, select: { product_id: true, measurement_units: true } })).map(p => [p.product_id, asBase(p.measurement_units)]))
    const today = new Date(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date()))
    const invoices: InvoiceRow[] = ps.map(p => {
      const total = num(p.grand_total), paid = num(p.amount_paid)
      return {
        id: p.purchase_id, number: p.purchase_order_number, bill_no: p.purchase_ref || '', date: p.datetime.toISOString(), supplier_id: p.supplier_id, supplier: p.supplier_name,
        items: p.details.map(d => `${d.product_name} ${qtyText(num(d.qty), units.get(d.product_id) || 'pcs')}`).join(', '), lines: p.details.length,
        total, paid, due: r2(total - paid), status: status(total, paid), due_date: p.due_date ? p.due_date.toISOString().slice(0, 10) : null, overdue: Boolean(p.due_date && p.due_date < today && paid < total - 0.005),
      }
    })
    // suppliers with all-time totals and what is owed
    const sups = await prisma.tbl_supplier.findMany({ where: { OR: [{ shop_id: shopId }, { shop_id: null }], warehouse_only: false }, select: { supplier_id: true, supplier_name: true, company_name: true, phone: true, address: true }, orderBy: { supplier_name: 'asc' } })
    const agg = await prisma.tbl_purchase.groupBy({ by: ['supplier_id'], where: { shop_id: shopId }, _sum: { grand_total: true, amount_paid: true }, _count: { _all: true }, _max: { datetime: true } })
    const am = new Map(agg.map(a => [a.supplier_id, a]))
    const suppliers: SupplierRow[] = sups.map(s => {
      const a = am.get(s.supplier_id); const total = num(a?._sum.grand_total), paid = num(a?._sum.amount_paid)
      return { id: s.supplier_id, name: s.supplier_name, company: s.company_name !== s.supplier_name ? s.company_name : '', phone: s.phone, address: s.address, bills: a?._count._all || 0, total: r2(total), paid: r2(paid), due: r2(total - paid), last: a?._max.datetime ? a._max.datetime.toISOString() : null }
    })
    // items you can buy: ingredients and ready-made items (not dishes made from a recipe)
    const recs = await prisma.tbl_recipe.findMany({ select: { dish_id: true, ingredient_id: true } })
    const dishes = new Set(recs.map(r => r.dish_id)), usedIn = new Set(recs.map(r => r.ingredient_id))
    const prods = await prisma.tbl_product.findMany({ where: { status: 1 }, select: { product_id: true, product_name: true, measurement_units: true, made_here: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { buying_price: true, selling_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } }, orderBy: { product_name: 'asc' } })
    const items: StockPick[] = []
    for (const p of prods) {
      const raw = isRaw(p.category?.category_name), sells = num(p.prices[0]?.selling_price) > 0
      const kind = raw || (!sells && usedIn.has(p.product_id)) || !sells ? 'ingredient' : !dishes.has(p.product_id) && !p.made_here ? 'ready' : null
      if (kind) items.push({ id: p.product_id, name: p.product_name, base: asBase(p.measurement_units), kind, cost: num(p.prices[0]?.buying_price), stock: num(p.inventories[0]?.product_quantity) })
    }
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    return { success: true, data: {
      invoices, period: { total: r2(invoices.reduce((t, i) => t + i.total, 0)), paid: r2(invoices.reduce((t, i) => t + i.paid, 0)), due: r2(invoices.reduce((t, i) => t + i.due, 0)), count: invoices.length },
      owedAll: r2(suppliers.reduce((t, s) => t + Math.max(0, s.due), 0)), suppliers, items, trackStock: shop?.ingredient_stock !== false,
    } }
  } catch (e) { return fail(e) }
}

export type InvoiceDetail = {
  id: number; number: string; bill_no: string; date: string; due_date: string | null; supplier_id: number; supplier: string; supplier_phone: string; supplier_address: string; by: string; note: string
  lines: { name: string; qty: string; rate: string; amount: number }[]; subtotal: number; discount: number; total: number; paid: number; due: number; status: InvoiceRow['status']
  payments: { date: string; amount: number; method: string; note: string }[]
}

export async function getPurchaseInvoice(id: number): Promise<R<InvoiceDetail>> {
  try {
    const { shopId } = await pctx()
    const p = await prisma.tbl_purchase.findFirst({ where: { purchase_id: id, shop_id: shopId }, select: { purchase_id: true, purchase_order_number: true, purchase_ref: true, datetime: true, due_date: true, supplier_id: true, supplier_name: true, purchase_by: true, note: true, discount: true, grand_total: true, amount_paid: true, supplier: { select: { phone: true, address: true } }, details: { select: { product_id: true, product_name: true, qty: true, sub_total: true } } } })
    if (!p) throw new Error('Purchase not found.')
    const units = new Map((await prisma.tbl_product.findMany({ where: { product_id: { in: p.details.map(d => d.product_id) } }, select: { product_id: true, measurement_units: true } })).map(x => [x.product_id, asBase(x.measurement_units)]))
    const lines = p.details.map(d => {
      const b = units.get(d.product_id) || 'pcs', q = num(d.qty), amt = num(d.sub_total)
      const big = b === 'pcs' ? 1 : 1000, bigU = b === 'pcs' ? 'pc' : b === 'g' ? 'kg' : 'litre'
      return { name: d.product_name, qty: qtyText(q, b), rate: q > 0 ? `Rs ${r2((amt / q) * big).toLocaleString()} / ${bigU}` : '—', amount: amt }
    })
    const pays = await prisma.tbl_supplier_payment.findMany({ where: { shop_id: shopId, purchase_id: id }, orderBy: { payment_id: 'asc' }, select: { paid_on: true, amount: true, method: true, note: true } })
    const total = num(p.grand_total), paid = num(p.amount_paid), discount = num(p.discount)
    return { success: true, data: {
      id: p.purchase_id, number: p.purchase_order_number, bill_no: p.purchase_ref || '', date: p.datetime.toISOString(), due_date: p.due_date ? p.due_date.toISOString().slice(0, 10) : null, supplier_id: p.supplier_id, supplier: p.supplier_name,
      supplier_phone: p.supplier?.phone || '', supplier_address: p.supplier?.address || '', by: p.purchase_by, note: p.note || '',
      lines, subtotal: r2(total + discount), discount, total, paid, due: r2(total - paid), status: status(total, paid),
      payments: pays.map(x => ({ date: x.paid_on.toISOString().slice(0, 10), amount: num(x.amount), method: x.method, note: x.note || '' })),
    } }
  } catch (e) { return fail(e) }
}

export type InvoiceForm = { supplier_id: number | null; new_supplier?: string; bill_no: string; date: string; due_date?: string; discount: number; paid: number; method: string; note?: string; lines: InvoiceLine[] }

export async function savePurchaseInvoice(d: InvoiceForm): Promise<R<{ id: number; number: string; due: number }>> {
  try {
    const { shopId, name: who } = await pctx()
    if (!isDay(d.date)) throw new Error('Pick the purchase date.')
    if (d.due_date && !isDay(d.due_date)) throw new Error('Check the due date.')
    if (!d.supplier_id && !(d.new_supplier || '').trim()) throw new Error('Choose the supplier (or add a new one).')
    const r = await createPurchaseInvoice(shopId, who, {
      supplier_id: d.supplier_id, supplier: d.new_supplier, bill_no: d.bill_no, date: new Date(`${d.date}T12:00:00+05:00`), due_date: d.due_date ? new Date(d.due_date) : null,
      discount: d.discount, paid: d.paid, method: d.method, note: d.note, lines: d.lines,
    })
    await logActivity({ action: 'purchase_added', entityType: 'purchase', entityId: r.purchase_id, description: `Purchase ${r.number}${d.bill_no ? ` (bill ${d.bill_no})` : ''}: Rs ${r.total}, due Rs ${r.due} — ${who}` }).catch(() => {})
    return { success: true, data: { id: r.purchase_id, number: r.number, due: r.due } }
  } catch (e) { return fail(e) }
}

export async function removePurchaseInvoice(id: number, reason?: string): Promise<R<true>> {
  try {
    const { shopId } = await pctx()
    const g = await guardDelete('action:delete-purchase', reason)
    const r = await deletePurchaseInvoice(shopId, id)
    await logDelete(g, 'purchase', id, `purchase invoice ${r.number} — Rs ${r.total.toLocaleString()} from ${r.supplier} (stock taken back out, its payments removed)`, shopId)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

export async function saveSupplier(d: { id?: number; name: string; company?: string; phone?: string; address?: string }): Promise<R<number>> {
  try {
    const { shopId, name: who } = await pctx()
    const name = (d.name || '').trim().slice(0, 100)
    if (name.length < 2) throw new Error('Enter the supplier name.')
    const dupe = await prisma.tbl_supplier.findFirst({ where: { supplier_name: name, OR: [{ shop_id: shopId }, { shop_id: null }], ...(d.id ? { NOT: { supplier_id: d.id } } : {}) }, select: { supplier_id: true } })
    if (dupe) throw new Error('A supplier with this name already exists.')
    const data = { supplier_name: name, company_name: (d.company || '').trim().slice(0, 100) || name, phone: (d.phone || '').trim().slice(0, 100), address: (d.address || '').trim().slice(0, 500) }
    let id = d.id || 0
    if (id) {
      const s = await prisma.tbl_supplier.findFirst({ where: { supplier_id: id, OR: [{ shop_id: shopId }, { shop_id: null }] }, select: { supplier_id: true } })
      if (!s) throw new Error('Supplier not found.')
      await prisma.tbl_supplier.update({ where: { supplier_id: id }, data })
      await prisma.tbl_purchase.updateMany({ where: { supplier_id: id, shop_id: shopId }, data: { supplier_name: name } })
    } else id = (await prisma.tbl_supplier.create({ data: { ...data, shop_id: shopId, email: '' } as any })).supplier_id
    await logActivity({ action: d.id ? 'supplier_updated' : 'supplier_added', entityType: 'supplier', entityId: id, description: `${name} — ${who}` }).catch(() => {})
    return { success: true, data: id }
  } catch (e) { return fail(e) }
}

export async function paySupplier(d: { supplier_id: number; amount: number; method: string; date: string; note?: string; purchase_id?: number | null }): Promise<R<true>> {
  try {
    const { shopId, name: who } = await pctx()
    if (!isDay(d.date)) throw new Error('Pick the date.')
    await pay(shopId, who, { supplier_id: d.supplier_id, amount: d.amount, method: d.method, date: new Date(d.date), note: d.note, purchase_id: d.purchase_id })
    await logActivity({ action: 'supplier_paid', entityType: 'supplier', entityId: d.supplier_id, description: `Paid Rs ${d.amount} (${d.method}) — ${who}` }).catch(() => {})
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

export type StatementLine = { date: string; what: string; ref: string; bill: number; paid: number; balance: number }
/** Supplier statement: every bill and payment with the running balance owed. */
export async function supplierStatement(supplierId: number): Promise<R<{ supplier: string; phone: string; lines: StatementLine[]; owed: number }>> {
  try {
    const { shopId } = await pctx()
    const s = await prisma.tbl_supplier.findFirst({ where: { supplier_id: supplierId, OR: [{ shop_id: shopId }, { shop_id: null }] }, select: { supplier_name: true, phone: true } })
    if (!s) throw new Error('Supplier not found.')
    const bills = await prisma.tbl_purchase.findMany({ where: { shop_id: shopId, supplier_id: supplierId }, orderBy: { datetime: 'asc' }, select: { purchase_id: true, purchase_order_number: true, purchase_ref: true, datetime: true, grand_total: true, amount_paid: true } })
    const pays = await prisma.tbl_supplier_payment.findMany({ where: { shop_id: shopId, supplier_id: supplierId }, select: { paid_on: true, amount: true, method: true, purchase_id: true, created_at: true, note: true } })
    const ev: { t: number; line: Omit<StatementLine, 'balance'> }[] = []
    for (const b of bills) ev.push({ t: b.datetime.getTime(), line: { date: b.datetime.toISOString().slice(0, 10), what: 'Purchase', ref: `${b.purchase_order_number}${b.purchase_ref ? ` · bill ${b.purchase_ref}` : ''}`, bill: num(b.grand_total), paid: 0 } })
    for (const p of pays) ev.push({ t: p.created_at.getTime() + 1, line: { date: p.paid_on.toISOString().slice(0, 10), what: `Payment (${p.method === 'wallet' ? 'JazzCash / Easypaisa' : p.method})`, ref: p.note || '', bill: 0, paid: num(p.amount) } })
    // purchases saved before supplier payments were recorded count as paid when bought
    let legacy = r2(bills.reduce((t, b) => t + num(b.amount_paid), 0) - pays.reduce((t, p) => t + num(p.amount), 0))
    const linked = new Set(pays.map(p => p.purchase_id).filter(Boolean))
    for (const b of bills) {
      if (legacy <= 0) break
      if (linked.has(b.purchase_id)) continue
      const put = Math.min(legacy, num(b.amount_paid)); if (put <= 0) continue
      ev.push({ t: b.datetime.getTime() + 2, line: { date: b.datetime.toISOString().slice(0, 10), what: 'Paid when bought', ref: b.purchase_order_number, bill: 0, paid: put } }); legacy = r2(legacy - put)
    }
    ev.sort((a, b) => a.t - b.t)
    let bal = 0
    const lines = ev.map(e => { bal = r2(bal + e.line.bill - e.line.paid); return { ...e.line, balance: bal } })
    return { success: true, data: { supplier: s.supplier_name, phone: s.phone, lines, owed: bal } }
  } catch (e) { return fail(e) }
}
