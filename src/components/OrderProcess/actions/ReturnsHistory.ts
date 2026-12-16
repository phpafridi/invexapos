'use server'

import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIds } from '@/lib/getShopScope'

const METHOD: Record<string, string> = { cash: 'Cash', card: 'Card', bank_transfer: 'Bank Transfer', easypaisa: 'Easypaisa', jazzcash: 'JazzCash', store_credit: 'Store Credit' }

export type HistoryItem = { name: string; code: string; qty: number; price: number; total: number }

export type HistoryRow = {
  returnId: number
  returnNo: number
  date: string
  type: 'refund' | 'exchange'
  orderId: number
  orderNo: string
  invoiceNo: string | null
  customer: string
  shopName: string
  returned: HistoryItem[]
  given: HistoryItem[]
  returnedQty: number
  returnedValue: number
  givenQty: number
  givenValue: number
  /** total discount on this return: the exchange discount, or for a refund its sale-discount share + deduction */
  discount: number
  saleDiscount: number
  deduction: number
  method: string | null
  refundAmount: number
  /** exchange only: money settled for the difference (+ customer paid, − given back) */
  balance: number
  processedBy: string
  note: string
}

export type ReturnsHistory = {
  rows: HistoryRow[]
  totals: {
    count: number
    refunds: number
    exchanges: number
    refundedQty: number
    refundedValue: number
    refundedMoney: number
    exchangedInQty: number
    exchangedInValue: number
    exchangedOutQty: number
    exchangedOutValue: number
    exchangeDiscount: number
    refundSaleDiscount: number
    refundDeduction: number
    exchangePaidIn: number
    exchangeGivenBack: number
  }
  byMethod: { method: string; count: number; amount: number }[]
  byProduct: { name: string; code: string; refundedQty: number; exchangedInQty: number; givenOutQty: number; value: number }[]
  byDay: { day: string; refunds: number; exchanges: number; refundedMoney: number; units: number }[]
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r3 = (n: number) => Math.round(n * 1000) / 1000
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Every refund and exchange between two dates (inclusive), with the products on each. */
export async function FetchReturnsHistory(startDate: string, endDate: string, type: 'all' | 'payment' | 'exchange' = 'all'): Promise<ReturnsHistory> {
  const start = new Date(startDate); start.setHours(0, 0, 0, 0)
  const end = new Date(endDate); end.setHours(23, 59, 59, 999)
  const scope = await getShopScope()
  const ids = await scopeShopIds(scope)

  const list = await prisma.tbl_return.findMany({
    where: {
      shop_id: { in: ids },
      return_date: { gte: start, lte: end },
      ...(type === 'all' ? {} : { return_type: type }),
    },
    include: {
      items: { select: { product_name: true, product_code: true, qty: true, unit_price: true, sub_total: true, item_type: true } },
      order: { select: { order_id: true, order_no: true, order_number: true, customer_name: true, invoices: { select: { invoice_number: true, invoice_no: true, invoice_id: true } } } },
      shop: { select: { shop_name: true } },
    },
    orderBy: { return_date: 'asc' },
  })

  const rows: HistoryRow[] = list.map(r => {
    const map = (i: typeof r.items[number]): HistoryItem => ({
      name: i.product_name, code: i.product_code || '', qty: Number(i.qty), price: Number(i.unit_price), total: Number(i.sub_total),
    })
    const returned = r.items.filter(i => i.item_type === 'returned').map(map)
    const given = r.items.filter(i => i.item_type === 'exchange').map(map)
    const inv = r.order?.invoices?.[0]
    return {
      returnId: r.return_id,
      returnNo: r.return_no,
      date: r.return_date.toISOString(),
      type: r.return_type === 'exchange' ? 'exchange' : 'refund',
      orderId: r.order?.order_id ?? r.order_id,
      orderNo: r.order ? (r.order.order_number || `ORD-${r.order.order_no}`) : `#${r.order_id}`,
      invoiceNo: inv ? (inv.invoice_number || (inv.invoice_no ? `INV-${inv.invoice_no}` : `INV-${inv.invoice_id}`)) : null,
      customer: r.order?.customer_name || '',
      shopName: r.shop?.shop_name || '',
      returned, given,
      returnedQty: r3(returned.reduce((s, i) => s + i.qty, 0)),
      returnedValue: r2(returned.reduce((s, i) => s + i.total, 0)),
      givenQty: r3(given.reduce((s, i) => s + i.qty, 0)),
      givenValue: r2(given.reduce((s, i) => s + i.total, 0)),
      ...(() => {
        if (r.return_type === 'exchange') return { discount: Number(r.exchange_discount), saleDiscount: 0, deduction: 0 }
        const value = returned.reduce((s, i) => s + i.total, 0), ded = Number(r.refund_deduction) || 0
        const sale = Math.max(0, r2(value - Number(r.refund_amount) - ded))
        return { discount: r2(sale + ded), saleDiscount: sale, deduction: ded }
      })(),
      method: r.return_type === 'payment' || Number(r.exchange_balance) ? (METHOD[r.refund_method || 'cash'] || r.refund_method || 'Cash') : null,
      refundAmount: r.return_type === 'payment' ? Number(r.refund_amount) : 0,
      balance: r.return_type === 'exchange' ? Number(r.exchange_balance) : 0,
      processedBy: r.processed_by || '',
      note: r.note || '',
    }
  })

  const refunds = rows.filter(r => r.type === 'refund')
  const exchanges = rows.filter(r => r.type === 'exchange')
  const totals = {
    count: rows.length,
    refunds: refunds.length,
    exchanges: exchanges.length,
    refundedQty: r3(refunds.reduce((s, r) => s + r.returnedQty, 0)),
    refundedValue: r2(refunds.reduce((s, r) => s + r.returnedValue, 0)),
    refundedMoney: r2(refunds.reduce((s, r) => s + r.refundAmount, 0)),
    exchangedInQty: r3(exchanges.reduce((s, r) => s + r.returnedQty, 0)),
    exchangedInValue: r2(exchanges.reduce((s, r) => s + r.returnedValue, 0)),
    exchangedOutQty: r3(exchanges.reduce((s, r) => s + r.givenQty, 0)),
    exchangedOutValue: r2(exchanges.reduce((s, r) => s + r.givenValue, 0)),
    exchangeDiscount: r2(exchanges.reduce((s, r) => s + r.discount, 0)),
    refundSaleDiscount: r2(refunds.reduce((s, r) => s + r.saleDiscount, 0)),
    refundDeduction: r2(refunds.reduce((s, r) => s + r.deduction, 0)),
    exchangePaidIn: r2(exchanges.reduce((s, r) => s + Math.max(0, r.balance), 0)),
    exchangeGivenBack: r2(exchanges.reduce((s, r) => s + Math.max(0, -r.balance), 0)),
  }

  const m = new Map<string, { method: string; count: number; amount: number }>()
  for (const r of refunds) {
    const k = r.method || 'Cash'
    const e = m.get(k) || { method: k, count: 0, amount: 0 }
    e.count++; e.amount = r2(e.amount + r.refundAmount); m.set(k, e)
  }

  const p = new Map<string, ReturnsHistory['byProduct'][number]>()
  const prod = (i: HistoryItem) => {
    const k = `${i.code}|${i.name}`
    let e = p.get(k)
    if (!e) { e = { name: i.name, code: i.code, refundedQty: 0, exchangedInQty: 0, givenOutQty: 0, value: 0 }; p.set(k, e) }
    return e
  }
  for (const r of rows) {
    for (const i of r.returned) {
      const e = prod(i)
      if (r.type === 'refund') e.refundedQty = r3(e.refundedQty + i.qty); else e.exchangedInQty = r3(e.exchangedInQty + i.qty)
      e.value = r2(e.value + i.total)
    }
    for (const i of r.given) { const e = prod(i); e.givenOutQty = r3(e.givenOutQty + i.qty) }
  }

  const d = new Map<string, ReturnsHistory['byDay'][number]>()
  for (const r of rows) {
    const k = ymd(new Date(r.date))
    const e = d.get(k) || { day: k, refunds: 0, exchanges: 0, refundedMoney: 0, units: 0 }
    if (r.type === 'refund') { e.refunds++; e.refundedMoney = r2(e.refundedMoney + r.refundAmount) } else e.exchanges++
    e.units = r3(e.units + r.returnedQty)
    d.set(k, e)
  }

  return {
    rows,
    totals,
    byMethod: [...m.values()].sort((a, b) => b.amount - a.amount),
    byProduct: [...p.values()].sort((a, b) => (b.refundedQty + b.exchangedInQty) - (a.refundedQty + a.exchangedInQty)),
    byDay: [...d.values()].sort((a, b) => a.day.localeCompare(b.day)),
  }
}
