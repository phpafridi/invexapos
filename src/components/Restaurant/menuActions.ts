'use server'
// Menu (restaurant and bakery): every dish / item with its price and WHAT GOES INTO IT, on one screen.
// "Pizza = 250 g beef + 100 g tomato + 1 base" is saved as the dish's recipe; when the kitchen presses Ready
// (restaurant), a batch is baked (bakery, "made in batches") or the item is sold (bakery, "made to order"), those
// ingredients come off Kitchen Stock. Recipe quantities are kept in grams / ml / pieces (the ingredient's base unit).
import { prisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { restCtx, fail, num, type R } from '@/lib/restaurant/ctx'
import { asBase, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { saveProductPhoto, productImageUrl } from '@/lib/productImage'

const PERMS = ['/dashboard/restaurant/recipes', '/dashboard/bakery/recipes', '/dashboard/restaurant/ingredients', '/dashboard/bakery/ingredients', '/dashboard/product/manage-product']
const mctx = () => restCtx(PERMS, 'kitchen')
const r2 = (n: number) => Math.round(n * 100) / 100
const isRaw = (c?: string | null) => /^raw\s*materials?$/i.test(c || '')

export type MenuLine = { ingredient_id: number; name: string; base: BaseUnit; qty: number; cost: number }
export type MenuDish = { id: number; name: string; category_id: number; category: string; price: number; made_here: boolean; lines: MenuLine[]; cost: number; stock: number; buyCost: number; image: string | null }
export type MenuIngredient = { id: number; name: string; base: BaseUnit; cost: number; stock: number }
export type MenuBook = { categories: { id: number; name: string }[]; dishes: MenuDish[]; ingredients: MenuIngredient[]; trackStock: boolean }

export async function getMenuBook(): Promise<R<MenuBook>> {
  try {
    const { shopId } = await mctx()
    const products = await prisma.tbl_product.findMany({
      where: { status: 1 },
      select: { product_id: true, product_name: true, measurement_units: true, made_here: true, category_id: true, images: { select: { image_path: true }, take: 1, orderBy: { product_image_id: 'desc' } }, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { selling_price: true, buying_price: true } }, inventories: { where: { shop_id: shopId }, select: { product_quantity: true } } },
      orderBy: { product_name: 'asc' },
    })
    const recs = await prisma.tbl_recipe.findMany({ select: { dish_id: true, ingredient_id: true, qty: true }, orderBy: { recipe_id: 'asc' } })
    const pm = new Map(products.map(p => [p.product_id, p]))
    const usedAsIngredient = new Set(recs.map(r => r.ingredient_id))
    // ingredients: everything in Kitchen Stock ("Raw Material"), plus anything already used inside a recipe
    const ingredients: MenuIngredient[] = products
      .filter(p => isRaw(p.category?.category_name) || usedAsIngredient.has(p.product_id) || !(num(p.prices[0]?.selling_price) > 0))
      .map(p => ({ id: p.product_id, name: p.product_name, base: asBase(p.measurement_units), cost: num(p.prices[0]?.buying_price), stock: num(p.inventories[0]?.product_quantity) }))
    const dishes: MenuDish[] = products
      .filter(p => !isRaw(p.category?.category_name) && num(p.prices[0]?.selling_price) > 0)
      .map(p => {
        const lines = recs.filter(r => r.dish_id === p.product_id).map(r => {
          const ing = pm.get(r.ingredient_id)
          const unitCost = num(ing?.prices[0]?.buying_price)
          return { ingredient_id: r.ingredient_id, name: ing?.product_name ?? `#${r.ingredient_id}`, base: asBase(ing?.measurement_units), qty: num(r.qty), cost: r2(num(r.qty) * unitCost) }
        })
        return { id: p.product_id, name: p.product_name, category_id: p.category_id, category: p.category?.category_name || '', price: num(p.prices[0]?.selling_price), made_here: p.made_here, lines, cost: r2(lines.reduce((s, l) => s + l.cost, 0)), stock: num(p.inventories[0]?.product_quantity), buyCost: num(p.prices[0]?.buying_price), image: productImageUrl(p.images[0]?.image_path) }
      })
    const cats = await prisma.tbl_category.findMany({ select: { category_id: true, category_name: true }, orderBy: { category_name: 'asc' } })
    const shop = await prisma.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { ingredient_stock: true } })
    return { success: true, data: { categories: cats.filter(c => !isRaw(c.category_name)).map(c => ({ id: c.category_id, name: c.category_name })), dishes, ingredients, trackStock: shop?.ingredient_stock !== false } }
  } catch (e) { return fail(e) }
}

async function setPhoto(productId: number, photo: string | undefined) {
  if (photo === undefined) return
  await prisma.tbl_product_image.deleteMany({ where: { product_id: productId } })
  if (!photo) return
  const f = await saveProductPhoto(photo)
  await prisma.tbl_product_image.create({ data: { product_id: productId, image_path: f.path, filename: f.name } })
}

async function noTax(): Promise<number> {
  const t = await prisma.tbl_tax.findFirst({ where: { tax_rate: 0 }, select: { tax_id: true } })
  if (t) return t.tax_id
  return (await prisma.tbl_tax.create({ data: { tax_title: 'No Tax', tax_rate: 0, tax_type: 1, shop_id: null } as any })).tax_id
}

export type DishInput = {
  id?: number
  name: string
  price: number
  category_id?: number | null
  new_category?: string
  made_here?: boolean
  /** ready-made: bought and sold as it is (Pepsi, water, chips) — no recipe; its own stock goes down when sold */
  ready?: boolean
  buy_price?: number
  opening?: number
  /** cropped photo as a data URL; '' = remove the photo; undefined = keep */
  photo?: string
  /** qty is already in the ingredient's base unit (grams / ml / pieces) */
  lines: { ingredient_id: number; qty: number }[]
}

/** Create or update a dish with its price, category and what goes into ONE serving / piece. */
export async function saveDish(d: DishInput): Promise<R<{ id: number; converted: boolean }>> {
  try {
    const { shopId, name: who } = await mctx()
    const name = (d.name || '').trim().slice(0, 100)
    if (name.length < 2) throw new Error('Enter the name, e.g. “Chicken Pizza”.')
    const price = r2(num(d.price))
    if (!(price > 0)) throw new Error('Enter the selling price.')
    // category: chosen, or a new one typed in
    let category_id = d.category_id ? Number(d.category_id) : 0
    const newCat = (d.new_category || '').trim().slice(0, 60)
    if (newCat) {
      const ex = await prisma.tbl_category.findFirst({ where: { category_name: newCat }, select: { category_id: true } })
      category_id = ex ? ex.category_id : (await prisma.tbl_category.create({ data: { category_name: newCat } as any })).category_id
    }
    if (!category_id) throw new Error('Choose a category (or type a new one), e.g. “Pizza”.')
    const cat = await prisma.tbl_category.findUnique({ where: { category_id }, select: { category_name: true } })
    if (!cat) throw new Error('Category not found.')
    if (isRaw(cat.category_name)) throw new Error('“Raw Material” is for ingredients — choose a menu category.')
    // ingredients (none for ready-made items)
    const lines = (d.ready ? [] : d.lines || []).filter(l => l.ingredient_id && num(l.qty) > 0).map(l => ({ ingredient_id: Number(l.ingredient_id), qty: Math.round(num(l.qty) * 1000) / 1000 }))
    if (new Set(lines.map(l => l.ingredient_id)).size !== lines.length) throw new Error('An ingredient is listed twice — put it once with the total amount.')
    if (lines.length) {
      const found = await prisma.tbl_product.count({ where: { product_id: { in: lines.map(l => l.ingredient_id) } } })
      if (found !== lines.length) throw new Error('An ingredient was not found — reload the page.')
    }
    const dupe = await prisma.tbl_product.findFirst({ where: { product_name: name, status: 1, ...(d.id ? { NOT: { product_id: d.id } } : {}) }, select: { product_id: true, category: { select: { category_name: true } }, prices: { where: { shop_id: shopId }, select: { selling_price: true } } } })
    let converted = false
    let id = d.id ? Number(d.id) : 0
    if (dupe) {
      const inStockOnly = isRaw(dupe.category?.category_name) || !(num(dupe.prices[0]?.selling_price) > 0)
      if (d.id || !inStockOnly) throw new Error(`“${name}” is already on the menu — edit that one, or use another name.`)
      // "Pepsi" already bought into Kitchen Stock → put that same item on the menu, sold from its own stock
      id = dupe.product_id; converted = true
      d = { ...d, ready: lines.every(l => l.ingredient_id === id) ? true : d.ready }
    }
    const cleanLines = lines.filter(l => l.ingredient_id !== id)
    if (converted) {
      const pr = await prisma.tbl_product_price.findFirst({ where: { product_id: id, shop_id: shopId }, select: { product_price_id: true } })
      await prisma.tbl_product.update({ where: { product_id: id }, data: { category_id, product_note: 'Menu item', ...(d.made_here === undefined ? {} : { made_here: Boolean(d.made_here) && !d.ready }) } })
      if (pr) await prisma.tbl_product_price.update({ where: { product_price_id: pr.product_price_id }, data: { selling_price: price, ...(d.ready && num(d.buy_price) > 0 ? { buying_price: num(d.buy_price) } : {}) } })
      else await prisma.tbl_product_price.create({ data: { product_id: id, shop_id: shopId, buying_price: num(d.buy_price), selling_price: price } })
      await prisma.tbl_recipe.deleteMany({ where: { dish_id: id } })
      for (const l of d.ready ? [] : cleanLines) await prisma.tbl_recipe.create({ data: { dish_id: id, ingredient_id: l.ingredient_id, qty: l.qty } })
      await setPhoto(id, d.photo)
      await logActivity({ action: 'menu_item_added', entityType: 'product', entityId: id, description: `${name} (already in stock) put on the menu at ${price} by ${who}` }).catch(() => {})
      return { success: true, data: { id, converted: true } }
    }

    if (id) {
      const p = await prisma.tbl_product.findUnique({ where: { product_id: id }, select: { product_id: true, prices: { where: { shop_id: shopId }, select: { product_price_id: true } } } })
      if (!p) throw new Error('This item was not found.')
      if (lines.some(l => l.ingredient_id === id)) throw new Error('An item cannot be its own ingredient.')
      await prisma.tbl_product.update({ where: { product_id: id }, data: { product_name: name, category_id, ...(d.made_here === undefined ? {} : { made_here: Boolean(d.made_here) && !d.ready }) } })
      const buy = d.ready && d.buy_price !== undefined ? { buying_price: Math.max(0, num(d.buy_price)) } : {}
      if (p.prices[0]) await prisma.tbl_product_price.update({ where: { product_price_id: p.prices[0].product_price_id }, data: { selling_price: price, ...buy } })
      else await prisma.tbl_product_price.create({ data: { product_id: id, shop_id: shopId, buying_price: num(d.buy_price), selling_price: price } })
    } else {
      const code = `MENU-${Date.now().toString(36).toUpperCase()}`
      const p = await prisma.tbl_product.create({ data: { product_code: code, product_name: name, product_note: d.ready ? 'Ready-made item' : 'Menu item', category_id, barcode_path: '', barcode: code, tax_id: await noTax(), measurement_units: 'pcs', made_here: Boolean(d.made_here) && !d.ready } as any })
      id = p.product_id
      await prisma.tbl_product_price.create({ data: { product_id: id, shop_id: shopId, buying_price: d.ready ? Math.max(0, num(d.buy_price)) : 0, selling_price: price } })
      await prisma.tbl_inventory.create({ data: { product_id: id, shop_id: shopId, product_quantity: d.ready ? Math.max(0, Math.round(num(d.opening))) : 0, notify_quantity: 0 } })
    }
    await setPhoto(id, d.photo)
    await prisma.tbl_recipe.deleteMany({ where: { dish_id: id } })
    for (const l of cleanLines) await prisma.tbl_recipe.create({ data: { dish_id: id, ingredient_id: l.ingredient_id, qty: l.qty } })
    await logActivity({ action: d.id ? 'menu_item_updated' : 'menu_item_added', entityType: 'product', entityId: id, description: `${name} (${price}) with ${lines.length} ingredient(s) by ${who}` }).catch(() => {})
    return { success: true, data: { id, converted: false } }
  } catch (e) { return fail(e) }
}

/** Take an item off the menu (kept for old bills and reports). */
export async function hideDish(id: number): Promise<R<true>> {
  try {
    const { name: who } = await mctx()
    const p = await prisma.tbl_product.findUnique({ where: { product_id: id }, select: { product_name: true } })
    if (!p) throw new Error('This item was not found.')
    await prisma.tbl_product.update({ where: { product_id: id }, data: { status: 0 } })
    await logActivity({ action: 'menu_item_removed', entityType: 'product', entityId: id, description: `${p.product_name} taken off the menu by ${who}` }).catch(() => {})
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}
