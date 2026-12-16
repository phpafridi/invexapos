'use client'
// Settings → Printer. Every print in the app (receipts, kitchen tickets, invoices, returns, purchase, tailor and
// bakery slips, instalments, warranty, payslips, reports, barcode labels) goes to the printer chosen here for that
// kind of document, on its paper, with its look. See src/lib/print/thermal.ts.
import React, { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import DeleteConfirmDialog from '@/components/shared/DeleteConfirmDialog'
import { DOC_KINDS, LABEL_SIZES, defaultLayout, parseLayout, slipCss, business, testPrint, forgetPrinters, isLabelKind, isLabelPrinter, labelDims, codeSvg, labelHtml, labelDoc, printLabelsWith, qzPrinters, type DocKind, type PrintLayout, type PrintSetup, type PrinterRow } from '@/lib/print/thermal'

type Applies = 'all' | 'choose' | 'barcode' | 'qr' | 'labels'
const APPLIES: { v: Applies; t: string }[] = [
  { v: 'all', t: 'All documents (receipts, invoices, slips, reports)' },
  { v: 'choose', t: 'Choose documents…' },
  { v: 'barcode', t: 'Barcode Labels' },
  { v: 'qr', t: 'QR Code Labels' },
  { v: 'labels', t: 'Barcode + QR Code Labels' },
]
const appliesOf = (docs: DocKind[]): Applies =>
  !docs.length ? 'all' : isLabelPrinter(docs) ? (docs.length === 2 ? 'labels' : docs[0] === 'qr' ? 'qr' : 'barcode') : 'choose'
const docsFor = (a: Applies, prev: DocKind[]): DocKind[] =>
  a === 'all' ? [] : a === 'barcode' ? ['barcode'] : a === 'qr' ? ['qr'] : a === 'labels' ? ['barcode', 'qr'] : (prev.filter(k => !isLabelKind(k)).length ? prev.filter(k => !isLabelKind(k)) : ['receipt'])

type Form = { printer_id: number | null; name: string; paper: number; isDefault: boolean; layout: PrintLayout }
const blank = (): Form => ({ printer_id: null, name: '', paper: 80, isDefault: false, layout: { ...defaultLayout, documents: [] } })
const PAPERS = [{ v: 58, t: '58 mm thermal roll' }, { v: 80, t: '80 mm thermal roll' }, { v: 210, t: 'A4 (normal printer)' }]
const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

const css = `
.ps{padding:16px;max-width:1280px;margin:0 auto;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#111827}
.ps h2{font-size:20px;font-weight:800;margin:0 0 4px}.ps .sub{color:#6B7280;margin:0 0 14px}
.ps-grid{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:16px;align-items:start}
@media(max-width:980px){.ps-grid{grid-template-columns:1fr}}
.ps-card{background:#fff;border:1px solid #E5E7EB;border-radius:12px;padding:16px;margin-bottom:14px}
.ps-card h3{font-size:15px;font-weight:800;margin:0 0 10px;display:flex;align-items:center;gap:8px}
.ps-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:10px}
.ps label.l{display:block;font-size:12px;font-weight:700;color:#374151;margin:0 0 4px}
.ps input[type=text],.ps input[type=number],.ps select{width:100%;height:38px;border:1px solid #D1D5DB;border-radius:8px;padding:0 10px;font-size:14px;background:#fff}
.ps .hint{font-size:12px;color:#6B7280;margin-top:3px}
.ps-docs{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:6px}
.ps-chk{display:flex;gap:8px;align-items:flex-start;border:1px solid #E5E7EB;border-radius:8px;padding:8px 10px;cursor:pointer;margin:0;font-weight:400}
.ps-chk.on{border-color:#2563EB;background:#EFF6FF}.ps-chk b{display:block;font-size:13px}.ps-chk span{font-size:11px;color:#6B7280}
.ps-sw{display:flex;gap:8px;align-items:center;font-size:13px;margin:0 0 6px;font-weight:500}
.ps-seg{display:inline-flex;border:1px solid #D1D5DB;border-radius:8px;overflow:hidden}
.ps-seg button{border:0;background:#fff;padding:7px 12px;font-size:13px;cursor:pointer}.ps-seg button.on{background:#111827;color:#fff}
.ps-btn{height:38px;border-radius:8px;border:1px solid #111827;background:#111827;color:#fff;padding:0 16px;font-weight:700;cursor:pointer}
.ps-btn.ghost{background:#fff;color:#111827;border-color:#D1D5DB}.ps-btn.sm{height:30px;padding:0 10px;font-size:12px}
.ps-btn:disabled{opacity:.5}
.ps-prev{position:sticky;top:12px}
.ps-paper{background:#F3F4F6;border-radius:12px;padding:14px;display:flex;justify-content:center}
.ps-paper iframe{border:0;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.12);height:560px}
.ps-list table{width:100%;border-collapse:collapse;font-size:13px}.ps-list th,.ps-list td{padding:8px;border-bottom:1px solid #F3F4F6;text-align:left;vertical-align:top}
.ps-tag{display:inline-block;background:#F3F4F6;border-radius:999px;padding:1px 8px;font-size:11px;margin:1px}
.ps-def{background:#DCFCE7;color:#166534}
.ps-qz{display:inline-flex;align-items:center;gap:6px;font-size:12px;border-radius:999px;padding:3px 10px;font-weight:700}
.ps-qz.ok{background:#DCFCE7;color:#166534}.ps-qz.no{background:#FEE2E2;color:#991B1B}
.ps-lblbox{background:#F3F4F6;border-radius:12px;padding:18px;display:flex;justify-content:center;align-items:center;min-height:180px}
.ps-lblbox iframe{border:1px dashed #9CA3AF;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.12)}
`

function Switch({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode }) {
  return <label className="ps-sw"><input type="checkbox" checked={on} onChange={e => set(e.target.checked)} /> {children}</label>
}

export default function ManagePrinterSettings() {
  const [printers, setPrinters] = useState<PrinterRow[]>([])
  const [f, setF] = useState<Form>(blank())
  const [saving, setSaving] = useState(false)
  const [remove, setRemove] = useState<number | null>(null)
  const [biz, setBiz] = useState({ name: '', address: '', phone: '', logo: '' })
  const [qzState, setQz] = useState<{ ok: boolean | null; list: string[]; error?: string }>({ ok: null, list: [] })
  const L = f.layout
  const applies = appliesOf(L.documents)
  const isLabel = isLabelPrinter(L.documents)
  const findPrinters = async () => { setQz({ ok: null, list: [] }); setQz(await qzPrinters()) }
  const set = (patch: Partial<PrintLayout>) => setF(x => ({ ...x, layout: { ...x.layout, ...patch } }))

  const load = async () => {
    try {
      const j = await (await fetch('/api/printer-settings', { cache: 'no-store' })).json()
      if (j.success) setPrinters(j.data)
    } catch { toast.error('Could not load printers') }
  }
  useEffect(() => { load(); business().then(setBiz); findPrinters() }, [])

  const docsLabel = (r: PrinterRow) => {
    const d = parseLayout(r.layout_json, r.applies_to).documents
    return d.length ? d.map(k => DOC_KINDS.find(x => x.kind === k)?.label || k) : ['All documents']
  }
  // which printer each document will actually use
  const taken = useMemo(() => {
    const m: Partial<Record<DocKind, string>> = {}
    for (const r of printers) if (r.printer_id !== f.printer_id) for (const k of parseLayout(r.layout_json, r.applies_to).documents) m[k] = r.printer_name
    return m
  }, [printers, f.printer_id])

  const edit = (r: PrinterRow) => {
    setF({ printer_id: r.printer_id, name: r.printer_name, paper: r.paper_width_mm || 80, isDefault: r.is_default, layout: parseLayout(r.layout_json, r.applies_to) })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!f.name.trim()) { toast.error(isLabel ? 'Type the label printer name exactly as Windows shows it (e.g. IT-505U).' : 'Type the printer name exactly as Windows shows it (e.g. POS-80).'); return }
    setSaving(true)
    try {
      const body = {
        printer_name: f.name.trim(),
        paper_width_mm: isLabel ? labelDims(L).w : f.paper,
        applies_to: L.documents.length === 1 ? L.documents[0] : 'all', // older screens read this
        is_default: f.isDefault,
        layout: { ...L, method: 'qz' as const, ...(isLabel ? { labelWidthMm: labelDims(L).w, labelHeightMm: labelDims(L).h } : {}) },
      }
      const r = await fetch(f.printer_id ? `/api/printer-settings/${f.printer_id}` : '/api/printer-settings', { method: f.printer_id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      const j = await r.json()
      if (!j.success) { toast.error(j.error || 'Could not save'); return }
      toast.success(f.printer_id ? 'Printer updated' : 'Printer added')
      forgetPrinters(); setF(blank()); load()
    } catch { toast.error('Could not save') } finally { setSaving(false) }
  }

  const makeDefault = async (id: number) => {
    const j = await (await fetch(`/api/printer-settings/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ is_default: true }) })).json()
    if (j.success) { toast.success('Default printer changed (label and document printers each keep their own default)'); forgetPrinters(); load() }
  }
  const doRemove = async (reason: string) => {
    const id = remove; if (id == null) return
    const j = await (await fetch(`/api/printer-settings/${id}?reason=${encodeURIComponent(reason)}`, { method: 'DELETE' })).json()
    if (!j.success) { toast.error(j.error || 'Could not remove the printer'); return }
    setRemove(null); toast.success('Printer removed'); forgetPrinters(); if (f.printer_id === id) setF(blank()); load()
  }

  const setup: PrintSetup = { printer_id: f.printer_id, name: f.name.trim(), paperMm: f.paper, layout: L }
  const test = async (s: PrintSetup) => {
    if (isLabelPrinter(s.layout.documents)) {
      const type = s.layout.documents.includes('barcode') ? 'barcode' : 'qr'
      const r = await printLabelsWith(s, type, { name: 'Test Product', code: 'TEST-12345', price: 250 }, 1)
      if (r.ok) toast.success('Test label sent to ' + s.name); else toast.error(r.error)
      return
    }
    await testPrint(s)
  }

  // live preview of one label (barcode and/or QR) with this printer's label settings
  const [lblPrev, setLblPrev] = useState<{ type: 'barcode' | 'qr'; html: string }[]>([])
  useEffect(() => {
    if (!isLabel) { setLblPrev([]); return }
    let off = false
    const types = (['barcode', 'qr'] as const).filter(t => L.documents.includes(t))
    Promise.all(types.map(async t => ({ type: t, html: labelDoc(L, t, labelHtml(L, { name: 'Pepsi 345ml', code: '8961014000287', price: 120 }, await codeSvg(t, '8961014000287'))) })))
      .then(r => { if (!off) setLblPrev(r) })
    return () => { off = true }
  }, [isLabel, L])
  const dims = labelDims(L)
  const lblScale = Math.min(4.5, 300 / Math.max(dims.w, 1), 260 / Math.max(dims.h, 1))

  // live preview of a sample receipt with this printer's paper and look
  const preview = useMemo(() => {
    const head: string[] = []
    if (L.showLogo && biz.logo) head.push(`<img src="/api/uploads/${encodeURIComponent(biz.logo)}" alt="">`)
    if (L.showBusinessName) head.push(`<div class="nm">${esc(biz.name || 'Your Shop')}</div>`)
    if (L.showBusinessAddress) head.push(`<div>${esc(biz.address || 'Shop address')}</div><div>${esc(biz.phone || '0300 0000000')}</div>`)
    if (L.headerText) head.push(`<div style="font-weight:bold">${esc(L.headerText)}</div>`)
    const row = (a: string, b: string, cls = '') => `<tr class="${cls}"><td>${a}</td><td>${b}</td></tr>`
    const info = [L.showOrderNumber ? row('Order #', '1024') : '', L.showDateTime ? row('Date', new Date().toLocaleString()) : '', row('Customer', 'Walk-in'), L.showCashier ? row('Cashier', 'Ali') : ''].join('')
    const items = row(`Chicken Karahi x1${L.showSku ? '<div>&nbsp;&nbsp;SKU: KRH-1</div>' : ''}${L.showAttributes ? '<div>&nbsp;&nbsp;Size: Full</div>' : ''}`, '1,800.00') + row('Naan x4', '120.00')
    const tot = row('Subtotal', '1,920.00') + (L.showTaxBreakdown ? row('Tax', '0.00') : '') + row('Grand Total', '1,920.00', 'grand') + row('Paid', '2,000.00') + row('Change', '80.00')
    const body = `<table class="kv">${info}</table><table><tr><th>Item</th><th>Amount</th></tr>${items}</table><table class="kv">${tot}</table>${L.showBarcode ? '<div style="text-align:center;font-weight:bold;font-size:1.4em">#1024</div>' : ''}`
    const foot = L.footerText ? `<div class="foot">${esc(L.footerText)}</div>` : ''
    return `<!doctype html><html><head><meta charset="utf-8"><style>${slipCss(setup)} body{margin:0 auto}</style></head><body><div class="slip">${head.length ? `<div class="head">${head.join('')}</div>` : ''}${body}${foot}</div></body></html>`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [L, f.paper, biz])
  const previewPx = f.paper >= 200 ? 330 : Math.round(f.paper * 3.78)

  const toggleDoc = (k: DocKind) => {
    const next = L.documents.includes(k) ? L.documents.filter(x => x !== k) : [...L.documents, k]
    if (!next.length) { toast.info('Keep at least one document — or choose "All documents" in Applies To'); return }
    set({ documents: next })
  }

  return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: 945 }}>
      <style>{css}</style>
      <div className="ps">
        <h2><i className="fa fa-print" /> Printers</h2>
        <p className="sub">Every print in the app goes straight to a printer through QZ Tray — receipts, kitchen tickets, invoices, returns, slips, payslips and reports to your receipt printer; barcode and QR labels to your label printer.</p>

        <div className="ps-grid">
          <form onSubmit={save}>
            <div className="ps-card">
              <h3><i className="fa fa-plug" /> {f.printer_id ? 'Edit printer' : 'Add a printer'}</h3>
              <div style={{ marginBottom: 10 }}>
                {qzState.ok === null ? <span className="ps-qz" style={{ background: '#F3F4F6' }}>Checking QZ Tray…</span>
                  : qzState.ok ? <span className="ps-qz ok" data-testid="qz-ok"><i className="fa fa-check-circle" /> QZ Tray is running · {qzState.list.length} printer(s) found</span>
                  : <span className="ps-qz no" data-testid="qz-no"><i className="fa fa-exclamation-triangle" /> {qzState.error}</span>}
                {' '}<button type="button" className="ps-btn ghost sm" onClick={findPrinters}>Check again</button>
                <div className="hint">Every print goes straight to the printer through QZ Tray — no print dialog.</div>
              </div>
              <div className="ps-row">
                <div>
                  <label className="l" htmlFor="ps-applies">Applies To</label>
                  <select id="ps-applies" value={applies} onChange={e => set({ documents: docsFor(e.target.value as Applies, L.documents) })} data-testid="ps-applies">
                    {APPLIES.map(a => <option key={a.v} value={a.v}>{a.t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="l" htmlFor="ps-name">Printer name (exactly as Windows shows it)</label>
                  <input id="ps-name" type="text" list="ps-qz-printers" placeholder={isLabel ? 'e.g. IT-505U' : 'e.g. POS-80'} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} data-testid="ps-name" />
                  <datalist id="ps-qz-printers">{qzState.list.map(n => <option key={n} value={n} />)}</datalist>
                  {qzState.list.length > 0 && <div className="hint">Pick from the list — these are the printers on this computer.</div>}
                </div>
                {!isLabel && (
                  <div>
                    <label className="l" htmlFor="ps-paper">Paper</label>
                    <select id="ps-paper" value={f.paper} onChange={e => setF({ ...f, paper: Number(e.target.value) })} data-testid="ps-paper">
                      {PAPERS.map(p => <option key={p.v} value={p.v}>{p.t}</option>)}
                    </select>
                  </div>
                )}
              </div>
              {!isLabel ? (
                <div className="ps-row">
                  <div>
                    <label className="l" htmlFor="ps-copies">Copies</label>
                    <input id="ps-copies" type="number" min={1} max={5} value={L.copies} onChange={e => set({ copies: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })} data-testid="ps-copies" />
                  </div>
                  <div style={{ paddingTop: 20 }}>
                    <Switch on={L.autoCut} set={v => set({ autoCut: v })}>Cut paper after each print</Switch>
                    <Switch on={L.openDrawer} set={v => set({ openDrawer: v })}>Open cash drawer on sale receipts</Switch>
                  </div>
                  <div style={{ paddingTop: 20 }}>
                    <Switch on={f.isDefault} set={v => setF({ ...f, isDefault: v })}>Default document printer (prints anything not given to another printer)</Switch>
                  </div>
                </div>
              ) : (
                <div style={{ paddingTop: 4 }}>
                  <Switch on={f.isDefault} set={v => setF({ ...f, isDefault: v })}>Default label printer (your receipt printer keeps its own default)</Switch>
                </div>
              )}
            </div>

            {applies === 'choose' && (
              <div className="ps-card">
                <h3><i className="fa fa-files-o" /> Prints these documents</h3>
                <div className="ps-docs" data-testid="ps-docs">
                  {DOC_KINDS.filter(d => !isLabelKind(d.kind)).map(d => (
                    <label key={d.kind} className={`ps-chk ${L.documents.includes(d.kind) ? 'on' : ''}`}>
                      <input type="checkbox" checked={L.documents.includes(d.kind)} onChange={() => toggleDoc(d.kind)} data-testid={`doc-${d.kind}`} />
                      <div><b>{d.label}</b><span>{d.hint}{taken[d.kind] && !L.documents.includes(d.kind) ? ` · now on ${taken[d.kind]}` : ''}</span></div>
                    </label>
                  ))}
                </div>
                <div className="hint" style={{ marginTop: 6 }}>Barcode and QR labels have their own printer — choose "Barcode Labels" or "QR Code Labels" in Applies To.</div>
              </div>
            )}

            {isLabel && (
              <div className="ps-card" data-testid="ps-label-card">
                <h3><i className="fa fa-tag" /> Label settings</h3>
                <div className="ps-row">
                  <div>
                    <label className="l" htmlFor="ps-lsize">Label size</label>
                    <select id="ps-lsize" value={L.labelSize} onChange={e => set({ labelSize: e.target.value })} data-testid="ps-lsize">
                      {LABEL_SIZES.map(z => <option key={`${z.w}x${z.h}`} value={`${z.w}x${z.h}`}>{z.w} × {z.h} mm</option>)}
                      <option value="custom">Custom size…</option>
                    </select>
                  </div>
                  {L.labelSize === 'custom' && <>
                    <div><label className="l" htmlFor="ps-lw">Width (mm)</label><input id="ps-lw" type="number" min={15} max={120} value={L.labelWidthMm} onChange={e => set({ labelWidthMm: Number(e.target.value) || 50 })} data-testid="ps-lw" /></div>
                    <div><label className="l" htmlFor="ps-lh">Height (mm)</label><input id="ps-lh" type="number" min={10} max={200} value={L.labelHeightMm} onChange={e => set({ labelHeightMm: Number(e.target.value) || 25 })} data-testid="ps-lh" /></div>
                  </>}
                </div>
                <div className="ps-row">
                  <div>
                    <Switch on={L.labelShowName} set={v => set({ labelShowName: v })}><span data-testid="ps-lname">Show product name</span></Switch>
                    <Switch on={L.labelShowPrice} set={v => set({ labelShowPrice: v })}><span data-testid="ps-lprice">Show price</span></Switch>
                    <Switch on={L.labelShowCode} set={v => set({ labelShowCode: v })}><span data-testid="ps-lcode">Show code text</span></Switch>
                  </div>
                  <div>
                    <Switch on={L.labelUpsideDown} set={v => set({ labelUpsideDown: v })}><span data-testid="ps-lflip">Print upside down</span></Switch>
                    <div className="hint">Tick this if labels come out the wrong way round.</div>
                  </div>
                </div>
              </div>
            )}

            {!isLabel && <>
            <div className="ps-card">
              <h3><i className="fa fa-paint-brush" /> Look</h3>
              <div className="ps-row">
                <div><label className="l">Text size</label><div className="ps-seg">{(['small', 'normal', 'large'] as const).map(v => <button key={v} type="button" className={L.fontSize === v ? 'on' : ''} onClick={() => set({ fontSize: v })} data-testid={`fs-${v}`}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div></div>
                <div><label className="l">Font</label><div className="ps-seg">{([['mono', 'Receipt (mono)'], ['sans', 'Clean (sans)']] as const).map(([v, t]) => <button key={v} type="button" className={L.fontFamily === v ? 'on' : ''} onClick={() => set({ fontFamily: v })}>{t}</button>)}</div></div>
                <div><label className="l">Line spacing</label><div className="ps-seg">{(['tight', 'normal', 'loose'] as const).map(v => <button key={v} type="button" className={L.lineSpacing === v ? 'on' : ''} onClick={() => set({ lineSpacing: v })}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div></div>
              </div>
              <div className="ps-row">
                <div><label className="l" htmlFor="ps-margin">Side margin (mm)</label><input id="ps-margin" type="number" min={0} max={10} value={L.marginMm} onChange={e => set({ marginMm: Math.min(10, Math.max(0, Number(e.target.value) || 0)) })} /></div>
                <div><label className="l">Logo size</label><div className="ps-seg">{(['small', 'medium', 'large'] as const).map(v => <button key={v} type="button" className={L.logoSize === v ? 'on' : ''} onClick={() => set({ logoSize: v })}>{v[0].toUpperCase() + v.slice(1)}</button>)}</div></div>
                <div style={{ paddingTop: 20 }}><Switch on={L.boldTotals} set={v => set({ boldTotals: v })}>Bold totals</Switch></div>
              </div>
              <div className="ps-row">
                <div><label className="l" htmlFor="ps-head">Header text (top of every slip)</label><input id="ps-head" type="text" value={L.headerText} placeholder="e.g. Open 9am – 11pm" onChange={e => set({ headerText: e.target.value })} data-testid="ps-head" /></div>
                <div><label className="l" htmlFor="ps-foot">Footer text (bottom of every slip)</label><input id="ps-foot" type="text" value={L.footerText} onChange={e => set({ footerText: e.target.value })} data-testid="ps-foot" /></div>
              </div>
            </div>

            <div className="ps-card">
              <h3><i className="fa fa-list" /> What is on the slip</h3>
              <div className="ps-row">
                <div>
                  <Switch on={L.showLogo} set={v => set({ showLogo: v })}>Logo</Switch>
                  <Switch on={L.showBusinessName} set={v => set({ showBusinessName: v })}>Shop name</Switch>
                  <Switch on={L.showBusinessAddress} set={v => set({ showBusinessAddress: v })}>Address & phone</Switch>
                </div>
                <div>
                  <Switch on={L.showOrderNumber} set={v => set({ showOrderNumber: v })}>Order number</Switch>
                  <Switch on={L.showDateTime} set={v => set({ showDateTime: v })}>Date & time</Switch>
                  <Switch on={L.showCashier} set={v => set({ showCashier: v })}>Cashier</Switch>
                </div>
                <div>
                  <Switch on={L.showSku} set={v => set({ showSku: v })}>SKU</Switch>
                  <Switch on={L.showAttributes} set={v => set({ showAttributes: v })}>Size / colour</Switch>
                  <Switch on={L.showTaxBreakdown} set={v => set({ showTaxBreakdown: v })}>Tax line</Switch>
                  <Switch on={L.showBarcode} set={v => set({ showBarcode: v })}>Big order number at the bottom</Switch>
                </div>
              </div>
            </div>

            </>}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
              <button className="ps-btn" type="submit" disabled={saving} data-testid="ps-save">{saving ? 'Saving…' : f.printer_id ? 'Save changes' : 'Add printer'}</button>
              <button className="ps-btn ghost" type="button" onClick={() => test(setup)} data-testid="ps-test"><i className="fa fa-print" /> Test print</button>
              {f.printer_id && <button className="ps-btn ghost" type="button" onClick={() => setF(blank())}>Cancel</button>}
            </div>
          </form>

          <div className="ps-prev">
            {isLabel ? (
              <div className="ps-card">
                <h3><i className="fa fa-eye" /> Label preview · {dims.w} × {dims.h} mm</h3>
                {lblPrev.map(p => (
                  <div key={p.type} style={{ marginBottom: 10 }}>
                    <div className="hint" style={{ marginBottom: 4 }}>{p.type === 'qr' ? 'QR Code label' : 'Barcode label'}</div>
                    <div className="ps-lblbox">
                      <div style={{ position: 'relative', width: dims.w * lblScale, height: dims.h * lblScale }}>
                        <iframe title={`${p.type} label preview`} srcDoc={p.html} data-testid={`ps-lprev-${p.type}`} scrolling="no"
                          style={{ position: 'absolute', top: 0, left: 0, width: `${dims.w}mm`, height: `${dims.h}mm`, transform: `scale(${lblScale / 3.7795})`, transformOrigin: 'top left' }} />
                      </div>
                    </div>
                  </div>
                ))}
                <div className="hint">Exactly one label. Every label you print looks like this, one code per label.</div>
              </div>
            ) : (
              <div className="ps-card">
                <h3><i className="fa fa-eye" /> Preview · {f.paper >= 200 ? 'A4' : `${f.paper} mm`}</h3>
                <div className="ps-paper"><iframe title="Receipt preview" srcDoc={preview} style={{ width: previewPx }} data-testid="ps-preview" /></div>
                <div className="hint" style={{ marginTop: 8 }}>Sale receipts and kitchen tickets use the printer's own font; size, header, footer and the switches still apply.</div>
              </div>
            )}
          </div>
        </div>

        <div className="ps-card ps-list">
          <h3><i className="fa fa-th-list" /> Your printers</h3>
          {printers.length === 0 ? <p className="hint" data-testid="ps-none">No printer yet — documents print through QZ Tray on this computer's default printer. Add your receipt printer and your label printer above.</p> : (
            <table data-testid="ps-list">
              <thead><tr><th>Printer</th><th>Paper / label</th><th>Prints</th><th>Copies</th><th /></tr></thead>
              <tbody>
                {printers.map(r => {
                  const l = parseLayout(r.layout_json, r.applies_to)
                  return (
                    <tr key={r.printer_id}>
                      <td><b>{r.printer_name}</b>{r.is_default && <span className="ps-tag ps-def" style={{ marginLeft: 6 }}>Default</span>}</td>
                      <td>{isLabelPrinter(l.documents) ? `${labelDims(l).w} × ${labelDims(l).h} mm label` : r.paper_width_mm >= 200 ? 'A4' : `${r.paper_width_mm} mm`}</td>
                      <td>{docsLabel(r).map(t => <span key={t} className="ps-tag">{t}</span>)}</td>
                      <td>{isLabelPrinter(l.documents) ? '—' : l.copies}</td>
                      <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                        <button className="ps-btn ghost sm" type="button" onClick={() => edit(r)} data-testid={`ps-edit-${r.printer_id}`}>Edit</button>{' '}
                        <button className="ps-btn ghost sm" type="button" onClick={() => test({ printer_id: r.printer_id, name: r.printer_name, paperMm: r.paper_width_mm, layout: l })}>Test</button>{' '}
                        {!r.is_default && <><button className="ps-btn ghost sm" type="button" onClick={() => makeDefault(r.printer_id)}>Make default</button>{' '}</>}
                        <button className="ps-btn ghost sm" type="button" onClick={() => setRemove(r.printer_id)} style={{ color: '#B91C1C' }}>Remove</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <DeleteConfirmDialog
        open={remove !== null}
        title="Remove printer"
        onOpenChange={(o) => { if (!o) setRemove(null) }}
        description="Documents that used this printer will go to the default printer."
        onConfirm={doRemove}
      />
    </div>
  )
}
