import { checkPassword } from '../security/policy'
import { normalizeBusinessType } from '../businessTypes'
import { applyBusinessType } from '../businessSetup'
import { platformLoginSlug } from '../platformSettings'
import { hash } from 'bcrypt'
import { rawPrisma, tenantClient } from '../prisma'
import { seedShopDefaults } from '../seedShopDefaults'
import { slugify, slugBaseFromEmail } from './slug'
export { slugBaseFromEmail }

const DAY = 86_400_000
/** Names that would clash with app addresses or look official. */
const RESERVED_SLUGS = new Set(['platform', 'admin', 'login', 'signup', 'api', 'dashboard', 'account', 'invexa', 'support', 'billing', 'demo', 'test', 'fbr'])

function slugFree(v: string) {
  return !RESERVED_SLUGS.has(v) && v !== platformLoginSlug() && v.length >= 3
}

/** The login address a new account with this email gets (free, not reserved). */
export async function loginSlugForEmail(email: string): Promise<string> {
  const base = slugBaseFromEmail(email)
  const site = slugify((email.split('@')[1] || '').split('.')[0] || '')
  const taken = async (v: string) => !slugFree(v) || Boolean(await rawPrisma.tbl_shop.findUnique({ where: { login_slug: v } })) || Boolean(await rawPrisma.tbl_tenant.findUnique({ where: { tenant_code: v } }))
  const first = base.length >= 3 ? base : `${base}shop`
  if (!(await taken(first))) return first
  const withSite = `${first}${site}`.slice(0, 40)
  if (site && site !== 'shop' && !(await taken(withSite))) return withSite
  let n = 2
  while (await taken(`${first}${n}`)) n++
  return `${first}${n}`
}

async function uniqueValue(base: string, exists: (v: string) => Promise<boolean>): Promise<string> {
  let v = base, n = 1
  while (await exists(v)) v = `${base}${++n}`
  return v
}

export type ProvisionInput = {
  business_name: string; owner_name?: string | null; owner_email: string; owner_phone?: string | null
  password: string; plan_code?: string; trial_days?: number; actor?: string; tailor_enabled?: boolean; fbr_enabled?: boolean; instalments_enabled?: boolean; restaurant_enabled?: boolean; business_type?: string; ingredient_stock?: boolean; email_verified?: boolean; is_demo?: boolean; trial_hours?: number; one_shop?: boolean
}

/**
 * Creates a complete, ready-to-use customer account: tenant + trial + head-office shop + owner login +
 * starter settings + walk-in customer/supplier. Used by public signup and by the platform admin.
 */
export async function provisionTenant(input: ProvisionInput) {
  const email = input.owner_email.trim().toLowerCase()
  const name = input.business_name.trim()
  if (name.length < 2) throw new Error('Please enter your business name')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Please enter a valid email address')
  { const bad = await checkPassword(input.password, { email, name: input.owner_name }); if (bad) throw new Error(`Password: ${bad}`) }
  if (await rawPrisma.user.findUnique({ where: { email } })) throw new Error('This email is already registered')

  const plan = await rawPrisma.tbl_plan.findUnique({ where: { plan_code: input.plan_code || 'starter' } })
  // Many shops share a name ("Al Noor Shoes"), so the login address comes from the owner's email, which is unique:
  // ali.khan@gmail.com → /login/alikhan (then alikhangmail, alikhan2 … if that is taken). Business names may repeat.
  if (!/[a-z0-9]/i.test(name)) throw new Error('Please use letters or numbers in your business name')
  const slug = await loginSlugForEmail(email)
  const code = await uniqueValue(slug, async (v) => Boolean(await rawPrisma.tbl_tenant.findUnique({ where: { tenant_code: v } })))
  const shopCode = await uniqueValue(`${code.toUpperCase()}-HQ`, async (v) => Boolean(await rawPrisma.tbl_shop.findUnique({ where: { shop_code: v } })))
  const passwordHash = await hash(input.password, 10)
  const now = new Date()
  const trialDays = input.trial_days ?? 14
  const trialMs = input.trial_hours !== undefined ? input.trial_hours * 3600_000 : trialDays * DAY
  // A one-shop plan gets an ordinary shop (full POS, stock, purchasing) with the owner as its admin. Only multi-shop plans get a
  // Head Office (reports/oversight) with the owner above their shops — otherwise a Starter customer could never sell anything.
  const singleShop = input.one_shop === true || !plan || plan.max_shops === 1 // a self-signup always starts as one shop; branches are added later
  const actor = input.actor || 'system:signup'

  const { tenant, shop } = await rawPrisma.$transaction(async (tx) => {
    const tenant = await tx.tbl_tenant.create({
      data: {
        tenant_code: code, business_name: name, owner_name: input.owner_name?.trim() || null, owner_email: email, owner_phone: input.owner_phone?.trim() || null,
        business_type: normalizeBusinessType(input.business_type), status: 'trial', tailor_enabled: input.tailor_enabled === true, fbr_enabled: input.fbr_enabled === true, instalments_enabled: input.instalments_enabled === true, restaurant_enabled: input.restaurant_enabled === true, email_verified_at: input.email_verified === false ? null : now, plan_id: plan?.plan_id ?? null, billing_cycle: 'monthly', trial_ends_at: new Date(now.getTime() + trialMs), is_demo: input.is_demo === true,
      },
    })
    const shop = await tx.tbl_shop.create({
      data: { tenant_id: tenant.tenant_id, shop_code: shopCode, shop_name: singleShop ? name : `${name} (Head Office)`, login_slug: slug, is_head_office: !singleShop, email, phone: input.owner_phone?.trim() || null, business_type: normalizeBusinessType(input.business_type), ingredient_stock: input.ingredient_stock !== false },
    })
    await tx.user.create({
      data: { name: input.owner_name?.trim() || name, email, password: passwordHash, flag: '1', is_super_admin: !singleShop, shop_id: shop.shop_id, tenant_id: tenant.tenant_id, is_active: true },
    })
    await tx.tbl_business_profile.create({
      data: { shop_id: shop.shop_id, company_name: name, email, address: 'Update your address in Settings', phone: input.owner_phone?.trim() || '0', currency: 'PKR' },
    })
    await tx.tbl_localization.create({ data: { currency: 'PKR', tenant_id: tenant.tenant_id } })
    await tx.tbl_subscription_event.create({ data: { tenant_id: tenant.tenant_id, type: 'created', message: input.is_demo ? `Demo account created (${Math.round(trialMs / 3600_000)} hours)` : trialMs === 0 ? `Account created to buy plan ${plan?.plan_code ?? 'none'}; waiting for the first payment` : `Account created; ${Math.round(trialMs / DAY)}-day trial on plan ${plan?.plan_code ?? 'none'}`, actor } })
    return { tenant, shop }
  })

  // Starter settings copied from the template rows (tenant_id IS NULL).
  const tid = tenant.tenant_id
  const [themes, syncs, styles, units] = await Promise.all([
    rawPrisma.tbl_theme_setting.findMany({ where: { tenant_id: null } }),
    rawPrisma.tbl_sync_setting.findMany({ where: { tenant_id: null } }),
    rawPrisma.tbl_tailor_style_option.findMany({ where: { tenant_id: null } }),
    rawPrisma.tbl_measurement_unit.findMany({ where: { tenant_id: null, shop_id: null } }),
  ])
  const prefix = code.toUpperCase().slice(0, 6)
  await rawPrisma.tbl_theme_setting.createMany({
    data: themes.map((t) => ({
      setting_key: t.setting_key, category: t.category, label: t.label, tenant_id: tid,
      setting_value: t.setting_key === 'document_prefix' ? prefix : t.setting_key === 'head_office_login_slug' ? slug : t.setting_value,
    })),
  })
  await rawPrisma.tbl_sync_setting.createMany({ data: syncs.map((s) => ({ data_type: s.data_type, label: s.label, is_synced: s.is_synced, tenant_id: tid })) })
  await rawPrisma.tbl_tailor_style_option.createMany({ data: styles.map((s) => ({ option_group: s.option_group, option_value: s.option_value, option_label: s.option_label, sort_order: s.sort_order, is_active: s.is_active, tenant_id: tid })) })
  await rawPrisma.tbl_measurement_unit.createMany({ data: units.map((u) => ({ unit_code: u.unit_code, unit_label: u.unit_label, is_packet_based: u.is_packet_based, sort_order: u.sort_order, is_active: u.is_active, shop_id: null, tenant_id: tid })) })

  // "No Tax", "nil" category, walk-in customer, wholesale supplier — stamped with the new tenant.
  await seedShopDefaults(tenantClient(tid), shop.shop_id)
  await applyBusinessType(tid, shop.shop_id, input.business_type, { main: true, actor })
  if (input.is_demo) {
    const { seedDemoData } = await import('../demo')
    await seedDemoData(tid, normalizeBusinessType(input.business_type)).catch((e) => console.error('demo sample data failed (account still works):', e))
  }

  return { tenant, shop, trialEnds: tenant.trial_ends_at!, loginSlug: slug, singleShop }
}

/**
 * Turns a one-shop customer into a multi-shop one: adds a Head Office above their shop and moves the owner up to it.
 * Their existing shop stays as a normal shop with all its data and staff. The owner no longer logs in AS that shop, so
 * they create a shop-admin login for it (Employee Management) — the caller tells the platform admin this.
 */
export async function convertToMultiShop(tenantId: number, actor: string) {
  const tenant = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId } })
  if (!tenant) throw new Error('Customer not found')
  const shops = await rawPrisma.tbl_shop.findMany({ where: { tenant_id: tenantId }, orderBy: { shop_id: 'asc' } })
  if (shops.some((s) => s.is_head_office)) throw new Error('This customer already has a Head Office.')
  const owner = await rawPrisma.user.findFirst({ where: { tenant_id: tenantId, email: tenant.owner_email } })
  if (!owner) throw new Error('The owner login was not found.')
  const first = shops[0]
  const profile = first ? await rawPrisma.tbl_business_profile.findFirst({ where: { shop_id: first.shop_id } }) : null

  const code = await uniqueValue(`${tenant.tenant_code.toUpperCase()}-HQ`, async (v) => Boolean(await rawPrisma.tbl_shop.findUnique({ where: { shop_code: v } })))
  const slug = await uniqueValue(`${tenant.tenant_code}hq`.slice(0, 40), async (v) => Boolean(await rawPrisma.tbl_shop.findUnique({ where: { login_slug: v } })))

  const hq = await rawPrisma.$transaction(async (tx) => {
    const hq = await tx.tbl_shop.create({
      data: { tenant_id: tenantId, shop_code: code, shop_name: `${tenant.business_name} (Head Office)`, login_slug: slug, is_head_office: true, email: tenant.owner_email, phone: tenant.owner_phone },
    })
    await tx.tbl_business_profile.create({
      data: { shop_id: hq.shop_id, company_name: profile?.company_name ?? tenant.business_name, email: profile?.email ?? tenant.owner_email, address: profile?.address ?? 'Update your address in Settings', phone: profile?.phone ?? tenant.owner_phone ?? '0', currency: profile?.currency ?? 'PKR' },
    })
    await tx.user.update({ where: { id: owner.id }, data: { shop_id: hq.shop_id, is_super_admin: true, flag: '1' } })
    await tx.tbl_theme_setting.updateMany({ where: { tenant_id: tenantId, setting_key: 'head_office_login_slug' }, data: { setting_value: slug } })
    await tx.tbl_subscription_event.create({ data: { tenant_id: tenantId, type: 'converted_multi_shop', message: `Head Office created (login /login/${slug}); owner moved up to it`, actor } })
    return hq
  })
  return { shop_id: hq.shop_id, login_slug: slug, previous_shop: first ? { shop_id: first.shop_id, login_slug: first.login_slug, shop_name: first.shop_name } : null }
}

/**
 * Keeps the account layout in step with the plan: a one-shop customer moved to a plan that allows several shops gets
 * a Head Office (owner moves up to it) so they can add branches themselves. Never converts back. Safe to call twice.
 */
export async function ensureLayoutForPlan(tenantId: number, actor: string): Promise<{ converted: boolean; headOfficeSlug?: string }> {
  const t = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId }, include: { plan: true } })
  if (!t?.plan || t.plan.max_shops === 1) return { converted: false }
  const hasHq = await rawPrisma.tbl_shop.count({ where: { tenant_id: tenantId, is_head_office: true } })
  if (hasHq) return { converted: false }
  const r: any = await convertToMultiShop(tenantId, actor)
  return { converted: true, headOfficeSlug: r?.headOfficeSlug ?? r?.login_slug }
}

/**
 * Undo a Head Office that is not being used: the account has ONE shop (plus the Head Office) and the Head Office has
 * no sales, purchases, stock, expenses, transfers or staff of its own. The owner goes back to logging in as the shop.
 */
export async function revertToSingleShop(tenantId: number, actor: string) {
  const tenant = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: tenantId } })
  if (!tenant) throw new Error('Customer not found')
  const shops = await rawPrisma.tbl_shop.findMany({ where: { tenant_id: tenantId }, orderBy: { shop_id: 'asc' } })
  const hqs = shops.filter((s) => s.is_head_office)
  const branches = shops.filter((s) => !s.is_head_office)
  if (hqs.length !== 1) throw new Error('This account has no Head Office.')
  if (branches.length !== 1 || branches[0].is_warehouse) throw new Error('You have more than one shop — keep the Head Office to manage them.')
  const hq = hqs[0], shop = branches[0]
  // anything that means the Head Office was really used → keep it
  const usedTables = ['tbl_order', 'tbl_purchase', 'tbl_expense', 'tbl_return', 'tbl_tailor_order', 'tbl_instalment_plan', 'tbl_grn', 'tbl_damage_product', 'tbl_purchase_batch', 'tbl_fbr_invoice', 'tbl_salary_entry', 'tbl_rest_ticket', 'tbl_cake_order', 'tbl_bake_batch']
  for (const t of usedTables) {
    const r: any[] = await rawPrisma.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${t}\` WHERE shop_id = ?`, hq.shop_id)
    if (Number(r[0]?.n || 0) > 0) throw new Error('The Head Office already has its own sales, purchases or records, so it cannot be removed automatically. Contact support.')
  }
  const moved = await rawPrisma.tbl_stock_transfer.count({ where: { OR: [{ from_shop_id: hq.shop_id }, { to_shop_id: hq.shop_id }] } })
  const stock = await rawPrisma.tbl_inventory.count({ where: { shop_id: hq.shop_id, product_quantity: { not: 0 } } })
  const staff = await rawPrisma.user.count({ where: { shop_id: hq.shop_id, NOT: { email: tenant.owner_email } } })
  if (moved || stock || staff) throw new Error('The Head Office has its own stock, transfers or staff, so it cannot be removed automatically. Contact support.')
  const owner = await rawPrisma.user.findFirst({ where: { tenant_id: tenantId, email: tenant.owner_email } })
  if (!owner) throw new Error('The owner login was not found.')
  const slug = shop.login_slug ?? ''
  await rawPrisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: owner.id }, data: { shop_id: shop.shop_id, is_super_admin: false, flag: '1' } })
    // the shop login made for the shop when the Head Office was added is no longer needed
    await tx.user.updateMany({ where: { tenant_id: tenantId, email: `${slug}@shop.local` }, data: { is_active: false } })
    await tx.tbl_theme_setting.updateMany({ where: { tenant_id: tenantId, setting_key: 'head_office_login_slug' }, data: { setting_value: slug } })
    // Head Office's own copies of per-shop settings and empty stock rows go
    for (const t of ['tbl_business_profile', 'tbl_inventory', 'tbl_product_price', 'tbl_printer_setting', 'tbl_fbr_setting', 'tbl_rest_setting'])
      await tx.$executeRawUnsafe(`DELETE FROM \`${t}\` WHERE shop_id = ?`, hq.shop_id)
    // lists it kept (customers, suppliers, categories, products, taxes, staff on payroll, logs…) move to the shop
    for (const t of ['tbl_customer', 'tbl_supplier', 'tbl_category', 'tbl_subcategory', 'tbl_product', 'tbl_tax', 'tbl_measurement_unit', 'tbl_tier_price', 'tbl_special_offer', 'tbl_ledger', 'tbl_activity_log', 'tbl_staff', 'tbl_rest_area', 'tbl_rest_table', 'tbl_rest_rider', 'tbl_warranty_claim'])
      await tx.$executeRawUnsafe(`UPDATE \`${t}\` SET shop_id = ? WHERE shop_id = ?`, shop.shop_id, hq.shop_id)
    await tx.tbl_shop.delete({ where: { shop_id: hq.shop_id } })
    await tx.tbl_subscription_event.create({ data: { tenant_id: tenantId, type: 'reverted_single_shop', message: `Unused Head Office removed; owner back on ${shop.shop_name} (/login/${slug})`, actor } })
  })
  return { login_slug: shop.login_slug, shop_name: shop.shop_name }
}
