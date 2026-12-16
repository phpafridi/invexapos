// Recipes: used by every sale (AddOrder) — cheap no-op for shops without recipes.
import { prisma } from '../prisma'
import { dishCost, ingredientUsage } from './maths'

export type DishRecipe = { cost: number; lines: { ingredient_id: number; qty: number }[] }

/** Recipes for the given products, with their cost at this shop's buying prices. */
export async function recipesFor(productIds: number[], shopId: number): Promise<Map<number, DishRecipe>> {
  const out = new Map<number, DishRecipe>()
  if (!productIds.length) return out
  const rows = await prisma.tbl_recipe.findMany({ where: { dish_id: { in: productIds } } })
  if (!rows.length) return out
  const ingIds = Array.from(new Set(rows.map(r => r.ingredient_id)))
  const prices = await prisma.tbl_product_price.findMany({ where: { product_id: { in: ingIds }, shop_id: shopId }, select: { product_id: true, buying_price: true } })
  const cost = new Map(prices.map(p => [p.product_id, Number(p.buying_price)]))
  for (const id of new Set(rows.map(r => r.dish_id))) {
    const lines = rows.filter(r => r.dish_id === id).map(r => ({ ingredient_id: r.ingredient_id, qty: Number(r.qty) }))
    out.set(id, { lines, cost: dishCost(lines.map(l => ({ ...l, cost: cost.get(l.ingredient_id) ?? 0 }))) })
  }
  return out
}

/** Take ingredients out of stock (sign -1) or put them back (sign +1). */
export async function useIngredients(shopId: number, sold: { product_id: number; qty: number }[], recipes: Map<number, DishRecipe>, sign: 1 | -1) {
  const usage = ingredientUsage(sold, new Map(Array.from(recipes, ([k, v]) => [k, v.lines])))
  for (const [ingredientId, qty] of usage) {
    const delta = sign * qty
    const updated = await prisma.$executeRaw`UPDATE tbl_inventory SET product_quantity = product_quantity + ${delta} WHERE product_id = ${ingredientId} AND shop_id = ${shopId}`
    if (!updated) await prisma.$executeRaw`INSERT INTO tbl_inventory (product_id, shop_id, product_quantity) VALUES (${ingredientId}, ${shopId}, ${delta})`
  }
}

/**
 * The recipes whose ingredients a SALE should take out of stock: none when the shop keeps ingredients as expenses,
 * and never for items made in batches (bakery) — their ingredients were used when they were baked.
 */
export async function recipesToUseOnSale(recipes: Map<number, DishRecipe>, shopId: number): Promise<Map<number, DishRecipe>> {
  if (!recipes.size) return recipes
  const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
  if (shop && !shop.ingredient_stock) return new Map()
  const made = new Set((await prisma.tbl_product.findMany({ where: { product_id: { in: Array.from(recipes.keys()) }, made_here: true }, select: { product_id: true } })).map(p => p.product_id))
  if (!made.size) return recipes
  return new Map(Array.from(recipes).filter(([id]) => !made.has(id)))
}

/**
 * Restaurant: the kitchen got these items (KOT sent) → their ingredients leave stock now (direction -1),
 * or come back (+1) when an item is voided / the order cancelled before the kitchen marked it Ready.
 * Respects "ingredients as expenses" (no stock kept) and batch-made items.
 */
export async function useTicketIngredients(shopId: number, items: { product_id: number; qty: number }[], direction: 1 | -1) {
  if (!items.length) return
  const rec = await recipesToUseOnSale(await recipesFor(items.map(i => i.product_id), shopId), shopId)
  if (rec.size) await useIngredients(shopId, items, rec, direction)
}

/**
 * Restaurant: the kitchen pressed Ready on this kitchen ticket → the dishes are made, so their ingredients leave stock
 * now (e.g. pizza needs 0.25 kg beef → 0.25 kg comes off). Items already counted (stock_used) are skipped, so pressing
 * Ready again, Recall → Ready, or billing later never takes them twice.
 */
export async function useReadyKotIngredients(kotId: number, shopId: number) {
  const items = await prisma.tbl_rest_ticket_item.findMany({ where: { kot_id: kotId, void: false, stock_used: false }, select: { item_id: true, product_id: true, qty: true } })
  if (!items.length) return
  await prisma.tbl_rest_ticket_item.updateMany({ where: { item_id: { in: items.map(i => i.item_id) }, stock_used: false }, data: { stock_used: true } })
  await useTicketIngredients(shopId, items.map(i => ({ product_id: i.product_id, qty: Number(i.qty) })), -1)
}
