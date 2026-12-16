'use client'
// Product → Barcode Print. Products grouped by category; pick Barcode, QR or SKU for a product, see the real label,
// press Print, say how many — they go through QZ Tray to the label printer from Settings → Printer, one per label.
import React, { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import FetchProduct from './actions/FetchProduct'
import { codeSvg, defaultLayout, labelDims, labelDoc, labelHtml, labelPrinter, printLabels, type PrintSetup } from '@/lib/print/thermal'

type Row = { id: number; name: string; code: string; sku: string; price: number; category: string }
type Pick = { row: Row; type: 'barcode' | 'qr'; value: string; via: 'code' | 'sku' }

const css = `
.bp{padding:16px;max-width:1280px;margin:0 auto;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#111827}
.bp h2{font-size:20px;font-weight:800;margin:0 0 4px}.bp .sub{color:#6B7280;margin:0 0 14px}
.bp-grid{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:16px;align-items:start}
@media(max-width:980px){.bp-grid{grid-template-columns:1fr}}
.bp-card{background:#fff;border:1px solid #E5E7EB;border-radius:12px;padding:14px;margin-bottom:14px}
.bp-tools{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.bp-tools input,.bp-tools select{height:38px;border:1px solid #D1D5DB;border-radius:8px;padding:0 10px;font-size:14px;background:#fff}
.bp-tools input{flex:1;min-width:200px}
.bp-cat{border:1px solid #E5E7EB;border-radius:10px;margin-bottom:8px;overflow:hidden}
.bp-cat>button{width:100%;display:flex;justify-content:space-between;align-items:center;background:#F9FAFB;border:0;padding:10px 12px;font-weight:800;font-size:14px;cursor:pointer;text-align:left}
.bp-cat>button span{font-weight:600;color:#6B7280;font-size:12px}
.bp-item{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 12px;border-top:1px solid #F3F4F6;flex-wrap:wrap}
.bp-item.on{background:#EFF6FF}
.bp-item .nm{font-weight:700;font-size:13px}.bp-item .cd{font-size:12px;color:#6B7280}
.bp-btns{display:flex;gap:4px;flex-wrap:wrap}
.bp-b{height:30px;border-radius:7px;border:1px solid #D1D5DB;background:#fff;padding:0 10px;font-size:12px;font-weight:700;cursor:pointer}
.bp-b.on{background:#111827;color:#fff;border-color:#111827}
.bp-btn{height:42px;border-radius:9px;border:1px solid #111827;background:#111827;color:#fff;padding:0 18px;font-weight:800;cursor:pointer;font-size:15px}
.bp-btn.ghost{background:#fff;color:#111827;border-color:#D1D5DB}
.bp-btn:disabled{opacity:.5;cursor:not-allowed}
.bp-prev{position:sticky;top:12px}
.bp-lbl{background:#F3F4F6;border-radius:12px;padding:18px;display:flex;justify-content:center;align-items:center;min-height:160px}
.bp-warn{background:#FEF3C7;border:1px solid #FCD34D;color:#92400E;border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:10px}
.bp-ok{background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;border-radius:10px;padding:8px 12px;font-size:13px;margin-bottom:10px}
.bp-modal{position:fixed;inset:0;background:rgba(17,24,39,.45);display:flex;align-items:center;justify-content:center;z-index:2000;padding:16px}
.bp-modal>div{background:#fff;border-radius:14px;padding:20px;width:100%;max-width:360px;box-shadow:0 20px 40px rgba(0,0,0,.25)}
.bp-modal h3{margin:0 0 4px;font-size:18px;font-weight:800}
.bp-modal input{width:100%;height:52px;font-size:24px;font-weight:800;text-align:center;border:2px solid #111827;border-radius:10px;margin:12px 0}
.bp-qk{display:flex;gap:6px;margin-bottom:12px}.bp-qk button{flex:1}
`

export default function BarcodePrint() {
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('')
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [pick, setPick] = useState<Pick | null>(null)
  const [printers, setPrinters] = useState<{ barcode: PrintSetup | null; qr: PrintSetup | null } | null>(null)
  const [preview, setPreview] = useState('')
  const [ask, setAsk] = useState(false)
  const [count, setCount] = useState('1')
  const [busy, setBusy] = useState(false)
  const countRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    FetchProduct().then((data: any[]) => {
      setRows(data.filter(p => p.status !== 0).map(p => ({
        id: p.product_id, name: p.product_name, code: p.product_code || '', sku: p.sku || '',
        price: Number(p.prices?.[0]?.selling_price || 0), category: p.category?.category_name || 'No category',
      })).filter(r => r.code || r.sku))
      setLoading(false)
    }).catch(() => { setLoading(false); toast.error('Could not load products') })
    Promise.all([labelPrinter('barcode'), labelPrinter('qr')]).then(([barcode, qr]) => setPrinters({ barcode, qr }))
  }, [])

  const cats = useMemo(() => Array.from(new Set(rows.map(r => r.category))).sort((a, b) => a.localeCompare(b)), [rows])
  const groups = useMemo(() => {
    const s = q.trim().toLowerCase()
    const hit = rows.filter(r => (!cat || r.category === cat) && (!s || r.name.toLowerCase().includes(s) || r.code.toLowerCase().includes(s) || r.sku.toLowerCase().includes(s)))
    const m = new Map<string, Row[]>()
    for (const r of hit) { if (!m.has(r.category)) m.set(r.category, []); m.get(r.category)!.push(r) }
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0])).map(([c, items]) => ({ c, items: items.sort((a, b) => a.name.localeCompare(b.name)) }))
  }, [rows, q, cat])
  const searching = q.trim() !== '' || cat !== ''
  useEffect(() => { setOpen({}) }, [q, cat]) // a new search / filter opens what matches, even if it was collapsed
  // small shops see everything open; big catalogues start collapsed (search / filter opens what matches)
  const isOpen = (c: string) => open[c] ?? (searching || groups.length === 1 || rows.length <= 60)

  const printer = pick ? (pick.type === 'qr' ? printers?.qr : printers?.barcode) : null
  const layout = printer?.layout || defaultLayout
  const dims = labelDims(layout)
  const scale = Math.min(5, 320 / Math.max(dims.w, 1), 240 / Math.max(dims.h, 1))

  useEffect(() => {
    if (!pick) { setPreview(''); return }
    let off = false
    codeSvg(pick.type, pick.value).then(svg => {
      if (off) return
      setPreview(svg ? labelDoc(layout, pick.type, labelHtml(layout, { name: pick.row.name, code: pick.value, price: pick.row.price }, svg)) : '')
    })
    return () => { off = true }
  }, [pick, layout])

  const choose = (row: Row, type: 'barcode' | 'qr', via: 'code' | 'sku') => setPick({ row, type, via, value: via === 'sku' ? row.sku : row.code })

  const startPrint = () => {
    if (!pick) return
    if (!printer) { toast.error('No label printer yet — add one in Settings → Printer.'); return }
    setCount('1'); setAsk(true)
    setTimeout(() => countRef.current?.select(), 50)
  }
  const doPrint = async () => {
    if (!pick || busy) return
    const n = Math.floor(Number(count))
    if (!(n >= 1 && n <= 1000)) { toast.error('Enter how many labels: 1 to 1000.'); return }
    setBusy(true)
    const r = await printLabels(pick.type, { name: pick.row.name, code: pick.value, price: pick.row.price }, n)
    setBusy(false)
    if (r.ok) { setAsk(false); toast.success(`${n} label${n > 1 ? 's' : ''} sent to ${printer?.name}`) }
    else toast.error(r.error)
  }

  const noPrinter = printers && !printers.barcode && !printers.qr

  return (
    <div>
      <style>{css}</style>
      <div className="bp" data-testid="barcode-page">
        <h2><i className="fa fa-barcode" /> Barcode &amp; QR labels</h2>
        <p className="sub">Pick a product, choose Barcode or QR, check the label, press Print. Labels go straight to your label printer — one code per label.</p>

        {noPrinter && (
          <div className="bp-warn" data-testid="bp-noprinter">
            <b>No label printer set up yet.</b> Go to <Link href="/dashboard/settings/printer-settings">Settings → Printer Settings</Link> → Add → Applies To: <b>Barcode Labels</b>, type your label printer's name (e.g. IT-505U) and choose the label size.
          </div>
        )}

        <div className="bp-grid">
          <div className="bp-card">
            <div className="bp-tools">
              <input type="search" placeholder="Search name, code or SKU…" value={q} onChange={e => setQ(e.target.value)} data-testid="bp-search" />
              <select value={cat} onChange={e => setCat(e.target.value)} data-testid="bp-cat">
                <option value="">All categories</option>
                {cats.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
              <button type="button" className="bp-b" onClick={() => setOpen(Object.fromEntries(groups.map(g => [g.c, true])))}>Expand all</button>
              <button type="button" className="bp-b" onClick={() => setOpen(Object.fromEntries(groups.map(g => [g.c, false])))}>Collapse all</button>
            </div>
            {loading ? <p>Loading products…</p> : groups.length === 0 ? <p data-testid="bp-empty">No products found.</p> : groups.map(g => (
              <div className="bp-cat" key={g.c} data-testid="bp-group">
                <button type="button" onClick={() => setOpen(o => ({ ...o, [g.c]: !isOpen(g.c) }))} aria-expanded={isOpen(g.c)}>
                  <b><i className={`fa fa-chevron-${isOpen(g.c) ? 'down' : 'right'}`} style={{ width: 16 }} /> {g.c}</b><span>{g.items.length} product{g.items.length > 1 ? 's' : ''}</span>
                </button>
                {isOpen(g.c) && g.items.map(r => (
                  <div className={`bp-item ${pick?.row.id === r.id ? 'on' : ''}`} key={r.id} data-testid="bp-item">
                    <div><div className="nm">{r.name}</div><div className="cd">{r.code}{r.sku ? ` · SKU ${r.sku}` : ''}{r.price > 0 ? ` · Rs ${r.price.toLocaleString()}` : ''}</div></div>
                    <div className="bp-btns">
                      {r.code && <>
                        <button type="button" className={`bp-b ${pick?.row.id === r.id && pick.type === 'barcode' && pick.via === 'code' ? 'on' : ''}`} onClick={() => choose(r, 'barcode', 'code')} data-testid="bp-barcode"><i className="fa fa-barcode" /> Barcode</button>
                        <button type="button" className={`bp-b ${pick?.row.id === r.id && pick.type === 'qr' ? 'on' : ''}`} onClick={() => choose(r, 'qr', 'code')} data-testid="bp-qr"><i className="fa fa-qrcode" /> QR</button>
                      </>}
                      {r.sku && <button type="button" className={`bp-b ${pick?.row.id === r.id && pick.via === 'sku' ? 'on' : ''}`} onClick={() => choose(r, 'barcode', 'sku')} data-testid="bp-sku">SKU</button>}
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>

          <div className="bp-prev">
            <div className="bp-card">
              <h3 style={{ fontSize: 15, fontWeight: 800, margin: '0 0 10px' }}><i className="fa fa-eye" /> Label {pick ? `· ${dims.w} × ${dims.h} mm` : ''}</h3>
              {!pick ? <p className="sub" data-testid="bp-none">Choose Barcode, QR or SKU on a product.</p> : <>
                {printer
                  ? <div className="bp-ok" data-testid="bp-printer">Prints on <b>{printer.name}</b>{pick.type === 'qr' && !printer.layout.documents.includes('qr') ? ' (your barcode label printer)' : ''}</div>
                  : <div className="bp-warn">No label printer for {pick.type === 'qr' ? 'QR' : 'barcode'} labels — <Link href="/dashboard/settings/printer-settings">add one in Printer Settings</Link>.</div>}
                <div className="bp-lbl">
                  {preview ? (
                    <div style={{ position: 'relative', width: dims.w * scale, height: dims.h * scale }}>
                      <iframe title="Label preview" srcDoc={preview} scrolling="no" data-testid="bp-preview"
                        style={{ position: 'absolute', top: 0, left: 0, border: '1px dashed #9CA3AF', background: '#fff', width: `${dims.w}mm`, height: `${dims.h}mm`, transform: `scale(${scale / 3.7795})`, transformOrigin: 'top left' }} />
                    </div>
                  ) : <span className="sub">"{pick.value}" can't be made into a barcode.</span>}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button type="button" className="bp-btn" style={{ flex: 1 }} onClick={startPrint} disabled={!printer || !preview} data-testid="print-labels"><i className="fa fa-print" /> Print</button>
                  <button type="button" className="bp-btn ghost" onClick={() => setPick(null)}>Clear</button>
                </div>
                <div className="sub" style={{ fontSize: 12, marginTop: 8 }}>Name, price and code text can be switched on or off in Printer Settings.</div>
              </>}
            </div>
          </div>
        </div>
      </div>

      {ask && pick && (
        <div className="bp-modal" onClick={() => !busy && setAsk(false)}>
          <div onClick={e => e.stopPropagation()} role="dialog" aria-label="How many labels?">
            <h3>How many labels?</h3>
            <div className="sub" style={{ margin: 0 }}>{pick.row.name} · {pick.type === 'qr' ? 'QR' : 'Barcode'} {pick.value}</div>
            <input ref={countRef} type="number" min={1} max={1000} value={count} autoFocus
              onChange={e => setCount(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') doPrint(); if (e.key === 'Escape') setAsk(false) }} data-testid="label-count" />
            <div className="bp-qk">{[1, 5, 10, 50, 100].map(n => <button key={n} type="button" className="bp-b" onClick={() => setCount(String(n))}>{n}</button>)}</div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="bp-btn" style={{ flex: 1 }} onClick={doPrint} disabled={busy} data-testid="label-go">{busy ? 'Sending…' : 'Print'}</button>
              <button type="button" className="bp-btn ghost" onClick={() => setAsk(false)} disabled={busy}>Cancel</button>
            </div>
            <div className="sub" style={{ fontSize: 12, marginTop: 8 }}>1 to 1000 · press Enter to print</div>
          </div>
        </div>
      )}
    </div>
  )
}
