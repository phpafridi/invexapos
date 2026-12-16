import type { Gateway } from './types'
import { manualGateway } from './manual'
import { jazzcashGateway } from './jazzcash'
import { easypaisaGateway } from './easypaisa'
import { safepayGateway } from './safepay'

export const GATEWAYS: Record<string, Gateway> = {
  manual: manualGateway,
  jazzcash: jazzcashGateway,
  easypaisa: easypaisaGateway,
  safepay: safepayGateway,
}

export function getGateway(id: string): Gateway | null {
  return GATEWAYS[id] ?? null
}

/** Gateways the checkout page should offer (only those with credentials configured). */
export function availableGateways() {
  return Object.values(GATEWAYS).filter((g) => g.configured()).map((g) => ({ id: g.id, label: g.label }))
}
