/**
 * Request-scoped tenant context.
 *
 * middleware.ts (the only place that sees the verified login token) stamps every matched
 * request with a SIGNED header `x-tenant-ctx: <tenantId>.<hmac>`. The tenant-scoped Prisma
 * client reads it back here. Because the header is signed with NEXTAUTH_SECRET, a client
 * cannot forge it, and middleware always overwrites whatever the client sent.
 *
 * Uses Web Crypto so the very same code runs in the Edge middleware and in Node.
 */
export const TENANT_HEADER = 'x-tenant-ctx'

function secret(): string {
  const s = process.env.NEXTAUTH_SECRET
  if (!s) throw new Error('NEXTAUTH_SECRET is not set')
  return s
}

async function hmacHex(message: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message))
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function signTenantHeader(tenantId: number): Promise<string> {
  return `${tenantId}.${await hmacHex(`tenant:${tenantId}`)}`
}

/** Returns the tenant id if the header is genuine, otherwise null. */
export async function verifyTenantHeader(value: string | null | undefined): Promise<number | null> {
  if (!value) return null
  const dot = value.indexOf('.')
  if (dot < 1) return null
  const id = Number(value.slice(0, dot))
  if (!Number.isInteger(id) || id <= 0) return null
  const expected = await hmacHex(`tenant:${id}`)
  const given = value.slice(dot + 1)
  if (given.length !== expected.length) return null
  let diff = 0
  for (let i = 0; i < given.length; i++) diff |= given.charCodeAt(i) ^ expected.charCodeAt(i)
  return diff === 0 ? id : null
}
