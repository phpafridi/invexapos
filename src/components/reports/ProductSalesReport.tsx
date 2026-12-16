'use client'
// Reports → Sales Report → Single Product. Pick a product (by name, barcode, code or SKU, or browse a category),
// choose dates, and see everything about it: details and attributes, stock now, and what was bought, sold,
// returned, exchanged, damaged and transferred in the period — with every line.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { exportProductReportXlsx, fetchProductReports, productReportCategories, searchReportProducts, type ProductHit, type ProductReport } from './actions/FetchProductReport'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import { printElementAs } from '@/lib/print/thermal'

const css = `
.psr{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#111827}
.psr-card{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:16px 18px;margin-bottom:14px}
.psr-card h3{font-size:15px;font-weight:800;margin:0 0 10px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.psr-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;align-items:end}
.psr-filters label{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:#374151;margin:0}
.psr-in{height:42px;border:1px solid #d1d5db;border-radius:9px;padding:0 12px;font-size:14px;background:#fff;width:100%;box-sizing:border-box}
.psr-btn{height:42px;border:0;border-radius:9px;background:#4f46e5;color:#fff;font-weight:700;padding:0 18px;cursor:pointer;font-size:14px}
.psr-btn.ghost{background:#fff;color:#111827;border:1px solid #d1d5db}
.psr-btn:disabled{opacity:.55;cursor:not-allowed}
.psr-search{position:relative}
.psr-drop{position:absolute;left:0;right:0;top:100%;margin-top:4px;background:#fff;border:1px solid #d1d5db;border-radius:10px;box-shadow:0 12px 30px rgba(0,0,0,.15);max-height:320px;overflow:auto;z-index:50}
.psr-drop button{display:block;width:100%;text-align:left;border:0;background:#fff;padding:9px 12px;cursor:pointer;border-bottom:1px solid #f3f4f6}
.psr-drop button:hover,.psr-drop button.on{background:#eef2ff}
.psr-drop .n{font-weight:700;font-size:14px}.psr-drop .m{font-size:12px;color:#4b5563}
.psr-chip{display:inline-flex;align-items:center;gap:8px;background:#eef2ff;color:#3730a3;border-radius:999px;padding:6px 6px 6px 12px;font-weight:700;font-size:13px}
.psr-chip button{border:0;background:#c7d2fe;color:#3730a3;border-radius:999px;width:24px;height:24px;cursor:pointer}
.psr-head{display:flex;gap:16px;flex-wrap:wrap}
.psr-img{width:96px;height:96px;border-radius:12px;object-fit:cover;background:#f3f4f6;border:1px solid #e5e7eb;flex:0 0 96px;display:flex;align-items:center;justify-content:center;color:#9ca3af;font-size:28px}
.psr-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:6px 18px;flex:1;min-width:260px;font-size:13px}
.psr-facts div span{color:#4b5563;display:block;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.4px}
.psr-pill{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:2px 8px}
.psr-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.psr-kpi{border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px;background:#f9fafb}
.psr-kpi .l{font-size:11px;font-weight:700;color:#4b5563;text-transform:uppercase;letter-spacing:.4px}
.psr-kpi .v{font-size:20px;font-weight:800;margin-top:2px}
.psr-kpi .s{font-size:12px;color:#4b5563}
.psr-flow{display:flex;flex-wrap:wrap;gap:6px;align-items:center;font-size:13px;margin-top:10px}
.psr-flow b{padding:3px 8px;border-radius:7px}
.psr-tw{overflow-x:auto;border:1px solid #e5e7eb;border-radius:10px}
.psr-t{width:100%;border-collapse:collapse;font-size:13px;min-width:640px}
.psr-t th{background:#f1f5f9;padding:8px 10px;text-align:left;font-size:12px;font-weight:700;color:#1f2937;white-space:nowrap}
.psr-t td{padding:7px 10px;border-top:1px solid #f1f5f9;white-space:nowrap;text-align:left}
.psr-t td.r,.psr-t th.r{text-align:right}
.psr-t tfoot td{background:#f8fafc;font-weight:800;border-top:2px solid #1f2937}
.psr-empty{color:#4b5563;font-size:13px;padding:10px 2px}
.psr-attrs{display:flex;flex-wrap:wrap;gap:6px}
.psr-attrs span{background:#f3f4f6;border:1px solid #e5e7eb;border-radius:8px;padding:4px 9px;font-size:12px}
.psr-chips{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:10px}
.psr-link{border:0;background:none;color:#4338ca;font-weight:700;font-size:13px;cursor:pointer;padding:4px 6px;text-decoration:underline}
.psr-drop .add-all{background:#f8fafc;color:#3730a3;font-weight:700;font-size:13px;position:sticky;top:0}
.psr-drop .picked .n::after{content:" ✓";color:#047857}
.psr-sum td a,.psr-sum td button.nm{font-weight:700;color:#3730a3;background:none;border:0;padding:0;cursor:pointer;text-align:left}
.psr-sec{border-top:3px solid #4f46e5;margin-top:18px;padding-top:6px}
.psr-sec-h{display:flex;align-items:center;gap:10px;justify-content:space-between;font-size:16px;font-weight:800;margin:4px 0 10px}
@media print{.psr-noprint{display:none!important}.psr-sec{page-break-before:always}}
`
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const monthStart = () => today().slice(0, 8) + '01'
const fmtDate = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? iso : d.toLocaleString(undefined, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) }
const q3 = (n: number) => (+n.toFixed(3)).toLocaleString(undefined, { maximumFractionDigits: 3 })

export default function ProductSalesReport() {
  const [from, setFrom] = useState(monthStart())
  const [to, setTo] = useState(today())
  const [cats, setCats] = useState<{ category_id: number; name: string }[]>([])
  const [cat, setCat] = useState<number | ''>('')
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<ProductHit[]>([])
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const [picked, setPicked] = useState<ProductHit[]>([])
  const [reps, setReps] = useState<ProductReport[]>([])
  const [shown, setShown] = useState<Record<number, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [xlsBusy, setXlsBusy] = useState(false)
  const [cur, setCur] = useState('Rs')
  const boxRef = useRef<HTMLDivElement>(null)
  const inRef = useRef<HTMLInputElement>(null)

  useEffect(() => { productReportCategories().then(setCats).catch(() => {}); fetchCurrency().then((c: any) => setCur(typeof c === 'string' ? c : c?.currency || c?.symbol || 'Rs')).catch(() => {}) }, [])
  // search as you type (or list a category's products)
  useEffect(() => {
    const t = setTimeout(() => {
      if (!q.trim() && !cat) { setHits([]); return }
      searchReportProducts(q, cat || null).then(r => { setHits(r); setHi(0) })
    }, 200)
    return () => clearTimeout(t)
  }, [q, cat])
  useEffect(() => {
    const close = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close); return () => document.removeEventListener('mousedown', close)
  }, [])

  const isPicked = (id: number) => picked.some(p => p.product_id === id)
  const add = (list: ProductHit[]) => {
    const next = [...picked]
    for (const h of list) if (!next.some(p => p.product_id === h.product_id)) next.push(h)
    setPicked(next); return next
  }
  const choose = (h: ProductHit) => {
    if (isPicked(h.product_id)) setPicked(picked.filter(p => p.product_id !== h.product_id))
    else add([h])
    setQ(''); inRef.current?.focus()
  }
  const removeOne = (id: number) => { setPicked(picked.filter(p => p.product_id !== id)); setReps(reps.filter(r => r.product.product_id !== id)) }
  const clearAll = () => { setPicked([]); setReps([]); setQ('') }

  const run = async (list: ProductHit[] = picked) => {
    if (!list.length) { toast.error('Choose a product first.'); return }
    if (!from || !to) { toast.error('Choose the dates.'); return }
    setBusy(true); const r = await fetchProductReports(list.map(p => p.product_id), from, to); setBusy(false)
    if (r.success) { setReps(r.data); setShown(r.data.length <= 3 ? Object.fromEntries(r.data.map(x => [x.product.product_id, true])) : {}) } else toast.error(r.message)
  }
  const excel = async () => {
    if (!picked.length) { toast.error('Choose a product first.'); return }
    setXlsBusy(true)
    try {
      const r = await exportProductReportXlsx(picked.map(p => p.product_id), from, to)
      if (!r.success) { toast.error(r.message); return }
      const bin = atob(r.base64); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      a.download = r.filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 3000)
    } catch { toast.error('Could not make the Excel file') } finally { setXlsBusy(false) }
  }
  const onKey = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi(h => Math.min(h + 1, hits.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)) }
    else if (e.key === 'Escape') setOpen(false)
    else if (e.key === 'Enter') {
      e.preventDefault()
      if (!q.trim()) { if (picked.length) run(); return }
      // a scanned barcode: add it and show the report straight away
      let list = hits
      if (!list.length || !open) list = await searchReportProducts(q, cat || null)
      const h = list[open ? hi : 0]
      if (!h) { toast.error('No product found for that name, barcode or code.'); return }
      const next = add([h]); setQ(''); setOpen(false); run(next)
    }
  }

  const money = (n: number) => `${cur} ${n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
  const sum = (k: keyof ProductReport['period']) => reps.reduce((s, r) => s + (Number(r.period[k]) || 0), 0)
  const multi = reps.length > 1
  const unpicked = hits.filter(h => !isPicked(h.product_id))

  return (
    <div className="psr" data-testid="product-report">
      <style>{css}</style>
      <div className="psr-card psr-noprint">
        <div className="psr-filters">
          <label>From<input type="date" className="psr-in" value={from} onChange={e => setFrom(e.target.value)} data-testid="pr-from" /></label>
          <label>To<input type="date" className="psr-in" value={to} onChange={e => setTo(e.target.value)} data-testid="pr-to" /></label>
          <label>Category
            <select className="psr-in" value={cat} onChange={e => { setCat(e.target.value ? Number(e.target.value) : ''); setOpen(true) }} data-testid="pr-cat">
              <option value="">All categories</option>
              {cats.map(c => <option key={c.category_id} value={c.category_id}>{c.name}</option>)}
            </select>
          </label>
          <div className="psr-search" ref={boxRef} style={{ gridColumn: 'span 2' }}>
            <label>Add products — name, barcode, code or SKU
              <input ref={inRef} className="psr-in" value={q} placeholder="Type or scan a barcode…" autoComplete="off" data-testid="pr-search"
                onChange={e => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onKeyDown={onKey} />
            </label>
            {open && hits.length > 0 && (
              <div className="psr-drop" role="listbox" aria-multiselectable="true" data-testid="pr-results">
                {unpicked.length > 1 && (
                  <button type="button" className="add-all" onClick={() => { add(unpicked); setQ(''); setOpen(false) }} data-testid="pr-add-all">
                    <i className="fa fa-plus" aria-hidden="true" /> Add all {unpicked.length} shown
                  </button>
                )}
                {hits.map((h, i) => (
                  <button type="button" key={h.product_id} className={`${i === hi ? 'on' : ''} ${isPicked(h.product_id) ? 'picked' : ''}`} onMouseDown={e => e.preventDefault()} onClick={() => choose(h)} role="option" aria-selected={isPicked(h.product_id)} data-testid="pr-hit">
                    <div className="n">{h.name} {h.status !== 1 && <span className="psr-pill" style={{ background: '#fee2e2', color: '#991b1b' }}>inactive</span>}</div>
                    <div className="m">{h.category}{h.code ? ` · ${h.code}` : ''}{h.barcode && h.barcode !== h.code ? ` · ${h.barcode}` : ''}{h.sku ? ` · SKU ${h.sku}` : ''}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="psr-btn" onClick={() => run()} disabled={busy || !picked.length} data-testid="pr-run">{busy ? 'Loading…' : 'Show report'}</button>
            <button type="button" className="psr-btn ghost" onClick={excel} disabled={xlsBusy || !picked.length} data-testid="pr-xlsx" title="Download as an Excel file"><i className="fa fa-file-excel-o" aria-hidden="true" /> {xlsBusy ? '…' : 'Excel'}</button>
          </div>
        </div>
        {picked.length > 0 && (
          <div className="psr-chips">
            <span style={{ fontSize: 12, fontWeight: 700, color: '#4b5563' }}>{picked.length} product{picked.length > 1 ? 's' : ''}:</span>
            {picked.map(p => <span key={p.product_id} className="psr-chip" data-testid="pr-picked">{p.name}<button type="button" aria-label={`Remove ${p.name}`} onClick={() => removeOne(p.product_id)}>×</button></span>)}
            {picked.length > 1 && <button type="button" className="psr-link" onClick={clearAll} data-testid="pr-clear">Clear all</button>}
          </div>
        )}
      </div>

      {reps.length > 0 && (
        <div id="psr-print">
          {multi && (
            <div className="psr-card" data-testid="pr-summary">
              <h3 style={{ justifyContent: 'space-between' }}>
                <span>Product Sales Report · {reps[0].period.from} to {reps[0].period.to} · {reps.length} products</span>
                <span className="psr-noprint" style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="psr-btn ghost" onClick={excel} disabled={xlsBusy}><i className="fa fa-file-excel-o" /> Excel</button>
                  <button type="button" className="psr-btn ghost" onClick={() => printElementAs('report', 'psr-print', 'Product sales report')} data-testid="pr-print-all"><i className="fa fa-print" /> Print</button>
                </span>
              </h3>
              <div className="psr-tw">
                <table className="psr-t psr-sum" style={{ minWidth: 1000 }}>
                  <thead><tr><th>Product</th><th>Code</th><th>Category</th><th className="r">Purchased</th><th className="r">Sold</th><th className="r">Revenue</th><th className="r">Profit</th><th className="r">Returned</th><th className="r">Refunded</th><th className="r">Given in exch.</th><th className="r">Damaged</th><th className="r">Stock left</th></tr></thead>
                  <tbody>
                    {reps.map(r => (
                      <tr key={r.product.product_id} data-testid="pr-sum-row">
                        <td><button type="button" className="nm" onClick={() => { setShown(s => ({ ...s, [r.product.product_id]: true })); setTimeout(() => document.getElementById(`psr-p${r.product.product_id}`)?.scrollIntoView({ behavior: 'smooth' }), 50) }}>{r.product.name}</button>
                          {r.product.attributes.length > 0 && <div style={{ fontSize: 11, color: '#4b5563' }}>{r.product.attributes.map(a => `${a.name}: ${a.value}`).join(' · ')}</div>}</td>
                        <td>{r.product.code}</td><td>{r.product.category}</td>
                        <td className="r">{q3(r.period.purchased)}</td><td className="r">{q3(r.period.sold)}</td><td className="r">{money(r.period.revenue)}</td>
                        <td className="r" style={{ color: r.period.profit >= 0 ? '#047857' : '#b91c1c' }}>{money(r.period.profit)}</td>
                        <td className="r">{q3(r.period.returned)}</td><td className="r">{money(r.period.refunded)}</td><td className="r">{q3(r.period.exchangedOut)}</td><td className="r">{q3(r.period.damaged)}</td>
                        <td className="r"><b>{q3(r.stockNow)} {r.product.unit}</b></td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr data-testid="pr-sum-total"><td colSpan={3}>Total ({reps.length})</td><td className="r">{q3(sum('purchased'))}</td><td className="r">{q3(sum('sold'))}</td><td className="r">{money(sum('revenue'))}</td><td className="r">{money(sum('profit'))}</td><td className="r">{q3(sum('returned'))}</td><td className="r">{money(sum('refunded'))}</td><td className="r">{q3(sum('exchangedOut'))}</td><td className="r">{q3(sum('damaged'))}</td><td className="r">{q3(reps.reduce((s, r) => s + r.stockNow, 0))}</td></tr></tfoot>
                </table>
              </div>
              <div className="psr-noprint" style={{ marginTop: 8, display: 'flex', gap: 8 }}>
                <button type="button" className="psr-link" onClick={() => setShown(Object.fromEntries(reps.map(x => [x.product.product_id, true])))} data-testid="pr-expand-all">Show every product&apos;s details</button>
                <button type="button" className="psr-link" onClick={() => setShown({})}>Hide details</button>
              </div>
            </div>
          )}
          {reps.map(rep => (multi && !shown[rep.product.product_id]) ? null : (
            <div key={rep.product.product_id} id={`psr-p${rep.product.product_id}`} className={multi ? 'psr-sec' : ''}>
              {multi && <div className="psr-sec-h"><span>{rep.product.name}</span><button type="button" className="psr-link psr-noprint" onClick={() => setShown(s => ({ ...s, [rep.product.product_id]: false }))}>Hide</button></div>}
              <ProductDetail rep={rep} money={money} single={!multi} onExcel={excel} />
            </div>
          ))}
        </div>
      )}
      {!reps.length && <div className="psr-card psr-empty">Choose the dates and add one or more products by name, barcode, code or SKU (or pick a category and <b>Add all</b>), then press <b>Show report</b>. Scanning a barcode adds it and shows the report straight away. <b>Excel</b> downloads everything as a spreadsheet.</div>}
    </div>
  )
}

/** One product's full report: details and attributes, stock in the period, and every dated line. */
function ProductDetail({ rep, money, single, onExcel }: { rep: ProductReport; money: (n: number) => string; single: boolean; onExcel: () => void }) {
  const P = rep.product, D = rep.period
  const unit = P.unit || ''
  const totals = useMemo(() => ({
    salesQty: rep.sales.reduce((s, x) => s + x.qty, 0), salesTotal: rep.sales.reduce((s, x) => s + x.total, 0), salesProfit: rep.sales.reduce((s, x) => s + x.profit, 0),
    purQty: rep.purchases.reduce((s, x) => s + x.qty, 0), purTotal: rep.purchases.reduce((s, x) => s + x.total, 0),
    retQty: rep.returns.reduce((s, x) => s + x.qty, 0), retVal: rep.returns.reduce((s, x) => s + x.value, 0),
  }), [rep])
  const table = <T,>(title: string, icon: string, rows: T[], head: React.ReactNode, row: (r: T, i: number) => React.ReactNode, foot?: React.ReactNode, testid?: string) => (
    <div className="psr-card" data-testid={testid}>
      <h3><i className={`fa ${icon}`} aria-hidden="true" /> {title} <span style={{ fontWeight: 600, color: '#4b5563', fontSize: 13 }}>({rows.length})</span></h3>
      {rows.length === 0 ? <div className="psr-empty">None in this period.</div> : (
        <div className="psr-tw"><table className="psr-t"><thead>{head}</thead><tbody>{rows.map(row)}</tbody>{foot && <tfoot>{foot}</tfoot>}</table></div>
      )}
    </div>
  )
  return (
    <>
          <div className="psr-card">
            <h3 style={{ justifyContent: 'space-between' }}>
              <span>{single ? 'Single Product Report' : 'Product details'} · {D.from} to {D.to}</span>
              {single && <span className="psr-noprint" style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="psr-btn ghost" onClick={onExcel}><i className="fa fa-file-excel-o" /> Excel</button>
                <button type="button" className="psr-btn ghost" onClick={() => printElementAs('report', 'psr-print', `${P.name} report`)} data-testid="pr-print"><i className="fa fa-print" /> Print</button>
              </span>}
            </h3>
            <div className="psr-head">
              {P.image ? <img src={P.image} alt="" className="psr-img" /> : <div className="psr-img"><i className="fa fa-cube" aria-hidden="true" /></div>}
              <div style={{ flex: 1, minWidth: 260 }}>
                <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 6 }} data-testid="pr-name">{P.name} <span className="psr-pill" style={P.status === 'Active' ? { background: '#dcfce7', color: '#166534' } : { background: '#fee2e2', color: '#991b1b' }}>{P.status}</span></div>
                <div className="psr-facts" data-testid="pr-facts">
                  <div><span>Code</span>{P.code || '—'}</div>
                  <div><span>Barcode</span>{P.barcode || '—'}</div>
                  {P.sku && <div><span>SKU</span>{P.sku}</div>}
                  {P.scale_code && <div><span>Scale code</span>{P.scale_code}</div>}
                  <div><span>Category</span>{P.category}{P.subcategory ? ` › ${P.subcategory}` : ''}</div>
                  <div><span>Unit</span>{P.unit || '—'}{P.packet_size > 0 ? ` · packet ${P.packet_size}` : ''}</div>
                  <div><span>Buying price</span>{money(P.buying_price)}</div>
                  <div><span>Selling price</span>{money(P.selling_price)}</div>
                  {P.tax && <div><span>Tax</span>{P.tax}</div>}
                  {P.warranty && <div><span>Warranty</span>{P.warranty}</div>}
                  {P.expiry && <div><span>Expiry</span>{P.expiry}</div>}
                  {P.made_here && <div><span>Made</span>In-house</div>}
                </div>
                {P.attributes.length > 0 && (
                  <div style={{ marginTop: 10 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#4b5563', textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 4 }}>Attributes</div>
                    <div className="psr-attrs" data-testid="pr-attrs">{P.attributes.map((a, i) => <span key={i}><b>{a.name}:</b> {a.value}</span>)}</div>
                  </div>
                )}
                {P.tags.length > 0 && <div style={{ marginTop: 8 }} className="psr-attrs">{P.tags.map(t => <span key={t}>#{t}</span>)}</div>}
                {P.note && <div style={{ marginTop: 8, fontSize: 13, color: '#374151' }}>{P.note}</div>}
              </div>
            </div>
          </div>

          <div className="psr-card">
            <h3><i className="fa fa-cubes" aria-hidden="true" /> Stock</h3>
            <div className="psr-kpis" data-testid="pr-kpis">
              <div className="psr-kpi"><div className="l">Purchased</div><div className="v" data-testid="pr-purchased">{q3(D.purchased)} {unit}</div><div className="s">{money(D.purchaseCost)}</div></div>
              <div className="psr-kpi"><div className="l">Sold</div><div className="v" data-testid="pr-sold">{q3(D.sold)} {unit}</div><div className="s">{money(D.revenue)} · avg {money(D.avgPrice)}</div></div>
              <div className="psr-kpi"><div className="l">Returned by customers</div><div className="v" data-testid="pr-returned">{q3(D.returned)} {unit}</div><div className="s">{money(D.refunded)} refunded</div></div>
              <div className="psr-kpi"><div className="l">Given in exchange</div><div className="v">{q3(D.exchangedOut)} {unit}</div></div>
              <div className="psr-kpi"><div className="l">Damaged / wastage</div><div className="v">{q3(D.damaged)} {unit}</div></div>
              {(D.transferIn > 0 || D.transferOut > 0) && <div className="psr-kpi"><div className="l">Transfers</div><div className="v">+{q3(D.transferIn)} / −{q3(D.transferOut)}</div></div>}
              <div className="psr-kpi"><div className="l">Profit</div><div className="v" style={{ color: D.profit >= 0 ? '#047857' : '#b91c1c' }} data-testid="pr-profit">{money(D.profit)}</div><div className="s">cost {money(D.cost)}</div></div>
              <div className="psr-kpi" style={{ background: '#eef2ff', borderColor: '#c7d2fe' }}><div className="l">Stock left now</div><div className="v" data-testid="pr-left">{q3(rep.stockNow)} {unit}</div></div>
            </div>
            <div className="psr-flow" data-testid="pr-flow">
              <span>In this period:</span>
              <b style={{ background: '#dcfce7' }}>+{q3(D.purchased)} bought</b>
              <b style={{ background: '#dcfce7' }}>+{q3(D.returned)} returned</b>
              {D.transferIn > 0 && <b style={{ background: '#dcfce7' }}>+{q3(D.transferIn)} transferred in</b>}
              <b style={{ background: '#fee2e2' }}>−{q3(D.sold)} sold</b>
              {D.exchangedOut > 0 && <b style={{ background: '#fee2e2' }}>−{q3(D.exchangedOut)} exchanged</b>}
              {D.damaged > 0 && <b style={{ background: '#fee2e2' }}>−{q3(D.damaged)} damaged</b>}
              {D.transferOut > 0 && <b style={{ background: '#fee2e2' }}>−{q3(D.transferOut)} transferred out</b>}
              <span>= <b style={{ background: '#f3f4f6' }}>{D.netMovement >= 0 ? '+' : ''}{q3(D.netMovement)} {unit}</b></span>
            </div>
            <div style={{ marginTop: 10, fontSize: 13, color: '#374151' }} data-testid="pr-alltime">
              <b>All time:</b> bought {q3(rep.allTime.purchased)} · sold {q3(rep.allTime.sold)} · returned {q3(rep.allTime.returned)} · damaged {q3(rep.allTime.damaged)} · <b>left {q3(rep.stockNow)} {unit}</b>
            </div>
            {rep.shops.length > 1 && (
              <div className="psr-tw" style={{ marginTop: 10 }}>
                <table className="psr-t" style={{ minWidth: 420 }}>
                  <thead><tr><th>Shop</th><th className="r">Stock</th><th className="r">Buying</th><th className="r">Selling</th></tr></thead>
                  <tbody>{rep.shops.map(s => <tr key={s.shop_id}><td>{s.shop}</td><td className="r">{q3(s.stock)} {unit}</td><td className="r">{money(s.buying_price)}</td><td className="r">{money(s.selling_price)}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </div>

          {table('Sales', 'fa-shopping-cart', rep.sales,
            <tr><th>Date</th><th>Invoice</th><th>Customer</th><th className="r">Qty</th><th className="r">Price</th><th className="r">Total</th><th className="r">Profit</th><th>Payment</th>{rep.shops.length > 1 && <th>Shop</th>}<th>Status</th></tr>,
            (r, i) => <tr key={i}><td>{fmtDate(r.date)}</td><td><Link href={`/dashboard/order-process/invoice/${r.order_id}?isOrder=false`}>{r.ref}</Link></td><td>{r.customer}</td><td className="r">{q3(r.qty)}</td><td className="r">{money(r.price)}</td><td className="r">{money(r.total)}</td><td className="r">{money(r.profit)}</td><td style={{ textTransform: 'capitalize' }}>{r.method}</td>{rep.shops.length > 1 && <td>{r.shop}</td>}<td>{r.status}</td></tr>,
            <tr><td colSpan={3}>Total</td><td className="r">{q3(totals.salesQty)}</td><td /><td className="r">{money(totals.salesTotal)}</td><td className="r">{money(totals.salesProfit)}</td><td colSpan={rep.shops.length > 1 ? 3 : 2} /></tr>, 'pr-sales')}

          {table('Purchases', 'fa-truck', rep.purchases,
            <tr><th>Date</th><th>Purchase</th><th>Supplier</th><th className="r">Qty</th><th className="r">Unit cost</th><th className="r">Total</th>{rep.shops.length > 1 && <th>Shop</th>}</tr>,
            (r, i) => <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.ref}</td><td>{r.supplier}</td><td className="r">{q3(r.qty)}</td><td className="r">{money(r.cost)}</td><td className="r">{money(r.total)}</td>{rep.shops.length > 1 && <td>{r.shop}</td>}</tr>,
            <tr><td colSpan={3}>Total</td><td className="r">{q3(totals.purQty)}</td><td /><td className="r">{money(totals.purTotal)}</td>{rep.shops.length > 1 && <td />}</tr>, 'pr-purchases')}

          {table('Returns & exchanges', 'fa-undo', rep.returns,
            <tr><th>Date</th><th>Return</th><th>Invoice</th><th>Customer</th><th>Type</th><th className="r">Qty</th><th className="r">Value</th><th>Refund by</th><th>Done by</th></tr>,
            (r, i) => <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.ref}</td><td><Link href={`/dashboard/order-process/invoice/${r.order_id}?isOrder=false`}>{r.order}</Link></td><td>{r.customer}</td><td>{r.kind}</td><td className="r">{q3(r.qty)}</td><td className="r">{money(r.value)}</td><td style={{ textTransform: 'capitalize' }}>{r.method.replace('_', ' ') || '—'}</td><td>{r.by}</td></tr>,
            <tr><td colSpan={5}>Total</td><td className="r">{q3(totals.retQty)}</td><td className="r">{money(totals.retVal)}</td><td colSpan={2} /></tr>, 'pr-returns')}

          {(rep.damages.length > 0) && table('Damage / wastage', 'fa-trash', rep.damages,
            <tr><th>Date</th><th className="r">Qty</th><th>Shop</th></tr>,
            (r, i) => <tr key={i}><td>{r.date}</td><td className="r">{q3(r.qty)}</td><td>{r.shop}</td></tr>)}

          {(rep.transfers.length > 0) && table('Transfers', 'fa-exchange', rep.transfers,
            <tr><th>Date</th><th>Transfer</th><th>Direction</th><th>From</th><th>To</th><th className="r">Qty</th><th>Status</th></tr>,
            (r, i) => <tr key={i}><td>{fmtDate(r.date)}</td><td>{r.ref}</td><td>{r.direction === 'in' ? 'In' : 'Out'}</td><td>{r.from}</td><td>{r.to}</td><td className="r">{q3(r.qty)}</td><td>{r.status}</td></tr>)}
    </>
  )
}
