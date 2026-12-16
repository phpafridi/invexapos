'use server'
// Kitchen Display (KDS), Delivery Dispatch and the Rider App's server side.

import { billDeliveryOnDoor } from '@/lib/restaurant/billing'
import { parsePayAccounts, type PayAccount } from '@/lib/payAccounts'
import { prisma, rawPrisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { ticketTotal } from '@/lib/restaurant/maths'
import { restCtx, whatsappUrl, todayStartPk, fail, num, type R } from '@/lib/restaurant/ctx'
import { deliveryStage, minutesSince, allDay, changeDue, type DeliveryStage } from '@/lib/restaurant/kitchen'
import { notifyShop, notifyTicket } from '@/lib/realtime/notify'
import { useReadyKotIngredients } from '@/lib/restaurant/recipes'

const KITCHEN = ['/dashboard/restaurant/kitchen', '/dashboard/restaurant']
const DISPATCH = ['/dashboard/restaurant/delivery', '/dashboard/restaurant']
const RIDER = '/dashboard/restaurant/rider'
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null)
const r2 = (n: number) => Math.round(n * 100) / 100

async function settingsFor(shopId: number) {
  const s = await prisma.tbl_rest_setting.findUnique({ where: { shop_id: shopId } })
  return { warn: s?.kds_warn_min ?? 10, late: s?.kds_late_min ?? 20, deliveryLate: s?.delivery_late_min ?? 45 }
}

/* ═════════════════════════════ Kitchen Display ═════════════════════════════ */

export type KdsItem = { item_id: number; name: string; qty: number; note: string; void: boolean; done: boolean; category: string }
export type KdsKot = {
  kot_id: number; kot_no: number; ticket_id: number; ticket_no: number; order_type: string; table: string | null; waiter: string; customer_name: string
  created_at: string; started_at: string | null; ready_at: string | null; addon: boolean; cancelled: boolean; paid: boolean; delivery_status: string; note: string; items: KdsItem[]
}
export type Kds = { now: string; warn: number; late: number; stations: string[]; kots: KdsKot[]; allDay: { name: string; qty: number }[]; doneToday: number; avgMins: number }

/** Everything the kitchen still has to cook, is cooking, or has ready and not yet served / handed over. */
export async function getKds(): Promise<R<Kds>> {
  try {
    const { shopId } = await restCtx(KITCHEN)
    const since = new Date(Date.now() - 12 * 3600_000)
    const kots = await prisma.tbl_rest_kot.findMany({
      where: { served_at: null, created_at: { gte: since }, ticket: { shop_id: shopId, OR: [{ status: { in: ['open', 'billing', 'billed'] } }, { status: 'cancelled', updated_at: { gte: new Date(Date.now() - 30 * 60_000) } }] } },
      include: { ticket: { select: { ticket_no: true, order_type: true, table_id: true, waiter: true, customer_name: true, status: true, delivery_status: true, note: true, created_at: true } } },
      orderBy: { created_at: 'asc' },
    })
    // a cancelled order only matters to the kitchen if it was not cooked yet
    const live = kots.filter(k => k.ticket.status !== 'cancelled' || !k.ready_at)
    const items = live.length ? await prisma.tbl_rest_ticket_item.findMany({ where: { kot_id: { in: live.map(k => k.kot_id) } }, orderBy: { item_id: 'asc' } }) : []
    const products = items.length ? await prisma.tbl_product.findMany({ where: { product_id: { in: Array.from(new Set(items.map(i => i.product_id))) } }, select: { product_id: true, category: { select: { category_name: true } } } }) : []
    const catOf = new Map(products.map(p => [p.product_id, p.category?.category_name || 'Other']))
    const tables = new Map((await prisma.tbl_rest_table.findMany({ where: { shop_id: shopId }, select: { table_id: true, name: true } })).map(t => [t.table_id, t.name]))
    const firstKot = new Map<number, number>()
    if (live.length) for (const f of await prisma.tbl_rest_kot.groupBy({ by: ['ticket_id'], where: { ticket_id: { in: Array.from(new Set(live.map(k => k.ticket_id))) } }, _min: { kot_id: true } })) firstKot.set(f.ticket_id, f._min.kot_id!)
    const out: KdsKot[] = live.map(k => ({
      kot_id: k.kot_id, kot_no: k.kot_no, ticket_id: k.ticket_id, ticket_no: k.ticket.ticket_no, order_type: k.ticket.order_type,
      table: k.ticket.table_id ? tables.get(k.ticket.table_id) ?? null : null, waiter: k.created_by || k.ticket.waiter, customer_name: k.ticket.customer_name,
      created_at: k.created_at.toISOString(), started_at: iso(k.started_at), ready_at: iso(k.ready_at),
      addon: firstKot.get(k.ticket_id) !== k.kot_id, cancelled: k.ticket.status === 'cancelled', paid: k.ticket.status === 'billed', delivery_status: k.ticket.delivery_status,
      note: k.ticket.status === 'cancelled' ? k.ticket.note : '',
      items: items.filter(i => i.kot_id === k.kot_id).map(i => ({ item_id: i.item_id, name: i.product_name, qty: num(i.qty), note: i.note, void: i.void, done: Boolean(i.done_at), category: catOf.get(i.product_id) || 'Other' })),
    })).filter(k => k.items.length > 0)
    // today's speed: tickets marked ready today, average minutes from sent to ready
    const today = await prisma.tbl_rest_kot.findMany({ where: { ready_at: { gte: todayStartPk() }, ticket: { shop_id: shopId } }, select: { created_at: true, ready_at: true } })
    const avg = today.length ? Math.round(today.reduce((s, k) => s + (k.ready_at!.getTime() - k.created_at.getTime()) / 60000, 0) / today.length) : 0
    const st = await settingsFor(shopId)
    return { success: true, data: {
      now: new Date().toISOString(), warn: st.warn, late: st.late,
      stations: Array.from(new Set(out.flatMap(k => k.items.map(i => i.category)))).sort(),
      kots: out, allDay: allDay(out.filter(k => !k.ready_at && !k.cancelled).flatMap(k => k.items)), doneToday: today.length, avgMins: avg,
    } }
  } catch (e) { return fail(e) }
}

async function kotInShop(kot_id: number, shopId: number) {
  const k = await prisma.tbl_rest_kot.findUnique({ where: { kot_id }, include: { ticket: { select: { shop_id: true, status: true } } } })
  if (!k || k.ticket.shop_id !== shopId) throw new Error('Kitchen ticket not found')
  return k
}

/** Kitchen buttons: Start cooking → Ready (bump) → Served / handed over. Recall brings a ready ticket back. */
export async function kdsAction(kot_id: number, action: 'start' | 'ready' | 'recall' | 'served'): Promise<R<true>> {
  try {
    const { shopId } = await restCtx(KITCHEN)
    const k = await kotInShop(kot_id, shopId)
    const now = new Date()
    if (action === 'start') await prisma.tbl_rest_kot.update({ where: { kot_id }, data: { started_at: k.started_at ?? now } })
    else if (action === 'ready') {
      if (k.ticket.status === 'cancelled') throw new Error('This order was cancelled — press Clear.')
      await prisma.tbl_rest_kot.update({ where: { kot_id }, data: { started_at: k.started_at ?? now, ready_at: k.ready_at ?? now } })
      await prisma.tbl_rest_ticket_item.updateMany({ where: { kot_id, done_at: null }, data: { done_at: now } })
      await useReadyKotIngredients(kot_id, shopId) // dishes made → their ingredients leave stock
    } else if (action === 'recall') {
      if (k.served_at) throw new Error('Already served.')
      await prisma.tbl_rest_kot.update({ where: { kot_id }, data: { ready_at: null } })
    } else if (action === 'served') {
      const live = await prisma.tbl_rest_ticket_item.count({ where: { kot_id, void: false } })
      if (!k.ready_at && k.ticket.status !== 'cancelled' && live > 0) throw new Error('Mark it Ready first.')
      await prisma.tbl_rest_kot.update({ where: { kot_id }, data: { served_at: now } })
    } else throw new Error('Unknown action')
    notifyTicket(k.ticket_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/** Tick one dish as done. When every dish on the ticket is done, the ticket becomes Ready by itself. */
export async function kdsItemDone(item_id: number, done: boolean): Promise<R<{ ready: boolean }>> {
  try {
    const { shopId } = await restCtx(KITCHEN)
    const it = await prisma.tbl_rest_ticket_item.findUnique({ where: { item_id }, select: { kot_id: true, void: true } })
    if (!it?.kot_id) throw new Error('Item not found')
    const k = await kotInShop(it.kot_id, shopId)
    if (it.void) throw new Error('This item was voided — do not make it.')
    const now = new Date()
    await prisma.tbl_rest_ticket_item.update({ where: { item_id }, data: { done_at: done ? now : null } })
    if (!k.started_at) await prisma.tbl_rest_kot.update({ where: { kot_id: k.kot_id }, data: { started_at: now } })
    const left = await prisma.tbl_rest_ticket_item.count({ where: { kot_id: k.kot_id, void: false, done_at: null } })
    const ready = done && left === 0 && k.ticket.status !== 'cancelled'
    if (ready) { await prisma.tbl_rest_kot.update({ where: { kot_id: k.kot_id }, data: { ready_at: now } }); await useReadyKotIngredients(k.kot_id, shopId) }
    else if (!done && k.ready_at) await prisma.tbl_rest_kot.update({ where: { kot_id: k.kot_id }, data: { ready_at: null } })
    notifyTicket(k.ticket_id)
    return { success: true, data: { ready } }
  } catch (e) { return fail(e) }
}

/** Kitchen screen timing settings (Tables Setup → Kitchen & delivery). */
export async function saveKitchenTimes(d: { warn: number; late: number; deliveryLate: number }): Promise<R<true>> {
  try {
    const { shopId } = await restCtx('/dashboard/restaurant/setup')
    const warn = Math.max(1, Math.floor(num(d.warn))), late = Math.max(warn + 1, Math.floor(num(d.late))), dl = Math.max(5, Math.floor(num(d.deliveryLate)))
    const data = { kds_warn_min: warn, kds_late_min: late, delivery_late_min: dl }
    await prisma.tbl_rest_setting.upsert({ where: { shop_id: shopId }, update: data, create: { shop_id: shopId, ...data } })
    notifyShop(shopId, ['kitchen', 'dispatch'])
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

export async function getKitchenTimes(): Promise<R<{ warn: number; late: number; deliveryLate: number }>> {
  try { const { shopId } = await restCtx(['/dashboard/restaurant/setup', ...DISPATCH]); return { success: true, data: await settingsFor(shopId) } } catch (e) { return fail(e) }
}

/* ═════════════════════════════ Delivery dispatch ═════════════════════════════ */

export type DispatchOrder = {
  ticket_id: number; ticket_no: number; customer_name: string; customer_phone: string; delivery_address: string; location: { lat: number; lng: number } | null
  total: number; to_collect: number; paid: boolean; payment: string; stage: DeliveryStage; kitchen: { sent: number; ready: number }; items: string
  rider_user_id: string | null; rider: string; created_at: string; picked_at: string | null; delivered_at: string | null; cash_collected: number; issue: string; mins: number; door: { method: string; ref: string; amount: number } | null
}
export type RiderStatus = { id: string; name: string; on_duty: boolean; seen_at: string | null; location: { lat: number; lng: number } | null; onRoad: number; assigned: number; deliveredToday: number; cashInHand: number; avgMins: number }
export type Dispatch = { now: string; late: number; orders: DispatchOrder[]; riders: RiderStatus[]; stats: { active: number; deliveredToday: number; avgMins: number; cashWithRiders: number } }

/** Cash still to collect: the whole bill unless it was paid by card / wallet / bank. */
function dueOnDoor(total: number, status: string, method: string | null | undefined): number {
  if (status !== 'billed') return total
  return !method || method === 'cash' || method === 'pending' ? total : 0
}

async function ridersOfShop(shopId: number) {
  const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { tenant_id: true } })
  const users = await rawPrisma.user.findMany({
    where: { tenant_id: shop?.tenant_id ?? -1, is_active: true, user_roles: { some: { menu_name: RIDER } } },
    select: { id: true, name: true, email: true, shop_id: true }, orderBy: { name: 'asc' },
  })
  return users.filter(u => !u.shop_id || u.shop_id === shopId).map(u => ({ id: u.id, name: u.name || u.email }))
}

export async function getDispatch(): Promise<R<Dispatch>> {
  try {
    const { shopId } = await restCtx(DISPATCH)
    const today = todayStartPk()
    const rows = await prisma.tbl_rest_ticket.findMany({
      where: { shop_id: shopId, order_type: 'delivery', status: { in: ['open', 'billing', 'billed'] }, created_at: { gte: new Date(Date.now() - 36 * 3600_000) },
        OR: [{ delivery_status: { notIn: ['delivered'] } }, { delivered_at: { gte: today } }] },
      include: { items: true, kots: { select: { ready_at: true } } }, orderBy: { ticket_id: 'asc' },
    })
    const orders = await prisma.tbl_order.findMany({ where: { order_id: { in: rows.map(r => r.order_id!).filter(Boolean) } }, select: { order_id: true, payment_method: true } })
    const methodOf = new Map(orders.map(o => [o.order_id, o.payment_method]))
    const list: DispatchOrder[] = rows.map(t => {
      const total = ticketTotal(t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void })), num(t.delivery_charge), num(t.service_pct))
      const method = t.order_id ? methodOf.get(t.order_id) ?? null : null
      return {
        ticket_id: t.ticket_id, ticket_no: t.ticket_no, customer_name: t.customer_name, customer_phone: t.customer_phone, delivery_address: t.delivery_address,
        location: t.delivery_lat != null && t.delivery_lng != null ? { lat: num(t.delivery_lat), lng: num(t.delivery_lng) } : null,
        total, to_collect: dueOnDoor(total, t.status, method), paid: t.status === 'billed', payment: t.status === 'billed' ? (method || 'cash') : 'cash on delivery',
        stage: deliveryStage({ delivery_status: t.delivery_status, status: t.status, kots: t.kots }), kitchen: { sent: t.kots.length, ready: t.kots.filter(k => k.ready_at).length },
        items: t.items.filter(i => !i.void).map(i => `${num(i.qty)}× ${i.product_name}`).join(', '),
        rider_user_id: t.rider_user_id, rider: t.rider, created_at: t.created_at.toISOString(), picked_at: iso(t.picked_at), delivered_at: iso(t.delivered_at),
        cash_collected: num(t.cash_collected), issue: t.delivery_issue, mins: minutesSince(t.created_at, t.delivered_at ?? Date.now()), door: t.door_method ? { method: t.door_method, ref: t.door_ref, amount: num(t.door_amount) } : null,
      }
    })
    const riders = await ridersOfShop(shopId)
    const status = new Map((await prisma.tbl_rest_rider.findMany({ where: { shop_id: shopId } })).map(r => [r.user_id, r]))
    const unsettled = await prisma.tbl_rest_ticket.groupBy({ by: ['rider_user_id'], where: { shop_id: shopId, order_type: 'delivery', delivery_status: 'delivered', cash_settled: false, rider_user_id: { not: null } }, _sum: { cash_collected: true } })
    const cashBy = new Map(unsettled.map(u => [u.rider_user_id!, num(u._sum.cash_collected)]))
    const deliveredToday = list.filter(o => o.stage === 'delivered')
    const rs: RiderStatus[] = riders.map(r => {
      const s = status.get(r.id)
      const mine = list.filter(o => o.rider_user_id === r.id)
      const done = mine.filter(o => o.stage === 'delivered' && o.picked_at && o.delivered_at)
      return {
        id: r.id, name: r.name, on_duty: Boolean(s?.on_duty), seen_at: iso(s?.seen_at), location: s?.lat != null && s?.lng != null ? { lat: num(s.lat), lng: num(s.lng) } : null,
        onRoad: mine.filter(o => o.stage === 'out').length, assigned: mine.filter(o => ['unsent', 'kitchen', 'ready', 'returned'].includes(o.stage)).length,
        deliveredToday: mine.filter(o => o.stage === 'delivered').length, cashInHand: r2(cashBy.get(r.id) || 0),
        avgMins: done.length ? Math.round(done.reduce((a, o) => a + minutesSince(o.picked_at!, o.delivered_at!), 0) / done.length) : 0,
      }
    })
    const st = await settingsFor(shopId)
    return { success: true, data: {
      now: new Date().toISOString(), late: st.deliveryLate, orders: list, riders: rs,
      stats: {
        active: list.filter(o => o.stage !== 'delivered').length, deliveredToday: deliveredToday.length,
        avgMins: deliveredToday.length ? Math.round(deliveredToday.reduce((a, o) => a + o.mins, 0) / deliveredToday.length) : 0,
        cashWithRiders: r2(Array.from(cashBy.values()).reduce((a, b) => a + b, 0)),
      },
    } }
  } catch (e) { return fail(e) }
}

/** Dispatcher moves a delivery: send out with the rider, mark delivered, or send a returned order out again. */
export async function dispatchMove(ticket_id: number, to: 'out' | 'delivered' | 'retry'): Promise<R<true>> {
  try {
    const { shopId, name } = await restCtx(DISPATCH)
    const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, include: { items: true } })
    if (!t || t.shop_id !== shopId || t.order_type !== 'delivery') throw new Error('Delivery order not found')
    if (t.status === 'cancelled') throw new Error('This order was cancelled.')
    const now = new Date()
    if (to === 'out') {
      if (!t.rider_user_id && !t.rider) throw new Error('Choose a rider first.')
      const kots = await prisma.tbl_rest_kot.findMany({ where: { ticket_id }, select: { ready_at: true } })
      const stage = deliveryStage({ delivery_status: t.delivery_status, status: t.status, kots })
      if (stage === 'kitchen') throw new Error('The kitchen has not finished this order yet.')
      if (stage === 'unsent') throw new Error('This order was not sent to the kitchen yet.')
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'out', picked_at: now, delivery_issue: '' } })
      await prisma.tbl_rest_kot.updateMany({ where: { ticket_id, served_at: null, ready_at: { not: null } }, data: { served_at: now } })
    } else if (to === 'delivered') {
      // the rider had no app open: count the cash on the door as collected, so it shows in the rider's cash
      let cash = num(t.cash_collected)
      if (!cash && t.rider_user_id) {
        const total = ticketTotal(t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void })), num(t.delivery_charge), num(t.service_pct))
        const method = t.order_id ? (await prisma.tbl_order.findUnique({ where: { order_id: t.order_id }, select: { payment_method: true } }))?.payment_method : null
        cash = dueOnDoor(total, t.status, method)
      }
      if (t.status === 'open') await billDeliveryOnDoor(ticket_id, 'cash', dueOnDoor(ticketTotal(t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void })), num(t.delivery_charge), num(t.service_pct)), 'open', null), name)
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'delivered', delivered_at: now, picked_at: t.picked_at ?? now, cash_collected: cash } })
      await prisma.tbl_rest_kot.updateMany({ where: { ticket_id, served_at: null }, data: { served_at: now } })
    } else if (to === 'retry') {
      if (t.delivery_status !== 'returned') throw new Error('Only a returned delivery can be sent again.')
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'preparing', picked_at: null } })
      await logActivity({ action: 'restaurant.redispatch', entityType: 'rest_ticket', entityId: ticket_id, description: `Returned delivery #${t.ticket_no} sent again by ${name}` })
    } else throw new Error('Unknown action')
    notifyTicket(ticket_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ═════════════════════════════ Rider App ═════════════════════════════ */

export type RiderJob2 = {
  ticket_id: number; ticket_no: number; customer_name: string; customer_phone: string; delivery_address: string; location: { lat: number; lng: number } | null
  stage: DeliveryStage; total: number; to_collect: number; paid: boolean; payment: string; picked_at: string | null; delivered_at: string | null; cash_collected: number; door?: { method: string; ref: string; amount: number } | null
  issue: string; items: { name: string; qty: number; note: string }[]; note: string; whatsapp: string | null; arrived: string | null; created_at: string
}
export type RiderHome = { me: { name: string; on_duty: boolean }; jobs: RiderJob2[]; history: RiderJob2[]; today: { delivered: number; cash: number; avgMins: number }; cashToHandIn: number; shopPhone: string; shopName: string; payAccounts: PayAccount[] }

async function riderSelf() {
  const c = await restCtx(RIDER)
  if (!c.userId) throw new Error('Please log in again.')
  return c
}

export async function riderHome(): Promise<R<RiderHome>> {
  try {
    const { shopId, userId, name } = await riderSelf()
    const today = todayStartPk()
    const rows = await prisma.tbl_rest_ticket.findMany({
      where: { rider_user_id: userId, order_type: 'delivery', status: { in: ['open', 'billing', 'billed'] },
        OR: [{ delivery_status: { notIn: ['delivered', 'returned'] } }, { delivered_at: { gte: today } }, { delivery_status: 'returned', updated_at: { gte: today } }] },
      include: { items: { orderBy: { item_id: 'asc' } }, kots: { select: { ready_at: true } } }, orderBy: { ticket_id: 'asc' },
    })
    const orders = await prisma.tbl_order.findMany({ where: { order_id: { in: rows.map(r => r.order_id!).filter(Boolean) } }, select: { order_id: true, payment_method: true } })
    const methodOf = new Map(orders.map(o => [o.order_id, o.payment_method]))
    const shop = await prisma.tbl_business_profile.findFirst({ where: { shop_id: shopId }, select: { company_name: true, phone: true, pay_accounts: true } })
    const jobs: RiderJob2[] = rows.map(t => {
      const total = ticketTotal(t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void })), num(t.delivery_charge), num(t.service_pct))
      const method = t.order_id ? methodOf.get(t.order_id) ?? null : null
      return {
        ticket_id: t.ticket_id, ticket_no: t.ticket_no, customer_name: t.customer_name, customer_phone: t.customer_phone, delivery_address: t.delivery_address,
        location: t.delivery_lat != null && t.delivery_lng != null ? { lat: num(t.delivery_lat), lng: num(t.delivery_lng) } : null,
        stage: deliveryStage({ delivery_status: t.delivery_status, status: t.status, kots: t.kots }), total, to_collect: dueOnDoor(total, t.status, method), paid: t.status === 'billed' && dueOnDoor(total, t.status, method) === 0,
        payment: t.status === 'billed' ? (method || 'cash') : 'cash on delivery', picked_at: iso(t.picked_at), delivered_at: iso(t.delivered_at), cash_collected: num(t.cash_collected), door: t.door_method ? { method: t.door_method, ref: t.door_ref, amount: num(t.door_amount) } : null, issue: t.delivery_issue,
        items: t.items.filter(i => !i.void).map(i => ({ name: i.product_name, qty: num(i.qty), note: i.note })), note: t.note,
        whatsapp: whatsappUrl(t.customer_phone, `Assalam o Alaikum ${t.customer_name || ''}, I am your rider from ${shop?.company_name || 'the restaurant'} for order #${t.ticket_no}. I am on my way 🛵`),
        arrived: whatsappUrl(t.customer_phone, `I have reached your location with order #${t.ticket_no}. Please come to the door. Thank you!`),
        created_at: t.created_at.toISOString(),
      }
    })
    const me = await prisma.tbl_rest_rider.findUnique({ where: { shop_id_user_id: { shop_id: shopId, user_id: userId } } })
    const done = jobs.filter(j => j.stage === 'delivered')
    const unsettled = await prisma.tbl_rest_ticket.aggregate({ where: { rider_user_id: userId, delivery_status: 'delivered', cash_settled: false }, _sum: { cash_collected: true } })
    const timed = done.filter(j => j.picked_at && j.delivered_at)
    return { success: true, data: {
      me: { name, on_duty: Boolean(me?.on_duty) },
      jobs: jobs.filter(j => !['delivered', 'returned'].includes(j.stage)), history: jobs.filter(j => ['delivered', 'returned'].includes(j.stage)).reverse(),
      today: { delivered: done.length, cash: r2(done.reduce((a, j) => a + j.cash_collected, 0)), avgMins: timed.length ? Math.round(timed.reduce((a, j) => a + minutesSince(j.picked_at!, j.delivered_at!), 0) / timed.length) : 0 },
      cashToHandIn: r2(num(unsettled._sum.cash_collected)), shopPhone: shop?.phone || '', shopName: shop?.company_name || '', payAccounts: parsePayAccounts(shop?.pay_accounts),
    } }
  } catch (e) { return fail(e) }
}

/** On duty / off duty. Off duty is refused while the rider still has a delivery on the road. */
export async function riderDuty(on: boolean): Promise<R<true>> {
  try {
    const { shopId, userId } = await riderSelf()
    if (!on) {
      const out = await prisma.tbl_rest_ticket.count({ where: { rider_user_id: userId, delivery_status: 'out', status: { not: 'cancelled' } } })
      if (out) throw new Error('Finish your delivery on the road first (Delivered or Returned).')
    }
    await prisma.tbl_rest_rider.upsert({ where: { shop_id_user_id: { shop_id: shopId, user_id: userId } }, update: { on_duty: on, duty_at: new Date(), seen_at: new Date() }, create: { shop_id: shopId, user_id: userId, on_duty: on, duty_at: new Date(), seen_at: new Date() } })
    notifyShop(shopId, ['dispatch', 'live'])
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/** The Rider App sends the phone's position about once a minute while on duty (so the shop can see where riders are). */
export async function riderPing(lat: number, lng: number): Promise<R<true>> {
  try {
    const { shopId, userId } = await riderSelf()
    const la = num(lat), ln = num(lng)
    if (!(la >= -90 && la <= 90 && ln >= -180 && ln <= 180) || (la === 0 && ln === 0)) throw new Error('Bad location')
    await prisma.tbl_rest_rider.upsert({ where: { shop_id_user_id: { shop_id: shopId, user_id: userId } }, update: { lat: la, lng: ln, seen_at: new Date() }, create: { shop_id: shopId, user_id: userId, on_duty: true, lat: la, lng: ln, seen_at: new Date(), duty_at: new Date() } })
    notifyShop(shopId, ['dispatch'])
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/** Rider: picked up → delivered (with the cash the customer gave) or returned (customer not there / refused). */
export type DoorPay = 'cash' | 'easypaisa' | 'jazzcash' | 'bank' | 'card' | 'other'
export async function riderStep(ticket_id: number, step: 'picked' | 'delivered' | 'returned', opts: { given?: number; reason?: string; method?: DoorPay; ref?: string; amount?: number } = {}): Promise<R<{ change: number; short: number }>> {
  try {
    const { userId, name } = await riderSelf()
    const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, include: { items: true } })
    if (!t || t.rider_user_id !== userId) throw new Error('This delivery is not assigned to you.')
    if (t.status === 'cancelled') throw new Error('This order was cancelled — bring it back to the shop.')
    const now = new Date()
    if (step === 'picked') {
      if (['out', 'delivered'].includes(t.delivery_status)) throw new Error('Already picked up.')
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'out', picked_at: now, delivery_issue: '' } })
      await prisma.tbl_rest_kot.updateMany({ where: { ticket_id, served_at: null }, data: { served_at: now } })
      notifyTicket(ticket_id)
      return { success: true, data: { change: 0, short: 0 } }
    }
    if (t.delivery_status !== 'out') throw new Error('Press “Picked up” first.')
    if (step === 'returned') {
      const reason = String(opts.reason || '').trim().slice(0, 200)
      if (!reason) throw new Error('Choose why it came back.')
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'returned', delivery_issue: reason } })
      notifyTicket(ticket_id)
      await logActivity({ action: 'restaurant.delivery_returned', entityType: 'rest_ticket', entityId: ticket_id, description: `Delivery #${t.ticket_no} returned by ${name}: ${reason}` })
      return { success: true, data: { change: 0, short: 0 } }
    }
    const total = ticketTotal(t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void })), num(t.delivery_charge), num(t.service_pct))
    const method = t.order_id ? (await prisma.tbl_order.findUnique({ where: { order_id: t.order_id }, select: { payment_method: true } }))?.payment_method : null
    const due = dueOnDoor(total, t.status, method)
    // paid to the shop's Easypaisa / JazzCash / bank account or by card: the rider writes down the transaction ID and
    // amount from the customer's screen / card slip, so the shop can match it in its account. Nothing to hand in.
    const online = due > 0 && !!opts.method && opts.method !== 'cash'
    let ref = '', paidOnline = 0
    if (online) {
      if (!['easypaisa', 'jazzcash', 'bank', 'card', 'other'].includes(opts.method!)) throw new Error('Choose how the customer paid.')
      ref = String(opts.ref || '').trim().replace(/\s+/g, ' ').slice(0, 80)
      if (ref.length < 4) throw new Error(opts.method === 'card' ? 'Write the card slip / approval number.' : 'Write the transaction ID (TID) from the customer’s payment message.')
      paidOnline = Math.round(num(opts.amount === undefined ? due : opts.amount) * 100) / 100
      if (!(paidOnline > 0)) throw new Error('Write the amount the customer paid.')
      if (paidOnline > due * 5 + 1000) throw new Error('Check the amount — it is far more than the bill.')
      const dupe = await prisma.tbl_rest_ticket.findFirst({ where: { shop_id: t.shop_id, door_ref: ref, door_method: { not: '' }, NOT: { ticket_id } }, select: { ticket_no: true } })
      if (dupe) throw new Error(`This transaction ID was already used for order #${dupe.ticket_no}. Check the customer’s payment.`)
    }
    const short = online ? Math.max(0, Math.round((due - paidOnline) * 100) / 100) : 0
    const c = online ? { change: 0, short, collected: 0 } : changeDue(due, opts.given === undefined ? due : num(opts.given))
    // stored on the sale as: easypaisa (all wallets / bank) or card, with the transaction ID as the payment reference
    const saleMethod = opts.method === 'card' ? 'card' : 'easypaisa'
    const provider = opts.method === 'jazzcash' ? 'JazzCash' : opts.method === 'bank' ? 'Bank / Raast' : opts.method === 'card' ? 'Card' : opts.method === 'other' ? 'Online' : 'Easypaisa'
    // not billed at the shop yet → it becomes a sale now, so the money shows in sales and income
    if (t.status === 'open') await billDeliveryOnDoor(ticket_id, online ? (saleMethod as 'easypaisa' | 'card') : 'cash', online ? Math.min(due, paidOnline) : c.collected, name)
    const fresh = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { order_id: true } })
    if (online && fresh?.order_id) await prisma.tbl_order.update({ where: { order_id: fresh.order_id }, data: { payment_method: saleMethod, payment_ref: `${provider} TID ${ref}`.slice(0, 120) } })
    await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'delivered', delivered_at: now, cash_collected: c.collected, door_method: online ? opts.method! : '', door_ref: ref, door_amount: paidOnline } })
    if (online) await logActivity({ action: 'restaurant.delivery_paid_online', entityType: 'rest_ticket', entityId: ticket_id, description: `Delivery #${t.ticket_no}: ${provider} Rs ${paidOnline} TID ${ref} (rider ${name})` })
    if (c.short > 0) await logActivity({ action: 'restaurant.delivery_short', entityType: 'rest_ticket', entityId: ticket_id, description: `Delivery #${t.ticket_no}: rider ${name} ${online ? `noted ${provider} Rs ${paidOnline}` : `collected ${c.collected}`} of ${due} (short ${c.short})` })
    notifyTicket(ticket_id)
    return { success: true, data: { change: c.change, short: c.short } }
  } catch (e) { return fail(e) }
}

/* ═════════════════════════════ Home: restaurant right now ═════════════════════════════ */

export type RestaurantLive = {
  tables: { busy: number; total: number; foodReady: number }
  kitchen: { waiting: number; cooking: number; ready: number; late: number; oldestMins: number }
  delivery: { kitchen: number; waitingRider: number; onRoad: number; returned: number; late: number }
  riders: { onDuty: number; total: number; cash: number }
  takeaway: number
}

export async function getRestaurantLive(): Promise<R<RestaurantLive>> {
  try {
    const { shopId } = await restCtx(['/dashboard', '/dashboard/restaurant', ...DISPATCH])
    const st = await settingsFor(shopId)
    const [tables, open, kots] = await Promise.all([
      prisma.tbl_rest_table.count({ where: { shop_id: shopId, active: true } }),
      prisma.tbl_rest_ticket.findMany({ where: { shop_id: shopId, status: 'open' }, select: { ticket_id: true, order_type: true, table_id: true } }),
      prisma.tbl_rest_kot.findMany({ where: { served_at: null, created_at: { gte: new Date(Date.now() - 12 * 3600_000) }, ticket: { shop_id: shopId, status: { in: ['open', 'billing', 'billed'] } } }, select: { ticket_id: true, created_at: true, started_at: true, ready_at: true } }),
    ])
    const waiting = kots.filter(k => !k.started_at && !k.ready_at), cooking = kots.filter(k => k.started_at && !k.ready_at), ready = kots.filter(k => k.ready_at)
    const cookingOrWaiting = [...waiting, ...cooking]
    const oldest = cookingOrWaiting.length ? Math.max(...cookingOrWaiting.map(k => minutesSince(k.created_at))) : 0
    const readyTickets = new Set(ready.map(k => k.ticket_id))
    const d = await getDispatch()
    const orders = d.success ? d.data.orders : []
    return { success: true, data: {
      tables: { busy: open.filter(t => t.order_type === 'dine_in' && t.table_id).length, total: tables, foodReady: open.filter(t => t.order_type === 'dine_in' && readyTickets.has(t.ticket_id)).length },
      kitchen: { waiting: waiting.length, cooking: cooking.length, ready: ready.length, late: cookingOrWaiting.filter(k => minutesSince(k.created_at) >= st.late).length, oldestMins: oldest },
      delivery: { kitchen: orders.filter(o => o.stage === 'kitchen' || o.stage === 'unsent').length, waitingRider: orders.filter(o => o.stage === 'ready').length, onRoad: orders.filter(o => o.stage === 'out').length, returned: orders.filter(o => o.stage === 'returned').length,
        late: orders.filter(o => o.stage !== 'delivered' && o.mins >= st.deliveryLate).length },
      riders: d.success ? { onDuty: d.data.riders.filter(r => r.on_duty).length, total: d.data.riders.length, cash: d.data.stats.cashWithRiders } : { onDuty: 0, total: 0, cash: 0 },
      takeaway: open.filter(t => t.order_type === 'takeaway').length,
    } }
  } catch (e) { return fail(e) }
}
