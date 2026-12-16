'use server'

import { decodeScaleBarcode, parseScaleSettings, scaleCodeMatches, scaleLine } from '@/lib/scaleBarcode'
import { guardDelete, logDelete } from '@/lib/secureDelete'
import { billDeliveryOnDoor } from '@/lib/restaurant/billing'
import { prisma } from '@/lib/prisma'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logActivity } from '@/lib/auditLog'
import { ticketTotal, ticketBreakdown, unsent, foodCost } from '@/lib/restaurant/maths'
import { useTicketIngredients, recipesFor } from '@/lib/restaurant/recipes'
import { restCtx, whatsappUrl } from '@/lib/restaurant/ctx'
import { notifyShop, notifyTicket, notifyMine, ALL_TOPICS } from '@/lib/realtime/notify'

type R<T> = { success: true; data: T } | { success: false; message: string }
const fail = (e: unknown): { success: false; message: string } => ({ success: false, message: e instanceof Error ? e.message : String(e) })
const num = (v: unknown) => Number(v ?? 0)

const ctx = restCtx
const needAdmin = (perm: string) => ctx(perm)

/* ───────────────────────────── floor / tables ───────────────────────────── */

export type FloorTable = { table_id: number; name: string; seats: number; area_id: number | null; ticket: null | { ready: number; ticket_id: number; ticket_no: number; total: number; guests: number; waiter: string; since: string; unsent: number } }
export type OpenTicket = { ticket_id: number; ticket_no: number; order_type: string; customer_name: string; customer_phone: string; total: number; delivery_status: string; rider: string; since: string; table: string | null; items: number }
export type Floor = { areas: { area_id: number; name: string }[]; tables: FloorTable[]; others: OpenTicket[] }

export async function getFloor(): Promise<R<Floor>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter', '/dashboard/restaurant/kitchen'])
    const [areas, tables, tickets] = await Promise.all([
      prisma.tbl_rest_area.findMany({ where: { shop_id: shopId }, orderBy: [{ sort: 'asc' }, { area_id: 'asc' }] }),
      prisma.tbl_rest_table.findMany({ where: { shop_id: shopId, active: true }, orderBy: [{ sort: 'asc' }, { table_id: 'asc' }] }),
      prisma.tbl_rest_ticket.findMany({ where: { shop_id: shopId, status: 'open' }, include: { items: true }, orderBy: { ticket_id: 'asc' } }),
    ])
    const lines = (t: typeof tickets[number]) => t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void, kot_id: i.kot_id }))
    const readyRows = tickets.length ? await prisma.tbl_rest_kot.groupBy({ by: ['ticket_id'], where: { ticket_id: { in: tickets.map(t => t.ticket_id) }, ready_at: { not: null }, served_at: null }, _count: { _all: true } }) : []
    const readyBy = new Map(readyRows.map(r => [r.ticket_id, r._count._all]))
    const byTable = new Map(tickets.filter(t => t.table_id).map(t => [t.table_id!, t]))
    const tName = new Map(tables.map(t => [t.table_id, t.name]))
    return {
      success: true, data: {
        areas: areas.map(a => ({ area_id: a.area_id, name: a.name })),
        tables: tables.map(t => {
          const tk = byTable.get(t.table_id)
          return { table_id: t.table_id, name: t.name, seats: t.seats, area_id: t.area_id,
            ticket: tk ? { ready: readyBy.get(tk.ticket_id) || 0, ticket_id: tk.ticket_id, ticket_no: tk.ticket_no, total: ticketTotal(lines(tk), num(tk.delivery_charge), num(tk.service_pct)), guests: tk.guests, waiter: tk.waiter, since: tk.created_at.toISOString(), unsent: unsent(lines(tk)).length } : null }
        }),
        others: tickets.filter(t => t.order_type !== 'dine_in' || !t.table_id).map(t => ({
          ticket_id: t.ticket_id, ticket_no: t.ticket_no, order_type: t.order_type, customer_name: t.customer_name, customer_phone: t.customer_phone,
          total: ticketTotal(lines(t), num(t.delivery_charge), num(t.service_pct)), delivery_status: t.delivery_status, rider: t.rider, since: t.created_at.toISOString(),
          table: t.table_id ? tName.get(t.table_id) ?? null : null, items: t.items.filter(i => !i.void).length,
        })),
      },
    }
  } catch (e) { return fail(e) }
}

export async function saveArea(area_id: number | null, name: string): Promise<R<number>> {
  try {
    const { shopId } = await needAdmin('/dashboard/restaurant/setup')
    if (!name.trim()) throw new Error('Enter a name for the area (e.g. Hall, Family, Roof).')
    if (area_id) { await prisma.tbl_rest_area.update({ where: { area_id }, data: { name: name.trim() } }); return { success: true, data: area_id } }
    const a = await prisma.tbl_rest_area.create({ data: { shop_id: shopId, name: name.trim() } })
    return { success: true, data: a.area_id }
  } catch (e) { return fail(e) }
}

export async function deleteArea(area_id: number, reason?: string): Promise<R<true>> {
  try {
    const { shopId } = await needAdmin('/dashboard/restaurant/setup')
    const g = await guardDelete([], reason)
    const a = await prisma.tbl_rest_area.findFirst({ where: { area_id, shop_id: shopId } })
    if (!a) throw new Error('Area not found.')
    await prisma.tbl_rest_area.delete({ where: { area_id } })
    await logDelete(g, 'rest_area', area_id, `area ${a.name} (its tables are kept, without an area)`, shopId)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/** Add tables: names like "T1".."T10" via prefix+count, or a single name. */
export async function addTables(input: { area_id: number | null; prefix: string; from: number; count: number; seats: number }): Promise<R<number>> {
  try {
    const { shopId } = await needAdmin('/dashboard/restaurant/setup')
    const count = Math.min(100, Math.max(1, Math.floor(num(input.count))))
    const existing = new Set((await prisma.tbl_rest_table.findMany({ where: { shop_id: shopId, active: true }, select: { name: true } })).map(t => t.name.toLowerCase()))
    let made = 0
    for (let i = 0; i < count; i++) {
      const name = count === 1 && !input.from ? input.prefix.trim() : `${input.prefix.trim()}${num(input.from) + i}`
      if (!name || existing.has(name.toLowerCase())) continue
      await prisma.tbl_rest_table.create({ data: { shop_id: shopId, area_id: input.area_id || null, name, seats: Math.max(1, Math.floor(num(input.seats) || 4)), sort: num(input.from) + i } })
      made++
    }
    if (!made) throw new Error('Those table names already exist.')
    notifyMine(['floor'])
    return { success: true, data: made }
  } catch (e) { return fail(e) }
}

export async function updateTable(table_id: number, data: { name?: string; seats?: number; area_id?: number | null }): Promise<R<true>> {
  try {
    await needAdmin('/dashboard/restaurant/setup')
    await prisma.tbl_rest_table.update({ where: { table_id }, data: { ...(data.name ? { name: data.name.trim() } : {}), ...(data.seats ? { seats: Math.max(1, Math.floor(data.seats)) } : {}), ...(data.area_id !== undefined ? { area_id: data.area_id } : {}) } })
    notifyMine(['floor'])
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

export async function removeTable(table_id: number): Promise<R<true>> {
  try {
    await needAdmin('/dashboard/restaurant/setup')
    const open = await prisma.tbl_rest_ticket.count({ where: { table_id, status: 'open' } })
    if (open) throw new Error('This table has an open order. Bill or cancel it first.')
    await prisma.tbl_rest_table.update({ where: { table_id }, data: { active: false } })
    notifyMine(['floor'])
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── menu ───────────────────────────── */

export type MenuItem = { id: number; name: string; price: number; category: string | null; code: string; image: string | null }

export async function getMenu(): Promise<R<MenuItem[]>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    const products = await prisma.tbl_product.findMany({
      where: { status: 1 },
      select: { product_id: true, product_name: true, product_code: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { selling_price: true } }, images: { select: { image_path: true }, take: 1, orderBy: { product_image_id: 'desc' } } },
      orderBy: { product_name: 'asc' },
    })
    // Raw materials (no selling price, or in a "Raw Material" category) are ingredients, not menu items.
    const sellable = products.filter(p => num(p.prices[0]?.selling_price) > 0 && !/^raw\s*materials?$/i.test(p.category?.category_name || ''))
    return { success: true, data: sellable.map(p => ({ id: p.product_id, name: p.product_name, code: p.product_code, price: num(p.prices[0]?.selling_price), category: p.category?.category_name ?? null, image: p.images[0]?.image_path && !/default-product/.test(p.images[0].image_path) ? p.images[0].image_path : null })) }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── tickets ───────────────────────────── */

export type TicketItem = { item_id: number; product_id: number; product_name: string; qty: number; price: number; note: string; kot_id: number | null; void: boolean }
export type Ticket = {
  ticket_id: number; ticket_no: number; order_type: 'dine_in' | 'takeaway' | 'delivery'; table_id: number | null; table: string | null; guests: number; waiter: string
  customer_name: string; customer_phone: string; delivery_address: string; rider: string; delivery_charge: number; delivery_status: string; service_pct: number; subtotal: number; service: number
  rider_user_id: string | null; location: { lat: number; lng: number; at: string } | null; picked_at: string | null; delivered_at: string | null; cash_collected: number
  status: string; note: string; order_id: number | null; created_at: string; items: TicketItem[]; kots: { kot_id: number; kot_no: number; created_at: string; created_by: string; ready_at: string | null; served_at: string | null }[]; total: number
}

async function loadTicket(ticket_id: number): Promise<Ticket> {
  const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, include: { items: { orderBy: { item_id: 'asc' } }, kots: { orderBy: { kot_id: 'asc' } } } })
  if (!t) throw new Error('Order not found')
  const table = t.table_id ? await prisma.tbl_rest_table.findUnique({ where: { table_id: t.table_id }, select: { name: true } }) : null
  const items = t.items.map(i => ({ item_id: i.item_id, product_id: i.product_id, product_name: i.product_name, qty: num(i.qty), price: num(i.price), note: i.note, kot_id: i.kot_id, void: i.void }))
  return {
    ticket_id: t.ticket_id, ticket_no: t.ticket_no, order_type: t.order_type as Ticket['order_type'], table_id: t.table_id, table: table?.name ?? null, guests: t.guests, waiter: t.waiter,
    customer_name: t.customer_name, customer_phone: t.customer_phone, delivery_address: t.delivery_address, rider: t.rider, delivery_charge: num(t.delivery_charge), delivery_status: t.delivery_status,
    rider_user_id: t.rider_user_id, location: t.delivery_lat != null && t.delivery_lng != null ? { lat: num(t.delivery_lat), lng: num(t.delivery_lng), at: t.location_at?.toISOString() ?? '' } : null,
    picked_at: t.picked_at?.toISOString() ?? null, delivered_at: t.delivered_at?.toISOString() ?? null, cash_collected: num(t.cash_collected),
    status: t.status, note: t.note, order_id: t.order_id, created_at: t.created_at.toISOString(), items,
    kots: t.kots.map(k => ({ kot_id: k.kot_id, kot_no: k.kot_no, created_at: k.created_at.toISOString(), created_by: k.created_by, ready_at: k.ready_at?.toISOString() ?? null, served_at: k.served_at?.toISOString() ?? null })),
    service_pct: num(t.service_pct), ...ticketBreakdown(items, num(t.delivery_charge), num(t.service_pct)),
  }
}
async function openTicketOrThrow(ticket_id: number) {
  const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { status: true, shop_id: true } })
  if (!t) throw new Error('Order not found')
  if (t.status !== 'open') throw new Error('This order is already closed.')
  return t
}

export async function getTicket(ticket_id: number): Promise<R<Ticket>> {
  try { await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter', '/dashboard/restaurant/kitchen']); return { success: true, data: await loadTicket(ticket_id) } } catch (e) { return fail(e) }
}

/** Opens a new order — or, for a table that already has one, returns that one. */
export async function openTicket(input: { order_type: 'dine_in' | 'takeaway' | 'delivery'; table_id?: number | null; guests?: number; customer_name?: string; customer_phone?: string; delivery_address?: string }): Promise<R<number>> {
  try {
    const { shopId, name } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    const type = ['dine_in', 'takeaway', 'delivery'].includes(input.order_type) ? input.order_type : 'dine_in'
    if (type === 'dine_in') {
      if (!input.table_id) throw new Error('Pick a table.')
      const table = await prisma.tbl_rest_table.findFirst({ where: { table_id: input.table_id, shop_id: shopId, active: true } })
      if (!table) throw new Error('Table not found')
      const existing = await prisma.tbl_rest_ticket.findFirst({ where: { table_id: input.table_id, status: 'open' }, select: { ticket_id: true } })
      if (existing) return { success: true, data: existing.ticket_id }
    }
    const last = await prisma.tbl_rest_ticket.findFirst({ where: { shop_id: shopId }, orderBy: { ticket_no: 'desc' }, select: { ticket_no: true } })
    const set = await prisma.tbl_rest_setting.findUnique({ where: { shop_id: shopId } })
    const t = await prisma.tbl_rest_ticket.create({ data: {
      service_pct: set && (type === 'dine_in' || set.service_takeaway) ? num(set.service_pct) : 0,
      delivery_charge: set && type === 'delivery' ? num(set.delivery_charge) : 0,
      shop_id: shopId, ticket_no: (last?.ticket_no || 0) + 1, order_type: type, table_id: type === 'dine_in' ? input.table_id! : null,
      guests: Math.max(0, Math.floor(num(input.guests))), waiter: name,
      customer_name: (input.customer_name || '').slice(0, 120), customer_phone: (input.customer_phone || '').slice(0, 30), delivery_address: (input.delivery_address || '').slice(0, 300),
      delivery_status: type === 'delivery' ? 'preparing' : '',
    } })
    notifyShop(shopId, ALL_TOPICS, t.ticket_id)
    return { success: true, data: t.ticket_id }
  } catch (e) { return fail(e) }
}

export async function addItem(ticket_id: number, product_id: number, qty = 1): Promise<R<Ticket>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    await openTicketOrThrow(ticket_id)
    const p = await prisma.tbl_product.findUnique({ where: { product_id }, select: { product_name: true, prices: { where: { shop_id: shopId }, select: { selling_price: true } } } })
    if (!p) throw new Error('Item not found')
    // same item, not yet sent, no special note → just raise the quantity
    const same = await prisma.tbl_rest_ticket_item.findFirst({ where: { ticket_id, product_id, kot_id: null, void: false, note: '' } })
    if (same) await prisma.tbl_rest_ticket_item.update({ where: { item_id: same.item_id }, data: { qty: num(same.qty) + qty } })
    else await prisma.tbl_rest_ticket_item.create({ data: { ticket_id, product_id, product_name: p.product_name, qty, price: num(p.prices[0]?.selling_price) } })
    notifyTicket(ticket_id)
    return { success: true, data: await loadTicket(ticket_id) }
  } catch (e) { return fail(e) }
}

/**
 * A label printed by the shop's weighing scale (sweets, meat… sold by weight): the product, weight and price are
 * read from the barcode (Settings → Shop Details → Weighing Scale). Each packet is its own line at its printed price.
 */
export async function addScaleItem(ticket_id: number, code: string): Promise<R<{ ticket: Ticket; added: string }>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    await openTicketOrThrow(ticket_id)
    const prof = await prisma.tbl_business_profile.findFirst({ where: { shop_id: shopId }, select: { scale_barcode: true } })
    const settings = parseScaleSettings(prof?.scale_barcode)
    if (!settings.enabled) throw new Error('Scale labels are off — turn them on in Settings → Shop Details → Weighing Scale.')
    const scan = decodeScaleBarcode(String(code || ''), settings)
    if (!scan) throw new Error('That is not a scale label (check the prefix in Settings → Shop Details → Weighing Scale).')
    const linked = await prisma.tbl_product.findMany({ where: { scale_code: { not: null }, status: 1 }, select: { product_id: true, product_name: true, scale_code: true, measurement_units: true, prices: { where: { shop_id: shopId }, select: { selling_price: true } } } })
    const p = linked.find(x => scaleCodeMatches(x.scale_code, scan.itemCode))
    if (!p) throw new Error(`Scale item ${scan.itemCode.replace(/^0+/, '')} is not linked to a product — link it in Settings → Shop Details → Weighing Scale.`)
    const line = scaleLine(scan, num(p.prices[0]?.selling_price), p.measurement_units)
    if (!line) throw new Error(`${p.product_name} has no selling price — set its price first.`)
    await prisma.tbl_rest_ticket_item.create({ data: { ticket_id, product_id: p.product_id, product_name: p.product_name, qty: line.qty, price: Math.round(line.price * 100) / 100 } })
    notifyTicket(ticket_id)
    return { success: true, data: { ticket: await loadTicket(ticket_id), added: `${p.product_name}: ${line.qty} ${p.measurement_units || 'kg'} · Rs ${line.total.toLocaleString(undefined, { maximumFractionDigits: 2 })}` } }
  } catch (e) { return fail(e) }
}

/** Is reading scale labels switched on for this shop (shows the scan box on the restaurant POS). */
export async function scaleLabelsOn(): Promise<boolean> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    const prof = await prisma.tbl_business_profile.findFirst({ where: { shop_id: shopId }, select: { scale_barcode: true } })
    return parseScaleSettings(prof?.scale_barcode).enabled
  } catch { return false }
}

async function itemOf(item_id: number) {
  const it = await prisma.tbl_rest_ticket_item.findUnique({ where: { item_id } })
  if (!it) throw new Error('Item not found')
  await openTicketOrThrow(it.ticket_id) // also enforces the tenant (ticket is shop-scoped)
  return it
}

/** Change qty/note of an item that has NOT gone to the kitchen yet (qty 0 removes it). */
export async function setItem(item_id: number, data: { qty?: number; note?: string }): Promise<R<Ticket>> {
  try {
    await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    const it = await itemOf(item_id)
    if (it.kot_id) throw new Error('This item was already sent to the kitchen. Use Void to cancel it.')
    if (data.qty !== undefined && num(data.qty) <= 0) await prisma.tbl_rest_ticket_item.delete({ where: { item_id } })
    else await prisma.tbl_rest_ticket_item.update({ where: { item_id }, data: { ...(data.qty !== undefined ? { qty: num(data.qty) } : {}), ...(data.note !== undefined ? { note: data.note.slice(0, 200) } : {}) } })
    notifyTicket(it.ticket_id)
    return { success: true, data: await loadTicket(it.ticket_id) }
  } catch (e) { return fail(e) }
}

/** Cancel an item that was already sent to the kitchen (admin only, logged). */
export async function voidItem(item_id: number): Promise<R<Ticket>> {
  try {
    const { name, admin, shopId: shopIdOf } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    if (!admin) throw new Error('You are not allowed to void items already sent to the kitchen (Staff → Permissions → Restaurant → Void / cancel).')
    const it = await itemOf(item_id)
    // Once the kitchen has cooked it (KOT "Ready") or it has left with the rider, it can no longer be voided.
    const kot = it.kot_id ? await prisma.tbl_rest_kot.findUnique({ where: { kot_id: it.kot_id }, select: { ready_at: true } }) : null
    const tk = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id: it.ticket_id }, select: { delivery_status: true } })
    if (kot?.ready_at) throw new Error('This item is already cooked (kitchen pressed Ready) — it cannot be voided. If the customer refuses it, take payment and refund it, or cancel the order with a reason.')
    if (tk && ['out', 'delivered'].includes(tk.delivery_status)) throw new Error('This order is already out for delivery / delivered — items cannot be voided.')
    await prisma.tbl_rest_ticket_item.update({ where: { item_id }, data: { void: true, stock_used: false } })
    // not cooked yet → its ingredients go back on the shelf
    if (it.stock_used) await useTicketIngredients(shopIdOf, [{ product_id: it.product_id, qty: num(it.qty) }], 1)
    await logActivity({ action: 'restaurant.void', entityType: 'rest_ticket', entityId: it.ticket_id, description: `Voided ${num(it.qty)} × ${it.product_name} (by ${name})` })
    notifyTicket(it.ticket_id)
    return { success: true, data: await loadTicket(it.ticket_id) }
  } catch (e) { return fail(e) }
}

export async function updateTicket(ticket_id: number, data: Partial<Pick<Ticket, 'guests' | 'customer_name' | 'customer_phone' | 'delivery_address' | 'rider' | 'delivery_charge' | 'delivery_status' | 'note' | 'table_id' | 'service_pct'>>): Promise<R<Ticket>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    await openTicketOrThrow(ticket_id)
    const d: Record<string, unknown> = {}
    if (data.guests !== undefined) d.guests = Math.max(0, Math.floor(num(data.guests)))
    for (const k of ['customer_name', 'customer_phone', 'delivery_address', 'rider', 'note'] as const) if (data[k] !== undefined) d[k] = String(data[k]).slice(0, k === 'delivery_address' || k === 'note' ? 300 : 120)
    if (data.service_pct !== undefined) { const v = num(data.service_pct); if (v < 0 || v > 30) throw new Error('Service charge must be 0–30%'); d.service_pct = v }
    if (data.delivery_charge !== undefined) d.delivery_charge = Math.max(0, num(data.delivery_charge))
    if (data.delivery_status !== undefined) { if (!['preparing', 'out', 'delivered', ''].includes(data.delivery_status)) throw new Error('Unknown delivery status'); d.delivery_status = data.delivery_status }
    if (data.table_id !== undefined && data.table_id) { // move to another table
      const table = await prisma.tbl_rest_table.findFirst({ where: { table_id: data.table_id, shop_id: shopId, active: true } })
      if (!table) throw new Error('Table not found')
      const busy = await prisma.tbl_rest_ticket.findFirst({ where: { table_id: data.table_id, status: 'open', NOT: { ticket_id } } })
      if (busy) throw new Error(`Table ${table.name} already has an open order.`)
      d.table_id = data.table_id
    }
    await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: d })
    notifyTicket(ticket_id)
    return { success: true, data: await loadTicket(ticket_id) }
  } catch (e) { return fail(e) }
}

export type KotPrint = { kot_no: number; ticket_no: number; order_type: string; table: string | null; waiter: string; created_at: string; items: { product_name: string; qty: number; note: string }[]; voided: { product_name: string; qty: number }[] }

/** Sends every item not yet sent to the kitchen as a new KOT. Returns what to print. */
export async function sendKot(ticket_id: number): Promise<R<{ ticket: Ticket; kot: KotPrint }>> {
  try {
    const { name, shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    await openTicketOrThrow(ticket_id)
    const items = await prisma.tbl_rest_ticket_item.findMany({ where: { ticket_id, kot_id: null, void: false } })
    if (!items.length) throw new Error('Nothing new to send to the kitchen.')
    const last = await prisma.tbl_rest_kot.findFirst({ where: { ticket: { shop_id: (await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { shop_id: true } }))!.shop_id } }, orderBy: { kot_no: 'desc' }, select: { kot_no: true } })
    const kot = await prisma.tbl_rest_kot.create({ data: { ticket_id, kot_no: (last?.kot_no || 0) + 1, created_by: name } })
    // ingredients leave stock when the kitchen presses Ready (dish made) — or at billing if it never went through the kitchen screen
    await prisma.tbl_rest_ticket_item.updateMany({ where: { item_id: { in: items.map(i => i.item_id) } }, data: { kot_id: kot.kot_id } })
    const t = await loadTicket(ticket_id)
    notifyTicket(ticket_id)
    return { success: true, data: { ticket: t, kot: { kot_no: kot.kot_no, ticket_no: t.ticket_no, order_type: t.order_type, table: t.table, waiter: name, created_at: kot.created_at.toISOString(), items: items.map(i => ({ product_name: i.product_name, qty: num(i.qty), note: i.note })), voided: [] } } }
  } catch (e) { return fail(e) }
}

/** Takes payment: the order becomes a normal sale (stock, recipes, reports, FBR/PRA) and the table is freed. */
export async function billTicket(ticket_id: number, pay: { payment_method: 'cash' | 'card' | 'easypaisa' | 'cheque'; discount: number; paid: number; customer_id?: number; waive_service?: boolean }): Promise<R<{ order: any; fbr: any; ticket: Ticket }>> {
  try {
    const { name, shopId: shopIdB } = await ctx('action:restaurant-pay')
    await openTicketOrThrow(ticket_id)
    const t = await loadTicket(ticket_id)
    const live = t.items.filter(i => !i.void && i.qty > 0)
    if (!live.length) throw new Error('This order has no items.')
    // customer: phone given (takeaway/delivery) → find or add them; otherwise the shop's walk-in customer
    let customerId = pay.customer_id || 0
    if (!customerId) {
      const digits = t.customer_phone.replace(/\D/g, '')
      if (digits.length >= 7) {
        const found = (await prisma.tbl_customer.findMany({ where: { phone: { contains: digits.slice(-7) } }, select: { customer_id: true, phone: true } })).find(c => (c.phone || '').replace(/\D/g, '').slice(-10) === digits.slice(-10))
        customerId = found?.customer_id ?? (await prisma.tbl_customer.create({ data: { customer_code: ((await prisma.tbl_customer.findFirst({ orderBy: { customer_code: 'desc' }, select: { customer_code: true } }))?.customer_code ?? 1000) + 1, customer_name: (t.customer_name || 'Customer').slice(0, 100), email: 'null', phone: t.customer_phone, address: t.delivery_address || 'null', discount: '0', shop_id: (await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { shop_id: true } }))!.shop_id } })).customer_id
      } else {
        const walkin = await prisma.tbl_customer.findFirst({ where: { customer_name: 'walkin' }, select: { customer_id: true } })
          ?? await prisma.tbl_customer.findFirst({ orderBy: { customer_id: 'asc' }, select: { customer_id: true } })
        if (!walkin) throw new Error('No walk-in customer found. Add a customer named "walkin" in Customers.')
        customerId = walkin.customer_id
      }
    }
    // claim the ticket first so two tills can't bill it twice
    const claimed = await prisma.tbl_rest_ticket.updateMany({ where: { ticket_id, status: 'open' }, data: { status: 'billing' } })
    if (!claimed.count) throw new Error('This order is already being billed.')
    // items billed without going through the kitchen (e.g. a cold drink) use their ingredients now
    const notUsed = await prisma.tbl_rest_ticket_item.findMany({ where: { ticket_id, void: false, stock_used: false }, select: { item_id: true, product_id: true, qty: true } })
    try {
      if (notUsed.length) {
        await useTicketIngredients(shopIdB, notUsed.map(i => ({ product_id: i.product_id, qty: num(i.qty) })), -1)
        await prisma.tbl_rest_ticket_item.updateMany({ where: { item_id: { in: notUsed.map(i => i.item_id) } }, data: { stock_used: true } })
      }
      const { AddOrder } = await import('@/components/OrderProcess/actions/AddOrder')
      const label = t.order_type === 'dine_in' ? `Dine-in ${t.table ?? ''}`.trim() : t.order_type === 'takeaway' ? 'Takeaway' : 'Delivery'
      const res: any = await AddOrder({
        sales_person: name, customer_id: customerId, sale_ref: `R${t.ticket_no}`,
        payment_method: pay.payment_method, paid_amount: num(pay.paid), discount: Math.max(0, num(pay.discount)),
        // one line per item+price (the same dish ordered in two rounds is one line on the bill and one stock move)
        cart: Array.from(live.reduce((m, i) => { const k = `${i.product_id}@${i.price}`; const e = m.get(k); if (e) e.qty += i.qty; else m.set(k, { product_id: i.product_id, qty: i.qty, price: i.price }); return m }, new Map<string, { product_id: number; qty: number; price: number }>()).values()),
        extra_charge: (pay.waive_service ? 0 : t.service) + t.delivery_charge,
        extra_label: [(!pay.waive_service && t.service > 0) ? `Service charge ${t.service_pct}% ${t.service.toFixed(2)}` : '', t.delivery_charge > 0 ? `Delivery charge` : ''].filter(Boolean).join(' + ') || 'Extra charge',
        note: [label, t.customer_name, t.customer_phone, t.delivery_address].filter(Boolean).join(' · '),
        rest_ticket_id: ticket_id,
      })
      if (!res?.success) throw new Error(res?.message || 'Could not save the sale')
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { status: 'billed', order_id: res.order.order_id, ...(t.order_type === 'delivery' && !t.delivery_status ? { delivery_status: 'preparing' } : {}) } })
      // a dine-in table that pays has had its food: clear it from the kitchen screen's Ready column
      if (t.order_type === 'dine_in') await prisma.tbl_rest_kot.updateMany({ where: { ticket_id, ready_at: { not: null }, served_at: null }, data: { served_at: new Date() } })
      notifyTicket(ticket_id)
      return { success: true, data: { order: res.order, fbr: res.fbr ?? null, ticket: await loadTicket(ticket_id) } }
    } catch (e) {
      if (notUsed.length) {
        await useTicketIngredients(shopIdB, notUsed.map(i => ({ product_id: i.product_id, qty: num(i.qty) })), 1).catch(() => {})
        await prisma.tbl_rest_ticket_item.updateMany({ where: { item_id: { in: notUsed.map(i => i.item_id) } }, data: { stock_used: false } }).catch(() => {})
      }
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { status: 'open' } })
      throw e
    }
  } catch (e) { return fail(e) }
}

export async function cancelTicket(ticket_id: number, reason: string): Promise<R<true>> {
  try {
    const { name, admin, shopId: shopIdC } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    await openTicketOrThrow(ticket_id)
    const sent = await prisma.tbl_rest_ticket_item.count({ where: { ticket_id, kot_id: { not: null }, void: false } })
    if (sent && !admin) throw new Error('Items were already sent to the kitchen — only the manager can cancel this order.')
    await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { status: 'cancelled', note: (reason || '').slice(0, 300) } })
    // dishes the kitchen had not finished (KOT not Ready) give their ingredients back; cooked food stays used (wastage)
    const back = await prisma.tbl_rest_ticket_item.findMany({ where: { ticket_id, void: false, stock_used: true }, select: { item_id: true, product_id: true, qty: true, kot_id: true } })
    const readyKots = new Set((await prisma.tbl_rest_kot.findMany({ where: { ticket_id, ready_at: { not: null } }, select: { kot_id: true } })).map(k => k.kot_id))
    const notCooked = back.filter(i => !i.kot_id || !readyKots.has(i.kot_id))
    if (notCooked.length) {
      await useTicketIngredients(shopIdC, notCooked.map(i => ({ product_id: i.product_id, qty: num(i.qty) })), 1)
      await prisma.tbl_rest_ticket_item.updateMany({ where: { item_id: { in: notCooked.map(i => i.item_id) } }, data: { stock_used: false } })
    }
    await logActivity({ action: 'restaurant.cancel', entityType: 'rest_ticket', entityId: ticket_id, description: `Order cancelled by ${name}${reason ? ': ' + reason : ''}` })
    notifyTicket(ticket_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── kitchen & delivery ───────────────────────────── */

export type KitchenRow = { ticket_id: number; ticket_no: number; order_type: string; table: string | null; customer_name: string; customer_phone: string; delivery_address: string; rider: string; rider_user_id: string | null; location: { lat: number; lng: number } | null; picked_at: string | null; delivered_at: string | null; cash_collected: number; status: string; delivery_status: string; total: number; created_at: string
  kots: { kot_id: number; kot_no: number; created_at: string; ready_at: string | null; items: { product_name: string; qty: number; note: string; void: boolean }[] }[] }

/** Open orders (and delivery orders still on the road) with their KOTs. */
export async function getKitchen(): Promise<R<KitchenRow[]>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant/kitchen', '/dashboard/restaurant'])
    const since = new Date(Date.now() - 24 * 3600 * 1000)
    const rows = await prisma.tbl_rest_ticket.findMany({
      where: { shop_id: shopId, OR: [{ status: 'open' }, { order_type: 'delivery', status: 'billed', delivery_status: { in: ['preparing', 'out'] }, created_at: { gte: since } }] },
      include: { items: true, kots: { orderBy: { kot_id: 'asc' } } }, orderBy: { ticket_id: 'asc' },
    })
    const tables = new Map((await prisma.tbl_rest_table.findMany({ where: { shop_id: shopId }, select: { table_id: true, name: true } })).map(t => [t.table_id, t.name]))
    return { success: true, data: rows.map(t => ({
      ticket_id: t.ticket_id, ticket_no: t.ticket_no, order_type: t.order_type, table: t.table_id ? tables.get(t.table_id) ?? null : null,
      customer_name: t.customer_name, customer_phone: t.customer_phone, delivery_address: t.delivery_address, rider: t.rider, status: t.status, delivery_status: t.delivery_status,
      rider_user_id: t.rider_user_id, location: t.delivery_lat != null && t.delivery_lng != null ? { lat: num(t.delivery_lat), lng: num(t.delivery_lng) } : null,
      picked_at: t.picked_at?.toISOString() ?? null, delivered_at: t.delivered_at?.toISOString() ?? null, cash_collected: num(t.cash_collected),
      total: ticketTotal(t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void })), num(t.delivery_charge), num(t.service_pct)), created_at: t.created_at.toISOString(),
      kots: t.kots.map(k => ({ kot_id: k.kot_id, kot_no: k.kot_no, created_at: k.created_at.toISOString(), ready_at: k.ready_at?.toISOString() ?? null, items: t.items.filter(i => i.kot_id === k.kot_id).map(i => ({ product_name: i.product_name, qty: num(i.qty), note: i.note, void: i.void })) })),
    })) }
  } catch (e) { return fail(e) }
}

/** Delivery status works on billed delivery orders too (rider out / delivered). */
export async function setDelivery(ticket_id: number, data: { delivery_status?: string; rider?: string }): Promise<R<true>> {
  try {
    await ctx(['/dashboard/restaurant/delivery', '/dashboard/restaurant'])
    const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { order_type: true, status: true } })
    if (!t || t.order_type !== 'delivery') throw new Error('Not a delivery order')
    if (t.status === 'cancelled') throw new Error('This order was cancelled.')
    const d: Record<string, string> = {}
    const extra: Record<string, unknown> = {}
    if (data.delivery_status !== undefined) {
      if (!['preparing', 'out', 'delivered'].includes(data.delivery_status)) throw new Error('Unknown status'); d.delivery_status = data.delivery_status
      if (data.delivery_status === 'out') { extra.picked_at = new Date(); await prisma.tbl_rest_kot.updateMany({ where: { ticket_id, served_at: null, ready_at: { not: null } }, data: { served_at: new Date() } }) }
      if (data.delivery_status === 'delivered') extra.delivered_at = new Date()
    }
    if (data.rider !== undefined) d.rider = data.rider.slice(0, 100)
    await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { ...d, ...extra } })
    notifyTicket(ticket_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── recipes & food cost ───────────────────────────── */

export type RecipeRow = { dish_id: number; dish: string; price: number; cost: number; costPct: number; marginPct: number; profit: number; lines: { ingredient_id: number; name: string; unit: string; qty: number; unit_cost: number; stock: number }[] }

export async function getRecipes(): Promise<R<{ dishes: RecipeRow[]; products: { id: number; name: string; unit: string; price: number; cost: number; category: string | null }[] }>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant/recipes', '/dashboard/bakery/recipes'], 'kitchen')
    const products = await prisma.tbl_product.findMany({
      where: { status: 1 },
      select: { product_id: true, product_name: true, measurement_units: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { selling_price: true, buying_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } },
      orderBy: { product_name: 'asc' },
    })
    const pm = new Map(products.map(p => [p.product_id, p]))
    const rows = await prisma.tbl_recipe.findMany({ orderBy: { recipe_id: 'asc' } })
    const dishIds = Array.from(new Set(rows.map(r => r.dish_id))).filter(id => pm.has(id))
    const dishes = dishIds.map(id => {
      const p = pm.get(id)!
      const lines = rows.filter(r => r.dish_id === id).map(r => { const ing = pm.get(r.ingredient_id); return { ingredient_id: r.ingredient_id, name: ing?.product_name ?? `#${r.ingredient_id}`, unit: ing?.measurement_units || 'pcs', qty: num(r.qty), unit_cost: num(ing?.prices[0]?.buying_price), stock: num(ing?.inventories[0]?.product_quantity) } })
      const cost = Math.round(lines.reduce((s, l) => s + l.qty * l.unit_cost, 0) * 100) / 100
      const price = num(p.prices[0]?.selling_price)
      return { dish_id: id, dish: p.product_name, price, ...foodCost(price, cost), lines }
    })
    return { success: true, data: { dishes, products: products.map(p => ({ id: p.product_id, name: p.product_name, unit: p.measurement_units || 'pcs', price: num(p.prices[0]?.selling_price), cost: num(p.prices[0]?.buying_price), category: p.category?.category_name ?? null })) } }
  } catch (e) { return fail(e) }
}

export async function saveRecipe(dish_id: number, lines: { ingredient_id: number; qty: number }[]): Promise<R<true>> {
  try {
    await ctx(['/dashboard/restaurant/recipes', '/dashboard/bakery/recipes'], 'kitchen')
    const dish = await prisma.tbl_product.findUnique({ where: { product_id: dish_id }, select: { product_id: true } })
    if (!dish) throw new Error('Dish not found')
    const clean = lines.filter(l => l.ingredient_id && num(l.qty) > 0)
    if (clean.some(l => l.ingredient_id === dish_id)) throw new Error('A dish cannot be its own ingredient.')
    const ings = await prisma.tbl_product.findMany({ where: { product_id: { in: clean.map(l => l.ingredient_id) } }, select: { product_id: true } })
    if (ings.length !== new Set(clean.map(l => l.ingredient_id)).size) throw new Error('An ingredient was not found.')
    await prisma.tbl_recipe.deleteMany({ where: { dish_id } })
    for (const l of clean) await prisma.tbl_recipe.create({ data: { dish_id, ingredient_id: l.ingredient_id, qty: num(l.qty) } })
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* Expenses and profit & loss moved to src/components/Money (every business type). */

/** For the dish cost column on the tables screen. */
export async function dishCosts(ids: number[]): Promise<R<Record<number, number>>> {
  try { const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter', '/dashboard/restaurant/kitchen']); const m = await recipesFor(ids, shopId); return { success: true, data: Object.fromEntries(Array.from(m, ([k, v]) => [k, v.cost])) } } catch (e) { return fail(e) }
}


/* ───────────────────────────── extras ───────────────────────────── */

/** Kitchen pressed "Ready" (or undo). */
export async function setKotReady(kot_id: number, ready: boolean): Promise<R<true>> {
  try {
    await ctx(['/dashboard/restaurant/kitchen', '/dashboard/restaurant'])
    const k = await prisma.tbl_rest_kot.findUnique({ where: { kot_id }, select: { ticket_id: true, ticket: { select: { status: true } } } })
    if (!k) throw new Error('KOT not found')
    if (k.ticket.status === 'cancelled') throw new Error('This order was cancelled.')
    await prisma.tbl_rest_kot.update({ where: { kot_id }, data: { ready_at: ready ? new Date() : null, ...(ready ? {} : { served_at: null }) } })
    notifyTicket(k.ticket_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/** Waiter / cashier: the ready food went to the table (or to the takeaway customer). Clears it from the kitchen screen. */
export async function markServed(ticket_id: number): Promise<R<Ticket>> {
  try {
    await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter', '/dashboard/restaurant/kitchen'])
    const n = await prisma.tbl_rest_kot.updateMany({ where: { ticket_id, ready_at: { not: null }, served_at: null }, data: { served_at: new Date() } })
    if (!n.count) throw new Error('Nothing is waiting to be served.')
    notifyTicket(ticket_id)
    return { success: true, data: await loadTicket(ticket_id) }
  } catch (e) { return fail(e) }
}

/** Joins another open order into this one (tables pushed together, or a takeaway added to a table). */
export async function mergeTickets(into_id: number, from_id: number): Promise<R<Ticket>> {
  try {
    const { name } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/waiter'])
    if (into_id === from_id) throw new Error('Pick a different order.')
    await openTicketOrThrow(into_id); await openTicketOrThrow(from_id)
    const from = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id: from_id }, select: { ticket_no: true, guests: true, delivery_charge: true } })
    await prisma.tbl_rest_ticket_item.updateMany({ where: { ticket_id: from_id }, data: { ticket_id: into_id } })
    await prisma.tbl_rest_kot.updateMany({ where: { ticket_id: from_id }, data: { ticket_id: into_id } })
    const into = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id: into_id }, select: { guests: true, delivery_charge: true } })
    await prisma.tbl_rest_ticket.update({ where: { ticket_id: into_id }, data: { guests: (into?.guests || 0) + (from?.guests || 0), delivery_charge: num(into?.delivery_charge) + num(from?.delivery_charge) } })
    await prisma.tbl_rest_ticket.update({ where: { ticket_id: from_id }, data: { status: 'cancelled', note: `Merged into order #${(await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id: into_id }, select: { ticket_no: true } }))?.ticket_no}` } })
    await logActivity({ action: 'restaurant.merge', entityType: 'rest_ticket', entityId: into_id, description: `Order #${from?.ticket_no} merged in by ${name}` })
    notifyTicket(into_id)
    return { success: true, data: await loadTicket(into_id) }
  } catch (e) { return fail(e) }
}

export type RestSettings = { service_pct: number; service_takeaway: boolean; delivery_charge: number }

export async function getRestSettings(): Promise<R<RestSettings>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant/setup', '/dashboard/restaurant'])
    const s = await prisma.tbl_rest_setting.findUnique({ where: { shop_id: shopId } })
    return { success: true, data: { service_pct: num(s?.service_pct), service_takeaway: Boolean(s?.service_takeaway), delivery_charge: num(s?.delivery_charge) } }
  } catch (e) { return fail(e) }
}

export async function saveRestSettings(d: RestSettings): Promise<R<true>> {
  try {
    const { shopId } = await needAdmin('/dashboard/restaurant/setup')
    const pct = num(d.service_pct)
    if (pct < 0 || pct > 30) throw new Error('Service charge must be between 0 and 30%.')
    const data = { service_pct: pct, service_takeaway: Boolean(d.service_takeaway), delivery_charge: Math.max(0, num(d.delivery_charge)) }
    await prisma.tbl_rest_setting.upsert({ where: { shop_id: shopId }, update: data, create: { shop_id: shopId, ...data } })
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}


/* ───────────────────────────── riders, location, WhatsApp ───────────────────────────── */

export type Rider = { id: string; name: string; email: string }

/** Riders = this shop's staff logins that have the "Rider App" permission. */
export async function getRiders(): Promise<R<Rider[]>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant', '/dashboard/restaurant/delivery', '/dashboard/restaurant/waiter'])
    const { rawPrisma } = await import('@/lib/prisma')
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { tenant_id: true } })
    const users = await rawPrisma.user.findMany({
      where: { tenant_id: shop?.tenant_id ?? -1, is_active: true, user_roles: { some: { menu_name: '/dashboard/restaurant/rider' } } },
      select: { id: true, name: true, email: true, shop_id: true }, orderBy: { name: 'asc' },
    })
    return { success: true, data: users.filter(u => !u.shop_id || u.shop_id === shopId).map(u => ({ id: u.id, name: u.name || u.email, email: u.email })) }
  } catch (e) { return fail(e) }
}

/** Give a delivery to a rider (open or already paid). */
export async function assignRider(ticket_id: number, rider_user_id: string | null): Promise<R<true>> {
  try {
    await ctx(['/dashboard/restaurant', '/dashboard/restaurant/delivery'])
    const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { order_type: true, status: true } })
    if (!t || t.order_type !== 'delivery') throw new Error('Not a delivery order')
    if (t.status === 'cancelled') throw new Error('This order was cancelled.')
    let name = ''
    if (rider_user_id) {
      const riders = await getRiders()
      const r = riders.success ? riders.data.find(x => x.id === rider_user_id) : null
      if (!r) throw new Error('Rider not found. Give the rider the “Rider App” permission in Staff.')
      name = r.name
    }
    await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { rider_user_id: rider_user_id || null, rider: name } })
    notifyTicket(ticket_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/** Link the customer opens to send their exact location (their phone's GPS) — sent to them on WhatsApp. */
export async function locationLink(ticket_id: number): Promise<R<{ url: string; whatsapp: string | null; message: string }>> {
  try {
    await ctx(['/dashboard/restaurant', '/dashboard/restaurant/delivery', '/dashboard/restaurant/rider'])
    const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { order_type: true, location_token: true, customer_name: true, customer_phone: true, ticket_no: true, shop_id: true } })
    if (!t || t.order_type !== 'delivery') throw new Error('Not a delivery order')
    let token = t.location_token
    if (!token) {
      const { randomBytes } = await import('node:crypto')
      token = randomBytes(15).toString('base64url')
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { location_token: token } })
    }
    const { appUrl } = await import('@/lib/appUrl')
    const shop = await prisma.tbl_business_profile.findFirst({ where: { shop_id: t.shop_id }, select: { company_name: true } })
    const url = `${appUrl()}/l/${token}`
    const message = `Assalam o Alaikum ${t.customer_name || ''}! Thank you for your order #${t.ticket_no} from ${shop?.company_name || 'us'}. Please tap this link and press "Send my location" so our rider can reach you quickly: ${url}`
    return { success: true, data: { url, message, whatsapp: whatsappUrl(t.customer_phone, message) } }
  } catch (e) { return fail(e) }
}

export type RiderJob = { ticket_id: number; ticket_no: number; customer_name: string; customer_phone: string; delivery_address: string; location: { lat: number; lng: number } | null
  status: string; delivery_status: string; total: number; to_collect: number; picked_at: string | null; delivered_at: string | null; cash_collected: number; items: string; whatsapp: string | null; created_at: string }

/** Rider App: my deliveries (today's, and anything not delivered yet). */
export async function riderJobs(): Promise<R<{ jobs: RiderJob[]; cashToHandIn: number }>> {
  try {
    await ctx('/dashboard/restaurant/rider')
    const s = await getServerSession(authOptions)
    const me = (s?.user as { id?: string } | undefined)?.id
    const since = new Date(Date.now() - 18 * 3600_000)
    const rows = await prisma.tbl_rest_ticket.findMany({
      where: { rider_user_id: me ?? '-', order_type: 'delivery', status: { in: ['open', 'billed'] }, OR: [{ delivery_status: { not: 'delivered' } }, { delivered_at: { gte: since } }] },
      include: { items: true }, orderBy: { ticket_id: 'desc' },
    })
    const orders = await prisma.tbl_order.findMany({ where: { order_id: { in: rows.map(r => r.order_id!).filter(Boolean) } }, select: { order_id: true, payment_method: true } })
    const paidBy = new Map(orders.map(o => [o.order_id, o.payment_method]))
    const jobs = rows.map(t => {
      const total = ticketTotal(t.items.map(i => ({ product_id: i.product_id, qty: num(i.qty), price: num(i.price), void: i.void })), num(t.delivery_charge), num(t.service_pct))
      const method = t.order_id ? paidBy.get(t.order_id) : null
      const toCollect = !method || method === 'cash' || method === 'pending' ? total : 0 // cash on delivery unless paid by card/wallet
      return {
        ticket_id: t.ticket_id, ticket_no: t.ticket_no, customer_name: t.customer_name, customer_phone: t.customer_phone, delivery_address: t.delivery_address,
        location: t.delivery_lat != null && t.delivery_lng != null ? { lat: num(t.delivery_lat), lng: num(t.delivery_lng) } : null,
        status: t.status, delivery_status: t.delivery_status, total, to_collect: toCollect, picked_at: t.picked_at?.toISOString() ?? null, delivered_at: t.delivered_at?.toISOString() ?? null,
        cash_collected: num(t.cash_collected), items: t.items.filter(i => !i.void).map(i => `${num(i.qty)} × ${i.product_name}`).join(', '),
        whatsapp: whatsappUrl(t.customer_phone, `Assalam o Alaikum, I am your rider for order #${t.ticket_no}. I am on my way.`), created_at: t.created_at.toISOString(),
      }
    })
    const cashToHandIn = Math.round(rows.filter(r => r.delivery_status === 'delivered' && !r.cash_settled).reduce((a, r) => a + num(r.cash_collected), 0) * 100) / 100
    return { success: true, data: { jobs, cashToHandIn } }
  } catch (e) { return fail(e) }
}

/** Rider: "Picked up" or "Delivered" (with the cash collected). Only for the rider's own deliveries. */
export async function riderUpdate(ticket_id: number, action: 'picked' | 'delivered', cash?: number): Promise<R<true>> {
  try {
    await ctx('/dashboard/restaurant/rider')
    const s = await getServerSession(authOptions)
    const me = (s?.user as { id?: string } | undefined)?.id
    const t = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { rider_user_id: true, status: true, delivery_status: true } })
    if (!t || !me || t.rider_user_id !== me) throw new Error('This delivery is not assigned to you.')
    if (t.status === 'cancelled') throw new Error('This order was cancelled — bring it back to the shop.')
    if (action === 'picked') await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'out', picked_at: new Date() } })
    else {
      if (t.delivery_status === 'delivered') throw new Error('Already marked delivered.')
      const c = Math.max(0, num(cash))
      const st = await prisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { status: true } })
      if (st?.status === 'open') await billDeliveryOnDoor(ticket_id, 'cash', c, (s?.user?.name || s?.user?.email || 'Rider') as string)
      await prisma.tbl_rest_ticket.update({ where: { ticket_id }, data: { delivery_status: 'delivered', delivered_at: new Date(), cash_collected: c } })
    }
    notifyTicket(ticket_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

export type RiderCash = { rider_user_id: string; rider: string; deliveries: number; cash: number }

/** Cash each rider still has to hand in (delivered, not yet settled). */
export async function riderCash(): Promise<R<RiderCash[]>> {
  try {
    const { shopId } = await ctx(['/dashboard/restaurant/delivery', '/dashboard/restaurant'])
    const rows = await prisma.tbl_rest_ticket.findMany({ where: { shop_id: shopId, order_type: 'delivery', delivery_status: 'delivered', cash_settled: false, rider_user_id: { not: null } }, select: { rider_user_id: true, rider: true, cash_collected: true } })
    const m = new Map<string, RiderCash>()
    for (const r of rows) { const k = r.rider_user_id!; const v = m.get(k) || { rider_user_id: k, rider: r.rider, deliveries: 0, cash: 0 }; v.deliveries++; v.cash = Math.round((v.cash + num(r.cash_collected)) * 100) / 100; m.set(k, v) }
    return { success: true, data: Array.from(m.values()) }
  } catch (e) { return fail(e) }
}

export async function settleRider(rider_user_id: string): Promise<R<number>> {
  try {
    const { shopId, name } = await ctx(['/dashboard/restaurant/delivery', '/dashboard/restaurant'])
    // older deliveries marked delivered but never billed: make them sales now, so the cash shows as income
    const unbilled = await prisma.tbl_rest_ticket.findMany({ where: { shop_id: shopId, rider_user_id, delivery_status: 'delivered', cash_settled: false, status: 'open' }, select: { ticket_id: true, cash_collected: true } })
    for (const u of unbilled) await billDeliveryOnDoor(u.ticket_id, 'cash', num(u.cash_collected), name)
    const r = await prisma.tbl_rest_ticket.updateMany({ where: { shop_id: shopId, rider_user_id, delivery_status: 'delivered', cash_settled: false }, data: { cash_settled: true } })
    await logActivity({ action: 'restaurant.rider_settle', entityType: 'rest_ticket', entityId: 0, description: `Rider cash received for ${r.count} deliveries (by ${name})` })
    notifyMine(['dispatch', 'rider', 'live'])
    return { success: true, data: r.count }
  } catch (e) { return fail(e) }
}
