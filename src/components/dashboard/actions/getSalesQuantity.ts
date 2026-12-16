'use server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIds } from '@/lib/getShopScope'

/** Completed sales (confirmed + exchanged) of this account's shops only. */
export async function getSalesQuantity() {
  const ids = Prisma.join(await scopeShopIds(await getShopScope()))
  const result: any[] = await prisma.$queryRaw`SELECT COUNT(*) AS cnt FROM tbl_order WHERE order_status IN (2, 4) AND shop_id IN (${ids})`
  return Number(result[0]?.cnt || 0)
}
