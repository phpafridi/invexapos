import { createHmac, timingSafeEqual } from 'node:crypto'
import { env, type Gateway, type CallbackInput } from './types'

/**
 * Safepay — cards, bank accounts and wallets (Pakistan).
 * Env: SAFEPAY_PUBLIC_KEY, SAFEPAY_WEBHOOK_SECRET, SAFEPAY_ENV=sandbox|production
 * Checkout: create a tracker token server-side, then redirect to Safepay's hosted page.
 * Confirmation: Safepay POSTs a webhook signed with HMAC-SHA512 (X-SFPY-SIGNATURE); we verify the
 * signature over the raw body. NOTE: follows Safepay's documented order/v1 + webhook flow; verify
 * against your Safepay sandbox before going live.
 */
const base = () => (env('SAFEPAY_ENV') === 'production' ? 'https://api.getsafepay.com' : 'https://sandbox.api.getsafepay.com')

export function safepaySign(rawBody: string, secret: string): string {
  return createHmac('sha512', secret).update(rawBody).digest('hex')
}

export const safepayGateway: Gateway = {
  id: 'safepay',
  label: 'Card / bank (Safepay)',
  configured: () => Boolean(env('SAFEPAY_PUBLIC_KEY') && env('SAFEPAY_WEBHOOK_SECRET')),

  async createCheckout(input) {
    const res = await fetch(`${base()}/order/v1/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client: env('SAFEPAY_PUBLIC_KEY'),
        amount: input.amount,
        currency: 'PKR',
        environment: env('SAFEPAY_ENV') === 'production' ? 'production' : 'sandbox',
      }),
      signal: AbortSignal.timeout(15_000),
    })
    if (!res.ok) throw new Error(`Safepay could not start the payment (${res.status})`)
    const data: any = await res.json()
    const token = data?.data?.token
    if (!token) throw new Error('Safepay did not return a payment token')
    const url = new URL(`${base()}/components`)
    url.searchParams.set('beacon', token)
    url.searchParams.set('env', env('SAFEPAY_ENV') === 'production' ? 'production' : 'sandbox')
    url.searchParams.set('order_id', input.reference)
    url.searchParams.set('source', 'custom')
    url.searchParams.set('redirect_url', `${input.baseUrl}/account/billing?paid=${input.reference}`)
    url.searchParams.set('cancel_url', `${input.baseUrl}/account/billing?cancelled=${input.reference}`)
    return { kind: 'redirect', url: url.toString() }
  },

  async verifyCallback(input: CallbackInput) {
    const secret = env('SAFEPAY_WEBHOOK_SECRET')
    const given = input.headers.get('x-sfpy-signature') || ''
    if (!secret || !given) return null
    const expected = safepaySign(input.rawBody, secret)
    const a = Buffer.from(given), b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null

    const body: any = JSON.parse(input.rawBody || '{}')
    const n = body?.data?.notification ?? body?.data ?? {}
    const reference = String(n?.metadata?.order_id ?? n?.order_id ?? '')
    if (!reference) return null
    const state = String(n?.state ?? n?.intent ?? '').toUpperCase()
    const amount = Number(n?.amount)
    return {
      reference,
      paid: state === 'PAID' || state === 'TRACKER_ENDED' || body?.type === 'payment:created',
      amount: Number.isFinite(amount) ? amount : null,
      txnId: String(n?.tracker ?? n?.token ?? body?.data?.token ?? reference),
      raw: body,
      browserReturn: false,
    }
  },
}
