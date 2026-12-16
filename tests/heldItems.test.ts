import { test } from 'node:test'
import assert from 'node:assert/strict'
import { heldItems } from '../src/lib/heldItems'

const sale = [{ product_id: 1, product_name: 'Perfume', product_code: 'PF', product_quantity: 1, selling_price: 3000 }]

test('nothing returned: the sale lines as they are', () => {
  const h = heldItems(sale, [])
  assert.equal(h.length, 1); assert.equal(h[0].product_quantity, 1); assert.equal(h[0].selling_price, 3000); assert.equal(h[0].source, undefined)
})

test('after an exchange the replacement can be returned/exchanged again, valued at what it effectively cost', () => {
  const ex = { return_no: 11, return_type: 'exchange', exchange_discount: 2000, items: [
    { product_id: 1, product_name: 'Perfume', qty: 1, unit_price: 3000, item_type: 'returned' },
    { product_id: 2, product_name: 'Watch', qty: 1, unit_price: 5000, item_type: 'exchange' },
  ] }
  const h = heldItems(sale, [ex])
  assert.equal(h.length, 1)
  assert.equal(h[0].product_name, 'Watch'); assert.equal(h[0].product_quantity, 1)
  assert.equal(h[0].selling_price, 3000) // 5000 − 2000 discount
  assert.equal(h[0].source, 'from exchange RET-11')
})

test('second exchange, then a refund: nothing left', () => {
  const ex1 = { return_no: 11, return_type: 'exchange', exchange_discount: 2000, items: [
    { product_id: 1, product_name: 'Perfume', qty: 1, unit_price: 3000, item_type: 'returned' },
    { product_id: 2, product_name: 'Watch', qty: 1, unit_price: 5000, item_type: 'exchange' } ] }
  const ex2 = { return_no: 12, return_type: 'exchange', exchange_discount: 0, items: [
    { product_id: 2, product_name: 'Watch', qty: 1, unit_price: 3000, item_type: 'returned' },
    { product_id: 3, product_name: 'Bag', qty: 1, unit_price: 3000, item_type: 'exchange' } ] }
  let h = heldItems(sale, [ex1, ex2])
  assert.deepEqual(h.map(x => [x.product_name, x.product_quantity, x.selling_price]), [['Bag', 1, 3000]])
  const ref = { return_no: 13, return_type: 'payment', items: [{ product_id: 3, product_name: 'Bag', qty: 1, unit_price: 3000, item_type: 'returned' }] }
  h = heldItems(sale, [ex1, ex2, ref])
  assert.equal(h.length, 0)
})

test('partial quantities and the same product on the bill and from an exchange add up', () => {
  const lines = [{ product_id: 5, product_name: 'Socks', product_quantity: 3, selling_price: 100 }, { product_id: 6, product_name: 'Cap', product_quantity: 1, selling_price: 300 }]
  const ex = { return_no: 20, return_type: 'exchange', exchange_discount: 0, items: [
    { product_id: 6, product_name: 'Cap', qty: 1, unit_price: 300, item_type: 'returned' },
    { product_id: 5, product_name: 'Socks', qty: 3, unit_price: 100, item_type: 'exchange' } ] }
  const h = heldItems(lines, [ex])
  assert.deepEqual(h.map(x => [x.product_name, x.product_quantity, x.selling_price]), [['Socks', 6, 100]])
})
