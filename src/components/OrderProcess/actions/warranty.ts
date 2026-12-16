'use server'
// Warranty Check (find a sold item by serial, invoice no. or customer phone) and Warranty Claims
// (faulty item received → sent to company → ready → returned to the customer).

import { prisma } from '@/lib/prisma'
import { getShopScope, scopeWhere, scopeShopIdForWrite } from '@/lib/getShopScope'
import { sessionHasPermission } from '@/lib/serverPermissions'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { logActivity } from '@/lib/auditLog'
import { warrantyStatus, nextClaimNo, nextStatuses, CLAIM_STATUS, CLAIM_ACTIONS, CLAIM_STATUS_LABEL, type ClaimStatus, type ClaimAction } from '@/lib/warranty'

type R<T> = { success: true; data: T } | { success: false; message: string }
const fail = (e: unknown): { success: false; message: string } => ({ success: false, message: e instanceof Error ? e.message : String(e) })
const num = (v: unknown) => Number(v ?? 0)
const ymd = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null)

async function guard() {
  if (!(await sessionHasPermission('/dashboard/order-process/warranty')) && !(await sessionHasPermission('/dashboard/order-process/manage-invoice')))
    throw new Error('You do not have permission for warranty. Ask the owner (Staff → permissions → Warranty Check & Claims).')
  const s = await getServerSession(authOptions)
  return { scope: await getShopScope(), by: (s?.user?.name || s?.user?.email || 'Staff') as string }
}

export type WarrantyHit = {
  order_details_id: number; order_id: number; order_number: string; order_date: string; customer_name: string; customer_phone: string
  product_name: string; serial_no: string; warranty_label: string; warranty_until: string | null; warranty_terms: string
  in_warranty: boolean | null; days_left: number | null; refunded: boolean; instalment_plan: string | null; open_claim: string | null; claims: number
}

async function toHits(rows: any[]): Promise<WarrantyHit[]> {
  const ids = rows.map(r => r.order_details_id)
  const claims = ids.length ? await prisma.tbl_warranty_claim.findMany({ where: { order_details_id: { in: ids } }, select: { order_details_id: true, claim_no: true, status: true } }) : []
  const plans = rows.length ? await prisma.tbl_instalment_plan.findMany({ where: { order_id: { in: Array.from(new Set(rows.map(r => r.order_id))) } }, select: { order_id: true, plan_no: true } }).catch(() => []) : []
  const planOf = new Map(plans.map(p => [p.order_id, p.plan_no]))
  return rows.map(r => {
    const w = warrantyStatus(r.warranty_until)
    const mine = claims.filter(c => c.order_details_id === r.order_details_id)
    const open = mine.find(c => !['returned', 'rejected'].includes(c.status))
    return {
      order_details_id: r.order_details_id, order_id: r.order.order_id, order_number: r.order.order_number || `ORD-${r.order.order_no}`, order_date: r.order.order_date.toISOString(),
      customer_name: r.order.customer_name, customer_phone: /\d{5}/.test(r.order.customer_phone || '') ? r.order.customer_phone : '', product_name: r.product_name, serial_no: r.serial_no || '',
      warranty_label: r.warranty_label || (r.warranty_until ? 'warranty' : ''), warranty_until: ymd(r.warranty_until), warranty_terms: r.warranty_until ? r.product?.warranty_terms || '' : '',
      in_warranty: w.covered, days_left: w.daysLeft, refunded: r.order.order_status === 3, instalment_plan: planOf.get(r.order_id) ?? null,
      open_claim: open?.claim_no ?? null, claims: mine.length,
    }
  })
}

const LINE_INCLUDE = {
  order: { select: { order_id: true, order_number: true, order_no: true, order_date: true, customer_name: true, customer_phone: true, order_status: true } },
  product: { select: { warranty_terms: true } },
} as const

/** Search sold items that have a warranty or a serial: by IMEI / serial, invoice number or customer phone. */
export async function SearchWarranty(q: string): Promise<R<WarrantyHit[]>> {
  try {
    const { scope } = await guard()
    const raw = String(q || '').trim()
    const term = raw.replace(/\s+/g, '')
    if (term.length < 3) return { success: true, data: [] }
    const digits = term.replace(/\D/g, '')
    const phoneTail = digits.length >= 7 ? digits.slice(-7) : null
    const rows = await prisma.tbl_order_details.findMany({
      where: {
        order: { ...scopeWhere(scope) },
        OR: [{ warranty_until: { not: null } }, { serial_no: { not: null } }],
        AND: [{ OR: [
          { serial_no: { contains: term } },
          { order: { order_number: { contains: raw } } },
          ...(/^\d+$/.test(term) && term.length <= 9 ? [{ order: { order_no: Number(term) } }] : []),
          ...(phoneTail ? [{ order: { customer_phone: { contains: phoneTail } } }] : []),
        ] }],
      },
      include: LINE_INCLUDE, orderBy: { order_details_id: 'desc' }, take: 60,
    })
    return { success: true, data: await toHits(rows) }
  } catch (e) { return fail(e) }
}

/** One sold line (to start a claim from an invoice or an instalment plan). */
export async function GetWarrantyLine(order_details_id: number): Promise<R<WarrantyHit>> {
  try {
    const { scope } = await guard()
    const row = await prisma.tbl_order_details.findFirst({ where: { order_details_id, order: { ...scopeWhere(scope) } }, include: LINE_INCLUDE })
    if (!row) throw new Error('Sale line not found')
    return { success: true, data: (await toHits([row]))[0] }
  } catch (e) { return fail(e) }
}

export type Claim = {
  claim_id: number; claim_no: string; order_id: number | null; order_number: string; product_name: string; serial_no: string; customer_name: string; customer_phone: string
  warranty_label: string; warranty_until: string | null; in_warranty: boolean; problem: string; item_condition: string; action: ClaimAction; status: ClaimStatus
  sent_to: string; resolution: string; replacement_serial: string; from_stock: boolean; charges: number; received_by: string
  created_at: string; sent_at: string | null; ready_at: string | null; closed_at: string | null; whatsapp: string | null; next: ClaimStatus[]
}

function wa(phone: string, text: string): string | null {
  let d = String(phone || '').replace(/\D/g, '')
  if (d.startsWith('0')) d = '92' + d.slice(1)
  return d.length >= 10 ? `https://wa.me/${d}?text=${encodeURIComponent(text)}` : null
}

async function shopName(shopId: number) {
  const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: shopId }, select: { company_name: true } })
  return p?.company_name || 'our shop'
}

function toClaim(c: any, shop: string): Claim {
  const msg = c.status === 'ready'
    ? `Assalam o Alaikum ${c.customer_name || ''}, your ${c.product_name} (claim ${c.claim_no}) is ready at ${shop}. Please collect it. Thank you!`
    : `Assalam o Alaikum ${c.customer_name || ''}, about your ${c.product_name} (claim ${c.claim_no}) at ${shop}: ${CLAIM_STATUS_LABEL[c.status as ClaimStatus]}.`
  return {
    claim_id: c.claim_id, claim_no: c.claim_no, order_id: c.order_id, order_number: c.order_number, product_name: c.product_name, serial_no: c.serial_no,
    customer_name: c.customer_name, customer_phone: c.customer_phone, warranty_label: c.warranty_label, warranty_until: ymd(c.warranty_until), in_warranty: c.in_warranty,
    problem: c.problem, item_condition: c.item_condition, action: c.action, status: c.status, sent_to: c.sent_to, resolution: c.resolution,
    replacement_serial: c.replacement_serial, from_stock: c.from_stock, charges: num(c.charges), received_by: c.received_by,
    created_at: c.created_at.toISOString(), sent_at: c.sent_at?.toISOString() ?? null, ready_at: c.ready_at?.toISOString() ?? null, closed_at: c.closed_at?.toISOString() ?? null,
    whatsapp: wa(c.customer_phone, msg), next: nextStatuses(c.status),
  }
}

/** Customer brought a faulty item back: register the claim (works out of warranty too — then it is a paid repair). */
export async function CreateClaim(d: { order_details_id?: number | null; product_name?: string; serial_no?: string; customer_name?: string; customer_phone?: string; problem: string; item_condition?: string; action: ClaimAction }): Promise<R<Claim>> {
  try {
    const { scope, by } = await guard()
    const shopId = scopeShopIdForWrite(scope)
    const problem = String(d.problem || '').trim().slice(0, 500)
    if (problem.length < 3) throw new Error('Write what is wrong with the item.')
    const action: ClaimAction = (CLAIM_ACTIONS as readonly string[]).includes(d.action) ? d.action : 'repair'
    let base: Partial<Claim> & { product_id?: number | null; order_details_id?: number | null; warranty_until_d?: Date | null } = {}
    if (d.order_details_id) {
      const row = await prisma.tbl_order_details.findFirst({ where: { order_details_id: d.order_details_id, order: { ...scopeWhere(scope) } }, include: LINE_INCLUDE })
      if (!row) throw new Error('Sale line not found')
      const open = await prisma.tbl_warranty_claim.findFirst({ where: { order_details_id: row.order_details_id, status: { notIn: ['returned', 'rejected'] } }, select: { claim_no: true } })
      if (open) throw new Error(`This item already has an open claim (${open.claim_no}).`)
      const w = warrantyStatus(row.warranty_until)
      base = { order_details_id: row.order_details_id, order_id: row.order.order_id, order_number: row.order.order_number || `ORD-${row.order.order_no}`, product_id: row.product_id,
        product_name: row.product_name, serial_no: row.serial_no || '', customer_name: row.order.customer_name, customer_phone: /\d{5}/.test(row.order.customer_phone || '') ? row.order.customer_phone! : '',
        warranty_label: row.warranty_label || '', warranty_until_d: row.warranty_until, in_warranty: w.covered === true }
    } else {
      // item not found in the system (e.g. sold before the shop started using the app)
      const name = String(d.product_name || '').trim()
      if (!name) throw new Error('Choose the sold item, or type the product name.')
      base = { product_name: name.slice(0, 200), serial_no: String(d.serial_no || '').trim().slice(0, 300), customer_name: String(d.customer_name || '').trim().slice(0, 120), customer_phone: String(d.customer_phone || '').trim().slice(0, 30), in_warranty: false }
    }
    const last = await prisma.tbl_warranty_claim.findFirst({ where: { shop_id: shopId }, orderBy: { claim_id: 'desc' }, select: { claim_no: true } })
    const c = await prisma.tbl_warranty_claim.create({ data: {
      shop_id: shopId, claim_no: nextClaimNo(last?.claim_no), order_id: base.order_id ?? null, order_details_id: base.order_details_id ?? null, order_number: base.order_number || '',
      product_id: base.product_id ?? null, product_name: base.product_name!, serial_no: base.serial_no || '', customer_name: base.customer_name || '', customer_phone: base.customer_phone || '',
      warranty_label: base.warranty_label || '', warranty_until: base.warranty_until_d ?? null, in_warranty: Boolean(base.in_warranty),
      problem, item_condition: String(d.item_condition || '').trim().slice(0, 300), action, status: 'received', received_by: by,
    } })
    await logActivity({ action: 'warranty.claim', entityType: 'warranty_claim', entityId: c.claim_id, description: `Warranty claim ${c.claim_no}: ${c.product_name}${c.serial_no ? ` (${c.serial_no})` : ''} — ${problem}`, shopIdOverride: shopId })
    return { success: true, data: toClaim(c, await shopName(shopId)) }
  } catch (e) { return fail(e) }
}

export async function ListClaims(status: 'open' | 'all' | ClaimStatus = 'open', q = ''): Promise<R<{ claims: Claim[]; counts: Record<string, number> }>> {
  try {
    const { scope } = await guard()
    const s = String(q || '').trim()
    const where: any = { ...scopeWhere(scope) }
    if (status === 'open') where.status = { in: ['received', 'sent', 'ready'] }
    else if (status !== 'all') where.status = status
    if (s) where.OR = [{ claim_no: { contains: s } }, { serial_no: { contains: s } }, { customer_phone: { contains: s.replace(/\D/g, '').slice(-7) || s } }, { customer_name: { contains: s } }, { product_name: { contains: s } }, { order_number: { contains: s } }]
    const rows = await prisma.tbl_warranty_claim.findMany({ where, orderBy: { claim_id: 'desc' }, take: 200 })
    const grouped = await prisma.tbl_warranty_claim.groupBy({ by: ['status'], where: { ...scopeWhere(scope) }, _count: { _all: true } })
    const counts: Record<string, number> = Object.fromEntries(CLAIM_STATUS.map(x => [x, 0]))
    for (const g of grouped) counts[g.status] = g._count._all
    const shop = scope.shopId ? await shopName(scope.shopId) : 'our shop'
    return { success: true, data: { claims: rows.map(r => toClaim(r, shop)), counts } }
  } catch (e) { return fail(e) }
}

export async function GetClaim(claim_id: number): Promise<R<Claim & { business: { name: string; address: string; phone: string } }>> {
  try {
    const { scope } = await guard()
    const c = await prisma.tbl_warranty_claim.findFirst({ where: { claim_id, ...scopeWhere(scope) } })
    if (!c) throw new Error('Claim not found')
    const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: c.shop_id }, select: { company_name: true, address: true, phone: true } })
    return { success: true, data: { ...toClaim(c, p?.company_name || 'our shop'), business: { name: p?.company_name || '', address: p?.address || '', phone: p?.phone || '' } } }
  } catch (e) { return fail(e) }
}

/** Move a claim on: sent to company → ready → given back (or refused). A replacement can come out of the shop's stock. */
export async function UpdateClaim(claim_id: number, d: { status: ClaimStatus; sent_to?: string; resolution?: string; replacement_serial?: string; from_stock?: boolean; charges?: number }): Promise<R<Claim>> {
  try {
    const { scope, by } = await guard()
    const c = await prisma.tbl_warranty_claim.findFirst({ where: { claim_id, ...scopeWhere(scope) } })
    if (!c) throw new Error('Claim not found')
    if (!nextStatuses(c.status as ClaimStatus).includes(d.status)) throw new Error(`A claim that is “${CLAIM_STATUS_LABEL[c.status as ClaimStatus]}” cannot be moved to “${CLAIM_STATUS_LABEL[d.status]}”.`)
    const now = new Date()
    const data: any = { status: d.status }
    if (d.status === 'sent') { data.sent_to = String(d.sent_to || '').trim().slice(0, 120); data.sent_at = now; if (!data.sent_to) throw new Error('Where did you send it? (company / service centre name)') }
    if (d.status === 'ready') data.ready_at = now
    if (d.resolution !== undefined) data.resolution = String(d.resolution || '').trim().slice(0, 300)
    if (d.charges !== undefined) data.charges = Math.max(0, num(d.charges))
    if (d.status === 'rejected' && !data.resolution) throw new Error('Write why the claim was refused (e.g. water damage).')
    if (d.status === 'returned') {
      data.closed_at = now
      if (d.replacement_serial !== undefined) data.replacement_serial = String(d.replacement_serial || '').trim().slice(0, 120)
      if (c.action === 'replace' && d.from_stock && !c.from_stock) {
        if (!c.product_id) throw new Error('This claim is not linked to a product in your stock.')
        const inv = await prisma.tbl_inventory.findFirst({ where: { product_id: c.product_id, shop_id: c.shop_id } })
        if (!inv || num(inv.product_quantity) < 1) throw new Error('No stock of this product to give as a replacement.')
        await prisma.tbl_inventory.update({ where: { inventory_id: inv.inventory_id }, data: { product_quantity: { decrement: 1 } } })
        data.from_stock = true
      }
    }
    if (d.status === 'rejected') data.closed_at = now
    const u = await prisma.tbl_warranty_claim.update({ where: { claim_id }, data })
    await logActivity({ action: 'warranty.claim_update', entityType: 'warranty_claim', entityId: claim_id, description: `Claim ${c.claim_no} → ${CLAIM_STATUS_LABEL[d.status]} by ${by}${data.from_stock ? ' (replacement taken from stock)' : ''}`, shopIdOverride: c.shop_id })
    return { success: true, data: toClaim(u, await shopName(c.shop_id)) }
  } catch (e) { return fail(e) }
}
