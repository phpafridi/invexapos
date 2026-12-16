import { currentTenant, rawPrisma } from '../prisma'

/** The platform owner switches the FBR module per customer. Settings pages / APIs must honour it, not just the menu. */
export class FbrDisabledError extends Error {
  constructor() { super('FBR integration is not enabled for your account.'); this.name = 'FbrDisabledError' }
}

const cache = new Map<number, { v: boolean; t: number }>()
const TTL_MS = 10_000

export async function fbrEnabledForTenant(tenantId: number): Promise<boolean> {
  const hit = cache.get(tenantId)
  if (hit && Date.now() - hit.t < TTL_MS) return hit.v
  const row = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { fbr_enabled: true } })
  const v = row?.fbr_enabled === true
  cache.set(tenantId, { v, t: Date.now() })
  return v
}

/** Unlike Tailor, anonymous / platform contexts get FALSE: FBR only ever applies inside a customer account that has it switched on. */
export async function fbrEnabled(): Promise<boolean> {
  const { tenantId } = await currentTenant()
  if (!tenantId) return false
  return fbrEnabledForTenant(tenantId)
}

export async function assertFbrEnabled(): Promise<void> {
  if (!(await fbrEnabled())) throw new FbrDisabledError()
}

export function clearFbrCache(tenantId?: number) {
  if (tenantId === undefined) cache.clear(); else cache.delete(tenantId)
}
