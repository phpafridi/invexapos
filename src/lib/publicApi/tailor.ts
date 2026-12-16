import { STATUS_LABELS } from '../tailorStatusLabels'

export const TAILOR_STATUSES = ['received', 'in_process', 'ready', 'delivered', 'cancelled'] as const

export type TailorQuery = { email?: string; phone?: string; orderNumber?: string; status?: string; limit: number; cursor?: number }

/** Validates query parameters. Returns {error} with a customer-safe message, or the cleaned query. */
export function parseTailorQuery(sp: URLSearchParams): { query: TailorQuery } | { error: string; field: string } {
  const email = sp.get('email')?.trim().toLowerCase() || undefined
  const phone = sp.get('phone')?.trim() || undefined
  const orderNumber = sp.get('order_number')?.trim() || undefined
  const status = sp.get('status')?.trim() || undefined

  if (!email && !phone && !orderNumber) return { error: 'Provide at least one of: email, phone, order_number', field: 'email' }
  if (email && !/^[^@\s]{1,64}@[^@\s]{1,255}\.[^@\s]{2,}$/.test(email)) return { error: 'email is not a valid email address', field: 'email' }
  if (phone && phoneCandidates(phone).length === 0) return { error: 'phone must contain 10-13 digits', field: 'phone' }
  if (orderNumber && !/^[A-Za-z0-9._-]{3,30}$/.test(orderNumber)) return { error: 'order_number is not valid', field: 'order_number' }
  if (status && !(TAILOR_STATUSES as readonly string[]).includes(status)) return { error: `status must be one of: ${TAILOR_STATUSES.join(', ')}`, field: 'status' }

  const limitRaw = sp.get('limit')
  let limit = 20
  if (limitRaw !== null) {
    limit = Number(limitRaw)
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) return { error: 'limit must be a whole number from 1 to 50', field: 'limit' }
  }
  const cursorRaw = sp.get('cursor')
  let cursor: number | undefined
  if (cursorRaw !== null) {
    cursor = Number(cursorRaw)
    if (!Number.isInteger(cursor) || cursor < 1) return { error: 'cursor is not valid', field: 'cursor' }
  }
  return { query: { email, phone, orderNumber, status, limit, cursor } }
}

/**
 * Pakistani numbers are written many ways (0300-1234567, +92 300 1234567, 923001234567).
 * Returns every spelling we might have stored, or [] if it isn't a plausible number.
 */
export function phoneCandidates(input: string): string[] {
  const digits = input.replace(/\D/g, '')
  if (digits.length < 10 || digits.length > 13) return []
  const last10 = digits.slice(-10)
  return [...new Set([input.trim(), digits, `0${last10}`, `92${last10}`, `+92${last10}`, `0${last10.slice(0, 3)}-${last10.slice(3)}`, last10])]
}

type OrderRow = {
  order_number: string; garment_type: string; quantity: number; status: string; order_date: Date; promised_date: Date | null
  ready_date: Date | null; delivered_date: Date | null; price: unknown; advance_paid: unknown
  delivery_method: string | null; tracking_note: string | null; shop: { shop_name: string }
}
const iso = (d: Date | null) => (d ? d.toISOString() : null)
const money = (v: unknown) => Math.round(Number(v) * 100) / 100

/** The ONLY fields ever exposed publicly. Internal ids, staff names, notes and addresses are deliberately absent. */
export function toPublicOrder(o: OrderRow) {
  const total = money(o.price), advance = money(o.advance_paid)
  return {
    order_number: o.order_number,
    status: o.status,
    status_label: STATUS_LABELS[o.status] || o.status,
    garment_type: o.garment_type,
    quantity: o.quantity,
    shop: o.shop.shop_name,
    ordered_at: iso(o.order_date),
    promised_date: o.promised_date ? o.promised_date.toISOString().slice(0, 10) : null,
    ready_at: iso(o.ready_date),
    delivered_at: iso(o.delivered_date),
    amount: { total, advance_paid: advance, balance_due: Math.max(0, Math.round((total - advance) * 100) / 100) },
    delivery: { method: o.delivery_method, tracking_note: o.tracking_note },
  }
}
