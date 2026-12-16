import { test } from 'node:test'
import assert from 'node:assert/strict'
import { refundValue, saleStatus, netTotal } from '../src/lib/refunds'

test('refund is valued at what the customer actually paid', () => {
  // 2600 item sold for 100 → refund 100
  assert.equal(refundValue({ sub_total: 2600, grand_total: 100 }, [{ qty: 1, unit_price: 2600 }]), 100)
  // 10000 sale, 10% discount, returning half → 4500
  assert.equal(refundValue({ sub_total: 10000, grand_total: 9000 }, [{ qty: 1, unit_price: 5000 }]), 4500)
  // no discount
  assert.equal(refundValue({ sub_total: 10000, grand_total: 10000 }, [{ qty: 1, unit_price: 5000 }]), 5000)
})

test('refund never exceeds what is left on the sale', () => {
  assert.equal(refundValue({ sub_total: 1000, grand_total: 1000, refunded_total: 900 }, [{ qty: 1, unit_price: 500 }]), 100)
  assert.equal(refundValue({ sub_total: 1000, grand_total: 1000, refunded_total: 1000 }, [{ qty: 1, unit_price: 500 }]), 0)
})

test('sale status reflects refunds', () => {
  assert.equal(saleStatus({ order_status: 2, grand_total: 10000, refunded_total: 0 }).label, 'Completed')
  assert.equal(saleStatus({ order_status: 2, grand_total: 10000, refunded_total: 5000 }).label, 'Partially Refunded')
  assert.equal(saleStatus({ order_status: 3, grand_total: 10000, refunded_total: 10000 }).label, 'Refunded')
  assert.equal(saleStatus({ order_status: 4, grand_total: 10000, refunded_total: 0 }).label, 'Exchanged')
  assert.equal(netTotal({ grand_total: 10000, refunded_total: 5000 }), 5000)
})
