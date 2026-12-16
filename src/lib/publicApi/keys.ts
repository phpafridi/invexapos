import { createHash, randomBytes } from 'node:crypto'

export const KEY_PREFIX = 'ivx_live_'

export function generateApiKey(): { plain: string; prefix: string; hash: string } {
  const plain = KEY_PREFIX + randomBytes(24).toString('hex') // 192 bits of entropy
  return { plain, prefix: plain.slice(0, KEY_PREFIX.length + 6), hash: hashApiKey(plain) }
}

export function hashApiKey(plain: string): string {
  return createHash('sha256').update(plain).digest('hex')
}

/** Accepts `Authorization: Bearer <key>` (preferred) or `X-API-Key: <key>`. Returns null if absent or not shaped like a key. */
export function extractApiKey(headers: Headers): string | null {
  const auth = headers.get('authorization') || ''
  const m = /^Bearer\s+(\S+)$/i.exec(auth)
  const candidate = m?.[1] ?? headers.get('x-api-key')?.trim() ?? ''
  return /^ivx_live_[a-f0-9]{48}$/.test(candidate) ? candidate : null
}
