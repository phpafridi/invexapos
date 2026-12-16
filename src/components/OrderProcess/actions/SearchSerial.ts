'use server'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeWhere } from '@/lib/getShopScope'

export type SerialHit = { order_id: number; order_number: string; order_date: string; customer_name: string; customer_phone: string; product_name: string; serial_no: string; warranty_until: string | null; in_warranty: boolean | null; days_left: number | null; refunded: boolean }

/** Electronics: find a sale by IMEI / serial number (or part of it, at least 4 characters). */
export async function SearchSerial(q: string): Promise<SerialHit[]> {
  const term = String(q || '').replace(/\s+/g, '').trim()
  if (term.length < 4) return []
  const scope = await getShopScope()
  const rows = await prisma.tbl_order_details.findMany({
    where: { serial_no: { contains: term }, order: { ...scopeWhere(scope) } },
    include: { order: { select: { order_id: true, order_number: true, order_no: true, order_date: true, customer_name: true, customer_phone: true, order_status: true } } },
    orderBy: { order_details_id: 'desc' }, take: 50,
  })
  const today = new Date(); today.setHours(0, 0, 0, 0)
  return rows.map(r => {
    const w = r.warranty_until
    const days = w ? Math.round((w.getTime() - today.getTime()) / 86400000) : null
    return {
      order_id: r.order.order_id, order_number: r.order.order_number || `ORD-${r.order.order_no}`, order_date: r.order.order_date.toISOString(),
      customer_name: r.order.customer_name, customer_phone: r.order.customer_phone || '', product_name: r.product_name, serial_no: r.serial_no || '',
      warranty_until: w ? w.toISOString().slice(0, 10) : null, in_warranty: days === null ? null : days >= 0, days_left: days, refunded: r.order.order_status === 3,
    }
  })
}
