import { test } from 'node:test'
import assert from 'node:assert/strict'
import { passwordProblem } from '../src/lib/security/password'
import { totp, verifyTotp, base32Encode, base32Decode, newBackupCodes, useBackupCode } from '../src/lib/security/totp'

test('password rules', () => {
  const p = { minLength: 10 }
  assert.ok(passwordProblem('short1', p))
  assert.ok(passwordProblem('onlyletterslong', p))
  assert.ok(passwordProblem('password123', { minLength: 8 }))
  assert.ok(passwordProblem('ahmedshop2026', p, { email: 'ahmedshop@x.com' }))
  assert.equal(passwordProblem('Lahore2026shop', p), null)
})

test('TOTP matches the RFC 6238 test vector', () => {
  // RFC 6238 SHA1 secret "12345678901234567890", T=59s → 94287082 (8 digits) → last 6 = 287082
  const secret = base32Encode(Buffer.from('12345678901234567890'))
  assert.equal(totp(secret, 59_000), '287082')
  assert.equal(base32Decode(secret).toString(), '12345678901234567890')
  assert.ok(verifyTotp(secret, totp(secret, Date.now())))
  assert.ok(verifyTotp(secret, totp(secret, Date.now() - 30_000)))
  assert.ok(!verifyTotp(secret, '000000') || totp(secret) === '000000')
})

test('backup codes are single use', () => {
  const { codes, hashes } = newBackupCodes()
  const left = useBackupCode(JSON.stringify(hashes), codes[0].toLowerCase())
  assert.equal(left!.length, 7)
  assert.equal(useBackupCode(JSON.stringify(left), codes[0]), null)
})
