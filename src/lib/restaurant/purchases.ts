// Purchasing for kitchens and bakeries — the standard way:
//   Supplier → Purchase invoice (their bill no., date, many items, discount, paid now, balance due)
//   → stock goes up and each item's buying price becomes the weighted average
//   → what is still owed shows per supplier; "Pay supplier" settles the oldest bills first.
// Purchases are the same records the shop Purchases module and reports use (tbl_purchase / tbl_purchase_product).
import { prisma } from '@/lib/prisma'
import { nextPurchaseNumber } from '@/lib/documentNumbers'
import { averageCost } from '@/lib/restaurant/kitchenUnits'

const MARKET = 'Market (cash purchase)'
const r2 = (n: number) => Math.round(n * 100) / 100
const num = (v: unknown) => Number(v ?? 0) || 0
export const PAY_METHODS = ['cash', 'wallet', 'bank', 'card', 'cheque'] as const
const cleanMethod = (m?: string) => (PAY_METHODS as readonly string[]).includes(m || '') ? m! : 'cash'
const isRaw = (c?: string | null) => /^raw\s*materials?$/i.test(c || '')

/** Supplier by id, or by name for this shop ("Market (cash purchase)" when none is given). Created on first use. */
export async function supplierFor(shopId: number, name?: string | null, id?: number | null): Promise<{ supplier_id: number; supplier_name: string }> {
  if (id) {
    const s = await prisma.tbl_supplier.findFirst({ where: { supplier_id: id, OR: [{ shop_id: shopId }, { shop_id: null }] }, select: { supplier_id: true, supplier_name: true } })
    if (!s) throw new Error('Supplier not found.')
    return s
  }
  const n = (name || '').trim().slice(0, 100) || MARKET
  const found = await prisma.tbl_supplier.findFirst({ where: { supplier_name: n, OR: [{ shop_id: shopId }, { shop_id: null }] }, select: { supplier_id: true, supplier_name: true } })
  if (found) return found
  return prisma.tbl_supplier.create({ data: { shop_id: shopId, company_name: n, supplier_name: n, email: '', phone: '', address: '' } as any, select: { supplier_id: true, supplier_name: true } })
}

/** qty is in the item's own unit (grams / ml / pieces); amount = what the line costs before the invoice discount. */
export type InvoiceLine = { product_id: number; qty: number; amount: number }
export type InvoiceInput = {
  supplier_id?: number | null
  supplier?: string | null
  bill_no?: string
  date?: Date
  due_date?: Date | null
  discount?: number
  paid: number
  method?: string
  note?: string
  lines: InvoiceLine[]
}

/** Saves a purchase invoice: header, lines, stock in, average cost, and the payment made now (if any). */
export async function createPurchaseInvoice(shopId: number, who: string, d: InvoiceInput): Promise<{ purchase_id: number; number: string; total: number; due: number }> {
  const lines = d.lines.filter(l => num(l.qty) > 0 && num(l.amount) >= 0)
  if (!lines.length) throw new Error('Add at least one item with its quantity.')
  if (new Set(lines.map(l => l.product_id)).size !== lines.length) throw new Error('An item is on the invoice twice — put it once with the total quantity.')
  const sup = await supplierFor(shopId, d.supplier, d.supplier_id)
  const subtotal = r2(lines.reduce((s, l) => s + num(l.amount), 0))
  const discount = Math.min(subtotal, Math.max(0, r2(num(d.discount))))
  const total = r2(subtotal - discount)
  const paid = Math.min(total, Math.max(0, r2(num(d.paid))))
  if (num(d.paid) > total + 0.001) throw new Error('Paid is more than the invoice total.')
  const method = paid > 0 ? cleanMethod(d.method) : 'credit'
  const when = d.date || new Date()
  const number = await nextPurchaseNumber(shopId)
  await prisma.$executeRaw`
    INSERT INTO tbl_purchase (shop_id, purchase_order_number, supplier_id, supplier_name, grand_total, purchase_ref, payment_method, payment_ref, purchase_by, datetime, discount, amount_paid, due_date, note)
    VALUES (${shopId}, ${number}, ${sup.supplier_id}, ${sup.supplier_name}, ${total}, ${(d.bill_no || '').trim().slice(0, 120)}, ${method}, '', ${who.slice(0, 100)}, ${when}, ${discount}, ${paid}, ${d.due_date || null}, ${(d.note || '').trim().slice(0, 1000) || null})`
  const head = await prisma.tbl_purchase.findFirst({ where: { shop_id: shopId, purchase_order_number: number }, orderBy: { purchase_id: 'desc' }, select: { purchase_id: true } })
  if (!head) throw new Error('Could not save the purchase.')

  const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
  const products = await prisma.tbl_product.findMany({
    where: { product_id: { in: lines.map(l => l.product_id) } },
    select: { product_id: true, product_code: true, product_name: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { product_price_id: true, buying_price: true, selling_price: true } }, inventories: { where: { shop_id: shopId }, select: { inventory_id: true, product_quantity: true } } },
  })
  const pm = new Map(products.map(p => [p.product_id, p]))
  if (pm.size !== lines.length) throw new Error('An item on the invoice was not found — reload the page.')
  const share = subtotal > 0 ? total / subtotal : 1 // the discount is spread over the lines, so buying prices are what you really paid
  for (const l of lines) {
    const p = pm.get(l.product_id)!
    const qty = r2(num(l.qty)), net = num(l.amount) * share
    await prisma.tbl_purchase_product.create({ data: { purchase_id: head.purchase_id, product_id: p.product_id, product_code: p.product_code, product_name: p.product_name, qty, unit_price: Math.round((net / qty) * 10000) / 10000, sub_total: r2(num(l.amount)) } })
    const readyMade = num(p.prices[0]?.selling_price) > 0 && !isRaw(p.category?.category_name)
    const oldQty = num(p.inventories[0]?.product_quantity), oldCost = num(p.prices[0]?.buying_price)
    if (readyMade || shop?.ingredient_stock !== false) {
      if (p.inventories[0]) await prisma.tbl_inventory.update({ where: { inventory_id: p.inventories[0].inventory_id }, data: { product_quantity: { increment: qty } } })
      else await prisma.tbl_inventory.create({ data: { product_id: p.product_id, shop_id: shopId, product_quantity: qty, notify_quantity: 0 } })
    }
    const newCost = net > 0 ? averageCost(oldQty, oldCost, qty, net) : oldCost
    if (p.prices[0]) await prisma.tbl_product_price.update({ where: { product_price_id: p.prices[0].product_price_id }, data: { buying_price: newCost } })
    else await prisma.tbl_product_price.create({ data: { product_id: p.product_id, shop_id: shopId, buying_price: newCost, selling_price: 0 } })
  }
  if (paid > 0) await prisma.tbl_supplier_payment.create({ data: { shop_id: shopId, supplier_id: sup.supplier_id, purchase_id: head.purchase_id, amount: paid, method, note: 'Paid with the purchase', paid_on: new Date(when.toISOString().slice(0, 10)), created_by: who.slice(0, 100) } })
  return { purchase_id: head.purchase_id, number, total, due: r2(total - paid) }
}

/** Pay a supplier. With a bill chosen it is settled first; the rest settles the oldest unpaid bills. */
export async function paySupplier(shopId: number, who: string, d: { supplier_id: number; amount: number; method?: string; date?: Date; note?: string; purchase_id?: number | null }): Promise<{ settled: number }> {
  const amount = r2(num(d.amount))
  if (!(amount > 0)) throw new Error('Enter the amount paid.')
  const sup = await supplierFor(shopId, null, d.supplier_id)
  const open = await prisma.tbl_purchase.findMany({ where: { shop_id: shopId, supplier_id: sup.supplier_id }, orderBy: { purchase_id: 'asc' }, select: { purchase_id: true, grand_total: true, amount_paid: true } })
  const owed = r2(open.reduce((t, p) => t + Math.max(0, num(p.grand_total) - num(p.amount_paid)), 0))
  if (amount > owed + 0.001) throw new Error(owed > 0 ? `You owe this supplier Rs ${owed.toLocaleString()} — the payment is more than that.` : 'Nothing is owed to this supplier.')
  const order = d.purchase_id ? [...open.filter(p => p.purchase_id === d.purchase_id), ...open.filter(p => p.purchase_id !== d.purchase_id)] : open
  const when = d.date || new Date()
  const paidOn = new Date(when.toISOString().slice(0, 10))
  const note = (d.note || '').trim().slice(0, 300)
  // one payment row per bill it settles, so each invoice shows its own payments
  let left = amount
  for (const p of order) {
    if (left <= 0) break
    const due = r2(num(p.grand_total) - num(p.amount_paid))
    if (due <= 0) continue
    const put = r2(Math.min(due, left))
    await prisma.tbl_purchase.update({ where: { purchase_id: p.purchase_id }, data: { amount_paid: { increment: put } } })
    await prisma.tbl_supplier_payment.create({ data: { shop_id: shopId, supplier_id: sup.supplier_id, purchase_id: p.purchase_id, amount: put, method: cleanMethod(d.method), note: (put < amount ? `${note ? note + ' · ' : ''}part of Rs ${amount.toLocaleString()} payment` : note) || null, paid_on: paidOn, created_by: who.slice(0, 100) } })
    left = r2(left - put)
  }
  return { settled: amount }
}

/** Delete a purchase entered by mistake: its stock comes back out and its payments are removed. */
export async function deletePurchaseInvoice(shopId: number, purchaseId: number): Promise<{ number: string; total: number; supplier: string }> {
  const p = await prisma.tbl_purchase.findFirst({ where: { purchase_id: purchaseId, shop_id: shopId }, select: { purchase_order_number: true, grand_total: true, supplier_name: true, details: { select: { product_id: true, qty: true } } } })
  if (!p) throw new Error('Purchase not found.')
  const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
  const prods = await prisma.tbl_product.findMany({ where: { product_id: { in: p.details.map(x => x.product_id) } }, select: { product_id: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { selling_price: true } } } })
  for (const l of p.details) {
    const pr = prods.find(x => x.product_id === l.product_id)
    const readyMade = num(pr?.prices[0]?.selling_price) > 0 && !isRaw(pr?.category?.category_name)
    if (readyMade || shop?.ingredient_stock !== false) await prisma.tbl_inventory.updateMany({ where: { product_id: l.product_id, shop_id: shopId }, data: { product_quantity: { decrement: num(l.qty) } } })
  }
  await prisma.tbl_supplier_payment.deleteMany({ where: { purchase_id: purchaseId, shop_id: shopId } })
  await prisma.tbl_purchase_batch.deleteMany({ where: { purchase_id: purchaseId } }).catch(() => {})
  await prisma.tbl_purchase_product.deleteMany({ where: { purchase_id: purchaseId } })
  await prisma.tbl_purchase.delete({ where: { purchase_id: purchaseId } })
  return { number: p.purchase_order_number, total: num(p.grand_total), supplier: p.supplier_name || '' }
}

/** Kept for older callers: one item bought → a one-line, fully paid purchase invoice. */
export async function recordPurchase(shopId: number, who: string, d: { supplier?: string | null; method?: string; ref?: string; date?: Date; lines: { product_id: number; qty: number; paid: number }[] }): Promise<{ purchase_id: number; number: string; total: number }> {
  const total = d.lines.reduce((s, l) => s + Math.max(0, l.paid), 0)
  const r = await createPurchaseInvoice(shopId, who, { supplier: d.supplier, method: d.method === 'credit' ? 'cash' : d.method, bill_no: d.ref, date: d.date, paid: d.method === 'credit' ? 0 : total, lines: d.lines.map(l => ({ product_id: l.product_id, qty: l.qty, amount: l.paid })) })
  return { purchase_id: r.purchase_id, number: r.number, total: r.total }
}
