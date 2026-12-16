'use client'
import { netTotal } from '@/lib/refunds'

/** Sale amount after refunds: "Rs 5000" with "~~10000~~ − 5000" underneath when something was refunded. */
export default function NetAmount({ currency, grand, refunded }: { currency: string; grand: number; refunded?: number }) {
  const r = Number(refunded || 0)
  const fmt = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
  if (r <= 0) return <strong>{currency} {fmt(Number(grand))}</strong>
  return (
    <span data-testid="net-amount">
      <strong>{currency} {fmt(netTotal({ grand_total: grand, refunded_total: r }))}</strong>
      <div style={{ fontSize: 11, color: '#888', whiteSpace: 'nowrap' }}>
        <s>{fmt(Number(grand))}</s> <span style={{ color: '#d9403a' }}>− {fmt(r)}</span>
      </div>
    </span>
  )
}
