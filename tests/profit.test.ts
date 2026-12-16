import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('dashboard profit no longer subtracts the discount twice', () => {
  const src = readFileSync('src/components/dashboard/actions/getProfit.ts', 'utf8')
  assert.ok(!/- Number\(row\.discount/.test(src))
  assert.ok(/buying_price \* d\.product_quantity/.test(src))
})
