// Pure: login addresses (/login/<slug>). Safe to unit-test without a database.
export function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 40) || 'shop'
}

/** First choice for a login address from an email: its name part, letters and numbers only. */
export function slugBaseFromEmail(email: string): string {
  const [local = '', domain = ''] = email.trim().toLowerCase().split('@')
  const base = slugify(local.replace(/\+.*$/, '')) // "ali+shop@" → "ali"
  const site = slugify(domain.split('.')[0] || '')
  return base === 'shop' && site !== 'shop' ? `shop${site}`.slice(0, 40) : base
}
