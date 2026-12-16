/**
 * FBR module.
 *  - pure tests (always run): payload building, FBR answer parsing, token encryption, retry timing
 *  - integration tests against a real DB + a fake FBR server:  TEST_FBR_DB=mysql://it:it@127.0.0.1:3306/fbr_test npm test
 */
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'

process.env.NEXTAUTH_SECRET = process.env.NEXTAUTH_SECRET || 'test-secret-test-secret-test-secret'

import { buildPostData, allocateDiscount, fbrDateTime, parseReply, paymentModeCode, INVOICE_TYPE } from '../src/lib/fbr/payload'
import { encryptSecret, decryptSecret, maskSecret } from '../src/lib/fbr/secret'
import { endpointFor, validEndpoint, postToFbr, FBR_ENDPOINTS, validateEndpointFor } from '../src/lib/fbr/client'
import { buildDiInvoice, parseDiReply, rateText, validNtnCnic, diSetupProblem, DI_ENDPOINTS } from '../src/lib/fbr/di'
import { retryDelayMs, MAX_ATTEMPTS, cleanName, cleanPhone } from '../src/lib/fbr/core'

const base = { posId: '123456', usin: 'SHOP-ORD-0001', invoiceType: INVOICE_TYPE.sale, dateTime: new Date('2026-11-05T09:03:11Z'), paymentMode: 1, defaultPctCode: '0000.0000' }

test('payload: totals add up to the sale, tax rate is derived, discount is shared across lines', () => {
  const p = buildPostData({ ...base, discountTotal: 30, lines: [
    { code: 'A', name: 'Kurta', qty: 2, unitPrice: 500, taxAmount: 180 },   // sale 1000
    { code: 'B', name: 'Cap', qty: 1, unitPrice: 200, taxAmount: 36 },      // sale 200
  ] })
  assert.equal(p.TotalSaleValue, 1200)
  assert.equal(p.Discount, 30)
  assert.equal(p.TotalTaxCharged, 216)
  assert.equal(p.TotalBillAmount, 1200 - 30 + 216)           // equals what the shop charged
  assert.equal(p.TotalQuantity, 3)
  assert.equal(p.Items[0].TaxRate, 18); assert.equal(p.Items[1].TaxRate, 18)
  assert.equal(p.Items.reduce((a, i) => a + i.TotalAmount, 0), p.TotalBillAmount)
  assert.equal(p.InvoiceNumber, ''); assert.equal(p.POSID, 123456); assert.equal(p.RefUSIN, null)
  assert.equal(p.Items[0].PCTCode, '0000.0000')
})

test('payload: discount allocation never loses or invents a paisa', () => {
  const parts = allocateDiscount([333.33, 333.33, 333.34], 100)
  assert.equal(Math.round(parts.reduce((a, b) => a + b, 0) * 100) / 100, 100)
  assert.deepEqual(allocateDiscount([100, 50], 0), [0, 0])
  assert.equal(allocateDiscount([100], 500)[0], 100)          // discount can never exceed the goods
})

test('payload: Pakistan time and rules for credit notes', () => {
  assert.equal(fbrDateTime(new Date('2026-11-05T09:03:11Z')), '2026-11-05 14:03:11')
  assert.equal(fbrDateTime(new Date('2026-11-05T19:30:00Z')), '2026-11-06 00:30:00')   // crosses midnight
  assert.throws(() => buildPostData({ ...base, invoiceType: INVOICE_TYPE.credit, discountTotal: 0, lines: [{ code: 'A', name: 'x', qty: 1, unitPrice: 10, taxAmount: 0 }] }), /original sale/)
  const c = buildPostData({ ...base, usin: 'RET-1-5', refUsin: 'SHOP-ORD-0001', invoiceType: INVOICE_TYPE.credit, discountTotal: 0, lines: [{ code: 'A', name: 'x', qty: 1, unitPrice: 100, taxAmount: 18 }] })
  assert.equal(c.RefUSIN, 'SHOP-ORD-0001'); assert.equal(c.Items[0].RefUSIN, 'SHOP-ORD-0001'); assert.equal(c.InvoiceType, 3)
  assert.throws(() => buildPostData({ ...base, discountTotal: 0, lines: [] }), /at least one/)
  assert.equal(paymentModeCode('cash'), 1); assert.equal(paymentModeCode('card'), 2); assert.equal(paymentModeCode('whatever'), 1)
})

test('FBR answers: only Code 100 with an invoice number is success; 5xx/429 are retried; refusals are not', () => {
  assert.deepEqual(parseReply(200, { InvoiceNumber: 'FBR-1', Code: '100', Response: 'Fiscal Invoice Number generated successfully' }).outcome, 'accepted')
  assert.equal(parseReply(200, { InvoiceNumber: 'FBR-1', Code: 100 }).outcome, 'accepted')            // numeric code too
  assert.equal(parseReply(200, { Code: '100' }).outcome, 'rejected')                                   // "success" with no number is not success
  assert.equal(parseReply(200, { Code: '104', Response: 'Invalid POSID' }).outcome, 'rejected')
  assert.equal(parseReply(503, null).outcome, 'retry'); assert.equal(parseReply(429, {}).outcome, 'retry')
  const r = parseReply(401, null); assert.equal(r.outcome, 'rejected')
})

test('token encryption: round trip, tamper-proof, masked', () => {
  const e = encryptSecret('super-secret-token-9876')
  assert.ok(!e.includes('super-secret'))
  assert.equal(decryptSecret(e), 'super-secret-token-9876')
  assert.equal(decryptSecret(e.slice(0, -2) + 'AA'), null)    // tampering is detected
  assert.equal(decryptSecret('garbage'), null); assert.equal(decryptSecret(null), null)
  assert.equal(maskSecret('super-secret-token-9876'), '••••••••9876'); assert.equal(maskSecret(null), '')
  assert.notEqual(encryptSecret('x'), encryptSecret('x'))      // fresh IV every time
})

test('addresses: defaults per environment, https only (plus localhost), override wins', () => {
  assert.equal(endpointFor('sandbox'), FBR_ENDPOINTS.sandbox) // IMS default when no protocol given; assert.equal(endpointFor('production'), FBR_ENDPOINTS.production)
  assert.equal(endpointFor('production', ' https://x.example/pd '), 'https://x.example/pd')
  assert.ok(validEndpoint('https://gw.fbr.gov.pk/x')); assert.ok(validEndpoint('http://localhost:8524/api')); assert.ok(validEndpoint('http://127.0.0.1:9/x'))
  assert.ok(!validEndpoint('http://evil.example/x')); assert.ok(!validEndpoint('ftp://x')); assert.ok(!validEndpoint('not a url'))
})

test('walk-in placeholders are not sent to FBR as a buyer', () => {
  assert.equal(cleanName('Walking Client'), ''); assert.equal(cleanName('walkin'), ''); assert.equal(cleanName('null'), ''); assert.equal(cleanName(' Bilal '), 'Bilal')
  assert.equal(cleanPhone('0'), ''); assert.equal(cleanPhone('00'), ''); assert.equal(cleanPhone('null'), ''); assert.equal(cleanPhone('0300-1234567'), '0300-1234567')
})


// ── Digital Invoicing (PRAL DI API spec v1.12) ──
const seller = { ntnCnic: '0786909', name: 'Company 8', province: 'Sindh', address: 'Karachi' }
const diBase = { date: new Date('2026-11-05T20:30:00Z'), seller, buyer: {}, saleType: 'Goods at standard rate (default)', defaultUom: 'Numbers, pieces, units', defaultHsCode: '0101.2100', discountTotal: 0 }

test('DI: body has exactly the spec fields and values for a walk-in sale', () => {
  const b: any = buildDiInvoice({ ...diBase, kind: 'sale', scenarioId: 'SN002', lines: [{ code: 'K', name: 'Kurta', qty: 1, unitPrice: 1000, taxAmount: 180 }] })
  assert.deepEqual(Object.keys(b).sort(), ['buyerAddress', 'buyerBusinessName', 'buyerNTNCNIC', 'buyerProvince', 'buyerRegistrationType', 'invoiceDate', 'invoiceRefNo', 'invoiceType', 'items', 'scenarioId', 'sellerAddress', 'sellerBusinessName', 'sellerNTNCNIC', 'sellerProvince'].sort())
  assert.equal(b.invoiceType, 'Sale Invoice'); assert.equal(b.invoiceDate, '2026-11-06')          // Pakistan date (01:30 next day)
  assert.equal(b.buyerRegistrationType, 'Unregistered'); assert.equal(b.buyerNTNCNIC, ''); assert.equal(b.buyerBusinessName, 'Walk-in Customer')
  assert.equal(b.buyerProvince, 'Sindh'); assert.equal(b.buyerAddress, 'Karachi'); assert.equal(b.invoiceRefNo, '')
  const it = b.items[0]
  assert.deepEqual(Object.keys(it).sort(), ['discount', 'extraTax', 'fedPayable', 'fixedNotifiedValueOrRetailPrice', 'furtherTax', 'hsCode', 'productDescription', 'quantity', 'rate', 'saleType', 'salesTaxApplicable', 'salesTaxWithheldAtSource', 'sroItemSerialNo', 'sroScheduleNo', 'totalValues', 'uoM', 'valueSalesExcludingST'].sort())
  assert.equal(it.rate, '18%'); assert.equal(it.valueSalesExcludingST, 1000); assert.equal(it.salesTaxApplicable, 180); assert.equal(it.totalValues, 1180)
  assert.equal(it.hsCode, '0101.2100'); assert.equal(it.uoM, 'Numbers, pieces, units'); assert.equal(it.saleType, 'Goods at standard rate (default)')
  const prod: any = buildDiInvoice({ ...diBase, kind: 'sale', scenarioId: null, lines: [{ code: 'K', name: 'K', qty: 1, unitPrice: 10, taxAmount: 0 }] })
  assert.ok(!('scenarioId' in prod))                                                                // "Required for Sandbox only"
  assert.equal(prod.items[0].rate, '0%')
})

test('DI: registered buyer, discount, debit note rules', () => {
  const b: any = buildDiInvoice({ ...diBase, kind: 'sale', buyer: { ntnCnic: '1000000000000', name: 'Buyer Co', registered: true }, discountTotal: 100, lines: [{ code: 'A', name: 'A', qty: 2, unitPrice: 500, taxAmount: 180 }] })
  assert.equal(b.buyerRegistrationType, 'Registered'); assert.equal(b.buyerNTNCNIC, '1000000000000')
  assert.equal(b.items[0].discount, 100); assert.equal(b.items[0].totalValues, 1080)
  assert.throws(() => buildDiInvoice({ ...diBase, kind: 'debit', lines: [{ code: 'A', name: 'A', qty: 1, unitPrice: 1, taxAmount: 0 }] }), /original FBR invoice/)
  const d: any = buildDiInvoice({ ...diBase, kind: 'debit', refInvoiceNo: '7000007DI1747119701593', lines: [{ code: 'A', name: 'A', qty: 1, unitPrice: 1, taxAmount: 0 }] })
  assert.equal(d.invoiceType, 'Debit Note'); assert.equal(d.invoiceRefNo, '7000007DI1747119701593')
  assert.equal(rateText(17.5), '17.5%'); assert.equal(rateText(18.0001), '18%')
  assert.ok(validNtnCnic('0786909')); assert.ok(validNtnCnic('35202-1234567-1')); assert.ok(!validNtnCnic('12345'))
  assert.match(String(diSetupProblem({ seller_ntn: '123' })), /NTN/); assert.equal(diSetupProblem({ seller_ntn: '0786909', seller_name: 'x', seller_province: 'Sindh', seller_address: 'y' }), null)
})

test('DI: answers parsed exactly like the spec samples 4.1.3 – 4.1.5', () => {
  const valid = { invoiceNumber: '7000007DI1747119701593', dated: '2025-05-13 12:01:41', validationResponse: { statusCode: '00', status: 'Valid', error: '', invoiceStatuses: [{ itemSNo: '1', statusCode: '00', status: 'Valid', invoiceNo: '7000007DI1747119701593-1', errorCode: '', error: '' }] } }
  const a = parseDiReply(200, valid); assert.equal(a.outcome, 'accepted'); assert.equal((a as any).invoiceNumber, '7000007DI1747119701593')
  const inv1 = { dated: '2025-05-13 13:09:05', validationResponse: { statusCode: '01', status: 'Invalid', errorCode: '0052', error: 'Provide proper HS Code with invoice no. null', invoiceStatuses: null } }
  const r1: any = parseDiReply(200, inv1); assert.equal(r1.outcome, 'rejected'); assert.equal(r1.code, '0052'); assert.match(r1.text, /HS Code/)
  // header says "00" but an item is invalid → NOT accepted
  const inv2 = { dated: '2025-05-13 13:10:00', validationResponse: { statusCode: '00', status: 'invalid', error: '', invoiceStatuses: [{ itemSNo: '1', statusCode: '01', status: 'Invalid', invoiceNo: null, errorCode: '0046', error: 'Provide rate.' }] } }
  const r2: any = parseDiReply(200, inv2); assert.equal(r2.outcome, 'rejected'); assert.equal(r2.code, '0046'); assert.match(r2.text, /item 1.*Provide rate/)
  assert.equal(parseDiReply(401, null).outcome, 'rejected'); assert.equal(parseDiReply(500, null).outcome, 'retry')
})

test('DI: addresses from the spec', () => {
  assert.equal(endpointFor('sandbox', null, 'di'), 'https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata_sb')
  assert.equal(endpointFor('production', null, 'di'), 'https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata')
  assert.equal(validateEndpointFor('sandbox'), DI_ENDPOINTS.validate.sandbox); assert.equal(validateEndpointFor('production'), 'https://gw.fbr.gov.pk/di_data/v1/di/validateinvoicedata')
})

test('retry timing backs off and gives up eventually', () => {
  assert.equal(retryDelayMs(1), 60_000); assert.equal(retryDelayMs(3), 900_000); assert.equal(retryDelayMs(50), 43_200_000)
  assert.ok(MAX_ATTEMPTS >= 10)
})

test('client: unreachable server and slow server are "retry", never a crash', async () => {
  const body: any = buildPostData({ ...base, discountTotal: 0, lines: [{ code: 'A', name: 'x', qty: 1, unitPrice: 10, taxAmount: 0 }] })
  const dead = await postToFbr({ url: 'http://127.0.0.1:1/x', token: 't', body, timeoutMs: 2000 })
  assert.equal(dead.outcome, 'retry')
  const slow = http.createServer(() => { /* never answers */ })
  await new Promise<void>((r) => slow.listen(0, '127.0.0.1', r))
  const t0 = Date.now()
  const r = await postToFbr({ url: `http://127.0.0.1:${(slow.address() as AddressInfo).port}/x`, token: 't', body, timeoutMs: 300 })
  assert.equal(r.outcome, 'retry'); assert.ok(Date.now() - t0 < 3000)
  slow.closeAllConnections(); slow.close()
})

// ───────────────────────── integration ─────────────────────────
const url = process.env.TEST_FBR_DB
const skip = !url
let db: any
let fake: http.Server
let fakeUrl = ''
type Hit = { auth: string | undefined; body: any }
let hits: Hit[] = []
let fakeMode: 'ok' | 'down' | 'reject' | 'di-ok' | 'di-reject' = 'ok'
let counter = 0

before(async () => {
  if (skip) return
  const { PrismaClient } = await import('@prisma/client')
  const { PrismaMariaDb } = await import('@prisma/adapter-mariadb')
  const u = new URL(url!)
  db = new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database: u.pathname.slice(1), connectionLimit: 1 }) } as any)
  await db.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS=0') // one connection, so this sticks; keeps the seed small
  fake = http.createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      hits.push({ auth: req.headers.authorization, body: JSON.parse(raw || '{}') })
      if (fakeMode === 'down') { res.statusCode = 503; return res.end('busy') }
      res.setHeader('content-type', 'application/json')
      if (fakeMode === 'di-ok') { const n = `7000007DI${1747119700000 + ++counter}`; return res.end(JSON.stringify({ invoiceNumber: n, dated: '2026-11-05 12:01:41', validationResponse: { statusCode: '00', status: 'Valid', error: '', invoiceStatuses: [{ itemSNo: '1', statusCode: '00', status: 'Valid', invoiceNo: n + '-1', errorCode: '', error: '' }] } })) }
      if (fakeMode === 'di-reject') return res.end(JSON.stringify({ dated: '2026-11-05 13:10:00', validationResponse: { statusCode: '00', status: 'invalid', error: '', invoiceStatuses: [{ itemSNo: '1', statusCode: '01', status: 'Invalid', invoiceNo: null, errorCode: '0046', error: 'Provide rate.' }] } }))
      if (fakeMode === 'reject') return res.end(JSON.stringify({ InvoiceNumber: '', Code: '104', Response: 'POSID is invalid' }))
      res.end(JSON.stringify({ InvoiceNumber: `FBR-${100000 + ++counter}`, Code: '100', Response: 'Fiscal Invoice Number generated successfully' }))
    })
  })
  await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r))
  fakeUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/FBR/v1/api/Live/PostData`
})
after(async () => { if (fake) { fake.closeAllConnections(); fake.close() } if (db) await db.$disconnect() })

async function seed(opts: { tenantFbr?: boolean; shopActive?: boolean; protocol?: 'di' | 'ims' } = {}) {
  for (const t of ['tbl_fbr_invoice', 'tbl_fbr_setting', 'tbl_return_item', 'tbl_return', 'tbl_order_details', 'tbl_order', 'tbl_shop', 'tbl_tenant']) await db.$executeRawUnsafe(`DELETE FROM ${t}`)
  const { encryptSecret } = await import('../src/lib/fbr/secret')
  await db.tbl_tenant.create({ data: { tenant_id: 1, tenant_code: 'acme', business_name: 'Acme', owner_email: 'o@acme.pk', fbr_enabled: opts.tenantFbr !== false } })
  await db.tbl_shop.create({ data: { shop_id: 10, shop_code: 'ACME01', shop_name: 'Acme Main', tenant_id: 1 } })
  await db.tbl_fbr_setting.create({ data: { shop_id: 10, active: opts.shopActive !== false, environment: 'sandbox', pos_id: '555001', token_enc: encryptSecret('tok-abc-123'), endpoint_url: fakeUrl, default_pct_code: '6109.1000', protocol: opts.protocol || 'ims', seller_ntn: '0786909', seller_name: 'Acme Traders', seller_province: 'Punjab', seller_address: 'Mall Road, Lahore' } })
  await db.tbl_order.create({ data: { order_id: 1, shop_id: 10, order_no: 1, order_number: 'ACME01-ORD-0001', customer_id: 1, customer_name: 'Bilal', customer_email: 'b@x.pk', customer_phone: '03001234567', customer_address: 'x', shipping_address: 'x', sub_total: 1200, discount: 0, discount_amount: 30, total_tax: 216, grand_total: 1386, payment_method: 'cash', payment_ref: 'r', order_status: 2, note: '', sales_person: 'Ali' } })
  await db.tbl_order_details.create({ data: { order_id: 1, product_id: 1, product_code: 'K-1', product_name: 'Kurta', product_quantity: 2, buying_price: 300, selling_price: 500, product_tax: 180, sub_total: 1180, price_option: 'default' } })
  await db.tbl_order_details.create({ data: { order_id: 1, product_id: 2, product_code: 'C-1', product_name: 'Cap', product_quantity: 1, buying_price: 100, selling_price: 200, product_tax: 36, sub_total: 236, price_option: 'default' } })
  hits = []; fakeMode = 'ok'
}
beforeEach(async () => { if (!skip) await seed() })

import * as core from '../src/lib/fbr/core'

test('a sale is queued, sent with the shop token, and the fiscal number is stored', { skip }, async () => {
  const r = await core.queueSaleWith(db, db, 1)
  assert.equal(r.queued, true); assert.equal(r.status, 'submitted'); assert.match(String(r.invoiceNumber), /^FBR-1000/)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].auth, 'Bearer tok-abc-123')
  assert.equal(hits[0].body.POSID, 555001); assert.equal(hits[0].body.USIN, 'ACME01-ORD-0001'); assert.equal(hits[0].body.TotalBillAmount, 1386)
  assert.equal(hits[0].body.Items[0].PCTCode, '6109.1000')
  const row = await db.tbl_fbr_invoice.findFirst()
  assert.equal(row.status, 'submitted'); assert.equal(row.response_code, '100'); assert.ok(row.submitted_at); assert.equal(row.fbr_invoice_number, r.invoiceNumber)
  assert.ok(!row.payload_json.includes('tok-abc-123'))          // the token is never stored with the invoice
})

test('queueing the same sale twice never sends a second invoice', { skip }, async () => {
  await core.queueSaleWith(db, db, 1)
  const again = await core.queueSaleWith(db, db, 1)
  assert.equal(hits.length, 1)
  assert.equal(await db.tbl_fbr_invoice.count(), 1)
  assert.equal(again.status, 'submitted')
})

test('customer without the module, or a shop that has not switched it on: nothing is queued', { skip }, async () => {
  await seed({ tenantFbr: false })
  assert.equal((await core.queueSaleWith(db, db, 1)).queued, false)
  await seed({ shopActive: false })
  assert.equal((await core.queueSaleWith(db, db, 1)).queued, false)
  assert.equal(await db.tbl_fbr_invoice.count(), 0); assert.equal(hits.length, 0)
})

test('FBR down: the sale stays queued, retries wait their turn, then go through', { skip }, async () => {
  fakeMode = 'down'
  const r = await core.queueSaleWith(db, db, 1)
  assert.equal(r.queued, true); assert.equal(r.status, 'pending')
  let row = await db.tbl_fbr_invoice.findFirst()
  assert.equal(row.status, 'pending'); assert.equal(row.attempts, 1); assert.ok(row.next_attempt_at > new Date()); assert.match(row.last_error, /503/)

  fakeMode = 'ok'
  assert.equal((await core.processDue(db)).tried, 0)                // not due yet → not sent
  assert.equal(hits.length, 1)
  await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: row.fbr_invoice_id }, data: { next_attempt_at: new Date(Date.now() - 1000) } })
  const sum = await core.processDue(db)
  assert.deepEqual([sum.tried, sum.submitted], [1, 1])
  row = await db.tbl_fbr_invoice.findFirst()
  assert.equal(row.status, 'submitted'); assert.equal(row.last_error, null); assert.ok(row.fbr_invoice_number)
  assert.equal((await core.processDue(db)).tried, 0)                // accepted invoices are never sent again
  assert.equal(hits.length, 2)
})

test('two workers at once send an invoice only once', { skip }, async () => {
  fakeMode = 'down'
  const { id } = await core.queueSaleWith(db, db, 1, { sendNow: false }) as any
  fakeMode = 'ok'
  hits = []
  const [a, b] = await Promise.all([core.submitInvoice(db, db, id), core.submitInvoice(db, db, id)])
  assert.equal(hits.length, 1)
  assert.equal([a, b].filter((x) => x.status === 'submitted').length >= 1, true)
})

test('refused by FBR: marked "needs attention" (no endless retries); a corrected retry works; accepted ones cannot be resent', { skip }, async () => {
  fakeMode = 'reject'
  const r = await core.queueSaleWith(db, db, 1)
  assert.equal(r.status, 'failed')
  let row = await db.tbl_fbr_invoice.findFirst()
  assert.equal(row.status, 'failed'); assert.equal(row.response_code, '104'); assert.match(row.last_error, /POSID is invalid/); assert.equal(row.next_attempt_at, null)
  assert.equal((await core.processDue(db)).tried, 0)                 // the job leaves failed ones alone

  await db.tbl_fbr_setting.update({ where: { shop_id: 10 }, data: { pos_id: '777002' } })   // the owner fixes the POS ID...
  fakeMode = 'ok'; hits = []
  const retry = await core.retryFailed(db, db, row.fbr_invoice_id)  // ...and presses "Try again"
  assert.equal(retry.status, 'submitted'); assert.equal(hits[0].body.POSID, 777002)         // rebuilt with the new setting
  const resend = await core.retryFailed(db, db, row.fbr_invoice_id)
  assert.equal(resend.status, 'submitted'); assert.equal(hits.length, 1)                     // no second post
})

test('a missing token keeps the invoice waiting instead of losing it', { skip }, async () => {
  fakeMode = 'down'
  const { id } = await core.queueSaleWith(db, db, 1, { sendNow: false }) as any
  await db.tbl_fbr_setting.update({ where: { shop_id: 10 }, data: { token_enc: null } })
  await db.tbl_fbr_invoice.update({ where: { fbr_invoice_id: id }, data: { next_attempt_at: null } })
  hits = []
  const r = await core.submitInvoice(db, db, id)
  assert.equal(r.status, 'pending'); assert.equal(hits.length, 0)
  assert.match((await db.tbl_fbr_invoice.findFirst()).last_error, /token/i)
})

test('return → credit note referencing the sale, with the tax rate the customer was charged', { skip }, async () => {
  await db.tbl_return.create({ data: { return_id: 5, shop_id: 10, return_no: 1, order_id: 1, return_type: 'payment', refund_method: 'cash', processed_by: 'Ali' } })
  await db.tbl_return_item.create({ data: { return_id: 5, product_id: 1, product_name: 'Kurta', product_code: 'K-1', qty: 1, unit_price: 500, sub_total: 500, item_type: 'returned' } })
  await core.queueSaleWith(db, db, 1); hits = []
  const r = await core.queueReturnWith(db, db, 5, 'return')
  assert.equal(r.queued, true); assert.equal(hits.length, 1)
  const b = hits[0].body
  assert.equal(b.InvoiceType, 3); assert.equal(b.RefUSIN, 'ACME01-ORD-0001'); assert.equal(b.USIN, 'RET-10-5')
  assert.equal(b.TotalSaleValue, 500); assert.equal(b.TotalTaxCharged, 90); assert.equal(b.TotalBillAmount, 590)   // 18% like the original sale
  assert.equal((await db.tbl_fbr_invoice.count({ where: { kind: 'return' } })), 1)
  await core.queueReturnWith(db, db, 5, 'return'); assert.equal(hits.length, 1)                                  // idempotent
})

test('DI: a sale goes out in the DI format and stores FBR\'s invoice number', { skip }, async () => {
  await seed({ protocol: 'di' }); fakeMode = 'di-ok'
  const r = await core.queueSaleWith(db, db, 1)
  assert.equal(r.status, 'submitted'); assert.match(String(r.invoiceNumber), /^7000007DI\d{13}$/)
  const b = hits[0].body
  assert.equal(hits[0].auth, 'Bearer tok-abc-123')
  assert.equal(b.invoiceType, 'Sale Invoice'); assert.equal(b.sellerNTNCNIC, '0786909'); assert.equal(b.sellerProvince, 'Punjab'); assert.equal(b.scenarioId, 'SN002')
  assert.equal(b.buyerBusinessName, 'Bilal'); assert.equal(b.items.length, 2); assert.equal(b.items[0].rate, '18%'); assert.equal(b.items[0].hsCode, '6109.1000')
  assert.equal(Math.round(b.items.reduce((a: number, i: any) => a + i.totalValues, 0) * 100) / 100, 1386)        // = what the customer paid
  assert.ok(!('POSID' in b))
})

test('DI: an item-level refusal is "needs attention" with FBR\'s error code', { skip }, async () => {
  await seed({ protocol: 'di' }); fakeMode = 'di-reject'
  const r = await core.queueSaleWith(db, db, 1)
  assert.equal(r.status, 'failed')
  const row = await db.tbl_fbr_invoice.findFirst()
  assert.equal(row.response_code, '0046'); assert.match(row.last_error, /Provide rate/)
})

test('DI: a return waits for the original sale, then goes as a debit note quoting its FBR number', { skip }, async () => {
  await seed({ protocol: 'di' })
  await db.tbl_return.create({ data: { return_id: 6, shop_id: 10, return_no: 2, order_id: 1, return_type: 'payment', refund_method: 'cash', processed_by: 'Ali' } })
  await db.tbl_return_item.create({ data: { return_id: 6, product_id: 1, product_name: 'Kurta', product_code: 'K-1', qty: 1, unit_price: 500, sub_total: 500, item_type: 'returned' } })
  fakeMode = 'down'
  await core.queueSaleWith(db, db, 1)                    // sale stuck: FBR down
  fakeMode = 'di-ok'; hits = []
  await core.queueReturnWith(db, db, 6, 'return')
  let ret = await db.tbl_fbr_invoice.findFirst({ where: { kind: 'return' } })
  assert.equal(ret.status, 'pending'); assert.match(ret.last_error, /original sale/); assert.equal(hits.length, 0)   // not sent without a reference
  await db.tbl_fbr_invoice.updateMany({ data: { next_attempt_at: new Date(Date.now() - 1000) } })
  const sum = await core.processDue(db)                  // sale goes first (lower id), then the return can quote it
  assert.equal(sum.submitted, 2)
  const sale = await db.tbl_fbr_invoice.findFirst({ where: { kind: 'sale' } })
  ret = await db.tbl_fbr_invoice.findFirst({ where: { kind: 'return' } })
  const sent = hits.find((h) => h.body.invoiceType === 'Debit Note')!.body
  assert.equal(sent.invoiceRefNo, sale.fbr_invoice_number); assert.equal(ret.status, 'submitted')
  assert.equal(sent.items[0].salesTaxApplicable, 90)
})

test('DI: switching a shop from IMS to DI re-encodes invoices still waiting', { skip }, async () => {
  await seed({ protocol: 'ims' }); fakeMode = 'down'
  const { id } = await core.queueSaleWith(db, db, 1, { sendNow: false }) as any
  await db.tbl_fbr_setting.update({ where: { shop_id: 10 }, data: { protocol: 'di' } })
  fakeMode = 'di-ok'; hits = []
  const r = await core.submitInvoice(db, db, id)
  assert.equal(r.status, 'submitted'); assert.equal(hits[0].body.invoiceType, 'Sale Invoice')
})

test('DI: incomplete seller profile keeps invoices waiting with a clear reason', { skip }, async () => {
  await seed({ protocol: 'di' })
  await db.tbl_fbr_setting.update({ where: { shop_id: 10 }, data: { seller_province: null } })
  assert.equal((await core.queueSaleWith(db, db, 1)).queued, false)
  const cfg = await core.loadShopFbr(db, db, 10); assert.match(String(cfg.reason), /province/)
})

test('DI: "check with FBR" uses the validate method only when the default address is in use', { skip }, async () => {
  await seed({ protocol: 'di' })
  const r = await core.validateSetup(db, db, 10)          // custom (fake) address in this test → refuses to guess the validate URL
  assert.equal(r.ok, false); assert.match(r.message, /custom FBR address/)
  await seed({ protocol: 'ims' })
  assert.match((await core.validateSetup(db, db, 10)).message, /no "validate only"/)
})

test('DI: "check with FBR" posts to the official validate address and reports FBR\'s verdict', { skip }, async () => {
  await seed({ protocol: 'di' })
  await db.tbl_fbr_setting.update({ where: { shop_id: 10 }, data: { endpoint_url: null } })
  const calls: string[] = []
  const fakeFetch: any = async (url: string, init: any) => {
    calls.push(url); const b = JSON.parse(init.body)
    const ok = b.items.every((i: any) => i.rate)
    return new Response(JSON.stringify({ dated: 'x', validationResponse: { statusCode: '00', status: ok ? 'Valid' : 'Invalid', errorCode: null, error: '', invoiceStatuses: [{ itemSNo: '1', statusCode: ok ? '00' : '01', status: 'Valid', errorCode: null, error: ok ? '' : 'Provide rate.' }] } }), { status: 200 })
  }
  const r = await core.validateSetup(db, db, 10, { fetchImpl: fakeFetch })
  assert.equal(calls[0], 'https://gw.fbr.gov.pk/di_data/v1/di/validateinvoicedata_sb')
  assert.equal(r.ok, true); assert.match(r.message, /valid/)
  assert.equal(await db.tbl_fbr_invoice.count(), 0)                         // nothing queued or recorded
})
