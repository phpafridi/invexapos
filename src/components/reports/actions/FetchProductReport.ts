'use server'
// Reports → Sales Report → Single product: everything about one product in a date range — its details and
// attributes, stock now, and what was bought, sold, returned, exchanged, damaged and transferred, with every line.
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIds } from '@/lib/getShopScope'
import { productImageUrl } from '@/lib/productImage'

const num = (v: unknown) => Number(v ?? 0) || 0
const r2 = (n: number) => Math.round(n * 100) / 100
const r3 = (n: number) => Math.round(n * 1000) / 1000
function range(startDate: string, endDate: string) {
  const start = new Date(startDate); start.setHours(0, 0, 0, 0)
  const end = new Date(endDate); end.setHours(23, 59, 59, 999)
  if (isNaN(+start) || isNaN(+end)) throw new Error('Choose a date range.')
  if (start > end) throw new Error('The start date is after the end date.')
  return { start, end }
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export type ProductHit = { product_id: number; name: string; code: string; barcode: string; sku: string; category: string; status: number }

/** Categories for the filter. */
export async function productReportCategories(): Promise<{ category_id: number; name: string }[]> {
  const rows = await prisma.tbl_category.findMany({ orderBy: { category_name: 'asc' }, select: { category_id: true, category_name: true } })
  return rows.map(r => ({ category_id: r.category_id, name: r.category_name }))
}

/** Find products by name, code, barcode or SKU (optionally inside one category). Empty search = the category's products. */
export async function searchReportProducts(q: string, categoryId?: number | null): Promise<ProductHit[]> {
  const t = (q || '').trim().slice(0, 100)
  if (!t && !categoryId) return []
  const rows = await prisma.tbl_product.findMany({
    where: {
      ...(categoryId ? { category_id: categoryId } : {}),
      ...(t ? { OR: [{ product_name: { contains: t } }, { product_code: { contains: t } }, { barcode: { contains: t } }, { sku: { contains: t } }] } : {}),
    },
    orderBy: [{ status: 'desc' }, { product_name: 'asc' }],
    take: 40,
    select: { product_id: true, product_name: true, product_code: true, barcode: true, sku: true, status: true, category: { select: { category_name: true } } },
  })
  // an exact barcode / code match goes first (a scanned barcode)
  const exact = (r: typeof rows[number]) => [r.barcode, r.product_code, r.sku].some(x => x && x.toLowerCase() === t.toLowerCase())
  return rows.sort((a, b) => Number(exact(b)) - Number(exact(a))).map(r => ({ product_id: r.product_id, name: r.product_name, code: r.product_code, barcode: r.barcode || '', sku: r.sku || '', category: r.category?.category_name || '', status: r.status ?? 1 }))
}

export type ProductReport = {
  product: {
    product_id: number; name: string; code: string; barcode: string; sku: string; scale_code: string
    category: string; subcategory: string; unit: string; status: string; note: string
    tax: string; buying_price: number; selling_price: number; packet_size: number
    made_here: boolean; warranty: string; expiry: string; image: string | null
    attributes: { name: string; value: string }[]; tags: string[]
  }
  shops: { shop_id: number; shop: string; stock: number; buying_price: number; selling_price: number }[]
  period: {
    from: string; to: string
    purchased: number; purchaseCost: number
    sold: number; revenue: number; cost: number; profit: number; avgPrice: number
    returned: number; refunded: number; exchangedOut: number
    damaged: number; transferIn: number; transferOut: number
    netMovement: number
  }
  allTime: { purchased: number; sold: number; returned: number; damaged: number }
  stockNow: number
  sales: { date: string; ref: string; order_id: number; customer: string; qty: number; price: number; total: number; profit: number; method: string; shop: string; status: string }[]
  purchases: { date: string; ref: string; purchase_id: number; supplier: string; qty: number; cost: number; total: number; shop: string }[]
  returns: { date: string; ref: string; order_id: number; order: string; customer: string; kind: string; qty: number; value: number; method: string; by: string }[]
  damages: { date: string; qty: number; shop: string }[]
  transfers: { date: string; ref: string; direction: 'in' | 'out'; qty: number; from: string; to: string; status: string }[]
}

const STATUS: Record<number, string> = { 2: 'Paid', 3: 'Refunded', 4: 'Exchanged' }

export async function fetchProductReport(productId: number, startDate: string, endDate: string): Promise<{ success: true; data: ProductReport } | { success: false; message: string }> {
  try {
    const { start, end } = range(startDate, endDate)
    const scope = await getShopScope()
    const ids = await scopeShopIds(scope)
    const shopIn = { in: ids }

    const p = await prisma.tbl_product.findFirst({
      where: { product_id: productId },
      include: {
        category: { select: { category_name: true } },
        subcategory: { select: { subcategory_name: true } },
        tax: true,
        attributes: { select: { attribute_name: true, attribute_value: true } },
        tags: true,
        images: { take: 1 },
        prices: { where: { shop_id: shopIn }, select: { shop_id: true, buying_price: true, selling_price: true } },
        inventories: { where: { shop_id: shopIn }, select: { shop_id: true, product_quantity: true } },
      },
    })
    if (!p) throw new Error('Product not found.')
    const shopRows = await prisma.tbl_shop.findMany({ where: { shop_id: shopIn }, select: { shop_id: true, shop_name: true } })
    const shopName = new Map(shopRows.map(s => [s.shop_id, s.shop_name]))

    // ── sales (completed sales; a later refund shows in Returns)
    const saleLines = await prisma.tbl_order_details.findMany({
      where: { product_id: productId, order: { shop_id: shopIn, order_status: { in: [2, 3, 4] } } },
      select: { product_quantity: true, selling_price: true, buying_price: true, sub_total: true, order: { select: { order_id: true, order_no: true, order_number: true, order_date: true, customer_name: true, payment_method: true, order_status: true, shop_id: true } } },
      orderBy: { order_details_id: 'desc' },
    })
    const inRange = (d: Date) => d >= start && d <= end
    const salesIn = saleLines.filter(l => inRange(l.order.order_date))

    // ── purchases
    const purLines = await prisma.tbl_purchase_product.findMany({
      where: { product_id: productId, purchase: { shop_id: shopIn } },
      select: { qty: true, unit_price: true, sub_total: true, purchase: { select: { purchase_id: true, purchase_order_number: true, purchase_ref: true, supplier_name: true, datetime: true, shop_id: true } } },
      orderBy: { purchase_product_id: 'desc' },
    })
    const purIn = purLines.filter(l => l.purchase.datetime && inRange(l.purchase.datetime))

    // ── returns & exchanges
    const retLines = await prisma.tbl_return_item.findMany({
      where: { product_id: productId, return_record: { shop_id: shopIn } },
      select: { qty: true, sub_total: true, item_type: true, return_record: { select: { return_no: true, return_type: true, return_date: true, refund_method: true, processed_by: true, order: { select: { order_id: true, order_no: true, order_number: true, customer_name: true } } } } },
      orderBy: { return_item_id: 'desc' },
    })
    const retIn = retLines.filter(l => inRange(l.return_record.return_date))

    // ── damage / wastage (date kept as text YYYY-MM-DD…)
    const dmg = await prisma.tbl_damage_product.findMany({ where: { product_id: productId, shop_id: shopIn }, select: { qty: true, date: true, shop_id: true } })
    const dmgDay = (s: string) => (s || '').slice(0, 10)
    const dmgIn = dmg.filter(d => dmgDay(d.date) >= ymd(start) && dmgDay(d.date) <= ymd(end))

    // ── transfers between this account's shops
    const tr = await prisma.tbl_stock_transfer_item.findMany({
      where: { product_id: productId, transfer: { OR: [{ from_shop_id: shopIn }, { to_shop_id: shopIn }], sent_date: { gte: start, lte: end } } },
      select: { quantity: true, transfer: { select: { transfer_number: true, from_shop_id: true, to_shop_id: true, status: true, sent_date: true, received_date: true, from_shop: { select: { shop_name: true } }, to_shop: { select: { shop_name: true } } } } },
    })
    const mine = new Set(ids)
    const transfers = tr.flatMap(t => {
      const out: ProductReport['transfers'] = []
      const base = { date: t.transfer.sent_date.toISOString(), ref: String(t.transfer.transfer_number), qty: num(t.quantity), from: t.transfer.from_shop?.shop_name || '', to: t.transfer.to_shop?.shop_name || '', status: t.transfer.status }
      // a transfer inside the scope (Head Office view) is both out of one shop and into another
      if (mine.has(t.transfer.from_shop_id)) out.push({ ...base, direction: 'out' })
      if (mine.has(t.transfer.to_shop_id) && t.transfer.status === 'received') out.push({ ...base, direction: 'in' })
      return out
    })

    const sum = <T,>(a: T[], f: (x: T) => number) => a.reduce((s, x) => s + f(x), 0)
    const sold = r3(sum(salesIn, l => num(l.product_quantity)))
    const revenue = r2(sum(salesIn, l => num(l.sub_total)))
    const cost = r2(sum(salesIn, l => num(l.buying_price) * num(l.product_quantity)))
    const purchased = r3(sum(purIn, l => num(l.qty)))
    const returnedLines = retIn.filter(l => l.item_type === 'returned')
    const exchLines = retIn.filter(l => l.item_type === 'exchange')
    const returned = r3(sum(returnedLines, l => num(l.qty)))
    const exchangedOut = r3(sum(exchLines, l => num(l.qty)))
    const damaged = r3(sum(dmgIn, d => num(d.qty)))
    const transferIn = r3(sum(transfers.filter(t => t.direction === 'in'), t => t.qty))
    const transferOut = r3(sum(transfers.filter(t => t.direction === 'out'), t => t.qty))

    const firstPrice = p.prices[0]
    const shops = ids.map(id => {
      const inv = p.inventories.filter(i => i.shop_id === id)
      const pr = p.prices.find(x => x.shop_id === id)
      return { shop_id: id, shop: shopName.get(id) || `Shop ${id}`, stock: r3(sum(inv, i => num(i.product_quantity))), buying_price: num(pr?.buying_price), selling_price: num(pr?.selling_price) }
    }).filter(s => s.stock !== 0 || s.selling_price > 0 || ids.length === 1)
    const warranty = p.warranty_months > 0 ? `${p.warranty_months} ${p.warranty_unit} ${p.warranty_type}${p.warranty_terms ? ` — ${p.warranty_terms}` : ''}` : ''

    const data: ProductReport = {
      product: {
        product_id: p.product_id, name: p.product_name, code: p.product_code, barcode: p.barcode || '', sku: p.sku || '', scale_code: p.scale_code || '',
        category: p.category?.category_name || '', subcategory: p.subcategory?.subcategory_name || '', unit: p.measurement_units || '',
        status: (p.status ?? 1) === 1 ? 'Active' : 'Inactive', note: p.product_note || '',
        tax: p.tax ? `${(p.tax as any).tax_title ?? 'Tax'} ${num((p.tax as any).tax_rate)}%` : '',
        buying_price: num(firstPrice?.buying_price), selling_price: num(firstPrice?.selling_price), packet_size: num(p.packet_size),
        made_here: p.made_here, warranty,
        expiry: p.has_expiration && p.expiration_date ? ymd(p.expiration_date) : '',
        image: p.images[0] ? productImageUrl((p.images[0] as any).image_path ?? (p.images[0] as any).path ?? '') || null : null,
        attributes: p.attributes.map(a => ({ name: a.attribute_name, value: a.attribute_value })),
        tags: (p.tags as any[]).map(t => String(t.tag_name ?? t.tag ?? '')).filter(Boolean),
      },
      shops,
      period: {
        from: ymd(start), to: ymd(end),
        purchased, purchaseCost: r2(sum(purIn, l => num(l.sub_total))),
        sold, revenue, cost, profit: r2(revenue - cost), avgPrice: sold > 0 ? r2(revenue / sold) : 0,
        returned, refunded: r2(sum(returnedLines.filter(l => l.return_record.return_type === 'payment'), l => num(l.sub_total))), exchangedOut,
        damaged, transferIn, transferOut,
        netMovement: r3(purchased + returned + transferIn - sold - exchangedOut - damaged - transferOut),
      },
      allTime: {
        purchased: r3(sum(purLines, l => num(l.qty))),
        sold: r3(sum(saleLines, l => num(l.product_quantity))),
        returned: r3(sum(retLines.filter(l => l.item_type === 'returned'), l => num(l.qty))),
        damaged: r3(sum(dmg, d => num(d.qty))),
      },
      stockNow: r3(sum(p.inventories, i => num(i.product_quantity))),
      sales: salesIn.map(l => {
        const qty = num(l.product_quantity), total = num(l.sub_total)
        return {
          date: l.order.order_date.toISOString(), ref: l.order.order_number || `ORD-${l.order.order_no}`, order_id: l.order.order_id,
          customer: l.order.customer_name || '', qty, price: num(l.selling_price), total, profit: r2(total - num(l.buying_price) * qty),
          method: l.order.payment_method || '', shop: shopName.get(l.order.shop_id) || '', status: STATUS[l.order.order_status] || '',
        }
      }),
      purchases: purIn.map(l => ({
        date: l.purchase.datetime!.toISOString(), ref: l.purchase.purchase_order_number || `#${l.purchase.purchase_id}`, purchase_id: l.purchase.purchase_id,
        supplier: l.purchase.supplier_name || '', qty: num(l.qty), cost: num(l.unit_price), total: num(l.sub_total), shop: shopName.get(l.purchase.shop_id) || '',
      })),
      returns: retIn.map(l => ({
        date: l.return_record.return_date.toISOString(), ref: `RET-${l.return_record.return_no}`, order_id: l.return_record.order.order_id,
        order: l.return_record.order.order_number || `ORD-${l.return_record.order.order_no}`, customer: l.return_record.order.customer_name || '',
        kind: l.item_type === 'exchange' ? 'Given in exchange' : l.return_record.return_type === 'exchange' ? 'Returned (exchange)' : 'Returned (refund)',
        qty: num(l.qty), value: num(l.sub_total), method: l.return_record.refund_method || '', by: l.return_record.processed_by,
      })),
      damages: dmgIn.map(d => ({ date: dmgDay(d.date), qty: num(d.qty), shop: shopName.get(d.shop_id) || '' })),
      transfers,
    }
    return { success: true, data }
  } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) } }
}

/** Several products at once (same dates). Products the user can't see are left out. */
export async function fetchProductReports(productIds: number[], startDate: string, endDate: string): Promise<{ success: true; data: ProductReport[] } | { success: false; message: string }> {
  const ids = [...new Set((productIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 100)
  if (!ids.length) return { success: false, message: 'Choose a product first.' }
  const out: ProductReport[] = []
  for (const id of ids) {
    const r = await fetchProductReport(id, startDate, endDate)
    if (!r.success) { if (/date/i.test(r.message)) return r; continue }
    out.push(r.data)
  }
  if (!out.length) return { success: false, message: 'Product not found.' }
  return { success: true, data: out }
}

/**
 * Excel workbook of the report for the chosen products: Summary, Details (with attributes), Sales, Purchases,
 * Returns & exchanges, Damage, Transfers. Returned as base64 so the browser can save it.
 */
export async function exportProductReportXlsx(productIds: number[], startDate: string, endDate: string): Promise<{ success: true; base64: string; filename: string } | { success: false; message: string }> {
  const res = await fetchProductReports(productIds, startDate, endDate)
  if (!res.success) return res
  const reps = res.data
  const { default: ExcelJS } = await import('exceljs')
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Invexa'; wb.created = new Date()
  // Excel has no time zones: write the shop's local clock time.
  const local = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000) }
  const MONEY = '#,##0.00', QTY = '#,##0.###', DATE = 'dd-mmm-yyyy hh:mm', DAY = 'dd-mmm-yyyy'
  const head = { font: { bold: true, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FF4F46E5' } } }

  type Col = { header: string; key: string; width?: number; fmt?: string }
  const sheet = (name: string, cols: Col[], rows: Record<string, unknown>[], totals?: string[], title?: string) => {
    const ws = wb.addWorksheet(name)
    let top = 1
    if (title) {
      ws.getCell(1, 1).value = title; ws.getCell(1, 1).font = { bold: true, size: 14 }
      ws.getCell(2, 1).value = `Period: ${startDate} to ${endDate}  ·  ${reps.length} product(s)  ·  exported ${new Date().toLocaleString()}`
      ws.getCell(2, 1).font = { color: { argb: 'FF4B5563' } }
      top = 4
    }
    cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.width ?? Math.max(12, c.header.length + 2); if (c.fmt) ws.getColumn(i + 1).numFmt = c.fmt })
    const hr = ws.getRow(top); cols.forEach((c, i) => { const cell = hr.getCell(i + 1); cell.value = c.header; Object.assign(cell, head) })
    rows.forEach((r, k) => { const row = ws.getRow(top + 1 + k); cols.forEach((c, i) => { row.getCell(i + 1).value = (r[c.key] ?? null) as any }) })
    if (totals && rows.length) {
      const row = ws.getRow(top + 1 + rows.length); row.getCell(1).value = 'Total'; row.font = { bold: true }
      totals.forEach(key => { const i = cols.findIndex(c => c.key === key); if (i >= 0) row.getCell(i + 1).value = rows.reduce((s, r) => s + (Number(r[key]) || 0), 0) })
      row.eachCell(c => { c.border = { top: { style: 'thin' } } })
    }
    ws.views = [{ state: 'frozen', ySplit: top }]
    if (rows.length) ws.autoFilter = { from: { row: top, column: 1 }, to: { row: top + rows.length, column: cols.length } }
  }
  const P = (r: ProductReport) => ({ product: r.product.name, code: r.product.code, barcode: r.product.barcode })
  const pcols: Col[] = [{ header: 'Product', key: 'product', width: 28 }, { header: 'Code', key: 'code', width: 14 }]

  sheet('Summary', [
    ...pcols, { header: 'Barcode', key: 'barcode', width: 16 }, { header: 'Category', key: 'category', width: 16 }, { header: 'Unit', key: 'unit', width: 8 },
    { header: 'Attributes', key: 'attrs', width: 30 },
    { header: 'Buying price', key: 'buy', fmt: MONEY }, { header: 'Selling price', key: 'sell', fmt: MONEY },
    { header: 'Purchased', key: 'purchased', fmt: QTY }, { header: 'Purchase cost', key: 'purchaseCost', fmt: MONEY },
    { header: 'Sold', key: 'sold', fmt: QTY }, { header: 'Revenue', key: 'revenue', fmt: MONEY }, { header: 'Cost', key: 'cost', fmt: MONEY }, { header: 'Profit', key: 'profit', fmt: MONEY },
    { header: 'Returned', key: 'returned', fmt: QTY }, { header: 'Refunded', key: 'refunded', fmt: MONEY }, { header: 'Given in exchange', key: 'exchangedOut', fmt: QTY },
    { header: 'Damaged', key: 'damaged', fmt: QTY }, { header: 'Transfer in', key: 'transferIn', fmt: QTY }, { header: 'Transfer out', key: 'transferOut', fmt: QTY },
    { header: 'Net movement', key: 'netMovement', fmt: QTY }, { header: 'Stock left now', key: 'stockNow', fmt: QTY },
  ], reps.map(r => ({
    ...P(r), category: r.product.category, unit: r.product.unit, attrs: r.product.attributes.map(a => `${a.name}: ${a.value}`).join(', '),
    buy: r.product.buying_price, sell: r.product.selling_price, ...r.period, stockNow: r.stockNow,
  })), ['purchased', 'purchaseCost', 'sold', 'revenue', 'cost', 'profit', 'returned', 'refunded', 'exchangedOut', 'damaged', 'transferIn', 'transferOut', 'netMovement', 'stockNow'], 'Product sales report')

  sheet('Details', [
    ...pcols, { header: 'Barcode', key: 'barcode', width: 16 }, { header: 'SKU', key: 'sku' }, { header: 'Scale code', key: 'scale_code' },
    { header: 'Category', key: 'category', width: 16 }, { header: 'Sub-category', key: 'subcategory', width: 16 }, { header: 'Unit', key: 'unit' }, { header: 'Packet size', key: 'packet_size' },
    { header: 'Status', key: 'status' }, { header: 'Tax', key: 'tax' }, { header: 'Buying price', key: 'buying_price', fmt: MONEY }, { header: 'Selling price', key: 'selling_price', fmt: MONEY },
    { header: 'Warranty', key: 'warranty' }, { header: 'Expiry', key: 'expiry' }, { header: 'Made in-house', key: 'made' },
    { header: 'Attributes', key: 'attrs', width: 36 }, { header: 'Tags', key: 'tags', width: 20 }, { header: 'Note', key: 'note', width: 36 },
    { header: 'All-time purchased', key: 'atp', fmt: QTY }, { header: 'All-time sold', key: 'ats', fmt: QTY }, { header: 'All-time returned', key: 'atr', fmt: QTY }, { header: 'All-time damaged', key: 'atd', fmt: QTY },
    { header: 'Stock left now', key: 'stockNow', fmt: QTY }, { header: 'Stock by shop', key: 'shops', width: 30 },
  ], reps.map(r => ({
    ...r.product, product: r.product.name, made: r.product.made_here ? 'Yes' : '', attrs: r.product.attributes.map(a => `${a.name}: ${a.value}`).join(', '), tags: r.product.tags.join(', '),
    atp: r.allTime.purchased, ats: r.allTime.sold, atr: r.allTime.returned, atd: r.allTime.damaged, stockNow: r.stockNow,
    shops: r.shops.map(s => `${s.shop}: ${s.stock}`).join(', '),
  })))

  sheet('Sales', [...pcols, { header: 'Date', key: 'date', width: 18, fmt: DATE }, { header: 'Invoice', key: 'ref', width: 16 }, { header: 'Customer', key: 'customer', width: 20 },
    { header: 'Qty', key: 'qty', fmt: QTY }, { header: 'Price', key: 'price', fmt: MONEY }, { header: 'Total', key: 'total', fmt: MONEY }, { header: 'Profit', key: 'profit', fmt: MONEY },
    { header: 'Payment', key: 'method' }, { header: 'Shop', key: 'shop', width: 16 }, { header: 'Status', key: 'status' }],
  reps.flatMap(r => r.sales.map(s => ({ ...P(r), ...s, date: local(s.date) }))), ['qty', 'total', 'profit'])

  sheet('Purchases', [...pcols, { header: 'Date', key: 'date', width: 18, fmt: DATE }, { header: 'Purchase', key: 'ref', width: 16 }, { header: 'Supplier', key: 'supplier', width: 20 },
    { header: 'Qty', key: 'qty', fmt: QTY }, { header: 'Unit cost', key: 'cost', fmt: MONEY }, { header: 'Total', key: 'total', fmt: MONEY }, { header: 'Shop', key: 'shop', width: 16 }],
  reps.flatMap(r => r.purchases.map(s => ({ ...P(r), ...s, date: local(s.date) }))), ['qty', 'total'])

  sheet('Returns & exchanges', [...pcols, { header: 'Date', key: 'date', width: 18, fmt: DATE }, { header: 'Return', key: 'ref', width: 14 }, { header: 'Invoice', key: 'order', width: 16 },
    { header: 'Customer', key: 'customer', width: 20 }, { header: 'Type', key: 'kind', width: 20 }, { header: 'Qty', key: 'qty', fmt: QTY }, { header: 'Value', key: 'value', fmt: MONEY },
    { header: 'Refund by', key: 'method' }, { header: 'Done by', key: 'by', width: 16 }],
  reps.flatMap(r => r.returns.map(s => ({ ...P(r), ...s, date: local(s.date), method: s.method.replace('_', ' ') }))), ['qty', 'value'])

  sheet('Damage', [...pcols, { header: 'Date', key: 'date', width: 14, fmt: DAY }, { header: 'Qty', key: 'qty', fmt: QTY }, { header: 'Shop', key: 'shop', width: 16 }],
    reps.flatMap(r => r.damages.map(s => ({ ...P(r), ...s, date: /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? new Date(s.date + 'T00:00:00Z') : s.date }))), ['qty'])

  sheet('Transfers', [...pcols, { header: 'Date', key: 'date', width: 18, fmt: DATE }, { header: 'Transfer', key: 'ref', width: 14 }, { header: 'Direction', key: 'dir' },
    { header: 'From', key: 'from', width: 16 }, { header: 'To', key: 'to', width: 16 }, { header: 'Qty', key: 'qty', fmt: QTY }, { header: 'Status', key: 'status' }],
  reps.flatMap(r => r.transfers.map(s => ({ ...P(r), ...s, date: local(s.date), dir: s.direction === 'in' ? 'In' : 'Out' }))), ['qty'])

  const buf = await wb.xlsx.writeBuffer()
  const name = reps.length === 1 ? reps[0].product.name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'product' : `${reps.length}-products`
  return { success: true, base64: Buffer.from(buf as ArrayBuffer).toString('base64'), filename: `product-report-${name}-${startDate}-to-${endDate}.xlsx` }
}
