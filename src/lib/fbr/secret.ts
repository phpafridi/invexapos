import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

/**
 * The FBR access token is a credential for the customer's tax account, so it is never stored in plain text.
 * AES-256-GCM, key derived from NEXTAUTH_SECRET (changing that secret makes stored tokens unreadable —
 * the shop simply re-enters its token). Format: v1.<iv>.<tag>.<ciphertext>, all base64url.
 */
function key(): Buffer {
  const s = process.env.NEXTAUTH_SECRET
  if (!s || s.length < 16) throw new Error('NEXTAUTH_SECRET is not set')
  return createHash('sha256').update('invexa-fbr-token:' + s).digest()
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), ct.toString('base64url')].join('.')
}

export function decryptSecret(blob: string | null | undefined): string | null {
  if (!blob) return null
  try {
    const [v, iv, tag, ct] = blob.split('.')
    if (v !== 'v1' || !iv || !tag || !ct) return null
    const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'))
    d.setAuthTag(Buffer.from(tag, 'base64url'))
    return Buffer.concat([d.update(Buffer.from(ct, 'base64url')), d.final()]).toString('utf8')
  } catch {
    return null
  }
}

/** Shown in the settings screen instead of the token: last 4 characters only. */
export function maskSecret(plain: string | null): string {
  if (!plain) return ''
  return plain.length <= 4 ? '••••' : '••••••••' + plain.slice(-4)
}
