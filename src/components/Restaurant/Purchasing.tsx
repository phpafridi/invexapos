'use client'
// Purchases & Suppliers (restaurant and bakery) — standard purchasing:
//   Purchase invoices: supplier, their bill no., date, many items (qty + unit + rate), discount, paid now, balance due.
//   Suppliers: list with total bought, paid and what you owe; Pay supplier; statement with running balance.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useDeleteConfirm } from '../shared/useDeleteConfirm'
import { MONEY_CSS } from '../Money/MoneyPages'
import { BUY_UNITS, BASE_CHOICES, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { printHtml } from '@/lib/print/thermal'
import { addIngredient } from './kitchenStockActions'
import {
  getPurchasing, getPurchaseInvoice, savePurchaseInvoice, removePurchaseInvoice, saveSupplier, paySupplier, supplierStatement,
  type PurchasingData, type InvoiceDetail, type SupplierRow, type StatementLine,
} from './purchaseActions'

const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 })
const pkDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())
const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-PK', { day: 'numeric', month: 'short', year: 'numeric' })
const METHODS: [string, string][] = [['cash', 'Cash'], ['wallet', 'JazzCash / Easypaisa'], ['bank', 'Bank transfer'], ['card', 'Card'], ['cheque', 'Cheque']]
const methodName = (m: string) => (m === 'credit' ? 'On credit' : METHODS.find(x => x[0] === m)?.[1] || m)
const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

type Line = { product_id: string; qty: string; f: number; rate: string }
type Form = { supplier_id: string; new_supplier: string; bill_no: string; date: string; due_date: string; discount: string; paid: string; paidTouched: boolean; method: string; note: string; lines: Line[] }

const CSS = `
.pc-top{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.pc-tbl{width:100%;border-collapse:collapse;background:#fff}
.mx .pc-tbl th{font-size:11.5px;text-transform:uppercase;letter-spacing:.4px;color:#6B7280;font-weight:700;text-align:left;padding:0 8px 8px;border-bottom:1px solid #E5E7EB;background:transparent!important}
.mx .pc-tbl td{padding:11px 8px;border-bottom:1px solid #F1F2F6;vertical-align:middle;text-align:left;background:transparent!important}
.mx .pc-tbl tr{background:#fff!important}.mx .pc-tbl tbody tr:hover{background:#FAFAFB!important}
.mx .pc-tbl .num{text-align:right;white-space:nowrap}
.pc-sub{font-size:12px;color:#6B7280}
.pc-st{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:800}
.pc-st.paid{background:#DCFCE7;color:#166534}.pc-st.partly{background:#FEF3C7;color:#92400E}.pc-st.unpaid{background:#FEE2E2;color:#991B1B}
.pc-lines{border:1px solid #E5E7EB;border-radius:12px;overflow:hidden;margin-top:6px}
.pc-line{display:grid;grid-template-columns:minmax(0,2fr) 90px 92px 110px 110px 30px;gap:6px;align-items:center;padding:7px 8px;border-bottom:1px solid #F1F2F6}
.pc-line.h{background:#F9FAFB;font-size:11.5px;font-weight:700;color:#6B7280;text-transform:uppercase}
.pc-line select,.pc-line input{height:36px}
.pc-x{border:0;background:none;font-size:20px;color:#9CA3AF;cursor:pointer}
.pc-tot{display:grid;grid-template-columns:1fr 160px;gap:6px 12px;align-items:center;max-width:420px;margin-left:auto;margin-top:12px;font-size:14px}
.pc-tot .v{text-align:right}
.pc-tot .big{font-size:18px;font-weight:800}
.pc-new{background:#F5F3FF;border:1px dashed #C4B5FD;border-radius:12px;padding:10px;margin-top:8px}
@media(max-width:760px){.pc-line{grid-template-columns:1fr 70px 80px 26px}.pc-line .c-rate,.pc-line .c-amt{display:none}
  .pc-tbl thead{display:none}.pc-tbl tr{display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #E5E7EB}.pc-tbl td{border:0!important;padding:4px 6px!important}.pc-tbl .num{text-align:left!important}}
`

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="mx-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div style={wide ? { maxWidth: 880, width: '96vw' } : undefined}><div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}><b style={{ fontSize: 18 }}>{title}</b><button type="button" onClick={onClose} aria-label="Close" style={{ marginLeft: 'auto', border: 'none', background: 'none', fontSize: 22, cursor: 'pointer' }}>×</button></div>{children}</div>
    </div>
  )
}

export default function Purchasing({ place = 'restaurant' }: { place?: 'restaurant' | 'bakery' }) {
  const today = pkDay()
  const [tab, setTab] = useState<'invoices' | 'suppliers'>('invoices')
  const [range, setRange] = useState({ from: today.slice(0, 8) + '01', to: today })
  const [supFilter, setSupFilter] = useState('')
  const [d, setD] = useState<PurchasingData | null>(null)
  const [f, setF] = useState<Form | null>(null)
  const [view, setView] = useState<InvoiceDetail | null>(null)
  const [pay, setPay] = useState<{ supplier: SupplierRow; amount: string; method: string; date: string; note: string; purchase_id?: number } | null>(null)
  const [sup, setSup] = useState<{ id?: number; name: string; company: string; phone: string; address: string } | null>(null)
  const [stmt, setStmt] = useState<{ supplier: string; phone: string; lines: StatementLine[]; owed: number; id: number } | null>(null)
  const [ni, setNi] = useState<{ name: string; base: BaseUnit; row: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const stockHref = place === 'bakery' ? '/dashboard/bakery/ingredients' : '/dashboard/restaurant/ingredients'

  const load = useCallback(async () => {
    const r = await getPurchasing(range.from, range.to, supFilter ? Number(supFilter) : null)
    if (r.success) setD(r.data); else toast.error(r.message)
  }, [range, supFilter])
  useEffect(() => { load() }, [load])

  const items = useMemo(() => new Map((d?.items || []).map(i => [i.id, i])), [d])
  const newLine = (): Line => ({ product_id: '', qty: '', f: 1, rate: '' })
  const blank = (pid?: number): Form => {
    const it = pid ? items.get(pid) : undefined
    return { supplier_id: '', new_supplier: '', bill_no: '', date: today, due_date: '', discount: '', paid: '', paidTouched: false, method: 'cash', note: '',
      lines: [it ? { product_id: String(it.id), qty: '', f: BUY_UNITS[it.base][0].f, rate: it.cost > 0 ? String(Math.round(it.cost * BUY_UNITS[it.base][0].f * 100) / 100) : '' } : newLine()] }
  }
  // links from Stock: ?new=<item id> (the "Bought" button) · ?tab=suppliers
  useEffect(() => {
    if (!d || typeof window === 'undefined') return
    const sp = new URLSearchParams(window.location.search)
    if (sp.get('tab') === 'suppliers') setTab('suppliers')
    const n = sp.get('new')
    if (n !== null) { window.history.replaceState(null, '', window.location.pathname); setF(x => x || blank(Number(n) || undefined)) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d])

  // invoice maths: rate is per the unit chosen on the line (per kg, per litre, per piece, per dozen…)
  const lineAmt = (l: Line) => (Number(l.qty) || 0) * (Number(l.rate) || 0)
  const subtotal = f ? f.lines.reduce((s, l) => s + lineAmt(l), 0) : 0
  const discount = Math.min(subtotal, Number(f?.discount) || 0)
  const total = Math.round((subtotal - discount) * 100) / 100
  const paid = f ? (f.paidTouched ? Number(f.paid) || 0 : total) : 0
  const setLine = (k: number, patch: Partial<Line>) => setF(x => x && { ...x, lines: x.lines.map((l, i) => i === k ? { ...l, ...patch } : l) })
  const unitName = (l: Line) => { const it = items.get(Number(l.product_id)); return it ? BUY_UNITS[it.base].find(u => u.f === l.f)?.u || '' : '' }

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!f) return
    const used = f.lines.filter(l => l.product_id)
    if (!used.length) { toast.error('Add at least one item'); return }
    if (used.some(l => !(Number(l.qty) > 0))) { toast.error('Enter the quantity for each item'); return }
    if (used.some(l => l.rate === '' || Number(l.rate) < 0)) { toast.error('Enter the rate for each item (what you paid per unit)'); return }
    if (paid > total + 0.001) { toast.error('Paid is more than the total'); return }
    setBusy(true)
    const r = await savePurchaseInvoice({
      supplier_id: f.supplier_id && f.supplier_id !== 'new' ? Number(f.supplier_id) : null, new_supplier: f.supplier_id === 'new' ? f.new_supplier : '',
      bill_no: f.bill_no, date: f.date, due_date: f.due_date || undefined, discount, paid, method: f.method, note: f.note,
      lines: used.map(l => ({ product_id: Number(l.product_id), qty: Number(l.qty) * l.f, amount: Math.round(lineAmt(l) * 100) / 100 })),
    })
    setBusy(false)
    if (!r.success) { toast.error(r.message); return }
    toast.success(`Purchase ${r.data.number} saved — stock updated${r.data.due > 0 ? `, Rs ${money(r.data.due)} owed to the supplier` : ''}`)
    setF(null); load()
    const v = await getPurchaseInvoice(r.data.id); if (v.success) setView(v.data)
  }

  const addNewItem = async () => {
    if (!ni) return
    setBusy(true)
    const r = await addIngredient({ name: ni.name, base: ni.base, costPerBig: 0, opening: 0, lowBig: 0 })
    setBusy(false)
    if (!r.success) { toast.error(r.message); return }
    const fresh = await getPurchasing(range.from, range.to, supFilter ? Number(supFilter) : null); if (fresh.success) setD(fresh.data)
    setLine(ni.row, { product_id: String(r.data), f: BUY_UNITS[ni.base][0].f }); setNi(null)
    toast.success(`${ni.name} added to stock`)
  }

  const openInvoice = async (id: number) => { const r = await getPurchaseInvoice(id); if (r.success) setView(r.data); else toast.error(r.message) }
  const openStatement = async (s: SupplierRow) => { const r = await supplierStatement(s.id); if (r.success) setStmt({ ...r.data, id: s.id }); else toast.error(r.message) }

  const printInvoice = (v: InvoiceDetail) => {
    const rows = v.lines.map(l => `<tr><td>${esc(l.name)}<div style="font-size:.9em">${esc(l.qty)} × ${esc(l.rate)}</div></td><td>${money(l.amount)}</td></tr>`).join('')
    const pays = v.payments.map(p => `<tr><td>${esc(p.date)} · ${esc(methodName(p.method))}</td><td>${money(p.amount)}</td></tr>`).join('')
    void printHtml('purchase', `Purchase ${v.number}`, `
      <div style="text-align:center;font-weight:bold;font-size:1.2em">PURCHASE INVOICE</div><hr>
      <table class="kv"><tr><td>No.</td><td>${esc(v.number)}</td></tr>${v.bill_no ? `<tr><td>Supplier bill</td><td>${esc(v.bill_no)}</td></tr>` : ''}
      <tr><td>Date</td><td>${esc(shortDate(v.date))}</td></tr><tr><td>Supplier</td><td>${esc(v.supplier)}</td></tr>${v.supplier_phone ? `<tr><td>Phone</td><td>${esc(v.supplier_phone)}</td></tr>` : ''}
      ${v.due_date ? `<tr><td>Pay by</td><td>${esc(v.due_date)}</td></tr>` : ''}</table>
      <table><tr><th>Item</th><th>Amount</th></tr>${rows}</table>
      <table class="kv"><tr><td>Subtotal</td><td>${money(v.subtotal)}</td></tr>${v.discount ? `<tr><td>Discount</td><td>- ${money(v.discount)}</td></tr>` : ''}
      <tr class="grand"><td>Total</td><td>${money(v.total)}</td></tr><tr><td>Paid</td><td>${money(v.paid)}</td></tr><tr class="total"><td>Balance due</td><td>${money(v.due)}</td></tr></table>
      ${pays ? `<div style="font-weight:bold;margin-top:4px">Payments</div><table class="kv">${pays}</table>` : ''}
      ${v.note ? `<p>${esc(v.note)}</p>` : ''}<p style="font-size:.9em">Entered by ${esc(v.by)}</p>`)
  }
  const printStatement = (s: NonNullable<typeof stmt>) => {
    void printHtml('report', `Statement ${s.supplier}`, `<div style="text-align:center;font-weight:bold">SUPPLIER STATEMENT</div><div style="text-align:center">${esc(s.supplier)}${s.phone ? ' · ' + esc(s.phone) : ''}</div><hr>
      <table><tr><th>Date</th><th>Details</th><th>Bill</th><th>Paid</th><th>Balance</th></tr>${s.lines.map(l => `<tr><td>${esc(l.date)}</td><td>${esc(l.what)} ${esc(l.ref)}</td><td>${l.bill ? money(l.bill) : ''}</td><td>${l.paid ? money(l.paid) : ''}</td><td>${money(l.balance)}</td></tr>`).join('')}</table>
      <table class="kv"><tr class="grand"><td>You owe</td><td>${money(s.owed)}</td></tr></table>`)
  }

  const del = useDeleteConfirm()
  return (
    <div className="mx" data-testid="purchasing">
      {del.dialog}
      <style>{MONEY_CSS + CSS}</style>
      <div className="pc-top">
        <div>
          <h2>Purchases &amp; Suppliers</h2>
          <p className="mx-sub" style={{ marginBottom: 0 }}>Enter each supplier bill as a purchase invoice. Stock and buying prices update by themselves; what you still owe shows per supplier. Items are managed in <a href={stockHref}>Stock</a>.</p>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <button className="mx-btn ghost" onClick={() => setSup({ name: '', company: '', phone: '', address: '' })} data-testid="pc-add-supplier"><i className="fa fa-user-plus" /> Supplier</button>
          <button className="mx-btn" onClick={() => setF(blank())} data-testid="pc-new"><i className="fa fa-plus" /> New purchase invoice</button>
        </div>
      </div>

      <div className="mx-cards">
        <div className="mx-card hl"><div className="k">Purchases in these dates</div><div className="v" data-testid="pc-period-total">Rs {money(d?.period.total || 0)}</div></div>
        <div className="mx-card"><div className="k">Paid</div><div className="v">Rs {money(d?.period.paid || 0)}</div></div>
        <div className="mx-card"><div className="k">Unpaid (these dates)</div><div className="v" style={{ color: (d?.period.due || 0) > 0 ? '#B91C1C' : undefined }}>Rs {money(d?.period.due || 0)}</div></div>
        <div className="mx-card"><div className="k">You owe suppliers (all)</div><div className="v" data-testid="pc-owed" style={{ color: (d?.owedAll || 0) > 0 ? '#B91C1C' : undefined }}>Rs {money(d?.owedAll || 0)}</div></div>
      </div>

      <div className="mx-chips" style={{ marginBottom: 10 }}>
        <button className={`mx-chip ${tab === 'invoices' ? 'on' : ''}`} onClick={() => setTab('invoices')} data-testid="pc-tab-inv">Purchase invoices</button>
        <button className={`mx-chip ${tab === 'suppliers' ? 'on' : ''}`} onClick={() => setTab('suppliers')} data-testid="pc-tab-sup">Suppliers ({d?.suppliers.length || 0})</button>
      </div>

      {tab === 'invoices' ? (
        <div className="mx-panel">
          <h3>Purchase invoices <span className="r" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <select className="form-control" style={{ height: 32, width: 180 }} value={supFilter} onChange={e => setSupFilter(e.target.value)} aria-label="Supplier"><option value="">All suppliers</option>{d?.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <input type="date" className="form-control" style={{ height: 32, width: 150 }} value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} aria-label="From" />
            <span>to</span>
            <input type="date" className="form-control" style={{ height: 32, width: 150 }} value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} aria-label="To" />
          </span></h3>
          {!d ? <p>Loading…</p> : d.invoices.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 28, color: '#6B7280' }}>
              <p style={{ fontSize: 15, marginBottom: 10 }}>No purchases in these dates.</p>
              <button className="mx-btn" onClick={() => setF(blank())}><i className="fa fa-plus" /> Enter a supplier bill</button>
            </div>
          ) : (
            <table className="pc-tbl" data-testid="pc-inv-table">
              <thead><tr><th>Date</th><th>Invoice</th><th>Supplier</th><th>Items</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Due</th><th>Status</th><th /></tr></thead>
              <tbody>
                {d.invoices.map(i => (
                  <tr key={i.id} data-testid={`pc-inv-${i.id}`}>
                    <td style={{ whiteSpace: 'nowrap' }}>{shortDate(i.date)}</td>
                    <td><b>{i.number}</b>{i.bill_no && <div className="pc-sub">Bill {i.bill_no}</div>}</td>
                    <td>{i.supplier}</td>
                    <td><div style={{ maxWidth: 280, fontSize: 13 }}>{i.items}</div></td>
                    <td className="num">Rs {money(i.total)}</td>
                    <td className="num">Rs {money(i.paid)}</td>
                    <td className="num" style={{ color: i.due > 0 ? '#B91C1C' : undefined, fontWeight: i.due > 0 ? 800 : 400 }}>Rs {money(i.due)}</td>
                    <td><span className={`pc-st ${i.status}`}>{i.status === 'paid' ? 'Paid' : i.status === 'partly' ? 'Part paid' : 'Unpaid'}</span>{i.overdue && <div className="pc-sub" style={{ color: '#B91C1C' }}>overdue</div>}</td>
                    <td className="num"><button className="mx-btn ghost sm" onClick={() => openInvoice(i.id)} data-testid={`pc-view-${i.id}`}>View</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="mx-panel">
          <h3>Suppliers</h3>
          {!d ? <p>Loading…</p> : d.suppliers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 28, color: '#6B7280' }}><p>No suppliers yet.</p><button className="mx-btn" onClick={() => setSup({ name: '', company: '', phone: '', address: '' })}><i className="fa fa-user-plus" /> Add a supplier</button></div>
          ) : (
            <table className="pc-tbl" data-testid="pc-sup-table">
              <thead><tr><th>Supplier</th><th>Phone</th><th className="num">Bills</th><th className="num">Bought</th><th className="num">Paid</th><th className="num">You owe</th><th /></tr></thead>
              <tbody>
                {d.suppliers.map(s => (
                  <tr key={s.id} data-testid={`pc-sup-${s.id}`}>
                    <td><b>{s.name}</b>{s.company && <div className="pc-sub">{s.company}</div>}{s.last && <div className="pc-sub">last bought {shortDate(s.last)}</div>}</td>
                    <td>{s.phone || '—'}</td>
                    <td className="num">{s.bills}</td>
                    <td className="num">Rs {money(s.total)}</td>
                    <td className="num">Rs {money(s.paid)}</td>
                    <td className="num" style={{ color: s.due > 0 ? '#B91C1C' : undefined, fontWeight: 800 }} data-testid={`pc-sup-due-${s.id}`}>Rs {money(s.due)}</td>
                    <td className="num" style={{ whiteSpace: 'nowrap' }}>
                      {s.due > 0 && <button className="mx-btn sm" onClick={() => setPay({ supplier: s, amount: String(s.due), method: 'cash', date: today, note: '' })} data-testid={`pc-pay-${s.id}`}>Pay</button>}{' '}
                      <button className="mx-btn ghost sm" onClick={() => openStatement(s)} data-testid={`pc-stmt-${s.id}`}>Statement</button>{' '}
                      <button className="mx-btn ghost sm" onClick={() => setSup({ id: s.id, name: s.name, company: s.company, phone: s.phone, address: s.address })}>Edit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ───────── New purchase invoice ───────── */}
      {f && d && (
        <Modal title="New purchase invoice" onClose={() => setF(null)} wide>
          <form onSubmit={save} data-testid="pc-form">
            <div className="mx-grid">
              <div>
                <label htmlFor="pc-s">Supplier</label>
                <select id="pc-s" className="form-control" value={f.supplier_id} onChange={e => setF({ ...f, supplier_id: e.target.value })} data-testid="pc-supplier" required>
                  <option value="">Choose supplier…</option>
                  {d.suppliers.map(s => <option key={s.id} value={s.id}>{s.name}{s.due > 0 ? ` (owe Rs ${money(s.due)})` : ''}</option>)}
                  <option value="new">+ New supplier…</option>
                </select>
                {f.supplier_id === 'new' && <input className="form-control" style={{ marginTop: 6 }} placeholder="Supplier name, e.g. Ali Meat Shop" value={f.new_supplier} onChange={e => setF({ ...f, new_supplier: e.target.value })} data-testid="pc-newsup" required />}
              </div>
              <div><label htmlFor="pc-b">Supplier bill no.</label><input id="pc-b" className="form-control" placeholder="as written on their bill" value={f.bill_no} onChange={e => setF({ ...f, bill_no: e.target.value })} data-testid="pc-billno" /></div>
              <div><label htmlFor="pc-d">Date</label><input id="pc-d" type="date" className="form-control" value={f.date} max={today} onChange={e => setF({ ...f, date: e.target.value })} required /></div>
            </div>

            <label style={{ marginTop: 14, display: 'block' }}>Items</label>
            <div className="pc-lines" data-testid="pc-lines">
              <div className="pc-line h"><span>Item</span><span>Qty</span><span>Unit</span><span className="c-rate">Rate (per unit)</span><span className="c-amt" style={{ textAlign: 'right' }}>Amount</span><span /></div>
              {f.lines.map((l, k) => {
                const it = items.get(Number(l.product_id))
                return (
                  <div className="pc-line" key={k}>
                    <select className="form-control" value={l.product_id} aria-label="Item" data-testid={`pc-item-${k}`}
                      onChange={e => { if (e.target.value === 'new') { setNi({ name: '', base: 'g', row: k }); return } const x = items.get(Number(e.target.value)); setLine(k, { product_id: e.target.value, f: x ? BUY_UNITS[x.base][0].f : 1, rate: x && x.cost > 0 ? String(Math.round(x.cost * (x ? BUY_UNITS[x.base][0].f : 1) * 100) / 100) : l.rate }) }}>
                      <option value="">Choose item…</option>
                      <optgroup label="Ingredients">{d.items.filter(x => x.kind === 'ingredient' && (String(x.id) === l.product_id || !f.lines.some(o => o.product_id === String(x.id)))).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
                      <optgroup label="Ready-made items">{d.items.filter(x => x.kind === 'ready' && (String(x.id) === l.product_id || !f.lines.some(o => o.product_id === String(x.id)))).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>
                      <option value="new">+ New ingredient…</option>
                    </select>
                    <input type="number" min="0" step="any" className="form-control" placeholder="0" value={l.qty} onChange={e => setLine(k, { qty: e.target.value })} aria-label="Quantity" data-testid={`pc-qty-${k}`} />
                    <select className="form-control" value={l.f} disabled={!it} aria-label="Unit" data-testid={`pc-unit-${k}`} onChange={e => { const nf = Number(e.target.value); setLine(k, { f: nf, rate: l.rate && l.f ? String(Math.round((Number(l.rate) / l.f) * nf * 100) / 100) : l.rate }) }}>
                      {(it ? BUY_UNITS[it.base] : [{ u: '—', f: 1 }]).map(u => <option key={u.u} value={u.f}>{u.u}</option>)}
                    </select>
                    <input className="form-control c-rate" type="number" min="0" step="any" placeholder={it ? `Rs per ${unitName(l)}` : 'Rs'} value={l.rate} onChange={e => setLine(k, { rate: e.target.value })} aria-label="Rate" data-testid={`pc-rate-${k}`} />
                    <span className="c-amt" style={{ textAlign: 'right', fontWeight: 700 }} data-testid={`pc-amt-${k}`}>Rs {money(lineAmt(l))}</span>
                    <button type="button" className="pc-x" aria-label="Remove line" onClick={() => setF({ ...f, lines: f.lines.length > 1 ? f.lines.filter((_, i) => i !== k) : [newLine()] })}>×</button>
                  </div>
                )
              })}
              <div style={{ padding: 8 }}><button type="button" className="mx-btn ghost sm" onClick={() => setF({ ...f, lines: [...f.lines, newLine()] })} data-testid="pc-addline"><i className="fa fa-plus" /> Add item</button></div>
            </div>
            {ni && (
              <div className="pc-new" data-testid="pc-newitem">
                <b>New ingredient</b> <span className="pc-sub">— added to Stock; its buying price comes from this invoice.</span>
                <div className="mx-grid" style={{ marginTop: 8 }}>
                  <div><label htmlFor="pc-ni-n">Name</label><input id="pc-ni-n" className="form-control" value={ni.name} onChange={e => setNi({ ...ni, name: e.target.value })} placeholder="e.g. Mozzarella" data-testid="pc-ni-name" /></div>
                  <div><label htmlFor="pc-ni-b">You buy it</label><select id="pc-ni-b" className="form-control" value={ni.base} onChange={e => setNi({ ...ni, base: e.target.value as BaseUnit })}>{BASE_CHOICES.map(c => <option key={c.base} value={c.base}>{c.label}</option>)}</select></div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button type="button" className="mx-btn ghost sm" onClick={() => setNi(null)}>Cancel</button><button type="button" className="mx-btn sm" disabled={busy || ni.name.trim().length < 2} onClick={addNewItem} data-testid="pc-ni-save">Add</button></div>
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 16, marginTop: 10 }}>
              <div>
                <label htmlFor="pc-n">Note (optional)</label>
                <textarea id="pc-n" className="form-control" rows={3} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} />
                <label htmlFor="pc-due" style={{ marginTop: 8 }}>Pay by (if not paid in full)</label>
                <input id="pc-due" type="date" className="form-control" value={f.due_date} min={f.date} onChange={e => setF({ ...f, due_date: e.target.value })} data-testid="pc-duedate" />
              </div>
              <div className="pc-tot" data-testid="pc-totals" style={{ marginTop: 0 }}>
                <span>Subtotal</span><span className="v" data-testid="pc-subtotal">Rs {money(subtotal)}</span>
                <span>Discount</span><input className="form-control" type="number" min="0" step="any" placeholder="0" style={{ height: 34, textAlign: 'right' }} value={f.discount} onChange={e => setF({ ...f, discount: e.target.value })} data-testid="pc-discount" />
                <span className="big">Total</span><span className="v big" data-testid="pc-total">Rs {money(total)}</span>
                <span>Paid now</span><input className="form-control" type="number" min="0" step="any" style={{ height: 34, textAlign: 'right' }} value={f.paidTouched ? f.paid : String(total)} onChange={e => setF({ ...f, paid: e.target.value, paidTouched: true })} data-testid="pc-paid" />
                {paid > 0 && <><span>Paid by</span><select className="form-control" style={{ height: 34 }} value={f.method} onChange={e => setF({ ...f, method: e.target.value })} data-testid="pc-method">{METHODS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></>}
                <span style={{ fontWeight: 800 }}>Balance due</span><span className="v" style={{ fontWeight: 800, color: total - paid > 0 ? '#B91C1C' : '#166534' }} data-testid="pc-balance">Rs {money(Math.max(0, total - paid))}</span>
              </div>
            </div>
            <p className="pc-sub" style={{ marginTop: 8 }}>Saving adds the quantities to stock{!d.trackStock && ' (ready-made items; ingredients are counted as cost straight away because stock counting is off)'} and sets each item&apos;s buying price from this bill.</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setF(null)}>Cancel</button>
              <button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="pc-save">{busy ? 'Saving…' : 'Save purchase invoice'}</button>
            </div>
          </form>
        </Modal>
      )}

      {/* ───────── View invoice ───────── */}
      {view && (
        <Modal title={`Purchase ${view.number}`} onClose={() => setView(null)} wide>
          <div data-testid="pc-invoice">
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 14 }}>
              <div><div className="pc-sub">Supplier</div><b>{view.supplier}</b>{view.supplier_phone && <div className="pc-sub">{view.supplier_phone}</div>}</div>
              <div><div className="pc-sub">Supplier bill</div><b>{view.bill_no || '—'}</b></div>
              <div><div className="pc-sub">Date</div><b>{shortDate(view.date)}</b></div>
              {view.due_date && <div><div className="pc-sub">Pay by</div><b>{view.due_date}</b></div>}
              <div style={{ marginLeft: 'auto' }}><span className={`pc-st ${view.status}`} style={{ fontSize: 13 }}>{view.status === 'paid' ? 'Paid' : view.status === 'partly' ? 'Part paid' : 'Unpaid'}</span></div>
            </div>
            <table className="pc-tbl" style={{ marginTop: 12 }}>
              <thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th className="num">Amount</th></tr></thead>
              <tbody>{view.lines.map((l, i) => <tr key={i}><td>{l.name}</td><td>{l.qty}</td><td>{l.rate}</td><td className="num">Rs {money(l.amount)}</td></tr>)}</tbody>
            </table>
            <div className="pc-tot">
              <span>Subtotal</span><span className="v">Rs {money(view.subtotal)}</span>
              {view.discount > 0 && <><span>Discount</span><span className="v">− Rs {money(view.discount)}</span></>}
              <span className="big">Total</span><span className="v big">Rs {money(view.total)}</span>
              <span>Paid</span><span className="v">Rs {money(view.paid)}</span>
              <span style={{ fontWeight: 800 }}>Balance due</span><span className="v" style={{ fontWeight: 800, color: view.due > 0 ? '#B91C1C' : '#166534' }} data-testid="pc-view-due">Rs {money(view.due)}</span>
            </div>
            {view.payments.length > 0 && <><b style={{ display: 'block', marginTop: 10 }}>Payments</b>{view.payments.map((p, i) => <div key={i} className="pc-sub">{p.date} · {methodName(p.method)} · Rs {money(p.amount)}{p.note ? ` · ${p.note}` : ''}</div>)}</>}
            {view.note && <p style={{ marginTop: 8 }}>{view.note}</p>}
            <p className="pc-sub" style={{ marginTop: 6 }}>Entered by {view.by}</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button className="mx-btn ghost" onClick={() => printInvoice(view)} data-testid="pc-print"><i className="fa fa-print" /> Print</button>
              {view.due > 0 && <button className="mx-btn" onClick={() => { const s = d?.suppliers.find(x => x.id === view.supplier_id); if (s) { setPay({ supplier: s, amount: String(view.due), method: 'cash', date: today, note: `For ${view.number}`, purchase_id: view.id }); setView(null) } }} data-testid="pc-view-pay">Pay Rs {money(view.due)}</button>}
              <button className="mx-btn ghost" style={{ marginLeft: 'auto', color: '#B91C1C' }} onClick={() => del.ask({ title: `Delete purchase ${view.number}`, description: 'Its items are taken back out of stock and its payments are removed. Only for a bill entered by mistake.', run: async (why) => { const r = await removePurchaseInvoice(view.id, why); if (r.success) { toast.success('Purchase deleted'); setView(null); load(); return true } toast.error(r.message); return false } })} data-testid="pc-delete">Delete</button>
            </div>
          </div>
        </Modal>
      )}

      {/* ───────── Pay supplier ───────── */}
      {pay && (
        <Modal title={`Pay ${pay.supplier.name}`} onClose={() => setPay(null)}>
          <form data-testid="pc-pay-form" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true)
            const r = await paySupplier({ supplier_id: pay.supplier.id, amount: Number(pay.amount), method: pay.method, date: pay.date, note: pay.note, purchase_id: pay.purchase_id })
            setBusy(false); if (r.success) { toast.success('Payment saved'); setPay(null); load() } else toast.error(r.message)
          }}>
            <p style={{ fontSize: 14 }}>You owe <b>Rs {money(pay.supplier.due)}</b>. The payment settles {pay.purchase_id ? 'this bill first, then' : ''} the oldest unpaid bills.</p>
            <div className="mx-grid">
              <div><label htmlFor="pp-a">Amount (Rs)</label><input id="pp-a" type="number" min="0" step="any" className="form-control" required autoFocus value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} data-testid="pc-pay-amount" /></div>
              <div><label htmlFor="pp-m">Paid by</label><select id="pp-m" className="form-control" value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })}>{METHODS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
              <div><label htmlFor="pp-d">Date</label><input id="pp-d" type="date" className="form-control" value={pay.date} max={today} onChange={e => setPay({ ...pay, date: e.target.value })} /></div>
              <div><label htmlFor="pp-n">Note</label><input id="pp-n" className="form-control" value={pay.note} onChange={e => setPay({ ...pay, note: e.target.value })} placeholder="cheque no., reference…" /></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setPay(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="pc-pay-save">Save payment</button></div>
          </form>
        </Modal>
      )}

      {/* ───────── Supplier form ───────── */}
      {sup && (
        <Modal title={sup.id ? `Edit ${sup.name}` : 'New supplier'} onClose={() => setSup(null)}>
          <form data-testid="pc-sup-form" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true)
            const r = await saveSupplier(sup); setBusy(false)
            if (r.success) { toast.success('Supplier saved'); setSup(null); load() } else toast.error(r.message)
          }}>
            <div className="mx-grid">
              <div><label htmlFor="ps-n">Name</label><input id="ps-n" className="form-control" required autoFocus value={sup.name} onChange={e => setSup({ ...sup, name: e.target.value })} placeholder="e.g. Ali Meat Shop" data-testid="pc-sup-name" /></div>
              <div><label htmlFor="ps-c">Company (optional)</label><input id="ps-c" className="form-control" value={sup.company} onChange={e => setSup({ ...sup, company: e.target.value })} /></div>
              <div><label htmlFor="ps-p">Phone</label><input id="ps-p" className="form-control" value={sup.phone} onChange={e => setSup({ ...sup, phone: e.target.value })} placeholder="03xx xxxxxxx" data-testid="pc-sup-phone" /></div>
              <div><label htmlFor="ps-a">Address</label><input id="ps-a" className="form-control" value={sup.address} onChange={e => setSup({ ...sup, address: e.target.value })} /></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setSup(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="pc-sup-save">Save supplier</button></div>
          </form>
        </Modal>
      )}

      {/* ───────── Statement ───────── */}
      {stmt && (
        <Modal title={`Statement — ${stmt.supplier}`} onClose={() => setStmt(null)} wide>
          <div data-testid="pc-statement">
            {stmt.lines.length === 0 ? <p className="pc-sub">Nothing yet.</p> : (
              <table className="pc-tbl">
                <thead><tr><th>Date</th><th>Details</th><th className="num">Bill</th><th className="num">Paid</th><th className="num">Balance</th></tr></thead>
                <tbody>{stmt.lines.map((l, i) => <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{l.date}</td><td>{l.what}<div className="pc-sub">{l.ref}</div></td><td className="num">{l.bill ? `Rs ${money(l.bill)}` : ''}</td><td className="num">{l.paid ? `Rs ${money(l.paid)}` : ''}</td><td className="num"><b>Rs {money(l.balance)}</b></td></tr>)}</tbody>
              </table>
            )}
            <p style={{ fontSize: 16, marginTop: 10 }}>You owe <b data-testid="pc-stmt-owed" style={{ color: stmt.owed > 0 ? '#B91C1C' : '#166534' }}>Rs {money(stmt.owed)}</b></p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="mx-btn ghost" onClick={() => printStatement(stmt)}><i className="fa fa-print" /> Print</button>
              {stmt.owed > 0 && <button className="mx-btn" onClick={() => { const s = d?.suppliers.find(x => x.id === stmt.id); if (s) { setPay({ supplier: s, amount: String(stmt.owed), method: 'cash', date: today, note: '' }); setStmt(null) } }}>Pay</button>}
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

