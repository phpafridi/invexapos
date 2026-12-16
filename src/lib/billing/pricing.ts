import { CYCLE_MONTHS, type BillingCycle } from './access'

export type PlanPrices = { price_monthly: unknown; price_semiannual: unknown; price_yearly: unknown }

export function isCycle(v: unknown): v is BillingCycle {
  return v === 'monthly' || v === 'semiannual' || v === 'yearly'
}

/** Price in PKR for a plan + cycle. Always read from the plan row — never trust an amount sent by the browser. */
export function priceFor(plan: PlanPrices, cycle: BillingCycle): number {
  const raw = cycle === 'monthly' ? plan.price_monthly : cycle === 'semiannual' ? plan.price_semiannual : plan.price_yearly
  const n = Number(raw)
  if (!Number.isFinite(n) || n < 0) throw new Error('Invalid plan price')
  return Math.round(n * 100) / 100
}

export function monthsFor(cycle: BillingCycle): number {
  return CYCLE_MONTHS[cycle]
}

/** Alphanumeric, <= 20 chars (JazzCash limits order refs to 20 and rejects symbols). e.g. I12261103a1b2c3 */
export function newReference(tenantId: number): string {
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(3))).map((b) => b.toString(16).padStart(2, '0')).join('')
  const d = new Date().toISOString().slice(2, 10).replace(/-/g, '')
  return `I${tenantId}${d}${rnd}`
}
