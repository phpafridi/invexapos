'use server'
// Kitchen Stock (restaurants and bakeries): ingredients in one simple screen — add an ingredient, "Bought 5 kg for
// Rs 600", see what was used today and what is running low, correct after counting. No purchase forms.
import { prisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { restCtx, fail, num, type R } from '@/lib/restaurant/ctx'
import { asBase, averageCost, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { ingredientUsage } from '@/lib/restaurant/maths'
import { recipesFor } from '@/lib/restaurant/recipes'

const PERMS = ['/dashboard/restaurant/ingredients', '/dashboard/bakery/ingredients', '/dashboard/restaurant/recipes', '/dashboard/bakery/recipes']
const kctx = () => restCtx(PERMS, 'kitchen')
const r2 = (n: number) => Math.round(n * 100) / 100
const pkDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())

export type Ingredient = { product_id: number; name: string; base: BaseUnit; stock: number; low: number; cost: number; usedToday: number; dishes: number; value: number; status: 'ok' | 'low' | 'out' }
export type KitchenStock = { items: Ingredient[]; trackStock: boolean; totals: { value: number; low: number; out: number; boughtToday: number } }

async function rawMaterialCategory(): Promise<number> {
  const c = await prisma.tbl_category.findFirst({ where: { category_name: 'Raw Material' }, select: { category_id: true } })
  if (c) return c.category_id
  return (await prisma.tbl_category.create({ data: { category_name: 'Raw Material', shop_id: null } as any })).category_id
}
async function noTax(): Promise<number> {
  const t = await prisma.tbl_tax.findFirst({ where: { tax_rate: 0 }, select: { tax_id: true } })
  if (t) return t.tax_id
  return (await prisma.tbl_tax.create({ data: { tax_title: 'No Tax', tax_rate: 0, tax_type: 1, shop_id: null } as any })).tax_id
}

export async function getKitchenStock(): Promise<R<KitchenStock>> {
  try {
    const { shopId } = await kctx()
    const recs = await prisma.tbl_recipe.findMany({ select: { dish_id: true, ingredient_id: true } })
    const usedIn = new Map<number, Set<number>>()
    for (const x of recs) { const s = usedIn.get(x.ingredient_id) || new Set(); s.add(x.dish_id); usedIn.set(x.ingredient_id, s) }
    const products = await prisma.tbl_product.findMany({
      where: { status: 1, OR: [{ category: { category_name: 'Raw Material' } }, { product_id: { in: Array.from(usedIn.keys()) } }] },
      select: { product_id: true, product_name: true, measurement_units: true, prices: { where: { shop_id: shopId }, select: { buying_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true, notify_quantity: true } } },
      orderBy: { product_name: 'asc' },
    })
    // used today: dishes that went to the kitchen today (restaurant) and batches baked today (bakery)
    const start = new Date(`${pkDay()}T00:00:00+05:00`)
    const kotIds = (await prisma.tbl_rest_kot.findMany({ where: { created_at: { gte: start }, ticket: { shop_id: shopId } }, select: { kot_id: true } })).map(k => k.kot_id)
    const sent = kotIds.length ? await prisma.tbl_rest_ticket_item.findMany({ where: { stock_used: true, void: false, kot_id: { in: kotIds } }, select: { product_id: true, qty: true } }) : []
    const baked = await prisma.tbl_bake_batch.findMany({ where: { shop_id: shopId, kind: 'made', made_on: new Date(pkDay()) }, select: { product_id: true, qty: true } })
    const lines = [...sent.map(s => ({ product_id: s.product_id, qty: num(s.qty) })), ...baked.map(b => ({ product_id: b.product_id, qty: num(b.qty) }))]
    const rec = await recipesFor(Array.from(new Set(lines.map(l => l.product_id))), shopId)
    const used = ingredientUsage(lines, new Map(Array.from(rec, ([k, v]) => [k, v.lines])))
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    const items: Ingredient[] = products.map(p => {
      const stock = num(p.inventories[0]?.product_quantity), low = num(p.inventories[0]?.notify_quantity), cost = num(p.prices[0]?.buying_price)
      return { product_id: p.product_id, name: p.product_name, base: asBase(p.measurement_units), stock, low, cost, usedToday: r2(used.get(p.product_id) || 0), dishes: usedIn.get(p.product_id)?.size || 0, value: r2(Math.max(0, stock) * cost), status: stock <= 0 ? 'out' : low > 0 && stock <= low ? 'low' : 'ok' }
    })
    const boughtToday = await prisma.tbl_expense.aggregate({ where: { shop_id: shopId, category: 'Ingredients', expense_date: new Date(pkDay()) }, _sum: { amount: true } })
    return { success: true, data: { items, trackStock: shop?.ingredient_stock !== false, totals: { value: r2(items.reduce((s, i) => s + i.value, 0)), low: items.filter(i => i.status === 'low').length, out: items.filter(i => i.status === 'out').length, boughtToday: r2(num(boughtToday._sum.amount)) } } }
  } catch (e) { return fail(e) }
}

/** New ingredient in one line: name, how it is bought, price, how much you have now, when to warn. */
export async function addIngredient(d: { name: string; base: BaseUnit; costPerBig: number; opening: number; lowBig: number }): Promise<R<number>> {
  try {
    const { shopId, name: who } = await kctx()
    const name = (d.name || '').trim().slice(0, 100)
    if (name.length < 2) throw new Error('Enter the ingredient name.')
    const base: BaseUnit = ['g', 'ml', 'pcs'].includes(d.base) ? d.base : 'pcs'
    const f = base === 'pcs' ? 1 : 1000
    if (await prisma.tbl_product.findFirst({ where: { product_name: name }, select: { product_id: true } })) throw new Error('An item with this name already exists.')
    const code = `ING-${Date.now().toString(36).toUpperCase()}`
    const p = await prisma.tbl_product.create({ data: { product_code: code, product_name: name, product_note: 'Ingredient', category_id: await rawMaterialCategory(), barcode_path: '', barcode: code, tax_id: await noTax(), measurement_units: base } as any })
    await prisma.tbl_product_price.create({ data: { product_id: p.product_id, shop_id: shopId, buying_price: Math.max(0, num(d.costPerBig)) / f, selling_price: 0 } })
    await prisma.tbl_inventory.create({ data: { product_id: p.product_id, shop_id: shopId, product_quantity: Math.max(0, num(d.opening)) * f, notify_quantity: Math.max(0, num(d.lowBig)) * f } })
    await logActivity({ action: 'ingredient_added', entityType: 'product', entityId: p.product_id, description: `Ingredient ${name} added by ${who}` }).catch(() => {})
    return { success: true, data: p.product_id }
  } catch (e) { return fail(e) }
}

/** "Bought 5 kg potatoes for Rs 600": stock up (when kept as stock), cost per kg updated, money recorded as an expense. */
export async function buyIngredient(d: { product_id: number; qty: number; factor: number; paid: number; method?: string; note?: string }): Promise<R<{ stock: number; costPerBase: number }>> {
  try {
    const { shopId, name: who } = await kctx()
    const add = r2(num(d.qty) * Math.max(1, num(d.factor) || 1))
    const paid = r2(num(d.paid))
    if (!(add > 0)) throw new Error('How much did you buy?')
    if (paid < 0 || paid > 1e8) throw new Error('Check the amount paid.')
    const p = await prisma.tbl_product.findUnique({ where: { product_id: d.product_id }, select: { product_id: true, product_name: true, measurement_units: true, prices: { where: { shop_id: shopId }, select: { product_price_id: true, buying_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } } })
    if (!p) throw new Error('Ingredient not found.')
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    const oldQty = num(p.inventories[0]?.product_quantity), oldCost = num(p.prices[0]?.buying_price)
    const newCost = paid > 0 ? averageCost(oldQty, oldCost, add, paid) : oldCost
    if (shop?.ingredient_stock !== false) {
      const n = await prisma.$executeRaw`UPDATE tbl_inventory SET product_quantity = product_quantity + ${add} WHERE product_id = ${p.product_id} AND shop_id = ${shopId}`
      if (!n) await prisma.tbl_inventory.create({ data: { product_id: p.product_id, shop_id: shopId, product_quantity: add, notify_quantity: 0 } })
    }
    if (p.prices[0]) await prisma.tbl_product_price.update({ where: { product_price_id: p.prices[0].product_price_id }, data: { buying_price: newCost } })
    else await prisma.tbl_product_price.create({ data: { product_id: p.product_id, shop_id: shopId, buying_price: newCost, selling_price: 0 } })
    if (paid > 0) {
      const base = asBase(p.measurement_units)
      const shown = base === 'pcs' ? `${add} pcs` : `${r2(add / 1000)} ${base === 'g' ? 'kg' : 'litre'}`
      await prisma.tbl_expense.create({ data: { shop_id: shopId, expense_date: new Date(pkDay()), category: 'Ingredients', amount: paid, method: ['cash', 'bank', 'wallet', 'card'].includes(d.method || '') ? d.method! : 'cash', note: `${shown} ${p.product_name}${d.note ? ' · ' + d.note.slice(0, 80) : ''}`.slice(0, 300), created_by: who } })
    }
    await logActivity({ action: 'ingredient_bought', entityType: 'product', entityId: p.product_id, description: `Bought ${add} ${p.measurement_units} ${p.product_name} for ${paid} (${who})` }).catch(() => {})
    const now = await prisma.tbl_inventory.findFirst({ where: { product_id: p.product_id, shop_id: shopId }, select: { product_quantity: true } })
    return { success: true, data: { stock: num(now?.product_quantity), costPerBase: newCost } }
  } catch (e) { return fail(e) }
}

/** After counting: "there are really 3.5 kg" — sets the stock and notes the difference. */
export async function countIngredient(d: { product_id: number; counted: number; factor: number; lowBig?: number }): Promise<R<number>> {
  try {
    const { shopId, name: who } = await kctx()
    const p = await prisma.tbl_product.findUnique({ where: { product_id: d.product_id }, select: { product_name: true, measurement_units: true, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } } })
    if (!p) throw new Error('Ingredient not found.')
    const f = Math.max(1, num(d.factor) || 1)
    const counted = r2(Math.max(0, num(d.counted)) * f)
    const before = num(p.inventories[0]?.product_quantity)
    const data: any = { product_quantity: counted }
    if (d.lowBig !== undefined) data.notify_quantity = Math.max(0, num(d.lowBig)) * (asBase(p.measurement_units) === 'pcs' ? 1 : 1000)
    const n = await prisma.tbl_inventory.updateMany({ where: { product_id: d.product_id, shop_id: shopId }, data })
    if (!n.count) await prisma.tbl_inventory.create({ data: { product_id: d.product_id, shop_id: shopId, product_quantity: counted, notify_quantity: data.notify_quantity ?? 0 } })
    await logActivity({ action: 'ingredient_counted', entityType: 'product', entityId: d.product_id, description: `${p.product_name} counted: ${before} → ${counted} ${p.measurement_units} (${who})` }).catch(() => {})
    return { success: true, data: counted }
  } catch (e) { return fail(e) }
}
