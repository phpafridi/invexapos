import { env, type Gateway, type PayAccount } from './types'

/**
 * Bank transfer / Easypaisa / JazzCash wallet transfer into the platform owner's own accounts.
 * The customer pays outside the app, uploads a screenshot, and the platform owner confirms it (Platform → Payments).
 * Accounts are managed on the platform screen; the old PAY_* .env values still work as a fallback.
 */
export async function activePayAccounts(): Promise<PayAccount[]> {
  try {
    const { rawPrisma } = await import('../../prisma')
    const rows = await rawPrisma.tbl_payment_account.findMany({ where: { is_active: true }, orderBy: [{ sort_order: 'asc' }, { payment_account_id: 'asc' }] })
    const list: PayAccount[] = rows.map((r) => ({ id: r.payment_account_id, kind: r.kind, provider: r.provider, account_title: r.account_title, account_number: r.account_number, iban: r.iban, branch: r.branch, instructions: r.instructions }))
    if (list.length) return list
  } catch (e) {
    console.error('payment accounts could not be read, using .env fallback:', e instanceof Error ? e.message : e)
  }
  // fallback: accounts written in .env
  const fb: PayAccount[] = []
  if (env('PAY_BANK_IBAN') || env('PAY_BANK_NAME')) fb.push({ id: -1, kind: 'bank', provider: env('PAY_BANK_NAME') || 'Bank', account_title: env('PAY_BANK_TITLE') || '', account_number: env('PAY_BANK_IBAN') || '', iban: null, branch: null, instructions: null })
  if (env('PAY_EASYPAISA_NUMBER')) fb.push({ id: -2, kind: 'easypaisa', provider: 'Easypaisa', account_title: env('PAY_BANK_TITLE') || '', account_number: env('PAY_EASYPAISA_NUMBER')!, iban: null, branch: null, instructions: null })
  if (env('PAY_JAZZCASH_NUMBER')) fb.push({ id: -3, kind: 'jazzcash', provider: 'JazzCash', account_title: env('PAY_BANK_TITLE') || '', account_number: env('PAY_JAZZCASH_NUMBER')!, iban: null, branch: null, instructions: null })
  return fb
}

export const manualGateway: Gateway = {
  id: 'manual',
  label: 'Bank transfer / Easypaisa / JazzCash (send screenshot)',
  configured: () => true,
  async createCheckout(input) {
    const accounts = await activePayAccounts()
    const lines: string[] = []
    if (!accounts.length) lines.push('Payment accounts have not been added yet. Please contact support.')
    lines.push(`Amount: PKR ${input.amount.toLocaleString('en-PK')}`)
    lines.push(`Write this reference in the transfer note: ${input.reference}`)
    lines.push('After paying, upload the screenshot below. You will get an email as soon as we confirm it.')
    return { kind: 'manual', instructions: { title: 'Pay by transfer', lines }, accounts }
  },
  // Manual payments have no callback; they are confirmed by the platform owner.
  async verifyCallback() {
    return null
  },
}
