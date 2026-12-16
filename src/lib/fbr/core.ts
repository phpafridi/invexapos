import { decryptSecret } from './secret'
import { INVOICE_TYPE, buildPostData, paymentModeCode, type FbrLine } from './payload'
import { endpointFor, validateEndpointFor, postToFbr, validEndpoint, normalizeProtocol } from './client'
import { buildDiInvoice, diSetupProblem, parseDiReply, type DiSeller } from './di'

/**
 * Sale → FBR pipeline (pure logic: the database clients are passed in, so it is testable; service.ts binds the real ones).
 *
 *   sale saved  →  queue row (tbl_fbr_invoice, status 'pending')  →  try to send right away (short timeout)
 *                                                                  →  if FBR is unreachable, the cron job retries with back-off
 *
 * Guarantees:
 *  - the sale itself is NEVER blocked or failed by FBR trouble (all entry points swallow errors);
 *  - queueing is idempotent (unique source_key), so a double click cannot create two FBR invoices;
 *  - an invoice FBR already accepted is never sent again (status is claimed atomically before every send);
 *  - the token is only decrypted at the moment of sending.
 */

type Db = any // scoped client inside a request, rawPrisma inside the cron job

export const MAX_ATTEMPTS = 25
const CLAIM_LEASE_MS = 3 * 60_000
/** 1m, 5m, 15m, 1h, 3h, 6h, then every 12h. */
export function retryDelayMs(attempts: number): number {
  const steps = [60, 300, 900, 3600, 10800, 21600]
  const s = attempts <= 0 ? steps[0] : attempts <= steps.length ? steps[attempts - 1] : 43200
  return s * 1000
}

export type ShopFbr = {
  enabled: boolean; reason?: string; protocol: 'di' | 'ims' | 'pra'; posId: string; token: string | null; url: string; validateUrl: string | null
  defaultPct: string; environment: string; sellerNtn: string | null
  seller: DiSeller; scenarioId: string | null; saleType: string; defaultUom: string
}

/** Is FBR switched on for this shop's customer AND configured by the shop? */
export async function loadShopFbr(db: Db, raw: Db, shopId: number): Promise<ShopFbr> {
  const off = (reason: string): ShopFbr => ({ enabled: false, reason, protocol: 'di', posId: '', token: null, url: '', validateUrl: null, defaultPct: '0000.0000', environment: 'sandbox', sellerNtn: null, seller: { ntnCnic: '', name: '', province: '', address: '' }, scenarioId: null, saleType: '', defaultUom: '' })
  const shop = await raw.tbl_shop.findUnique({ where: { shop_id: shopId }, select: { tenant: { select: { fbr_enabled: true } } } })
  if (!shop?.tenant?.fbr_enabled) return off('FBR is not enabled for this account.')
  const s = await db.tbl_fbr_setting.findUnique({ where: { shop_id: shopId } })
  if (!s || !s.active) return off('FBR is not switched on for this shop.')
  const protocol = normalizeProtocol(s.protocol)
  const token = decryptSecret(s.token_enc)
  if (!token) return off('The FBR access token is missing.')
  if (protocol !== 'di' && !s.pos_id) return off('POS ID is missing.')
  if (protocol === 'di') { const p = diSetupProblem(s); if (p) return off(p) }
  const url = endpointFor(s.environment, s.endpoint_url, protocol)
  if (!validEndpoint(url)) return off('The FBR address in the settings is not valid.')
  return {
    enabled: true, protocol, posId: s.pos_id, token, url, validateUrl: protocol === 'di' && !s.endpoint_url ? validateEndpointFor(s.environment) : null,
    defaultPct: s.default_pct_code || '0000.0000', environment: s.environment, sellerNtn: s.seller_ntn,
    seller: { ntnCnic: s.seller_ntn || '', name: s.seller_name || '', province: s.seller_province || '', address: s.seller_address || '' },
    scenarioId: s.environment === 'sandbox' ? (s.scenario_id || 'SN002') : null, saleType: s.sale_type || 'Goods at standard rate (default)', defaultUom: s.default_uom || 'Numbers, pieces, units',
  }
}

/** Walk-in sales carry placeholder buyer data ("Walking Client", phone "0"/"00"); FBR should get nothing rather than a fake buyer. */
export const cleanName = (n: string | null | undefined) => (/^(walking client|walk-?in|null)?$/i.test((n || '').trim()) ? '' : String(n).trim())
export const cleanPhone = (p: string | null | undefined) => (/^[0\s-]*$/.test(p || '') || (p || '').trim().toLowerCase() === 'null' ? '' : String(p).trim())
const cleanAddr = (a: string | null | undefined) => (/^(null|nil|n\/a|-)?$/i.test((a || '').trim()) ? '' : String(a).trim())

const orderUsin = (o: { order_number: string | null; shop_id: number; order_id: number }) => o.order_number || `ORD-${o.shop_id}-${o.order_id}`

/** Protocol-neutral description of one FBR document; encode() turns it into the IMS or DI body. */
type Doc = {
  kind: 'sale' | 'return'; usin: string; refUsin: string | null; refFbrNumber: string | null; date: Date
  buyerName: string; buyerPhone: string; buyerAddress: string; paymentMode: number; discountTotal: number; lines: FbrLine[]
}

export function isDiBody(body: any): boolean { return body && typeof body.invoiceType === 'string' }

function encode(cfg: ShopFbr, d: Doc): any {
  if (cfg.protocol === 'di') {
    return buildDiInvoice({
      kind: d.kind === 'sale' ? 'sale' : 'debit', date: d.date, seller: cfg.seller,
      buyer: { name: d.buyerName, address: d.buyerAddress }, refInvoiceNo: d.kind === 'return' ? (d.refFbrNumber || '') : null,
      scenarioId: cfg.scenarioId, saleType: cfg.saleType, defaultUom: cfg.defaultUom, defaultHsCode: cfg.defaultPct,
      discountTotal: d.discountTotal, lines: d.lines, allowMissingRef: true,
    })
  }
  return buildPostData({ posId: cfg.posId, usin: d.usin, refUsin: d.refUsin, invoiceType: d.kind === 'sale' ? INVOICE_TYPE.sale : INVOICE_TYPE.credit, dateTime: d.date, buyerName: d.buyerName, buyerPhone: d.buyerPhone, paymentMode: d.paymentMode, discountTotal: d.discountTotal, defaultPctCode: cfg.defaultPct, lines: d.lines })
}

/** The FBR number of the original sale (DI debit notes must quote it). */
async function originalFbrNumber(db: Db, orderId: number): Promise<string | null> {
  const r = await db.tbl_fbr_invoice.findUnique({ where: { source_key: `sale:${orderId}` }, select: { status: true, fbr_invoice_number: true } })
  return r?.status === 'submitted' ? r.fbr_invoice_number : null
}

async function buildSale(db: Db, orderId: number, cfg: ShopFbr): Promise<{ shopId: number; usin: string; body: any }> {
  const o = await db.tbl_order.findUnique({ where: { order_id: orderId }, include: { details: true } })
  if (!o) throw new Error('Order not found')
  const usin = orderUsin(o)
  const body = encode(cfg, {
    kind: 'sale', usin, refUsin: null, refFbrNumber: null, date: o.order_date,
    buyerName: cleanName(o.customer_name), buyerPhone: cleanPhone(o.customer_phone), buyerAddress: cleanAddr(o.customer_address),
    paymentMode: paymentModeCode(o.payment_method), discountTotal: Number(o.discount_amount),
    lines: o.details.map((d: any) => ({ code: d.product_code, name: d.product_name, qty: Number(d.product_quantity), unitPrice: Number(d.selling_price), taxAmount: Number(d.product_tax) })),
  })
  return { shopId: o.shop_id, usin, body }
}

/** A credit note covers only the money actually refunded: list value − (sale-discount share + any deduction). */
function refundDiscount(lines: { qty: number; unitPrice: number; taxAmount?: number }[], refunded: number): number {
  // the refund was valued off the sale's grand total, so it includes tax
  const list = lines.reduce((t, l) => t + l.qty * l.unitPrice + (l.taxAmount || 0), 0)
  if (!(refunded > 0)) return 0 // older refunds saved before the refund amount was recorded
  return Math.max(0, Math.round((list - refunded) * 100) / 100)
}

async function buildReturn(db: Db, returnId: number, cfg: ShopFbr, kind: 'return' | 'exchange'): Promise<{ shopId: number; usin: string; refUsin: string | null; body: any }> {
  const r = await db.tbl_return.findUnique({ where: { return_id: returnId }, include: { items: true, order: { include: { details: true } } } })
  if (!r) throw new Error('Return not found')
  const refUsin = orderUsin(r.order)
  const buyer = { buyerName: cleanName(r.order.customer_name), buyerPhone: cleanPhone(r.order.customer_phone), buyerAddress: cleanAddr(r.order.customer_address) }
  if (kind === 'return') {
    const lines = r.items.filter((i: any) => i.item_type === 'returned').map((i: any) => {
      const od = r.order.details.find((d: any) => d.product_id === i.product_id)
      const odBase = od ? Number(od.product_quantity) * Number(od.selling_price) : 0
      const rate = od && odBase > 0 ? Number(od.product_tax) / odBase : 0 // same tax rate the customer was originally charged
      const qty = Number(i.qty), unit = Number(i.unit_price)
      return { code: i.product_code, name: i.product_name, qty, unitPrice: unit, taxAmount: qty * unit * rate }
    })
    const usin = `RET-${r.shop_id}-${r.return_id}`
    const body = encode(cfg, { kind: 'return', usin, refUsin, refFbrNumber: await originalFbrNumber(db, r.order_id), date: r.return_date, ...buyer, paymentMode: paymentModeCode(r.refund_method || 'cash'), discountTotal: refundDiscount(lines, Number(r.refund_amount)), lines })
    return { shopId: r.shop_id, usin, refUsin, body }
  }
  // exchange: the replacement goods are a fresh sale
  const exItems = r.items.filter((i: any) => i.item_type === 'exchange')
  const products = await db.tbl_product.findMany({ where: { product_id: { in: exItems.map((i: any) => i.product_id) } }, include: { tax: true } })
  const pm = new Map<number, any>(products.map((p: any) => [p.product_id, p]))
  const lines = exItems.map((i: any) => {
    const t = pm.get(i.product_id)?.tax
    const qty = Number(i.qty), unit = Number(i.unit_price)
    const rate = Number(t?.tax_rate ?? 0)
    const tax = !t ? 0 : t.tax_type === 1 ? (unit * qty * rate) / 100 : rate * qty
    return { code: i.product_code, name: i.product_name, qty, unitPrice: unit, taxAmount: tax }
  })
  const usin = `EXC-${r.shop_id}-${r.return_id}`
  const body = encode(cfg, { kind: 'sale', usin, refUsin: null, refFbrNumber: null, date: r.return_date, ...buyer, paymentMode: paymentModeCode(r.order.payment_method), discountTotal: Number(r.exchange_discount || 0), lines })
  return { shopId: r.shop_id, usin, refUsin: null, body }
}

async function rebuild(db: Db, row: any, cfg: ShopFbr): Promise<any> {
  return row.kind === 'sale' ? (await buildSale(db, row.order_id, cfg)).body : (await buildReturn(db, row.return_id, cfg, row.kind)).body
}

async function insertQueued(db: Db, row: { shop_id: number; source_key: string; kind: string; order_id?: number; return_id?: number; usin: string; ref_usin?: string | null; body: any }) {
  try {
    const created = await db.tbl_fbr_invoice.create({
      data: { shop_id: row.shop_id, source_key: row.source_key, kind: row.kind, order_id: row.order_id ?? null, return_id: row.return_id ?? null, usin: row.usin, ref_usin: row.ref_usin ?? null, status: 'pending', payload_json: JSON.stringify(row.body) },
    })
    return created.fbr_invoice_id as number
  } catch (e: any) {
    if (e?.code === 'P2002') { // already queued — idempotent
      const ex = await db.tbl_fbr_invoice.findUnique({ where: { source_key: row.source_key }, select: { fbr_invoice_id: true } })
      return ex?.fbr_invoice_id as number | undefined
    }
    throw e
  }
}

/** Entry points called right after a sale / return is saved. They never throw. */
export async function queueSaleWith(db: Db, raw: Db, orderId: number, opts: { sendNow?: boolean; fetchImpl?: typeof fetch } = {}): Promise<{ queued: boolean; id?: number; status?: string; invoiceNumber?: string | null }> {
  try {
    const o = await db.tbl_order.findUnique({ where: { order_id: orderId }, select: { shop_id: true } })
    if (!o) return { queued: false }
    const cfg = await loadShopFbr(db, raw, o.shop_id)
    if (!cfg.enabled) return { queued: false }
    const b = await buildSale(db, orderId, cfg)
    const id = await insertQueued(db, { shop_id: b.shopId, source_key: `sale:${orderId}`, kind: 'sale', order_id: orderId, usin: b.usin, body: b.body })
    if (!id) return { queued: false }
    if (opts.sendNow === false) return { queued: true, id, status: 'pending' }
    const r = await submitInvoice(db, raw, id, { timeoutMs: 8000, fetchImpl: opts.fetchImpl })
    return { queued: true, id, status: r.status, invoiceNumber: r.invoiceNumber }
  } catch (e) {
    console.error('FBR queueSale failed (sale itself is unaffected):', e)
    return { queued: false }
  }
}

export async function queueReturnWith(db: Db, raw: Db, returnId: number, kind: 'return' | 'exchange', opts: { fetchImpl?: typeof fetch } = {}): Promise<{ queued: boolean }> {
  try {
    const r = await db.tbl_return.findUnique({ where: { return_id: returnId }, select: { shop_id: true, order_id: true } })
    if (!r) return { queued: false }
    const cfg = await loadShopFbr(db, raw, r.shop_id)
    if (!cfg.enabled) return { queued: false }
    const queueOne = async (k: 'return' | 'exchange') => {
      const b = await buildReturn(db, returnId, cfg, k)
      const id = await insertQueued(db, { shop_id: b.shopId, source_key: `${k}:${returnId}`, kind: k, order_id: r.order_id, return_id: returnId, usin: b.usin, ref_usin: b.refUsin, body: b.body })
      if (id) await submitInvoice(db, raw, id, { timeoutMs: 8000, fetchImpl: opts.fetchImpl })
    }
    // A credit note for the returned goods; an exchange also issues a new sale for the replacement goods.
    await queueOne('return')
    if (kind === 'exchange') await queueOne('exchange')
    return { queued: true }
  } catch (e) {
    console.error('FBR queueReturn failed (return itself is unaffected):', e)
    return { queued: false }
  }
}

export type SubmitResult = { status: 'submitted' | 'pending' | 'failed' | 'skipped'; invoiceNumber?: string | null; message?: string }

/** Send one queued invoice. Safe to call concurrently: the row is claimed atomically first. */
export async function submitInvoice(db: Db, raw: Db, id: number, opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<SubmitResult> {
  const now = new Date()
  const claimed = await db.tbl_fbr_invoice.updateMany({
    where: { fbr_invoice_id: id, status: 'pending', OR: [{ next_attempt_at: null }, { next_attempt_at: { lte: now } }] },
    data: { next_attempt_at: new Date(now.getTime() + CLAIM_LEASE_MS), attempts: { increment: 1 } },
  })
  if (claimed.count === 0) {
    const cur = await db.tbl_fbr_invoice.findUnique({ where: { fbr_invoice_id: id }, select: { status: true, fbr_invoice_number: true } })
    return { status: (cur?.status as any) || 'skipped', invoiceNumber: cur?.fbr_invoice_number, message: 'Not due or already handled.' }
  }
  const row = await db.tbl_fbr_invoice.findUnique({ where: { fbr_invoice_id: id } })
  const cfg = await loadShopFbr(db, raw, row.shop_id)
  const giveUp = row.attempts >= MAX_ATTEMPTS

  if (!cfg.enabled) {
    const msg = cfg.reason || 'FBR is not set up.'
    await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: giveUp ? { status: 'failed', last_error: msg, next_attempt_at: null } : { last_error: msg, next_attempt_at: new Date(Date.now() + 3600_000) } })
    return { status: giveUp ? 'failed' : 'pending', message: msg }
  }

  let body = JSON.parse(row.payload_json)
  // The shop switched protocol (IMS <-> DI) after this was queued: rebuild it in the current format.
  if (isDiBody(body) !== (cfg.protocol === 'di')) {
    body = await rebuild(db, row, cfg)
    await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: { payload_json: JSON.stringify(body) } })
  }
  // DI debit note: needs the ORIGINAL sale's FBR number, which may not exist yet (that sale is still queued).
  if (cfg.protocol === 'di' && row.kind === 'return' && !body.invoiceRefNo) {
    const ref = row.order_id ? await originalFbrNumber(db, row.order_id) : null
    if (!ref) {
      const msg = 'Waiting for FBR to accept the original sale first (a return must quote its FBR invoice number).'
      await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: giveUp ? { status: 'failed', last_error: msg, next_attempt_at: null } : { last_error: msg, next_attempt_at: new Date(Date.now() + 15 * 60_000) } })
      return { status: giveUp ? 'failed' : 'pending', message: msg }
    }
    body.invoiceRefNo = ref
    await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: { payload_json: JSON.stringify(body) } })
  }

  const reply = await postToFbr({ url: cfg.url, token: cfg.token!, body, timeoutMs: opts.timeoutMs, fetchImpl: opts.fetchImpl, parse: cfg.protocol === 'di' ? parseDiReply : undefined })
  if (reply.outcome === 'accepted') {
    await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: { status: 'submitted', fbr_invoice_number: reply.invoiceNumber, response_code: reply.code, response_text: reply.text, last_error: null, next_attempt_at: null, submitted_at: new Date() } })
    return { status: 'submitted', invoiceNumber: reply.invoiceNumber }
  }
  if (reply.outcome === 'rejected') {
    await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: { status: 'failed', response_code: reply.code, response_text: reply.text, last_error: `FBR rejected this invoice: ${reply.text}`, next_attempt_at: null } })
    return { status: 'failed', message: reply.text }
  }
  await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: giveUp
    ? { status: 'failed', last_error: `${reply.error} (gave up after ${row.attempts} tries)`, next_attempt_at: null }
    : { last_error: reply.error, next_attempt_at: new Date(Date.now() + retryDelayMs(row.attempts)) } })
  return { status: giveUp ? 'failed' : 'pending', message: reply.error }
}

/** Cron: send everything that is due, across all customers. */
export async function processDue(raw: Db, limit = 100, opts: { fetchImpl?: typeof fetch } = {}) {
  const now = new Date()
  const due = await raw.tbl_fbr_invoice.findMany({
    where: { status: 'pending', OR: [{ next_attempt_at: null }, { next_attempt_at: { lte: now } }] },
    orderBy: { fbr_invoice_id: 'asc' }, take: limit, select: { fbr_invoice_id: true },
  })
  const out = { tried: due.length, submitted: 0, pending: 0, failed: 0 }
  for (const d of due) {
    try {
      const r = await submitInvoice(raw, raw, d.fbr_invoice_id, { fetchImpl: opts.fetchImpl })
      if (r.status === 'submitted') out.submitted++; else if (r.status === 'failed') out.failed++; else out.pending++
    } catch (e) { console.error('FBR cron item failed', d.fbr_invoice_id, e); out.pending++ }
  }
  return out
}

/**
 * Manual "try again" for a failed invoice. The data is rebuilt from the sale with the shop's CURRENT settings
 * (so a corrected PCT code or POS ID takes effect). Accepted invoices can never be re-sent.
 */
export async function retryFailed(db: Db, raw: Db, id: number, opts: { fetchImpl?: typeof fetch } = {}): Promise<SubmitResult> {
  const row = await db.tbl_fbr_invoice.findUnique({ where: { fbr_invoice_id: id } })
  if (!row) return { status: 'skipped', message: 'Invoice not found.' }
  if (row.status === 'submitted') return { status: 'submitted', invoiceNumber: row.fbr_invoice_number, message: 'Already accepted by FBR.' }
  const cfg = await loadShopFbr(db, raw, row.shop_id)
  if (!cfg.enabled) return { status: row.status, message: cfg.reason }
  const body = await rebuild(db, row, cfg)
  const reset = await db.tbl_fbr_invoice.updateMany({ where: { fbr_invoice_id: id, status: { in: ['failed', 'pending'] } }, data: { status: 'pending', attempts: 0, next_attempt_at: null, last_error: null, payload_json: JSON.stringify(body) } })
  if (!reset.count) return { status: 'skipped', message: 'Invoice changed state.' }
  return submitInvoice(db, raw, id, { timeoutMs: 15000, fetchImpl: opts.fetchImpl })
}


/**
 * "Check connection" from the settings screen. DI only: sends the shop's latest sale (or a 1-item sample) to FBR's
 * VALIDATE method — FBR checks it but records nothing, so it is safe to press at any time.
 */
export async function validateSetup(db: Db, raw: Db, shopId: number, opts: { fetchImpl?: typeof fetch } = {}): Promise<{ ok: boolean; message: string; sent?: any }> {
  const cfg = await loadShopFbr(db, raw, shopId)
  if (!cfg.enabled) return { ok: false, message: cfg.reason || 'FBR is not set up.' }
  if (cfg.protocol !== 'di') return { ok: false, message: 'The older FBR POS (IMS) system has no "validate only" method — make a test sale in the sandbox instead.' }
  if (!cfg.validateUrl) return { ok: false, message: 'A custom FBR address is set, so the validate address is unknown. Make a test sale in the sandbox instead.' }
  const last = await db.tbl_order.findFirst({ where: { shop_id: shopId, order_status: { in: [2, 4] } }, orderBy: { order_id: 'desc' }, select: { order_id: true } })
  const body = last
    ? (await buildSale(db, last.order_id, cfg)).body
    : encode(cfg, { kind: 'sale', usin: 'TEST', refUsin: null, refFbrNumber: null, date: new Date(), buyerName: '', buyerPhone: '', buyerAddress: '', paymentMode: 1, discountTotal: 0, lines: [{ code: 'TEST', name: 'Test item', qty: 1, unitPrice: 100, taxAmount: 18 }] })
  // validate answers carry no invoiceNumber, so "accepted" can't be used here — look at the status codes directly
  const reply = await postToFbr({ url: cfg.validateUrl, token: cfg.token!, body, timeoutMs: 15000, fetchImpl: opts.fetchImpl, parse: (st, b) => {
    const r = parseDiReply(st, b?.validationResponse && String(b.validationResponse.statusCode) === '00' && !(b.validationResponse.invoiceStatuses || []).some((x: any) => String(x?.statusCode) !== '00') ? { ...b, invoiceNumber: 'VALID' } : b)
    return r
  } })
  if (reply.outcome === 'accepted') return { ok: true, message: `FBR says the invoice data is valid (${last ? 'checked with your latest sale' : 'checked with a sample item'}). Nothing was recorded.`, sent: body }
  if (reply.outcome === 'rejected') return { ok: false, message: `FBR: ${reply.text}`, sent: body }
  return { ok: false, message: reply.error, sent: body }
}
