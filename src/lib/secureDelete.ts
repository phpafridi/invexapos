// One gate for every "Delete" in the app. A delete only goes through when:
//   1. the person is signed in and their account is active;
//   2. they are the shop admin / owner — OR a staff member who was given that exact delete permission
//      (seeing a page is NOT enough to delete things on it);
//   3. they wrote a reason (kept in the Activity Log with who, when and what);
//   4. staff are not deleting in bulk (more than 20 deletes in 10 minutes is stopped — protects against
//      someone wiping data before leaving).
// Owners and managers can see every delete in Reports → Activity Log.
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getShopScope, type ShopScope } from '@/lib/getShopScope'
import { logActivity } from '@/lib/auditLog'

export const DELETE_BURST = 20
const BURST_MINUTES = 10

type SessUser = { email?: string; name?: string; flag?: string | null; is_super_admin?: boolean; is_active?: boolean; roles?: string[]; is_platform_admin?: boolean }

export type DeleteGate = { scope: ShopScope; email: string; name: string; reason: string; admin: boolean }

/**
 * @param perm  staff permission(s) that allow this delete, e.g. 'action:delete-customer'.
 *              Pass [] for things only the owner / shop admin may delete (settings, tax rules, printers…).
 */
export async function guardDelete(perm: string | string[], reason: unknown): Promise<DeleteGate> {
  const s = await getServerSession(authOptions)
  const u = s?.user as SessUser | undefined
  if (!u?.email || u.is_active === false) throw new Error('Please sign in again.')
  const admin = u.flag === '1' || Boolean(u.is_super_admin)
  const perms = Array.isArray(perm) ? perm : [perm]
  if (!admin) {
    const roles = u.roles || []
    if (!perms.length || !perms.some(p => roles.includes(p))) {
      throw new Error(perms.length
        ? 'You are not allowed to delete this. Only the owner, or staff given the "Delete" permission, can delete.'
        : 'Only the owner / shop admin can delete this.')
    }
  }
  const why = String(reason ?? '').replace(/\s+/g, ' ').trim()
  if (why.length < 3) throw new Error('Write the reason for deleting (at least 3 letters) — it is kept in the Activity Log.')
  if (!admin) {
    const since = new Date(Date.now() - BURST_MINUTES * 60_000)
    const recent = await prisma.tbl_activity_log.count({ where: { user_email: u.email, action: { endsWith: '.delete' }, created_at: { gte: since } } }).catch(() => 0)
    if (recent >= DELETE_BURST) throw new Error(`Too many deletes in a short time (${recent} in ${BURST_MINUTES} minutes). Wait a little, or ask the owner.`)
  }
  return { scope: await getShopScope(), email: u.email, name: u.name || u.email, reason: why.slice(0, 300), admin }
}

/** Writes the Activity Log line for a delete that went through. */
export async function logDelete(g: DeleteGate, entity: string, id: string | number, what: string, shopId?: number | null): Promise<void> {
  await logActivity({ action: `${entity}.delete`, entityType: entity, entityId: id, description: `Deleted ${what} — reason: ${g.reason}`, shopIdOverride: shopId ?? undefined })
}

/** True when the database refused the delete because other records (sales, purchases…) still point at it. */
export function isInUse(e: unknown): boolean {
  const m = String((e as { code?: string; message?: string })?.code || '') + ' ' + String((e as Error)?.message || '')
  return /P2003|P2014|foreign key|a foreign key constraint/i.test(m)
}

export type DeleteResult<T = undefined> = { success: true; data?: T } | { success: false; error: string }

/** Server actions must RETURN errors (a thrown message is hidden in production) — this wraps a delete. */
export async function asResult<T>(f: () => Promise<T>): Promise<DeleteResult<T>> {
  try { return { success: true, data: await f() } }
  catch (e) { return { success: false, error: (e as Error)?.message || 'Delete failed.' } }
}

/** The reason sent with a DELETE request (?reason=… or a JSON body { reason }). */
export async function reasonFrom(req: Request): Promise<string> {
  const q = new URL(req.url).searchParams.get('reason')
  if (q) return q
  try { const b = await req.clone().json(); return String(b?.reason ?? '') } catch { return '' }
}

/** For API routes: run the gate and turn a refusal into a 403 JSON answer. */
export async function guardDeleteRoute(req: Request, perm: string | string[]): Promise<DeleteGate | Response> {
  try { return await guardDelete(perm, await reasonFrom(req)) }
  catch (e) { return Response.json({ success: false, error: (e as Error).message }, { status: 403 }) }
}
