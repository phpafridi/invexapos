/**
 * Proves tenant isolation against a real database: customer A attacks customer B's rows through the
 * same Prisma extension the app uses.   TEST_ISO_DB=mysql://it:it@127.0.0.1:3306/iso_test npm test
 */
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { PrismaClient } from '@prisma/client'
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { makeTenantExtension } from '../src/lib/tenancy/extension'

const url = process.env.TEST_ISO_DB
const skip = !url
let raw: PrismaClient
let current: number | null = null
let inRequest = false
let ext: any
const shopsOf: Record<number, number[]> = { 1: [10, 11], 2: [20] }
let shopWrites = 0

before(() => {
  if (skip) return
  const u = new URL(url!)
  raw = new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: u.username, password: u.password, database: u.pathname.slice(1), connectionLimit: 8 }) } as any)
  ext = raw.$extends(makeTenantExtension({ resolveTenant: async () => ({ tenantId: current, inRequest }), shopIdsFor: async (t) => shopsOf[t] ?? [], onShopWrite: () => { shopWrites++ } }) as any)
})
after(async () => { if (raw) await raw.$disconnect() })
beforeEach(async () => {
  if (skip) return
  current = null; inRequest = false
  for (const t of ['tbl_category', 'tbl_ledger', 'tbl_tax', 'tbl_shop']) await raw.$executeRawUnsafe(`DELETE FROM ${t}`)
  await raw.$executeRawUnsafe(`INSERT INTO tbl_shop(shop_id,shop_code,shop_name,tenant_id) VALUES (10,'A-HQ','A hq',1),(11,'A-2','A 2',1),(20,'B-HQ','B hq',2)`)
  await raw.$executeRawUnsafe(`INSERT INTO tbl_category(category_id,category_name,tenant_id) VALUES (1,'A cat',1),(2,'B secret cat',2)`)
  await raw.$executeRawUnsafe(`INSERT INTO tbl_ledger(ledger_id,shop_id,ledger_name,mobile_number,total_balance) VALUES (1,10,'A ledger','111',100),(2,11,'A ledger 2','222',50),(3,20,'B ledger','333',9999)`)
  await raw.$executeRawUnsafe(`INSERT INTO tbl_tax(tax_id,tax_title,tax_rate,tax_type,tenant_id) VALUES (1,'A tax',5,1,1),(2,'B tax',17,1,2)`)
})
const rows = (t: string) => raw.$queryRawUnsafe<any[]>(`SELECT * FROM ${t} ORDER BY 1`)

test('reads: each customer sees only their own rows', { skip }, async () => {
  current = 1
  assert.deepEqual((await ext.tbl_category.findMany()).map((r: any) => r.category_name), ['A cat'])
  assert.deepEqual((await ext.tbl_ledger.findMany({ orderBy: { ledger_id: 'asc' } })).map((r: any) => r.ledger_name), ['A ledger', 'A ledger 2'])
  assert.equal(await ext.tbl_ledger.count(), 2)
  assert.equal(Number((await ext.tbl_ledger.aggregate({ _sum: { total_balance: true } }))._sum.total_balance), 150) // not 10149
  assert.equal((await ext.tbl_shop.findMany()).length, 2)
  current = 2
  assert.deepEqual((await ext.tbl_ledger.findMany()).map((r: any) => r.ledger_name), ['B ledger'])
})

test('guessing another customer\'s id returns nothing (findUnique / findFirst / OR tricks)', { skip }, async () => {
  current = 1
  assert.equal(await ext.tbl_category.findUnique({ where: { category_id: 2 } }), null)
  assert.equal(await ext.tbl_ledger.findUnique({ where: { ledger_id: 3 } }), null)
  assert.equal(await ext.tbl_category.findFirst({ where: { category_id: 2 } }), null)
  assert.equal((await ext.tbl_category.findMany({ where: { OR: [{ tenant_id: 2 }, { category_id: 2 }] } })).length, 0)
  assert.equal((await ext.tbl_ledger.findMany({ where: { shop_id: 20 } })).length, 0)
  assert.equal((await ext.tbl_ledger.findMany({ where: { NOT: { shop_id: 10 } } })).length, 1) // only A's other shop, never B
  await assert.rejects(ext.tbl_category.findUniqueOrThrow({ where: { category_id: 2 } }))
})

test('writes: cannot update or delete another customer\'s rows', { skip }, async () => {
  current = 1
  await assert.rejects(ext.tbl_category.update({ where: { category_id: 2 }, data: { category_name: 'HACKED' } }))
  assert.equal((await ext.tbl_category.updateMany({ where: { category_id: 2 }, data: { category_name: 'HACKED' } })).count, 0)
  assert.equal((await ext.tbl_ledger.updateMany({ data: { total_balance: 0 } })).count, 2) // a blanket update hits only A's 2 rows
  await assert.rejects(ext.tbl_category.delete({ where: { category_id: 2 } }))
  assert.equal((await ext.tbl_category.deleteMany({ where: { category_id: 2 } })).count, 0)
  assert.equal((await ext.tbl_ledger.deleteMany({})).count, 2)  // "delete everything" only deletes A's rows
  const b = await rows('tbl_category'); assert.equal(b.find((r) => r.category_id === 2).category_name, 'B secret cat')
  const l = await rows('tbl_ledger'); assert.equal(l.length, 1); assert.equal(Number(l[0].total_balance), 9999)
})

test('creates: tenant is stamped automatically; foreign shops are refused', { skip }, async () => {
  current = 1
  const c = await ext.tbl_category.create({ data: { category_name: 'new' } })
  assert.equal((await rows('tbl_category')).find((r) => r.category_id === c.category_id).tenant_id, 1)
  await ext.tbl_tax.createMany({ data: [{ tax_title: 'x', tax_rate: 1, tax_type: 0 }, { tax_title: 'y', tax_rate: 2, tax_type: 0 }] })
  assert.equal((await rows('tbl_tax')).filter((r) => r.tenant_id === 1).length, 3)
  await assert.rejects(ext.tbl_ledger.create({ data: { shop_id: 20, ledger_name: 'x', mobile_number: '9' } }), /does not belong/)
  await assert.rejects(ext.tbl_category.create({ data: { category_name: 'x', tenant_id: 2 } }), /cannot write tenant_id/)
  await assert.rejects(ext.tbl_ledger.update({ where: { ledger_id: 1 }, data: { shop_id: 20 } }), /does not belong/)
  const ok = await ext.tbl_ledger.create({ data: { shop_id: 11, ledger_name: 'ok', mobile_number: '777' } })
  assert.equal(ok.shop_id, 11)
})

test('upsert cannot overwrite another customer\'s row', { skip }, async () => {
  current = 1
  await ext.tbl_category.upsert({ where: { category_id: 2 }, update: { category_name: 'HACKED' }, create: { category_name: 'created-instead' } }).catch(() => {})
  assert.equal((await rows('tbl_category')).find((r) => r.category_id === 2).category_name, 'B secret cat')
})

test('shops: customers only see/modify their own shops', { skip }, async () => {
  current = 1
  assert.equal(await ext.tbl_shop.findUnique({ where: { shop_id: 20 } }), null)
  await assert.rejects(ext.tbl_shop.update({ where: { shop_id: 20 }, data: { shop_name: 'HACKED' } }))
  const before = shopWrites
  const s = await ext.tbl_shop.create({ data: { shop_code: 'A-3', shop_name: 'A 3' } })
  assert.equal((await rows('tbl_shop')).find((r) => r.shop_id === s.shop_id).tenant_id, 1)
  assert.equal(shopWrites, before + 1) // shop-list cache is told to refresh
})

test('interactive transactions are scoped too (the app uses them for orders/purchases)', { skip }, async () => {
  current = 1
  const seen = await ext.$transaction(async (tx: any) => ({ cats: await tx.tbl_category.findMany(), leds: await tx.tbl_ledger.findMany() }))
  assert.deepEqual(seen.cats.map((r: any) => r.category_name), ['A cat'])
  assert.equal(seen.leds.length, 2)
  await assert.rejects(ext.$transaction(async (tx: any) => { await tx.tbl_ledger.create({ data: { shop_id: 20, ledger_name: 'x', mobile_number: '1' } }) }))
})

test('groupBy and nested filters stay inside the tenant', { skip }, async () => {
  current = 1
  const g = await ext.tbl_ledger.groupBy({ by: ['shop_id'], _sum: { total_balance: true } })
  assert.deepEqual(g.map((r: any) => r.shop_id).sort(), [10, 11])
})

test('a customer with no shops yet sees nothing (not everything)', { skip }, async () => {
  shopsOf[3] = []; current = 3
  assert.equal((await ext.tbl_ledger.findMany()).length, 0)
  assert.equal((await ext.tbl_category.findMany()).length, 0)
})

test('an anonymous WEB request is denied outright (fail closed), never shown "everything"', { skip }, async () => {
  current = null; inRequest = true
  await assert.rejects(ext.tbl_ledger.findMany(), /log in/i)
  await assert.rejects(ext.tbl_category.create({ data: { category_name: 'x' } }), /log in/i)
  await assert.rejects(ext.tbl_shop.findMany(), /log in/i)
  assert.equal((await rows('tbl_ledger')).length, 3) // nothing written, nothing leaked
})

test('scripts/cron with no web request stay unrestricted — they must choose rawPrisma on purpose', { skip }, async () => {
  current = null
  assert.equal((await ext.tbl_ledger.findMany()).length, 3)
})
