import { createHmac, timingSafeEqual } from 'node:crypto'

/** Signed, expiring link token for confirming a customer's email:  <tenantId>.<expiresAtMs>.<sig> */
const TTL_MS = 48 * 60 * 60_000
const key = () => process.env.NEXTAUTH_SECRET || 'dev-only-secret'
const sig = (tenantId: number, exp: number) => createHmac('sha256', key()).update(`verify-email:${tenantId}:${exp}`).digest('hex').slice(0, 40)

export function issueVerifyToken(tenantId: number, now = Date.now()): string {
  const exp = now + TTL_MS
  return `${tenantId}.${exp}.${sig(tenantId, exp)}`
}

export type VerifyResult = { ok: true; tenantId: number } | { ok: false; reason: 'invalid' | 'expired' }

export function checkVerifyToken(token: unknown, now = Date.now()): VerifyResult {
  const m = /^(\d{1,9})\.(\d{10,15})\.([a-f0-9]{40})$/.exec(String(token || ''))
  if (!m) return { ok: false, reason: 'invalid' }
  const tenantId = Number(m[1]), exp = Number(m[2])
  const a = Buffer.from(m[3]), b = Buffer.from(sig(tenantId, exp))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'invalid' }
  if (now > exp) return { ok: false, reason: 'expired' }
  return { ok: true, tenantId }
}

/** Mail text for the confirmation link. */
export function verifyMessage(name: string, link: string) {
  return {
    subject: 'Confirm your email to start your free trial',
    text: `Assalam o Alaikum ${name},\n\nPlease confirm your email address to activate your account:\n${link}\n\nThis link works for 48 hours. If you did not sign up, ignore this email.\n`,
  }
}
