'use server'
import { prisma } from '@/lib/prisma'
import { Prisma } from '@prisma/client'
import { getShopScope, scopeShopIds } from '@/lib/getShopScope'

// ids: this account's shops only (raw SQL is not tenant-scoped)
async function sumSince(since: Date, ids: Prisma.Sql): Promise<number> {
  const posResult: any[] = await prisma.$queryRaw`SELECT COALESCE(SUM(CAST(grand_total - refunded_total AS DOUBLE)),0) AS v FROM tbl_order WHERE order_status IN (2,4) AND order_date >= ${since} AND shop_id IN (${ids})`

  // Cash-basis, same as getRevenue.ts — sums what's actually been paid
  // on tailor orders, not their full order value.
  const tailorResult: any[] = await prisma.$queryRaw`SELECT COALESCE(SUM(CAST(advance_paid AS DOUBLE)),0) AS v FROM tbl_tailor_order WHERE status != 'cancelled' AND order_date >= ${since} AND shop_id IN (${ids})`

  return Number(posResult[0]?.v || 0) + Number(tailorResult[0]?.v || 0)
}

export async function getSalesByPeriod() {
  const now = new Date()
  const startOfDay   = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const startOfWeek  = new Date(startOfDay)
  startOfWeek.setDate(startOfDay.getDate() - startOfDay.getDay())
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
  const startOfYear  = new Date(now.getFullYear(), 0, 1)

  const ids = Prisma.join(await scopeShopIds(await getShopScope()))

  // Status 2 = confirmed, Status 4 = exchanged (money kept)
  const [daily, weekly, monthly, yearly] = await Promise.all([
    sumSince(startOfDay, ids),
    sumSince(startOfWeek, ids),
    sumSince(startOfMonth, ids),
    sumSince(startOfYear, ids),
  ])

  return {
    dailySales:   daily,
    weeklySales:  weekly,
    monthlySales: monthly,
    yearlySales:  yearly,
  }
}
