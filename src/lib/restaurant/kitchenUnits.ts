// Ingredients are stored in small units (grams, ml, pieces) so recipes are exact, but people buy and think in
// kg, litres and dozens. Pure helpers: safe in the browser and on the server.
export type BaseUnit = 'g' | 'ml' | 'pcs'
export const BUY_UNITS: Record<BaseUnit, { u: string; f: number }[]> = {
  g: [{ u: 'kg', f: 1000 }, { u: 'g', f: 1 }],
  ml: [{ u: 'litre', f: 1000 }, { u: 'ml', f: 1 }],
  pcs: [{ u: 'pcs', f: 1 }, { u: 'dozen', f: 12 }, { u: 'tray (30)', f: 30 }],
}
export const BASE_CHOICES: { base: BaseUnit; label: string }[] = [
  { base: 'g', label: 'by weight (kg / g)' }, { base: 'ml', label: 'by volume (litre / ml)' }, { base: 'pcs', label: 'by piece (pcs / dozen)' },
]
export const asBase = (u: string | null | undefined): BaseUnit => (u === 'g' || u === 'gm' || u === 'gram' || u === 'grams' ? 'g' : u === 'ml' ? 'ml' : u === 'kg' ? 'g' : u === 'l' || u === 'litre' || u === 'liter' ? 'ml' : 'pcs')
const r = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d

/** "4.85 kg", "850 g", "2.5 litre", "36 pcs". */
export function showQty(qty: number, base: BaseUnit): string {
  if (base === 'g') return Math.abs(qty) >= 1000 ? `${r(qty / 1000)} kg` : `${r(qty, 0)} g`
  if (base === 'ml') return Math.abs(qty) >= 1000 ? `${r(qty / 1000)} litre` : `${r(qty, 0)} ml`
  return `${r(qty, 1)} pcs`
}
/** Cost shown per kg / litre / piece. */
export function showCost(costPerBase: number, base: BaseUnit): { amount: number; per: string } {
  if (base === 'g') return { amount: r(costPerBase * 1000), per: 'kg' }
  if (base === 'ml') return { amount: r(costPerBase * 1000), per: 'litre' }
  return { amount: r(costPerBase), per: 'pc' }
}
/** Buying adds stock at the new average cost per base unit. */
export function averageCost(oldQty: number, oldCost: number, addQty: number, paid: number): number {
  if (!(addQty > 0)) return oldCost
  const have = Math.max(0, oldQty)
  return r((have * oldCost + paid) / (have + addQty), 4)
}
