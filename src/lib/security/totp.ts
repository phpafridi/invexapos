// Two-step login (TOTP, RFC 6238) — works with Google Authenticator, Microsoft Authenticator, Authy.
import { createHmac, randomBytes, createHash, timingSafeEqual } from 'node:crypto'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = ''
  for (const b of buf) { value = (value << 8) | b; bits += 8; while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5 } }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}
export function base32Decode(s: string): Buffer {
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0, value = 0; const out: number[] = []
  for (const c of clean) { value = (value << 5) | B32.indexOf(c); bits += 5; if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8 } }
  return Buffer.from(out)
}

export const newSecret = () => base32Encode(randomBytes(20))

export function totp(secret: string, at = Date.now(), step = 30, digits = 6): string {
  const counter = Math.floor(at / 1000 / step)
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter))
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest()
  const o = h[h.length - 1] & 15
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 10 ** digits).toString()
  return code.padStart(digits, '0')
}

/** Accepts the code for now and ±1 step (clock drift). */
export function verifyTotp(secret: string, code: string, at = Date.now()): boolean {
  const c = String(code || '').replace(/\s/g, '')
  if (!/^\d{6}$/.test(c)) return false
  for (const d of [-1, 0, 1]) {
    const exp = Buffer.from(totp(secret, at + d * 30_000)), got = Buffer.from(c)
    if (timingSafeEqual(exp, got)) return true
  }
  return false
}

export const otpauthUrl = (secret: string, account: string, issuer: string) =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`

const hashCode = (c: string) => createHash('sha256').update(c.replace(/[\s-]/g, '').toUpperCase()).digest('hex')

/** 8 one-time backup codes like "K7Q2-9XMD". Returns the codes (show once) and their hashes (store). */
export function newBackupCodes(n = 8) {
  const codes = Array.from({ length: n }, () => { const s = base32Encode(randomBytes(5)).slice(0, 8); return `${s.slice(0, 4)}-${s.slice(4)}` })
  return { codes, hashes: codes.map(hashCode) }
}

/** If `code` is one of the backup codes, returns the remaining hashes (that code used up); else null. */
export function useBackupCode(hashesJson: string | null | undefined, code: string): string[] | null {
  let list: string[] = []
  try { list = JSON.parse(hashesJson || '[]') } catch { return null }
  const h = hashCode(code)
  if (!list.includes(h)) return null
  return list.filter(x => x !== h)
}
