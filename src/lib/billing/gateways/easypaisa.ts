import { createCipheriv } from 'node:crypto'
import { env, type Gateway, type CallbackInput } from './types'

/**
 * Easypaisa (Easypay hosted checkout).
 * Env: EASYPAISA_STORE_ID, EASYPAISA_HASH_KEY (16 chars, AES-128), EASYPAISA_ACCOUNT_NUMBER,
 *      EASYPAISA_USERNAME, EASYPAISA_PASSWORD (for the server-side Transaction Inquiry), EASYPAISA_ENV=sandbox|live
 *
 * Checkout: redirect the customer to Easypay with an AES-encrypted merchantHashedReq.
 * Confirmation: we NEVER trust the browser return or the IPN body. Both only tell us WHICH order to
 * check; we then ask Easypaisa directly (inquire-transaction) and only a server-to-server answer of
 * PAID marks the payment paid. NOTE: endpoints/field names follow Easypaisa's documented Easypay v1
 * flow; verify against your merchant sandbox before going live.
 */
const HOST = {
  sandbox: { checkout: 'https://easypaystg.easypaisa.com.pk/easypay/Index.jsf', inquiry: 'https://easypaystg.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction' },
  live: { checkout: 'https://easypay.easypaisa.com.pk/easypay/Index.jsf', inquiry: 'https://easypay.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction' },
}
const hosts = () => (env('EASYPAISA_ENV') === 'live' ? HOST.live : HOST.sandbox)

export function easypaisaEncrypt(query: string, hashKey: string): string {
  const c = createCipheriv('aes-128-ecb', Buffer.from(hashKey, 'utf8'), null)
  return Buffer.concat([c.update(query, 'utf8'), c.final()]).toString('base64')
}

function expiry(): string {
  const d = new Date(Date.now() + 3 * 3600_000 + 5 * 3600_000) // +3h, shown in PKT
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())} ${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
}

export const easypaisaGateway: Gateway = {
  id: 'easypaisa',
  label: 'Easypaisa (wallet / card)',
  configured: () => Boolean(env('EASYPAISA_STORE_ID') && env('EASYPAISA_HASH_KEY') && env('EASYPAISA_ACCOUNT_NUMBER')),

  async createCheckout(input) {
    const postBackURL = `${input.baseUrl}/api/webhooks/easypaisa`
    const params: Record<string, string> = {
      amount: input.amount.toFixed(1),
      autoRedirect: '1',
      emailAddr: input.customer.email,
      expiryDate: expiry(),
      mobileNum: input.customer.phone || '',
      orderRefNum: input.reference,
      paymentMethod: '',
      postBackURL,
      storeId: env('EASYPAISA_STORE_ID'),
    }
    const query = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&')
    const merchantHashedReq = easypaisaEncrypt(query, env('EASYPAISA_HASH_KEY'))
    const url = new URL(hosts().checkout)
    for (const [k, v] of Object.entries(params)) if (v !== '') url.searchParams.set(k, v)
    url.searchParams.set('merchantHashedReq', merchantHashedReq)
    return { kind: 'redirect', url: url.toString() }
  },

  async verifyCallback(input: CallbackInput) {
    const body = new URLSearchParams(input.rawBody || '')
    const pick = (k: string) => input.query.get(k) || body.get(k) || ''
    const reference = pick('orderRefNum') || pick('orderRefNumber') || pick('orderId')
    if (!reference) return null

    const res = await fetch(hosts().inquiry, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Credentials: Buffer.from(`${env('EASYPAISA_USERNAME')}:${env('EASYPAISA_PASSWORD')}`).toString('base64'),
      },
      body: JSON.stringify({ orderId: reference, storeId: env('EASYPAISA_STORE_ID'), accountNum: env('EASYPAISA_ACCOUNT_NUMBER') }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null)
    if (!res || !res.ok) return null
    const data: any = await res.json().catch(() => null)
    if (!data) return null

    const status = String(data.transactionStatus ?? data.TransactionStatus ?? '').toUpperCase()
    const amount = Number(data.transactionAmount ?? data.TransactionAmount)
    return {
      reference,
      paid: status === 'PAID' && (data.responseCode === undefined || String(data.responseCode) === '0000'),
      amount: Number.isFinite(amount) ? amount : null,
      txnId: String(data.transactionId ?? data.TransactionId ?? reference),
      raw: data,
      browserReturn: input.method === 'GET' || (input.headers.get('accept') || '').includes('text/html'),
    }
  },
}
