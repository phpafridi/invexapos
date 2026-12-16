import ExcelJS from 'exceljs'

const NAMES: Record<string, string> = {
  tbl_shop: 'Shops', user: 'Users', tbl_product: 'Products', tbl_category: 'Categories', tbl_subcategory: 'Subcategories', tbl_customer: 'Customers',
  tbl_supplier: 'Suppliers', tbl_inventory: 'Inventory', tbl_order: 'Sales', tbl_order_details: 'Sales Items', tbl_invoice: 'Invoices',
  tbl_purchase: 'Purchases', tbl_purchase_product: 'Purchase Items', tbl_purchase_batch: 'Purchase Batches', tbl_return: 'Returns', tbl_return_item: 'Return Items',
  tbl_tailor_order: 'Tailor Orders', tbl_tailor_order_status_log: 'Tailor Status Log', tbl_ledger: 'Ledgers', tbl_ledger_transaction: 'Ledger Transactions',
  tbl_stock_transfer: 'Stock Transfers', tbl_stock_transfer_item: 'Transfer Items', tbl_stock_transfer_payment: 'Transfer Payments',
  tbl_damage_product: 'Damaged Stock', tbl_product_price: 'Product Prices', tbl_tier_price: 'Tier Prices', tbl_tax: 'Taxes', tbl_measurement_unit: 'Units',
  tbl_business_profile: 'Business Profile', tbl_activity_log: 'Activity Log', tbl_grn: 'GRN', tbl_grn_item: 'GRN Items', tbl_special_offer: 'Special Offers',
}
// Passwords and API tokens are never exported (and are useless outside the system anyway).
const SECRET = /(password|secret|api_token|token_hash|token_enc|sms_url_enc)$/i
const SKIP_COLS: Record<string, string[]> = { user: ['emailVerified', 'image'] }
const SKIP_TABLES = new Set(['tbl_theme_setting', 'tbl_sync_setting', 'tbl_notification_config', 'tbl_printer_setting', 'tbl_localization', 'user_role', 'tbl_product_tag', 'tbl_campaign_result'])

export function sheetName(table: string, used: Set<string>): string {
  let base = (NAMES[table] ?? table.replace(/^tbl_/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)
  let n = base, i = 2
  while (used.has(n.toLowerCase())) n = `${base.slice(0, 28)} ${i++}`
  used.add(n.toLowerCase())
  return n
}

export function cellValue(v: unknown): string | number | boolean | Date | null {
  if (v === null || v === undefined) return null
  if (v instanceof Date) return v
  if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString()
  if (typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'string') return v.length > 32000 ? v.slice(0, 32000) : v
  if (Buffer.isBuffer(v)) return '[binary data]'
  if (typeof v === 'object') {
    const s = String(v) // Decimal -> "123.45"
    if (s !== '[object Object]' && /^-?\d+(\.\d+)?$/.test(s)) return Number(s)
    const j = JSON.stringify(v)
    return j.length > 32000 ? j.slice(0, 32000) : j
  }
  return String(v)
}

/** One readable sheet per table that has data, plus a "Read me" sheet. Returns the .xlsx bytes. */
export async function buildWorkbook(businessName: string, tables: Record<string, any[]>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Invexa'; wb.created = new Date()
  const readme = wb.addWorksheet('Read me')
  readme.addRow([`Data export — ${businessName}`]).font = { bold: true, size: 14 }
  readme.addRow([`Exported on ${new Date().toISOString().slice(0, 10)}`])
  readme.addRow(['Passwords and API tokens are not included.'])
  readme.addRow([])
  const head = readme.addRow(['Sheet', 'Rows']); head.font = { bold: true }
  readme.getColumn(1).width = 34

  const used = new Set<string>(['read me'])
  for (const [table, rows] of Object.entries(tables)) {
    if (SKIP_TABLES.has(table) || !rows.length) continue
    const skip = new Set(SKIP_COLS[table] ?? [])
    const cols = Object.keys(rows[0]).filter((c) => !SECRET.test(c) && !skip.has(c))
    const name = sheetName(table, used)
    const ws = wb.addWorksheet(name)
    ws.addRow(cols).font = { bold: true }
    ws.views = [{ state: 'frozen', ySplit: 1 }]
    for (const r of rows) ws.addRow(cols.map((c) => cellValue(r[c])))
    cols.forEach((c, i) => { ws.getColumn(i + 1).width = Math.min(Math.max(c.length + 2, 12), 40) })
    readme.addRow([name, rows.length])
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}
