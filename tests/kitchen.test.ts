import { test } from 'node:test'
import assert from 'node:assert/strict'
import { kotStage, timerLevel, deliveryStage, changeDue, quickNotes, allDay, minutesSince } from '../src/lib/restaurant/kitchen'
import { tourFor } from '../src/components/tour/tours'

test('kitchen ticket stage', () => {
  assert.equal(kotStage({}), 'new')
  assert.equal(kotStage({ started_at: new Date() }), 'cooking')
  assert.equal(kotStage({ started_at: new Date(), ready_at: new Date() }), 'ready')
  assert.equal(kotStage({ ready_at: new Date(), served_at: new Date() }), 'served')
})

test('timer colour', () => {
  assert.equal(timerLevel(0, 10, 20), 'ok')
  assert.equal(timerLevel(9, 10, 20), 'ok')
  assert.equal(timerLevel(10, 10, 20), 'warn')
  assert.equal(timerLevel(20, 10, 20), 'late')
})

test('delivery stage', () => {
  assert.equal(deliveryStage({ delivery_status: 'preparing', kots: [] }), 'unsent')
  assert.equal(deliveryStage({ delivery_status: 'preparing', status: 'billed', kots: [] }), 'ready', 'paid with nothing to cook')
  assert.equal(deliveryStage({ delivery_status: 'preparing', kots: [{ ready_at: new Date() }, { ready_at: null }] }), 'kitchen')
  assert.equal(deliveryStage({ delivery_status: 'preparing', kots: [{ ready_at: new Date() }] }), 'ready')
  assert.equal(deliveryStage({ delivery_status: 'out', kots: [] }), 'out')
  assert.equal(deliveryStage({ delivery_status: 'delivered', kots: [] }), 'delivered')
  assert.equal(deliveryStage({ delivery_status: 'returned', kots: [{ ready_at: new Date() }] }), 'returned')
})

test('rider change and short', () => {
  assert.deepEqual(changeDue(1400, 2000), { change: 600, short: 0, collected: 1400 })
  assert.deepEqual(changeDue(1400, 1400), { change: 0, short: 0, collected: 1400 })
  assert.deepEqual(changeDue(1400, 1000), { change: 0, short: 400, collected: 1000 })
  assert.deepEqual(changeDue(0, 500), { change: 500, short: 0, collected: 0 })
  assert.deepEqual(quickNotes(1400), [1400, 1500, 2000, 5000])
  assert.deepEqual(quickNotes(1000), [1000, 1500, 2000, 5000])
  assert.deepEqual(quickNotes(250), [250, 500, 1000, 5000])
})

test('all-day counts skip void and done dishes', () => {
  assert.deepEqual(allDay([{ name: 'Naan', qty: 2 }, { name: 'Karahi', qty: 1 }, { name: 'Naan', qty: 4 }, { name: 'Naan', qty: 9, void: true }, { name: 'Karahi', qty: 1, done: true }]),
    [{ name: 'Naan', qty: 6 }, { name: 'Karahi', qty: 1 }])
  assert.equal(minutesSince('2026-01-01T10:00:00Z', '2026-01-01T10:12:59Z'), 12)
})

test('restaurant tours exist for the new screens; restaurant-only home tour', () => {
  const c = { restaurant: true, serials: false, demo: true }
  for (const p of ['/dashboard/restaurant/kitchen', '/dashboard/restaurant/delivery', '/dashboard/restaurant/rider']) assert.ok(tourFor(p, c), p)
  assert.equal(tourFor('/dashboard/restaurant/kitchen', { ...c, restaurant: false }), null)
  assert.match(tourFor('/dashboard', { ...c, food: true })!.steps[0].title, /restaurant/)
  assert.doesNotMatch(tourFor('/dashboard', c)!.steps[0].title, /restaurant/)
})
