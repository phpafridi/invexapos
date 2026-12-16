// Shared refund maths. A refund is valued at what the customer actually paid for the
// returned items: the order's discount (and tax) is spread across every line in
// proportion to its list value. An item listed at 2600 in a sale that came to 100
// therefore refunds 100, not 2600.

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

/** Paid value of returned lines, capped at what is still refundable on the order. */
export function refundValue(
  order: { sub_total: number; grand_total: number; refunded_total?: number },
  lines: { qty: number; unit_price: number }[],
): number {
  const listValue = lines.reduce((s, l) => s + Number(l.qty) * Number(l.unit_price), 0)
  const sub = Number(order.sub_total), grand = Number(order.grand_total)
  const ratio = sub > 0 ? grand / sub : 1
  const remaining = Math.max(0, grand - Number(order.refunded_total || 0))
  return round2(Math.min(remaining, Math.max(0, listValue * ratio)))
}

export const STATUS = { PENDING: 0, COMPLETED: 2, REFUNDED: 3, EXCHANGED: 4 } as const

/** Display status for a sale, taking refunds into account. */
export function saleStatus(order: { order_status: number; grand_total: number; refunded_total?: number }):
  { key: 'pending' | 'cancelled' | 'completed' | 'partial' | 'refunded' | 'exchanged'; label: string; cls: string } {
  const refunded = Number(order.refunded_total || 0)
  const grand = Number(order.grand_total)
  if (order.order_status === 3 || (refunded > 0 && refunded >= grand - 0.01)) return { key: 'refunded', label: 'Refunded', cls: 'label-danger' }
  if (refunded > 0) return { key: 'partial', label: 'Partially Refunded', cls: 'label-warning' }
  if (order.order_status === 4) return { key: 'exchanged', label: 'Exchanged', cls: 'label-info' }
  if (order.order_status === 0) return { key: 'pending', label: 'Pending', cls: 'label-default' }
  if (order.order_status === 1) return { key: 'cancelled', label: 'Cancelled', cls: 'label-danger' }
  return { key: 'completed', label: 'Completed', cls: 'label-success' }
}

export const netTotal = (o: { grand_total: number; refunded_total?: number }) =>
  round2(Number(o.grand_total) - Number(o.refunded_total || 0))

export const REFUND_METHOD_LABEL: Record<string, string> = {
  cash: 'Cash', card: 'Card', bank_transfer: 'Bank Transfer', easypaisa: 'Easypaisa', jazzcash: 'JazzCash', store_credit: 'Store Credit',
}
