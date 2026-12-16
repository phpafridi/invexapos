'use server'
import { prisma } from '@/lib/prisma'
import { getShopScope, scopeShopIdForWrite, assertShopInTenant } from '@/lib/getShopScope'
import { sessionHasPermission } from '@/lib/serverPermissions'
import { cleanPayAccount, parsePayAccounts, oneDefaultPerMethod, type PayAccount } from '@/lib/payAccounts'

type R<T> = { success: true; data: T } | { success: false; message: string }

export async function getPayAccounts(): Promise<R<PayAccount[]>> {
  try {
    const shopId = scopeShopIdForWrite(await getShopScope())
    const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: shopId }, select: { pay_accounts: true } })
    return { success: true, data: parsePayAccounts(p?.pay_accounts) }
  } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) } }
}

/** For the sale screen (any signed-in staff): the accounts of the shop the sale is for. */
export async function getSaleAccounts(shopId?: number | null): Promise<R<PayAccount[]>> {
  try {
    const scope = await getShopScope()
    const sid = scope.isSuperAdmin && shopId ? await assertShopInTenant(shopId) : scopeShopIdForWrite(scope)
    const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: sid }, select: { pay_accounts: true } })
    return { success: true, data: parsePayAccounts(p?.pay_accounts) }
  } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) } }
}

export async function savePayAccounts(list: PayAccount[]): Promise<R<PayAccount[]>> {
  try {
    if (!(await sessionHasPermission('/dashboard/settings/business-profile', 'admin'))) throw new Error('Only the owner or manager can change payment accounts.')
    const shopId = scopeShopIdForWrite(await getShopScope())
    const clean = oneDefaultPerMethod((Array.isArray(list) ? list : []).map(cleanPayAccount).filter((a): a is PayAccount => a !== null).slice(0, 8))
    const p = await prisma.tbl_business_profile.findFirst({ where: { shop_id: shopId }, select: { business_profile_id: true } })
    if (!p) throw new Error('Save your shop details first.')
    await prisma.tbl_business_profile.update({ where: { business_profile_id: p.business_profile_id }, data: { pay_accounts: JSON.stringify(clean) } })
    return { success: true, data: clean }
  } catch (e) { return { success: false, message: e instanceof Error ? e.message : String(e) } }
}
