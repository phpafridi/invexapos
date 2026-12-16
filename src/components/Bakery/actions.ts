'use server'
// Bakery: today's baking (batches add stock and use ingredients), leftovers / wastage, and custom cake orders with advance.
import { prisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { restCtx, whatsappUrl, todayStartPk, fail, num, type R } from '@/lib/restaurant/ctx'
import { recipesFor, useIngredients } from '@/lib/restaurant/recipes'
import { ingredientUsage } from '@/lib/restaurant/maths'
import { getShopScope, scopeShopIdForWrite, canManageUsers } from '@/lib/getShopScope'
import { assertKitchenEnabled } from '@/lib/restaurant/guard'

const r2 = (n: number) => Math.round(n * 100) / 100
const pkDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d)
const bake = (perm: string | string[]) => restCtx(perm, 'bakery')
const BAKE = ['/dashboard/bakery']
const CAKES = ['/dashboard/bakery/cake-orders']

/* ───────────────────────────── ingredient mode (kitchens and bakeries) ───────────────────────────── */

export async function getKitchenStockMode(): Promise<R<{ ingredient_stock: boolean; canChange: boolean }>> {
  try {
    await assertKitchenEnabled()
    const scope = await getShopScope()
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: scopeShopIdForWrite(scope) }, select: { ingredient_stock: true } })
    return { success: true, data: { ingredient_stock: shop?.ingredient_stock !== false, canChange: canManageUsers(scope) } }
  } catch (e) { return fail(e) }
}

export async function setKitchenStockMode(on: boolean): Promise<R<true>> {
  try {
    await assertKitchenEnabled()
    const scope = await getShopScope()
    if (!canManageUsers(scope)) throw new Error('Only the owner or manager can change this.')
    const shopId = scopeShopIdForWrite(scope)
    await prisma.tbl_shop.update({ where: { shop_id: shopId }, data: { ingredient_stock: on } })
    await logActivity({ action: 'kitchen_stock_mode', entityType: 'shop', entityId: shopId, description: on ? 'Ingredients kept as stock (purchases + recipes)' : 'Ingredients kept as expenses (no ingredient stock)' }).catch(() => {})
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── today's baking ───────────────────────────── */

export type BakeItem = { product_id: number; name: string; unit: string; price: number; unit_cost: number; hasRecipe: boolean; onShelf: number; made: number; wasted: number; sold: number }
export type BakeBatch = { batch_id: number; product_id: number; name: string; kind: 'made' | 'waste'; qty: number; unit_cost: number; reason: string; by: string; at: string; canUndo: boolean }
export type BakeBoard = { day: string; items: BakeItem[]; batches: BakeBatch[]; products: { id: number; name: string; unit: string }[]; ingredientStock: boolean; totals: { madeValue: number; soldValue: number; wasteValue: number } }

export async function getBakeBoard(day?: string): Promise<R<BakeBoard>> {
  try {
    const { shopId } = await bake(BAKE)
    const d = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : pkDay()
    const start = new Date(`${d}T00:00:00+05:00`), end = new Date(`${d}T23:59:59.999+05:00`)
    const recipeIds = new Set((await prisma.tbl_recipe.findMany({ select: { dish_id: true } })).map(r => r.dish_id))
    const products = await prisma.tbl_product.findMany({
      where: { status: 1 },
      select: { product_id: true, product_name: true, measurement_units: true, made_here: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { selling_price: true, buying_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } },
      orderBy: { product_name: 'asc' },
    })
    const batches = await prisma.tbl_bake_batch.findMany({ where: { shop_id: shopId, made_on: new Date(d) }, orderBy: { batch_id: 'desc' } })
    const touched = new Set(batches.map(b => b.product_id))
    const baked = products.filter(p => p.made_here || recipeIds.has(p.product_id) || touched.has(p.product_id))
    const recipes = await recipesFor(baked.map(p => p.product_id), shopId)
    const sold = await prisma.tbl_order_details.findMany({ where: { product_id: { in: baked.map(p => p.product_id) }, order: { shop_id: shopId, order_status: { in: [2, 4] }, order_date: { gte: start, lte: end } } }, select: { product_id: true, product_quantity: true, selling_price: true } })
    const items: BakeItem[] = baked.map(p => {
      const mine = batches.filter(b => b.product_id === p.product_id)
      return {
        product_id: p.product_id, name: p.product_name, unit: p.measurement_units || 'pcs', price: num(p.prices[0]?.selling_price),
        unit_cost: r2(recipes.get(p.product_id)?.cost ?? num(p.prices[0]?.buying_price)), hasRecipe: recipes.has(p.product_id),
        onShelf: num(p.inventories[0]?.product_quantity),
        made: r2(mine.filter(b => b.kind === 'made').reduce((s, b) => s + num(b.qty), 0)),
        wasted: r2(mine.filter(b => b.kind === 'waste').reduce((s, b) => s + num(b.qty), 0)),
        sold: r2(sold.filter(x => x.product_id === p.product_id).reduce((s, x) => s + num(x.product_quantity), 0)),
      }
    })
    const names = new Map(products.map(p => [p.product_id, p.product_name]))
    const today = pkDay()
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    return { success: true, data: {
      day: d, items,
      batches: batches.map(b => ({ batch_id: b.batch_id, product_id: b.product_id, name: names.get(b.product_id) || `#${b.product_id}`, kind: b.kind === 'waste' ? 'waste' : 'made', qty: num(b.qty), unit_cost: num(b.unit_cost), reason: b.reason, by: b.created_by, at: b.created_at.toISOString(), canUndo: d === today })),
      products: products.filter(p => !/raw material/i.test(p.category?.category_name || '')).map(p => ({ id: p.product_id, name: p.product_name, unit: p.measurement_units || 'pcs' })),
      ingredientStock: shop?.ingredient_stock !== false,
      totals: {
        madeValue: r2(batches.filter(b => b.kind === 'made').reduce((s, b) => s + num(b.qty) * num(b.unit_cost), 0)),
        soldValue: r2(sold.reduce((s, x) => s + num(x.product_quantity) * num(x.selling_price), 0)),
        wasteValue: r2(batches.filter(b => b.kind === 'waste').reduce((s, b) => s + num(b.qty) * num(b.unit_cost), 0)),
      },
    } }
  } catch (e) { return fail(e) }
}

async function addStock(shopId: number, productId: number, delta: number) {
  const n = await prisma.$executeRaw`UPDATE tbl_inventory SET product_quantity = product_quantity + ${delta} WHERE product_id = ${productId} AND shop_id = ${shopId}`
  if (!n) await prisma.$executeRaw`INSERT INTO tbl_inventory (product_id, shop_id, product_quantity, notify_quantity) VALUES (${productId}, ${shopId}, ${delta}, 0)`
}

/** What a batch needs, and what is short (ingredient stock mode). */
export async function checkBatch(product_id: number, qty: number): Promise<R<{ lines: { name: string; unit: string; need: number; have: number; short: boolean }[]; unit_cost: number; ingredientStock: boolean }>> {
  try {
    const { shopId } = await bake(BAKE)
    const rec = await recipesFor([product_id], shopId)
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    const r = rec.get(product_id)
    if (!r) return { success: true, data: { lines: [], unit_cost: 0, ingredientStock: shop?.ingredient_stock !== false } }
    const usage = ingredientUsage([{ product_id, qty }], new Map([[product_id, r.lines]]))
    const ings = await prisma.tbl_product.findMany({ where: { product_id: { in: Array.from(usage.keys()) } }, select: { product_id: true, product_name: true, measurement_units: true, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } } })
    const lines = ings.map(i => { const need = r2(usage.get(i.product_id) || 0), have = num(i.inventories[0]?.product_quantity); return { name: i.product_name, unit: i.measurement_units || 'pcs', need, have, short: shop?.ingredient_stock !== false && have < need } })
    return { success: true, data: { lines, unit_cost: r2(r.cost), ingredientStock: shop?.ingredient_stock !== false } }
  } catch (e) { return fail(e) }
}

/** Baked a batch: stock up, ingredients down (when ingredients are stock), cost noted. */
export async function bakeBatch(d: { product_id: number; qty: number; force?: boolean }): Promise<R<number>> {
  try {
    const { shopId, name } = await bake(BAKE)
    const qty = r2(num(d.qty))
    if (!(qty > 0) || qty > 100000) throw new Error('Enter how many were made.')
    const p = await prisma.tbl_product.findUnique({ where: { product_id: d.product_id }, select: { product_id: true, product_name: true, prices: { where: { shop_id: shopId }, select: { buying_price: true } } } })
    if (!p) throw new Error('Item not found.')
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    const rec = await recipesFor([p.product_id], shopId)
    const r = rec.get(p.product_id)
    if (r && shop?.ingredient_stock !== false && !d.force) {
      const chk = await checkBatch(p.product_id, qty)
      if (chk.success) {
        const short = chk.data.lines.filter(l => l.short)
        if (short.length) return { success: false, message: `SHORT: Not enough ${short.map(s => `${s.name} (need ${s.need} ${s.unit}, have ${s.have})`).join(', ')}.` }
      }
    }
    const unitCost = r2(r ? r.cost : num(p.prices[0]?.buying_price))
    await addStock(shopId, p.product_id, qty)
    if (r && shop?.ingredient_stock !== false) await useIngredients(shopId, [{ product_id: p.product_id, qty }], rec, -1)
    await prisma.tbl_product.update({ where: { product_id: p.product_id }, data: { made_here: true } })
    if (r) await prisma.tbl_product_price.updateMany({ where: { product_id: p.product_id, shop_id: shopId }, data: { buying_price: unitCost } })
    const b = await prisma.tbl_bake_batch.create({ data: { shop_id: shopId, product_id: p.product_id, kind: 'made', qty, unit_cost: unitCost, made_on: new Date(pkDay()), created_by: name } })
    await logActivity({ action: 'bake_batch', entityType: 'product', entityId: p.product_id, description: `Baked ${qty} × ${p.product_name}` }).catch(() => {})
    return { success: true, data: b.batch_id }
  } catch (e) { return fail(e) }
}

/** Leftover thrown away, broken, given free or eaten by staff: off the shelf, counted as wastage. */
export async function wasteBatch(d: { product_id: number; qty: number; reason: string }): Promise<R<number>> {
  try {
    const { shopId, name } = await bake(BAKE)
    const qty = r2(num(d.qty))
    if (!(qty > 0)) throw new Error('Enter how many.')
    const p = await prisma.tbl_product.findUnique({ where: { product_id: d.product_id }, select: { product_id: true, product_name: true, prices: { where: { shop_id: shopId }, select: { buying_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } } })
    if (!p) throw new Error('Item not found.')
    const have = num(p.inventories[0]?.product_quantity)
    if (qty > have) throw new Error(`Only ${have} on the shelf.`)
    const rec = await recipesFor([p.product_id], shopId)
    const unitCost = r2(rec.get(p.product_id)?.cost ?? num(p.prices[0]?.buying_price))
    await addStock(shopId, p.product_id, -qty)
    const b = await prisma.tbl_bake_batch.create({ data: { shop_id: shopId, product_id: p.product_id, kind: 'waste', qty, unit_cost: unitCost, made_on: new Date(pkDay()), reason: (d.reason || 'Stale').slice(0, 120), created_by: name } })
    await logActivity({ action: 'bake_waste', entityType: 'product', entityId: p.product_id, description: `Wasted ${qty} × ${p.product_name} (${d.reason || 'stale'})` }).catch(() => {})
    return { success: true, data: b.batch_id }
  } catch (e) { return fail(e) }
}

/** Undo today's batch / wastage entry (typing mistake). */
export async function undoBatch(batch_id: number): Promise<R<true>> {
  try {
    const { shopId } = await bake(BAKE)
    const b = await prisma.tbl_bake_batch.findUnique({ where: { batch_id } })
    if (!b || b.shop_id !== shopId) throw new Error('Entry not found.')
    if (b.made_on.toISOString().slice(0, 10) !== pkDay()) throw new Error('Only today’s entries can be undone.')
    const qty = num(b.qty)
    if (b.kind === 'made') {
      const inv = await prisma.tbl_inventory.findFirst({ where: { product_id: b.product_id, shop_id: shopId }, select: { product_quantity: true } })
      if (num(inv?.product_quantity) < qty) throw new Error('Some of this batch has already been sold — it cannot be undone.')
      await addStock(shopId, b.product_id, -qty)
      const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
      const rec = await recipesFor([b.product_id], shopId)
      if (rec.size && shop?.ingredient_stock !== false) await useIngredients(shopId, [{ product_id: b.product_id, qty }], rec, 1)
    } else {
      await addStock(shopId, b.product_id, qty)
    }
    await prisma.tbl_bake_batch.delete({ where: { batch_id } })
    await logActivity({ action: 'bake_batch.undo', entityType: 'bake_batch', entityId: batch_id, description: `Undid today's ${b.kind} entry: ${qty} of product #${b.product_id}` }).catch(() => {})
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── cake orders ───────────────────────────── */

export type CakeOrder = { cake_id: number; order_no: number; customer_name: string; customer_phone: string; product_id: number | null; item: string; weight_kg: number; qty: number; flavour: string; message: string; design: string; due_at: string; delivery: boolean; address: string; total: number; advance: number; balance: number; status: string; sale_order_id: number | null; created_by: string; created_at: string; whatsapp: string | null; late: boolean }

const toCake = (c: any): CakeOrder => ({
  cake_id: c.cake_id, order_no: c.order_no, customer_name: c.customer_name, customer_phone: c.customer_phone, product_id: c.product_id, item: c.item, weight_kg: num(c.weight_kg), qty: num(c.qty),
  flavour: c.flavour, message: c.message, design: c.design, due_at: c.due_at.toISOString(), delivery: c.delivery, address: c.address, total: num(c.total), advance: num(c.advance), balance: r2(num(c.total) - num(c.advance)),
  status: c.status, sale_order_id: c.sale_order_id, created_by: c.created_by, created_at: c.created_at.toISOString(),
  whatsapp: c.customer_phone ? whatsappUrl(c.customer_phone, `Assalam o Alaikum ${c.customer_name}, your order #${c.order_no} (${c.item}${num(c.weight_kg) ? ', ' + num(c.weight_kg) + ' kg' : ''}) is ${c.status === 'ready' ? 'READY for pickup' : 'booked for ' + new Date(c.due_at).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })}. Total Rs ${num(c.total)}, advance Rs ${num(c.advance)}, balance Rs ${r2(num(c.total) - num(c.advance))}. Thank you!`) : null,
  late: ['booked', 'baking', 'ready'].includes(c.status) && c.due_at.getTime() < Date.now(),
})

export async function listCakeOrders(view: 'open' | 'done' | 'all' = 'open', q = ''): Promise<R<{ orders: CakeOrder[]; products: { id: number; name: string; price: number; unit: string }[]; counts: { today: number; tomorrow: number; ready: number; advances: number } }>> {
  try {
    const { shopId } = await bake(CAKES)
    const where: any = { shop_id: shopId }
    if (view === 'open') where.status = { in: ['booked', 'baking', 'ready'] }
    if (view === 'done') where.status = { in: ['delivered', 'cancelled'] }
    const s = q.trim()
    if (s) where.OR = [{ customer_name: { contains: s } }, { customer_phone: { contains: s.replace(/\D/g, '') || s } }, ...(Number(s) ? [{ order_no: Number(s) }] : [])]
    const rows = await prisma.tbl_cake_order.findMany({ where, orderBy: view === 'open' ? [{ due_at: 'asc' }] : [{ cake_id: 'desc' }], take: 300 })
    const open = await prisma.tbl_cake_order.findMany({ where: { shop_id: shopId, status: { in: ['booked', 'baking', 'ready'] } }, select: { due_at: true, status: true, advance: true } })
    const t0 = todayStartPk().getTime(), t1 = t0 + 86_400_000, t2 = t1 + 86_400_000
    const products = await prisma.tbl_product.findMany({ where: { status: 1 }, select: { product_id: true, product_name: true, measurement_units: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { selling_price: true } } }, orderBy: { product_name: 'asc' } })
    return { success: true, data: {
      orders: rows.map(toCake),
      products: products.filter(p => !/raw material/i.test(p.category?.category_name || '')).map(p => ({ id: p.product_id, name: p.product_name, price: num(p.prices[0]?.selling_price), unit: p.measurement_units || 'pcs' })),
      counts: {
        today: open.filter(o => o.due_at.getTime() >= t0 && o.due_at.getTime() < t1).length,
        tomorrow: open.filter(o => o.due_at.getTime() >= t1 && o.due_at.getTime() < t2).length,
        ready: open.filter(o => o.status === 'ready').length,
        advances: r2(open.reduce((x, o) => x + num(o.advance), 0)),
      },
    } }
  } catch (e) { return fail(e) }
}

export async function saveCakeOrder(d: { cake_id?: number | null; customer_name: string; customer_phone: string; product_id?: number | null; item: string; weight_kg?: number; qty?: number; flavour?: string; message?: string; design?: string; due_at: string; delivery?: boolean; address?: string; total: number; advance: number; advance_method?: string }): Promise<R<CakeOrder>> {
  try {
    const { shopId, name } = await bake(CAKES)
    const customer_name = (d.customer_name || '').trim().slice(0, 120)
    if (customer_name.length < 2) throw new Error('Enter the customer’s name.')
    const phone = (d.customer_phone || '').trim().slice(0, 30)
    if (phone.replace(/\D/g, '').length < 10) throw new Error('Enter the customer’s mobile number.')
    let item = (d.item || '').trim().slice(0, 160)
    let productId: number | null = d.product_id || null
    if (productId) {
      const p = await prisma.tbl_product.findUnique({ where: { product_id: productId }, select: { product_name: true } })
      if (!p) productId = null
      else if (!item) item = p.product_name
    }
    if (item.length < 2) throw new Error('What is the order? e.g. Chocolate cake.')
    // the form sends Pakistan time without a zone (datetime-local)
    const raw = String(d.due_at || '')
    const due = new Date(/([zZ]|[+-]\d\d:\d\d)$/.test(raw) ? raw : `${raw.length === 16 ? raw + ':00' : raw}+05:00`)
    if (isNaN(due.getTime())) throw new Error('Pick the delivery date and time.')
    const total = r2(num(d.total)), advance = r2(num(d.advance))
    if (!(total > 0)) throw new Error('Enter the total price.')
    if (advance < 0 || advance > total) throw new Error('The advance cannot be more than the total.')
    const data = {
      customer_name, customer_phone: phone, product_id: productId, item, weight_kg: Math.max(0, r2(num(d.weight_kg))), qty: Math.max(1, r2(num(d.qty) || 1)),
      flavour: (d.flavour || '').trim().slice(0, 80), message: (d.message || '').trim().slice(0, 120), design: (d.design || '').trim().slice(0, 300),
      due_at: due, delivery: Boolean(d.delivery), address: d.delivery ? (d.address || '').trim().slice(0, 300) : '', total, advance, advance_method: ['cash', 'bank', 'wallet', 'card'].includes(d.advance_method || '') ? d.advance_method! : 'cash',
    }
    let row
    if (d.cake_id) {
      const ex = await prisma.tbl_cake_order.findUnique({ where: { cake_id: d.cake_id } })
      if (!ex || ex.shop_id !== shopId) throw new Error('Order not found.')
      if (!['booked', 'baking', 'ready'].includes(ex.status)) throw new Error('A delivered or cancelled order cannot be changed.')
      row = await prisma.tbl_cake_order.update({ where: { cake_id: d.cake_id }, data })
    } else {
      const last = await prisma.tbl_cake_order.findFirst({ where: { shop_id: shopId }, orderBy: { order_no: 'desc' }, select: { order_no: true } })
      row = await prisma.tbl_cake_order.create({ data: { ...data, shop_id: shopId, order_no: (last?.order_no ?? 100) + 1, created_by: name } })
      await logActivity({ action: 'cake_order', entityType: 'cake_order', entityId: row.cake_id, description: `Order #${row.order_no} ${item} for ${customer_name}, advance ${advance}` }).catch(() => {})
    }
    return { success: true, data: toCake(row) }
  } catch (e) { return fail(e) }
}

export async function setCakeStatus(cake_id: number, status: 'booked' | 'baking' | 'ready'): Promise<R<CakeOrder>> {
  try {
    const { shopId } = await bake(CAKES)
    if (!['booked', 'baking', 'ready'].includes(status)) throw new Error('Unknown status.')
    const ex = await prisma.tbl_cake_order.findUnique({ where: { cake_id } })
    if (!ex || ex.shop_id !== shopId) throw new Error('Order not found.')
    if (!['booked', 'baking', 'ready'].includes(ex.status)) throw new Error('This order is already closed.')
    return { success: true, data: toCake(await prisma.tbl_cake_order.update({ where: { cake_id }, data: { status } })) }
  } catch (e) { return fail(e) }
}

/** Find (or add) the customer by phone, else the walk-in customer. */
async function customerFor(name: string, phone: string): Promise<number> {
  const digits = phone.replace(/\D/g, '')
  if (digits.length >= 7) {
    const found = (await prisma.tbl_customer.findMany({ where: { phone: { contains: digits.slice(-7) } }, select: { customer_id: true, phone: true } })).find(c => (c.phone || '').replace(/\D/g, '').slice(-10) === digits.slice(-10))
    if (found) return found.customer_id
    const code = ((await prisma.tbl_customer.findFirst({ orderBy: { customer_code: 'desc' }, select: { customer_code: true } }))?.customer_code ?? 1000) + 1
    return (await prisma.tbl_customer.create({ data: { customer_code: code, customer_name: name, phone, email: '', address: '', discount: '0' } as any })).customer_id
  }
  const walkin = await prisma.tbl_customer.findFirst({ where: { customer_name: 'walkin' }, select: { customer_id: true } }) ?? await prisma.tbl_customer.findFirst({ orderBy: { customer_id: 'asc' }, select: { customer_id: true } })
  if (!walkin) throw new Error('No walk-in customer found. Add a customer named "walkin" in Customers.')
  return walkin.customer_id
}

/** The product a cake order without a menu item is sold as (no stock kept for it). */
async function customCakeProduct(shopId: number): Promise<number> {
  const name = 'Custom Cake / Order'
  const ex = await prisma.tbl_product.findFirst({ where: { product_name: name }, select: { product_id: true } })
  let id = ex?.product_id
  if (!id) {
    const cat = await prisma.tbl_category.findFirst({ where: { category_name: { in: ['Cakes & Pastries', 'Cakes'] } }, select: { category_id: true } })
      ?? await prisma.tbl_category.findFirst({ orderBy: { category_id: 'asc' }, select: { category_id: true } })
    const tax = await prisma.tbl_tax.findFirst({ where: { tax_rate: 0 }, select: { tax_id: true } }) ?? await prisma.tbl_tax.findFirst({ orderBy: { tax_id: 'asc' }, select: { tax_id: true } })
    if (!cat || !tax) throw new Error('Add a category and a tax rule first (Products → Categories, Settings → Tax).')
    id = (await prisma.tbl_product.create({ data: { product_code: 'CAKE-ORDER', product_name: name, product_note: 'Used for custom cake orders (price comes from each order)', category_id: cat.category_id, barcode_path: '', barcode: 'CAKE-ORDER', tax_id: tax.tax_id, measurement_units: 'pcs' } as any })).product_id
  }
  if (!(await prisma.tbl_product_price.findFirst({ where: { product_id: id, shop_id: shopId }, select: { product_price_id: true } }))) {
    await prisma.tbl_product_price.create({ data: { product_id: id, shop_id: shopId, buying_price: 0, selling_price: 0 } })
  }
  return id
}

/** Handed over: take the balance and record the whole order as a sale (bill printed like any sale). */
export async function deliverCake(cake_id: number, pay: { payment_method: 'cash' | 'card' | 'easypaisa' | 'cheque'; discount: number }): Promise<R<{ order: any; cake: CakeOrder }>> {
  try {
    const { shopId, name } = await bake(CAKES)
    const c = await prisma.tbl_cake_order.findUnique({ where: { cake_id } })
    if (!c || c.shop_id !== shopId) throw new Error('Order not found.')
    if (!['booked', 'baking', 'ready'].includes(c.status)) throw new Error('This order is already closed.')
    const claimed = await prisma.tbl_cake_order.updateMany({ where: { cake_id, status: c.status }, data: { status: 'delivering' } })
    if (!claimed.count) throw new Error('This order is being delivered on another screen.')
    try {
      const discount = Math.max(0, Math.min(r2(num(pay.discount)), r2(num(c.total) - num(c.advance))))
      const productId = c.product_id ?? await customCakeProduct(shopId)
      const qty = c.product_id ? (num(c.weight_kg) > 0 ? num(c.weight_kg) : num(c.qty) || 1) : 1
      const { AddOrder } = await import('@/components/OrderProcess/actions/AddOrder')
      const res: any = await AddOrder({
        sales_person: name, customer_id: await customerFor(c.customer_name, c.customer_phone), sale_ref: `CAKE${c.order_no}`,
        payment_method: pay.payment_method, paid_amount: r2(num(c.total) - discount), discount,
        cart: [{ product_id: productId, qty, price: r2(num(c.total) / qty) }],
        note: [`Cake order #${c.order_no}`, c.item, c.message ? `"${c.message}"` : '', num(c.advance) ? `advance ${num(c.advance)} paid on ${c.created_at.toISOString().slice(0, 10)}` : ''].filter(Boolean).join(' · ').slice(0, 240),
      })
      if (!res?.success) throw new Error(res?.message || 'Could not save the sale')
      const row = await prisma.tbl_cake_order.update({ where: { cake_id }, data: { status: 'delivered', sale_order_id: res.order.order_id, delivered_at: new Date() } })
      return { success: true, data: { order: res.order, cake: toCake(row) } }
    } catch (e) {
      await prisma.tbl_cake_order.update({ where: { cake_id }, data: { status: c.status } })
      throw e
    }
  } catch (e) { return fail(e) }
}

export async function cancelCake(cake_id: number, reason: string, refunded: boolean): Promise<R<CakeOrder>> {
  try {
    const { shopId, name } = await bake(CAKES)
    const c = await prisma.tbl_cake_order.findUnique({ where: { cake_id } })
    if (!c || c.shop_id !== shopId) throw new Error('Order not found.')
    if (!['booked', 'baking', 'ready'].includes(c.status)) throw new Error('This order is already closed.')
    const why = (reason || '').trim()
    if (why.length < 2) throw new Error('Why is it cancelled?')
    const row = await prisma.tbl_cake_order.update({ where: { cake_id }, data: { status: 'cancelled', cancel_reason: `${why}${num(c.advance) ? (refunded ? ' · advance returned' : ' · advance kept') : ''}`.slice(0, 200) } })
    await logActivity({ action: 'cake_cancelled', entityType: 'cake_order', entityId: cake_id, description: `Order #${c.order_no} cancelled by ${name}: ${why}` }).catch(() => {})
    return { success: true, data: toCake(row) }
  } catch (e) { return fail(e) }
}
