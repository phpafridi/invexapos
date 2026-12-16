'use client'
import { useEffect, useState } from 'react'

type P = { product_id: number; product_name: string; product_code: string; expiration_date: string; inventories?: { product_quantity: number | string }[] }
type B = { batch_id: number; batch_number: string; product_name: string; product_code: string; qty_remaining: number; expiry_date: string; days_remaining: number }

/** Pharmacy: medicines that have expired or expire soon (product expiry and purchase batches). */
export default function ExpiryReport() {
  const [d, setD] = useState<{ expiring: P[]; expired: P[]; expiringBatches: B[]; expiredBatches: B[] } | null>(null)
  useEffect(() => { fetch('/api/alerts/expiry').then(r => r.json()).then(j => j.success && setD(j.data)) }, [])
  const days = (s: string) => Math.ceil((new Date(s).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000)
  const qty = (p: P) => Number(p.inventories?.[0]?.product_quantity ?? 0)
  const Table = ({ title, cls, rows }: { title: string; cls: string; rows: { name: string; code: string; batch?: string; date: string; d: number; qty: number }[] }) => (
    <div className={`box ${cls}`}>
      <div className="box-header with-border"><h3 className="box-title">{title} ({rows.length})</h3></div>
      <div className="box-body">{rows.length === 0 ? <p className="text-muted">None 👍</p> : (
        <table className="table table-condensed table-striped"><thead><tr><th>Medicine / product</th><th>Code</th><th>Batch</th><th>Expiry</th><th>Days</th><th>Stock</th></tr></thead>
          <tbody>{rows.sort((a, b) => a.d - b.d).map((r, i) => <tr key={i}><td>{r.name}</td><td>{r.code}</td><td>{r.batch || '—'}</td><td>{new Date(r.date).toLocaleDateString('en-GB')}</td><td><b>{r.d < 0 ? `${-r.d} ago` : r.d}</b></td><td>{r.qty}</td></tr>)}</tbody></table>
      )}</div>
    </div>
  )
  return (
    <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700 }} data-testid="expiry-report">
      {!d ? <p>Loading…</p> : (<>
        <Table title="Expired — remove from shelf" cls="box-danger" rows={[...d.expired.map(p => ({ name: p.product_name, code: p.product_code, date: p.expiration_date, d: days(p.expiration_date), qty: qty(p) })), ...d.expiredBatches.map(b => ({ name: b.product_name, code: b.product_code, batch: b.batch_number, date: b.expiry_date, d: b.days_remaining, qty: b.qty_remaining }))]} />
        <Table title="Expiring soon" cls="box-warning" rows={[...d.expiring.map(p => ({ name: p.product_name, code: p.product_code, date: p.expiration_date, d: days(p.expiration_date), qty: qty(p) })), ...d.expiringBatches.map(b => ({ name: b.product_name, code: b.product_code, batch: b.batch_number, date: b.expiry_date, d: b.days_remaining, qty: b.qty_remaining }))]} />
        <p className="help-block">Set the expiry date (and how many days before to warn) on each product, or enter batch numbers and expiry dates when you buy stock.</p>
      </>)}
    </div>
  )
}
