import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { signRealtime, verifyRealtime, emitKey } from '../src/lib/realtime/token'

const S = 'test-secret-test-secret-test-secret'

test('pass: signed, checked, expires, cannot be altered', () => {
  const t = signRealtime({ u: 'user1', t: 7, s: [12, 13] }, S)
  const c = verifyRealtime(t, S)!
  assert.deepEqual([c.u, c.t, c.s], ['user1', 7, [12, 13]])
  assert.equal(verifyRealtime(t, 'another-secret-another-secret-xx'), null, 'wrong secret')
  const [body, sig] = t.split('.')
  const forged = Buffer.from(JSON.stringify({ u: 'user1', t: 7, s: [99], exp: 9e9 })).toString('base64url')
  assert.equal(verifyRealtime(`${forged}.${sig}`, S), null, 'shop list changed')
  assert.equal(verifyRealtime(`${body}.`, S), null)
  assert.equal(verifyRealtime('garbage', S), null)
  const old = signRealtime({ u: 'u', t: 1, s: [1] }, S, 600, Date.now() - 700_000)
  assert.equal(verifyRealtime(old, S), null, 'expired')
})

test('the service (realtime/server.js) uses the same keys as the app', () => {
  // same derivation as realtime/server.js
  const crypto = createRequire(import.meta.url)('crypto')
  assert.equal(emitKey(S), crypto.createHash('sha256').update('invexa-realtime-emit:' + S).digest('hex'))
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'realtime', 'server.js'), 'utf8')
  assert.match(src, /'invexa-realtime:' \+ SECRET/)
  assert.match(src, /'invexa-realtime-emit:' \+ SECRET/)
})
