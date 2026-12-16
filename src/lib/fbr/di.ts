/**
 * FBR Digital Invoicing (DI) API — built from PRAL's "Technical Specification for DI API", version 1.12 (24-Jul-2025).
 * Pure functions (no database / network), unit-tested in tests/fbr.test.ts.
 *
 *  - Post:     sandbox https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata_sb      production .../postinvoicedata      (spec 4.1)
 *  - Validate: sandbox https://gw.fbr.gov.pk/di_data/v1/di/validateinvoicedata_sb  production .../validateinvoicedata  (spec 4.2)
 *  - Auth: header "Authorization: Bearer <token issued by PRAL>" (spec 3.1)
 *  - Success: validationResponse.statusCode "00" + invoiceNumber; every item statusCode "00" (spec 4.1.3–4.1.5)
 *  - Receipt: DI logo + QR code version 2 (25×25), 1 × 1 inch (spec 6)
 */
import { allocateDiscount, fbrDateTime, type FbrLine, type FbrReply } from './payload'

export const DI_ENDPOINTS = {
  post: { sandbox: 'https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata_sb', production: 'https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata' },
  validate: { sandbox: 'https://gw.fbr.gov.pk/di_data/v1/di/validateinvoicedata_sb', production: 'https://gw.fbr.gov.pk/di_data/v1/di/validateinvoicedata' },
} as const

/** Province names as used in the spec's samples ("Sindh"); the reference API 5.1 returns them in capitals. */
export const DI_PROVINCES = ['Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan', 'Islamabad Capital Territory', 'Azad Jammu and Kashmir', 'Gilgit Baltistan'] as const

/** Sandbox scenarios that fit a shop selling to the public (spec sections 9 & 10). SN026–SN028 only if registered as a retailer in the sales-tax profile. */
export const DI_SCENARIOS: Record<string, string> = {
  SN002: 'Goods at standard rate to unregistered buyers',
  SN001: 'Goods at standard rate to registered buyers',
  SN026: 'Retailer → end consumer, standard rate',
  SN027: 'Retailer → end consumer, 3rd schedule goods',
  SN028: 'Retailer → end consumer, reduced rate',
  SN005: 'Reduced rate sale', SN006: 'Exempt goods sale', SN007: 'Zero rated sale', SN008: 'Sale of 3rd schedule goods',
}

export type DiSeller = { ntnCnic: string; name: string; province: string; address: string }
export type DiInput = {
  kind: 'sale' | 'debit'           // spec: invoiceType is "Sale Invoice" or "Debit Note"
  date: Date
  seller: DiSeller
  buyer: { ntnCnic?: string | null; name?: string | null; province?: string | null; address?: string | null; registered?: boolean }
  refInvoiceNo?: string | null     // the ORIGINAL FBR invoice number (22/28 digits), required for a debit note
  scenarioId?: string | null       // sandbox only
  saleType: string
  defaultUom: string
  defaultHsCode: string
  discountTotal: number
  lines: (FbrLine & { uom?: string | null })[]
  /** queue a debit note before the original sale's FBR number exists; it is filled in just before sending */
  allowMissingRef?: boolean
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000
/** "18%" / "17.5%" — the rate must match an FBR rate description (reference API 5.8). */
export const rateText = (pct: number) => `${Number(r2(pct).toFixed(2))}%`
export const validNtnCnic = (v: string) => /^(\d{7}|\d{13})$/.test((v || '').replace(/[-\s]/g, ''))

export function buildDiInvoice(inp: DiInput) {
  if (!inp.lines.length) throw new Error('An FBR invoice needs at least one item.')
  if (inp.kind === 'debit' && !inp.refInvoiceNo && !inp.allowMissingRef) throw new Error('A debit note must reference the original FBR invoice number.')
  const values = inp.lines.map((l) => r2(l.qty * l.unitPrice))
  const discounts = allocateDiscount(values, inp.discountTotal)
  const registered = Boolean(inp.buyer.registered && inp.buyer.ntnCnic && validNtnCnic(inp.buyer.ntnCnic))
  const body: Record<string, unknown> = {
    invoiceType: inp.kind === 'sale' ? 'Sale Invoice' : 'Debit Note',
    invoiceDate: fbrDateTime(inp.date).slice(0, 10), // YYYY-MM-DD, Pakistan date
    sellerNTNCNIC: inp.seller.ntnCnic.replace(/[-\s]/g, ''),
    sellerBusinessName: inp.seller.name,
    sellerProvince: inp.seller.province,
    sellerAddress: inp.seller.address,
    buyerNTNCNIC: registered ? inp.buyer.ntnCnic!.replace(/[-\s]/g, '') : '',
    buyerBusinessName: (inp.buyer.name || '').trim() || 'Walk-in Customer',
    buyerProvince: inp.buyer.province || inp.seller.province,
    buyerAddress: (inp.buyer.address || '').trim() || inp.seller.address,
    buyerRegistrationType: registered ? 'Registered' : 'Unregistered',
    invoiceRefNo: inp.kind === 'debit' ? (inp.refInvoiceNo || '') : '',
    items: inp.lines.map((l, i) => {
      const value = values[i]
      const tax = r2(l.taxAmount)
      return {
        hsCode: l.pctCode || inp.defaultHsCode,
        productDescription: String(l.name || 'Item').slice(0, 200),
        rate: rateText(value > 0 ? (tax / value) * 100 : 0),
        uoM: l.uom || inp.defaultUom,
        quantity: r4(l.qty),
        totalValues: r2(value - discounts[i] + tax),
        valueSalesExcludingST: value,
        fixedNotifiedValueOrRetailPrice: 0,
        salesTaxApplicable: tax,
        salesTaxWithheldAtSource: 0,
        extraTax: 0,
        furtherTax: 0,
        sroScheduleNo: '',
        fedPayable: 0,
        discount: discounts[i],
        saleType: inp.saleType,
        sroItemSerialNo: '',
      }
    }),
  }
  if (inp.scenarioId) body.scenarioId = inp.scenarioId // "Required for Sandbox only"
  return body
}

/** Interpret a DI answer (spec 4.1.3 – 4.1.6, error codes in section 7). */
export function parseDiReply(httpStatus: number, body: any): FbrReply {
  if (httpStatus === 401) return { outcome: 'rejected', code: '401', text: 'FBR refused the security token (401 Unauthorized). Check the token and that it is a sandbox token for sandbox / production token for production.' }
  if (httpStatus === 408 || httpStatus === 429 || httpStatus >= 500) return { outcome: 'retry', error: `FBR server answered HTTP ${httpStatus}` }
  const v = body?.validationResponse
  if (!v) return httpStatus >= 400 ? { outcome: 'rejected', code: String(httpStatus), text: `Unexpected FBR answer (HTTP ${httpStatus})` } : { outcome: 'retry', error: 'FBR sent an answer we could not read.' }
  const items: any[] = Array.isArray(v.invoiceStatuses) ? v.invoiceStatuses : []
  const badItems = items.filter((s) => String(s?.statusCode) !== '00')
  if (String(v.statusCode) === '00' && badItems.length === 0 && body.invoiceNumber) {
    return { outcome: 'accepted', invoiceNumber: String(body.invoiceNumber), code: '00', text: String(v.status || 'Valid') }
  }
  const msgs = [v.errorCode ? `[${v.errorCode}] ${v.error || ''}`.trim() : v.error || '', ...badItems.map((s) => `item ${s.itemSNo}: [${s.errorCode ?? ''}] ${s.error ?? ''}`)].filter(Boolean)
  const code = String(v.errorCode || badItems[0]?.errorCode || v.statusCode || httpStatus)
  return { outcome: 'rejected', code, text: (msgs.join('; ') || String(v.status || 'Invalid')).slice(0, 1000) }
}

/** Is the shop's DI profile complete enough to send? Returns the first problem, or null. */
export function diSetupProblem(s: { seller_ntn?: string | null; seller_name?: string | null; seller_province?: string | null; seller_address?: string | null }): string | null {
  if (!s.seller_ntn || !validNtnCnic(s.seller_ntn)) return 'Seller NTN (7 digits) or CNIC (13 digits) is missing or invalid.'
  if (!s.seller_name) return 'Seller business name is missing.'
  if (!s.seller_province) return 'Seller province is missing.'
  if (!s.seller_address) return 'Seller address is missing.'
  return null
}
