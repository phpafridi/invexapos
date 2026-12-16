'use client'
// Warranty Check: find a sold item by IMEI / serial, invoice number or the customer's phone → sold when, to whom,
// warranty / guarantee left, and start a claim. Claims are on the Warranty Claims screen.
import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { SearchWarranty, type WarrantyHit } from './actions/warranty'
import { ClaimForm } from './WarrantyClaims'

const dmy = (s: string) => new Date(s).toLocaleDateString('en-GB')
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)

export function WarrantyBadge({ h }: { h: Pick<WarrantyHit, 'refunded' | 'in_warranty' | 'days_left' | 'warranty_until' | 'warranty_label'> }) {
  if (h.refunded) return <span className="label label-default">Returned / refunded</span>
  if (h.in_warranty === null) return <span className="text-muted">No warranty</span>
  return h.in_warranty
    ? <span className="label label-success" data-testid="wc-covered">{cap(h.warranty_label || 'warranty')} — {h.days_left} days left (till {dmy(h.warranty_until!)})</span>
    : <span className="label label-danger" data-testid="wc-expired">{cap(h.warranty_label || 'warranty')} ended on {dmy(h.warranty_until!)}</span>
}

export default function WarrantyCheck() {
  const router = useRouter()
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<WarrantyHit[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [claimFor, setClaimFor] = useState<WarrantyHit | null>(null)
  const go = async (e?: React.FormEvent) => {
    e?.preventDefault(); setBusy(true)
    try { const r = await SearchWarranty(q); if (r.success) setRows(r.data); else toast.error(r.message) } finally { setBusy(false) }
  }
  return (
    <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700 }}>
      <div className="box box-primary">
        <div className="box-header with-border" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h3 className="box-title"><i className="fa fa-shield" /> Warranty Check</h3>
          <Link href="/dashboard/order-process/warranty/claims" className="btn btn-default btn-sm" style={{ marginLeft: 'auto' }} data-testid="goto-claims"><i className="fa fa-wrench" /> Warranty Claims</Link>
        </div>
        <div className="box-body">
          <form onSubmit={go} className="input-group" style={{ maxWidth: 620 }}>
            <input className="form-control input-lg" autoFocus placeholder="IMEI / serial, invoice number, or customer phone" value={q} onChange={e => setQ(e.target.value)} data-testid="serial-search" />
            <span className="input-group-btn"><button className="btn btn-primary btn-lg" disabled={busy || q.replace(/\s/g, '').length < 3} data-testid="serial-go">Check</button></span>
          </form>
          <p className="help-block">Works for every sale and instalment sale with a warranty / guarantee or a serial number.</p>
          {rows && rows.length === 0 && <p className="text-muted" style={{ marginTop: 14 }}>Nothing found. Check the number, or <a href="#" onClick={e => { e.preventDefault(); setClaimFor({} as WarrantyHit) }}>register a claim by hand</a> for an item sold before you used this system.</p>}
          {rows && rows.length > 0 && (
            <div className="table-responsive">
              <table className="table table-striped" style={{ marginTop: 14 }} data-testid="serial-results">
                <thead><tr><th>Item</th><th>IMEI / Serial</th><th>Sold on</th><th>Customer</th><th>Warranty / guarantee</th><th>Sale</th><th /></tr></thead>
                <tbody>{rows.map(r => (
                  <tr key={r.order_details_id} data-testid="wc-row">
                    <td><b>{r.product_name}</b>{r.warranty_terms && <div className="text-muted" style={{ fontSize: 11.5 }}>{r.warranty_terms}</div>}</td>
                    <td>{r.serial_no ? <b>{r.serial_no}</b> : <span className="text-muted">—</span>}</td>
                    <td>{dmy(r.order_date)}</td>
                    <td>{r.customer_name}<br /><small>{r.customer_phone}</small></td>
                    <td><WarrantyBadge h={r} /></td>
                    <td><Link href={`/dashboard/order-process/invoice/${r.order_id}?isOrder=true`}>{r.order_number}</Link>{r.instalment_plan && <div><small className="label label-info">instalment {r.instalment_plan}</small></div>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.open_claim
                        ? <Link href={`/dashboard/order-process/warranty/claims?q=${encodeURIComponent(r.open_claim)}`} className="btn btn-xs btn-warning">Claim {r.open_claim} open</Link>
                        : !r.refunded && <button className="btn btn-xs btn-primary" data-testid="wc-claim" onClick={() => setClaimFor(r)}><i className="fa fa-wrench" /> Register claim</button>}
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {claimFor && <ClaimForm line={claimFor.order_details_id ? claimFor : null} onClose={() => setClaimFor(null)} onDone={c => { setClaimFor(null); toast.success(`Claim ${c.claim_no} registered`); router.push(`/dashboard/order-process/warranty/claims?q=${encodeURIComponent(c.claim_no)}&print=${c.claim_id}`) }} />}
    </div>
  )
}
