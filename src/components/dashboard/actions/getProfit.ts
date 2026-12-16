'use server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIds } from '@/lib/getShopScope'
import { exchangeEffects } from '@/lib/exchanges'

// Profit = money kept from sales (after refunds, without tax) − cost of the goods sold (buying / recipe price at the time
// of sale) + cost of goods that came back on refunds, + tailor cash received. Only this account's shops (raw SQL is not
// tenant-scoped — see scopeShopIds).
export async function getProfit() {
  const shopIds = await scopeShopIds(await getShopScope())
  const ids = Prisma.join(shopIds)
  const rev: any[] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(CAST(o.grand_total - o.refunded_total - o.total_tax AS DOUBLE)), 0) AS net
    FROM tbl_order o WHERE o.order_status IN (2, 4) AND o.shop_id IN (${ids})`
  const cost: any[] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(CAST(d.buying_price * d.product_quantity AS DOUBLE)), 0) AS cogs
    FROM tbl_order_details d JOIN tbl_order o ON o.order_id = d.order_id
    WHERE o.order_status IN (2, 4) AND o.shop_id IN (${ids})`
  const back: any[] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(CAST(ri.qty * COALESCE(
      (SELECT d.buying_price FROM tbl_order_details d WHERE d.order_id = o.order_id AND d.product_id = ri.product_id LIMIT 1),
      (SELECT pp.buying_price FROM tbl_product_price pp WHERE pp.product_id = ri.product_id AND pp.shop_id = o.shop_id LIMIT 1),
      0) AS DOUBLE)), 0) AS cost
    FROM tbl_return_item ri JOIN tbl_return r ON r.return_id = ri.return_id JOIN tbl_order o ON o.order_id = r.order_id
    WHERE ri.item_type = 'returned' AND r.return_type = 'payment' AND o.order_status IN (2, 4) AND o.shop_id IN (${ids})`
  const tailor: any[] = await prisma.$queryRaw`
    SELECT COALESCE(SUM(CAST(advance_paid AS DOUBLE)), 0) AS total
    FROM tbl_tailor_order WHERE status != 'cancelled' AND shop_id IN (${ids})`
  // exchanges: the item that came back is stock again, the replacement left the shop
  const exOrders = await prisma.tbl_return.findMany({ where: { return_type: 'exchange', shop_id: { in: shopIds }, order: { order_status: { in: [2, 4] } } }, select: { order_id: true } })
  // and the sale's value moves only by the exchange difference (new items − discount − returned items)
  let exCost = 0, exDiff = 0
  for (const e of (await exchangeEffects(exOrders.map(o => o.order_id))).values()) { exCost += e.costOut - e.costBack; exDiff += e.diff }
  return Number(rev[0]?.net || 0) + exDiff - Number(cost[0]?.cogs || 0) + Number(back[0]?.cost || 0) - exCost + Number(tailor[0]?.total || 0)
}
