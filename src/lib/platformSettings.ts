// Platform settings: everything that used to live only in .env can be set by the platform owner in the portal
// (Platform → Settings). A value saved there wins over .env; an empty value falls back to .env.
// Secrets are encrypted at rest (AES-256-GCM, key from NEXTAUTH_SECRET) and never returned to the browser.
//
// Read with setting('KEY') (sync, served from an in-memory copy refreshed every 20 s and right after a save).
// Server entry points that must see a just-saved value call `await ensureSettings()` first.
import { encryptSecret, decryptSecret } from './fbr/secret'

export type SettingDef = {
  key: string; group: string; label: string; help?: string; secret?: boolean
  type?: 'text' | 'number' | 'select' | 'email' | 'url' | 'bool'; options?: { value: string; label: string }[]
  placeholder?: string; validate?: (v: string) => string | null
}

const ENVS = [{ value: 'sandbox', label: 'Sandbox (testing)' }, { value: 'live', label: 'Live' }]

export const SETTING_DEFS: SettingDef[] = [
  // General
  { key: 'APP_URL', group: 'General', label: 'Public website address', type: 'url', placeholder: 'https://pos.example.com', help: 'Used in emails and payment return links. Must be https in production.',
    validate: v => (/^https?:\/\/[^\s/]+(:\d+)?$/i.test(v.replace(/\/+$/, '')) ? null : 'Enter a full address like https://pos.example.com (no path)') },
  { key: 'PLATFORM_LOGIN_SLUG', group: 'General', label: 'Your (platform owner) login address', placeholder: 'platform', help: 'You log in at /login/<this>. Change it to something only you know. The old address stops working at once — write the new one down.',
    validate: v => (/^[a-z0-9][a-z0-9-]{3,39}$/.test(v) ? null : '4–40 characters: small letters, numbers and dashes') },
  { key: 'APP_NAME', group: 'General', label: 'Product name', placeholder: 'Invexa', help: 'Shown on the signup page and in emails.' },
  { key: 'PLATFORM_ALERT_EMAIL', group: 'General', label: 'Your email for alerts', type: 'email', help: 'New signups, payment screenshots to check, failures.' },
  { key: 'SUPPORT_PHONE', group: 'General', label: 'Support WhatsApp / phone', placeholder: '03xx xxxxxxx', help: 'Shown to customers on the billing and demo-ended pages.' },
  { key: 'DEMO_HOURS', group: 'Demo & signup', label: 'Free trial for new signups (hours — 24 = 1 day)', type: 'number', placeholder: '24', help: 'What the home page and signup page show (e.g. “1-day free trial”). Choosing a plan on the home page skips the trial and goes straight to payment.', validate: v => (Number(v) >= 1 && Number(v) <= 24 * 60 ? null : 'Between 1 and 1440 hours') },
  { key: 'REALTIME_ENABLED', group: 'Live updates', label: 'Live updates (Socket.IO)', type: 'select', options: [{ value: 'true', label: 'On (every screen updates instantly)' }, { value: 'false', label: 'Off (screens update only when you reload or come back to the tab)' }], help: 'Every account uses it — kitchen, delivery, riders, alerts, payments, logouts. Nothing polls any more. Needs the invexa-realtime service running (see SAAS_SETUP.md §28 and §37).' },
  { key: 'REALTIME_PUBLIC_URL', group: 'Live updates', label: 'Address browsers connect to', placeholder: 'empty = same address as the app (nginx sends /socket.io/ to the service)', help: 'Only if you run the service on its own address, e.g. https://live.yourdomain.pk' },
  { key: 'REALTIME_INTERNAL_URL', group: 'Live updates', label: 'Address the app sends changes to', placeholder: 'http://127.0.0.1:3101' },
  { key: 'DEMO_MAX_SHOPS', group: 'Demo & signup', label: 'Shops a demo can have', type: 'number', placeholder: '2', help: 'A demo owner can add a second shop to try branches (Head Office is added for them).', validate: v => (Number(v) >= 1 && Number(v) <= 10 ? null : 'Between 1 and 10') },
  { key: 'DEMO_MAX_STAFF', group: 'Demo & signup', label: 'Staff logins a demo can add', type: 'number', placeholder: '4', help: 'Not counting the owner and the automatic shop logins.', validate: v => (Number(v) >= 0 && Number(v) <= 50 ? null : 'Between 0 and 50') },
  { key: 'SIGNUP_ENABLED', group: 'Demo & signup', label: 'Allow new signups', type: 'select', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No — only I add customers' }] },
  { key: 'DEFAULT_TRIAL_DAYS', group: 'Demo & signup', label: 'Trial days when you add a customer yourself', type: 'number', placeholder: '14', help: 'Only for customers you add under Customers → Add. Self-signups use the free trial length above.' },
  { key: 'SIGNUPS_PER_IP_HOUR', group: 'Demo & signup', label: 'Signups allowed per network per hour', type: 'number', placeholder: '5' },
  { key: 'BLOCKED_EMAIL_DOMAINS', group: 'Demo & signup', label: 'Extra blocked email domains', placeholder: 'spam.com, fake.pk', help: 'Comma separated. Throwaway-email sites are already blocked.' },
  { key: 'REQUIRE_EMAIL_VERIFY', group: 'Demo & signup', label: 'New customers must confirm their email', type: 'select', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], help: 'Only works when Email (SMTP) is set up.' },
  { key: 'DEFAULT_FBR', group: 'Demo & signup', label: 'Switch on FBR for new signups', type: 'select', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] },
  { key: 'DEFAULT_INSTALMENTS', group: 'Demo & signup', label: 'Switch on Instalments for new signups', type: 'select', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] },
  // Security
  { key: 'PASSWORD_MIN_LENGTH', group: 'Security', label: 'Minimum password length', type: 'number', placeholder: '8', validate: v => (Number(v) >= 8 && Number(v) <= 64 ? null : 'Between 8 and 64') },
  { key: 'LOGIN_MAX_FAILURES_EMAIL', group: 'Security', label: 'Wrong passwords before an account is locked', type: 'number', placeholder: '6', validate: v => (Number(v) >= 3 && Number(v) <= 50 ? null : 'Between 3 and 50') },
  { key: 'LOGIN_MAX_FAILURES_IP', group: 'Security', label: 'Wrong passwords from one network before it is locked', type: 'number', placeholder: '15', validate: v => (Number(v) >= 5 && Number(v) <= 500 ? null : 'Between 5 and 500') },
  { key: 'LOGIN_LOCK_MINUTES', group: 'Security', label: 'Lock time (minutes)', type: 'number', placeholder: '15', validate: v => (Number(v) >= 1 && Number(v) <= 1440 ? null : 'Between 1 and 1440') },
  { key: 'SESSION_HOURS', group: 'Security', label: 'Log people out after (hours)', type: 'number', placeholder: '8', validate: v => (Number(v) >= 1 && Number(v) <= 720 ? null : 'Between 1 and 720') },
  { key: 'REQUIRE_2FA_PLATFORM', group: 'Security', label: 'Two-step login required for me (platform owner)', type: 'select', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], help: 'Set it up first under “Your login” below.' },
  { key: 'REQUIRE_2FA_OWNERS', group: 'Security', label: 'Two-step login required for shop owners', type: 'select', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }], help: 'Owners without it are asked to set it up after logging in.' },
  { key: 'LOGIN_ALERT_EMAILS', group: 'Security', label: 'Email shop owners when someone logs in from a new network', type: 'select', options: [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] },
  // Customers (all accounts)
  { key: 'MAINTENANCE_MODE', group: 'All customers', label: 'Maintenance mode', type: 'select', options: [{ value: 'false', label: 'Off' }, { value: 'true', label: 'On — customers see a maintenance page' }] },
  { key: 'MAINTENANCE_MESSAGE', group: 'All customers', label: 'Maintenance message', placeholder: 'We are upgrading. Back in 30 minutes.' },
  { key: 'ANNOUNCEMENT', group: 'All customers', label: 'Announcement bar (shown to every customer)', placeholder: 'New: Restaurant module is live!', help: 'Leave empty for none.' },
  // Email
  { key: 'PLATFORM_SMTP_HOST', group: 'Email (SMTP)', label: 'SMTP server', placeholder: 'smtp.gmail.com' },
  { key: 'PLATFORM_SMTP_PORT', group: 'Email (SMTP)', label: 'Port', type: 'number', placeholder: '587' },
  { key: 'PLATFORM_SMTP_SECURE', group: 'Email (SMTP)', label: 'SSL', type: 'select', options: [{ value: 'false', label: 'STARTTLS (port 587)' }, { value: 'true', label: 'SSL (port 465)' }] },
  { key: 'PLATFORM_SMTP_USER', group: 'Email (SMTP)', label: 'Username', placeholder: 'you@gmail.com' },
  { key: 'PLATFORM_SMTP_PASSWORD', group: 'Email (SMTP)', label: 'Password / app password', secret: true },
  { key: 'PLATFORM_SMTP_FROM', group: 'Email (SMTP)', label: 'From', placeholder: 'Invexa <billing@example.com>' },
  // Gateways
  { key: 'EASYPAISA_ENV', group: 'Easypaisa (online)', label: 'Mode', type: 'select', options: ENVS },
  { key: 'EASYPAISA_STORE_ID', group: 'Easypaisa (online)', label: 'Store ID' },
  { key: 'EASYPAISA_ACCOUNT_NUMBER', group: 'Easypaisa (online)', label: 'Account number' },
  { key: 'EASYPAISA_HASH_KEY', group: 'Easypaisa (online)', label: 'Hash key (16 characters)', secret: true },
  { key: 'EASYPAISA_USERNAME', group: 'Easypaisa (online)', label: 'API username' },
  { key: 'EASYPAISA_PASSWORD', group: 'Easypaisa (online)', label: 'API password', secret: true },
  { key: 'JAZZCASH_ENV', group: 'JazzCash (online)', label: 'Mode', type: 'select', options: ENVS },
  { key: 'JAZZCASH_MERCHANT_ID', group: 'JazzCash (online)', label: 'Merchant ID' },
  { key: 'JAZZCASH_PASSWORD', group: 'JazzCash (online)', label: 'Password', secret: true },
  { key: 'JAZZCASH_INTEGRITY_SALT', group: 'JazzCash (online)', label: 'Integrity salt', secret: true },
  { key: 'SAFEPAY_ENV', group: 'Safepay (cards)', label: 'Mode', type: 'select', options: [{ value: 'sandbox', label: 'Sandbox (testing)' }, { value: 'production', label: 'Production' }] },
  { key: 'SAFEPAY_PUBLIC_KEY', group: 'Safepay (cards)', label: 'Public key' },
  { key: 'SAFEPAY_WEBHOOK_SECRET', group: 'Safepay (cards)', label: 'Webhook secret', secret: true },
  // Integrations & security
  { key: 'CRON_SECRET', group: 'Security & integrations', label: 'Cron secret', secret: true, help: 'The nightly jobs must send this. If you change it, update the crontab lines too.' },
  { key: 'TAILOR_STATUS_API_KEY', group: 'Security & integrations', label: 'Tailor status API key', secret: true },
  { key: 'PAYMENT_PROOF_DIR', group: 'Security & integrations', label: 'Folder for payment screenshots', placeholder: 'storage/payment-proofs', help: 'On the server. Include it in backups.' },
]

/** Only in .env: the app needs them before it can read the database. Shown read-only in the portal. */
export const SERVER_ONLY_KEYS = ['DATABASE_URL', 'NEXTAUTH_SECRET', 'NEXTAUTH_URL', 'REALTIME_PORT', 'REALTIME_HOST', 'QZ_CERTIFICATE_FILE', 'QZ_PRIVATE_KEY_FILE'] as const

const DEFS = new Map(SETTING_DEFS.map(d => [d.key, d]))
let cache = new Map<string, string>()
let loadedAt = 0
let loading: Promise<void> | null = null

export async function loadSettings(): Promise<void> {
  if (loading) return loading
  loading = (async () => {
    try {
      const { rawPrisma } = await import('./prisma')
      const rows = await rawPrisma.tbl_platform_setting.findMany()
      const next = new Map<string, string>()
      for (const r of rows) {
        const v = r.secret ? decryptSecret(r.value) : r.value
        if (v != null && v !== '') next.set(r.setting_key, v)
      }
      cache = next
      loadedAt = Date.now()
    } catch { /* table not migrated yet → .env only */ loadedAt = Date.now() }
    finally { loading = null }
  })()
  return loading
}

/** Make sure the in-memory copy is at most `maxAgeMs` old. */
export async function ensureSettings(maxAgeMs = 20_000): Promise<void> {
  if (Date.now() - loadedAt > maxAgeMs) await loadSettings()
}

/** Portal value, else .env, else ''. */
export function setting(key: string): string {
  const v = cache.get(key)
  if (v != null && v !== '') return v.trim()
  return (process.env[key] || '').trim()
}

export function settingSource(key: string): 'portal' | 'env' | 'none' {
  if (cache.has(key)) return 'portal'
  return process.env[key] ? 'env' : 'none'
}

export const platformLoginSlug = () => (setting('PLATFORM_LOGIN_SLUG') || 'platform').toLowerCase()

/** For the portal: every setting with where its value comes from; secrets are masked. */
export async function listSettings() {
  await loadSettings()
  return SETTING_DEFS.map(d => {
    const v = setting(d.key)
    return { ...d, validate: undefined, value: d.secret ? '' : v, isSet: Boolean(v), masked: d.secret && v ? '••••••' + v.slice(-3) : '', source: settingSource(d.key) }
  })
}

/** Saves the given keys. Empty string = remove from the portal (fall back to .env). Secret left blank = unchanged. */
export async function saveSettings(values: Record<string, string>, actor: string, opts: { clear?: string[] } = {}): Promise<{ saved: string[] }> {
  const { rawPrisma } = await import('./prisma')
  const saved: string[] = []
  for (const [key, raw] of Object.entries(values)) {
    const def = DEFS.get(key)
    if (!def) throw new Error(`Unknown setting ${key}`)
    const v = String(raw ?? '').trim()
    if (def.secret && v === '') continue // blank secret box = keep the current one
    if (v === '') { await rawPrisma.tbl_platform_setting.deleteMany({ where: { setting_key: key } }); saved.push(key); continue }
    if (def.validate) { const err = def.validate(v); if (err) throw new Error(`${def.label}: ${err}`) }
    if (def.type === 'number' && !Number.isFinite(Number(v))) throw new Error(`${def.label}: enter a number`)
    if (def.options && !def.options.some(o => o.value === v)) throw new Error(`${def.label}: pick one of the options`)
    const stored = def.secret ? encryptSecret(v) : v
    await rawPrisma.tbl_platform_setting.upsert({ where: { setting_key: key }, update: { value: stored, secret: Boolean(def.secret), updated_by: actor }, create: { setting_key: key, value: stored, secret: Boolean(def.secret), updated_by: actor } })
    saved.push(key)
  }
  for (const key of opts.clear || []) {
    if (!DEFS.has(key)) continue
    await rawPrisma.tbl_platform_setting.deleteMany({ where: { setting_key: key } }); saved.push(key)
  }
  await loadSettings()
  return { saved }
}

/** Number setting with default and bounds. */
export function settingNum(key: string, def: number, min = -Infinity, max = Infinity): number {
  const n = Number(setting(key))
  return Number.isFinite(n) && setting(key) !== '' ? Math.min(max, Math.max(min, n)) : def
}
export const settingOn = (key: string) => setting(key) === 'true'
