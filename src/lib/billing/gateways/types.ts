import { setting } from '../../platformSettings'
/**
 * One interface for every payment channel, so adding a gateway never touches billing logic.
 * A gateway only does two things: start a checkout, and turn an incoming callback into a
 * verified {reference, paid, amount}. Marking a payment paid (and extending the subscription)
 * is done once, centrally, in billing/service.ts.
 */
export type CheckoutInput = {
  reference: string        // our order id (<= 20 chars, alphanumeric)
  amount: number           // PKR, from the plan row on the server
  description: string
  customer: { email: string; phone?: string | null; name?: string | null }
  baseUrl: string          // public https origin of this app, no trailing slash
}

export type CheckoutAction =
  | { kind: 'redirect'; url: string }
  | { kind: 'post_form'; action: string; fields: Record<string, string> }
  | { kind: 'manual'; instructions: { title: string; lines: string[] }; accounts?: PayAccount[] }

export type VerifiedCallback = {
  reference: string
  paid: boolean            // true only for a confirmed, successful payment
  amount: number | null    // amount the gateway says it took (PKR); null if the gateway doesn't send one
  txnId: string | null
  raw: unknown             // stored on the payment row for disputes
  browserReturn: boolean   // true when this request is the customer's browser coming back (we redirect them)
}

export type CallbackInput = {
  method: string
  headers: Headers
  rawBody: string
  query: URLSearchParams
}

export interface Gateway {
  id: 'manual' | 'jazzcash' | 'easypaisa' | 'safepay'
  label: string
  /** true when the required env vars are present — the checkout page only lists configured gateways */
  configured(): boolean
  createCheckout(input: CheckoutInput): Promise<CheckoutAction>
  /** Verify authenticity (signature / server-to-server inquiry). Return null if the request is not genuine. */
  verifyCallback(input: CallbackInput): Promise<VerifiedCallback | null>
}

/** Platform setting (Platform → Settings) or, if not set there, the .env variable. */
export function env(name: string): string {
  return setting(name)
}

/** One of the platform owner's own accounts a customer can transfer money into. */
export type PayAccount = { id: number; kind: string; provider: string; account_title: string; account_number: string; iban: string | null; branch: string | null; instructions: string | null }
