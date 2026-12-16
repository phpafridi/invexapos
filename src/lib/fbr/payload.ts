/**
 * Pure builder for the FBR "IMS" PostData body (no database or network access, so it is unit-tested).
 *
 * Field names follow the publicly documented IMS format. FBR has not published a spec we could verify against,
 * so everything FBR-specific is gathered in this one file and the constants below — if your sandbox run shows
 * a different field or code, this is the only place to change.
 */

/** InvoiceType: 1 = new sale, 2 = debit note, 3 = credit note (returns). UNVERIFIED — confirm in the FBR sandbox. */
export const INVOICE_TYPE = { sale: 1, debit: 2, credit: 3 } as const

/** PaymentMode: 1 cash, 2 card, 3 gift voucher, 4 loyalty card, 5 mixed, 6 cheque. UNVERIFIED — confirm in the FBR sandbox. */
export function paymentModeCode(method: string): number {
  switch ((method || '').toLowerCase()) {
    case 'cash': return 1
    case 'card': return 2
    case 'cheque': return 6
    case 'loyalty': return 4
    case 'easypaisa':
    case 'jazzcash':
    case 'bank':
    case 'bank_transfer': return 2 // electronic payments are reported as card-type
    default: return 1
  }
}

export type FbrLine = {
  code: string        // product code
  name: string
  qty: number
  unitPrice: number   // price before tax
  taxAmount: number   // tax charged on this line (already worked out by the sale)
  pctCode?: string | null
}

export type FbrSaleInput = {
  posId: string
  usin: string
  refUsin?: string | null
  invoiceType: number
  dateTime: Date
  buyerName?: string | null
  buyerPhone?: string | null
  paymentMode: number
  lines: FbrLine[]
  /** Discount on the whole invoice (not per line); it is shared across lines in proportion to their value. */
  discountTotal: number
  defaultPctCode: string
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const r3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000

/** "2026-11-05 14:03:11" in Pakistan time, whatever timezone the server runs in. */
export function fbrDateTime(d: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d)
  const g = (t: string) => parts.find((p) => p.type === t)?.value || '00'
  const hh = g('hour') === '24' ? '00' : g('hour')
  return `${g('year')}-${g('month')}-${g('day')} ${hh}:${g('minute')}:${g('second')}`
}

/** Spread an invoice-level discount over the lines by value; the last line takes the rounding remainder. */
export function allocateDiscount(values: number[], discountTotal: number): number[] {
  const total = values.reduce((a, b) => a + b, 0)
  if (!(discountTotal > 0) || !(total > 0)) return values.map(() => 0)
  const capped = Math.min(discountTotal, total)
  const out: number[] = []
  let used = 0
  values.forEach((v, i) => {
    if (i === values.length - 1) out.push(r2(capped - used))
    else { const share = r2((capped * v) / total); out.push(share); used += share }
  })
  return out
}

export type FbrItemPayload = {
  ItemCode: string; ItemName: string; PCTCode: string; Quantity: number; TaxRate: number
  SaleValue: number; Discount: number; TaxCharged: number; FurtherTax: number; TotalAmount: number
  InvoiceType: number; RefUSIN: string | null
}

export type FbrPostData = {
  InvoiceNumber: string; POSID: number | string; USIN: string; DateTime: string
  BuyerName: string; BuyerPhoneNumber: string
  TotalBillAmount: number; TotalQuantity: number; TotalSaleValue: number; TotalTaxCharged: number
  Discount: number; FurtherTax: number; PaymentMode: number; RefUSIN: string | null; InvoiceType: number
  Items: FbrItemPayload[]
}

export function buildPostData(inp: FbrSaleInput): FbrPostData {
  if (!inp.lines.length) throw new Error('An FBR invoice needs at least one item.')
  const saleValues = inp.lines.map((l) => r2(l.qty * l.unitPrice))
  const discounts = allocateDiscount(saleValues, inp.discountTotal)
  const isCredit = inp.invoiceType !== INVOICE_TYPE.sale
  if (isCredit && !inp.refUsin) throw new Error('A return / credit note must reference the original sale (RefUSIN).')

  const items: FbrItemPayload[] = inp.lines.map((l, i) => {
    const sale = saleValues[i]
    const tax = r2(l.taxAmount)
    const rate = sale > 0 ? r2((tax / sale) * 100) : 0
    return {
      ItemCode: String(l.code || '').slice(0, 50) || 'NA',
      ItemName: String(l.name || '').slice(0, 120) || 'Item',
      PCTCode: (l.pctCode || inp.defaultPctCode || '0000.0000'),
      Quantity: r3(l.qty),
      TaxRate: rate,
      SaleValue: sale,
      Discount: discounts[i],
      TaxCharged: tax,
      FurtherTax: 0,
      TotalAmount: r2(sale - discounts[i] + tax),
      InvoiceType: inp.invoiceType,
      RefUSIN: isCredit ? inp.refUsin! : null,
    }
  })

  const sum = (f: (i: FbrItemPayload) => number) => r2(items.reduce((a, i) => a + f(i), 0))
  const posNum = /^\d+$/.test(inp.posId) ? Number(inp.posId) : inp.posId
  return {
    InvoiceNumber: '', // FBR assigns the fiscal number and returns it
    POSID: posNum,
    USIN: inp.usin,
    DateTime: fbrDateTime(inp.dateTime),
    BuyerName: (inp.buyerName || '').slice(0, 100),
    BuyerPhoneNumber: (inp.buyerPhone || '').slice(0, 30),
    TotalBillAmount: sum((i) => i.TotalAmount),
    TotalQuantity: r3(items.reduce((a, i) => a + i.Quantity, 0)),
    TotalSaleValue: sum((i) => i.SaleValue),
    TotalTaxCharged: sum((i) => i.TaxCharged),
    Discount: sum((i) => i.Discount),
    FurtherTax: 0,
    PaymentMode: inp.paymentMode,
    RefUSIN: isCredit ? inp.refUsin! : null,
    InvoiceType: inp.invoiceType,
    Items: items,
  }
}

export type FbrReply =
  | { outcome: 'accepted'; invoiceNumber: string; code: string; text: string }
  | { outcome: 'rejected'; code: string; text: string }   // FBR answered and said no — fix the data, do not blindly retry
  | { outcome: 'retry'; error: string }                    // network / server trouble — safe to try again later

/** Interpret FBR's HTTP answer. Success is Code "100" with an InvoiceNumber. */
export function parseReply(httpStatus: number, body: any): FbrReply {
  const code = body && body.Code !== undefined && body.Code !== null ? String(body.Code) : ''
  const text = String(body?.Response ?? body?.Message ?? body?.message ?? '').slice(0, 1000)
  if (code === '100' && body?.InvoiceNumber) return { outcome: 'accepted', invoiceNumber: String(body.InvoiceNumber), code, text }
  if (httpStatus === 408 || httpStatus === 429 || httpStatus >= 500) return { outcome: 'retry', error: `FBR server answered HTTP ${httpStatus}` }
  if (code) return { outcome: 'rejected', code, text: text || 'Rejected by FBR' }
  if (httpStatus === 401 || httpStatus === 403) return { outcome: 'rejected', code: String(httpStatus), text: 'FBR refused the access token or POS ID. Check the settings.' }
  return { outcome: 'rejected', code: String(httpStatus), text: text || `Unexpected FBR answer (HTTP ${httpStatus})` }
}
