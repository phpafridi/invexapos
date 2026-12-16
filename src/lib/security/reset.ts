import { createHash, randomBytes } from 'node:crypto'
import { rawPrisma } from '../prisma'

export const RESET_MINUTES = 60
export const hashToken = (t: string) => createHash('sha256').update(String(t)).digest('hex')

/** New single-use reset link token for a user (older unused links of that user stop working). */
export async function issueResetToken(userId: string, ip: string): Promise<string> {
  const token = randomBytes(32).toString('base64url')
  await rawPrisma.tbl_password_reset.updateMany({ where: { user_id: userId, used_at: null }, data: { used_at: new Date() } })
  await rawPrisma.tbl_password_reset.create({ data: { token_hash: hashToken(token), user_id: userId, expires_at: new Date(Date.now() + RESET_MINUTES * 60_000), ip_address: ip.slice(0, 64) } })
  return token
}

/** The user a valid, unused, unexpired token belongs to, else null. */
export async function userForToken(token: string) {
  if (!/^[A-Za-z0-9_-]{30,60}$/.test(String(token || ''))) return null
  const row = await rawPrisma.tbl_password_reset.findUnique({ where: { token_hash: hashToken(token) } })
  if (!row || row.used_at || row.expires_at < new Date()) return null
  return rawPrisma.user.findUnique({ where: { id: row.user_id } })
}
