import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUSINESS_TYPES, businessType, normalizeBusinessType, featuresFor, warrantyEnd } from '../src/lib/businessTypes'

test('nine business types, each with categories', () => {
  assert.equal(BUSINESS_TYPES.length, 9)
  for (const b of BUSINESS_TYPES) assert.ok(b.categories.length > 0, b.key)
  assert.equal(normalizeBusinessType('nonsense'), 'general')
  assert.equal(businessType('pharmacy').features.expiry, true)
})

test('features come from any shop of the account', () => {
  assert.deepEqual(featuresFor(['clothes', 'electronics']), { serials: true, expiry: false, sizes: true, restaurant: false, tailor: false, bakery: false })
  assert.equal(featuresFor(['restaurant']).restaurant, true)
  assert.equal(featuresFor(['clothes', 'bakery']).bakery, true)
  assert.equal(featuresFor(['bakery']).restaurant, false)
})

test('warranty end date', () => {
  assert.equal(warrantyEnd('2026-01-31T10:00:00', 1)!.getDate(), 28)          // 31 Jan + 1 month → 28 Feb
  assert.equal(warrantyEnd('2026-11-07T10:00:00', 12)!.getFullYear(), 2027)
  assert.equal(warrantyEnd('2026-11-07', 0), null)
})
