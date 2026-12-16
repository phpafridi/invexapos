// Short-lived tokens for the restaurant live-update service (realtime/server.js verifies them with the same secret).
// Format: base64url(JSON) + "." + base64url(HMAC-SHA256). Kept tiny on purpose — realtime/server.js has the same code.
import { createHash, createHmac, timingSafeEqual } from 'crypto'

export type RealtimeClaims = { u: string; t: number; s: number[]; exp: number }

const key = (secret: string) => createHash('sha256').update('invexa-realtime:' + secret).digest()
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url')

export function signRealtime(c: Omit<RealtimeClaims, 'exp'>, secret: string, ttlSec = 600, now = Date.now()): string {
  const body = b64(JSON.stringify({ ...c, exp: Math.floor(now / 1000) + ttlSec }))
  return `${body}.${b64(createHmac('sha256', key(secret)).update(body).digest())}`
}

export function verifyRealtime(token: string, secret: string, now = Date.now()): RealtimeClaims | null {
  const [body, sig] = String(token || '').split('.')
  if (!body || !sig) return null
  const want = createHmac('sha256', key(secret)).update(body).digest()
  const got = Buffer.from(sig, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  try {
    const c = JSON.parse(Buffer.from(body, 'base64url').toString()) as RealtimeClaims
    if (!c || typeof c.exp !== 'number' || c.exp * 1000 < now || !Array.isArray(c.s)) return null
    return c
  } catch { return null }
}

/** Key the app uses to tell the live-update service "shop X changed" (never sent to browsers). */
export const emitKey = (secret: string) => createHash('sha256').update('invexa-realtime-emit:' + secret).digest('hex')
