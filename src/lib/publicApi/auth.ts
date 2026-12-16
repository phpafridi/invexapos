import { randomUUID } from 'node:crypto'
import { rawPrisma } from '../prisma'
import { computeAccess } from '../billing/access'
import { extractApiKey, hashApiKey } from './keys'
import { RateLimiter } from './rateLimit'
import { fail } from './respond'
import type { NextResponse } from 'next/server'

const perKey = new RateLimiter(120, 60_000)      // 120 requests / minute / key
const badAuthPerIp = new RateLimiter(20, 60_000) // stops key guessing

export type ApiContext = { tenantId: number; keyId: number; requestId: string; headers: Record<string, string> }

function ipOf(req: Request) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown'
}

/** Verifies the key, scope, rate limit and that the customer's subscription is active. Returns a ready error response otherwise. */
export async function authenticateApiKey(req: Request, scope: string): Promise<ApiContext | NextResponse> {
  const requestId: string = randomUUID()
  const ip = ipOf(req)

  const plain = extractApiKey(req.headers)
  if (!plain) {
    if (!badAuthPerIp.check(ip).allowed) return fail('rate_limited', 'Too many invalid requests. Try again later.', requestId, undefined, { 'Retry-After': '60' })
    const hasSomething = Boolean(req.headers.get('authorization') || req.headers.get('x-api-key'))
    return fail(hasSomething ? 'invalid_api_key' : 'missing_api_key', hasSomething ? 'The API key is not valid.' : 'Send your key as "Authorization: Bearer <key>".', requestId)
  }

  const key = await rawPrisma.tbl_api_key.findUnique({ where: { key_hash: hashApiKey(plain) } })
  if (!key || key.revoked_at) {
    if (!badAuthPerIp.check(ip).allowed) return fail('rate_limited', 'Too many invalid requests. Try again later.', requestId, undefined, { 'Retry-After': '60' })
    return fail('invalid_api_key', 'The API key is not valid or was revoked.', requestId)
  }
  if (!key.scopes.split(',').map((s) => s.trim()).includes(scope)) return fail('forbidden_scope', `This key does not have the "${scope}" permission.`, requestId)

  const rl = perKey.check(`key:${key.key_id}`)
  const rlHeaders = { 'X-RateLimit-Limit': '120', 'X-RateLimit-Remaining': String(rl.remaining) }
  if (!rl.allowed) return fail('rate_limited', 'Rate limit exceeded (120 requests per minute).', requestId, undefined, { ...rlHeaders, 'Retry-After': String(rl.retryAfterSec) })

  const tenant = await rawPrisma.tbl_tenant.findUnique({ where: { tenant_id: key.tenant_id } })
  if (!tenant || !computeAccess(tenant).allowed) return fail('subscription_inactive', 'This account\'s subscription is not active.', requestId, undefined, rlHeaders)

  if (scope.startsWith('tailor:') && !tenant.tailor_enabled) return fail('module_disabled', 'The Tailor module is not enabled for this account.', requestId, undefined, rlHeaders)

  // best-effort usage stamp, at most once a minute per key
  if (!key.last_used_at || Date.now() - key.last_used_at.getTime() > 60_000) {
    rawPrisma.tbl_api_key.update({ where: { key_id: key.key_id }, data: { last_used_at: new Date() } }).catch(() => {})
  }
  return { tenantId: key.tenant_id, keyId: key.key_id, requestId, headers: rlHeaders }
}
