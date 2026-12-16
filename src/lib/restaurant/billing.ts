// Delivery paid on the doorstep: the rider (or dispatcher) marks it delivered → the order becomes a sale right away,
// so the money shows in Sales, the day's income and Profit & Loss — not only in the rider's "cash to hand in".
// Not a server action (no 'use server'): only called after the caller has checked who is allowed.
import { prisma } from '@/lib/prisma'
import { ticketBreakdown } from '@/lib/restaurant/maths'
import { useTicketIngredients } from '@/lib/restaurant/recipes'

const num = (v: unknown) => Number(v ?? 0)
export type DoorMethod = 'cash' | 'easypaisa' | 'card'

async function customerFor(shopId: number, name: string, phone: string, address: string): Promise<number> {
  const digits = phone.replace(/\D/g, '')
  if (digits.length >= 7) {
    const found = (await prisma.tbl_customer.findMany({ where: { phone: { contains: digits.slice(-7) } }, select: { customer_id: true, phone: true } }))
      .find(c => (c.phone || '').replace(/\D/g, '').slice(-10) === digits.slice(-10))
    if (found) return found.customer_id
    const code = ((await prisma.tbl_customer.findFirst({ orderBy: { customer_code: 'desc' }, select: { customer_code: true } }))?.customer_code ?? 1000) + 1
    return (await prisma.tbl_customer.create({ data: { customer_code: code, customer_name: (name || 'Customer').slice(0, 100), email: 'null', phone, address: address || 'null', discount: '0', shop_id: shopId } })).customer_id
  }
  const walkin = await prisma.tbl_customer.findFirst({ where: { customer_name: 'walkin' }, select: { customer_id: true } })
    ?? await prisma.tbl_customer.findFirst({ orderBy: { customer_id: 'asc' }, select: { customer_id: true } })
  if (!walkin) throw new Error('No walk-in customer found. Add a customer named "walkin" in Customers.')
  return walkin.customer_id
}

/**
 * Bill an open delivery order that was paid on the door. Returns the new order id, or null when it was already billed.
 * `collected` = what the customer actually paid (a short payment leaves the rest as the customer's due).
 */
export async function billDeliveryOnDoor(ticket_id: number, method: DoorMethod, collected: number, actor: string): Promise<number | null> {
  const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, include: { items: true } })
  if (!t || t.order_type !== 'delivery') throw new Error('Delivery order not found')
  if (t.status !== 'open') return t.order_id ?? null
  const live = t.items.filter(i => !i.void && num(i.qty) > 0)
  if (!live.length) throw new Error('This order has no items.')
  const b = ticketBreakdown(live.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: false })), num(t.delivery_charge), num(t.service_pct))
  const customerId = await customerFor(t.shop_id, t.customer_name, t.customer_phone, t.delivery_address)
  const claimed = await prisma.tbl_rest_ticket.updateMany({ where: { ticket_id, status: 'open' }, data: { status: 'billing' } })
  if (!claimed.count) return null
  const notUsed = live.filter(i => !i.stock_used)
  try {
    if (notUsed.length) {
      await useTicketIngredients(t.shop_id, notUsed.map(i => ({ product_id: i.product_id, qty: num(i.qty) })), -1)
      await prisma.tbl_rest_ticket_item.updateMany({ where: { item_id: { in: notUsed.map(i => i.item_id) } }, data: { stock_used: true } })
    }
    const { AddOrder } = await import('@/components/OrderProcess/actions/AddOrder')
    const res: any = await AddOrder({
      sales_person: actor, customer_id: customerId, sale_ref: `R${t.ticket_no}`,
      payment_method: method, paid_amount: Math.max(0, Math.min(num(collected), b.total)), discount: 0,
      cart: Array.from(live.reduce((m, i) => { const k = `${i.product_id}@${num(i.price)}`; const e = m.get(k); if (e) e.qty += num(i.qty); else m.set(k, { product_id: i.product_id, qty: num(i.qty), price: num(i.price) }); return m }, new Map<string, { product_id: number; qty: number; price: number }>()).values()),
      extra_charge: b.service + b.delivery,
      extra_label: [b.service > 0 ? `Service charge ${num(t.service_pct)}% ${b.service.toFixed(2)}` : '', b.delivery > 0 ? 'Delivery charge' : ''].filter(Boolean).join(' + ') || 'Extra charge',
      note: ['Delivery', t.customer_name, t.customer_phone, t.delivery_address, `paid on delivery (${method === 'easypaisa' ? 'JazzCash / Easypaisa / bank' : method})`].filter(Boolean).join(' · ').slice(0, 250),
      rest_ticket_id: ticket_id,
    })
    if (!res?.success) throw new Error(res?.message || 'Could not save the sale')
    await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { status: 'billed', order_id: res.order.order_id } })
    return res.order.order_id as number
  } catch (e) {
    if (notUsed.length) {
      await useTicketIngredients(t.shop_id, notUsed.map(i => ({ product_id: i.product_id, qty: num(i.qty) })), 1).catch(() => {})
      await prisma.tbl_rest_ticket_item.updateMany({ where: { item_id: { in: notUsed.map(i => i.item_id) } }, data: { stock_used: false } }).catch(() => {})
    }
    await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { status: 'open' } })
    throw e
  }
}
