// Tell screens that something changed (they reload what they show) — a shop, a whole account, or one login.
// Fire-and-forget: never slows down or breaks the action that called it. No-op when live updates are off.
import { emitKey } from './token'

export type Topic = 'floor' | 'kitchen' | 'dispatch' | 'rider' | 'live' | 'alerts' | 'session' | 'billing' | 'sales' | 'stock'
export const ALL_TOPICS: Topic[] = ['floor', 'kitchen', 'dispatch', 'rider', 'live']

type Target = { shop_id?: number; tenant_id?: number; user_id?: string }
async function send(target: Target, topics: Topic[], ticket_id?: number) {
  const { setting } = await import('../platformSettings')
  if (setting('REALTIME_ENABLED') === 'false') return
  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) return
  const base = (setting('REALTIME_INTERNAL_URL') || 'http://127.0.0.1:3101').replace(/\/+$/, '')
  await fetch(`${base}/emit`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-invexa-key': emitKey(secret) },
    body: JSON.stringify({ ...target, topics, ticket_id: ticket_id ?? null }), signal: AbortSignal.timeout(1500),
  })
}
const post = (shopId: number, topics: Topic[], ticket_id?: number) => send({ shop_id: shopId }, topics, ticket_id)

/** Every screen of a customer account (plan, trial, payment, suspension changed → sessions refresh). */
export function notifyTenant(tenantId: number | null | undefined, topics: Topic[] = ['session', 'billing']): void {
  if (!tenantId) return
  send({ tenant_id: tenantId }, topics).catch(() => {})
}

/** One login's screens. */
export function notifyUser(userId: string | null | undefined, topics: Topic[] = ['session']): void {
  if (!userId) return
  send({ user_id: userId }, topics).catch(() => {})
}

export function notifyShop(shopId: number | null | undefined, topics: Topic[] = ALL_TOPICS, ticket_id?: number): void {
  if (!shopId) return
  post(shopId, topics, ticket_id).catch(() => { /* service down: screens catch up when you come back to them */ })
}

/** Same, finding the shop from the order (ticket). */
export function notifyTicket(ticket_id: number, topics: Topic[] = ALL_TOPICS): void {
  ;(async () => {
    const { rawPrisma } = await import('../prisma')
    const t = await rawPrisma.tbl_rest_ticket.findUnique({ where: { ticket_id }, select: { shop_id: true } })
    if (t) await post(t.shop_id, topics, ticket_id)
  })().catch(() => {})
}

/** Same, for the logged-in user's own shop. */
export function notifyMine(topics: Topic[] = ALL_TOPICS): void {
  ;(async () => {
    const { getShopScope, scopeShopIdForWrite } = await import('../getShopScope')
    await post(scopeShopIdForWrite(await getShopScope()), topics)
  })().catch(() => {})
}
