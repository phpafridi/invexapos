// Shared by the Money server actions (expenses, salaries, profit & loss) — every business type has them.
import { getShopScope, scopeShopIdForWrite } from '@/lib/getShopScope'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { sessionHasPermission } from '@/lib/serverPermissions'

export type R<T> = { success: true; data: T } | { success: false; message: string }
export const fail = (e: unknown): { success: false; message: string } => ({ success: false, message: e instanceof Error ? e.message : String(e) })
export const num = (v: unknown) => Number(v ?? 0)
import { r2 } from './shared'
export { r2 }

/** Permission paths, with the older restaurant ones still honoured. */
export const MONEY_PERMS = {
  expenses: ['/dashboard/money/expenses', '/dashboard/restaurant/expenses'],
  salaries: ['/dashboard/money/salaries'],
  profit: ['/dashboard/money/profit-loss', '/dashboard/restaurant/profit-loss'],
} as const

export async function moneyCtx(perms: readonly string[]) {
  const scope = await getShopScope()
  const s = await getServerSession(authOptions)
  const name = (s?.user?.name || s?.user?.email || 'Staff') as string
  let ok = false
  for (const p of perms) if (await sessionHasPermission(p, 'admin')) { ok = true; break }
  if (!ok) throw new Error('You do not have permission for this. Ask the owner to allow it in Staff → Permissions → Money.')
  return { scope, shopId: scopeShopIdForWrite(scope), name, shopFilter: scope.isSuperAdmin ? {} : { shop_id: scope.shopId ?? -1 } }
}

export { EXPENSE_CATEGORIES, INGREDIENT_CATEGORIES, isIngredientCategory, salaryDue, thisMonthPk, todayPk } from './shared'
