import { createHmac, timingSafeEqual } from 'node:crypto'

/** Anti-bot checks for the public signup form: a hidden honeypot, a signed "form opened at" token, and a throwaway-email blocklist. */
const MIN_FILL_MS = 3_000          // humans cannot fill 5 fields in under 3 seconds
const MAX_AGE_MS = 2 * 60 * 60_000 // a form left open for 2 hours must be reloaded

const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com', 'trashmail.com', 'sharklasers.com', 'getnada.com', 'throwawaymail.com', 'maildrop.cc', 'dispostable.com'])

const key = () => process.env.NEXTAUTH_SECRET || 'dev-only-secret'
const sign = (ts: number) => createHmac('sha256', key()).update(`signup:${ts}`).digest('hex').slice(0, 32)

export function issueSignupToken(now = Date.now()): string { return `${now}.${sign(now)}` }

export type GuardResult = { ok: true } | { ok: false; reason: 'honeypot' | 'token' | 'too_fast' | 'expired' | 'disposable_email' }

export function checkSignup(input: { honeypot?: unknown; token?: unknown; email?: unknown }, now = Date.now()): GuardResult {
  if (input.honeypot) return { ok: false, reason: 'honeypot' }
  const m = /^(\d{10,15})\.([a-f0-9]{32})$/.exec(String(input.token || ''))
  if (!m) return { ok: false, reason: 'token' }
  const ts = Number(m[1])
  const a = Buffer.from(m[2]), b = Buffer.from(sign(ts))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'token' }
  if (now - ts < MIN_FILL_MS) return { ok: false, reason: 'too_fast' }
  if (now - ts > MAX_AGE_MS) return { ok: false, reason: 'expired' }
  const domain = String(input.email || '').split('@')[1]?.trim().toLowerCase()
  if (domain && DISPOSABLE.has(domain)) return { ok: false, reason: 'disposable_email' }
  return { ok: true }
}

export const GUARD_MESSAGES: Record<string, string> = {
  honeypot: 'Signup could not be completed.', token: 'Please reload the page and try again.', too_fast: 'That was quick — please try again.',
  expired: 'This form expired. Please reload the page and try again.', disposable_email: 'Please use your real business email address.',
}
