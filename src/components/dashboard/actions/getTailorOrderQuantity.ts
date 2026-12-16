'use server'
import { assertTailorEnabled, tailorEnabled } from '@/lib/tailorGuard'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeWhere } from '@/lib/getShopScope'

export async function getTailorOrderQuantity(): Promise<number> {
  if (!(await tailorEnabled())) return 0
  const scope = await getShopScope()
  return prisma.tbl_tailor_order.count({
    where: { status: { not: 'cancelled' }, ...scopeWhere(scope) },
  })
}
