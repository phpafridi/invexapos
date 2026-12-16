import { rawPrisma } from './prisma'
import { setting } from './platformSettings'

/**
 * Demo accounts: a self-signup starts as a short demo (1 day by default, DEMO_HOURS) with a few sample products,
 * customers and a supplier, so the owner can try a sale straight away. The ids of every sample row are stored on the
 * tenant (demo_seed) so "Start fresh" removes exactly those and nothing the owner typed in.
 */
/** Demo length in hours (Platform → Settings → Demo length, else DEMO_HOURS in .env, else 24). */
export const demoHours = () => {
  const h = Number(setting('DEMO_HOURS') || 0)
  if (h >= 1) return h
  const d = Number(setting('DEFAULT_TRIAL_DAYS') || 0)
  return d >= 1 ? d * 24 : 24
}
/** "1-day", "3-day", "12-hour" — the same wording on the home page, signup and billing. */
export const trialLabel = (hours: number) => (hours % 24 === 0 ? `${hours / 24}-day` : `${hours}-hour`)

type SampleProduct = { code: string; name: string; buy: number; sell: number; cat?: string; unit?: string; qty?: number; warranty?: number; expiryMonths?: number; dish?: boolean; made?: boolean }

/** Sample products for each business type (names end in "(sample)" so they are easy to spot). */
const SAMPLES: Record<string, { category: string; supplier: string; products: SampleProduct[] }> = {
  clothes: { category: 'Clothing', supplier: 'Demo Textiles', products: [
    { code: 'DEMO-001', name: 'Cotton Kurta (sample)', buy: 1600, sell: 2500 }, { code: 'DEMO-002', name: 'Lawn Suit 3-piece (sample)', buy: 2400, sell: 3500 },
    { code: 'DEMO-003', name: 'Shalwar (sample)', buy: 700, sell: 1200 }, { code: 'DEMO-004', name: 'Leather Belt (sample)', buy: 450, sell: 800 },
    { code: 'DEMO-005', name: 'Cap (sample)', buy: 220, sell: 400 }, { code: 'DEMO-006', name: 'Socks pack (sample)', buy: 150, sell: 300 } ] },
  shoes: { category: 'Footwear', supplier: 'Demo Footwear Traders', products: [
    { code: 'DEMO-001', name: 'Men Formal Shoe 42 (sample)', buy: 3200, sell: 4999 }, { code: 'DEMO-002', name: 'Joggers 41 (sample)', buy: 2600, sell: 3999 },
    { code: 'DEMO-003', name: 'Ladies Sandal 38 (sample)', buy: 1500, sell: 2499 }, { code: 'DEMO-004', name: 'Kids Shoe 30 (sample)', buy: 1100, sell: 1799 },
    { code: 'DEMO-005', name: 'Peshawari Chappal 43 (sample)', buy: 2200, sell: 3499 }, { code: 'DEMO-006', name: 'Shoe Polish (sample)', buy: 120, sell: 250 } ] },
  superstore: { category: 'Grocery', supplier: 'Demo Wholesale Mart', products: [
    { code: 'DEMO-001', name: 'Basmati Rice 1kg (sample)', buy: 360, sell: 420, unit: 'kg', qty: 50 }, { code: 'DEMO-002', name: 'Cooking Oil 1L (sample)', buy: 520, sell: 580, qty: 40 },
    { code: 'DEMO-003', name: 'Sugar 1kg (sample)', buy: 145, sell: 165, unit: 'kg', qty: 80 }, { code: 'DEMO-004', name: 'Tea 190g (sample)', buy: 470, sell: 540 },
    { code: 'DEMO-005', name: 'Milk Pack 1L (sample)', buy: 250, sell: 280, qty: 60 }, { code: 'DEMO-006', name: 'Detergent 1kg (sample)', buy: 390, sell: 450 } ] },
  pharmacy: { category: 'Tablets', supplier: 'Demo Pharma Distributors', products: [
    { code: 'DEMO-001', name: 'Paracetamol 500mg x10 (sample)', buy: 28, sell: 35, qty: 100, expiryMonths: 18 }, { code: 'DEMO-002', name: 'Cough Syrup 120ml (sample)', buy: 140, sell: 180, expiryMonths: 1 },
    { code: 'DEMO-003', name: 'Amoxicillin 250mg x10 (sample)', buy: 160, sell: 210, expiryMonths: 12 }, { code: 'DEMO-004', name: 'ORS Sachet (sample)', buy: 18, sell: 25, qty: 100, expiryMonths: 24 },
    { code: 'DEMO-005', name: 'Vitamin C x30 (sample)', buy: 220, sell: 300, expiryMonths: 10 }, { code: 'DEMO-006', name: 'Bandage Roll (sample)', buy: 45, sell: 70, expiryMonths: 36 } ] },
  electronics: { category: 'Mobiles', supplier: 'Demo Mobile Traders', products: [
    { code: 'DEMO-001', name: 'Smartphone 128GB (sample)', buy: 52000, sell: 58999, qty: 5, warranty: 12 }, { code: 'DEMO-002', name: 'Feature Phone (sample)', buy: 4200, sell: 5299, qty: 10, warranty: 6 },
    { code: 'DEMO-003', name: 'Bluetooth Earbuds (sample)', buy: 2300, sell: 3499, warranty: 6 }, { code: 'DEMO-004', name: 'Fast Charger 25W (sample)', buy: 900, sell: 1499, warranty: 3 },
    { code: 'DEMO-005', name: 'Power Bank 10000mAh (sample)', buy: 2600, sell: 3799, warranty: 6 }, { code: 'DEMO-006', name: 'Screen Protector (sample)', buy: 120, sell: 400 } ] },
  tailor: { category: 'Stitching', supplier: 'Demo Fabric House', products: [
    { code: 'DEMO-001', name: 'Shalwar Kameez Stitching (sample)', buy: 0, sell: 1800, qty: 999 }, { code: 'DEMO-002', name: 'Waistcoat Stitching (sample)', buy: 0, sell: 2500, qty: 999 },
    { code: 'DEMO-003', name: 'Wash & Wear Fabric 4m (sample)', buy: 2200, sell: 3200 }, { code: 'DEMO-004', name: 'Buttons set (sample)', buy: 60, sell: 150 } ] },
  restaurant: { category: 'Main Course', supplier: 'Demo Meat & Veg Supply', products: [
    { code: 'DEMO-001', name: 'Chicken Karahi (sample)', buy: 0, sell: 1400, dish: true, cat: 'Main Course' }, { code: 'DEMO-002', name: 'Chicken Biryani (sample)', buy: 0, sell: 450, dish: true, cat: 'Main Course' },
    { code: 'DEMO-003', name: 'Zinger Burger (sample)', buy: 0, sell: 550, dish: true, cat: 'Fast Food' }, { code: 'DEMO-004', name: 'Naan (sample)', buy: 12, sell: 30, qty: 200, cat: 'Main Course' },
    { code: 'DEMO-005', name: 'Soft Drink 345ml (sample)', buy: 80, sell: 120, qty: 100, cat: 'Drinks' }, { code: 'DEMO-006', name: 'Chicken (raw, grams) (sample)', buy: 1.1, sell: 0, unit: 'g', qty: 20000, cat: 'Raw Material' },
    { code: 'DEMO-007', name: 'Rice (raw, grams) (sample)', buy: 0.4, sell: 0, unit: 'g', qty: 20000, cat: 'Raw Material' }, { code: 'DEMO-008', name: 'Burger Bun (sample)', buy: 25, sell: 0, qty: 100, cat: 'Raw Material' } ] },
  bakery: { category: 'Bread & Rusk', supplier: 'Demo Flour & Dairy Supply', products: [
    { code: 'DEMO-001', name: 'Bread Large (sample)', buy: 100, sell: 220, qty: 20, made: true, cat: 'Bread & Rusk' }, { code: 'DEMO-002', name: 'Cake Rusk 400g (sample)', buy: 178, sell: 450, qty: 15, made: true, cat: 'Bread & Rusk' },
    { code: 'DEMO-003', name: 'Chicken Patty (sample)', buy: 85, sell: 120, qty: 30, made: true, cat: 'Savoury (Patties, Samosa)' }, { code: 'DEMO-004', name: 'Chocolate Pastry (sample)', buy: 104, sell: 220, qty: 24, made: true, cat: 'Cakes & Pastries' },
    { code: 'DEMO-005', name: 'Plain Cake 1 lb (sample)', buy: 364, sell: 750, qty: 8, made: true, cat: 'Cakes & Pastries' }, { code: 'DEMO-006', name: 'Soft Drink 345ml (sample)', buy: 80, sell: 120, qty: 48, cat: 'Drinks' },
    { code: 'DEMO-007', name: 'Flour / Maida (grams) (sample)', buy: 0.16, sell: 0, unit: 'g', qty: 50000, cat: 'Raw Material' }, { code: 'DEMO-008', name: 'Sugar (grams) (sample)', buy: 0.15, sell: 0, unit: 'g', qty: 20000, cat: 'Raw Material' },
    { code: 'DEMO-009', name: 'Eggs (sample)', buy: 30, sell: 0, qty: 120, cat: 'Raw Material' }, { code: 'DEMO-010', name: 'Butter (grams) (sample)', buy: 2.2, sell: 0, unit: 'g', qty: 5000, cat: 'Raw Material' },
    { code: 'DEMO-011', name: 'Chicken (grams) (sample)', buy: 1.1, sell: 0, unit: 'g', qty: 5000, cat: 'Raw Material' }, { code: 'DEMO-012', name: 'Cocoa (grams) (sample)', buy: 3, sell: 0, unit: 'g', qty: 2000, cat: 'Raw Material' } ] },
}
SAMPLES.general = SAMPLES.clothes
// bakery recipes (per piece): item code → [ingredient code, qty]
const BAKE_RECIPES: Record<string, [string, number][]> = {
  'DEMO-001': [['DEMO-007', 400], ['DEMO-008', 20], ['DEMO-010', 15]],
  'DEMO-002': [['DEMO-007', 300], ['DEMO-008', 80], ['DEMO-009', 1], ['DEMO-010', 40]],
  'DEMO-003': [['DEMO-007', 50], ['DEMO-010', 15], ['DEMO-011', 40]],
  'DEMO-004': [['DEMO-007', 40], ['DEMO-008', 30], ['DEMO-009', 1], ['DEMO-010', 15], ['DEMO-012', 10]],
  'DEMO-005': [['DEMO-007', 200], ['DEMO-008', 150], ['DEMO-009', 3], ['DEMO-010', 100]],
}
// restaurant recipes (per serving): dish code → [ingredient code, qty]
const RECIPES: Record<string, [string, number][]> = { 'DEMO-001': [['DEMO-006', 500]], 'DEMO-002': [['DEMO-006', 150], ['DEMO-007', 200]], 'DEMO-003': [['DEMO-006', 120], ['DEMO-008', 1]] }

export type DemoSeed = { tax: number[]; category: number[]; product: number[]; customer: number[]; supplier: number[] }

export async function seedDemoData(tenantId: number, type?: string): Promise<DemoSeed> {
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { business_type: true } })
  const kind = type || t?.business_type || 'general'
  const sample = SAMPLES[kind] || SAMPLES.general
  const shops = await rawPrisma.tbl_shop.findMany({ where: { tenant_id: tenantId, is_head_office: false }, select: { shop_id: true } })
  const seed: DemoSeed = { tax: [], category: [], product: [], customer: [], supplier: [] }
  const tax = await rawPrisma.tbl_tax.create({ data: { tax_title: kind === 'restaurant' ? 'Sales Tax 16% (sample)' : 'GST 18% (sample)', tax_rate: kind === 'restaurant' ? 16 : 18, tax_type: 1, tenant_id: tenantId } })
  seed.tax.push(tax.tax_id)
  const catIds = new Map<string, number>()
  const catFor = async (name: string) => {
    if (catIds.has(name)) return catIds.get(name)!
    const existing = await rawPrisma.tbl_category.findFirst({ where: { tenant_id: tenantId, category_name: name }, select: { category_id: true } })
    const id = existing?.category_id ?? (await rawPrisma.tbl_category.create({ data: { category_name: name, tenant_id: tenantId } })).category_id
    if (!existing) seed.category.push(id)
    catIds.set(name, id); return id
  }
  const byCode = new Map<string, number>()
  const now = new Date()
  for (const p of sample.products) {
    const expiry = p.expiryMonths ? new Date(now.getFullYear(), now.getMonth() + p.expiryMonths, 15) : null
    const row = await rawPrisma.tbl_product.create({ data: {
      product_code: p.code, product_name: p.name, product_note: 'Sample product for the demo', category_id: await catFor(p.cat || sample.category),
      barcode_path: '', barcode: p.code, tax_id: tax.tax_id, measurement_units: p.unit || 'pcs', tenant_id: tenantId, made_here: Boolean(p.made),
      warranty_months: p.warranty || 0, has_expiration: Boolean(expiry), expiration_date: expiry, days_before_expiry_alert: expiry ? 60 : 30,
    } })
    seed.product.push(row.product_id); byCode.set(p.code, row.product_id)
    for (const s of shops) {
      await rawPrisma.tbl_product_price.create({ data: { product_id: row.product_id, shop_id: s.shop_id, buying_price: p.buy, selling_price: p.sell } })
      if (!p.dish) await rawPrisma.tbl_inventory.create({ data: { product_id: row.product_id, shop_id: s.shop_id, product_quantity: p.qty ?? 25, notify_quantity: 5 } })
    }
  }
  if (kind === 'restaurant') {
    for (const [dish, lines] of Object.entries(RECIPES)) for (const [ing, qty] of lines) {
      if (byCode.has(dish) && byCode.has(ing)) await rawPrisma.tbl_recipe.create({ data: { dish_id: byCode.get(dish)!, ingredient_id: byCode.get(ing)!, qty, tenant_id: tenantId } })
    }
    for (const s of shops) {
      if (await rawPrisma.tbl_rest_table.count({ where: { shop_id: s.shop_id } })) continue
      for (let i = 1; i <= 8; i++) await rawPrisma.tbl_rest_table.create({ data: { shop_id: s.shop_id, name: `T${i}`, seats: 4, sort: i } })
    }
  }
  if (kind === 'bakery') {
    for (const [item, lines] of Object.entries(BAKE_RECIPES)) for (const [ing, qty] of lines) {
      if (byCode.has(item) && byCode.has(ing)) await rawPrisma.tbl_recipe.create({ data: { dish_id: byCode.get(item)!, ingredient_id: byCode.get(ing)!, qty, tenant_id: tenantId } })
    }
  }
  const people = [
    { name: 'Ahmed Khan (sample)', phone: '03001234567', email: 'ahmed@example.com', address: 'Gulberg, Lahore' },
    { name: 'Sara Ali (sample)', phone: '03211234567', email: 'sara@example.com', address: 'Clifton, Karachi' },
  ]
  for (const [i, c] of people.entries()) {
    const row = await rawPrisma.tbl_customer.create({ data: { customer_code: 9001 + i, customer_name: c.name, email: c.email, phone: c.phone, address: c.address, discount: '0', tenant_id: tenantId } })
    seed.customer.push(row.customer_id)
  }
  const sup = await rawPrisma.tbl_supplier.create({ data: { company_name: `${sample.supplier} (sample)`, supplier_name: 'Bilal', email: 'supplier@example.com', phone: '03331234567', address: 'Faisalabad', tenant_id: tenantId } })
  seed.supplier.push(sup.supplier_id)
  await rawPrisma.tbl_tenant.update({ where: { tenant_id: tenantId }, data: { demo_seed: JSON.stringify(seed) } })
  return seed
}

const parseSeed = (s: string | null): DemoSeed => {
  try { const j = JSON.parse(s || ''); return { tax: j.tax || [], category: j.category || [], product: j.product || [], customer: j.customer || [], supplier: j.supplier || [] } }
  catch { return { tax: [], category: [], product: [], customer: [], supplier: [] } }
}
const ids = (a: number[]) => (a.length ? a.map(Number).filter(Number.isInteger).join(',') : 'NULL')

/** "Start fresh" is only offered before the first payment: after that the account may hold real business records. */
export async function canStartFresh(tenantId: number): Promise<boolean> {
  const paid = await rawPrisma.tbl_payment.count({ where: { tenant_id: tenantId, status: 'paid' } })
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { status: true } })
  return paid === 0 && t?.status === 'trial'
}

/**
 * Removes the sample products/customers/supplier AND every test transaction (sales, purchases, returns, stock moves,
 * ledgers, tailor orders, FBR queue, activity log). Products, customers and settings the owner created are kept;
 * their stock is set to 0. One transaction: all or nothing. Never touches another customer.
 */
export async function startFresh(tenantId: number): Promise<{ removed: number }> {
  if (!(await canStartFresh(tenantId))) throw new Error('Start fresh is only available before your first payment.')
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { demo_seed: true } })
  const seed = parseSeed(t?.demo_seed ?? null)
  const shopRows = await rawPrisma.tbl_shop.findMany({ where: { tenant_id: tenantId }, select: { shop_id: true } })
  const shops = ids(shopRows.map((s) => s.shop_id))
  let removed = 0
  await rawPrisma.$transaction(async (tx) => {
    const run = async (q: string) => { removed += Number(await tx.$executeRawUnsafe(q)) || 0 }
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=0')
    // transactions (children first)
    await run(`DELETE FROM tbl_order_details WHERE order_id IN (SELECT order_id FROM tbl_order WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_invoice WHERE order_id IN (SELECT order_id FROM tbl_order WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_return_item WHERE return_id IN (SELECT return_id FROM tbl_return WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_purchase_product WHERE purchase_id IN (SELECT purchase_id FROM tbl_purchase WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_ledger_transaction WHERE ledger_id IN (SELECT ledger_id FROM tbl_ledger WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_tailor_order_status_log WHERE tailor_order_id IN (SELECT tailor_order_id FROM tbl_tailor_order WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_grn_item WHERE grn_id IN (SELECT grn_id FROM tbl_grn WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_stock_transfer_item WHERE transfer_id IN (SELECT transfer_id FROM tbl_stock_transfer WHERE from_shop_id IN (${shops}) AND to_shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_stock_transfer_payment WHERE transfer_id IN (SELECT transfer_id FROM tbl_stock_transfer WHERE from_shop_id IN (${shops}) AND to_shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_stock_transfer WHERE from_shop_id IN (${shops}) AND to_shop_id IN (${shops})`)
    for (const tbl of ['tbl_fbr_invoice', 'tbl_return', 'tbl_order', 'tbl_purchase_batch', 'tbl_purchase', 'tbl_ledger', 'tbl_damage_product', 'tbl_tailor_order', 'tbl_grn', 'tbl_activity_log']) {
      await run(`DELETE FROM \`${tbl}\` WHERE shop_id IN (${shops})`)
    }
    // sample master data
    await run(`DELETE FROM tbl_recipe WHERE dish_id IN (${ids(seed.product)}) OR ingredient_id IN (${ids(seed.product)})`)
    await run(`DELETE FROM tbl_rest_ticket_item WHERE ticket_id IN (SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_rest_kot WHERE ticket_id IN (SELECT ticket_id FROM tbl_rest_ticket WHERE shop_id IN (${shops}))`)
    await run(`DELETE FROM tbl_rest_ticket WHERE shop_id IN (${shops})`)
    await run(`DELETE FROM tbl_expense WHERE shop_id IN (${shops})`)
    await run(`DELETE FROM tbl_salary_entry WHERE shop_id IN (${shops})`)
    await run(`DELETE FROM tbl_bake_batch WHERE shop_id IN (${shops})`)
    await run(`DELETE FROM tbl_cake_order WHERE shop_id IN (${shops})`)
    await run(`DELETE FROM tbl_inventory WHERE shop_id IN (${shops}) AND product_id IN (${ids(seed.product)})`)
    await run(`DELETE FROM tbl_product_price WHERE shop_id IN (${shops}) AND product_id IN (${ids(seed.product)})`)
    await run(`DELETE FROM tbl_product_image WHERE product_id IN (${ids(seed.product)})`)
    await run(`DELETE FROM tbl_product_tag WHERE product_id IN (${ids(seed.product)})`)
    await run(`DELETE FROM tbl_product WHERE tenant_id = ${Number(tenantId)} AND product_id IN (${ids(seed.product)})`)
    await run(`DELETE FROM tbl_customer WHERE tenant_id = ${Number(tenantId)} AND customer_id IN (${ids(seed.customer)})`)
    await run(`DELETE FROM tbl_supplier WHERE tenant_id = ${Number(tenantId)} AND supplier_id IN (${ids(seed.supplier)})`)
    // the sample category / tax only go if none of the owner's own products use them
    await run(`DELETE FROM tbl_category WHERE tenant_id = ${Number(tenantId)} AND category_id IN (${ids(seed.category)}) AND category_id NOT IN (SELECT category_id FROM tbl_product WHERE tenant_id = ${Number(tenantId)})`)
    await run(`DELETE FROM tbl_tax WHERE tenant_id = ${Number(tenantId)} AND tax_id IN (${ids(seed.tax)}) AND tax_id NOT IN (SELECT tax_id FROM tbl_product WHERE tenant_id = ${Number(tenantId)})`)
    // the owner's own products stay, with zero stock and reset loyalty points
    await tx.$executeRawUnsafe(`UPDATE tbl_inventory SET product_quantity = 0 WHERE shop_id IN (${shops})`)
    await tx.$executeRawUnsafe(`UPDATE tbl_customer SET loyalty_points = 0 WHERE tenant_id = ${Number(tenantId)}`)
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=1')
    await tx.tbl_tenant.update({ where: { tenant_id: tenantId }, data: { demo_seed: null } })
    await tx.tbl_subscription_event.create({ data: { tenant_id: tenantId, type: 'demo_reset', message: 'Owner pressed "Start fresh": sample and test data removed', actor: 'owner' } })
  }, { timeout: 60000 })
  return { removed }
}

export type DemoStep = { key: string; title: string; help: string; href: string; done: boolean }

/** The guide shown on the dashboard. Each step ticks itself from the data, so the owner never has to tick boxes. */
export async function demoSteps(tenantId: number): Promise<{ steps: DemoStep[]; hasSample: boolean; canReset: boolean; endsAt: Date | null; isDemo: boolean }> {
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, select: { demo_seed: true, trial_ends_at: true, is_demo: true, status: true, business_type: true } })
  const seed = parseSeed(t?.demo_seed ?? null)
  const shops = (await rawPrisma.tbl_shop.findMany({ where: { tenant_id: tenantId }, select: { shop_id: true } })).map((s) => s.shop_id)
  const [profile, ownProducts, purchases, sales, users, paid] = await Promise.all([
    rawPrisma.tbl_business_profile.findFirst({ where: { shop_id: { in: shops } }, select: { address: true, phone: true } }),
    rawPrisma.tbl_product.count({ where: { tenant_id: tenantId, product_id: { notIn: seed.product.length ? seed.product : [-1] }, product_name: { not: 'nil' } } }),
    rawPrisma.tbl_purchase.count({ where: { shop_id: { in: shops } } }),
    rawPrisma.tbl_order.count({ where: { shop_id: { in: shops } } }),
    rawPrisma.user.count({ where: { tenant_id: tenantId } }),
    rawPrisma.tbl_payment.count({ where: { tenant_id: tenantId, status: 'paid' } }),
  ])
  if (t?.business_type === 'restaurant') {
    // restaurant demo: serve a table, run the kitchen screen, send a delivery with a rider, then the back office
    const [kitchenDone, delivered] = await Promise.all([
      rawPrisma.tbl_rest_kot.count({ where: { ready_at: { not: null }, ticket: { shop_id: { in: shops } } } }),
      rawPrisma.tbl_rest_ticket.count({ where: { shop_id: { in: shops }, order_type: 'delivery', delivery_status: 'delivered' } }),
    ])
    const steps: DemoStep[] = [
      { key: 'sale', title: 'Serve a table', help: 'Restaurant → Tables & Orders: tap table T1, tap Chicken Karahi and Naan, press Send to kitchen. When the kitchen marks it ready press Served, then Pay. The ingredients come out of stock by themselves.', href: '/dashboard/restaurant', done: sales > 0 },
      { key: 'kitchen', title: 'Cook it on the Kitchen Screen', help: 'Restaurant → Kitchen Screen (open it on the kitchen TV or tablet). New orders beep. Tap each dish when it is done — the ticket moves to Ready and the waiter sees 🔔 on the table.', href: '/dashboard/restaurant/kitchen', done: kitchenDone > 0 },
      { key: 'delivery', title: 'Send a delivery with a rider', help: 'Tables & Orders → Delivery: enter the customer’s phone and address, add dishes, Send to kitchen. Then Restaurant → Delivery & Riders: choose the rider and press Send out. Ask the customer for their exact location on WhatsApp with one tap.', href: '/dashboard/restaurant/delivery', done: delivered > 0 },
      { key: 'product', title: 'Add one of your dishes', help: 'Menu & Recipes → Add Menu Item: name and price. Then Recipes & Food Cost: what goes into one plate, so stock and profit are exact.', href: '/dashboard/product/add-product', done: ownProducts > 0 },
      { key: 'purchase', title: 'Buy ingredients', help: 'Stock & Purchase → Buy Stock: choose the supplier, add chicken, oil, flour… and save. Ingredient stock goes up by itself.', href: '/dashboard/manage-purchase/purchase/new-purchase', done: purchases > 0 },
      { key: 'profile', title: 'Put your restaurant name, address and phone on bills', help: 'Settings → Restaurant Details.', href: '/dashboard/settings/business-profile', done: Boolean(profile && profile.address && profile.address !== 'Update your address in Settings') },
      { key: 'report', title: 'See today’s sales and profit', help: 'Money & Reports → Profit & Loss: sales, food cost, expenses and your real profit. Home shows tables, kitchen and deliveries right now.', href: '/dashboard/money/profit-loss', done: sales > 1 },
      { key: 'staff', title: 'Add your waiters, cooks and riders', help: 'Settings → Staff: give each one a login and tick only their screen — Waiter App, Kitchen Screen or Rider App.', href: '/dashboard/employee/add-employee', done: users > 1 },
      { key: 'security', title: 'Protect your account (2 minutes)', help: 'Settings → Security: turn on two-step login so nobody can get in with just your password.', href: '/account/security', done: Boolean(await rawPrisma.user.findFirst({ where: { tenant_id: tenantId, two_factor_enabled: true }, select: { id: true } })) },
      { key: 'plan', title: 'Choose a plan to keep your restaurant', help: 'Monthly, 6-month or yearly. Pay by Easypaisa, JazzCash, card or bank transfer.', href: '/account/billing', done: paid > 0 },
    ]
    return { steps, hasSample: seed.product.length > 0, canReset: paid === 0 && t?.status === 'trial', endsAt: t?.trial_ends_at ?? null, isDemo: Boolean(t?.is_demo) }
  }
  if (t?.business_type === 'bakery') {
    const [baked, cakes, expenses] = await Promise.all([
      rawPrisma.tbl_bake_batch.count({ where: { shop_id: { in: shops }, kind: 'made' } }),
      rawPrisma.tbl_cake_order.count({ where: { shop_id: { in: shops } } }),
      rawPrisma.tbl_expense.count({ where: { shop_id: { in: shops } } }),
    ])
    const steps: DemoStep[] = [
      { key: 'bake', title: 'Enter this morning’s baking', help: 'Bakery → Today’s Baking: press “+ Baked” next to Bread Large, enter 20. The bread goes on the shelf and the flour, sugar and butter come off by themselves.', href: '/dashboard/bakery', done: baked > 0 },
      { key: 'sale', title: 'Sell at the counter', help: 'Bakery → Counter Sale: search “DEMO”, add a Chicken Patty and a Chocolate Pastry, Complete Sale. The receipt is ready to print.', href: '/dashboard/order-process/new-order', done: sales > 0 },
      { key: 'cake', title: 'Book a birthday cake with advance', help: 'Bakery → Cake Orders → New order: customer, “Happy Birthday” message, ready-by time, total and advance. Print the slip for the kitchen. On the day press Deliver to take the balance.', href: '/dashboard/bakery/cake-orders', done: cakes > 0 },
      { key: 'expense', title: 'Record today’s expenses', help: 'Money → Expenses: gas bill, electricity, tea… Money → Staff Salaries: add your bakers and pay salary or an advance.', href: '/dashboard/money/expenses', done: expenses > 0 },
      { key: 'product', title: 'Add one of your own items', help: 'Stock → Add Item: name and price, then Recipes & Cost: what goes into one piece.', href: '/dashboard/product/add-product', done: ownProducts > 0 },
      { key: 'profile', title: 'Put your bakery name, address and phone on bills', help: 'Settings → Shop Details.', href: '/dashboard/settings/business-profile', done: Boolean(profile && profile.address && profile.address !== 'Update your address in Settings') },
      { key: 'report', title: 'See your real profit', help: 'Money → Profit & Loss: sales, cost of what you baked, wastage, expenses and salaries.', href: '/dashboard/money/profit-loss', done: sales > 1 },
      { key: 'security', title: 'Protect your account (2 minutes)', help: 'Settings → Security: turn on two-step login so nobody can get in with just your password.', href: '/account/security', done: Boolean(await rawPrisma.user.findFirst({ where: { tenant_id: tenantId, two_factor_enabled: true }, select: { id: true } })) },
      { key: 'plan', title: 'Choose a plan to keep your bakery', help: 'Monthly, 6-month or yearly. Pay by Easypaisa, JazzCash, card or bank transfer.', href: '/account/billing', done: paid > 0 },
    ]
    return { steps, hasSample: seed.product.length > 0, canReset: paid === 0 && t?.status === 'trial', endsAt: t?.trial_ends_at ?? null, isDemo: Boolean(t?.is_demo) }
  }
  const steps: DemoStep[] = [
    t?.business_type === 'restaurant'
      ? { key: 'sale', title: 'Serve a table', help: 'Restaurant → Tables & Orders: tap table T1, tap Chicken Karahi and Naan, press Send to kitchen, then Pay. The ingredients come out of stock by themselves.', href: '/dashboard/restaurant', done: sales > 0 }
      : t?.business_type === 'electronics'
      ? { key: 'sale', title: 'Sell a phone with its IMEI', help: 'Sales → New Sale: search "DEMO", add the sample smartphone, type its IMEI / serial number under the item, and Complete Sale. The receipt shows the IMEI and warranty date; check it later in Sales → Warranty Check.', href: '/dashboard/order-process/new-order', done: sales > 0 }
      : { key: 'sale', title: 'Make a sale', help: 'Go to Sales → New Sale, type "DEMO" in the search box, pick a sample product, enter the amount paid and press Complete Sale. A receipt is ready to print.', href: '/dashboard/order-process/new-order', done: sales > 0 },
    { key: 'purchase', title: 'Buy stock', help: 'Purchase → New Purchase: choose the sample supplier, add a product and quantity, save. Your stock goes up by itself.', href: '/dashboard/manage-purchase/purchase/new-purchase', done: purchases > 0 },
    { key: 'product', title: 'Add one of your own products', help: 'Products → Add Product: name, price and how many you have.', href: '/dashboard/product/add-product', done: ownProducts > 0 },
    { key: 'profile', title: 'Put your shop name, address and phone on receipts', help: 'Settings → Business Profile.', href: '/dashboard/settings/business-profile', done: Boolean(profile && profile.address && profile.address !== 'Update your address in Settings') },
    { key: 'report', title: 'See today’s sales and profit', help: 'Make a second sale, then open Sales → Sales Report: pick today’s date and press Generate. You see every sale, refunds and your profit. The dashboard (Home) shows the same at a glance.', href: '/dashboard/reports/sales-report', done: sales > 1 },
    { key: 'printer', title: 'Connect your receipt printer (optional)', help: 'Settings → Printer: install QZ Tray on the shop computer, then type your printer’s exact name. Without a printer, receipts can still be printed on A4 or saved as PDF.', href: '/dashboard/settings/printer-settings', done: Boolean(await rawPrisma.tbl_printer_setting.findFirst({ where: { shop_id: { in: shops } }, select: { printer_id: true } }).catch(() => null)) },
    { key: 'security', title: 'Protect your account (2 minutes)', help: 'Settings → Security: turn on two-step login so nobody can get in with just your password.', href: '/account/security', done: Boolean(await rawPrisma.user.findFirst({ where: { tenant_id: tenantId, two_factor_enabled: true }, select: { id: true } })) },
    { key: 'staff', title: 'Add a salesperson (optional)', help: 'Settings → Add Employee, then tick which screens they may use.', href: '/dashboard/employee/add-employee', done: users > 1 },
    { key: 'plan', title: 'Choose a plan to keep your shop', help: 'Monthly, 6-month or yearly. Pay by Easypaisa, JazzCash, card or bank transfer.', href: '/account/billing', done: paid > 0 },
  ]
  return { steps, hasSample: seed.product.length > 0, canReset: paid === 0 && t?.status === 'trial', endsAt: t?.trial_ends_at ?? null, isDemo: Boolean(t?.is_demo) }
}
