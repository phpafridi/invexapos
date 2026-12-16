import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hasPermission } from '../src/lib/clientPermissions'
import { menusFor, allowedPaths, type StaffProfile } from '../src/lib/staffMenuFilter'

const restaurant: StaffProfile = { restaurant: true, bakery: false, food: true, bakeOnly: false, tailor: false, instalments: false, warehouse: false, multi: false, serials: false }

test('a staff account with no ticked permissions gets nothing (not everything)', () => {
  const s = { user: { flag: '0', roles: [] } }
  assert.equal(hasPermission(s, '/dashboard/money/expenses'), false)
  assert.equal(hasPermission(s, 'action:delete-customer', 'admin'), false)
})

test('shop admin keeps full access; staff get only what is ticked', () => {
  assert.equal(hasPermission({ user: { flag: '1', roles: [] } }, 'action:delete-ledger'), true)
  const staff = { user: { flag: '0', roles: ['/dashboard/ledger'] } }
  assert.equal(hasPermission(staff, '/dashboard/ledger'), true)
  assert.equal(hasPermission(staff, 'action:delete-ledger'), false)
})

test('restaurant account: permission list has no Tailor / Instalments / Warehouse / Franchises', () => {
  const groups = menusFor(restaurant).map(g => g.title)
  for (const g of ['Tailor', 'Instalments', 'Warehouse', 'Bakery', 'Manage Purchase']) assert.ok(!groups.includes(g), g)
  for (const g of ['Restaurant', 'Money']) assert.ok(groups.includes(g), g)
  const paths = allowedPaths(menusFor(restaurant))
  assert.ok(paths.has('action:delete-purchase'))
  assert.ok(!paths.has('/dashboard/settings/shops'))
  assert.ok(!paths.has('/dashboard/order-process/new-order'))
})

test('a shop with everything enabled still offers every group', () => {
  const all: StaffProfile = { restaurant: true, bakery: true, food: false, bakeOnly: false, tailor: true, instalments: true, warehouse: true, multi: true, serials: true }
  const groups = menusFor(all).map(g => g.title)
  for (const g of ['Tailor', 'Instalments', 'Warehouse', 'Bakery', 'Manage Purchase', 'Restaurant']) assert.ok(groups.includes(g), g)
})
