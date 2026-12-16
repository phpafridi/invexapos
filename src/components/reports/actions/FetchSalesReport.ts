'use server'

import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { getShopScope, scopeShopIds } from '@/lib/getShopScope'
import { exchangeEffects } from '@/lib/exchanges'

export interface SalesReportRow {
  id: number
  invoiceDate: Date
  invoiceNo: string | null
  buyingCost: number
  sellingCost: number
  tax: number
  discount: number
  grandTotal: number      // after refunds
  refunded: number
  exchangeDiscount: number // discount given on exchanges of this sale
  profit: number          // after refunds and exchanges
  shopName?: string
  orderId: number
  orderNo?: string | null
}

export interface RefundRow {
  returnId: number
  returnNo: number
  date: Date
  orderId: number
  orderNo: string
  invoiceNo: string | null
  items: string
  method: string
  itemsValue: number    // list value of the returned items
  saleDiscount: number  // their share of the sale's discount
  deduction: number     // kept back when refunding
  amount: number
  shopName: string
}

export default async function FetchSalesReport(
  startDate: string,
  endDate: string
): Promise<SalesReportRow[]> {
  const start = new Date(startDate)
  start.setHours(0, 0, 0, 0)
  const end = new Date(endDate)
  end.setHours(23, 59, 59, 999)

  const scope = await getShopScope()
  const allShops = scope.isSuperAdmin || scope.shopId === null
  // raw SQL is not tenant-scoped: Head Office sees every shop of ITS account, never other customers
  const ids = Prisma.join(await scopeShopIds(scope))

  // Fully refunded sales (status 3, invoice voided) drop out; partly refunded ones
  // stay in at their after-refund value.
  const invoices: any[] = allShops
    ? await prisma.$queryRaw`
        SELECT
          i.invoice_id,
          i.invoice_date,
          i.invoice_no,
          i.invoice_number,
          o.order_id,
          CAST(o.grand_total     AS DOUBLE) AS grand_total,
          CAST(o.discount_amount AS DOUBLE) AS discount_amount,
          CAST(o.refunded_total  AS DOUBLE) AS refunded_total,
          o.order_number,
          o.order_status,
          o.shop_id,
          s.shop_name
        FROM tbl_invoice i
        JOIN tbl_order o ON o.order_id = i.order_id
        JOIN tbl_shop s ON s.shop_id = o.shop_id
        WHERE
          i.invoice_date >= ${start}
          AND i.invoice_date <= ${end}
          AND i.invoice_no IS NOT NULL
          AND o.order_status IN (2, 4)         -- confirmed + exchanged only, matches every other revenue report
          AND o.shop_id IN (${ids})
        ORDER BY i.invoice_date ASC
      `
    : await prisma.$queryRaw`
        SELECT
          i.invoice_id,
          i.invoice_date,
          i.invoice_no,
          i.invoice_number,
          o.order_id,
          CAST(o.grand_total     AS DOUBLE) AS grand_total,
          CAST(o.discount_amount AS DOUBLE) AS discount_amount,
          CAST(o.refunded_total  AS DOUBLE) AS refunded_total,
          o.order_number,
          o.order_status,
          o.shop_id
        FROM tbl_invoice i
        JOIN tbl_order o ON o.order_id = i.order_id
        WHERE
          i.invoice_date >= ${start}
          AND i.invoice_date <= ${end}
          AND i.invoice_no IS NOT NULL
          AND o.order_status IN (2, 4)         -- confirmed + exchanged only, matches every other revenue report
          AND o.shop_id = ${scope.shopId}
        ORDER BY i.invoice_date ASC
      `

  if (invoices.length === 0) return []

  // Fetch details for each order individually to avoid Prisma.join complexity
  const rows: SalesReportRow[] = []
  const exch = await exchangeEffects(invoices.map(i => Number(i.order_id)))

  for (const inv of invoices) {
    const orderId = Number(inv.order_id)

    const details: any[] = await prisma.$queryRaw`
      SELECT
        product_id,
        CAST(buying_price      AS DOUBLE) AS buying_price,
        CAST(selling_price     AS DOUBLE) AS selling_price,
        CAST(product_quantity  AS DOUBLE) AS product_quantity,
        CAST(product_tax       AS DOUBLE) AS product_tax
      FROM tbl_order_details
      WHERE order_id = ${orderId}
    `

    // refunded_total also carries exchange differences settled in money (+ when money went back, − when the customer
    // paid extra). Those are already in the Selling column through the swapped goods, so only refunds count here.
    const refundedTotal = Number(inv.refunded_total) || 0
    const ex = exch.get(orderId)
    const refunded = Math.round((refundedTotal + (ex?.balance ?? 0)) * 100) / 100
    // Cost of the goods that came back on refunds — they're back in stock, so not a cost of this sale any more.
    let returnedCost = 0
    if (refunded > 0) {
      const back: any[] = await prisma.$queryRaw`
        SELECT ri.product_id, CAST(SUM(ri.qty) AS DOUBLE) AS qty
        FROM tbl_return_item ri JOIN tbl_return r ON r.return_id = ri.return_id
        WHERE r.order_id = ${orderId} AND r.return_type = 'payment' AND ri.item_type = 'returned'
        GROUP BY ri.product_id`
      for (const b of back) {
        const d = details.find(x => Number(x.product_id) === Number(b.product_id))
        if (d) returnedCost += d.buying_price * Number(b.qty)
        else {
          // an item the customer got in an exchange (not on the original bill): its cost comes back at the buying price
          const pp = await prisma.tbl_product_price.findFirst({ where: { product_id: Number(b.product_id), shop_id: Number(inv.shop_id) }, select: { buying_price: true } })
            ?? await prisma.tbl_product_price.findFirst({ where: { product_id: Number(b.product_id) }, select: { buying_price: true } })
          returnedCost += Number(pp?.buying_price || 0) * Number(b.qty)
        }
      }
    }
    // Exchanges: the goods that came back are in stock again, the replacements left the shop — cost moves by the difference.
    const exCost = ex ? ex.costOut - ex.costBack : 0
    const buyingCost  = details.reduce((s, d) => s + d.buying_price  * d.product_quantity, 0) - returnedCost + exCost
    // The goods now sold include the replacement items and not the ones that came back; the exchange discount is
    // shown in its own column, so Selling − Discount − Exch. Discount − Refunded = Grand Total.
    const sellingCost = details.reduce((s, d) => s + d.selling_price * d.product_quantity, 0) + (ex ? ex.valueOut - ex.valueBack : 0)
    const tax         = details.reduce((s, d) => s + d.product_tax, 0)
    const discount    = Number(inv.discount_amount) || 0
    // an exchange changes what the sale is worth only by its difference (new items − discount − returned items)
    const grandTotal  = Number(inv.grand_total) - refundedTotal + (ex?.diff ?? 0)
    const profit      = sellingCost - (buyingCost + returnedCost) - discount - (ex?.discount ?? 0) - refunded + returnedCost

    rows.push({
      id:          Number(inv.invoice_id),
      invoiceDate: new Date(inv.invoice_date),
      invoiceNo:   inv.invoice_number ?? null,
      buyingCost,
      sellingCost,
      tax,
      discount,
      grandTotal,
      refunded,
      exchangeDiscount: ex?.discount ?? 0,
      profit,
      shopName: inv.shop_name,
      orderId,
      orderNo: inv.order_number ?? null,
    })
  }

  return rows
}

const METHOD: Record<string, string> = { cash: 'Cash', card: 'Card', bank_transfer: 'Bank Transfer', easypaisa: 'Easypaisa', jazzcash: 'JazzCash', store_credit: 'Store Credit' }

/** Money refunded in the period (by refund date), for the Refunds tab. */
export async function FetchRefundsReport(startDate: string, endDate: string): Promise<RefundRow[]> {
  const start = new Date(startDate); start.setHours(0, 0, 0, 0)
  const end = new Date(endDate); end.setHours(23, 59, 59, 999)
  const scope = await getShopScope()
  const allShops = scope.isSuperAdmin || scope.shopId === null
  const returns = await prisma.tbl_return.findMany({
    where: {
      return_type: 'payment',
      return_date: { gte: start, lte: end },
      ...(allShops ? {} : { shop_id: scope.shopId ?? -1 }),
    },
    include: {
      items: { where: { item_type: 'returned' }, select: { product_name: true, qty: true, sub_total: true } },
      order: { select: { order_id: true, order_no: true, order_number: true, invoices: { select: { invoice_number: true, invoice_no: true, invoice_id: true } } } },
      shop: { select: { shop_name: true } },
    },
    orderBy: { return_date: 'asc' },
  })
  return returns.map(r => {
    const inv = r.order.invoices[0]
    return {
      returnId: r.return_id,
      returnNo: r.return_no,
      date: r.return_date,
      orderId: r.order.order_id,
      orderNo: r.order.order_number || `ORD-${r.order.order_no}`,
      invoiceNo: inv ? (inv.invoice_number || (inv.invoice_no ? `INV-${inv.invoice_no}` : `INV-${inv.invoice_id}`)) : null,
      items: r.items.map(i => `${i.product_name} × ${Number(i.qty)}`).join(', '),
      method: METHOD[r.refund_method || 'cash'] || (r.refund_method || 'Cash'),
      ...(() => {
        const value = Math.round(r.items.reduce((s, i) => s + Number(i.sub_total), 0) * 100) / 100
        const ded = Number(r.refund_deduction) || 0
        return { itemsValue: value, deduction: ded, saleDiscount: Math.max(0, Math.round((value - Number(r.refund_amount) - ded) * 100) / 100) }
      })(),
      amount: Number(r.refund_amount),
      shopName: r.shop?.shop_name || '',
    }
  })
}
