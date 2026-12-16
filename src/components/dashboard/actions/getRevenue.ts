'use server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIds } from '@/lib/getShopScope'

// Raw SQL is not tenant-scoped: always limit to this account's shops (scopeShopIds).
export async function getRevenue() {
  const ids = Prisma.join(await scopeShopIds(await getShopScope()))
  // Status 2 = confirmed, 4 = exchanged (money stays); 3 = refunded — excluded
  const pos: any[] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(CAST(grand_total - refunded_total AS DOUBLE)), 0) AS total
    FROM tbl_order WHERE order_status IN (2, 4) AND shop_id IN (${ids})`
  // tailor income is cash received (advance_paid), not the order value
  const tailor: any[] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(CAST(advance_paid AS DOUBLE)), 0) AS total
    FROM tbl_tailor_order WHERE status != 'cancelled' AND shop_id IN (${ids})`
  return Number(pos[0]?.total || 0) + Number(tailor[0]?.total || 0)
}
