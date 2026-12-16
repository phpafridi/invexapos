// Pure restaurant maths (unit-tested).

export type RecipeLine = { ingredient_id: number; qty: number; cost: number } // cost = ingredient buying price per unit

/** Cost of making one dish from its recipe. */
export const dishCost = (lines: RecipeLine[]) => Math.round(lines.reduce((s, l) => s + l.qty * l.cost, 0) * 100) / 100

/** Food-cost %, margin and profit for one dish. */
export function foodCost(price: number, cost: number) {
  const profit = Math.round((price - cost) * 100) / 100
  return { cost, profit, costPct: price > 0 ? Math.round((cost / price) * 1000) / 10 : 0, marginPct: price > 0 ? Math.round((profit / price) * 1000) / 10 : 0 }
}

/** Ingredient quantities used by a set of sold dishes: { ingredient_id: qty }. */
export function ingredientUsage(sold: { product_id: number; qty: number }[], recipes: Map<number, { ingredient_id: number; qty: number }[]>) {
  const use = new Map<number, number>()
  for (const s of sold) for (const r of recipes.get(s.product_id) || []) use.set(r.ingredient_id, (use.get(r.ingredient_id) || 0) + r.qty * s.qty)
  return use
}

export type TicketLine = { product_id: number; qty: number; price: number; void?: boolean; kot_id?: number | null }
const r2 = (n: number) => Math.round(n * 100) / 100
/** Items (not voided) + service charge % on the items + delivery charge. */
export function ticketBreakdown(items: TicketLine[], deliveryCharge = 0, servicePct = 0) {
  const subtotal = r2(items.filter(i => !i.void).reduce((s, i) => s + i.qty * i.price, 0))
  const service = r2(subtotal * Number(servicePct || 0) / 100)
  const delivery = r2(Number(deliveryCharge || 0))
  return { subtotal, service, delivery, total: r2(subtotal + service + delivery) }
}
export const ticketTotal = (items: TicketLine[], deliveryCharge = 0, servicePct = 0) => ticketBreakdown(items, deliveryCharge, servicePct).total

/** Items not yet sent to the kitchen. */
export const unsent = <T extends TicketLine>(items: T[]) => items.filter(i => !i.void && !i.kot_id && i.qty > 0)

/** Profit & loss from already-summed figures. */
export function profitLoss(x: { sales: number; cogs: number; expenses: number }) {
  const gross = Math.round((x.sales - x.cogs) * 100) / 100
  const net = Math.round((gross - x.expenses) * 100) / 100
  return { gross, net, grossPct: x.sales > 0 ? Math.round((gross / x.sales) * 1000) / 10 : 0, netPct: x.sales > 0 ? Math.round((net / x.sales) * 1000) / 10 : 0 }
}

export const EXPENSE_CATEGORIES = ['Rent', 'Salaries', 'Electricity', 'Gas', 'Water', 'Internet & Phone', 'Kitchen supplies', 'Repairs', 'Transport / Fuel', 'Marketing', 'Cleaning', 'Other']
