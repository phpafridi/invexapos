/**
 * Pure tenant-isolation rules (no Next.js / Prisma imports, so they can be unit-tested).
 *
 * The tenant-scoped Prisma client (src/lib/prisma.ts) calls applyTenantScope() on every
 * query. Result: application code can never read or write another customer's rows, even
 * if a developer forgets a `where: { shop_id }` somewhere.
 *
 * Three kinds of table:
 *  - TENANT_COLUMN models carry their own tenant_id (shared catalog rows, settings, shops, users).
 *  - SHOP_COLUMN models carry a NOT-NULL shop_id; a tenant owns a set of shops.
 *  - everything else is either a child row reached through a scoped parent (order_details ...)
 *    or a global/platform table (tenant, plan, payment, login attempts ...).
 */

export const TENANT_COLUMN_MODELS = new Set([
  'tbl_shop', 'User',
  'tbl_measurement_unit', 'tbl_category', 'tbl_subcategory', 'tbl_customer', 'tbl_product', 'tbl_supplier', 'tbl_tax',
  'tbl_theme_setting', 'tbl_sync_setting', 'tbl_notification_config', 'tbl_tailor_style_option',
  'tbl_attribute', 'tbl_attribute_set', 'tbl_tag', 'tbl_campaign', 'tbl_localization', 'tbl_instalment_setting', 'tbl_recipe',
])

export const SHOP_COLUMN_MODELS = new Set([
  'tbl_ledger', 'tbl_business_profile', 'tbl_damage_product', 'tbl_inventory', 'tbl_order', 'tbl_product_price',
  'tbl_purchase', 'tbl_special_offer', 'tbl_tier_price', 'tbl_return', 'tbl_printer_setting', 'tbl_tailor_order',
  'tbl_activity_log', 'tbl_purchase_batch', 'tbl_grn', 'tbl_fbr_setting', 'tbl_fbr_invoice', 'tbl_instalment_plan',
  'tbl_rest_area', 'tbl_rest_table', 'tbl_rest_ticket', 'tbl_expense', 'tbl_rest_setting', 'tbl_rest_rider', 'tbl_warranty_claim',
  'tbl_staff', 'tbl_salary_entry', 'tbl_bake_batch', 'tbl_cake_order', 'tbl_supplier_payment',
])

/** Transfers belong to two shops; both must be inside the tenant. */
export const TRANSFER_MODEL = 'tbl_stock_transfer'

/** Models that are intentionally NOT tenant-filtered (platform tables, global reference data, child rows). */
export const UNSCOPED_MODELS = new Set([
  'tbl_tenant', 'tbl_plan', 'tbl_platform_setting', 'tbl_password_reset', 'tbl_payment', 'tbl_payment_account', 'tbl_subscription_event', 'tbl_api_key',
  'tbl_login_attempt', 'tbl_card_scan_attempt', 'tbl_client_submission',
  'countries', 'tbl_menu', 'Account', 'Session', 'VerificationToken', 'User_role',
  // child rows: always reached through a scoped parent
  'tbl_ledger_transaction', 'tbl_campaign_result', 'tbl_invoice', 'tbl_order_details', 'tbl_product_image',
  'tbl_product_tag', 'tbl_purchase_product', 'tbl_return_item', 'tbl_tailor_order_status_log',
  'tbl_stock_transfer_item', 'tbl_stock_transfer_payment', 'tbl_entity_photo', 'tbl_grn_item', 'tbl_instalment', 'tbl_instalment_payment', 'tbl_rest_ticket_item', 'tbl_rest_kot',
])

export type TenantCtx = { tenantId: number; shopIds: number[] }

/**
 * Child rows have no tenant column of their own. READS of them are confined through their parent, so a screen that
 * filters by `order: {}` (e.g. Head Office "all shops") can never see another customer's rows.
 */
export const CHILD_PARENT: Record<string, { relation: string; parent: string }> = {
  tbl_order_details: { relation: 'order', parent: 'tbl_order' },
  tbl_invoice: { relation: 'order', parent: 'tbl_order' },
  tbl_return_item: { relation: 'return_record', parent: 'tbl_return' },
  tbl_purchase_product: { relation: 'purchase', parent: 'tbl_purchase' },
  tbl_rest_ticket_item: { relation: 'ticket', parent: 'tbl_rest_ticket' },
  tbl_rest_kot: { relation: 'ticket', parent: 'tbl_rest_ticket' },
  tbl_instalment: { relation: 'plan', parent: 'tbl_instalment_plan' },
  tbl_instalment_payment: { relation: 'plan', parent: 'tbl_instalment_plan' },
  tbl_ledger_transaction: { relation: 'ledger', parent: 'tbl_ledger' },
  tbl_grn_item: { relation: 'grn', parent: 'tbl_grn' },
  tbl_tailor_order_status_log: { relation: 'tailor_order', parent: 'tbl_tailor_order' },
}
const CHILD_READ_OPS = new Set(['findFirst', 'findFirstOrThrow', 'findMany', 'count', 'aggregate', 'groupBy', 'updateMany', 'deleteMany'])

const WHERE_OPS = new Set([
  'findFirst', 'findFirstOrThrow', 'findMany', 'findUnique', 'findUniqueOrThrow',
  'count', 'aggregate', 'groupBy', 'update', 'updateMany', 'delete', 'deleteMany', 'upsert',
])

export function isScopedModel(model: string): boolean {
  return TENANT_COLUMN_MODELS.has(model) || SHOP_COLUMN_MODELS.has(model) || model === TRANSFER_MODEL
}

/** The where-fragment that confines a query to the tenant. */
export function tenantFilter(model: string, ctx: TenantCtx): Record<string, unknown> | null {
  if (TENANT_COLUMN_MODELS.has(model)) return { tenant_id: ctx.tenantId }
  if (SHOP_COLUMN_MODELS.has(model)) return { shop_id: { in: ctx.shopIds } }
  if (model === TRANSFER_MODEL) return { from_shop_id: { in: ctx.shopIds }, to_shop_id: { in: ctx.shopIds } }
  return null
}

function andWhere(where: any, filter: Record<string, unknown>) {
  if (!where || Object.keys(where).length === 0) return { AND: [filter] }
  const existing = where.AND ? (Array.isArray(where.AND) ? where.AND : [where.AND]) : []
  return { ...where, AND: [...existing, filter] }
}

function assertShopAllowed(value: unknown, ctx: TenantCtx, field: string) {
  if (typeof value === 'number' && !ctx.shopIds.includes(value)) {
    throw new Error(`Tenant isolation: ${field}=${value} does not belong to this account`)
  }
}

function stamp(model: string, data: any, ctx: TenantCtx) {
  if (!data || typeof data !== 'object') return data
  const out = { ...data }
  if (TENANT_COLUMN_MODELS.has(model)) {
    if (out.tenant_id !== undefined && out.tenant_id !== null && out.tenant_id !== ctx.tenantId) {
      throw new Error(`Tenant isolation: cannot write tenant_id=${out.tenant_id} from tenant ${ctx.tenantId}`)
    }
    // relation-style writes ({ tenant: { connect } }) aren't used by this app; the scalar is stamped
    if (!('tenant' in out)) out.tenant_id = ctx.tenantId
    if (model !== 'tbl_shop') assertShopAllowed(out.shop_id, ctx, 'shop_id')
  } else if (SHOP_COLUMN_MODELS.has(model)) {
    assertShopAllowed(out.shop_id, ctx, 'shop_id')
  } else if (model === TRANSFER_MODEL) {
    assertShopAllowed(out.from_shop_id, ctx, 'from_shop_id')
    assertShopAllowed(out.to_shop_id, ctx, 'to_shop_id')
  }
  return out
}

function checkUpdateData(model: string, data: any, ctx: TenantCtx) {
  if (!data || typeof data !== 'object') return
  const t = data.tenant_id
  const tv = t && typeof t === 'object' ? t.set : t
  if (TENANT_COLUMN_MODELS.has(model) && tv !== undefined && tv !== null && tv !== ctx.tenantId) {
    throw new Error('Tenant isolation: cannot move a row to another account')
  }
  for (const f of ['shop_id', 'from_shop_id', 'to_shop_id']) {
    const v = data[f]
    assertShopAllowed(v && typeof v === 'object' ? v.set : v, ctx, f)
  }
}

/**
 * Returns the (possibly rewritten) args for a query. Throws if the query would write into
 * another tenant. Unscoped models and unknown operations pass through untouched.
 */
export function applyTenantScope(model: string, operation: string, args: any, ctx: TenantCtx): any {
  const child = CHILD_PARENT[model]
  if (child && CHILD_READ_OPS.has(operation)) {
    const pf = tenantFilter(child.parent, ctx)
    if (pf) return { ...(args ?? {}), where: andWhere(args?.where, { [child.relation]: pf }) }
  }
  if (!isScopedModel(model)) return args
  const filter = tenantFilter(model, ctx)!
  const next = { ...(args ?? {}) }

  if (WHERE_OPS.has(operation)) next.where = andWhere(next.where, filter)

  if (operation === 'create') next.data = stamp(model, next.data, ctx)
  else if (operation === 'createMany' || operation === 'createManyAndReturn') {
    const rows = Array.isArray(next.data) ? next.data : [next.data]
    next.data = rows.map((r: any) => stamp(model, r, ctx))
  } else if (operation === 'upsert') {
    next.create = stamp(model, next.create, ctx)
    checkUpdateData(model, next.update, ctx)
  } else if (operation === 'update' || operation === 'updateMany') {
    checkUpdateData(model, next.data, ctx)
  }
  return next
}
