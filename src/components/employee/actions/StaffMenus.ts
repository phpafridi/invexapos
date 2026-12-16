'use server'
// The permission list for the Add / Edit staff form: only what this account's business uses.
import { getShopScope } from '@/lib/getShopScope'
import { staffProfile, menusFor } from '@/lib/staffPermissions'
import type { NavItem } from '../constants/navigationMenus'

export async function getStaffMenus(): Promise<NavItem[]> {
  const scope = await getShopScope()
  return menusFor(await staffProfile(scope.tenantId))
}
