import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SETTING_DEFS, setting, SERVER_ONLY_KEYS } from '../src/lib/platformSettings'
import { readFileSync } from 'node:fs'

test('every .env.example setting except server-only ones can be set in the portal', () => {
  const env = readFileSync('.env.example', 'utf8').match(/^#?\s*([A-Z_]{3,})=/gm)!.map(l => l.replace(/^#?\s*/, '').replace('=', ''))
  const keys = new Set(SETTING_DEFS.map(d => d.key))
  const skip = new Set<string>([...SERVER_ONLY_KEYS, 'PAY_BANK_IBAN', 'PAY_BANK_NAME', 'PAY_BANK_TITLE', 'PAY_EASYPAISA_NUMBER', 'PAY_JAZZCASH_NUMBER'])
  const missing = env.filter(k => !keys.has(k) && !skip.has(k))
  assert.deepEqual(missing, [])
})

test('falls back to .env when not set in the portal', () => {
  process.env.APP_NAME = 'FromEnv'
  assert.equal(setting('APP_NAME'), 'FromEnv')
})

test('login address validation', () => {
  const v = SETTING_DEFS.find(d => d.key === 'PLATFORM_LOGIN_SLUG')!.validate!
  assert.equal(v('boss-2026'), null)
  assert.ok(v('a b'))
  assert.ok(v('ab'))
})
