import { test } from 'node:test'
import assert from 'node:assert/strict'
import { salaryDue, isIngredientCategory, EXPENSE_CATEGORIES } from '../src/lib/money/shared'
import { slugBaseFromEmail } from '../src/lib/billing/slug'

test('salary still owed = salary + bonus − deduction − advance − paid', () => {
  assert.deepEqual(salaryDue({ salary: 30000, bonus: 2000, deduction: 1000, advance: 5000, paid: 0 }), { earned: 31000, due: 26000 })
  assert.deepEqual(salaryDue({ salary: 30000, bonus: 0, deduction: 0, advance: 5000, paid: 25000 }), { earned: 30000, due: 0 })
  assert.equal(salaryDue({ salary: 20000, bonus: 0, deduction: 0, advance: 25000, paid: 0 }).due, -5000) // paid more than earned
})

test('ingredient bills count as cost of what was sold', () => {
  assert.equal(isIngredientCategory('Ingredients'), true)
  assert.equal(isIngredientCategory(' raw material '), true)
  assert.equal(isIngredientCategory('Rent'), false)
  assert.ok(EXPENSE_CATEGORIES.includes('Salaries'))
})

test('login address comes from the email', () => {
  assert.equal(slugBaseFromEmail('Ali.Khan@gmail.com'), 'alikhan')
  assert.equal(slugBaseFromEmail('ali+shop@yahoo.com'), 'ali')
  assert.equal(slugBaseFromEmail('شاپ@gmail.com'), 'shopgmail')
})
