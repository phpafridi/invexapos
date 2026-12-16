'use client'
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { FetchPlans } from './actions'
import { Page, StatusBadge, pkr, dmy } from './ui'

export default function InstalmentPlans() {
  const [rows, setRows] = useState<any[]>([])
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('active')
  const [err, setErr] = useState('')
  const load = useCallback(async () => { const r = await FetchPlans(q, status); if (r.success) setRows(r.data); else setErr(r.message) }, [q, status])
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t) }, [load])
  return (
    <Page title="All instalment plans" crumb="Sales → Instalments" actions={<><Link className="ins-btn" href="/dashboard/instalments">← Recovery</Link><Link className="ins-btn primary" href="/dashboard/instalments/new"><i className="fa fa-plus" /> New instalment sale</Link></>}>
      {err && <div className="ins-err">{err}</div>}
      <div className="ins-card">
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 10 }}>
          <div className="ins-tabs" style={{ marginBottom: 0 }}>{[['active', 'Running'], ['defaulted', 'Defaulted'], ['completed', 'Completed'], ['cancelled', 'Cancelled'], ['all', 'All']].map(([k, l]) => <button key={k} className={`ins-tab ${status === k ? 'on' : ''}`} onClick={() => setStatus(k)}>{l}</button>)}</div>
          <div className="ins-f" style={{ width: 260 }}><input placeholder="Search name, phone, CNIC, plan no." value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <div style={{ overflowX: 'auto' }}><table className="ins-table">
          <thead><tr><th>Plan</th><th>Buyer</th><th>Goods</th><th>Total</th><th>Paid</th><th>Balance</th><th>Next due</th><th>Status</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="ins-muted" style={{ textAlign: 'center', padding: 16 }}>No plans.</td></tr>}
            {rows.map((r) => <tr key={r.plan_id}>
              <td><Link href={`/dashboard/instalments/${r.plan_id}`}><b>{r.plan_no}</b></Link><div className="ins-muted">{dmy(r.created_at.slice(0, 10))}</div></td>
              <td>{r.buyer_name}<div className="ins-muted">{r.buyer_phone}</div></td>
              <td style={{ maxWidth: 220 }}>{r.item_summary}</td><td>{pkr(r.total_payable)}</td>
              <td>{r.paid_count}/{r.count}</td><td><b>{pkr(r.balance)}</b></td>
              <td>{r.next_due ? <span style={{ color: r.overdue ? '#b91c1c' : undefined, fontWeight: r.overdue ? 600 : 400 }}>{dmy(r.next_due)}{r.overdue && ' (late)'}</span> : '—'}</td>
              <td><StatusBadge s={r.status} /></td>
            </tr>)}
          </tbody>
        </table></div>
      </div>
    </Page>
  )
}
