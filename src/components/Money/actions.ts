'use server'
// Money for every business type: expenses, staff salaries (with advances, bonuses and deductions) and profit & loss.
import { exchangeEffects } from '@/lib/exchanges'
import { prisma } from '@/lib/prisma'
import { logActivity } from '@/lib/auditLog'
import { guardDelete, logDelete } from '@/lib/secureDelete'
import { moneyCtx, MONEY_PERMS, fail, num, r2, isIngredientCategory, salaryDue, todayPk, type R } from '@/lib/money/ctx'

const pkDayStart = (d: string) => new Date(`${d}T00:00:00+05:00`)
const pkDayEnd = (d: string) => new Date(`${d}T23:59:59.999+05:00`)
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d)
const isMonth = (m: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m)
const METHODS = ['cash', 'bank', 'card', 'wallet', 'cheque']

/* ───────────────────────────── expenses ───────────────────────────── */

export type Expense = { expense_id: number; expense_date: string; category: string; amount: number; method: string; note: string; created_by: string; shop: string; salary: boolean }

export async function listExpenses(from: string, to: string): Promise<R<{ rows: Expense[]; byCategory: { category: string; amount: number }[]; total: number; multiShop: boolean }>> {
  try {
    const { shopFilter, scope } = await moneyCtx(MONEY_PERMS.expenses)
    if (!isDay(from) || !isDay(to)) throw new Error('Pick the dates.')
    const rows = await prisma.tbl_expense.findMany({ where: { ...shopFilter, expense_date: { gte: new Date(from), lte: new Date(to) } }, orderBy: [{ expense_date: 'desc' }, { expense_id: 'desc' }], take: 2000 })
    const shops = scope.isSuperAdmin ? new Map((await prisma.tbl_shop.findMany({ select: { shop_id: true, shop_name: true } })).map(s => [s.shop_id, s.shop_name])) : new Map<number, string>()
    const linked = new Set((await prisma.tbl_salary_entry.findMany({ where: { expense_id: { in: rows.map(r => r.expense_id) } }, select: { expense_id: true } })).map(e => e.expense_id!))
    const byCat = new Map<string, number>()
    for (const r of rows) byCat.set(r.category, (byCat.get(r.category) || 0) + num(r.amount))
    return { success: true, data: {
      rows: rows.map(r => ({ expense_id: r.expense_id, expense_date: r.expense_date.toISOString().slice(0, 10), category: r.category, amount: num(r.amount), method: r.method, note: r.note, created_by: r.created_by, shop: shops.get(r.shop_id) || '', salary: linked.has(r.expense_id) })),
      byCategory: Array.from(byCat, ([category, amount]) => ({ category, amount: r2(amount) })).sort((a, b) => b.amount - a.amount),
      total: r2(rows.reduce((s, r) => s + num(r.amount), 0)),
      multiShop: scope.isSuperAdmin,
    } }
  } catch (e) { return fail(e) }
}

export async function addExpense(e: { expense_date: string; category: string; amount: number; method: string; note: string }): Promise<R<number>> {
  try {
    const { shopId, name } = await moneyCtx(MONEY_PERMS.expenses)
    const amount = r2(num(e.amount))
    if (!(amount > 0)) throw new Error('Enter the amount.')
    if (amount > 1e9) throw new Error('That amount is too large.')
    if (!isDay(e.expense_date)) throw new Error('Pick a date.')
    if (e.expense_date > todayPk(new Date(Date.now() + 86_400_000))) throw new Error('The date is in the future.')
    const category = (e.category || 'Other').trim().slice(0, 60) || 'Other'
    const row = await prisma.tbl_expense.create({ data: { shop_id: shopId, expense_date: new Date(e.expense_date), category, amount, method: METHODS.includes(e.method) ? e.method : 'cash', note: (e.note || '').trim().slice(0, 300), created_by: name } })
    await logActivity({ action: 'expense_added', entityType: 'expense', entityId: row.expense_id, description: `${category} ${amount}` }).catch(() => {})
    return { success: true, data: row.expense_id }
  } catch (e) { return fail(e) }
}

export async function deleteExpense(expense_id: number, reason?: string): Promise<R<true>> {
  try {
    const { shopFilter } = await moneyCtx(MONEY_PERMS.expenses)
    const g = await guardDelete('action:delete-expense', reason)
    const row = await prisma.tbl_expense.findFirst({ where: { expense_id, ...shopFilter } })
    if (!row) throw new Error('Expense not found.')
    if (await prisma.tbl_salary_entry.findFirst({ where: { expense_id }, select: { entry_id: true } })) throw new Error('This is a salary payment — remove it from Salaries instead.')
    await prisma.tbl_expense.delete({ where: { expense_id } })
    await logDelete(g, 'expense', expense_id, `expense ${row.category} Rs ${num(row.amount)}`, row.shop_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── staff & salaries ───────────────────────────── */

export type Staff = { staff_id: number; name: string; phone: string; job: string; monthly_salary: number; joined_on: string | null; is_active: boolean; user_id: string | null; login: string | null; shop: string; image: string | null }
export type SalaryLine = Staff & { salary: number; advance: number; bonus: number; deduction: number; paid: number; earned: number; due: number; entries: { entry_id: number; kind: string; amount: number; method: string; paid_on: string; note: string }[] }

async function staffRows(shopFilter: object, onlyActive: boolean) {
  const rows = await prisma.tbl_staff.findMany({ where: { ...shopFilter, ...(onlyActive ? { is_active: true } : {}) }, orderBy: [{ is_active: 'desc' }, { name: 'asc' }] })
  const users = await prisma.user.findMany({ where: { id: { in: rows.map(r => r.user_id).filter(Boolean) as string[] } }, select: { id: true, email: true, image: true } })
  const um = new Map(users.map(u => [u.id, u]))
  const shops = new Map((await prisma.tbl_shop.findMany({ select: { shop_id: true, shop_name: true } })).map(s => [s.shop_id, s.shop_name]))
  return rows.map(r => {
    const u = r.user_id ? um.get(r.user_id) : undefined
    return { staff_id: r.staff_id, shop_id: r.shop_id, name: r.name, phone: r.phone, job: r.job, monthly_salary: num(r.monthly_salary), joined_on: r.joined_on ? r.joined_on.toISOString().slice(0, 10) : null, is_active: r.is_active, user_id: r.user_id, login: u?.email ?? null, shop: shops.get(r.shop_id) || '', image: u?.image && u.image !== 'default.jpg' ? `/api/uploads/${encodeURIComponent(u.image)}` : null }
  })
}

/** Salary sheet for a month: every active staff member with what they earned, took and are still owed. */
export async function getSalarySheet(month: string): Promise<R<{ lines: SalaryLine[]; logins: { id: string; name: string; email: string }[]; totals: { salary: number; paid: number; advance: number; due: number }; multiShop: boolean }>> {
  try {
    const { shopFilter, scope } = await moneyCtx(MONEY_PERMS.salaries)
    if (!isMonth(month)) throw new Error('Pick a month.')
    const staff = await staffRows(shopFilter, false)
    const entries = await prisma.tbl_salary_entry.findMany({ where: { ...shopFilter, month }, orderBy: [{ paid_on: 'asc' }, { entry_id: 'asc' }] })
    const lines: SalaryLine[] = staff
      .filter(s => s.is_active || entries.some(e => e.staff_id === s.staff_id))
      .map(s => {
        const mine = entries.filter(e => e.staff_id === s.staff_id)
        const sum = (k: string) => r2(mine.filter(e => e.kind === k).reduce((t, e) => t + num(e.amount), 0))
        const x = { salary: s.monthly_salary, bonus: sum('bonus'), deduction: sum('deduction'), advance: sum('advance'), paid: sum('salary') }
        return { ...s, ...x, ...salaryDue(x), entries: mine.map(e => ({ entry_id: e.entry_id, kind: e.kind, amount: num(e.amount), method: e.method, paid_on: e.paid_on.toISOString().slice(0, 10), note: e.note })) }
      })
    const linked = new Set(staff.map(s => s.user_id).filter(Boolean))
    const logins = (await prisma.user.findMany({ where: { is_active: true, is_platform_admin: false, ...(scope.isSuperAdmin ? {} : { shop_id: scope.shopId ?? -1 }) }, select: { id: true, name: true, email: true } }))
      .filter(u => !linked.has(u.id)).map(u => ({ id: u.id, name: u.name || u.email, email: u.email }))
    const t = (k: 'salary' | 'paid' | 'advance' | 'due') => r2(lines.reduce((s, l) => s + l[k], 0))
    return { success: true, data: { lines, logins, totals: { salary: t('salary'), paid: t('paid'), advance: t('advance'), due: t('due') }, multiShop: scope.isSuperAdmin } }
  } catch (e) { return fail(e) }
}

export async function listStaff(): Promise<R<Staff[]>> {
  try { const { shopFilter } = await moneyCtx(MONEY_PERMS.salaries); return { success: true, data: await staffRows(shopFilter, false) } } catch (e) { return fail(e) }
}

export async function saveStaff(d: { staff_id?: number | null; name: string; phone?: string; job?: string; monthly_salary: number; joined_on?: string | null; user_id?: string | null; is_active?: boolean }): Promise<R<number>> {
  try {
    const { shopId } = await moneyCtx(MONEY_PERMS.salaries)
    const name = (d.name || '').trim().slice(0, 100)
    if (name.length < 2) throw new Error('Enter the name.')
    const salary = r2(num(d.monthly_salary))
    if (salary < 0 || salary > 1e8) throw new Error('Check the salary amount.')
    if (d.joined_on && !isDay(d.joined_on)) throw new Error('Check the joining date.')
    let userId: string | null = d.user_id || null
    if (userId) {
      const u = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }) // tenant-scoped: only this account's logins
      if (!u) userId = null
    }
    const data = { name, phone: (d.phone || '').trim().slice(0, 30), job: (d.job || '').trim().slice(0, 60), monthly_salary: salary, joined_on: d.joined_on ? new Date(d.joined_on) : null, user_id: userId, is_active: d.is_active !== false }
    if (d.staff_id) {
      const ex = await prisma.tbl_staff.findUnique({ where: { staff_id: d.staff_id } })
      if (!ex) throw new Error('Staff member not found.')
      await prisma.tbl_staff.update({ where: { staff_id: d.staff_id }, data })
      return { success: true, data: d.staff_id }
    }
    const row = await prisma.tbl_staff.create({ data: { ...data, shop_id: userId ? ((await prisma.user.findUnique({ where: { id: userId }, select: { shop_id: true } }))?.shop_id ?? shopId) : shopId } })
    return { success: true, data: row.staff_id }
  } catch (e) { return fail(e) }
}

/** Pay a salary / give an advance or bonus (money out → also an expense under "Salaries"), or note a deduction. */
export async function addSalaryEntry(d: { staff_id: number; month: string; kind: 'salary' | 'advance' | 'bonus' | 'deduction'; amount: number; method?: string; paid_on: string; note?: string }): Promise<R<number>> {
  try {
    const { name } = await moneyCtx(MONEY_PERMS.salaries)
    if (!['salary', 'advance', 'bonus', 'deduction'].includes(d.kind)) throw new Error('Choose what this is.')
    if (!isMonth(d.month)) throw new Error('Pick the month.')
    if (!isDay(d.paid_on)) throw new Error('Pick the date.')
    const amount = r2(num(d.amount))
    if (!(amount > 0) || amount > 1e8) throw new Error('Enter the amount.')
    const staff = await prisma.tbl_staff.findUnique({ where: { staff_id: d.staff_id } })
    if (!staff) throw new Error('Staff member not found.')
    const method = METHODS.includes(d.method || '') ? d.method! : 'cash'
    const note = (d.note || '').trim().slice(0, 200)
    const label = { salary: 'Salary', advance: 'Advance', bonus: 'Bonus', deduction: 'Deduction' }[d.kind]
    const entry = await prisma.$transaction(async (tx) => {
      let expenseId: number | null = null
      if (d.kind !== 'deduction') {
        const ex = await tx.tbl_expense.create({ data: { shop_id: staff.shop_id, expense_date: new Date(d.paid_on), category: 'Salaries', amount, method, note: `${label} · ${staff.name} · ${d.month}${note ? ' · ' + note : ''}`.slice(0, 300), created_by: name } })
        expenseId = ex.expense_id
      }
      return tx.tbl_salary_entry.create({ data: { shop_id: staff.shop_id, staff_id: staff.staff_id, month: d.month, kind: d.kind, amount, method, paid_on: new Date(d.paid_on), note, expense_id: expenseId, created_by: name } })
    })
    await logActivity({ action: 'salary_entry', entityType: 'staff', entityId: staff.staff_id, description: `${label} ${amount} for ${d.month}` }).catch(() => {})
    return { success: true, data: entry.entry_id }
  } catch (e) { return fail(e) }
}

export async function deleteSalaryEntry(entry_id: number, reason?: string): Promise<R<true>> {
  try {
    const { shopFilter } = await moneyCtx(MONEY_PERMS.salaries)
    const g = await guardDelete('action:delete-expense', reason)
    const e = await prisma.tbl_salary_entry.findFirst({ where: { entry_id, ...shopFilter } })
    if (!e) throw new Error('Entry not found.')
    await prisma.$transaction(async (tx) => {
      await tx.tbl_salary_entry.delete({ where: { entry_id } })
      if (e.expense_id) await tx.tbl_expense.deleteMany({ where: { expense_id: e.expense_id } })
    })
    await logDelete(g, 'salary_entry', entry_id, `salary ${e.kind} Rs ${num(e.amount)} for ${e.month} (staff #${e.staff_id})`, e.shop_id)
    return { success: true, data: true }
  } catch (e) { return fail(e) }
}

/* ───────────────────────────── profit & loss ───────────────────────────── */

export type PnL = { sales: number; refunds: number; discounts: number; orders: number; cogs: number; ingredientsBought: number; ingredientsToStock: number; wastage: number; gross: number; grossPct: number; expenses: number; expenseByCat: { category: string; amount: number }[]; salaries: number; net: number; netPct: number; byType: { type: string; orders: number; sales: number }[]; simpleIngredients: boolean; cakeAdvances: number; purchases: { total: number; count: number; ingredients: number; other: number; old: number; owed: number }; stockValue: number }

export async function getProfitLoss(from: string, to: string): Promise<R<PnL>> {
  try {
    const { shopFilter } = await moneyCtx(MONEY_PERMS.profit)
    if (!isDay(from) || !isDay(to)) throw new Error('Pick the dates.')
    const orders = await prisma.tbl_order.findMany({
      where: { ...shopFilter, order_status: { in: [2, 4] }, order_date: { gte: pkDayStart(from), lte: pkDayEnd(to) } },
      select: { order_id: true, shop_id: true, grand_total: true, refunded_total: true, discount_amount: true, details: { select: { product_id: true, product_quantity: true, buying_price: true } } },
    })
    // shops that treat ingredients as expenses: what their recipes / baked goods cost is already in the "Ingredients" bills
    const simpleShops = new Set((await prisma.tbl_shop.findMany({ where: { ingredient_stock: false }, select: { shop_id: true } })).map(s => s.shop_id))
    const kitchenMade = new Set<number>()
    if (simpleShops.size) {
      for (const r of await prisma.tbl_recipe.findMany({ select: { dish_id: true } })) kitchenMade.add(r.dish_id)
      for (const p of await prisma.tbl_product.findMany({ where: { made_here: true }, select: { product_id: true } })) kitchenMade.add(p.product_id)
    }
    const lineCost = (shopId: number, productId: number, cost: number) => (simpleShops.has(shopId) && kitchenMade.has(productId) ? 0 : cost)
    let sales = 0, refunds = 0, discounts = 0, cogs = 0
    for (const o of orders) {
      sales += num(o.grand_total) - num(o.refunded_total); refunds += num(o.refunded_total); discounts += num(o.discount_amount)
      cogs += o.details.reduce((s, d) => s + lineCost(o.shop_id, d.product_id, num(d.buying_price) * num(d.product_quantity)), 0)
    }
    if (orders.some(o => num(o.refunded_total) > 0)) {
      const ids = orders.filter(o => num(o.refunded_total) > 0).map(o => o.order_id)
      const back = await prisma.tbl_return_item.findMany({ where: { item_type: 'returned', return_record: { order_id: { in: ids }, return_type: 'payment' } }, select: { product_id: true, qty: true, return_record: { select: { order_id: true } } } })
      // items that came from an exchange aren't on the original bill: their cost comes back at the buying price
      const missing = back.filter(b => { const o = orders.find(x => x.order_id === b.return_record.order_id); return o && !o.details.some(x => x.product_id === b.product_id) })
      const prices = missing.length ? await prisma.tbl_product_price.findMany({ where: { product_id: { in: [...new Set(missing.map(b => b.product_id))] } }, select: { product_id: true, shop_id: true, buying_price: true } }) : []
      for (const b of back) {
        const o = orders.find(x => x.order_id === b.return_record.order_id)
        if (!o) continue
        const d = o.details.find(x => x.product_id === b.product_id)
        if (d) cogs -= lineCost(o.shop_id, d.product_id, num(d.buying_price) * num(b.qty))
        else {
          const pp = prices.find(x => x.product_id === b.product_id && x.shop_id === o.shop_id) || prices.find(x => x.product_id === b.product_id)
          cogs -= lineCost(o.shop_id, b.product_id, num(pp?.buying_price ?? 0) * num(b.qty))
        }
      }
    }
    // exchanges: cost of the replacement goods out, the returned goods back in stock; their discount counts as a discount
    for (const [oid, e] of await exchangeEffects(orders.map(o => o.order_id))) {
      const o = orders.find(x => x.order_id === oid)
      if (!o) continue
      cogs += e.costOut - e.costBack
      sales += e.diff          // the sale changes only by the exchange difference, never by the whole discount
      refunds += e.balance     // money settled for an exchange difference sits in refunded_total but isn't a refund
      discounts += e.discount  // shown for information
    }
    const exp = await prisma.tbl_expense.findMany({ where: { ...shopFilter, expense_date: { gte: new Date(from), lte: new Date(to) } }, select: { category: true, amount: true, shop_id: true } })
    // Ingredient bills: in "simple" kitchens they ARE the food cost. In "full" kitchens they became stock — the food
    // cost is counted when dishes are cooked/sold (cost of goods), so the bills are shown for information only.
    const kitchenShops = new Set((await prisma.tbl_shop.findMany({ where: { business_type: { in: ['restaurant', 'bakery'] } }, select: { shop_id: true } })).map(s => s.shop_id))
    let ingredientsBought = 0, ingredientsToStock = 0
    const byCat = new Map<string, number>()
    for (const e of exp) {
      if (isIngredientCategory(e.category)) {
        if (kitchenShops.has(e.shop_id) && !simpleShops.has(e.shop_id)) ingredientsToStock += num(e.amount)
        else ingredientsBought += num(e.amount)
        continue
      }
      byCat.set(e.category, (byCat.get(e.category) || 0) + num(e.amount))
    }
    // purchases in the period (Purchases module and Kitchen Stock "Bought"): money spent on stock. In simple kitchens raw
    // ingredients bought are the food cost; otherwise they went into stock and count as cost when used / sold.
    const purchaseLines = await prisma.tbl_purchase_product.findMany({
      where: { purchase: { ...shopFilter, datetime: { gte: pkDayStart(from), lte: pkDayEnd(to) } } },
      select: { sub_total: true, purchase_id: true, purchase: { select: { shop_id: true, grand_total: true, discount: true } }, product: { select: { category: { select: { category_name: true } }, prices: { select: { selling_price: true }, take: 1 } } } },
    })
    let purIng = 0, purOther = 0
    for (const l of purchaseLines) {
      const raw = /^raw\s*materials?$/i.test(l.product?.category?.category_name || '') || !(num(l.product?.prices[0]?.selling_price) > 0)
      const gross = num(l.purchase.grand_total) + num(l.purchase.discount)
      const amt = gross > 0 ? num(l.sub_total) * (num(l.purchase.grand_total) / gross) : num(l.sub_total) // after the invoice discount
      if (raw) { purIng += amt; if (simpleShops.has(l.purchase.shop_id)) ingredientsBought += amt; else if (kitchenShops.has(l.purchase.shop_id)) ingredientsToStock += amt }
      else purOther += amt
    }
    const purchaseCount = new Set(purchaseLines.map(l => l.purchase_id)).size
    const owedAgg = await prisma.tbl_purchase.aggregate({ where: { ...shopFilter }, _sum: { grand_total: true, amount_paid: true } })
    const owed = r2(num(owedAgg._sum.grand_total) - num(owedAgg._sum.amount_paid))
    const oldKitchenBills = exp.filter(e => isIngredientCategory(e.category)).reduce((t, e) => t + num(e.amount), 0)
    const inv = await prisma.tbl_inventory.findMany({ where: { ...shopFilter, product_quantity: { gt: 0 } }, select: { product_id: true, shop_id: true, product_quantity: true } })
    const costs = new Map((await prisma.tbl_product_price.findMany({ where: { ...shopFilter, product_id: { in: inv.map(i => i.product_id) } }, select: { product_id: true, shop_id: true, buying_price: true } })).map(c => [`${c.shop_id}:${c.product_id}`, num(c.buying_price)]))
    const stockValue = r2(inv.reduce((t, i) => t + num(i.product_quantity) * (costs.get(`${i.shop_id}:${i.product_id}`) || 0), 0))
    const expenses = Array.from(byCat.values()).reduce((s, v) => s + v, 0)
    // restaurant: sales split by dine-in / takeaway / delivery
    const byType = new Map<string, { orders: number; sales: number }>()
    const tickets = await prisma.tbl_rest_ticket.findMany({ where: { ...shopFilter, status: 'billed', order_id: { in: orders.map(o => o.order_id) } }, select: { order_type: true, order_id: true } }).catch(() => [])
    if (tickets.length) {
      const typeOf = new Map(tickets.map(t => [t.order_id!, t.order_type]))
      for (const o of orders) { const k = typeOf.get(o.order_id) || 'counter'; const v = byType.get(k) || { orders: 0, sales: 0 }; v.orders++; v.sales += num(o.grand_total) - num(o.refunded_total); byType.set(k, v) }
    }
    const cakeAdvances = r2((await prisma.tbl_cake_order.findMany({ where: { ...shopFilter, status: { in: ['booked', 'baking', 'ready'] } }, select: { advance: true } })).reduce((s, c) => s + num(c.advance), 0))
    // bakery: baked items thrown away (their ingredients were used up). Shops on "ingredients as expenses" already paid for them in the bills.
    const waste = await prisma.tbl_bake_batch.findMany({ where: { ...shopFilter, kind: 'waste', made_on: { gte: new Date(from), lte: new Date(to) } }, select: { shop_id: true, qty: true, unit_cost: true } })
    const wastage = r2(waste.filter(w => !simpleShops.has(w.shop_id)).reduce((t, w) => t + num(w.qty) * num(w.unit_cost), 0))
    const totalCost = r2(cogs + ingredientsBought + wastage)
    const gross = r2(sales - totalCost)
    const net = r2(gross - expenses)
    return { success: true, data: {
      sales: r2(sales), refunds: r2(refunds), discounts: r2(discounts), orders: orders.length, cogs: r2(cogs), ingredientsBought: r2(ingredientsBought), ingredientsToStock: r2(ingredientsToStock), wastage,
      gross, grossPct: sales > 0 ? Math.round((gross / sales) * 1000) / 10 : 0, expenses: r2(expenses),
      expenseByCat: Array.from(byCat, ([category, amount]) => ({ category, amount: r2(amount) })).sort((a, b) => b.amount - a.amount),
      salaries: r2(byCat.get('Salaries') || 0), net, netPct: sales > 0 ? Math.round((net / sales) * 1000) / 10 : 0,
      byType: Array.from(byType, ([type, v]) => ({ type, orders: v.orders, sales: r2(v.sales) })),
      simpleIngredients: simpleShops.size > 0, cakeAdvances,
      purchases: { total: r2(purIng + purOther + oldKitchenBills), count: purchaseCount, ingredients: r2(purIng), other: r2(purOther), old: r2(oldKitchenBills), owed }, stockValue,
    } }
  } catch (e) { return fail(e) }
}
