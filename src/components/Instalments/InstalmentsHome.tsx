'use client'
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { FetchRecovery, LogManualReminder, ReceiveInstalment, type DueRow } from './actions'
import { Page, pkr, dmy } from './ui'

type View = 'today' | 'overdue' | 'upcoming'

/** Recovery: what to collect today, what is late, what is coming — with Receive and WhatsApp on every row. */
export default function InstalmentsHome() {
  const [view, setView] = useState<View>('overdue')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState<DueRow[]>([])
  const [sum, setSum] = useState<{ receivable: number; overdue: number; dueToday: number; collectedMonth: number; activePlans: number } | null>(null)
  const [err, setErr] = useState('')
  const [pay, setPay] = useState<DueRow | null>(null)

  const load = useCallback(async () => {
    const r = await FetchRecovery(view, q)
    if (r.success) { setRows(r.data.rows); setSum(r.data.summary); setErr('') } else setErr(r.message)
  }, [view, q])
  useEffect(() => { load() }, [load])
  useEffect(() => { // open on "Due today" when there is something due today
    FetchRecovery('today').then((r) => { if (r.success && r.data.rows.length) setView('today') })
  }, [])

  return (
    <Page title="Instalments — Recovery" crumb="Sales" actions={<>
      <Link className="ins-btn primary" href="/dashboard/instalments/new"><i className="fa fa-plus" /> New instalment sale</Link>
      <Link className="ins-btn" href="/dashboard/instalments/plans"><i className="fa fa-list" /> All plans</Link>
      <Link className="ins-btn" href="/dashboard/instalments/settings"><i className="fa fa-cog" /> Reminders</Link>
    </>}>
      {err && <div className="ins-err">{err}</div>}
      {sum && <div className="ins-stats">
        <div className="ins-stat"><div className="l">Due today</div><div className="n">{pkr(sum.dueToday)}</div></div>
        <div className="ins-stat"><div className="l">Overdue</div><div className="n" style={{ color: sum.overdue > 0 ? '#b91c1c' : undefined }}>{pkr(sum.overdue)}</div></div>
        <div className="ins-stat"><div className="l">Total still to collect</div><div className="n">{pkr(sum.receivable)}</div></div>
        <div className="ins-stat"><div className="l">Collected this month</div><div className="n" style={{ color: '#166534' }}>{pkr(sum.collectedMonth)}</div></div>
        <div className="ins-stat"><div className="l">Running plans</div><div className="n">{sum.activePlans}</div></div>
      </div>}
      <div className="ins-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div className="ins-tabs" style={{ marginBottom: 0 }}>
            {([['today', 'Due today'], ['overdue', 'Overdue'], ['upcoming', 'Next 30 days']] as const).map(([k, l]) => <button key={k} className={`ins-tab ${view === k ? 'on' : ''}`} onClick={() => setView(k)} data-testid={`view-${k}`}>{l}</button>)}
          </div>
          <div className="ins-f" style={{ width: 260 }}><input placeholder="Search name, phone, CNIC, plan no." value={q} onChange={(e) => setQ(e.target.value)} /></div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="ins-table">
            <thead><tr><th>Buyer</th><th>Plan</th><th>Instalment</th><th>Due</th><th>To collect</th><th></th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={6} className="ins-muted" style={{ padding: 18, textAlign: 'center' }}>{view === 'overdue' ? 'Nothing overdue. 🎉' : view === 'today' ? 'Nothing due today.' : 'Nothing due in the next 30 days.'}</td></tr>}
              {rows.map((r) => (
                <tr key={r.instalment_id} data-testid="due-row">
                  <td><b>{r.buyer_name}</b><div className="ins-muted">{r.buyer_phone}</div></td>
                  <td><Link href={`/dashboard/instalments/${r.plan_id}`}>{r.plan_no}</Link></td>
                  <td>#{r.seq} of {r.count}{r.status === 'partial' && <div className="ins-muted">part paid</div>}</td>
                  <td>{dmy(r.due)}<div style={{ fontSize: 12, fontWeight: 600, color: r.days < 0 ? '#b91c1c' : r.days === 0 ? '#92400e' : '#6b7280' }}>{r.days < 0 ? `${-r.days} day${r.days === -1 ? '' : 's'} late` : r.days === 0 ? 'today' : `in ${r.days} day${r.days === 1 ? '' : 's'}`}</div></td>
                  <td><b>{pkr(r.owed)}</b>{r.late_fee > 0 && <div className="ins-muted">incl. late fee {pkr(r.late_fee)}</div>}</td>
                  <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                    {r.whatsapp && <a className="ins-btn sm wa" href={r.whatsapp} target="_blank" rel="noreferrer" onClick={() => LogManualReminder(r.instalment_id)}><i className="fa fa-whatsapp" /> Remind</a>}{' '}
                    <button className="ins-btn sm green" onClick={() => setPay(r)} data-testid="receive-btn">Receive</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {pay && <ReceiveDialog planId={pay.plan_id} title={`${pay.buyer_name} — ${pay.plan_no}`} suggested={pay.owed} onClose={() => setPay(null)} onDone={(receipt) => { setPay(null); toast.success(`Payment received — receipt ${receipt}`); load() }} />}
    </Page>
  )
}

export function ReceiveDialog({ planId, title, suggested, maxHint, onClose, onDone }: { planId: number; title: string; suggested: number; maxHint?: number; onClose: () => void; onDone: (receipt: string, paymentId: number) => void }) {
  const [amount, setAmount] = useState(String(suggested))
  const [method, setMethod] = useState('cash')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.35)', zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={onClose} className="no-print">
      <div className="ins-card" style={{ width: 400, maxWidth: '92vw' }} onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Receive payment">
        <h3>Receive payment</h3>
        <div className="ins-muted" style={{ marginBottom: 10 }}>{title}{maxHint !== undefined && <> · balance {pkr(maxHint)}</>}</div>
        {err && <div className="ins-err">{err}</div>}
        <div className="ins-f" style={{ marginBottom: 10 }}><label>Amount received (PKR)</label><input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus data-testid="receive-amount" /></div>
        <div className="ins-f" style={{ marginBottom: 10 }}><label>How</label>
          <select value={method} onChange={(e) => setMethod(e.target.value)}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="card">Card</option><option value="cheque">Cheque</option></select></div>
        <div className="ins-f" style={{ marginBottom: 12 }}><label>Note (optional)</label><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. TID, cheque no." /></div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="ins-btn green" disabled={busy || !(Number(amount) > 0)} data-testid="receive-confirm" onClick={async () => {
            setBusy(true); setErr('')
            const r = await ReceiveInstalment(planId, Number(amount), method, note)
            setBusy(false)
            if (r.success) onDone(r.data.receipt_no, r.data.payment_id); else setErr(r.message)
          }}>{busy ? 'Saving…' : 'Save payment'}</button>
          <button className="ins-btn" onClick={onClose}>Cancel</button>
        </div>
        <div className="ins-muted" style={{ marginTop: 8 }}>Applied to the oldest unpaid instalment first. Part payments are fine.</div>
      </div>
    </div>
  )
}
