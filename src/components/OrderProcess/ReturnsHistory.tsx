'use client'
// Invoices → Returns & Exchanges → History. Every refund and exchange between two dates: what came back,
// what went out in exchange, how much money was refunded and how — one dated row per return, plus
// day-by-day, by-product and by-method summaries. Printable and exportable to CSV.
import React, { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { FetchReturnsHistory, type ReturnsHistory as History } from './actions/ReturnsHistory'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import { printElementAs } from '@/lib/print/thermal'

const css = `
.rh{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#111827}
.rh-card{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:16px 18px;margin-bottom:14px}
.rh-card h3{font-size:15px;font-weight:800;margin:0 0 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.rh-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;align-items:end}
.rh-filters label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:#374151;margin:0}
.rh-in{height:42px;border:1px solid #d1d5db;border-radius:9px;padding:0 12px;font-size:14px;background:#fff;width:100%;box-sizing:border-box}
.rh-btn{height:42px;border:0;border-radius:9px;background:#4f46e5;color:#fff;font-weight:700;padding:0 16px;cursor:pointer;font-size:14px;white-space:nowrap}
.rh-btn.ghost{background:#fff;color:#111827;border:1px solid #d1d5db}
.rh-btn:disabled{opacity:.55;cursor:not-allowed}
.rh-quick{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
.rh-quick button{border:1px solid #d1d5db;background:#fff;border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600;cursor:pointer}
.rh-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px}
.rh-kpi{border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px;background:#f9fafb}
.rh-kpi .l{font-size:11px;font-weight:700;color:#4b5563;text-transform:uppercase;letter-spacing:.4px}
.rh-kpi .v{font-size:20px;font-weight:800;margin-top:2px}
.rh-kpi .s{font-size:12px;color:#4b5563}
.rh-tw{overflow-x:auto;border:1px solid #e5e7eb;border-radius:10px}
.rh-t{width:100%;border-collapse:collapse;font-size:13px;min-width:900px}
.rh-t th{background:#f1f5f9;padding:8px 10px;text-align:left;font-size:12px;font-weight:700;color:#1f2937;white-space:nowrap;vertical-align:bottom}
.rh-t td{padding:7px 10px;border-top:1px solid #e5e7eb;vertical-align:top;text-align:left}
.rh-t td.r,.rh-t th.r{text-align:right;white-space:nowrap}
.rh-t td.nw{white-space:nowrap}
.rh-t tfoot td{background:#f8fafc;font-weight:800;border-top:2px solid #1f2937}
.rh-t .it{display:block;white-space:nowrap;font-size:12px;line-height:1.6}
.rh-t .it small{color:#4b5563}
.rh-tag{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:2px 9px}
.rh-tag.refund{background:#fee2e2;color:#991b1b}.rh-tag.exchange{background:#dbeafe;color:#1e40af}
.rh-empty{color:#4b5563;font-size:13px;padding:18px 4px;text-align:center}
.rh-grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:14px}
@media print{.rh-noprint{display:none!important}.rh-t{min-width:0}}
`
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const today = () => ymd(new Date())
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d) }
const monthStart = () => today().slice(0, 8) + '01'
const fmtDate = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }
const fmtDay = (s: string) => { const d = new Date(s + 'T00:00:00'); return isNaN(+d) ? s : d.toLocaleDateString(undefined, { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) }
const q3 = (n: number) => (+n.toFixed(3)).toLocaleString(undefined, { maximumFractionDigits: 3 })

export default function ReturnsHistory() {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [type, setType] = useState<'all' | 'payment' | 'exchange'>('all')
  const [q, setQ] = useState('')
  const [data, setData] = useState<History | null>(null)
  const [busy, setBusy] = useState(false)
  const [cur, setCur] = useState('Rs')

  const money = (n: number) => `${cur} ${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`

  const run = async (f = from, t = to, ty = type) => {
    if (f > t) { toast.error('The start date is after the end date'); return }
    setBusy(true)
    try { setData(await FetchReturnsHistory(f, t, ty)) } catch { toast.error('Could not load the history') } finally { setBusy(false) }
  }
  useEffect(() => {
    fetchCurrency().then((c: any) => setCur(typeof c === 'string' ? c : c?.currency || c?.symbol || 'Rs')).catch(() => {})
    run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const quick = (f: string, t: string) => { setFrom(f); setTo(t); run(f, t) }

  // The search box filters the rows already loaded: customer, return/order/invoice no, product name or code, staff.
  const rows = useMemo(() => {
    if (!data) return []
    const s = q.trim().toLowerCase()
    if (!s) return data.rows
    return data.rows.filter(r =>
      [String(r.returnNo), r.orderNo, r.invoiceNo || '', r.customer, r.processedBy, r.note, ...r.returned.map(i => `${i.name} ${i.code}`), ...r.given.map(i => `${i.name} ${i.code}`)]
        .some(v => v.toLowerCase().includes(s)))
  }, [data, q])

  const foot = useMemo(() => ({
    rq: rows.reduce((s, r) => s + r.returnedQty, 0),
    rv: rows.reduce((s, r) => s + r.returnedValue, 0),
    gq: rows.reduce((s, r) => s + r.givenQty, 0),
    gv: rows.reduce((s, r) => s + r.givenValue, 0),
    disc: rows.reduce((s, r) => s + r.discount, 0),
    ref: rows.reduce((s, r) => s + r.refundAmount, 0),
  }), [rows])

  const csv = () => {
    if (!rows.length) return
    const esc = (v: any) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
    const head = ['Date', 'Return No', 'Type', 'Order', 'Invoice', 'Customer', 'Shop', 'Direction', 'Product', 'Code', 'Qty', 'Unit price', 'Line total', 'Sale discount share', 'Refund deduction', 'Exchange discount', 'Refund method', 'Refund amount', 'Exchange difference (+paid / −given back)', 'Processed by', 'Note']
    const lines = [head.join(',')]
    for (const r of rows) {
      const base = [fmtDate(r.date), `RET-${r.returnNo}`, r.type === 'refund' ? 'Refund' : 'Exchange', r.orderNo, r.invoiceNo || '', r.customer, r.shopName]
      const tail = [r.type === 'refund' ? r.saleDiscount : '', r.type === 'refund' ? r.deduction : '', r.type === 'exchange' ? r.discount : '', r.method || '', r.type === 'refund' ? r.refundAmount : '', r.type === 'exchange' && r.balance ? r.balance : '', r.processedBy, r.note]
      for (const i of r.returned) lines.push([...base, 'Returned', i.name, i.code, i.qty, i.price, i.total, ...tail].map(esc).join(','))
      for (const i of r.given) lines.push([...base, 'Given in exchange', i.name, i.code, i.qty, i.price, i.total, ...tail].map(esc).join(','))
    }
    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `returns-history-${from}-to-${to}.csv`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  const T = data?.totals
  const multiShop = !!data && new Set(data.rows.map(r => r.shopName)).size > 1

  return (
    <div className="rh" data-testid="returns-history">
      <style>{css}</style>
      <div className="rh-card rh-noprint">
        <div className="rh-filters">
          <label>From<input type="date" className="rh-in" value={from} max={to} onChange={e => setFrom(e.target.value)} data-testid="rh-from" /></label>
          <label>To<input type="date" className="rh-in" value={to} min={from} onChange={e => setTo(e.target.value)} data-testid="rh-to" /></label>
          <label>Type
            <select className="rh-in" value={type} onChange={e => setType(e.target.value as any)} data-testid="rh-type">
              <option value="all">Refunds and exchanges</option>
              <option value="payment">Refunds only</option>
              <option value="exchange">Exchanges only</option>
            </select>
          </label>
          <button type="button" className="rh-btn" onClick={() => run()} disabled={busy} data-testid="rh-run">{busy ? 'Loading…' : <><i className="fa fa-search" /> Show history</>}</button>
        </div>
        <div className="rh-quick">
          <button type="button" onClick={() => quick(today(), today())}>Today</button>
          <button type="button" onClick={() => quick(daysAgo(1), daysAgo(1))}>Yesterday</button>
          <button type="button" onClick={() => quick(daysAgo(6), today())}>Last 7 days</button>
          <button type="button" onClick={() => quick(monthStart(), today())}>This month</button>
          <button type="button" onClick={() => quick(daysAgo(89), today())}>Last 90 days</button>
        </div>
      </div>

      {data && T && (
        <div id="rh-print">
          <div className="rh-card">
            <h3><i className="fa fa-history" /> Returns &amp; exchanges, {fmtDay(from)} – {fmtDay(to)}
              <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }} className="rh-noprint">
                <button type="button" className="rh-btn ghost" onClick={csv} disabled={!rows.length} data-testid="rh-csv"><i className="fa fa-download" /> CSV</button>
                <button type="button" className="rh-btn ghost" onClick={() => printElementAs('report', 'rh-print', 'Returns & exchanges history')} data-testid="rh-print"><i className="fa fa-print" /> Print</button>
              </span>
            </h3>
            <div className="rh-kpis">
              <div className="rh-kpi" data-testid="rh-count"><div className="l">Total returns</div><div className="v">{T.count}</div><div className="s">{T.refunds} refunds · {T.exchanges} exchanges</div></div>
              <div className="rh-kpi" data-testid="rh-refunded"><div className="l">Units refunded</div><div className="v">{q3(T.refundedQty)}</div><div className="s">worth {money(T.refundedValue)}</div></div>
              <div className="rh-kpi" data-testid="rh-money"><div className="l">Money refunded</div><div className="v" style={{ color: '#b91c1c' }}>{money(T.refundedMoney)}</div>{(T.exchangePaidIn > 0 || T.exchangeGivenBack > 0) && <div className="s" data-testid="rh-exchange-money">exchanges: {T.exchangeGivenBack > 0 ? `${money(T.exchangeGivenBack)} given back` : ''}{T.exchangePaidIn > 0 && T.exchangeGivenBack > 0 ? ' · ' : ''}{T.exchangePaidIn > 0 ? `${money(T.exchangePaidIn)} paid in` : ''}</div>}<div className="s" data-testid="rh-money-disc">{T.refundSaleDiscount > 0 || T.refundDeduction > 0 ? <>less {T.refundSaleDiscount > 0 ? `sale discount ${money(T.refundSaleDiscount)}` : ''}{T.refundSaleDiscount > 0 && T.refundDeduction > 0 ? ' · ' : ''}{T.refundDeduction > 0 ? `deduction ${money(T.refundDeduction)}` : ''}</> : 'no discounts'}</div></div>
              <div className="rh-kpi" data-testid="rh-exin"><div className="l">Units exchanged (back in)</div><div className="v">{q3(T.exchangedInQty)}</div><div className="s">worth {money(T.exchangedInValue)}</div></div>
              <div className="rh-kpi" data-testid="rh-exout"><div className="l">Units given in exchange</div><div className="v">{q3(T.exchangedOutQty)}</div><div className="s">worth {money(T.exchangedOutValue)}{T.exchangeDiscount > 0 && <> · discount {money(T.exchangeDiscount)}</>}</div></div>
            </div>
          </div>

          <div className="rh-card">
            <h3><i className="fa fa-list" /> Full history <span style={{ fontWeight: 600, fontSize: 12, color: '#4b5563' }}>({rows.length} of {data.rows.length})</span>
              <input className="rh-in rh-noprint" style={{ marginLeft: 'auto', maxWidth: 320, height: 36 }} placeholder="Filter: customer, product, return or order no…" value={q} onChange={e => setQ(e.target.value)} data-testid="rh-search" />
            </h3>
            {rows.length === 0 ? <div className="rh-empty" data-testid="rh-empty">No refunds or exchanges in these dates.</div> : (
              <div className="rh-tw">
                <table className="rh-t" data-testid="rh-table">
                  <thead>
                    <tr>
                      <th>#</th><th>Date</th><th>Return</th><th>Type</th><th>Order / invoice</th><th>Customer</th>
                      <th>Products returned</th><th className="r">Qty</th><th className="r">Value</th>
                      <th>Given in exchange</th><th className="r">Qty</th><th className="r">Value</th><th className="r">Discount</th>
                      <th>Refund method</th><th className="r">Refunded</th><th>Processed by</th>{multiShop && <th>Shop</th>}<th>Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, idx) => (
                      <tr key={r.returnId} data-testid="rh-row">
                        <td>{idx + 1}</td>
                        <td className="nw">{fmtDate(r.date)}</td>
                        <td className="nw"><b>RET-{r.returnNo}</b></td>
                        <td><span className={`rh-tag ${r.type}`}>{r.type === 'refund' ? 'Refund' : 'Exchange'}</span></td>
                        <td className="nw"><Link href={`/dashboard/order-process/invoice/${r.orderId}?isOrder=false`}>{r.orderNo}</Link>{r.invoiceNo && <div style={{ fontSize: 12, color: '#4b5563' }}>{r.invoiceNo}</div>}</td>
                        <td>{r.customer || '—'}</td>
                        <td>{r.returned.map((i, k) => <span key={k} className="it">{i.name} <small>{i.code && `(${i.code}) `}× {q3(i.qty)} @ {money(i.price)}</small></span>)}</td>
                        <td className="r">{q3(r.returnedQty)}</td>
                        <td className="r">{money(r.returnedValue)}</td>
                        <td>{r.given.length ? r.given.map((i, k) => <span key={k} className="it">{i.name} <small>{i.code && `(${i.code}) `}× {q3(i.qty)} @ {money(i.price)}</small></span>) : '—'}</td>
                        <td className="r">{r.given.length ? q3(r.givenQty) : '—'}</td>
                        <td className="r">{r.given.length ? money(r.givenValue) : '—'}</td>
                        <td className="r" data-testid="rh-disc">{r.discount > 0 ? <>{money(r.discount)}{r.type === 'refund' && <div style={{ fontSize: 11, color: '#4b5563' }}>{r.saleDiscount > 0 ? `sale ${money(r.saleDiscount)}` : ''}{r.saleDiscount > 0 && r.deduction > 0 ? ' · ' : ''}{r.deduction > 0 ? `deduction ${money(r.deduction)}` : ''}</div>}</> : '—'}</td>
                        <td>{r.method || '—'}</td>
                        <td className="r" data-testid="rh-money-cell">{r.type === 'refund' ? money(r.refundAmount) : r.balance > 0 ? <span style={{ color: '#1d4ed8' }}>+{money(r.balance)}<div style={{ fontSize: 11 }}>customer paid</div></span> : r.balance < 0 ? <span style={{ color: '#b91c1c' }}>{money(-r.balance)}<div style={{ fontSize: 11 }}>given back</div></span> : '—'}</td>
                        <td>{r.processedBy || '—'}</td>
                        {multiShop && <td>{r.shopName}</td>}
                        <td style={{ maxWidth: 200 }}>{r.note || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr data-testid="rh-foot">
                      <td colSpan={7}>Total ({rows.length})</td>
                      <td className="r">{q3(foot.rq)}</td><td className="r">{money(foot.rv)}</td>
                      <td /><td className="r">{q3(foot.gq)}</td><td className="r">{money(foot.gv)}</td><td className="r">{money(foot.disc)}</td>
                      <td /><td className="r">{money(foot.ref)}</td><td colSpan={multiShop ? 3 : 2} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>

          {data.rows.length > 0 && (
            <div className="rh-grid2">
              <div className="rh-card">
                <h3><i className="fa fa-calendar" /> Day by day</h3>
                <div className="rh-tw">
                  <table className="rh-t" style={{ minWidth: 0 }} data-testid="rh-days">
                    <thead><tr><th>Date</th><th className="r">Refunds</th><th className="r">Exchanges</th><th className="r">Units back</th><th className="r">Refunded</th></tr></thead>
                    <tbody>{data.byDay.map(d => <tr key={d.day}><td className="nw">{fmtDay(d.day)}</td><td className="r">{d.refunds}</td><td className="r">{d.exchanges}</td><td className="r">{q3(d.units)}</td><td className="r">{money(d.refundedMoney)}</td></tr>)}</tbody>
                    <tfoot><tr><td>Total</td><td className="r">{T.refunds}</td><td className="r">{T.exchanges}</td><td className="r">{q3(T.refundedQty + T.exchangedInQty)}</td><td className="r">{money(T.refundedMoney)}</td></tr></tfoot>
                  </table>
                </div>
              </div>
              <div className="rh-card">
                <h3><i className="fa fa-cubes" /> By product</h3>
                <div className="rh-tw">
                  <table className="rh-t" style={{ minWidth: 0 }} data-testid="rh-products">
                    <thead><tr><th>Product</th><th className="r">Refunded</th><th className="r">Exchanged back</th><th className="r">Given out</th><th className="r">Value back</th></tr></thead>
                    <tbody>{data.byProduct.map((p, k) => <tr key={k}><td>{p.name}{p.code && <small style={{ color: '#4b5563' }}> ({p.code})</small>}</td><td className="r">{q3(p.refundedQty)}</td><td className="r">{q3(p.exchangedInQty)}</td><td className="r">{q3(p.givenOutQty)}</td><td className="r">{money(p.value)}</td></tr>)}</tbody>
                  </table>
                </div>
                {data.byMethod.length > 0 && <>
                  <h3 style={{ marginTop: 14 }}><i className="fa fa-money" /> Refunds by method</h3>
                  <div className="rh-tw">
                    <table className="rh-t" style={{ minWidth: 0 }} data-testid="rh-methods">
                      <thead><tr><th>Method</th><th className="r">Refunds</th><th className="r">Amount</th></tr></thead>
                      <tbody>{data.byMethod.map(m => <tr key={m.method}><td>{m.method}</td><td className="r">{m.count}</td><td className="r">{money(m.amount)}</td></tr>)}</tbody>
                    </table>
                  </div>
                </>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
