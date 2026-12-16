// Which permissions can be given to staff in THIS account. The Add / Edit staff form shows only these, and the
// server drops anything else when saving — a restaurant never offers Tailor, Warehouse or Instalments, a one-shop
// account never offers Franchises, and so on.
import { prisma } from '@/lib/prisma'
import { featuresFor } from '@/lib/businessTypes'

export type { StaffProfile } from '@/lib/staffMenuFilter'
import { menusFor, allowedPaths, type StaffProfile } from '@/lib/staffMenuFilter'
export { menusFor, allowedPaths }

export async function staffProfile(tenantId: number | null | undefined): Promise<StaffProfile> {
  const all: StaffProfile = { restaurant: true, bakery: true, food: false, bakeOnly: false, tailor: true, instalments: true, warehouse: true, multi: true, serials: true }
  if (!tenantId) return all // single-install (no SaaS tenant): everything
  const t = await prisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { business_type: true, restaurant_enabled: true, tailor_enabled: true, instalments_enabled: true } })
  if (!t) return { ...all, restaurant: false, bakery: false, tailor: false, instalments: false, warehouse: false, multi: false, serials: false }
  const shops = await prisma.tbl_shop.findMany({ where: { tenant_id: tenantId, is_active: true }, select: { business_type: true, is_warehouse: true, is_head_office: true } })
  const types = [t.business_type, ...shops.map(s => s.business_type)].filter(Boolean) as string[]
  const f = featuresFor(types)
  const real = shops.filter(s => !s.is_head_office && !s.is_warehouse)
  const kinds = new Set(real.map(s => s.business_type).filter(Boolean))
  if (!kinds.size && t.business_type) kinds.add(t.business_type)
  return {
    restaurant: t.restaurant_enabled || f.restaurant,
    bakery: f.bakery,
    food: kinds.size > 0 && Array.from(kinds).every(k => k === 'restaurant'),
    bakeOnly: kinds.size > 0 && Array.from(kinds).every(k => k === 'bakery'),
    tailor: t.tailor_enabled || f.tailor,
    instalments: t.instalments_enabled,
    warehouse: shops.some(s => s.is_warehouse),
    multi: real.length > 1 || shops.some(s => s.is_head_office),
    serials: f.serials,
  }
}

/** Keep only permissions this account offers (used when staff are saved). */
export async function cleanStaffPermissions(tenantId: number | null | undefined, menus: string[]): Promise<string[]> {
  const ok = allowedPaths(menusFor(await staffProfile(tenantId)))
  return Array.from(new Set(menus.map(m => String(m)).filter(m => ok.has(m))))
}
