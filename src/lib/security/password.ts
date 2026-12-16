// One password rule for every place a password is set (signup, reset, staff, platform owner).
const COMMON = new Set(['password', 'password1', 'password123', '12345678', '123456789', '1234567890', 'qwerty123', 'qwertyuiop', '11111111', '00000000',
  'abc12345', 'iloveyou', 'admin123', 'welcome1', 'pakistan', 'pakistan1', 'pakistan123', 'letmein1', '123123123', 'aa123456', 'asdf1234', '87654321', 'shop1234', 'invexa123'])

export type PasswordPolicy = { minLength: number }

/** null = OK, otherwise a message for the person. */
export function passwordProblem(pw: string, policy: PasswordPolicy, context: { email?: string | null; name?: string | null } = {}): string | null {
  const p = String(pw || '')
  const min = Math.max(8, Math.min(64, Math.floor(policy.minLength || 8)))
  if (p.length < min) return `Use at least ${min} characters.`
  if (p.length > 128) return 'Use at most 128 characters.'
  if (!/[a-zA-Z]/.test(p) || !/\d/.test(p)) return 'Use letters and numbers together (e.g. Lahore2026shop).'
  if (/^(.)\1+$/.test(p)) return 'That password is too easy to guess.'
  if (COMMON.has(p.toLowerCase())) return 'That password is too common — choose another.'
  const local = String(context.email || '').split('@')[0].toLowerCase()
  if (local.length >= 4 && p.toLowerCase().includes(local)) return 'Do not use your email in the password.'
  return null
}
