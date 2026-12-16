// Shared by the restaurant server actions (not itself a server action module, so nothing here is callable from the browser).
import { getShopScope, scopeShopIdForWrite } from '@/lib/getShopScope'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { sessionHasPermission } from '@/lib/serverPermissions'
import { assertRestaurantEnabled, assertKitchenEnabled, assertBakeryEnabled } from '@/lib/restaurant/guard'

export type R<T> = { success: true; data: T } | { success: false; message: string }
export const fail = (e: unknown): { success: false; message: string } => ({ success: false, message: e instanceof Error ? e.message : String(e) })
export const num = (v: unknown) => Number(v ?? 0)

/** Restaurant on + the user has one of the given permissions (Staff → permissions → Restaurant). Owners/admins have all. */
export async function restCtx(perm: string | string[], guard: 'restaurant' | 'kitchen' | 'bakery' = 'restaurant') {
  if (guard === 'kitchen') await assertKitchenEnabled()
  else if (guard === 'bakery') await assertBakeryEnabled()
  else await assertRestaurantEnabled()
  const scope = await getShopScope()
  const s = await getServerSession(authOptions)
  const name = (s?.user?.name || s?.user?.email || 'Staff') as string
  const userId = ((s?.user as { id?: string } | undefined)?.id) || ''
  const any = async (p: string) => sessionHasPermission(p, 'admin')
  const perms = Array.isArray(perm) ? perm : [perm]
  let ok = false
  for (const p of perms) if (await any(p)) { ok = true; break }
  if (!ok) throw new Error(`You do not have permission for this. Ask the owner to allow it in Staff → Permissions → ${guard === 'bakery' ? 'Bakery' : 'Restaurant'}.`)
  const canVoid = await any('action:restaurant-void')
  return { scope, shopId: scopeShopIdForWrite(scope), name, userId, admin: canVoid }
}

/** wa.me link with a ready message (Pakistani numbers 03xx… → 923xx…). */
export function whatsappUrl(phone: string, text: string): string | null {
  let d = String(phone || '').replace(/\D/g, '')
  if (d.startsWith('0')) d = '92' + d.slice(1)
  if (d.length < 10) return null
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`
}

/** Start of today in Pakistan time (the shop's business day). */
export function todayStartPk(now = new Date()): Date {
  const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(now)
  return new Date(`${d}T00:00:00+05:00`)
}
