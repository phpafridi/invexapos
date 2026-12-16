/**
 * Per-customer export / restore / Excel against a real database (stub tables with the columns the logic relies on).
 *   TEST_BK_DB=mysql://it:it@127.0.0.1:3306/bk_test npm test
 */
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { PrismaClient } from '@prisma/client'
import { PrismaMariaDb } from '@prisma/adapter-mariadb'
import { ALL_TABLES, TENANT_TABLES, SHOP_TABLES, CHILD_TABLES, exportTenantTables, restoreTenant } from '../src/lib/backup/tenantData'
import { buildWorkbook } from '../src/lib/backup/excel'

const url = process.env.TEST_BK_DB
const skip = !url
let db: any

before(async () => {
  if (skip) return
  const u = new URL(url!)
  db = new PrismaClient({ adapter: new PrismaMariaDb({ host: u.hostname, port: Number(u.port || 3306), user: u.username, password: u.password, database: u.pathname.slice(1), connectionLimit: 6 }) } as any)
  // stub schema: every table gets row_id + the columns the backup rules filter on
  const cols: Record<string, Set<string>> = {}
  for (const t of ALL_TABLES) cols[t] = new Set(['row_id INT PRIMARY KEY'])
  for (const t of TENANT_TABLES) cols[t].add('tenant_id INT NULL')
  for (const t of SHOP_TABLES) cols[t].add('shop_id INT NULL')
  cols.tbl_shop.add('shop_id INT NULL'); cols.user.add('shop_id INT NULL'); cols.user.add('email VARCHAR(100) NULL'); cols.user.add('password VARCHAR(100) NULL'); cols.user.add('is_platform_admin TINYINT NOT NULL DEFAULT 0')
  cols.tbl_shop.add('shop_name VARCHAR(100) NULL')
  cols.tbl_stock_transfer.add('from_shop_id INT NULL'); cols.tbl_stock_transfer.add('to_shop_id INT NULL')
  for (const [child, [col, parent, parentCol]] of Object.entries(CHILD_TABLES)) {
    cols[child].add(col === 'email' ? 'email VARCHAR(100) NULL' : `${col} INT NULL`)
    if (parentCol !== 'email') cols[parent].add(`${parentCol} INT NULL`)
  }
  cols.tbl_product.add('product_name VARCHAR(100) NULL'); cols.tbl_product.add('price DECIMAL(12,2) NULL'); cols.tbl_product.add('created_at DATETIME NULL'); cols.tbl_product.add('meta TEXT NULL')
  cols.tbl_notification_config.add('smtp_password VARCHAR(100) NULL')
  for (const t of ALL_TABLES) {
    await db.$executeRawUnsafe(`DROP TABLE IF EXISTS \`${t}\``)
    await db.$executeRawUnsafe(`CREATE TABLE \`${t}\` (${[...cols[t]].join(', ')})`)
  }
})
after(async () => { if (db) await db.$disconnect() })

async function seed() {
  for (const t of ALL_TABLES) await db.$executeRawUnsafe(`DELETE FROM \`${t}\``)
  await db.$executeRawUnsafe(`INSERT INTO tbl_shop(row_id,shop_id,shop_name,tenant_id) VALUES (1,10,'A hq',1),(2,11,'A two',1),(3,20,'B hq',2)`)
  await db.$executeRawUnsafe(`INSERT INTO user(row_id,email,password,shop_id,tenant_id) VALUES (1,'a@a.pk','HASH',10,1),(2,'b@b.pk','HASH2',20,2),(3,'root@platform','HASH3',NULL,NULL)`)
  await db.$executeRawUnsafe(`INSERT INTO user_role(row_id,email) VALUES (1,'a@a.pk'),(2,'b@b.pk')`)
  await db.$executeRawUnsafe(`INSERT INTO tbl_product(row_id,product_id,product_name,price,created_at,meta,tenant_id) VALUES (1,1,'Kurta A',1234.50,'2026-10-01 10:30:00','{"k":1}',1),(2,2,'Kurta B',99,'2026-10-02 11:00:00',NULL,2)`)
  await db.$executeRawUnsafe(`INSERT INTO tbl_product_image(row_id,product_id) VALUES (1,1),(2,2)`)
  await db.$executeRawUnsafe(`INSERT INTO tbl_order(row_id,order_id,shop_id) VALUES (1,100,10),(2,200,20)`)
  await db.$executeRawUnsafe(`INSERT INTO tbl_order_details(row_id,order_id) VALUES (1,100),(2,100),(3,200)`)
  await db.$executeRawUnsafe(`INSERT INTO tbl_notification_config(row_id,smtp_password,tenant_id) VALUES (1,'s3cret',1)`)
}
const count = async (t: string, where = '1=1') => Number((await db.$queryRawUnsafe(`SELECT COUNT(*) c FROM \`${t}\` WHERE ${where}`))[0].c)
beforeEach(async () => { if (!skip) await seed() })

test('export contains only that customer\'s rows, children included', { skip }, async () => {
  const a = await exportTenantTables(db, 1)
  assert.equal(a.tbl_shop.length, 2); assert.equal(a.user.length, 1); assert.equal(a.tbl_product.length, 1)
  assert.equal(a.tbl_order.length, 1); assert.equal(a.tbl_order_details.length, 2); assert.equal(a.user_role.length, 1)
  assert.ok(!JSON.stringify(a).includes('Kurta B') && !JSON.stringify(a).includes('B hq') && !JSON.stringify(a).includes('HASH3'))
})

test('Excel: readable sheets, numbers stay numbers, secrets never included, other customers absent', { skip }, async () => {
  const tables = await exportTenantTables(db, 1)
  const buf = await buildWorkbook('Acme Tailors', tables)
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as any)
  const names = wb.worksheets.map((w) => w.name)
  assert.ok(names.includes('Products') && names.includes('Shops') && names.includes('Users') && names.includes('Sales Items'))
  assert.ok(!names.includes('Notification Config'))
  const prod = wb.getWorksheet('Products')!
  const header = (prod.getRow(1).values as any[]).slice(1)
  const row = (prod.getRow(2).values as any[]).slice(1)
  assert.equal(row[header.indexOf('price')], 1234.5)
  assert.ok(row[header.indexOf('created_at')] instanceof Date)
  const users = (wb.getWorksheet('Users')!.getRow(1).values as any[])
  assert.ok(!users.includes('password'))
  let all = ''; wb.eachSheet((w) => w.eachRow((r) => { all += JSON.stringify(r.values) }))
  for (const bad of ['HASH', 'HASH2', 'Kurta B', 'B hq', 's3cret']) assert.ok(!all.includes(bad), bad)
  assert.ok(all.includes('Kurta A'))
})

test('restore brings a customer back after data loss and never touches other customers', { skip }, async () => {
  const backup = JSON.parse(JSON.stringify({ tenant_id: 1, created_at: '2026-10-30T00:00:00.000Z', tables: await exportTenantTables(db, 1) }, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))
  // disaster: A loses orders, a product is vandalised, a stray row appears
  await db.$executeRawUnsafe(`DELETE FROM tbl_order WHERE shop_id=10`); await db.$executeRawUnsafe(`DELETE FROM tbl_order_details WHERE order_id=100`)
  await db.$executeRawUnsafe(`UPDATE tbl_product SET product_name='HACKED', price=0 WHERE row_id=1`)
  await db.$executeRawUnsafe(`INSERT INTO tbl_product(row_id,product_id,product_name,tenant_id) VALUES (9,9,'junk',1)`)
  const bBefore = JSON.stringify(await exportTenantTables(db, 2))

  const r = await restoreTenant(db, 1, backup)
  assert.ok(r.inserted > 0)
  assert.equal(await count('tbl_order', 'shop_id=10'), 1); assert.equal(await count('tbl_order_details', 'order_id=100'), 2)
  const p = await db.$queryRawUnsafe(`SELECT product_name, price, created_at, meta FROM tbl_product WHERE row_id=1`)
  assert.equal(p[0].product_name, 'Kurta A'); assert.equal(Number(p[0].price), 1234.5)
  assert.equal(new Date(p[0].created_at).toISOString().slice(0, 16), '2026-10-01T10:30'); assert.equal(await count('tbl_product', 'row_id=9'), 0)
  assert.equal(JSON.stringify(await exportTenantTables(db, 2)), bBefore)            // customer B byte-identical
  assert.equal(await count('user', "email='root@platform'"), 1)                       // platform admin untouched
})

test('hostile or wrong backups are rejected and change nothing', { skip }, async () => {
  const good = JSON.parse(JSON.stringify({ tenant_id: 1, tables: await exportTenantTables(db, 1) }))
  const before = JSON.stringify([await exportTenantTables(db, 1), await exportTenantTables(db, 2)])
  const bad: [string, any][] = [
    ['wrong customer', { ...good, tenant_id: 2 }],
    ['unknown table', { ...good, tables: { ...good.tables, tbl_tenant: [{ row_id: 1 }] } }],
    ['order pointing at B\'s shop', { ...good, tables: { ...good.tables, tbl_order: [{ row_id: 9, order_id: 9, shop_id: 20 }] } }],
    ['child with no parent', { ...good, tables: { ...good.tables, tbl_order_details: [{ row_id: 9, order_id: 12345 }] } }],
    ['sql in column name', { ...good, tables: { ...good.tables, tbl_product: [{ 'row_id) VALUES (1); DROP TABLE user; --': 1 }] } }],
    ['no shops', { ...good, tables: { ...good.tables, tbl_shop: [] } }],
    ['id clash with B (insert fails -> rollback)', { ...good, tables: { ...good.tables, tbl_product: [{ row_id: 2, product_id: 2, product_name: 'steal', tenant_id: 1 }] } }],
    ['not a backup', { hello: 1 }],
  ]
  for (const [name, b] of bad) await assert.rejects(restoreTenant(db, 1, b), /[\s\S]*/, name)
  assert.equal(JSON.stringify([await exportTenantTables(db, 1), await exportTenantTables(db, 2)]), before)
})

test('rows in a backup are forced into the target customer and cannot create platform admins', { skip }, async () => {
  const t = await exportTenantTables(db, 1)
  t.tbl_product = [{ ...t.tbl_product[0], tenant_id: 2 }]          // tries to plant a row in customer B
  t.user = [{ ...t.user[0], is_platform_admin: 1 }]                 // tries to promote itself
  await restoreTenant(db, 1, { tenant_id: 1, tables: JSON.parse(JSON.stringify(t)) })
  assert.equal(await count('tbl_product', 'tenant_id=2'), 1)        // B still has only its own
  assert.equal(await count('tbl_product', 'tenant_id=1'), 1)
  assert.equal(await count('user', 'is_platform_admin=1'), 0)
})
