// lib/prisma.ts
import { PrismaClient } from '@prisma/client'
import { makeTenantExtension, type TenantResolution } from './tenancy/extension'
import { TENANT_HEADER, verifyTenantHeader } from './tenancy/tenantContext'

const globalForPrisma = global as unknown as { rawPrisma?: PrismaClient; shopIdCache?: Map<number, { ids: number[]; at: number }> }

/**
 * UNSCOPED client. Sees every customer's data. Only for platform code that must cross tenants:
 * billing/cron/webhooks, the /platform admin area, login (finding a user by email) and signup.
 * Everything else must use `prisma` below.
 */
export const rawPrisma: PrismaClient =
  globalForPrisma.rawPrisma ||
  new PrismaClient({
    datasources: { db: { url: process.env.DATABASE_URL } },
    transactionOptions: { maxWait: 5000, timeout: 10000 },
  })
if (process.env.NODE_ENV !== 'production') globalForPrisma.rawPrisma = rawPrisma

const shopIdCache = (globalForPrisma.shopIdCache ||= new Map())
const SHOP_CACHE_MS = 10_000

export function clearTenantShopCache(tenantId?: number) {
  if (tenantId === undefined) shopIdCache.clear()
  else shopIdCache.delete(tenantId)
}

async function shopIdsFor(tenantId: number): Promise<number[]> {
  const hit = shopIdCache.get(tenantId)
  if (hit && Date.now() - hit.at < SHOP_CACHE_MS) return hit.ids
  const rows = await rawPrisma.tbl_shop.findMany({ where: { tenant_id: tenantId }, select: { shop_id: true } })
  const ids = rows.map((r) => r.shop_id)
  shopIdCache.set(tenantId, { ids, at: Date.now() })
  return ids
}

/** The verified tenant of the current request, and whether we are inside a web request at all. */
export async function currentTenant(): Promise<TenantResolution> {
  let h: Headers
  try {
    const { headers } = await import('next/headers')
    h = await headers()
  } catch {
    return { tenantId: null, inRequest: false } // outside a request (scripts, jobs) — callers must use rawPrisma deliberately
  }
  return { tenantId: await verifyTenantHeader(h.get(TENANT_HEADER)), inRequest: true }
}

/**
 * TENANT-SCOPED client — the default for all application code. Every query on a tenant-owned
 * table is automatically confined to the logged-in customer's account (taken from the signed
 * request header set by middleware).
 */
export const prisma = rawPrisma.$extends(makeTenantExtension({ resolveTenant: currentTenant, shopIdsFor, onShopWrite: clearTenantShopCache }))

/**
 * A client pinned to ONE tenant regardless of the request — for signup/provisioning and
 * background jobs that act on behalf of a specific customer.
 */
export function tenantClient(tenantId: number) {
  return rawPrisma.$extends(makeTenantExtension({ resolveTenant: async () => ({ tenantId, inRequest: false }), shopIdsFor, onShopWrite: clearTenantShopCache }))
}
