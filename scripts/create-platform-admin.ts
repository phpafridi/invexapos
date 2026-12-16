/**
 * Creates (or promotes) the SaaS owner login used at /login/platform → /platform.
 *   npx tsx scripts/create-platform-admin.ts you@example.com 'a-strong-password'
 */
import { PrismaClient } from '@prisma/client'
import { hash } from 'bcrypt'

async function main() {
  const [email, password] = process.argv.slice(2)
  if (!email || !password || password.length < 10) {
    console.error('Usage: npx tsx scripts/create-platform-admin.ts <email> <password (10+ chars)>')
    process.exit(1)
  }
  const db = new PrismaClient()
  const passwordHash = await hash(password, 10)
  const e = email.trim().toLowerCase()
  const existing = await db.user.findUnique({ where: { email: e } })
  if (existing && existing.tenant_id) {
    console.error(`${e} already belongs to a customer account. Use a different email for the platform admin.`)
    process.exit(1)
  }
  await db.user.upsert({
    where: { email: e },
    create: { email: e, name: 'Platform admin', password: passwordHash, is_platform_admin: true, is_active: true, is_super_admin: false, flag: null, shop_id: null, tenant_id: null },
    update: { password: passwordHash, is_platform_admin: true, is_active: true },
  })
  console.log(`Platform admin ready: ${e}\nLog in at /login/platform`)
  await db.$disconnect()
}
main().catch((e) => { console.error(e); process.exit(1) })
