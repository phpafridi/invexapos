import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyTenantScope, TENANT_COLUMN_MODELS, SHOP_COLUMN_MODELS, TRANSFER_MODEL, UNSCOPED_MODELS, isScopedModel } from '../src/lib/tenancy/tenantScope'
import { signTenantHeader, verifyTenantHeader } from '../src/lib/tenancy/tenantContext'
import { Prisma } from '@prisma/client'

const ctx = { tenantId: 7, shopIds: [10, 11] }

test('reads are confined to the tenant', () => {
  const a = applyTenantScope('tbl_order', 'findMany', { where: { status: 1 } }, ctx)
  assert.deepEqual(a.where, { status: 1, AND: [{ shop_id: { in: [10, 11] } }] })
  const b = applyTenantScope('tbl_product', 'findFirst', undefined, ctx)
  assert.deepEqual(b.where, { AND: [{ tenant_id: 7 }] })
})
test('existing AND is preserved, not overwritten', () => {
  const a = applyTenantScope('tbl_order', 'count', { where: { AND: [{ x: 1 }] } }, ctx)
  assert.deepEqual(a.where.AND, [{ x: 1 }, { shop_id: { in: [10, 11] } }])
})
test('a malicious OR cannot escape the tenant filter', () => {
  const a = applyTenantScope('tbl_order', 'findMany', { where: { OR: [{ shop_id: 99 }, { shop_id: 10 }] } }, ctx)
  assert.deepEqual(a.where.AND, [{ shop_id: { in: [10, 11] } }]) // OR is a sibling; AND still applies
  assert.ok(a.where.OR)
})
test('findUnique / update / delete get the extra filter too', () => {
  for (const op of ['findUnique', 'update', 'delete', 'findUniqueOrThrow']) {
    const a = applyTenantScope('tbl_customer', op, { where: { customer_id: 5 }, data: {} }, ctx)
    assert.deepEqual(a.where, { customer_id: 5, AND: [{ tenant_id: 7 }] }, op)
  }
})
test('create stamps tenant_id and rejects foreign shops', () => {
  assert.equal(applyTenantScope('tbl_category', 'create', { data: { category_name: 'x' } }, ctx).data.tenant_id, 7)
  assert.equal(applyTenantScope('tbl_shop', 'create', { data: { shop_name: 'n' } }, ctx).data.tenant_id, 7)
  assert.throws(() => applyTenantScope('tbl_order', 'create', { data: { shop_id: 99 } }, ctx), /does not belong/)
  assert.doesNotThrow(() => applyTenantScope('tbl_order', 'create', { data: { shop_id: 10 } }, ctx))
  assert.throws(() => applyTenantScope('tbl_category', 'create', { data: { tenant_id: 8 } }, ctx), /cannot write tenant_id/)
})
test('createMany stamps every row and rejects if any row is foreign', () => {
  const a = applyTenantScope('tbl_inventory', 'createMany', { data: [{ shop_id: 10 }, { shop_id: 11 }] }, ctx)
  assert.equal(a.data.length, 2)
  assert.throws(() => applyTenantScope('tbl_inventory', 'createMany', { data: [{ shop_id: 10 }, { shop_id: 12 }] }, ctx))
  const t = applyTenantScope('tbl_tax', 'createMany', { data: [{ a: 1 }, { a: 2 }] }, ctx)
  assert.ok(t.data.every((r: any) => r.tenant_id === 7))
})
test('upsert scopes where and stamps create', () => {
  const a = applyTenantScope('tbl_theme_setting', 'upsert', { where: { theme_setting_id: 1 }, create: { setting_key: 'k' }, update: {} }, ctx)
  assert.equal(a.create.tenant_id, 7); assert.deepEqual(a.where.AND, [{ tenant_id: 7 }])
})
test('updates cannot move a row to another tenant or shop', () => {
  assert.throws(() => applyTenantScope('tbl_product', 'update', { where: {}, data: { tenant_id: 9 } }, ctx))
  assert.throws(() => applyTenantScope('tbl_order', 'updateMany', { where: {}, data: { shop_id: 99 } }, ctx))
  assert.throws(() => applyTenantScope('tbl_order', 'update', { where: {}, data: { shop_id: { set: 99 } } }, ctx))
  assert.doesNotThrow(() => applyTenantScope('tbl_order', 'update', { where: {}, data: { shop_id: 11 } }, ctx))
})
test('stock transfers require both shops inside the tenant', () => {
  const a = applyTenantScope(TRANSFER_MODEL, 'findMany', {}, ctx)
  assert.deepEqual(a.where.AND, [{ from_shop_id: { in: [10, 11] }, to_shop_id: { in: [10, 11] } }])
  assert.throws(() => applyTenantScope(TRANSFER_MODEL, 'create', { data: { from_shop_id: 10, to_shop_id: 55 } }, ctx))
})
test('platform tables pass through untouched', () => {
  for (const m of ['tbl_tenant', 'tbl_payment']) {
    const args = { where: { x: 1 } }
    assert.equal(applyTenantScope(m, 'findMany', args, ctx), args)
  }
})
test('child rows (sale lines, invoices) are confined through their parent — a Head Office "all shops" read never sees another customer', () => {
  const a = applyTenantScope('tbl_order_details', 'findMany', { where: { order: {} } }, ctx)
  assert.deepEqual(a.where.AND, [{ order: { shop_id: { in: ctx.shopIds } } }])
  const g = applyTenantScope('tbl_invoice', 'groupBy', { by: ['order_id'] }, ctx)
  assert.deepEqual(g.where.AND, [{ order: { shop_id: { in: ctx.shopIds } } }])
  const r = applyTenantScope('tbl_return_item', 'count', {}, ctx)
  assert.deepEqual(r.where.AND, [{ return_record: { shop_id: { in: ctx.shopIds } } }])
  // creates are left alone (the parent row was already checked)
  const c = { data: { order_id: 1 } }
  assert.equal(applyTenantScope('tbl_order_details', 'create', c, ctx), c)
})
test('empty tenant (no shops yet) sees nothing, not everything', () => {
  const a = applyTenantScope('tbl_order', 'findMany', {}, { tenantId: 9, shopIds: [] })
  assert.deepEqual(a.where.AND, [{ shop_id: { in: [] } }])
})

// Guard against schema drift: every model that has shop_id/tenant_id MUST be classified.
test('every model in the schema is classified (no table can silently skip isolation)', () => {
  const models = Prisma.dmmf.datamodel.models
  const problems: string[] = []
  for (const m of models) {
    const fields = m.fields.map((f) => f.name)
    const classified = isScopedModel(m.name) || UNSCOPED_MODELS.has(m.name)
    if (!classified) problems.push(`${m.name}: not classified (fields: ${fields.filter((f) => /shop|tenant/.test(f)).join(',') || 'none'})`)
    if ((fields.includes('shop_id') || fields.includes('from_shop_id')) && UNSCOPED_MODELS.has(m.name)) problems.push(`${m.name}: has shop_id but is marked unscoped`)
    if (SHOP_COLUMN_MODELS.has(m.name) && !fields.includes('shop_id')) problems.push(`${m.name}: listed as shop-scoped but has no shop_id`)
    if (TENANT_COLUMN_MODELS.has(m.name) && !fields.includes('tenant_id')) problems.push(`${m.name}: listed as tenant-scoped but has no tenant_id`)
  }
  assert.deepEqual(problems, [])
})

test('signed tenant header: genuine passes, forged / tampered / missing fail', async () => {
  process.env.NEXTAUTH_SECRET = 'unit-test-secret'
  const h = await signTenantHeader(7)
  assert.equal(await verifyTenantHeader(h), 7)
  assert.equal(await verifyTenantHeader('7.deadbeef'), null)
  assert.equal(await verifyTenantHeader(h.replace(/^7/, '8')), null)
  assert.equal(await verifyTenantHeader('7'), null)
  assert.equal(await verifyTenantHeader(null), null)
  assert.equal(await verifyTenantHeader('-1.abc'), null)
})
