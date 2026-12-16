import { test } from 'node:test'
import assert from 'node:assert/strict'
import { showQty, showCost, averageCost, asBase } from '../src/lib/restaurant/kitchenUnits'
import { parsePayAccounts, cleanPayAccount, payMessage } from '../src/lib/payAccounts'

test('ingredients are kept in grams but shown in kg', () => {
  assert.equal(showQty(9800, 'g'), '9.8 kg')
  assert.equal(showQty(850, 'g'), '850 g')
  assert.equal(showQty(2500, 'ml'), '2.5 litre')
  assert.equal(showQty(36, 'pcs'), '36 pcs')
  assert.deepEqual(showCost(0.12, 'g'), { amount: 120, per: 'kg' })
  assert.equal(asBase('kg'), 'g'); assert.equal(asBase('pcs'), 'pcs')
})

test('buying updates the average cost', () => {
  assert.equal(averageCost(0, 0, 10000, 1200), 0.12)            // 10 kg for 1200 → 120/kg
  assert.equal(averageCost(10000, 0.12, 10000, 1400), 0.13)     // then 10 kg for 1400 → 130/kg average
  assert.equal(averageCost(-500, 0.1, 1000, 150), 0.15)         // negative stock is ignored
})

test('payment accounts are cleaned and shared', () => {
  assert.equal(cleanPayAccount({ kind: 'easypaisa', title: 'Ali Khan', number: '0300-1234567' })?.number, '0300-1234567')
  assert.equal(cleanPayAccount({ kind: 'paypal', title: 'x', number: '123456' }), null)
  assert.equal(cleanPayAccount({ kind: 'bank', title: '<b>', number: '12' }), null)
  assert.deepEqual(parsePayAccounts('not json'), [])
  const m = payMessage([{ kind: 'jazzcash', title: 'Burger Hub', number: '03211234567', bank: '' }], 'Burger Hub', 1450, 12)
  assert.match(m, /Rs 1,450 for order #12/); assert.match(m, /JazzCash: 03211234567 — Burger Hub/)
})
