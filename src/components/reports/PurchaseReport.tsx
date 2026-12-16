'use client'
import React, { useDeferredValue, useMemo, useState } from 'react'
import { useSession } from 'next-auth/react'
import FetchPurchaseReport, { PurchaseReportRow } from './actions/FetchPurchaseReport'
import PurchaseReportPDF from './PurchaseReportPDF'
import PdfDownloadButton from '@/components/shared/PdfDownloadButton'
import { GetBusinessProfile } from '../settings/actions/GetBusinessProfile'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import { printerFor, printPage, slipPage } from '@/lib/print/thermal'

const REPORT_CSS = `
      *{box-sizing:border-box;margin:0;padding:0;}body{font-family:'Segoe UI',Arial,sans-serif;font-size:12px;padding:24px;}
      .rpt-header{text-align:center;margin-bottom:20px;border-bottom:3px solid #1a1a2e;padding-bottom:14px;}
      .rpt-header h1{font-size:20px;font-weight:800;} .rpt-header p{font-size:11px;color:#555;margin-top:4px;}
      .pur-block{margin-bottom:24px;border:1px solid #e5e7eb;border-radius:8px;overflow:hidden;page-break-inside:avoid;}
      .pur-head{background:#1a1a2e;color:#fff;padding:10px 14px;display:flex;gap:20px;font-size:12px;}
      .pur-head strong{font-weight:700;} .pur-head span{opacity:.8;}
      table{width:100%;border-collapse:collapse;} thead tr{background:#f1f5f9;}
      th,td{padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:center;font-size:11px;}
      th{font-weight:700;color:#374151;} tfoot td{background:#f9fafb;font-weight:700;border-top:2px solid #e5e7eb;}
      .summary{display:flex;gap:16px;margin-top:20px;padding:14px;background:#f8f9fc;border-radius:8px;border:1px solid #e5e7eb;}
      .s-item{flex:1;text-align:center;} .s-label{font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#6b7280;font-weight:600;}
      .s-val{font-size:16px;font-weight:800;color:#1a1a2e;margin-top:4px;}
    `
/** On a thermal slip the summary boxes stack instead of sitting side by side. */
const SLIP_REPORT_CSS = `.kpi-row,.rpt-meta,.sum-row{display:block!important}.kpi{margin:2px 0!important;border:0!important;padding:0!important}.kpi-val{display:inline!important;margin-left:4px}.rpt-header{text-align:center;border-bottom:1px dashed #000;margin-bottom:4px}`

export default function PurchaseReport() {
  const { data: session } = useSession()
  const isSuperAdmin = Boolean((session?.user as any)?.is_super_admin)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate]     = useState('')
  const [report, setReport]       = useState<PurchaseReportRow[]>([])
  const [loading, setLoading]     = useState(false)
  const [company, setCompany]     = useState('')
  const [currency, setCurrency]   = useState('Rs')
  const [expanded, setExpanded]   = useState<Set<number>>(new Set())
  // Filters work on the generated report straight away (no need to generate again).
  const [catFilter, setCatFilter] = useState('')   // category name, '' = all
  const [q, setQ]                 = useState('')

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!startDate || !endDate) return
    setLoading(true)
    const [data, profile, cur] = await Promise.all([
      FetchPurchaseReport(startDate, endDate),
      GetBusinessProfile(),
      fetchCurrency(),
    ])
    setReport(data)
    setExpanded(new Set())
    setCompany(profile?.company_name || '')
    setCurrency(cur?.currency || 'Rs')
    setLoading(false)
  }

  // categories that appear in this report, with what was bought in each
  const categories = useMemo(() => {
    const m = new Map<string, { name: string; orders: Set<number>; lines: number; amount: number; qty: Map<string, number> }>()
    for (const r of report) for (const i of r.items) {
      const e = m.get(i.category) || { name: i.category, orders: new Set<number>(), lines: 0, amount: 0, qty: new Map<string, number>() }
      e.orders.add(r.id); e.lines++; e.amount += i.total
      e.qty.set(i.unit || 'pcs', (e.qty.get(i.unit || 'pcs') || 0) + i.qty)
      m.set(i.category, e)
    }
    return [...m.values()].sort((a, b) => b.amount - a.amount)
  }, [report])

  // typing stays smooth on big reports: the list catches up a moment later
  const qd = useDeferredValue(q)
  const filterOn = Boolean(catFilter || qd.trim())
  // Only the lines that match stay in each purchase; purchases with no matching line drop out.
  // A search that matches the supplier or purchase number keeps that purchase's lines.
  const shown = useMemo(() => {
    if (!filterOn) return report
    const t = qd.trim().toLowerCase()
    return report.map(r => {
      const headHit = !!t && ((r.supplier || '').toLowerCase().includes(t) || (r.ref || '').toLowerCase().includes(t))
      const items = r.items.filter(i => (!catFilter || i.category === catFilter) &&
        (!t || headHit || [i.name, i.code, i.barcode, i.category, i.subcategory].some(v => (v || '').toLowerCase().includes(t))))
      return { ...r, items }
    }).filter(r => r.items.length > 0)
  }, [report, catFilter, qd, filterOn])

  const amountOf = (r: PurchaseReportRow) => filterOn ? r.items.reduce((s, i) => s + i.total, 0) : r.grandTotal
  const totalPurchases = shown.length
  const totalAmount    = shown.reduce((s, r) => s + amountOf(r), 0)
  const totalItems     = shown.reduce((s, r) => s + r.items.length, 0)
  // Summing raw quantities across every item ignored that different
  // products use different units (pcs vs meter vs kg) — 300 pcs + 4991
  // meter doesn't mean anything added together. Group by unit instead,
  // so each unit type gets its own correct total.
  const qtyText = (m: Map<string, number>) => Array.from(m.entries()).map(([unit, qty]) => `${+qty.toFixed(3)} ${unit}`).join(', ') || '0'
  const qtyByUnit = new Map<string, number>()
  for (const r of shown) {
    for (const i of r.items) {
      const unit = i.unit || 'pcs'
      qtyByUnit.set(unit, (qtyByUnit.get(unit) || 0) + i.qty)
    }
  }
  const totalQtyDisplay = qtyText(qtyByUnit)
  // filtered results open by themselves when there aren't too many to draw at once
  const autoOpen = filterOn && shown.length <= 40
  const isOpen = (id: number) => autoOpen ? !expanded.has(id) : expanded.has(id)
  const toggle = (id: number) => setExpanded(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const allOpen = report.length > 0 && expanded.size >= report.length
  const filterLabel = [catFilter && `Category: ${catFilter}`, qd.trim() && `Search: "${qd.trim()}"`].filter(Boolean).join(' · ')
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  const fmt = (n: number) => `${currency} ${n.toFixed(2)}`

  // printer for "Reports & statements" in Settings → Printer: an 80/58 mm slip by default, or A4 if you chose it
  const printReport = async () => {
    const area = document.getElementById('pur-print')?.innerHTML
    if (!area) return
    const s = await printerFor('report')
    await printPage(s, await slipPage(s, 'Purchase Report', area, { extraCss: s.paperMm >= 200 ? REPORT_CSS : SLIP_REPORT_CSS }))
  }


  return (
    <section className="content">
      <style>{`
        .rpt-wrap{background:#fff;border-radius:12px;box-shadow:0 2px 16px rgba(0,0,0,0.08);overflow:hidden;}
        .rpt-topbar{background:linear-gradient(135deg,#14532d 0%,#166534 100%);padding:20px 28px;display:flex;align-items:center;justify-content:space-between;}
        .rpt-topbar h2{color:#fff;font-size:18px;font-weight:700;letter-spacing:1px;margin:0;}
        .rpt-topbar span{color:#bbf7d0;font-size:12px;}
        .rpt-form-area{padding:20px 28px;background:#f8f9fc;border-bottom:1px solid #e5e7eb;}
        .rpt-form-row{display:flex;gap:16px;align-items:flex-end;}
        .rpt-field{display:flex;flex-direction:column;gap:5px;flex:1;}
        .rpt-field label{font-size:11px;font-weight:700;color:#374151;text-transform:uppercase;letter-spacing:0.8px;}
        .rpt-input{padding:9px 12px;border:1.5px solid #d1d5db;border-radius:7px;font-size:13px;background:#fff;outline:none;}
        .rpt-input:focus{border-color:#14532d;}
        .rpt-btn{padding:9px 22px;border:none;border-radius:7px;font-size:13px;font-weight:700;cursor:pointer;}
        .rpt-btn-primary{background:#14532d;color:#fff;}
        .rpt-btn-print{background:#0ea5e9;color:#fff;}
        .rpt-btn-pdf{background:#16a34a;color:#fff;}
        .rpt-actions{padding:14px 28px;background:#fff;border-bottom:1px solid #e5e7eb;display:flex;gap:10px;align-items:center;}
        .rpt-body{padding:24px 28px;}
        .kpi-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:24px;}
        .kpi-card{background:#f8f9fc;border:1.5px solid #e5e7eb;border-radius:10px;padding:16px 18px;border-top:3px solid #14532d;}
        .kpi-card.blue{border-top-color:#2563eb;} .kpi-card.amber{border-top-color:#d97706;} .kpi-card.purple{border-top-color:#7c3aed;}
        .kpi-label{font-size:10px;text-transform:uppercase;letter-spacing:1px;color:#6b7280;font-weight:600;margin-bottom:6px;}
        .kpi-value{font-size:19px;font-weight:800;color:#14532d;}
        .kpi-value.blue{color:#2563eb;} .kpi-value.amber{color:#d97706;} .kpi-value.purple{color:#7c3aed;}
        .pur-block{border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;margin-bottom:16px;}
        .pur-head{background:#14532d;color:#fff;padding:12px 16px;display:flex;align-items:center;gap:20px;cursor:pointer;user-select:none;}
        .pur-head:hover{background:#166534;}
        .pur-ref{background:rgba(255,255,255,.15);padding:2px 10px;border-radius:4px;font-family:monospace;font-size:12px;font-weight:700;}
        .pur-head-info{display:flex;gap:16px;flex:1;font-size:12px;}
        .pur-head-info span{opacity:.85;}
        .pur-head-total{font-size:16px;font-weight:800;color:#bbf7d0;}
        .pur-toggle{background:rgba(255,255,255,.2);border:none;color:#fff;padding:3px 10px;border-radius:4px;cursor:pointer;font-size:11px;}
        .pur-table-wrap{overflow:hidden;}
        .pur-table{width:100%;border-collapse:collapse;font-size:13px;}
        .pur-table thead tr{background:#f0fdf4;}
        .pur-table thead th{padding:9px 14px;color:#14532d;font-weight:700;text-align:center;font-size:11px;border-bottom:2px solid #dcfce7;}
        .pur-table tbody tr:hover{background:#f0fdf4;}
        .pur-table tbody td{padding:9px 14px;border-bottom:1px solid #f0f2f8;text-align:center;color:#374151;}
        .pur-table tfoot td{padding:9px 14px;background:#f0fdf4;font-weight:700;text-align:center;border-top:2px solid #dcfce7;color:#14532d;}
        .rpt-empty{text-align:center;padding:60px 20px;color:#9ca3af;}
        .rpt-empty i{font-size:48px;display:block;margin-bottom:12px;opacity:.4;}
        .overall-total{background:#f0fdf4;border:2px solid #16a34a;border-radius:10px;padding:16px 24px;display:flex;justify-content:space-between;align-items:center;margin-top:20px;}
        @media print{.no-print{display:none!important;}}
      `}</style>

      <div className="rpt-wrap">
        <div className="rpt-topbar">
          <h2><i className="fa fa-shopping-cart" style={{ marginRight: 10 }} />Purchase Report</h2>
          <span>{today}</span>
        </div>

        <div className="rpt-form-area no-print">
          <div className="rpt-form-row">
            <div className="rpt-field"><label>Start Date</label><input type="date" className="rpt-input" value={startDate} onChange={e => setStartDate(e.target.value)} /></div>
            <div className="rpt-field"><label>End Date</label><input type="date" className="rpt-input" value={endDate} onChange={e => setEndDate(e.target.value)} /></div>
            <button className="rpt-btn rpt-btn-primary" onClick={handleGenerate} disabled={loading}>
              {loading ? <><i className="fa fa-spinner fa-spin" /> Generating…</> : <><i className="fa fa-search" style={{ marginRight: 6 }} />Generate</>}
            </button>
          </div>
          {report.length > 0 && (
            <div className="rpt-form-row" style={{ marginTop: 14 }}>
              <div className="rpt-field" style={{ maxWidth: 280 }}>
                <label htmlFor="pur-cat">Category</label>
                <select id="pur-cat" className="rpt-input" value={catFilter} onChange={e => { setCatFilter(e.target.value); setExpanded(new Set()) }} data-testid="pur-cat">
                  <option value="">All categories ({categories.length})</option>
                  {categories.map(c => <option key={c.name} value={c.name}>{c.name} — {c.lines} line{c.lines !== 1 ? 's' : ''}</option>)}
                </select>
              </div>
              <div className="rpt-field" style={{ flex: 2 }}>
                <label htmlFor="pur-q">Search</label>
                <input id="pur-q" className="rpt-input" value={q} onChange={e => setQ(e.target.value)} placeholder="Product name, code, barcode, category, supplier or purchase no…" data-testid="pur-search" />
              </div>
              {filterOn && <button type="button" className="rpt-btn" style={{ background: '#fff', border: '1.5px solid #d1d5db', color: '#374151' }} onClick={() => { setCatFilter(''); setQ('') }} data-testid="pur-clear">Clear</button>}
            </div>
          )}
        </div>

        {report.length > 0 && (
          <div className="rpt-actions no-print">
            <button className="rpt-btn rpt-btn-print" onClick={printReport}><i className="fa fa-print" style={{ marginRight: 6 }} />Print</button>
            <PdfDownloadButton document={() => <PurchaseReportPDF startDate={startDate} endDate={endDate} report={shown} filter={filterLabel} filtered={filterOn} totals={{ totalQty: totalQtyDisplay, totalAmount }} />} fileName={`purchase-report-${catFilter ? catFilter.replace(/[^\w-]+/g, '-') + '-' : ''}${startDate}-to-${endDate}.pdf`} className="rpt-btn rpt-btn-pdf" data-testid="pur-pdf"><><i className="fa fa-file-pdf-o" style={{ marginRight: 6 }} />Download PDF</></PdfDownloadButton>
            {!filterOn && <button type="button" className="rpt-btn" style={{ background: '#f1f5f9', color: '#374151' }} onClick={() => setExpanded(allOpen ? new Set() : new Set(report.map(r => r.id)))} data-testid="pur-expand-all">{allOpen ? '▲ Collapse all' : '▼ Expand all'}</button>}
            <span style={{ marginLeft: 'auto', color: '#4b5563', fontSize: 12 }} data-testid="pur-count">{totalPurchases} purchase order{totalPurchases !== 1 ? 's' : ''}{filterOn ? ` of ${report.length}` : ''} &nbsp;·&nbsp; {startDate} → {endDate}</span>
          </div>
        )}

        <div className="rpt-body">
          {report.length === 0 ? (
            <div className="rpt-empty">
              <i className="fa fa-shopping-cart" />
              {loading ? 'Loading…' : 'Select a date range and generate the report.'}
            </div>
          ) : (
            <div id="pur-print">
              <div className="rpt-header" style={{ display: 'none' }} id="pur-print-hdr">
                <h1>{company || 'Purchase Report'}</h1>
                <p>Period: {startDate} to {endDate}{filterLabel ? <> &nbsp;|&nbsp; {filterLabel}</> : null} &nbsp;|&nbsp; Generated: {today}</p>
              </div>
              <style>{`@media print{#pur-print-hdr{display:block!important;}.pur-toggle{display:none!important;}.pur-table-wrap{display:block!important;}}`}</style>

              <div className="kpi-grid">
                <div className="kpi-card blue"><div className="kpi-label">Total Orders</div><div className="kpi-value blue">{totalPurchases}</div></div>
                <div className="kpi-card amber"><div className="kpi-label">{filterOn ? 'Amount (matching lines)' : 'Total Amount'}</div><div className="kpi-value amber" data-testid="pur-amount">{fmt(totalAmount)}</div></div>
                <div className="kpi-card purple"><div className="kpi-label">Total Items</div><div className="kpi-value purple" data-testid="pur-lines">{totalItems}</div></div>
                <div className="kpi-card"><div className="kpi-label">Total Qty</div><div className="kpi-value" style={{ fontSize: 14 }} data-testid="pur-qty">{totalQtyDisplay}</div></div>
              </div>

              {categories.length > 0 && (
                <div className="pur-block" style={{ marginBottom: 20 }}>
                  <div style={{ background: '#f0fdf4', padding: '10px 16px', fontWeight: 700, color: '#14532d', fontSize: 13 }}><i className="fa fa-tags" style={{ marginRight: 6 }} />By category <span className="no-print" style={{ fontWeight: 500, color: '#4b5563', fontSize: 12 }}>— click a row to filter</span></div>
                  <table className="pur-table" data-testid="pur-by-cat">
                    <thead><tr><th style={{ textAlign: 'left' }}>Category</th><th>Purchases</th><th>Lines</th><th>Qty</th><th>Amount</th><th>Share</th></tr></thead>
                    <tbody>
                      {categories.map(c => {
                        const all = categories.reduce((t, x) => t + x.amount, 0)
                        const on = catFilter === c.name
                        return (
                          <tr key={c.name} onClick={() => { setCatFilter(on ? '' : c.name); setExpanded(new Set()) }} style={{ cursor: 'pointer', background: on ? '#dcfce7' : undefined }} data-testid="pur-cat-row">
                            <td style={{ textAlign: 'left', fontWeight: on ? 800 : 600 }}>{on && <i className="fa fa-check" style={{ color: '#16a34a', marginRight: 6 }} />}{c.name}</td>
                            <td>{c.orders.size}</td><td>{c.lines}</td><td>{qtyText(c.qty)}</td>
                            <td style={{ fontWeight: 700 }}>{fmt(c.amount)}</td>
                            <td>{all > 0 ? `${((c.amount / all) * 100).toFixed(1)}%` : '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {shown.length === 0 && <div className="rpt-empty" style={{ padding: 30 }} data-testid="pur-nomatch">No purchased products match {filterLabel}.</div>}

              {shown.map(purchase => (
                <div key={purchase.id} className="pur-block" data-testid="pur-row">
                  <div className="pur-head" onClick={() => toggle(purchase.id)}>
                    <span className="pur-ref">{(purchase.ref || '').includes('PUR') ? purchase.ref : `PUR-${purchase.ref || purchase.id}`}</span>
                    <div className="pur-head-info">
                      <span><i className="fa fa-truck" style={{ marginRight: 5 }} />{purchase.supplier}</span>
                      {isSuperAdmin && purchase.shopName && (
                        <span><i className="fa fa-building" style={{ marginRight: 5 }} />{purchase.shopName}</span>
                      )}
                      <span><i className="fa fa-calendar" style={{ marginRight: 5 }} />{purchase.date}</span>
                      <span>{purchase.items.length} item{purchase.items.length !== 1 ? 's' : ''}</span>
                    </div>
                    <span className="pur-head-total">{fmt(amountOf(purchase))}{filterOn && Math.abs(amountOf(purchase) - purchase.grandTotal) > 0.009 && <span style={{ fontSize: 11, fontWeight: 600, opacity: .8 }}> of {fmt(purchase.grandTotal)}</span>}</span>
                    <button className="pur-toggle no-print">{isOpen(purchase.id) ? "▲ Hide" : "▼ Show"}</button>
                  </div>
                  <div className="pur-table-wrap" style={{ display: isOpen(purchase.id) ? 'block' : 'none' }}>
                    <table className="pur-table">
                      <thead style={{ color: 'black' }}><tr><th>#</th><th>Code</th><th>Product</th><th>Category</th><th>Unit Price</th><th>Qty</th><th>Total</th></tr></thead>
                      <tbody>
                        {purchase.items.map((item, i) => (
                          <tr key={i}>
                            <td style={{ color: '#9ca3af', fontSize: 11 }}>{i + 1}</td>
                            <td><span style={{ fontFamily: 'monospace', fontSize: 11, background: '#f0fdf4', padding: '1px 6px', borderRadius: 3, color: '#166534' }}>{item.code}</span></td>
                            <td style={{ textAlign: 'left', fontWeight: 500 }}>{item.name}</td>
                            <td style={{ fontSize: 12 }} data-testid="pur-item-cat">{item.category}{item.subcategory && <span style={{ color: '#4b5563' }}> › {item.subcategory}</span>}</td>
                            <td>{item.price.toFixed(2)}</td>
                            <td>{item.qty} <span style={{ color: '#9ca3af', fontSize: 11 }}>{item.unit}</span></td>
                            <td style={{ fontWeight: 700 }}>{item.total.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot><tr><td colSpan={6} style={{ textAlign: 'right' }}>{filterOn ? 'Matching lines' : 'Grand Total'}</td><td>{amountOf(purchase).toFixed(2)}</td></tr></tfoot>
                    </table>
                  </div>
                </div>
              ))}

              <div className="overall-total">
                <div style={{ display: 'flex', gap: 32 }}>
                  <div><div className="kpi-label">Total Orders</div><div style={{ fontWeight: 800, fontSize: 18 }}>{totalPurchases}</div></div>
                  <div><div className="kpi-label">Total Qty</div><div style={{ fontWeight: 800, fontSize: 14 }}>{totalQtyDisplay}</div></div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="kpi-label">{filterOn ? `Total — ${filterLabel}` : 'Total Purchase Amount'}</div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: '#14532d' }}>{fmt(totalAmount)}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
