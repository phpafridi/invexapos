import { prisma } from '@/lib/prisma'

export type ExchangeEffect = {
  /** Discount given on the replacement goods (money the shop gave up). */
  discount: number
  /** Cost of the goods that came back in exchanges (they're in stock again). */
  costBack: number
  /** Cost of the goods handed out in exchanges. */
  costOut: number
  /** Selling value of the goods that came back / went out (list prices). */
  valueBack: number
  valueOut: number
  /**
   * How much the sale's value changed: new items − discount − returned items. Zero when the discount evened the
   * exchange out (returned 3,000; new item 5,000 − 2,000 discount = 3,000 → the sale is still worth 3,000).
   */
  diff: number
  /** money settled for the difference (+ customer paid extra, − given back); already in the sale's refunded_total */
  balance: number
  count: number
}

const empty = (): ExchangeEffect => ({ discount: 0, costBack: 0, costOut: 0, valueBack: 0, valueOut: 0, diff: 0, balance: 0, count: 0 })

/**
 * What exchanges did to each sale. The discount only balances the exchange — it is never taken off the sale. The
 * sale's value moves by `diff` (new items − discount − returned items), its cost by costOut − costBack (the item that
 * came back is valued at what it cost on the original sale, the replacement at the shop's buying price).
 */
export async function exchangeEffects(orderIds: number[]): Promise<Map<number, ExchangeEffect>> {
  const out = new Map<number, ExchangeEffect>()
  const ids = [...new Set(orderIds.filter(n => Number.isInteger(n) && n > 0))]
  if (!ids.length) return out
  const rets = await prisma.tbl_return.findMany({
    where: { order_id: { in: ids }, return_type: 'exchange' },
    select: {
      order_id: true, shop_id: true, exchange_discount: true, exchange_balance: true,
      items: { select: { product_id: true, qty: true, sub_total: true, item_type: true } },
    },
  })
  if (!rets.length) return out
  const exOrders = [...new Set(rets.map(r => r.order_id))]
  const lines = await prisma.tbl_order_details.findMany({ where: { order_id: { in: exOrders } }, select: { order_id: true, product_id: true, buying_price: true } })
  const lineCost = new Map(lines.map(l => [`${l.order_id}:${l.product_id}`, Number(l.buying_price)]))
  const outIds = [...new Set(rets.flatMap(r => r.items.filter(i => i.item_type === 'exchange').map(i => i.product_id)))]
  const prices = outIds.length ? await prisma.tbl_product_price.findMany({ where: { product_id: { in: outIds } }, select: { product_id: true, shop_id: true, buying_price: true } }) : []
  const buyAt = (pid: number, shop: number) => {
    const own = prices.find(p => p.product_id === pid && p.shop_id === shop) || prices.find(p => p.product_id === pid)
    return own ? Number(own.buying_price) : 0
  }
  for (const r of rets) {
    const e = out.get(r.order_id) || empty()
    e.count++
    e.discount += Number(r.exchange_discount) || 0
    e.balance += Number(r.exchange_balance) || 0
    for (const i of r.items) {
      const q = Number(i.qty)
      if (i.item_type === 'exchange') { e.costOut += q * buyAt(i.product_id, r.shop_id); e.valueOut += Number(i.sub_total) }
      else { e.costBack += q * (lineCost.get(`${r.order_id}:${i.product_id}`) ?? buyAt(i.product_id, r.shop_id)); e.valueBack += Number(i.sub_total) }
    }
    out.set(r.order_id, e)
  }
  for (const e of out.values()) {
    // what the sale's refunded_total doesn't already show: the money settled for the difference is in there
    e.diff = e.valueOut - e.discount - e.valueBack - e.balance
    for (const k of ['discount', 'costBack', 'costOut', 'valueBack', 'valueOut', 'diff', 'balance'] as const) e[k] = Math.round(e[k] * 100) / 100
  }
  return out
}
