'use client'
// One place for every print in the app. Each document has a kind (sale receipt, kitchen ticket, invoice, payslip,
// report…); Settings → Printer says which thermal printer prints which kind, on what paper and with what look.
//
// How a print goes out — ALWAYS through QZ Tray:
//   • to the printer named in Settings → Printer for that document: receipts and kitchen tickets as ESC/POS,
//     everything else as a page sized to the paper (58 / 80 mm, or A4 if you chose it);
//   • no printer set up for it yet → QZ Tray prints it on this computer's default printer.
//   • Only if QZ Tray is not running (or the printer name is wrong) does a print window open, with a message, so a
//     receipt is never lost. Barcode / QR labels never use the print window: they need the label printer.
// @ts-ignore — qz-tray ships no types
import qz from 'qz-tray'
import { toast } from 'sonner'

export type DocKind =
  | 'receipt' | 'kitchen' | 'invoice' | 'return' | 'purchase' | 'transfer' | 'tailor' | 'bakery'
  | 'instalment' | 'warranty' | 'payslip' | 'report' | 'barcode' | 'qr'

/** Label printers (barcode / QR stickers) — they get label settings instead of receipt options. */
export const LABEL_KINDS: DocKind[] = ['barcode', 'qr']
export const isLabelKind = (k: DocKind) => LABEL_KINDS.includes(k)
/** A printer whose documents are only labels. */
export const isLabelPrinter = (docs: DocKind[]) => docs.length > 0 && docs.every(isLabelKind)

export const DOC_KINDS: { kind: DocKind; label: string; hint: string }[] = [
  { kind: 'receipt', label: 'Sale receipt', hint: 'After every sale, restaurant bills, reprints' },
  { kind: 'kitchen', label: 'Kitchen ticket (KOT)', hint: 'Restaurant orders sent to the kitchen' },
  { kind: 'invoice', label: 'Sale invoice', hint: 'Orders → view / print invoice' },
  { kind: 'return', label: 'Return / refund slip', hint: 'Sale returns' },
  { kind: 'purchase', label: 'Purchase & GRN', hint: 'Purchase invoices, goods received' },
  { kind: 'transfer', label: 'Stock transfer', hint: 'Transfers between shops / warehouse' },
  { kind: 'tailor', label: 'Tailor slip', hint: 'Tailor order slips and measurements' },
  { kind: 'bakery', label: 'Bakery / cake order', hint: 'Cake order slips' },
  { kind: 'instalment', label: 'Instalment slip', hint: 'Instalment plans and payment slips' },
  { kind: 'warranty', label: 'Warranty claim', hint: 'Warranty / repair claim slips' },
  { kind: 'payslip', label: 'Payslip & salary sheet', hint: 'Staff salary' },
  { kind: 'report', label: 'Reports & statements', hint: 'Sales, stock, purchase reports, money statement' },
  { kind: 'barcode', label: 'Barcode Labels', hint: 'Product barcode stickers (label printer)' },
  { kind: 'qr', label: 'QR Code Labels', hint: 'Product QR code stickers (label printer)' },
]

export type PrintLayout = {
  // what is on the slip
  showLogo: boolean
  logoSize: 'small' | 'medium' | 'large'
  showBusinessName: boolean
  showBusinessAddress: boolean
  showTaxBreakdown: boolean
  showCashier: boolean
  showBarcode: boolean
  showAttributes: boolean
  showOrderNumber: boolean
  showDateTime: boolean
  showSku: boolean
  headerText: string
  footerText: string
  // how it looks
  fontSize: 'small' | 'normal' | 'large'
  fontFamily: 'mono' | 'sans'
  lineSpacing: 'tight' | 'normal' | 'loose'
  boldTotals: boolean
  marginMm: number
  // how it prints
  method: 'qz' | 'browser'
  copies: number
  autoCut: boolean
  openDrawer: boolean
  documents: DocKind[]
  labelWidthMm: number
  labelHeightMm: number
  // label printers (barcode / QR)
  labelSize: string // '50x25' … or 'custom'
  labelShowName: boolean
  labelShowPrice: boolean
  labelShowCode: boolean
  labelUpsideDown: boolean
}

/** Common sticker sizes (width × height, mm) — 25×15 up to 100×150. */
export const LABEL_SIZES: { w: number; h: number }[] = [
  { w: 25, h: 15 }, { w: 30, h: 20 }, { w: 32, h: 25 }, { w: 35, h: 25 }, { w: 38, h: 25 }, { w: 40, h: 20 },
  { w: 40, h: 25 }, { w: 40, h: 30 }, { w: 50, h: 25 }, { w: 50, h: 30 }, { w: 50, h: 40 }, { w: 58, h: 40 },
  { w: 60, h: 40 }, { w: 70, h: 50 }, { w: 75, h: 50 }, { w: 80, h: 50 }, { w: 100, h: 50 }, { w: 100, h: 100 },
  { w: 100, h: 150 },
]

export const defaultLayout: PrintLayout = {
  showLogo: true, logoSize: 'medium', showBusinessName: true, showBusinessAddress: true, showTaxBreakdown: true,
  showCashier: true, showBarcode: true, showAttributes: true, showOrderNumber: true, showDateTime: true, showSku: false,
  headerText: '', footerText: 'Thank you for shopping with us!',
  fontSize: 'normal', fontFamily: 'mono', lineSpacing: 'normal', boldTotals: true, marginMm: 2,
  method: 'qz', copies: 1, autoCut: true, openDrawer: false, documents: [], labelWidthMm: 50, labelHeightMm: 25,
  labelSize: '50x25', labelShowName: true, labelShowPrice: true, labelShowCode: true, labelUpsideDown: false,
}

export type PrinterRow = { printer_id: number; printer_name: string; paper_width_mm: number; applies_to: string; is_default: boolean; layout_json: string }
export type PrintSetup = { printer_id: number | null; name: string; paperMm: number; layout: PrintLayout }

export function parseLayout(json: string | null | undefined, appliesTo?: string): PrintLayout {
  let l: Partial<PrintLayout> = {}
  try { l = JSON.parse(json || '{}') || {} } catch { /* keep defaults */ }
  const out = { ...defaultLayout, ...l }
  // printers saved before "prints these documents" existed: their single "applies to" choice
  if (!Array.isArray(l.documents) || !l.documents.length) {
    out.documents = !appliesTo || appliesTo === 'all' ? [] : [appliesTo as DocKind]
  }
  out.copies = Math.min(5, Math.max(1, Number(out.copies) || 1))
  out.marginMm = Math.min(10, Math.max(0, Number(out.marginMm) || 0))
  out.method = 'qz' // every print goes through QZ Tray (printers saved as "print window" are moved over)
  out.labelWidthMm = Math.min(120, Math.max(15, Number(out.labelWidthMm) || 50))
  out.labelHeightMm = Math.min(200, Math.max(10, Number(out.labelHeightMm) || 25))
  if (!l.labelSize) out.labelSize = LABEL_SIZES.some(z => z.w === out.labelWidthMm && z.h === out.labelHeightMm) ? `${out.labelWidthMm}x${out.labelHeightMm}` : 'custom'
  return out
}

let cache: { at: number; rows: PrinterRow[] } | null = null
export function forgetPrinters() { cache = null }

async function rows(): Promise<PrinterRow[]> {
  if (cache && Date.now() - cache.at < 60_000) return cache.rows
  try {
    const j = await (await fetch('/api/printer-settings', { cache: 'no-store' })).json()
    const list: PrinterRow[] = j?.success && Array.isArray(j.data) ? j.data : []
    cache = { at: Date.now(), rows: list }
    return list
  } catch { return cache?.rows || [] }
}

/**
 * The printer (and its look) for this kind of document. Never null: with no printer set up it is an 80 mm slip on
 * this computer's default printer (name ''), still through QZ Tray. Label printers are kept apart: they only ever
 * get barcode / QR labels, and labels only ever go to a label printer (see labelPrinter).
 */
export async function printerFor(kind: DocKind): Promise<PrintSetup> {
  if (isLabelKind(kind)) {
    const lp = await labelPrinter(kind)
    if (lp) return lp
  }
  const list = (await rows()).map(r => ({ r, l: parseLayout(r.layout_json, r.applies_to) })).filter(x => !isLabelPrinter(x.l.documents))
  const pick = (want: (x: { r: PrinterRow; l: PrintLayout }) => boolean) => {
    const c = list.filter(want)
    return c.find(x => x.r.is_default) || c[0]
  }
  const hit =
    pick(x => x.l.documents.includes(kind)) ||
    (kind === 'kitchen' ? pick(x => x.l.documents.includes('receipt')) : undefined) ||
    pick(x => x.l.documents.length === 0) || // "all documents"
    list.find(x => x.r.is_default) || list[0]
  if (!hit) return { printer_id: null, name: '', paperMm: 80, layout: { ...defaultLayout } }
  return { printer_id: hit.r.printer_id, name: hit.r.printer_name, paperMm: hit.r.paper_width_mm || 80, layout: hit.l }
}

/** The label printer for barcode or QR labels. QR uses the barcode printer when no QR printer is set up. null = none. */
export async function labelPrinter(kind: DocKind): Promise<PrintSetup | null> {
  const list = (await rows()).map(r => ({ r, l: parseLayout(r.layout_json, r.applies_to) }))
  const pick = (k: DocKind) => { const c = list.filter(x => x.l.documents.includes(k)); return c.find(x => x.r.is_default) || c[0] }
  const hit = pick(kind) || (kind === 'qr' ? pick('barcode') : kind === 'barcode' ? pick('qr') : undefined)
  if (!hit) return null
  return { printer_id: hit.r.printer_id, name: hit.r.printer_name, paperMm: hit.r.paper_width_mm || 80, layout: hit.l }
}

export const charsPerLine = (paperMm: number) => (paperMm >= 80 ? 42 : 32)

// ---------- business header (logo, name, address, phone) ----------
type Biz = { name: string; address: string; phone: string; logo: string }
let biz: Biz | null = null
export async function business(): Promise<Biz> {
  if (biz) return biz
  try {
    const m = await import('@/components/OrderProcess/actions/FetchCompanyDetails')
    const [name, address, phone, logo] = await Promise.all([m.getCompanyName(), m.getCompanyAddress(), m.getCompanyPhone(), m.getCompanyLogo()])
    const real = (v: string | null | undefined) => (v && !/^update your/i.test(v.trim()) ? v : '') // skip the "Update your address…" placeholder
    biz = { name: name || '', address: real(address), phone: real(phone), logo: logo || '' }
  } catch { biz = { name: '', address: '', phone: '', logo: '' } }
  return biz
}

const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

/** Page CSS for a slip of this printer: paper width, margins, font, spacing — what Settings → Printer customises. */
export function slipCss(s: PrintSetup): string {
  const L = s.layout
  const a4 = s.paperMm >= 200
  const w = a4 ? 210 : s.paperMm
  const px = { small: a4 ? 11 : 10, normal: a4 ? 13 : 12, large: a4 ? 15 : 14 }[L.fontSize] || 12
  const lh = { tight: 1.15, normal: 1.35, loose: 1.6 }[L.lineSpacing] || 1.35
  const fam = L.fontFamily === 'sans' ? 'Arial, Helvetica, sans-serif' : '"Courier New", Consolas, monospace'
  return `
  @page { size: ${a4 ? 'A4' : `${w}mm auto`}; margin: ${a4 ? '10mm' : '0'}; }
  html, body { margin: 0; padding: 0; background: #fff !important; }
  body { width: ${a4 ? 'auto' : `${w}mm`}; }
  .slip { box-sizing: border-box; width: ${a4 ? 'auto' : `${w}mm`}; padding: ${L.marginMm}mm; font-family: ${fam}; font-size: ${px}px; line-height: ${lh}; color: #000; }
  .slip * { box-sizing: border-box; color: #000 !important; ${a4 ? '' : 'max-width: 100% !important; box-shadow: none !important; text-shadow: none !important;'} }
  ${a4 ? '' : `
  .slip *:not(svg):not(svg *) { background: transparent !important; font-family: inherit !important; }
  .slip [class*=col-], .slip .row, .slip .container, .slip .container-fluid, .slip .box, .slip .card, .slip section { width: 100% !important; float: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; display: block; }
  .slip table { width: 100% !important; border-collapse: collapse !important; table-layout: auto !important; margin: 2px 0 !important; }
  .slip th, .slip td { padding: 1px 2px !important; font-size: ${px - 1}px !important; border: 0 !important; border-bottom: 1px dashed #000 !important; word-break: break-word; vertical-align: top; white-space: normal !important; }
  .slip th { font-weight: bold; }
  .slip td:last-child, .slip th:last-child { text-align: right; }
  .slip h1, .slip h2, .slip h3, .slip h4 { font-size: ${px + 2}px !important; margin: 3px 0 !important; text-align: center; }
  .slip p { margin: 2px 0 !important; }
  .slip img, .slip svg, .slip canvas { max-width: 100% !important; height: auto; }
  .slip hr { border: 0; border-top: 1px dashed #000; margin: 4px 0; }`}
  .slip .head { text-align: center; margin-bottom: 4px; }
  .slip .head .nm { font-weight: bold; font-size: ${px + 3}px; }
  .slip .head img { display: block; margin: 0 auto 3px; width: ${{ small: 30, medium: 50, large: 75 }[L.logoSize] || 50}%; }
  .slip .foot { text-align: center; margin-top: 6px; border-top: 1px dashed #000; padding-top: 4px; }
  .slip .total, .slip .grand, .slip tfoot td { ${L.boldTotals ? 'font-weight: bold !important;' : ''} }
  .slip .print-only { display: block !important; }
  .slip table.kv td:first-child { white-space: nowrap !important; padding-right: 6px !important; }
  .slip table td:last-child { white-space: nowrap !important; }
  .slip .stk { border-bottom: 1px dashed #000; padding: 2px 0; }
  .slip .stk .t { font-weight: bold; }
  .slip .stk .d { font-size: .92em; }
  .slip .stk .r { text-align: right; font-weight: bold; }
  .no-print, .mx-noprint, .noprint, button, .btn, input[type=button], input[type=submit], .dropdown-menu, nav { display: none !important; }`
}

/** Logo / name / address / header text at the top of a slip, and footer text at the bottom — per printer settings. */
export async function slipHead(s: PrintSetup): Promise<{ head: string; foot: string }> {
  const L = s.layout, b = await business()
  const parts: string[] = []
  if (L.showLogo && b.logo) parts.push(`<img src="${location.origin}/api/uploads/${encodeURIComponent(b.logo)}" alt="">`)
  if (L.showBusinessName && b.name) parts.push(`<div class="nm">${esc(b.name)}</div>`)
  if (L.showBusinessAddress) { if (b.address) parts.push(`<div>${esc(b.address)}</div>`); if (b.phone) parts.push(`<div>${esc(b.phone)}</div>`) }
  if (L.headerText) parts.push(`<div style="font-weight:bold">${esc(L.headerText)}</div>`)
  return { head: parts.length ? `<div class="head">${parts.join('')}</div>` : '', foot: L.footerText ? `<div class="foot">${esc(L.footerText)}</div>` : '' }
}

export async function slipPage(s: PrintSetup, title: string, body: string, opts: { head?: boolean; extraCss?: string } = {}): Promise<string> {
  const a4 = s.paperMm >= 200
  // A4 keeps the app's own styles; slips get only the thermal styles so nothing is wider than the paper
  const appStyles = a4 ? Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).map(n => n.outerHTML).join('\n') : ''
  const { head, foot } = opts.head === false ? { head: '', foot: '' } : await slipHead(s)
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>${appStyles}<style>${slipCss(s)}${opts.extraCss || ''}</style></head><body><div class="slip">${head}${body}${foot}</div></body></html>`
}

// ---------- sending ----------
const ESC_CUT = '\x1D\x56\x41\x03'
const ESC_DRAWER = '\x1B\x70\x00\x19\xFA'

// QZ Tray trusts the app when requests are signed by the server (see /api/qz/*). Not set up → unsigned, and QZ Tray
// asks "Allow?" before printing.
let qzSecured = false
function secureQz() {
  if (qzSecured) return
  qzSecured = true
  qz.security.setCertificatePromise((resolve: (c: string) => void) => {
    fetch('/api/qz/certificate', { cache: 'no-store' }).then(r => (r.ok ? r.text() : '')).then(resolve).catch(() => resolve(''))
  })
  qz.security.setSignatureAlgorithm('SHA512')
  qz.security.setSignaturePromise((toSign: string) => (resolve: (s: string) => void) => {
    fetch('/api/qz/sign', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ request: toSign }) })
      .then(r => (r.status === 200 ? r.text() : '')).then(resolve).catch(() => resolve(''))
  })
}

const QZ_CONNECT_MS = 4000 // never keep a receipt waiting on a slow network: after this, QZ Tray counts as not running

async function withQz<T>(fn: () => Promise<T>): Promise<T> {
  secureQz()
  if (!qz.websocket.isActive()) {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([
        qz.websocket.connect({ retries: 0, delay: 0 }),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('QZ Tray connection timed out')), QZ_CONNECT_MS) }),
      ])
    } finally { if (timer) clearTimeout(timer) }
  }
  return fn()
}

/** Raw ESC/POS bytes (receipts, kitchen tickets) to the printer through QZ Tray. */
export async function sendRaw(s: PrintSetup, base64: string, opts: { drawer?: boolean } = {}): Promise<boolean> {
  if (!s.name) return false // ESC/POS only to a printer you named; otherwise the receipt goes as a page
  try {
    return await withQz(async () => {
      const p = await findPrinter(s.name)
      const data: any[] = []
      if (opts.drawer && s.layout.openDrawer) data.push({ type: 'raw', format: 'command', flavor: 'plain', data: ESC_DRAWER })
      for (let i = 0; i < s.layout.copies; i++) data.push({ type: 'raw', format: 'base64', data: base64 })
      await qz.print(qz.configs.create(p), data)
      return true
    })
  } catch (err) { qzToast(err, s.name); return false }
}

/** Why QZ Tray could not print, in plain words. */
export function qzProblem(err: unknown, name: string): string {
  const msg = String((err as any)?.message || err || '')
  if (/connection|websocket|establish|unable to/i.test(msg)) return 'QZ Tray is not running on this computer. Start QZ Tray (it is in the Start menu) and print again.'
  if (/not found|undefined|null/i.test(msg)) return name ? `Printer "${name}" is not on this computer — type the exact name Windows shows in Settings → Printer.` : 'This computer has no default printer — add your printer in Settings → Printer.'
  return `Printing failed: ${msg || 'unknown error'}`
}
function qzToast(err: unknown, name: string) {
  toast.error(`${qzProblem(err, name)} Opening the print window instead.`)
}

/** The printer by name, or this computer's default printer when no name is set. */
async function findPrinter(name: string): Promise<string> {
  if (name) return qz.printers.find(name)
  const d = await qz.printers.getDefault()
  if (!d) throw new Error('not found')
  return d
}

/** Opens the print window sized to the paper (also the fallback when direct printing is not possible). */
export function printWindow(html: string, paperMm: number): boolean {
  const w = window.open('', '_blank', `width=${paperMm >= 200 ? 900 : Math.round(paperMm * 4.5 + 80)},height=700`)
  if (!w) { toast.error('Allow pop-ups for this site to print.'); return false }
  w.document.write(html.replace('</body>', `<script>window.onload=function(){setTimeout(function(){window.focus();window.print();setTimeout(function(){window.close()},500)},350)}<\/script></body>`))
  w.document.close()
  return true
}

/** Prints a finished HTML page through QZ Tray on the printer for this document kind (the print window only if QZ Tray can't). */
export async function printPage(s: PrintSetup, html: string): Promise<boolean> {
  try {
    await withQz(async () => {
      const p = await findPrinter(s.name)
      const a4 = s.paperMm >= 200
      const size = a4 ? { width: 210, height: 297 } : { width: s.paperMm }
      const cfg = qz.configs.create(p, { units: 'mm', size, margins: 0, scaleContent: true, copies: s.layout.copies, colorType: a4 ? 'color' : 'blackwhite' })
      await qz.print(cfg, [{ type: 'pixel', format: 'html', flavor: 'plain', data: html }])
      if (s.name && !a4 && s.layout.autoCut) await qz.print(qz.configs.create(p), [{ type: 'raw', format: 'command', flavor: 'plain', data: ESC_CUT }]).catch(() => {})
    })
    return true
  } catch (err) { qzToast(err, s.name) }
  return printWindow(html, s.paperMm)
}

/** Print some HTML as a document of this kind (adds the business header/footer from printer settings). */
export async function printHtml(kind: DocKind, title: string, body: string, opts: { head?: boolean; extraCss?: string } = {}): Promise<boolean> {
  const s = await printerFor(kind)
  return printPage(s, await slipPage(s, title, body, opts))
}

/** Print one part of the current page (by element id) as a document of this kind. */
export async function printElementAs(kind: DocKind, id: string, title = 'Print', opts: { head?: boolean } = {}): Promise<boolean> {
  const el = document.getElementById(id)
  if (!el) return false
  const clone = el.cloneNode(true) as HTMLElement
  // form fields print their values, not boxes
  const src = el.querySelectorAll('input, select, textarea'), dst = clone.querySelectorAll('input, select, textarea')
  dst.forEach((d, i) => {
    const o = src[i] as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    if (!o || (o as HTMLInputElement).type === 'checkbox' || (o as HTMLInputElement).type === 'radio' || (o as HTMLInputElement).type === 'hidden') { if ((o as HTMLInputElement)?.type === 'hidden') d.remove(); return }
    const val = o instanceof HTMLSelectElement ? (o.selectedOptions[0]?.textContent || '') : o.value
    const span = document.createElement('span'); span.textContent = val; d.replaceWith(span)
  })
  clone.querySelectorAll('.no-print, .mx-noprint, .noprint, button').forEach(n => n.remove())
  // canvases (charts, barcodes) → images
  const cs = el.querySelectorAll('canvas'), cd = clone.querySelectorAll('canvas')
  cd.forEach((c, i) => { try { const img = document.createElement('img'); img.src = (cs[i] as HTMLCanvasElement).toDataURL(); c.replaceWith(img) } catch { /* tainted canvas */ } })
  const s = await printerFor(kind)
  if (s.paperMm < 200) stackWideTables(clone)
  return printPage(s, await slipPage(s, title, clone.outerHTML, opts))
}

/**
 * Thermal paper is ~32–42 characters wide, so a table with many columns (invoice lines, reports) is printed as one
 * block per row: the name in bold, the other columns as "Header: value", and the last column (the amount) on the right.
 */
export function stackWideTables(root: HTMLElement) {
  root.querySelectorAll('table').forEach(t => {
    const headRow = t.tHead?.rows[0] || (t.rows[0] && Array.from(t.rows[0].cells).every(c => c.tagName === 'TH') ? t.rows[0] : null)
    const cols = headRow ? headRow.cells.length : Math.max(0, ...Array.from(t.rows).map(r => r.cells.length))
    if (cols < 5) { if (cols === 2) t.classList.add('kv'); return }
    const heads = headRow ? Array.from(headRow.cells).map(c => (c.textContent || '').trim()) : []
    const out = document.createElement('div')
    Array.from(t.rows).forEach(r => {
      if (r === headRow) return
      const cells = Array.from(r.cells)
      if (cells.length < 3) { // totals rows like "Subtotal | 1000"
        const d = document.createElement('div'); d.className = 'stk total'
        d.innerHTML = `<div style="display:flex;justify-content:space-between;gap:6px"><span>${cells.slice(0, -1).map(c => c.innerHTML).join(' ')}</span><span>${cells[cells.length - 1]?.innerHTML || ''}</span></div>`
        out.appendChild(d); return
      }
      const txt = cells.map(c => (c.textContent || '').trim())
      // the "name" column: the first cell that is not just a row number
      const ni = txt.findIndex((v, i) => i < cells.length - 1 && v && !/^#?\d+\.?$/.test(v))
      const name = ni >= 0 ? cells[ni].innerHTML : ''
      const last = cells.length - 1
      const isNo = (k: number) => k === 0 && (heads[0] === '#' || /^#?\d+\.?$/.test(txt[0])) // a row-number column
      const mid = cells.map((_, k) => ({ h: heads[k] || '', v: txt[k], k })).filter(x => x.k !== ni && x.k !== last && x.v && !isNo(x.k))
      const d = document.createElement('div'); d.className = 'stk'
      d.innerHTML = `${name ? `<div class="t">${name}</div>` : ''}<div class="d">${mid.map(x => (x.h ? `${x.h}: ` : '') + x.v).join(' · ')}</div><div class="r">${heads[last] && !/total|amount/i.test(heads[last]) ? heads[last] + ': ' : ''}${cells[last].innerHTML}</div>`
      out.appendChild(d)
    })
    t.replaceWith(out)
  })
}

/** Printers QZ Tray can see on this computer (empty if QZ Tray is not running). */
export async function qzPrinters(): Promise<{ ok: boolean; list: string[]; error?: string }> {
  try {
    const list = await withQz(async () => (await qz.printers.find()) as string[])
    return { ok: true, list: Array.isArray(list) ? list : [list].filter(Boolean) }
  } catch (err) { return { ok: false, list: [], error: qzProblem(err, '') } }
}

/** Test page for Settings → Printer. */
export async function testPrint(s: PrintSetup): Promise<boolean> {
  const body = `<div style="text-align:center;font-weight:bold">TEST PRINT</div><hr>
    <div>Printer: ${esc(s.name || "this computer's default printer")}</div><div>Paper: ${s.paperMm >= 200 ? 'A4' : s.paperMm + ' mm'}</div>
    <div>${new Date().toLocaleString()}</div><hr>
    <table><tr><th>Item</th><th>Qty</th><th>Amount</th></tr><tr><td>Sample item</td><td>2</td><td>500.00</td></tr><tr><td>Another item with a long name</td><td>1</td><td>1,250.00</td></tr>
    <tfoot><tr><td colspan="2">Total</td><td>1,750.00</td></tr></tfoot></table>`
  return printPage(s, await slipPage(s, 'Test print', body))
}

// ---------- barcode / QR labels ----------
export type LabelItem = { name: string; code: string; price?: string | number | null }

/** Label size for a label printer's settings. */
export function labelDims(L: PrintLayout): { w: number; h: number } {
  const m = /^(\d+)x(\d+)$/.exec(L.labelSize || '')
  if (m && L.labelSize !== 'custom') return { w: Number(m[1]), h: Number(m[2]) }
  return { w: L.labelWidthMm, h: L.labelHeightMm }
}

/** The barcode (CODE128) or QR code as an SVG string, sized by the label. */
export async function codeSvg(type: 'barcode' | 'qr', value: string): Promise<string> {
  if (type === 'qr') {
    const QR = (await import('qrcode')).default
    return QR.toString(value, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' })
  }
  const JsBarcode = (await import('jsbarcode')).default
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  try { JsBarcode(svg, value, { format: 'CODE128', width: 2, height: 60, displayValue: false, margin: 0 }) }
  catch { return '' }
  return svg.outerHTML
}

/** CSS for one label of this size (also used by the live previews). */
export function labelCss(L: PrintLayout, type: 'barcode' | 'qr'): string {
  const { w: W, h: H } = labelDims(L)
  const small = H < 20 || W < 30
  const fs = small ? 6 : H >= 40 ? 9 : 7.5
  const textRows = (L.labelShowName ? 1 : 0) + (L.labelShowCode ? 1 : 0) + (L.labelShowPrice ? 1 : 0)
  const codeH = Math.max(5, H - 2 - textRows * (fs * 0.42 + 0.6)) // mm left for the code
  return `
  @page { size: ${W}mm ${H}mm; margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  .lbl { box-sizing: border-box; width: ${W}mm; height: ${H}mm; padding: 1mm; overflow: hidden; display: flex; flex-direction: ${type === 'qr' && W >= H * 1.4 ? 'row' : 'column'}; align-items: center; justify-content: center; gap: 0.6mm; page-break-after: always; break-after: page; font: bold ${fs}pt Arial, Helvetica, sans-serif; color: #000; text-align: center; ${L.labelUpsideDown ? 'transform: rotate(180deg);' : ''} }
  .lbl:last-child { page-break-after: auto; break-after: auto; }
  .lbl .tx { display: flex; flex-direction: column; align-items: center; min-width: 0; max-width: 100%; }
  .lbl .nm { max-width: ${W - 2}mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 1.1; }
  .lbl .cd { display: flex; align-items: center; justify-content: center; min-height: 0; }
  .lbl .cd svg { display: block; width: ${type === 'qr' ? `${Math.min(codeH, W - 2)}mm` : `${W - 2}mm`}; height: ${type === 'qr' ? `${Math.min(codeH, W - 2)}mm` : `${codeH}mm`}; }
  .lbl .cc { font-weight: normal; letter-spacing: .3px; line-height: 1.1; }
  .lbl .pr { line-height: 1.1; font-size: ${fs + 1}pt; }`
}

/** One label as HTML (name, code, code text, price — whatever is switched on). */
export function labelHtml(L: PrintLayout, item: LabelItem, svg: string): string {
  const price = item.price != null && item.price !== '' && Number(item.price) > 0 ? `Rs ${Number(item.price).toLocaleString()}` : ''
  const text = [
    L.labelShowName ? `<div class="nm">${esc(item.name)}</div>` : '',
    L.labelShowCode ? `<div class="cc">${esc(item.code)}</div>` : '',
    L.labelShowPrice && price ? `<div class="pr">${esc(price)}</div>` : '',
  ]
  return `<div class="lbl"><div class="cd">${svg}</div><div class="tx">${text.join('')}</div></div>`
}

/** A whole page of labels (for the preview iframe or for printing). */
export function labelDoc(L: PrintLayout, type: 'barcode' | 'qr', one: string, count = 1): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Labels</title><style>${labelCss(L, type)}</style></head><body>${Array.from({ length: count }, () => one).join('')}</body></html>`
}

/**
 * Barcode / QR labels → the label printer from Settings → Printer, through QZ Tray, one code per label.
 * No print window: if there is no label printer or QZ Tray is not running, it says so and prints nothing.
 */
export async function printLabels(type: 'barcode' | 'qr', item: LabelItem, count: number): Promise<{ ok: boolean; error?: string }> {
  const s = await labelPrinter(type)
  if (!s) return { ok: false, error: 'No label printer yet. Add one in Settings → Printer (Applies To: Barcode Labels / QR Code Labels).' }
  return printLabelsWith(s, type, item, count)
}

/** Same, on a given label printer (Settings → Printer uses it for "Test print" before saving). */
export async function printLabelsWith(s: PrintSetup, type: 'barcode' | 'qr', item: LabelItem, count: number): Promise<{ ok: boolean; error?: string }> {
  if (!s.name) return { ok: false, error: 'Type the label printer name exactly as Windows shows it (e.g. IT-505U).' }
  const n = Math.min(1000, Math.max(1, Math.floor(count) || 1))
  const svg = await codeSvg(type, item.code)
  if (!svg) return { ok: false, error: `"${item.code}" can't be made into a barcode.` }
  const { w, h } = labelDims(s.layout)
  const html = labelDoc(s.layout, type, labelHtml(s.layout, item, svg), n)
  try {
    await withQz(async () => {
      const p = await qz.printers.find(s.name)
      const cfg = qz.configs.create(p, { units: 'mm', size: { width: w, height: h }, margins: 0, scaleContent: true, colorType: 'blackwhite', interpolation: 'nearest-neighbor', copies: 1 })
      await qz.print(cfg, [{ type: 'pixel', format: 'html', flavor: 'plain', data: html }])
    })
    return { ok: true }
  } catch (err) { return { ok: false, error: qzProblem(err, s.name) } }
}
