/**
 * Export / restore of ONE customer's data inside the shared database.
 * Everything here is confined to a single tenant: reads filter by tenant/shops, and a restore deletes and
 * re-inserts only that tenant's rows, forcing tenant_id and rejecting rows that point outside the backup.
 */
type Db = { $queryRawUnsafe: (q: string, ...p: any[]) => Promise<any>; $executeRawUnsafe: (q: string, ...p: any[]) => Promise<any>; $transaction: (fn: (tx: any) => Promise<any>, o?: any) => Promise<any> }

export const TENANT_TABLES = ['tbl_shop', 'user', 'tbl_measurement_unit', 'tbl_category', 'tbl_subcategory', 'tbl_customer', 'tbl_product', 'tbl_supplier', 'tbl_tax',
  'tbl_theme_setting', 'tbl_sync_setting', 'tbl_notification_config', 'tbl_tailor_style_option', 'tbl_attribute', 'tbl_attribute_set', 'tbl_tag', 'tbl_campaign', 'tbl_localization', 'tbl_instalment_setting']
export const SHOP_TABLES = ['tbl_ledger', 'tbl_business_profile', 'tbl_damage_product', 'tbl_inventory', 'tbl_order', 'tbl_product_price', 'tbl_purchase', 'tbl_special_offer',
  'tbl_tier_price', 'tbl_return', 'tbl_printer_setting', 'tbl_tailor_order', 'tbl_activity_log', 'tbl_purchase_batch', 'tbl_grn', 'tbl_fbr_setting', 'tbl_fbr_invoice', 'tbl_instalment_plan']
/** child table -> [its column, parent table, parent column] */
export const CHILD_TABLES: Record<string, [string, string, string]> = {
  tbl_ledger_transaction: ['ledger_id', 'tbl_ledger', 'ledger_id'],
  tbl_campaign_result: ['campaign_id', 'tbl_campaign', 'campaign_id'],
  tbl_invoice: ['order_id', 'tbl_order', 'order_id'],
  tbl_order_details: ['order_id', 'tbl_order', 'order_id'],
  tbl_product_image: ['product_id', 'tbl_product', 'product_id'],
  tbl_product_tag: ['product_id', 'tbl_product', 'product_id'],
  tbl_purchase_product: ['purchase_id', 'tbl_purchase', 'purchase_id'],
  tbl_return_item: ['return_id', 'tbl_return', 'return_id'],
  tbl_tailor_order_status_log: ['tailor_order_id', 'tbl_tailor_order', 'tailor_order_id'],
  tbl_stock_transfer_item: ['transfer_id', 'tbl_stock_transfer', 'transfer_id'],
  tbl_stock_transfer_payment: ['transfer_id', 'tbl_stock_transfer', 'transfer_id'],
  tbl_grn_item: ['grn_id', 'tbl_grn', 'grn_id'],
  tbl_instalment: ['plan_id', 'tbl_instalment_plan', 'plan_id'],
  tbl_instalment_payment: ['plan_id', 'tbl_instalment_plan', 'plan_id'],
  user_role: ['email', 'user', 'email'],
}
export const ALL_TABLES = [...TENANT_TABLES, ...SHOP_TABLES, 'tbl_stock_transfer', ...Object.keys(CHILD_TABLES)]

export function filterFor(table: string, tenantId: number, shopIds: number[]): { sql: string; params: unknown[] } {
  const inShops = shopIds.length ? `(${shopIds.map(() => '?').join(',')})` : '(NULL)'
  if (TENANT_TABLES.includes(table)) return { sql: 'tenant_id = ?', params: [tenantId] }
  if (SHOP_TABLES.includes(table)) return { sql: `shop_id IN ${inShops}`, params: [...shopIds] }
  if (table === 'tbl_stock_transfer') return { sql: `from_shop_id IN ${inShops} AND to_shop_id IN ${inShops}`, params: [...shopIds, ...shopIds] }
  const child = CHILD_TABLES[table]
  if (child) {
    const [col, parent, parentCol] = child
    const pf = filterFor(parent, tenantId, shopIds)
    return { sql: `\`${col}\` IN (SELECT \`${parentCol}\` FROM \`${parent}\` WHERE ${pf.sql})`, params: pf.params }
  }
  throw new Error(`No rule for ${table}`)
}

export async function shopIdsOf(db: Db, tenantId: number): Promise<number[]> {
  const rows = (await db.$queryRawUnsafe('SELECT shop_id FROM tbl_shop WHERE tenant_id = ?', tenantId)) as { shop_id: number }[]
  return rows.map((r) => Number(r.shop_id))
}

export async function exportTenantTables(db: Db, tenantId: number): Promise<Record<string, any[]>> {
  const shopIds = await shopIdsOf(db, tenantId)
  const tables: Record<string, any[]> = {}
  for (const t of ALL_TABLES) {
    const f = filterFor(t, tenantId, shopIds)
    tables[t] = (await db.$queryRawUnsafe(`SELECT * FROM \`${t}\` WHERE ${f.sql}`, ...f.params)) as any[]
    // the FBR access token is a credential: it never leaves the system in a backup (the shop re-enters it after a restore)
    if (t === 'tbl_fbr_setting') tables[t] = tables[t].map((r) => ({ ...r, token_enc: null }))
    if (t === 'tbl_instalment_setting') tables[t] = tables[t].map((r) => ({ ...r, sms_url_enc: null })) // SMS key never leaves in a backup
  }
  return tables
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/
function toSqlValue(v: unknown): unknown {
  if (v === undefined) return null
  if (typeof v === 'string' && ISO.test(v)) return v.replace('T', ' ').replace('Z', '')
  if (v !== null && typeof v === 'object') return JSON.stringify(v)
  return v
}
const COL = /^[A-Za-z0-9_]+$/

export type RestoreSummary = { deleted: number; inserted: number; tables: Record<string, number> }

/** Throws (before touching the database) if the backup is malformed or tries to reach outside the customer. */
export function validateBackup(backup: any, tenantId: number): void {
  if (!backup || typeof backup !== 'object' || typeof backup.tables !== 'object' || !backup.tables) throw new Error('Not a valid backup file.')
  if (Number(backup.tenant_id) !== tenantId) throw new Error(`This backup belongs to customer #${backup.tenant_id ?? '?'}, not #${tenantId}.`)
  const t = backup.tables as Record<string, any[]>
  for (const name of Object.keys(t)) {
    if (!ALL_TABLES.includes(name)) throw new Error(`Backup contains an unknown table: ${name}`)
    if (!Array.isArray(t[name])) throw new Error(`Table ${name} is not a list of rows.`)
  }
  if (!t.tbl_shop?.length) throw new Error('Backup has no shops — refusing to restore an empty account.')
  for (const [name, rows] of Object.entries(t)) for (const r of rows) for (const c of Object.keys(r)) if (!COL.test(c)) throw new Error(`Bad column name in ${name}.`)

  const shops = new Set(t.tbl_shop.map((r) => Number(r.shop_id)))
  const ids = (table: string, col: string) => new Set((t[table] ?? []).map((r) => String(r[col])))
  for (const name of SHOP_TABLES) for (const r of t[name] ?? []) if (!shops.has(Number(r.shop_id))) throw new Error(`${name} row points to a shop outside this customer.`)
  for (const r of t.tbl_stock_transfer ?? []) if (!shops.has(Number(r.from_shop_id)) || !shops.has(Number(r.to_shop_id))) throw new Error('A stock transfer points to a shop outside this customer.')
  for (const u of t.user ?? []) if (u.shop_id != null && !shops.has(Number(u.shop_id))) throw new Error('A user points to a shop outside this customer.')
  for (const [name, [col, parent, parentCol]] of Object.entries(CHILD_TABLES)) {
    const ok = ids(parent, parentCol)
    for (const r of t[name] ?? []) if (!ok.has(String(r[col]))) throw new Error(`${name} row points to a missing ${parent}.`)
  }
}

/**
 * Replace ONE customer's data with the backup. All-or-nothing: any error rolls everything back.
 * Other customers are never touched (deletes are filtered; inserted rows are forced into this tenant).
 */
export async function restoreTenant(db: Db, tenantId: number, backup: any): Promise<RestoreSummary> {
  validateBackup(backup, tenantId)
  const t = backup.tables as Record<string, any[]>
  const summary: RestoreSummary = { deleted: 0, inserted: 0, tables: {} }

  await db.$transaction(async (tx: Db) => {
    const shopIds = await shopIdsOf(tx, tenantId)
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=0')
    // 1) delete the customer's current rows (children first is not required with FK checks off, but filters need the parents present)
    const order = [...Object.keys(CHILD_TABLES), 'tbl_stock_transfer', ...SHOP_TABLES, ...TENANT_TABLES.filter((x) => x !== 'user' && x !== 'tbl_shop'), 'user', 'tbl_shop']
    for (const name of order) {
      const f = filterFor(name, tenantId, shopIds)
      summary.deleted += Number(await tx.$executeRawUnsafe(`DELETE FROM \`${name}\` WHERE ${f.sql}`, ...f.params)) || 0
    }
    // 2) insert from the backup, forcing the tenant on every tenant-owned row
    for (const name of ALL_TABLES) {
      const rows = t[name] ?? []
      if (!rows.length) continue
      const isTenantTable = TENANT_TABLES.includes(name)
      const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))))
      const colList = columns.map((c) => `\`${c}\``).join(', ')
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200)
        const values: unknown[] = []
        for (const r of chunk) {
          const row = { ...r }
          if (isTenantTable) row.tenant_id = tenantId
          if (name === 'user') row.is_platform_admin = 0
          for (const c of columns) values.push(toSqlValue(row[c]))
        }
        const ph = chunk.map(() => `(${columns.map(() => '?').join(',')})`).join(',')
        await tx.$executeRawUnsafe(`INSERT INTO \`${name}\` (${colList}) VALUES ${ph}`, ...values)
      }
      summary.inserted += rows.length
      summary.tables[name] = rows.length
    }
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=1')
  }, { timeout: 120000, maxWait: 10000 })
  return summary
}
