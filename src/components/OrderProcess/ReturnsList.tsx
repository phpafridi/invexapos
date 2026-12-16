'use client'

import React, { useEffect, useState } from 'react'
import { useSession } from 'next-auth/react'
import { FetchAllReturns } from '../OrderProcess/actions/ProcessReturn'
import { hasPermission } from '@/lib/clientPermissions'
import Link from 'next/link'
import ReturnsHistory from './ReturnsHistory'

type ReturnRecord = {
  return_id: number
  return_no: number
  return_type: string
  return_date: string
  note: string | null
  processed_by: string
  refund_amount: number
  refund_deduction: number
  exchange_discount: number
  exchange_balance: number
  order: { order_id: number; order_no: number; customer_name: string; grand_total: number }
  items: { qty: number; sub_total: number; item_type: string }[]
}

export default function ReturnsList() {
  const { data: session } = useSession()
  const canViewReturn = hasPermission(session, 'action:view-return', 'view')
  const [returns, setReturns] = useState<ReturnRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<'all' | 'payment' | 'exchange'>('all')
  // Two tabs: the records list, and the dated history (?tab=history opens it).
  const [view, setView] = useState<'records' | 'history'>('records')
  useEffect(() => { try { if (new URLSearchParams(window.location.search).get('tab') === 'history') setView('history') } catch {} }, [])
  const pick = (v: 'records' | 'history') => {
    setView(v)
    try { const u = new URL(window.location.href); if (v === 'history') u.searchParams.set('tab', 'history'); else u.searchParams.delete('tab'); window.history.replaceState(null, '', u.toString()) } catch {}
  }
  const tab = (on: boolean): React.CSSProperties => ({ border: 0, background: 'transparent', padding: '12px 18px', fontSize: 14, fontWeight: on ? 700 : 600, color: on ? '#4F46E5' : '#4B5563', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8, marginBottom: -2, borderBottom: `2px solid ${on ? '#4F46E5' : 'transparent'}` })

  useEffect(() => {
    const load = async () => {
      const data = await FetchAllReturns()
      setReturns(
        (data as any[]).map((r) => ({
          return_id: r.return_id,
          return_no: r.return_no,
          return_type: r.return_type,
          return_date: typeof r.return_date === 'string' ? r.return_date : r.return_date.toISOString(),
          note: r.note,
          processed_by: r.processed_by,
          refund_amount: Number(r.refund_amount || 0),
          refund_deduction: Number(r.refund_deduction || 0),
          exchange_discount: Number(r.exchange_discount || 0),
          exchange_balance: Number(r.exchange_balance || 0),
          order: {
            order_id: r.order.order_id,
            order_no: r.order.order_no,
            customer_name: r.order.customer_name,
            grand_total: Number(r.order.grand_total),
          },
          items: r.items.map((i: any) => ({
            qty: Number(i.qty),
            sub_total: Number(i.sub_total),
            item_type: i.item_type,
          })),
        }))
      )
      setLoading(false)
    }
    load()
  }, [])

  const filtered = returns.filter((r) => {
    const matchType = typeFilter === 'all' || r.return_type === typeFilter
    const matchSearch =
      !search ||
      r.order.customer_name.toLowerCase().includes(search.toLowerCase()) ||
      r.return_no.toString().includes(search) ||
      r.order.order_no.toString().includes(search)
    return matchType && matchSearch
  })

  if (loading) return <div className="right-side" suppressHydrationWarning>Loading returns...</div>

  return (
    <div className="right-side" suppressHydrationWarning>
      <section className="content-header">
        <ol className="breadcrumb">
          <li><a href="/dashboard/order-process/manage-invoice">Invoices</a></li>
          <li>Returns &amp; Exchanges</li>
        </ol>
      </section>
      <div role="tablist" aria-label="Returns and exchanges" className="no-print" style={{ display: 'flex', gap: 4, borderBottom: '2px solid #E5E7EB', flexWrap: 'wrap', margin: '15px 15px 12px' }}>
        <button type="button" role="tab" aria-selected={view === 'records'} onClick={() => pick('records')} style={tab(view === 'records')} data-testid="rt-tab-records"><i className="fa fa-undo" /> Records</button>
        <button type="button" role="tab" aria-selected={view === 'history'} onClick={() => pick('history')} style={tab(view === 'history')} data-testid="rt-tab-history"><i className="fa fa-history" /> History by date</button>
      </div>
      {view === 'history' ? <div style={{ padding: '0 15px 30px' }}><ReturnsHistory /></div> : (
      <div className="container-fluid">
        <div className="box">
          <div className="box-header box-header-background with-border">
            <h3 className="box-title"><i className="fa fa-undo" /> Returns &amp; Exchange Records</h3>
          </div>
          <div className="box-body">
            <div className="row" style={{ marginBottom: 12 }}>
              <div className="col-md-5">
                <input
                  type="text" className="form-control"
                  placeholder="Search customer, return no, order no..."
                  value={search} onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="col-md-7">
                <div className="btn-group">
                  {(['all', 'payment', 'exchange'] as const).map((t) => (
                    <button key={t} type="button"
                      className={`btn btn-sm ${typeFilter === t ? 'btn-primary' : 'btn-default'}`}
                      onClick={() => setTypeFilter(t)}>
                      {t === 'all' ? 'All' : t === 'payment' ? 'Payment Refunds' : 'Exchanges'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <table className="table table-bordered table-hover">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Return No</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th>Order No</th>
                  <th>Customer</th>
                  <th>Items Returned</th>
                  <th>Return Value</th>
                  <th>Discount</th>
                  <th>Refunded</th>
                  <th>Processed By</th>
                  <th>Note</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((r, idx) => {
                  const retItems = r.items.filter((i) => i.item_type === 'returned')
                  const retValue = retItems.reduce((s, i) => s + i.sub_total, 0)
                  return (
                    <tr key={r.return_id}>
                      <td>{idx + 1}</td>
                      <td><strong>RET-{r.return_no}</strong></td>
                      <td>
                        {r.return_type === 'payment'
                          ? <span className="label label-danger">Refund</span>
                          : <span className="label label-info">Exchange</span>}
                      </td>
                      <td>{new Date(r.return_date).toLocaleDateString()}</td>
                      <td>
                        {canViewReturn ? (
                          <Link href={`/dashboard/order-process/invoice/${r.order.order_id}?isOrder=false`}
                            className="text-primary">
                            ORD-{r.order.order_no}
                          </Link>
                        ) : (
                          <span>ORD-{r.order.order_no}</span>
                        )}
                      </td>
                      <td>{r.order.customer_name}</td>
                      <td>{retItems.length} item(s) × {retItems.reduce((s, i) => s + i.qty, 0)} units</td>
                      <td>{retValue.toFixed(2)}</td>
                      <td data-testid="rl-disc">{(() => {
                        if (r.return_type !== 'payment') return r.exchange_discount > 0 ? <span style={{ color: '#c0392b' }}>-{r.exchange_discount.toFixed(2)}<div className="text-muted" style={{ fontSize: 11 }}>exchange discount</div></span> : '—'
                        const sale = Math.max(0, Math.round((retValue - r.refund_amount - r.refund_deduction) * 100) / 100)
                        if (sale <= 0.009 && r.refund_deduction <= 0) return '—'
                        return <span style={{ color: '#c0392b' }}>-{(sale + r.refund_deduction).toFixed(2)}<div className="text-muted" style={{ fontSize: 11 }}>{sale > 0.009 ? `sale ${sale.toFixed(2)}` : ''}{sale > 0.009 && r.refund_deduction > 0 ? ' · ' : ''}{r.refund_deduction > 0 ? `deduction ${r.refund_deduction.toFixed(2)}` : ''}</div></span>
                      })()}</td>
                      <td data-testid="rl-money">{r.return_type === 'payment' ? <strong>{r.refund_amount.toFixed(2)}</strong> : r.exchange_balance > 0 ? <span style={{ color: '#1d4ed8' }}>+{r.exchange_balance.toFixed(2)}<div className="text-muted" style={{ fontSize: 11 }}>customer paid</div></span> : r.exchange_balance < 0 ? <span style={{ color: '#c0392b' }}>{(-r.exchange_balance).toFixed(2)}<div className="text-muted" style={{ fontSize: 11 }}>given back</div></span> : '—'}</td>
                      <td>{r.processed_by}</td>
                      <td style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {r.note || '—'}
                      </td>
                      <td>
                        {canViewReturn ? (
                          <Link
                            href={`/dashboard/order-process/invoice/${r.order.order_id}?isOrder=false`}
                            className="btn btn-xs btn-default">
                            <i className="fa fa-eye" /> View Order
                          </Link>
                        ) : (
                          <span className="text-muted" style={{ fontSize: 12 }}>No access</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={13} style={{ textAlign: 'center', color: '#aaa', padding: '30px 0' }}>
                      No return records found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      )}
    </div>
  )
}
