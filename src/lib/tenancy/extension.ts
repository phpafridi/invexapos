import { applyTenantScope, isScopedModel, CHILD_PARENT } from './tenantScope'

type QueryArgs = { model: string; operation: string; args: any; query: (a: any) => Promise<any> }

/**
 * Prisma client extension that confines every query to one tenant. Pure wiring: the tenant comes from
 * `resolveTenant` (request header in the app, a fixed id for jobs/tests) and the tenant's shops from
 * `shopIdsFor`. `onShopWrite` lets the host drop its cached shop list after a shop changes.
 */
export type TenantResolution = { tenantId: number | null; inRequest: boolean }

export class NotAuthenticatedError extends Error {
  constructor() { super('Please log in to continue.'); this.name = 'NotAuthenticatedError' }
}

export function makeTenantExtension(opts: {
  /** tenantId null + inRequest true  = an anonymous/platform request  -> tenant tables are DENIED (fail closed)
   *  tenantId null + inRequest false = a script/cron with no request    -> unrestricted (it must use rawPrisma deliberately) */
  resolveTenant: () => Promise<TenantResolution>
  shopIdsFor: (tenantId: number) => Promise<number[]>
  onShopWrite?: (tenantId: number) => void
}) {
  return {
    name: 'tenant-isolation',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }: QueryArgs) {
          const child = model in CHILD_PARENT
          if (!isScopedModel(model) && !child) return query(args)
          const { tenantId, inRequest } = await opts.resolveTenant()
          // child rows (sale lines, invoices…): confined through their parent when a customer is logged in
          if (child && !isScopedModel(model)) {
            if (tenantId === null) return query(args)
            return query(applyTenantScope(model, operation, args, { tenantId, shopIds: await opts.shopIdsFor(tenantId) }))
          }
          if (tenantId === null) {
            if (inRequest) throw new NotAuthenticatedError() // no verified login on this request: never fall back to "all customers"
            return query(args)
          }
          const ctx = { tenantId, shopIds: await opts.shopIdsFor(tenantId) }
          const result = await query(applyTenantScope(model, operation, args, ctx))
          const isRead = operation.startsWith('find') || ['count', 'aggregate', 'groupBy'].includes(operation)
          if (model === 'tbl_shop' && !isRead) opts.onShopWrite?.(tenantId)
          return result
        },
      },
    },
  }
}
