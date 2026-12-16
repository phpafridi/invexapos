// Weighing-scale barcodes — the labels a shop's own scale prints on weighed goods (sweets, meat, vegetables…).
// The barcode is a 13-digit EAN-13:  [prefix][item code][price or weight][check digit]
//   e.g. 0013005001002 = prefix 00 · item 13005 · price 00100 (Rs 100) · check 2
// The computer finds the product by its scale item code (PLU) and works out the other value:
//   price label  → weight = price ÷ price per kg   (Rs 100 of jalebi at Rs 500/kg = 0.200 kg)
//   weight label → price  = weight × price per kg  (00200 grams = 0.200 kg)
// Pure functions — used by the sale screens (browser) and the server.

export type ScaleValue = 'price' | 'weight'
export type ScaleSettings = {
  enabled: boolean
  /** which first digits mark a scale label: "00", "2", "20-29", or a list "00,21" */
  prefixes: string
  /** digits after the prefix that hold the item code (PLU) */
  codeLength: number
  /** what the remaining digits hold */
  value: ScaleValue
  /** price labels: digits after the decimal point (100.0 printed as 00100 → 0) */
  priceDecimals: number
}

export const defaultScaleSettings: ScaleSettings = { enabled: false, prefixes: '00, 20-29', codeLength: 5, value: 'price', priceDecimals: 0 }

export function parseScaleSettings(raw: unknown): ScaleSettings {
  let o: any = raw
  if (typeof raw === 'string') { try { o = JSON.parse(raw) } catch { o = {} } }
  o = o && typeof o === 'object' ? o : {}
  const n = (v: unknown, lo: number, hi: number, d: number) => { const x = Math.floor(Number(v)); return Number.isFinite(x) && x >= lo && x <= hi ? x : d }
  return {
    enabled: o.enabled === true,
    prefixes: typeof o.prefixes === 'string' && o.prefixes.trim() ? o.prefixes.replace(/[^0-9,\-\s]/g, '').slice(0, 60) : defaultScaleSettings.prefixes,
    codeLength: n(o.codeLength, 4, 6, 5),
    value: o.value === 'weight' ? 'weight' : 'price',
    priceDecimals: n(o.priceDecimals, 0, 2, 0),
  }
}

/** EAN-13 check digit of the first 12 digits. */
export function ean13Check(first12: string): number {
  let sum = 0
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3)
  return (10 - (sum % 10)) % 10
}

/** The prefixes as exact strings ("20-29" → "20".."29"). */
export function prefixList(spec: string): string[] {
  const out: string[] = []
  for (const part of spec.split(',').map(s => s.trim()).filter(Boolean)) {
    const m = /^(\d{1,3})\s*-\s*(\d{1,3})$/.exec(part)
    if (m && m[1].length === m[2].length) {
      const a = Number(m[1]), b = Number(m[2])
      for (let x = Math.min(a, b); x <= Math.max(a, b) && out.length < 200; x++) out.push(String(x).padStart(m[1].length, '0'))
    } else if (/^\d{1,3}$/.test(part)) out.push(part)
  }
  return Array.from(new Set(out)).sort((x, y) => y.length - x.length) // longest first
}

export type ScaleScan = { itemCode: string; value: ScaleValue; amount: number; raw: string }

/**
 * Reads a scanned code as a scale label. null = not a scale label (then it is an ordinary barcode).
 * amount = the price in rupees (price labels) or the weight in kg (weight labels: grams ÷ 1000).
 */
export function decodeScaleBarcode(code: string, s: ScaleSettings): ScaleScan | null {
  if (!s.enabled) return null
  const c = (code || '').trim()
  if (!/^\d{13}$/.test(c)) return null
  if (ean13Check(c.slice(0, 12)) !== Number(c[12])) return null
  const prefix = prefixList(s.prefixes).find(p => c.startsWith(p))
  if (!prefix) return null
  const itemCode = c.slice(prefix.length, prefix.length + s.codeLength)
  const digits = c.slice(prefix.length + s.codeLength, 12)
  if (digits.length < 3) return null
  const n = Number(digits)
  const amount = s.value === 'weight' ? n / 1000 : n / Math.pow(10, s.priceDecimals)
  if (!(amount > 0)) return null
  return { itemCode, value: s.value, amount, raw: c }
}

/** Does this product's scale code match the label's item code? ("013005" = "13005") */
export const scaleCodeMatches = (productCode: string | null | undefined, itemCode: string) =>
  !!productCode && productCode.replace(/^0+/, '') === itemCode.replace(/^0+/, '') && itemCode.replace(/^0+/, '') !== ''

const r3 = (n: number) => Math.round(n * 1000) / 1000
const r2 = (n: number) => Math.round(n * 100) / 100

/** kg on the label → the product's own unit (kg stays kg; g / gram products get grams). */
export function weightInUnit(kg: number, unit: string | null | undefined): number {
  const u = (unit || '').trim().toLowerCase()
  return /^(g|gm|gms|gram|grams)$/.test(u) ? r3(kg * 1000) : r3(kg)
}

/**
 * The cart line for a scanned label: quantity in the product's unit and the line total the customer pays.
 * unitPrice = the product's price per unit (per kg for kg items).
 * The line total is always what is printed on a price label — the unit price is adjusted by paisas if needed.
 */
export function scaleLine(scan: ScaleScan, unitPrice: number, unit: string | null | undefined): { qty: number; total: number; price: number } | null {
  if (scan.value === 'weight') {
    const qty = weightInUnit(scan.amount, unit)
    if (!(qty > 0)) return null
    return { qty, price: unitPrice, total: r2(qty * unitPrice) }
  }
  if (!(unitPrice > 0)) return null
  const qty = r3(scan.amount / unitPrice)
  if (!(qty > 0)) return null
  const price = Math.abs(qty * unitPrice - scan.amount) < 0.005 ? unitPrice : scan.amount / qty
  return { qty, price, total: scan.amount }
}
