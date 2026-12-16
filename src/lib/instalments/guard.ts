import { currentTenant, rawPrisma } from '../prisma'

export class InstalmentsDisabledError extends Error {
  constructor() { super('Instalments are not enabled for your account.'); this.name = 'InstalmentsDisabledError' }
}

/** Server-side check for every instalment action (the menu alone is not a lock). */
export async function assertInstalmentsEnabled(): Promise<number> {
  const { tenantId } = await currentTenant()
  if (!tenantId) throw new InstalmentsDisabledError()
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { instalments_enabled: true } })
  if (!t?.instalments_enabled) throw new InstalmentsDisabledError()
  return tenantId
}
