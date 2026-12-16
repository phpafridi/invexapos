import { test } from 'node:test'
import assert from 'node:assert/strict'
import { jazzcashGateway, jazzcashHash } from '../src/lib/billing/gateways/jazzcash'
import { safepayGateway, safepaySign } from '../src/lib/billing/gateways/safepay'
import { easypaisaGateway, easypaisaEncrypt } from '../src/lib/billing/gateways/easypaisa'
import { manualGateway } from '../src/lib/billing/gateways/manual'
import { newReference } from '../src/lib/billing/pricing'

const input = (method: string, rawBody: string, headers: Record<string, string> = {}, query = '') => ({ method, headers: new Headers(headers), rawBody, query: new URLSearchParams(query) })

test('JazzCash: our own checkout form carries a valid hash; a genuine callback verifies; tampering is rejected', async () => {
  Object.assign(process.env, { JAZZCASH_MERCHANT_ID: 'MC1', JAZZCASH_PASSWORD: 'pw', JAZZCASH_INTEGRITY_SALT: 'salt123', JAZZCASH_ENV: 'sandbox' })
  const co: any = await jazzcashGateway.createCheckout({ reference: 'I1261103abcdef', amount: 3000, description: 'x', customer: { email: 'a@b.c' }, baseUrl: 'https://app.test' })
  assert.equal(co.kind, 'post_form'); assert.match(co.action, /sandbox\.jazzcash/)
  assert.equal(co.fields.pp_Amount, '300000'); assert.equal(co.fields.pp_TxnRefNo, 'I1261103abcdef'); assert.ok(co.fields.pp_TxnRefNo.length <= 20)
  assert.equal(co.fields.pp_ReturnURL, 'https://app.test/api/webhooks/jazzcash')
  assert.equal(co.fields.pp_SecureHash, jazzcashHash(co.fields, 'salt123'))

  const cb: Record<string, string> = { pp_TxnRefNo: 'I1261103abcdef', pp_Amount: '300000', pp_ResponseCode: '000', pp_RetreivalReferenceNo: 'RRN9' }
  cb.pp_SecureHash = jazzcashHash(cb, 'salt123')
  const body = new URLSearchParams(cb).toString()
  const ok = await jazzcashGateway.verifyCallback(input('POST', body, { 'content-type': 'application/x-www-form-urlencoded' }))
  assert.equal(ok?.paid, true); assert.equal(ok?.amount, 3000); assert.equal(ok?.reference, 'I1261103abcdef'); assert.equal(ok?.browserReturn, true)

  // tampered amount (hash no longer matches)
  assert.equal(await jazzcashGateway.verifyCallback(input('POST', body.replace('300000', '100'))), null)
  // forged hash / missing hash
  assert.equal(await jazzcashGateway.verifyCallback(input('POST', body.replace(/pp_SecureHash=\w+/, 'pp_SecureHash=ABC'))), null)
  assert.equal(await jazzcashGateway.verifyCallback(input('POST', 'pp_TxnRefNo=I1&pp_ResponseCode=000')), null)
  // genuine but declined
  const bad: Record<string, string> = { pp_TxnRefNo: 'I1', pp_Amount: '300000', pp_ResponseCode: '124' }
  bad.pp_SecureHash = jazzcashHash(bad, 'salt123')
  assert.equal((await jazzcashGateway.verifyCallback(input('POST', new URLSearchParams(bad).toString())))?.paid, false)
  // signed with the wrong salt
  const wrong: Record<string, string> = { ...cb }; delete (wrong as any).pp_SecureHash; wrong.pp_SecureHash = jazzcashHash(wrong, 'other-salt')
  assert.equal(await jazzcashGateway.verifyCallback(input('POST', new URLSearchParams(wrong).toString())), null)
})

test('Safepay: HMAC-SHA512 over the raw body is required', async () => {
  Object.assign(process.env, { SAFEPAY_PUBLIC_KEY: 'pk', SAFEPAY_WEBHOOK_SECRET: 'whsec' })
  const body = JSON.stringify({ type: 'payment:created', data: { notification: { state: 'PAID', amount: 3000, tracker: 'trk_1', metadata: { order_id: 'I1261103abcdef' } } } })
  const sig = safepaySign(body, 'whsec')
  const ok = await safepayGateway.verifyCallback(input('POST', body, { 'x-sfpy-signature': sig }))
  assert.equal(ok?.paid, true); assert.equal(ok?.reference, 'I1261103abcdef'); assert.equal(ok?.amount, 3000); assert.equal(ok?.txnId, 'trk_1')
  assert.equal(await safepayGateway.verifyCallback(input('POST', body.replace('3000', '1'), { 'x-sfpy-signature': sig })), null) // body altered
  assert.equal(await safepayGateway.verifyCallback(input('POST', body, { 'x-sfpy-signature': safepaySign(body, 'wrong') })), null)
  assert.equal(await safepayGateway.verifyCallback(input('POST', body)), null) // no signature at all
})

test('Easypaisa: only a server-to-server "PAID" answer counts; the callback itself is never trusted', async () => {
  Object.assign(process.env, { EASYPAISA_STORE_ID: '123', EASYPAISA_HASH_KEY: '1234567890123456', EASYPAISA_ACCOUNT_NUMBER: '999', EASYPAISA_USERNAME: 'u', EASYPAISA_PASSWORD: 'p' })
  const real = globalThis.fetch
  const reply = (obj: unknown, ok = true) => { globalThis.fetch = (async () => ({ ok, json: async () => obj })) as any }
  try {
    reply({ transactionStatus: 'PAID', transactionAmount: 3000, responseCode: '0000', transactionId: 'EP1' })
    const ok = await easypaisaGateway.verifyCallback(input('GET', '', {}, 'orderRefNum=I1261103abcdef&status=0000'))
    assert.equal(ok?.paid, true); assert.equal(ok?.amount, 3000); assert.equal(ok?.txnId, 'EP1')
    reply({ transactionStatus: 'PENDING', transactionAmount: 3000 })
    assert.equal((await easypaisaGateway.verifyCallback(input('GET', '', {}, 'orderRefNum=I1&status=0000')))?.paid, false) // attacker claims success, Easypaisa says no
    reply({}, false)
    assert.equal(await easypaisaGateway.verifyCallback(input('GET', '', {}, 'orderRefNum=I1')), null) // inquiry failed -> not verified
    globalThis.fetch = (async () => { throw new Error('network') }) as any
    assert.equal(await easypaisaGateway.verifyCallback(input('GET', '', {}, 'orderRefNum=I1')), null)
    assert.equal(await easypaisaGateway.verifyCallback(input('GET', '')), null) // no order reference
  } finally { globalThis.fetch = real }
  const co: any = await easypaisaGateway.createCheckout({ reference: 'I1261103abcdef', amount: 3000, description: 'x', customer: { email: 'a@b.c' }, baseUrl: 'https://app.test' })
  assert.equal(co.kind, 'redirect'); const u = new URL(co.url)
  assert.equal(u.searchParams.get('orderRefNum'), 'I1261103abcdef'); assert.equal(u.searchParams.get('amount'), '3000.0'); assert.ok(u.searchParams.get('merchantHashedReq'))
  assert.equal(easypaisaEncrypt('a=1', '1234567890123456'), easypaisaEncrypt('a=1', '1234567890123456')) // deterministic AES-128-ECB
})

test('manual gateway: shows instructions, never self-confirms', async () => {
  process.env.PAY_BANK_NAME = 'HBL'; process.env.PAY_EASYPAISA_NUMBER = '0300-1234567'
  const c: any = await manualGateway.createCheckout({ reference: 'I1', amount: 7000, description: 'x', customer: { email: 'a@b.c' }, baseUrl: 'https://app.test' })
  assert.equal(c.kind, 'manual'); assert.ok(c.accounts.some((a: any) => a.provider === 'HBL')); assert.ok(c.accounts.some((a: any) => a.kind === 'easypaisa' && a.account_number === '0300-1234567'))
  assert.ok(c.instructions.lines.some((l: string) => l.includes('7,000'))); assert.ok(c.instructions.lines.some((l: string) => l.includes('I1')))
  assert.equal(await manualGateway.verifyCallback(input('POST', '')), null)
})

test('payment references are short, alphanumeric and unique', () => {
  const refs = new Set(Array.from({ length: 500 }, () => newReference(12)))
  assert.equal(refs.size, 500)
  for (const r of refs) { assert.match(r, /^[A-Za-z0-9]+$/); assert.ok(r.length <= 20) }
})
