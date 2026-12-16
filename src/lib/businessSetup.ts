// Server side of business types: sets a shop's type, switches on the modules it needs and adds the starter
// categories and product options (sizes, colours, generic name…) that are still missing. Never removes anything.
import { rawPrisma } from './prisma'
import { businessType, normalizeBusinessType, type BusinessType } from './businessTypes'

export async function applyBusinessType(tenantId: number, shopId: number | null, raw: unknown, opts: { main?: boolean; actor?: string } = {}): Promise<BusinessType> {
  const type = normalizeBusinessType(raw)
  const info = businessType(type)
  if (shopId) await rawPrisma.tbl_shop.updateMany({ where: { shop_id: shopId, tenant_id: tenantId }, data: { business_type: type } })
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { restaurant_enabled: true, tailor_enabled: true } })
  const data: Record<string, unknown> = {}
  if (opts.main) data.business_type = type
  if (info.modules.restaurant && !t?.restaurant_enabled) data.restaurant_enabled = true
  if (info.modules.tailor && !t?.tailor_enabled) data.tailor_enabled = true
  if (Object.keys(data).length) await rawPrisma.tbl_tenant.update({ where: { tenant_id: tenantId }, data })
  if (data.restaurant_enabled || data.tailor_enabled) {
    await rawPrisma.tbl_subscription_event.create({ data: { tenant_id: tenantId, type: 'module_changed', message: `${data.restaurant_enabled ? 'Restaurant' : 'Tailor'} module switched on for business type "${info.label}"`, actor: opts.actor || 'system' } })
  }
  // starter categories / product options (only the missing ones)
  const cats = new Set((await rawPrisma.tbl_category.findMany({ where: { tenant_id: tenantId }, select: { category_name: true } })).map(c => c.category_name.toLowerCase()))
  for (const c of info.categories) if (!cats.has(c.toLowerCase())) await rawPrisma.tbl_category.create({ data: { category_name: c, tenant_id: tenantId } })
  const sets = new Set((await rawPrisma.tbl_attribute_set.findMany({ where: { tenant_id: tenantId }, select: { attribute_name: true } })).map(a => a.attribute_name.toLowerCase()))
  for (const a of info.attributeSets) if (!sets.has(a.toLowerCase())) await rawPrisma.tbl_attribute_set.create({ data: { attribute_name: a, tenant_id: tenantId } })
  return type
}
