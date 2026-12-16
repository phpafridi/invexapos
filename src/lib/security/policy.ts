import { settingNum, ensureSettings } from '../platformSettings'
import { passwordProblem } from './password'

/** Password rule with the platform owner's minimum length (Platform → Settings → Security). */
export async function checkPassword(pw: string, ctx: { email?: string | null; name?: string | null } = {}): Promise<string | null> {
  await ensureSettings()
  return passwordProblem(pw, { minLength: settingNum('PASSWORD_MIN_LENGTH', 8, 8, 64) }, ctx)
}
