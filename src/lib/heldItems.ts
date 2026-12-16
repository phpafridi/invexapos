// What the customer currently has from a sale: the original items − everything returned + everything handed over in
// exchanges. Used by the Return / Exchange window (what can still be returned or exchanged) and checked again on the
// server. Without the exchanged-in items, a product given in an exchange could never be returned or exchanged again.

export type SaleLine = { product_id: number; product_name: string; product_code?: string | null; product_quantity: number; selling_price: number }
export type PastReturn = {
  return_no?: number
  return_type: string
  exchange_discount?: number | null
  items: { product_id?: number | null; product_name: string; product_code?: string | null; qty: number; unit_price: number; sub_total?: number; item_type: string }[]
}
export type HeldItem = {
  product_id: number
  product_name: string
  product_code: string
  /** quantity the customer still has */
  product_quantity: number
  /** list price to value a return at (the sale's discount is applied on top, as for the original items) */
  selling_price: number
  sub_total: number
  /** set when some of it came from an exchange, e.g. "from exchange RET-1234" */
  source?: string
}

const r3 = (n: number) => Math.round(n * 1000) / 1000
const r2 = (n: number) => Math.round(n * 100) / 100

export function heldItems(lines: SaleLine[], returns: PastReturn[]): HeldItem[] {
  type Acc = { id: number; name: string; code: string; qty: number; value: number; sources: string[] }
  const m = new Map<number, Acc>()
  const get = (id: number, name: string, code: string) => {
    let a = m.get(id)
    if (!a) { a = { id, name, code, qty: 0, value: 0, sources: [] }; m.set(id, a) }
    return a
  }
  for (const l of lines) {
    const a = get(Number(l.product_id), l.product_name, l.product_code || '')
    a.qty += Number(l.product_quantity); a.value += Number(l.product_quantity) * Number(l.selling_price)
  }
  for (const r of returns) {
    if (r.return_type !== 'exchange') continue
    // the replacement goods are worth what the customer effectively got them for (list − exchange discount share)
    const given = r.items.filter(i => i.item_type === 'exchange' && i.product_id)
    const listOut = given.reduce((t, i) => t + Number(i.qty) * Number(i.unit_price), 0)
    const ratio = listOut > 0 ? Math.max(0, 1 - (Number(r.exchange_discount) || 0) / listOut) : 1
    for (const i of given) {
      const a = get(Number(i.product_id), i.product_name, i.product_code || '')
      a.qty += Number(i.qty); a.value += Number(i.qty) * Number(i.unit_price) * ratio
      if (r.return_no) a.sources.push(`RET-${r.return_no}`)
    }
  }
  for (const r of returns) for (const i of r.items) {
    if (i.item_type !== 'returned' || !i.product_id) continue
    const a = m.get(Number(i.product_id))
    if (!a) continue
    // take the returned quantity off at the average price held so far
    const avg = a.qty > 0 ? a.value / a.qty : Number(i.unit_price)
    a.qty -= Number(i.qty); a.value -= Number(i.qty) * avg
  }
  const out: HeldItem[] = []
  for (const a of m.values()) {
    const qty = r3(a.qty)
    if (qty <= 0.0005) continue
    const price = r2(Math.max(0, a.value) / qty)
    out.push({ product_id: a.id, product_name: a.name, product_code: a.code, product_quantity: qty, selling_price: price, sub_total: r2(qty * price), source: a.sources.length ? `from exchange ${[...new Set(a.sources)].join(', ')}` : undefined })
  }
  return out
}
