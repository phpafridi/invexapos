'use client'
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { printElementAs } from '@/lib/print/thermal'
import { FetchPlan, SetPlanStatus, LogManualReminder } from './actions'
import { ReceiveDialog } from './InstalmentsHome'
import { Page, StatusBadge, PrintRoot, pkr, dmy, FREQ } from './ui'

/** One instalment plan: schedule, payments, receive money, WhatsApp, print agreement / receipts. */
export default function PlanDetail({ planId }: { planId: number }) {
  const [p, setP] = useState<any>(null)
  const [err, setErr] = useState('')
  const [receiving, setReceiving] = useState(false)
  const [print, setPrint] = useState<{ kind: 'agreement' } | { kind: 'receipt'; paymentId: number } | null>(null)
  const load = useCallback(async () => { const r = await FetchPlan(planId); if (r.success) setP(r.data); else setErr(r.message) }, [planId])
  useEffect(() => { load() }, [load])
  // printer for "Instalment slip" in Settings → Printer (thermal by default)
  useEffect(() => { if (print) { const t = setTimeout(() => { void printElementAs('instalment', 'print-root', print.kind === 'agreement' ? 'Instalment agreement' : 'Instalment receipt').finally(() => setPrint(null)) }, 300); return () => clearTimeout(t) } }, [print])

  if (err) return <Page title="Instalment plan"><div className="ins-err">{err}</div></Page>
  if (!p) return <Page title="Instalment plan"><div className="ins-muted">Loading…</div></Page>
  const next = p.instalments.find((i: any) => i.owed > 0)
  const open = p.status === 'active' || p.status === 'defaulted'
  const changeStatus = async (status: 'active' | 'defaulted' | 'cancelled', ask: string) => {
    const reason = window.prompt(ask); if (reason === null) return
    const r = await SetPlanStatus(planId, status, reason); if (r.success) { toast.success('Saved'); load() } else toast.error(r.message)
  }

  return (
    <Page title={`${p.plan_no} — ${p.buyer_name}`} crumb="Sales → Instalments" actions={<>
      <Link className="ins-btn" href="/dashboard/instalments">← Recovery</Link>
      <button className="ins-btn" onClick={() => setPrint({ kind: 'agreement' })} data-testid="print-agreement"><i className="fa fa-print" /> Print agreement</button>
      {open && <button className="ins-btn green" onClick={() => setReceiving(true)} data-testid="plan-receive">Receive payment</button>}
    </>}>
      <div className="ins-stats no-print">
        <div className="ins-stat"><div className="l">Status</div><div className="n" style={{ fontSize: 16 }}><StatusBadge s={p.status} /></div></div>
        <div className="ins-stat"><div className="l">Total payable</div><div className="n">{pkr(p.total_payable)}</div></div>
        <div className="ins-stat"><div className="l">Paid so far</div><div className="n" style={{ color: '#166534' }}>{pkr(p.paid_total)}</div></div>
        <div className="ins-stat"><div className="l">Balance</div><div className="n" data-testid="plan-balance">{pkr(p.balance)}</div></div>
        <div className="ins-stat"><div className="l">Next due</div><div className="n" style={{ fontSize: 16 }}>{next ? <>{dmy(next.due)} · {pkr(next.owed)}</> : '—'}</div></div>
      </div>

      <div className="no-print" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))', gap: 16 }}>
        <div className="ins-card">
          <h3>Buyer</h3>
          <div><b>{p.buyer_name}</b> · {p.buyer_phone}</div>
          {p.buyer_cnic && <div>CNIC: {p.buyer_cnic}</div>}{p.buyer_email && <div>{p.buyer_email}</div>}{p.buyer_address && <div className="ins-muted">{p.buyer_address}</div>}
          {p.guarantor_name && <><h3 style={{ marginTop: 12 }}>Guarantor</h3><div><b>{p.guarantor_name}</b>{p.guarantor_phone && ` · ${p.guarantor_phone}`}</div>{p.guarantor_cnic && <div>CNIC: {p.guarantor_cnic}</div>}{p.guarantor_address && <div className="ins-muted">{p.guarantor_address}</div>}</>}
        </div>
        <div className="ins-card">
          <h3>Sale & terms</h3>
          <div>{p.item_summary}</div>
          <div className="ins-muted">Sale {p.order_number || '—'} · {dmy(p.created_at.slice(0, 10))} · by {p.created_by}</div>
          <div style={{ marginTop: 8, lineHeight: 1.8 }}>
            Cash price {pkr(p.cash_price)} · Down payment {pkr(p.down_payment)}<br />
            Markup {p.markup_type === 'percent' ? `${p.markup_value}%` : pkr(p.markup_value)} = {pkr(p.markup_amount)}<br />
            {p.instalment_count} × {FREQ[p.frequency].toLowerCase()} from {dmy(p.first_due_date)}<br />
            Late fee {p.late_fee_amount > 0 ? `${pkr(p.late_fee_amount)} after ${p.late_fee_after_days} days` : 'none'}
          </div>
          {p.notes && <div className="ins-muted" style={{ whiteSpace: 'pre-wrap', marginTop: 6 }}>{p.notes}</div>}
          <div style={{ marginTop: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {p.status === 'active' && <button className="ins-btn sm danger" onClick={() => changeStatus('defaulted', 'Mark as defaulted? Write a short note (e.g. "not answering since March"):')}>Mark defaulted</button>}
            {p.status === 'defaulted' && <button className="ins-btn sm" onClick={() => changeStatus('active', 'Re-open this plan? Note:')}>Re-open</button>}
            {open && <button className="ins-btn sm danger" onClick={() => changeStatus('cancelled', 'Cancel this plan (e.g. goods returned)? Reason:')}>Cancel plan</button>}
          </div>
        </div>
      </div>

      {p.items?.length > 0 && (
        <div className="ins-card no-print" data-testid="plan-items">
          <h3><i className="fa fa-shield" /> Goods &amp; warranty</h3>
          <table className="ins-table">
            <thead><tr><th>Item</th><th>Qty</th><th>IMEI / serial</th><th>Warranty / guarantee</th><th /></tr></thead>
            <tbody>{p.items.map((it: any) => (
              <tr key={it.order_details_id}>
                <td><b>{it.product_name}</b></td><td>{it.qty}</td><td>{it.serial_no || <span className="ins-muted">—</span>}</td>
                <td>{it.warranty_until
                  ? <><span>{String(it.warranty_label).charAt(0).toUpperCase() + String(it.warranty_label).slice(1)}</span> — till <b>{dmy(it.warranty_until)}</b>{' '}
                      {it.covered ? <span className="ins-badge" style={{ background: '#dcfce7', color: '#166534' }} data-testid="plan-warranty-ok">{it.days_left} days left</span> : <span className="ins-badge" style={{ background: '#fee2e2', color: '#991b1b' }}>expired</span>}
                      {it.warranty_terms && <div className="ins-muted">{it.warranty_terms}</div>}</>
                  : <span className="ins-muted">No warranty</span>}</td>
                <td style={{ textAlign: 'right' }}>{it.warranty_until && <Link className="ins-btn sm" href={`/dashboard/order-process/warranty/claims?line=${it.order_details_id}`} data-testid="plan-claim">Warranty claim</Link>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}

      <div className="ins-card no-print">
        <h3>Schedule</h3>
        <table className="ins-table" data-testid="schedule">
          <thead><tr><th>#</th><th>Due</th><th>Amount</th><th>Late fee</th><th>Paid</th><th>Balance</th><th>Status</th><th /></tr></thead>
          <tbody>{p.instalments.map((i: any) => (
            <tr key={i.instalment_id} style={{ background: i.late ? '#fff7f7' : undefined }}>
              <td>{i.seq}</td><td>{dmy(i.due)}{i.late && <div style={{ color: '#b91c1c', fontSize: 11, fontWeight: 600 }}>late</div>}</td>
              <td>{pkr(i.amount)}</td><td>{i.late_fee > 0 ? pkr(i.late_fee) : '—'}</td><td>{pkr(i.paid)}</td><td><b>{pkr(i.owed)}</b></td><td><StatusBadge s={i.status} /></td>
              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{i.whatsapp && open && <a className="ins-btn sm wa" href={i.whatsapp} target="_blank" rel="noreferrer" onClick={() => LogManualReminder(i.instalment_id)}><i className="fa fa-whatsapp" /> Remind</a>}
                {i.last_reminder_at && <div className="ins-muted">reminded {new Date(i.last_reminder_at).toLocaleDateString('en-GB')}</div>}</td>
            </tr>))}
          </tbody>
        </table>
      </div>

      <div className="ins-card no-print">
        <h3>Payments received</h3>
        <table className="ins-table">
          <thead><tr><th>Receipt</th><th>Date</th><th>Amount</th><th>How</th><th>By</th><th /></tr></thead>
          <tbody>
            {p.payments.length === 0 && <tr><td colSpan={6} className="ins-muted">No payments yet.</td></tr>}
            {p.payments.map((x: any) => <tr key={x.payment_id}><td>{x.receipt_no}</td><td>{new Date(x.received_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td><td><b>{pkr(x.amount)}</b></td><td>{x.method === 'down_payment' ? 'down payment' : x.method}{x.note && <div className="ins-muted">{x.note}</div>}</td><td>{x.received_by}</td>
              <td><button className="ins-btn sm" onClick={() => setPrint({ kind: 'receipt', paymentId: x.payment_id })}><i className="fa fa-print" /> Receipt</button></td></tr>)}
          </tbody>
        </table>
      </div>

      {receiving && <ReceiveDialog planId={planId} title={`${p.buyer_name} — ${p.plan_no}`} suggested={next?.owed ?? 0} maxHint={p.balance} onClose={() => setReceiving(false)}
        onDone={(receipt, paymentId) => { setReceiving(false); toast.success(`Payment received — receipt ${receipt}`); load().then(() => { if (window.confirm('Print the receipt now?')) setPrint({ kind: 'receipt', paymentId }) }) }} />}

      <PrintRoot>
        {print?.kind === 'agreement' && <Agreement p={p} />}
        {print?.kind === 'receipt' && <Receipt p={p} pay={p.payments.find((x: any) => x.payment_id === print.paymentId)} />}
      </PrintRoot>
    </Page>
  )
}

function Letterhead({ p }: { p: any }) {
  return <div style={{ textAlign: 'center', borderBottom: '2px solid #111', paddingBottom: 8, marginBottom: 12 }}>
    <div style={{ fontSize: 20, fontWeight: 700 }}>{p.business?.name}</div>
    <div style={{ fontSize: 12 }}>{[p.business?.address, p.business?.phone].filter((x: string) => x && x !== 'Update your address in Settings').join(' · ')}</div>
  </div>
}

function Agreement({ p }: { p: any }) {
  const line = { borderBottom: '1px solid #999', display: 'inline-block', minWidth: 180 }
  return (
    <div style={{ fontFamily: 'Arial, sans-serif', fontSize: 12.5, color: '#111', padding: 24, lineHeight: 1.55 }}>
      <Letterhead p={p} />
      <h2 style={{ textAlign: 'center', fontSize: 17, margin: '6px 0 14px' }}>INSTALMENT SALE AGREEMENT — {p.plan_no}</h2>
      <p>Date: {dmy(p.created_at.slice(0, 10))} &nbsp; · &nbsp; Sale no.: {p.order_number || '—'}</p>
      <table className="plain" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 10 }}><tbody>
        <tr><td style={{ width: '50%', verticalAlign: 'top', paddingRight: 12 }}><b>Buyer</b><br />{p.buyer_name}<br />Mobile: {p.buyer_phone}<br />CNIC: {p.buyer_cnic || '______________'}<br />{p.buyer_address}</td>
          <td style={{ verticalAlign: 'top' }}><b>Guarantor</b><br />{p.guarantor_name || '______________'}<br />Mobile: {p.guarantor_phone || '______________'}<br />CNIC: {p.guarantor_cnic || '______________'}<br />{p.guarantor_address}</td></tr>
      </tbody></table>
      {p.items?.length > 0 ? (<>
        <b>Goods</b>
        <table style={{ width: '100%', borderCollapse: 'collapse', margin: '4px 0 10px', fontSize: 11.5 }} border={1} cellPadding={4} data-testid="agreement-goods">
          <thead><tr><th style={{ textAlign: 'left' }}>Item</th><th>Qty</th><th>IMEI / serial no.</th><th>Warranty / guarantee</th></tr></thead>
          <tbody>{p.items.map((it: any) => <tr key={it.order_details_id}><td>{it.product_name}</td><td style={{ textAlign: 'center' }}>{it.qty}</td><td>{it.serial_no || '—'}</td>
            <td>{it.warranty_until ? <>{it.warranty_label} — till {dmy(it.warranty_until)}{it.warranty_terms ? <div style={{ fontSize: 10.5 }}>{it.warranty_terms}</div> : null}</> : 'None'}</td></tr>)}</tbody>
        </table>
      </>) : <p><b>Goods:</b> {p.item_summary}</p>}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: 10 }} border={1} cellPadding={5}><tbody>
        <tr><td>Cash price</td><td>{pkr(p.cash_price)}</td><td>Down payment received</td><td>{pkr(p.down_payment)}</td></tr>
        <tr><td>Markup</td><td>{p.markup_type === 'percent' ? `${p.markup_value}% = ` : ''}{pkr(p.markup_amount)}</td><td>Total payable</td><td><b>{pkr(p.total_payable)}</b></td></tr>
        <tr><td>Instalments</td><td>{p.instalment_count} × {FREQ[p.frequency].toLowerCase()}</td><td>Late fee</td><td>{p.late_fee_amount > 0 ? `${pkr(p.late_fee_amount)} if paid more than ${p.late_fee_after_days} days late` : 'None'}</td></tr>
      </tbody></table>
      <b>Payment schedule</b>
      <table style={{ width: '100%', borderCollapse: 'collapse', margin: '4px 0 12px', fontSize: 11.5 }} border={1} cellPadding={3}>
        <thead><tr><th>#</th><th>Due date</th><th>Amount</th><th>#</th><th>Due date</th><th>Amount</th></tr></thead>
        <tbody>{Array.from({ length: Math.ceil(p.instalments.length / 2) }, (_, r) => { const a = p.instalments[r], b = p.instalments[r + Math.ceil(p.instalments.length / 2)]; return <tr key={r}><td>{a.seq}</td><td>{dmy(a.due)}</td><td>{pkr(a.amount)}</td><td>{b?.seq ?? ''}</td><td>{b ? dmy(b.due) : ''}</td><td>{b ? pkr(b.amount) : ''}</td></tr> })}</tbody>
      </table>
      <ol style={{ paddingLeft: 18, fontSize: 11.5 }}>
        <li>The buyer will pay each instalment on or before its due date.</li>
        <li>If an instalment is late, the late fee above may be added.</li>
        <li>Ownership of the goods passes to the buyer when the total payable has been paid in full.</li>
        <li>The guarantor agrees to pay any amount the buyer fails to pay.</li>
        {p.items?.some((it: any) => it.warranty_until) && <li>Warranty / guarantee is as shown in the goods table, from the date of this agreement, and does not depend on the instalments. Bring this agreement or the sale number for a claim.</li>}
      </ol>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 46, gap: 20 }}>
        {['Buyer', 'Guarantor', `For ${p.business?.name}`].map((w) => <div key={w} style={{ textAlign: 'center', flex: 1 }}><span style={line} /><div>{w}</div></div>)}
      </div>
    </div>
  )
}

function Receipt({ p, pay }: { p: any; pay: any }) {
  if (!pay) return null
  return (
    <div style={{ fontFamily: 'Arial, sans-serif', fontSize: 13, color: '#111', padding: 24, maxWidth: 520 }}>
      <Letterhead p={p} />
      <h2 style={{ textAlign: 'center', fontSize: 16, margin: '4px 0 12px' }}>INSTALMENT PAYMENT RECEIPT</h2>
      <table className="plain" style={{ width: '100%', fontSize: 13 }} cellPadding={3}><tbody>
        <tr><td>Receipt no.</td><td><b>{pay.receipt_no}</b></td></tr>
        <tr><td>Date</td><td>{new Date(pay.received_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td></tr>
        <tr><td>Received from</td><td>{p.buyer_name} · {p.buyer_phone}</td></tr>
        <tr><td>Plan</td><td>{p.plan_no} — {p.item_summary}</td></tr>
        <tr><td>Amount</td><td style={{ fontSize: 18 }}><b>{pkr(pay.amount)}</b> ({pay.method === 'down_payment' ? 'down payment' : pay.method})</td></tr>
        <tr><td>Total paid so far</td><td>{pkr(p.paid_total)}</td></tr>
        <tr><td>Balance remaining</td><td><b>{pkr(p.balance)}</b></td></tr>
      </tbody></table>
      <div style={{ marginTop: 40, display: 'flex', justifyContent: 'space-between' }}><span>Received by: {pay.received_by}</span><span style={{ borderTop: '1px solid #999', paddingTop: 2 }}>Signature</span></div>
    </div>
  )
}
