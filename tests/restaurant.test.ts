import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dishCost, foodCost, ingredientUsage, ticketTotal, unsent, profitLoss } from '../src/lib/restaurant/maths'
import { endpointFor, normalizeProtocol, PRA_ENDPOINTS } from '../src/lib/fbr/client'

test('dish cost and food cost %', () => {
  const cost = dishCost([{ ingredient_id: 1, qty: 250, cost: 1.2 }, { ingredient_id: 2, qty: 2, cost: 15 }]) // 250g chicken @1.2/g + 2 naan @15
  assert.equal(cost, 330)
  assert.deepEqual(foodCost(1000, 330), { cost: 330, profit: 670, costPct: 33, marginPct: 67 })
})

test('ingredients used by sold dishes', () => {
  const rec = new Map([[10, [{ ingredient_id: 1, qty: 250 }, { ingredient_id: 2, qty: 2 }]], [11, [{ ingredient_id: 1, qty: 100 }]]])
  const use = ingredientUsage([{ product_id: 10, qty: 2 }, { product_id: 11, qty: 1 }, { product_id: 99, qty: 5 }], rec)
  assert.equal(use.get(1), 600); assert.equal(use.get(2), 4); assert.equal(use.size, 2)
})

test('ticket total skips voided items and adds delivery; unsent = not yet in a KOT', () => {
  const items = [{ product_id: 1, qty: 2, price: 500 }, { product_id: 2, qty: 1, price: 300, void: true }, { product_id: 3, qty: 1, price: 200, kot_id: 7 }]
  assert.equal(ticketTotal(items, 150), 1350)
  assert.equal(unsent(items).length, 1)
})

test('profit and loss', () => {
  assert.deepEqual(profitLoss({ sales: 100000, cogs: 35000, expenses: 40000 }), { gross: 65000, net: 25000, grossPct: 65, netPct: 25 })
})

test('PRA uses the PRAL e-IMS PostData endpoints', () => {
  assert.equal(normalizeProtocol('pra'), 'pra')
  assert.equal(normalizeProtocol('x'), 'di')
  assert.equal(endpointFor('sandbox', null, 'pra'), PRA_ENDPOINTS.sandbox)
  assert.equal(endpointFor('production', null, 'pra'), 'https://ims.pral.com.pk/ims/production/api/Live/PostData')
})
