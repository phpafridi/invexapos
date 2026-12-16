import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generateApiKey, hashApiKey, extractApiKey } from '../src/lib/publicApi/keys'
import { RateLimiter } from '../src/lib/publicApi/rateLimit'
import { parseTailorQuery, phoneCandidates, toPublicOrder } from '../src/lib/publicApi/tailor'

const sp = (q: string) => new URLSearchParams(q)
const err = (q: string) => { const r: any = parseTailorQuery(sp(q)); return r.error ? r : null }

test('API keys: random, prefixed, only the hash is derivable, and extraction is strict', () => {
  const a = generateApiKey(), b = generateApiKey()
  assert.notEqual(a.plain, b.plain)
  assert.match(a.plain, /^ivx_live_[a-f0-9]{48}$/)
  assert.equal(a.hash, hashApiKey(a.plain)); assert.equal(a.hash.length, 64); assert.ok(!a.hash.includes(a.plain))
  assert.ok(a.plain.startsWith(a.prefix))
  assert.equal(extractApiKey(new Headers({ authorization: `Bearer ${a.plain}` })), a.plain)
  assert.equal(extractApiKey(new Headers({ 'x-api-key': a.plain })), a.plain)
  assert.equal(extractApiKey(new Headers({ authorization: 'Bearer nope' })), null)
  assert.equal(extractApiKey(new Headers({ authorization: `Basic ${a.plain}` })), null)
  assert.equal(extractApiKey(new Headers()), null)
  assert.equal(extractApiKey(new Headers({ authorization: `Bearer ${a.plain}x` })), null)
})

test('rate limiter: allows up to the limit, then blocks, then recovers', () => {
  const r = new RateLimiter(3, 1000)
  assert.deepEqual([1, 2, 3].map((i) => r.check('k', i).allowed), [true, true, true])
  const blocked = r.check('k', 10)
  assert.equal(blocked.allowed, false); assert.ok(blocked.retryAfterSec >= 1)
  assert.equal(r.check('other', 10).allowed, true)       // keys are independent
  assert.equal(r.check('k', 1500).allowed, true)          // window slid past the old hits
})

test('query validation', () => {
  assert.ok(err(''))                                       // nothing to search by
  assert.equal(err('email=bad')?.field, 'email')
  assert.equal(err('phone=123')?.field, 'phone')
  assert.equal(err('order_number=a')?.field, 'order_number')
  assert.equal(err('email=a@b.co&status=bogus')?.field, 'status')
  assert.equal(err('email=a@b.co&limit=0')?.field, 'limit')
  assert.equal(err('email=a@b.co&limit=51')?.field, 'limit')
  assert.equal(err('email=a@b.co&limit=2.5')?.field, 'limit')
  assert.equal(err('email=a@b.co&cursor=abc')?.field, 'cursor')
  assert.equal(err("order_number=A'; DROP TABLE x;--")?.field, 'order_number')
  const ok: any = parseTailorQuery(sp('email=%20User@Example.COM&limit=5&cursor=9&status=ready'))
  assert.deepEqual(ok.query, { email: 'user@example.com', phone: undefined, orderNumber: undefined, status: 'ready', limit: 5, cursor: 9 })
  assert.equal((parseTailorQuery(sp('phone=0300-1234567')) as any).query.limit, 20)
})

test('phone numbers match however they were typed or stored', () => {
  const c = phoneCandidates('+92 300 1234567')
  for (const stored of ['03001234567', '923001234567', '+923001234567', '0300-1234567', '3001234567']) assert.ok(c.includes(stored), stored)
  assert.deepEqual(phoneCandidates('12345'), [])
  assert.deepEqual(phoneCandidates('abc'), [])
  assert.deepEqual(phoneCandidates('9'.repeat(20)), [])
})

test('public order exposes only safe fields and computes the balance', () => {
  const o = toPublicOrder({
    order_number: 'X-1-TLR-0001', garment_type: 'Kurta', quantity: 2, status: 'ready', order_date: new Date('2026-10-01T10:00:00Z'),
    promised_date: new Date('2026-10-10T00:00:00Z'), ready_date: null, delivered_date: null, price: '6000.00', advance_paid: 2000,
    delivery_method: 'pickup', tracking_note: null, shop: { shop_name: 'Acme' },
    // extra internals that must never leak, even if a caller passes the whole DB row:
    ...({ taken_by: 'Ali', notes: 'private', delivery_address: 'house 5', delivery_phone: '0300', rider_name: 'Bob', tailor_order_id: 9, customer_id: 4 } as any),
  })
  assert.deepEqual(o.amount, { total: 6000, advance_paid: 2000, balance_due: 4000 })
  assert.equal(o.promised_date, '2026-10-10')
  const text = JSON.stringify(o)
  for (const secret of ['Ali', 'private', 'house 5', 'Bob', 'tailor_order_id', 'customer_id', '0300']) assert.ok(!text.includes(secret), secret)
  assert.equal(toPublicOrder({ ...(o as any), price: 100, advance_paid: 500, shop: { shop_name: 'a' }, order_date: new Date(), promised_date: null, ready_date: null, delivered_date: null, delivery_method: null, tracking_note: null, order_number: 'a', garment_type: 'a', quantity: 1, status: 'received' }).amount.balance_due, 0) // overpaid never negative
})

import { issueSignupToken, checkSignup } from '../src/lib/signupGuard'
test('signup guard: honeypot, token signature, timing, throwaway email', () => {
  const t0 = 1_800_000_000_000, tok = issueSignupToken(t0)
  assert.deepEqual(checkSignup({ token: tok, email: 'a@shop.pk' }, t0 + 5000), { ok: true })
  assert.equal((checkSignup({ token: tok, email: 'a@shop.pk', honeypot: 'http://spam' }, t0 + 5000) as any).reason, 'honeypot')
  assert.equal((checkSignup({ token: tok, email: 'a@shop.pk' }, t0 + 500) as any).reason, 'too_fast')
  assert.equal((checkSignup({ token: tok, email: 'a@shop.pk' }, t0 + 3 * 3600_000) as any).reason, 'expired')
  assert.equal((checkSignup({ token: `${t0 - 99999}.${tok.split('.')[1]}`, email: 'a@shop.pk' }, t0 + 5000) as any).reason, 'token') // forged timestamp
  assert.equal((checkSignup({ email: 'a@shop.pk' }, t0) as any).reason, 'token')
  assert.equal((checkSignup({ token: tok, email: 'x@Mailinator.com' }, t0 + 5000) as any).reason, 'disposable_email')
})

import { isTailorPath } from '../src/lib/modules'
test('tailor module paths are recognised (and nothing else is blocked)', () => {
  for (const p of ['/dashboard/tailor/new-order', '/dashboard/tailor', '/dashboard/tailor/orders/5', '/dashboard/settings/tailor-style-options', '/api/tailor-style-options/3']) assert.ok(isTailorPath(p), p)
  for (const p of ['/dashboard', '/dashboard/product/list', '/dashboard/tailorish', '/api/orders', '/account/billing', '/dashboard/customer/manage-customer']) assert.ok(!isTailorPath(p), p)
})

import { issueVerifyToken, checkVerifyToken } from '../src/lib/emailVerify'
test('email verification tokens: valid, forged, tampered tenant, expired', () => {
  const t0 = 1_800_000_000_000, tok = issueVerifyToken(42, t0)
  assert.deepEqual(checkVerifyToken(tok, t0 + 1000), { ok: true, tenantId: 42 })
  assert.equal((checkVerifyToken(tok.replace(/^42/, '43'), t0 + 1000) as any).reason, 'invalid')       // swap in another customer's id
  assert.equal((checkVerifyToken(tok.slice(0, -2) + '00', t0 + 1000) as any).reason, 'invalid')          // altered signature
  assert.equal((checkVerifyToken(tok, t0 + 49 * 3600_000) as any).reason, 'expired')
  for (const bad of ['', 'x', undefined, '1.2.3', `42.${t0}.${'a'.repeat(40)}`]) assert.equal((checkVerifyToken(bad as any, t0) as any).reason, 'invalid')
})
