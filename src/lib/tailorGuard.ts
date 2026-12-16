import { currentTenant, rawPrisma } from './prisma'

/** The platform owner switches the Tailor module per customer. Server actions must honour it, not just the menu. */
export class TailorDisabledError extends Error {
  constructor() { super('The Tailor module is not enabled for your account.'); this.name = 'TailorDisabledError' }
}

const cache = new Map<number, { v: boolean; t: number }>()
const TTL_MS = 10_000

export async function tailorEnabled(): Promise<boolean> {
  const { tenantId } = await currentTenant()
  if (!tenantId) return true // platform admin / scripts: other layers decide
  const hit = cache.get(tenantId)
  if (hit && Date.now() - hit.t < TTL_MS) return hit.v
  const row = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { tailor_enabled: true } })
  const v = row?.tailor_enabled === true
  cache.set(tenantId, { v, t: Date.now() })
  return v
}

export async function assertTailorEnabled(): Promise<void> {
  if (!(await tailorEnabled())) throw new TailorDisabledError()
}
