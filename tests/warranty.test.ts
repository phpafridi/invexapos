import { test } from 'node:test'
import assert from 'node:assert/strict'
import { warrantyEnd, warrantyLabel, warrantyStatus, clampPeriod, nextClaimNo, nextStatuses, normUnit, normType } from '../src/lib/warranty'
import { warrantyEnd as legacyEnd } from '../src/lib/businessTypes'

const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : null)

test('warranty end in days, months, years', () => {
  const sale = new Date('2026-01-31T10:00:00Z')
  assert.equal(d(warrantyEnd(sale, 7, 'days')), '2026-02-07')
  assert.equal(d(warrantyEnd(sale, 1, 'months')), '2026-02-28', 'end of month clamps')
  assert.equal(d(warrantyEnd(sale, 1, 'years')), '2027-01-31')
  assert.equal(d(warrantyEnd(new Date('2024-02-29T10:00:00Z'), 1, 'years')), '2025-02-28')
  assert.equal(warrantyEnd(sale, 0, 'months'), null)
  assert.equal(d(legacyEnd(sale, 6)), '2026-07-31', 'old callers (months) still work')
})

test('labels', () => {
  assert.equal(warrantyLabel('warranty', 1, 'years'), '1 year warranty')
  assert.equal(warrantyLabel('guarantee', 6, 'months'), '6 months guarantee')
  assert.equal(warrantyLabel('anything', 7, 'days'), '7 days warranty')
  assert.equal(warrantyLabel('guarantee', 1, 'days'), '1 day guarantee')
  assert.equal(warrantyLabel('warranty', 0, 'months'), '')
  assert.equal(normUnit('weeks'), 'months'); assert.equal(normType('x'), 'warranty')
})

test('period limits', () => {
  assert.equal(clampPeriod(500, 'months'), 120)
  assert.equal(clampPeriod(20, 'years'), 10)
  assert.equal(clampPeriod(400, 'days'), 400)
  assert.equal(clampPeriod(-3, 'days'), 0)
})

test('status on a Pakistan date', () => {
  const today = new Date('2026-11-08T05:00:00Z')
  assert.deepEqual(warrantyStatus('2026-11-08', today), { covered: true, daysLeft: 0 })
  assert.deepEqual(warrantyStatus('2026-11-18', today), { covered: true, daysLeft: 10 })
  assert.deepEqual(warrantyStatus('2026-11-07', today), { covered: false, daysLeft: -1 })
  assert.deepEqual(warrantyStatus(null, today), { covered: null, daysLeft: null })
  // 23:30 PKT on 7 Nov is still 7 Nov
  assert.deepEqual(warrantyStatus('2026-11-07', new Date('2026-11-07T18:30:00Z')), { covered: true, daysLeft: 0 })
})

test('claim numbers and status flow', () => {
  assert.equal(nextClaimNo(null), 'WC-0001')
  assert.equal(nextClaimNo('WC-0041'), 'WC-0042')
  assert.deepEqual(nextStatuses('received'), ['sent', 'ready', 'returned', 'rejected'])
  assert.deepEqual(nextStatuses('sent'), ['ready', 'rejected'])
  assert.deepEqual(nextStatuses('ready'), ['returned'])
  assert.deepEqual(nextStatuses('returned'), [])
})
