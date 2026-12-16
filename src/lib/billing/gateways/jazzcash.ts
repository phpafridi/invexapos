import { createHmac, timingSafeEqual } from 'node:crypto'
import { env, type Gateway, type CallbackInput } from './types'

/**
 * JazzCash — hosted "Page Redirection" checkout (card + mobile wallet).
 * Env: JAZZCASH_MERCHANT_ID, JAZZCASH_PASSWORD, JAZZCASH_INTEGRITY_SALT, JAZZCASH_ENV=sandbox|live
 * The customer is POSTed to JazzCash, pays, and JazzCash POSTs the result to our return URL with a
 * pp_SecureHash we recompute and compare. NOTE: field list follows JazzCash's v1.1 page-redirection
 * spec; verify against your merchant sandbox before going live.
 */
const ENDPOINT = {
  sandbox: 'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/',
  live: 'https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/',
}

/** HMAC-SHA256 over  salt & value1 & value2 ...  (values sorted by field name, empty values skipped), uppercase hex. */
export function jazzcashHash(fields: Record<string, string>, salt: string): string {
  const keys = Object.keys(fields).filter((k) => k !== 'pp_SecureHash' && fields[k] !== '' && fields[k] != null).sort()
  const message = [salt, ...keys.map((k) => fields[k])].join('&')
  return createHmac('sha256', salt).update(message).digest('hex').toUpperCase()
}

function stamp(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0')
  // JazzCash expects Pakistan time (UTC+5)
  const k = new Date(d.getTime() + 5 * 3600_000)
  return `${k.getUTCFullYear()}${p(k.getUTCMonth() + 1)}${p(k.getUTCDate())}${p(k.getUTCHours())}${p(k.getUTCMinutes())}${p(k.getUTCSeconds())}`
}

export const jazzcashGateway: Gateway = {
  id: 'jazzcash',
  label: 'JazzCash (wallet / card)',
  configured: () => Boolean(env('JAZZCASH_MERCHANT_ID') && env('JAZZCASH_PASSWORD') && env('JAZZCASH_INTEGRITY_SALT')),

  async createCheckout(input) {
    const now = new Date()
    const fields: Record<string, string> = {
      pp_Version: '1.1',
      pp_TxnType: 'MPAY',
      pp_Language: 'EN',
      pp_MerchantID: env('JAZZCASH_MERCHANT_ID'),
      pp_SubMerchantID: '',
      pp_Password: env('JAZZCASH_PASSWORD'),
      pp_BankID: 'TBANK',
      pp_ProductID: 'RETL',
      pp_TxnRefNo: input.reference,
      pp_Amount: String(Math.round(input.amount * 100)), // paisa
      pp_TxnCurrency: 'PKR',
      pp_TxnDateTime: stamp(now),
      pp_BillReference: input.reference,
      pp_Description: input.description.slice(0, 100),
      pp_TxnExpiryDateTime: stamp(new Date(now.getTime() + 3 * 3600_000)),
      pp_ReturnURL: `${input.baseUrl}/api/webhooks/jazzcash`,
      ppmpf_1: input.customer.phone || '',
      ppmpf_2: '', ppmpf_3: '', ppmpf_4: '', ppmpf_5: '',
    }
    fields.pp_SecureHash = jazzcashHash(fields, env('JAZZCASH_INTEGRITY_SALT'))
    return { kind: 'post_form', action: env('JAZZCASH_ENV') === 'live' ? ENDPOINT.live : ENDPOINT.sandbox, fields }
  },

  async verifyCallback(input: CallbackInput) {
    const salt = env('JAZZCASH_INTEGRITY_SALT')
    if (!salt) return null
    const params = new URLSearchParams(input.rawBody || '')
    input.query.forEach((v, k) => { if (!params.has(k)) params.set(k, v) })
    const fields: Record<string, string> = {}
    params.forEach((v, k) => { fields[k] = v })
    const given = (fields.pp_SecureHash || '').toUpperCase()
    if (!given || !fields.pp_TxnRefNo) return null
    const expected = jazzcashHash(fields, salt)
    const a = Buffer.from(given), b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    const paise = Number(fields.pp_Amount)
    return {
      reference: fields.pp_TxnRefNo,
      paid: fields.pp_ResponseCode === '000',
      amount: Number.isFinite(paise) ? paise / 100 : null,
      txnId: fields.pp_RetreivalReferenceNo || fields.pp_TxnRefNo || null,
      raw: fields,
      browserReturn: input.method === 'POST' && (input.headers.get('content-type') || '').includes('form'),
    }
  },
}
