import { currentTenant, rawPrisma } from '../prisma'

export class RestaurantDisabledError extends Error {
  constructor() { super('The Restaurant module is not enabled for your account.'); this.name = 'RestaurantDisabledError' }
}

/** Server-side check for every restaurant action (the menu alone is not a lock). */
export async function assertRestaurantEnabled(): Promise<number> {
  const { tenantId } = await currentTenant()
  if (!tenantId) throw new RestaurantDisabledError()
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { restaurant_enabled: true } })
  if (!t?.restaurant_enabled) throw new RestaurantDisabledError()
  return tenantId
}

/** Recipes are shared by restaurants and bakeries. */
export async function assertKitchenEnabled(): Promise<number> {
  const { tenantId } = await currentTenant()
  if (!tenantId) throw new RestaurantDisabledError()
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { restaurant_enabled: true, business_type: true } })
  if (t?.restaurant_enabled || t?.business_type === 'bakery') return tenantId
  if (await rawPrisma.tbl_shop.findFirst({ where: { tenant_id: tenantId, business_type: 'bakery', is_active: true }, select: { shop_id: true } })) return tenantId
  throw new Error('Recipes are part of the Restaurant and Bakery modules.')
}

/** Bakery screens: the account has a bakery shop. */
export async function assertBakeryEnabled(): Promise<number> {
  const { tenantId } = await currentTenant()
  if (!tenantId) throw new Error('The Bakery module is not enabled for your account.')
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { business_type: true } })
  if (t?.business_type === 'bakery') return tenantId
  if (await rawPrisma.tbl_shop.findFirst({ where: { tenant_id: tenantId, business_type: 'bakery', is_active: true }, select: { shop_id: true } })) return tenantId
  throw new Error('The Bakery module is not enabled for your account. Set a shop’s business type to Bakery in Settings → Branches.')
}
