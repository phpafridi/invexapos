'use server'
// Kitchen Stock (restaurants and bakeries): ingredients in one simple screen — add an ingredient, "Bought 5 kg for
// Rs 600", see what was used today and what is running low, correct after counting. No purchase forms.
import { prisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { restCtx, fail, num, type R } from '@/lib/restaurant/ctx'
import { asBase, averageCost, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { ingredientUsage } from '@/lib/restaurant/maths'
import { recipesFor } from '@/lib/restaurant/recipes'
import { recordPurchase } from '@/lib/restaurant/purchases'

const PERMS = ['/dashboard/restaurant/ingredients', '/dashboard/bakery/ingredients', '/dashboard/restaurant/recipes', '/dashboard/bakery/recipes']
const kctx = () => restCtx(PERMS, 'kitchen')
const r2 = (n: number) => Math.round(n * 100) / 100
const pkDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())

export type Ingredient = { product_id: number; name: string; base: BaseUnit; stock: number; low: number; cost: number; usedToday: number; dishes: number; dishNames: string[]; value: number; status: 'ok' | 'low' | 'out'; kind: 'ingredient' | 'ready'; price: number }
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
      where: { status: 1 },
      select: { product_id: true, product_name: true, measurement_units: true, made_here: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { buying_price: true, selling_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true, notify_quantity: true } } },
      orderBy: { product_name: 'asc' },
    })
    const dishName = new Map((await prisma.tbl_product.findMany({ where: { product_id: { in: Array.from(new Set(recs.map(r => r.dish_id))) } }, select: { product_id: true, product_name: true } })).map(d => [d.product_id, d.product_name]))
    // used today: dishes that went to the kitchen today (restaurant) and batches baked today (bakery)
    const start = new Date(`${pkDay()}T00:00:00+05:00`)
    const kotIds = (await prisma.tbl_rest_kot.findMany({ where: { created_at: { gte: start }, ticket: { shop_id: shopId } }, select: { kot_id: true } })).map(k => k.kot_id)
    const sent = kotIds.length ? await prisma.tbl_rest_ticket_item.findMany({ where: { stock_used: true, void: false, kot_id: { in: kotIds } }, select: { product_id: true, qty: true } }) : []
    const baked = await prisma.tbl_bake_batch.findMany({ where: { shop_id: shopId, kind: 'made', made_on: new Date(pkDay()) }, select: { product_id: true, qty: true } })
    const lines = [...sent.map(s => ({ product_id: s.product_id, qty: num(s.qty) })), ...baked.map(b => ({ product_id: b.product_id, qty: num(b.qty) }))]
    const rec = await recipesFor(Array.from(new Set(lines.map(l => l.product_id))), shopId)
    const used = ingredientUsage(lines, new Map(Array.from(rec, ([k, v]) => [k, v.lines])))
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    // ingredients (raw material, or used inside a recipe and not sold) and ready-made items (sold as bought: drinks, chips…)
    const hasRecipe = new Set(recs.map(r => r.dish_id))
    const kindOf = (p: typeof products[number]): 'ingredient' | 'ready' | null => {
      const raw = /^raw\s*materials?$/i.test(p.category?.category_name || '')
      const sells = num(p.prices[0]?.selling_price) > 0
      if (raw || (!sells && usedIn.has(p.product_id))) return 'ingredient'
      if (sells && !raw && !hasRecipe.has(p.product_id) && !p.made_here) return 'ready'
      return null
    }
    const items: Ingredient[] = products.filter(p => kindOf(p)).map(p => {
      const stock = num(p.inventories[0]?.product_quantity), low = num(p.inventories[0]?.notify_quantity), cost = num(p.prices[0]?.buying_price)
      return { product_id: p.product_id, name: p.product_name, base: asBase(p.measurement_units), stock, low, cost, usedToday: r2(used.get(p.product_id) || 0), dishes: usedIn.get(p.product_id)?.size || 0, dishNames: Array.from(usedIn.get(p.product_id) || []).map(id => dishName.get(id) || '').filter(Boolean).sort(), value: r2(Math.max(0, stock) * cost), status: stock <= 0 ? 'out' : low > 0 && stock <= low ? 'low' : 'ok', kind: kindOf(p)!, price: num(p.prices[0]?.selling_price) }
    })
    const dayStart = new Date(`${pkDay()}T00:00:00+05:00`)
    const boughtOld = await prisma.tbl_expense.aggregate({ where: { shop_id: shopId, category: 'Ingredients', expense_date: new Date(pkDay()) }, _sum: { amount: true } })
    const boughtNew = await prisma.tbl_purchase.aggregate({ where: { shop_id: shopId, datetime: { gte: dayStart } }, _sum: { grand_total: true } })
    const boughtToday = { _sum: { amount: num(boughtOld._sum.amount) + num(boughtNew._sum.grand_total) } }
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
export async function buyIngredient(d: { product_id: number; qty: number; factor: number; paid: number; method?: string; note?: string; supplier?: string }): Promise<R<{ stock: number; costPerBase: number; number: string }>> {
  try {
    const { shopId, name: who } = await kctx()
    const add = r2(num(d.qty) * Math.max(1, num(d.factor) || 1))
    const paid = r2(num(d.paid))
    if (!(add > 0)) throw new Error('How much did you buy?')
    if (paid < 0 || paid > 1e8) throw new Error('Check the amount paid.')
    // one item bought = a one-line purchase invoice (stock, buying price and supplier payment are all done there)
    const pur = await recordPurchase(shopId, who, { supplier: d.supplier, method: d.method, ref: d.note, lines: [{ product_id: d.product_id, qty: add, paid }] })
    await logActivity({ action: 'ingredient_bought', entityType: 'product', entityId: d.product_id, description: `Bought ${add} for ${paid} — ${pur.number} (${who})` }).catch(() => {})
    const now = await prisma.tbl_inventory.findFirst({ where: { product_id: d.product_id, shop_id: shopId }, select: { product_quantity: true } })
    const pr = await prisma.tbl_product_price.findFirst({ where: { product_id: d.product_id, shop_id: shopId }, select: { buying_price: true } })
    return { success: true, data: { stock: num(now?.product_quantity), costPerBase: num(pr?.buying_price), number: pur.number } }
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

export type PurchaseRow = { id: string; date: string; number: string; supplier: string; items: string; method: string; total: number }

/** Purchases of this shop between two days (newest first), with what was bought — plus kitchen bills saved before purchases existed. */
export async function getPurchases(from: string, to: string): Promise<R<{ rows: PurchaseRow[]; total: number }>> {
  try {
    const { shopId } = await kctx()
    const start = new Date(`${from}T00:00:00+05:00`), end = new Date(`${to}T23:59:59+05:00`)
    const ps = await prisma.tbl_purchase.findMany({ where: { shop_id: shopId, datetime: { gte: start, lte: end } }, orderBy: { purchase_id: 'desc' }, take: 300,
      select: { purchase_id: true, purchase_order_number: true, supplier_name: true, payment_method: true, grand_total: true, datetime: true, details: { select: { product_id: true, product_name: true, qty: true } } } })
    const units = new Map((await prisma.tbl_product.findMany({ where: { product_id: { in: Array.from(new Set(ps.flatMap(p => p.details.map(d => d.product_id)))) } }, select: { product_id: true, measurement_units: true } })).map(p => [p.product_id, asBase(p.measurement_units)]))
    const qtyText = (q: number, b: BaseUnit) => (b === 'pcs' ? `${r2(q)} pcs` : q >= 1000 ? `${r2(q / 1000)} ${b === 'g' ? 'kg' : 'litre'}` : `${r2(q)} ${b}`)
    const rows: PurchaseRow[] = ps.map(p => ({ id: `p${p.purchase_id}`, date: p.datetime.toISOString(), number: p.purchase_order_number, supplier: p.supplier_name, method: p.payment_method, total: num(p.grand_total),
      items: p.details.map(d => `${d.product_name} ${qtyText(num(d.qty), units.get(d.product_id) || 'pcs')}`).join(', ') }))
    const old = await prisma.tbl_expense.findMany({ where: { shop_id: shopId, category: 'Ingredients', expense_date: { gte: new Date(from), lte: new Date(to) } }, select: { expense_id: true, expense_date: true, amount: true, method: true, note: true } })
    for (const e of old) rows.push({ id: `e${e.expense_id}`, date: e.expense_date.toISOString(), number: '—', supplier: 'Kitchen bill', method: e.method || 'cash', total: num(e.amount), items: e.note || 'Ingredients' })
    rows.sort((a, b) => b.date.localeCompare(a.date))
    return { success: true, data: { rows, total: r2(rows.reduce((t, r) => t + r.total, 0)) } }
  } catch (e) { return fail(e) }
}

/** Supplier names used before, for the "Bought from" box. */
export async function getSupplierNames(): Promise<R<string[]>> {
  try {
    const { shopId } = await kctx()
    const s = await prisma.tbl_supplier.findMany({ where: { OR: [{ shop_id: shopId }, { shop_id: null }] }, select: { supplier_name: true }, orderBy: { supplier_name: 'asc' }, take: 200 })
    return { success: true, data: Array.from(new Set(s.map(x => x.supplier_name))) }
  } catch (e) { return fail(e) }
}
