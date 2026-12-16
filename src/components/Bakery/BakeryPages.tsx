'use client'
// Bakery screens: Today's Baking (batches, leftovers, wastage) and Cake Orders (booked with advance, delivered as a sale).
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { printHtml } from '@/lib/print/thermal'
import { useSession } from 'next-auth/react'
import SearchableSelect from '../shared/SearchableSelect'
import PrintReceipt from '../Print/PrintReceipt'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import { MONEY_CSS } from '../Money/MoneyPages'
import {
  getBakeBoard, checkBatch, bakeBatch, wasteBatch, undoBatch, getKitchenStockMode, setKitchenStockMode,
  listCakeOrders, saveCakeOrder, setCakeStatus, deliverCake, cancelCake, type BakeBoard, type BakeItem, type CakeOrder,
} from './actions'

const money = (n: number) => n.toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const pk = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d)
function useCurrency() { const [c, setC] = useState('Rs'); useEffect(() => { fetchCurrency().then(d => { if (d?.currency) setC(d.currency) }).catch(() => {}) }, []); return c }

const BAKE_CSS = `
.bk-st{display:inline-flex;gap:4px;flex-wrap:wrap}
.bk-st button{border:1px solid #E5E7EB;background:#fff;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:700;color:#6B7280;cursor:pointer}
.bk-st button.on{background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));color:#fff;border-color:transparent}
.bk-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.bk-order{background:#fff;border:1px solid #E7E9F2;border-radius:16px;padding:14px;display:flex;flex-direction:column;gap:8px;box-shadow:0 4px 16px rgba(15,23,42,.04)}
.bk-order.late{border-color:#FCA5A5;box-shadow:0 0 0 3px rgba(239,68,68,.12)}
.bk-order.ready{border-color:#6EE7B7}
.bk-due{font-weight:800;font-size:13px}
.bk-msg{background:#FFF7ED;border:1px dashed #FDBA74;border-radius:10px;padding:6px 10px;font-size:13px}
.bk-money{display:flex;gap:10px;font-size:13px;color:#4B5563}.bk-money b{color:#111827}
.bk-shelf{font-weight:800;font-size:16px}
.bk-low{color:#B45309}
.bk-tabs{display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap}
`

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="mx-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div style={wide ? { width: 620 } : undefined}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}><b style={{ fontSize: 17 }}>{title}</b><button type="button" onClick={onClose} aria-label="Close" style={{ marginLeft: 'auto', border: 'none', background: 'none', fontSize: 22, cursor: 'pointer' }}>×</button></div>
        {children}
      </div>
    </div>
  )
}

/* ═══════════════ Ingredients: stock or expenses (kitchens and bakeries) ═══════════════ */
export function KitchenStockCard({ place = 'bakery' }: { place?: 'bakery' | 'restaurant' }) {
  const [m, setM] = useState<{ ingredient_stock: boolean; canChange: boolean } | null>(null)
  const { update } = useSession()
  useEffect(() => { getKitchenStockMode().then(r => { if (r.success) setM(r.data) }) }, [])
  if (!m) return null
  const pick = async (on: boolean) => {
    if (on === m.ingredient_stock) return
    const r = await setKitchenStockMode(on)
    if (!r.success) { toast.error(r.message); return }
    setM({ ...m, ingredient_stock: on }); toast.success('Saved'); update({ refresh: true }).catch(() => {})
  }
  const opt = (on: boolean, title: string, text: string, id: string) => (
    <button type="button" onClick={() => pick(on)} disabled={!m.canChange} data-testid={id} aria-pressed={m.ingredient_stock === on}
      style={{ textAlign: 'left', border: `2px solid ${m.ingredient_stock === on ? 'var(--ix-a,#7C3AED)' : '#E5E7EB'}`, background: m.ingredient_stock === on ? 'var(--ix-soft,rgba(124,58,237,.08))' : '#fff', borderRadius: 14, padding: '12px 14px', cursor: m.canChange ? 'pointer' : 'default' }}>
      <b style={{ display: 'block', marginBottom: 4 }}>{m.ingredient_stock === on ? '● ' : '○ '}{title}</b><span style={{ fontSize: 13, color: '#4B5563' }}>{text}</span>
    </button>
  )
  return (
    <div className="mx-panel" data-testid="kitchen-stock-card">
      <style>{MONEY_CSS}</style>
      <h3><i className="fa fa-sliders" /> Count my ingredient stock?</h3>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', gap: 10 }}>
        {opt(true, 'Yes — keep stock (recommended)', `“Bought” saves the purchase and adds to stock, ${place === 'bakery' ? 'each batch you bake' : 'each dish the kitchen marks Ready'} takes its recipe out, and you see what is running low and the real food cost.`, 'mode-full')}
        {opt(false, 'No — only record what I spend', `“Bought” still saves the purchase, and ingredients bought count as cost straight away — no ingredient stock to keep up to date. Ready-made items${place === 'bakery' ? ' and baked items' : ''} still keep their stock. For very small ${place === 'bakery' ? 'bakeries' : 'restaurants and dhabas'}.`, 'mode-simple')}
      </div>
      {!m.canChange && <p style={{ fontSize: 12, color: '#6B7280', marginTop: 8 }}>Only the owner or manager can change this.</p>}
    </div>
  )
}

/* ═══════════════ Today's baking ═══════════════ */
export function TodaysBaking() {
  const [day, setDay] = useState(pk(new Date()))
  const [b, setB] = useState<BakeBoard | null>(null)
  const [add, setAdd] = useState<{ product_id: string; qty: string; check: { lines: { name: string; unit: string; need: number; have: number; short: boolean }[]; unit_cost: number } | null } | null>(null)
  const [waste, setWaste] = useState<{ item: BakeItem; qty: string; reason: string } | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const currency = useCurrency()
  const today = pk(new Date())
  const load = useCallback(async () => { const r = await getBakeBoard(day); if (r.success) setB(r.data); else toast.error(r.message) }, [day])
  useEffect(() => { load() }, [load])
  const items = useMemo(() => (b?.items || []).filter(i => !q || i.name.toLowerCase().includes(q.toLowerCase())), [b, q])

  const runCheck = async (pid: string, qty: string) => {
    if (!pid || !(Number(qty) > 0)) { setAdd(a => a ? { ...a, check: null } : a); return }
    const r = await checkBatch(Number(pid), Number(qty))
    if (r.success) setAdd(a => a && a.product_id === pid ? { ...a, check: r.data } : a)
  }
  const saveBatch = async (force = false) => {
    if (!add) return
    setBusy(true)
    const r = await bakeBatch({ product_id: Number(add.product_id), qty: Number(add.qty), force })
    setBusy(false)
    if (!r.success) {
      if (r.message.startsWith('SHORT:') && confirm(`${r.message.slice(6).trim()}\n\nSave anyway? Ingredient stock will go below zero — add the purchase later.`)) return saveBatch(true)
      if (!r.message.startsWith('SHORT:')) toast.error(r.message)
      return
    }
    toast.success('Batch saved — stock added'); setAdd(null); load()
  }
  const open = (pid?: number) => setAdd({ product_id: pid ? String(pid) : '', qty: '', check: null })

  return (
    <div className="mx" data-testid="bake-page">
      <style>{MONEY_CSS + BAKE_CSS}</style>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <div><h2>Today&apos;s Baking</h2><p className="mx-sub">Enter what came out of the oven — it goes on the shelf for the counter. At closing, enter leftovers you throw away.</p></div>
        <div className="mx-noprint" style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center', marginBottom: 14 }}>
          <input type="date" className="form-control" style={{ width: 160 }} value={day} max={today} onChange={e => setDay(e.target.value || today)} aria-label="Day" />
          {day === today && <button className="mx-btn" onClick={() => open()} data-testid="new-batch"><i className="fa fa-plus" /> Add baking</button>}
        </div>
      </div>
      <div className="mx-cards">
        <div className="mx-card hl"><div className="k">Baked {day === today ? 'today' : day} (cost)</div><div className="v" data-testid="bake-made-value">{currency} {money(b?.totals.madeValue || 0)}</div></div>
        <div className="mx-card"><div className="k">Sold (baked items)</div><div className="v">{currency} {money(b?.totals.soldValue || 0)}</div></div>
        <div className="mx-card"><div className="k">Wasted (cost)</div><div className="v" data-testid="bake-waste-value" style={(b?.totals.wasteValue || 0) > 0 ? { color: '#B91C1C' } : undefined}>{currency} {money(b?.totals.wasteValue || 0)}</div></div>
      </div>
      <div className="mx-panel">
        <h3>Shelf <span className="r"><input className="form-control" style={{ width: 200, height: 32 }} placeholder="Search item" value={q} onChange={e => setQ(e.target.value)} aria-label="Search items" /></span></h3>
        {b && b.items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 24, color: '#6B7280' }}>
            <p>No baked items yet. Add your items in Products (e.g. “Bread large”, “Chicken patty”), give them a recipe in <a href="/dashboard/bakery/recipes">Recipes</a>, then press <b>Add baking</b>.</p>
            {day === today && <button className="mx-btn" onClick={() => open()}>Add baking</button>}
          </div>
        ) : (
          <div className="mx-scroll">
            <table className="mx-table" data-testid="bake-table">
              <thead><tr><th>Item</th><th className="num">On shelf</th><th className="num">Baked</th><th className="num">Sold</th><th className="num">Wasted</th><th className="num">Cost / price</th><th className="mx-noprint" /></tr></thead>
              <tbody>{items.map(i => (
                <tr key={i.product_id} data-testid={`bake-row-${i.product_id}`}>
                  <td><b>{i.name}</b>{!i.hasRecipe && <div style={{ fontSize: 11.5, color: '#B45309' }}>no recipe — <a href="/dashboard/bakery/recipes">add one</a> for exact cost</div>}</td>
                  <td className="num"><span className={`bk-shelf ${i.onShelf <= 0 ? 'bk-low' : ''}`} data-testid={`shelf-${i.product_id}`}>{money(i.onShelf)}</span> <small>{i.unit}</small></td>
                  <td className="num" data-testid={`made-${i.product_id}`}>{i.made ? money(i.made) : '—'}</td>
                  <td className="num">{i.sold ? money(i.sold) : '—'}</td>
                  <td className="num">{i.wasted ? <span style={{ color: '#B91C1C' }}>{money(i.wasted)}</span> : '—'}</td>
                  <td className="num" style={{ fontSize: 12.5 }}>{money(i.unit_cost)} / {money(i.price)}</td>
                  <td className="mx-noprint" style={{ whiteSpace: 'nowrap' }}>{day === today && <>
                    <button className="mx-btn sm" onClick={() => open(i.product_id)} data-testid={`bake-${i.product_id}`}>+ Baked</button>{' '}
                    <button className="mx-btn ghost sm" disabled={i.onShelf <= 0} onClick={() => setWaste({ item: i, qty: '', reason: 'Stale / leftover' })} data-testid={`waste-${i.product_id}`}>Leftover / waste</button>
                  </>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </div>
      {(b?.batches.length || 0) > 0 && (
        <div className="mx-panel">
          <h3>{day === today ? 'Today' : day} — entries</h3>
          <table className="mx-table"><tbody>{b!.batches.map(x => (
            <tr key={x.batch_id}><td style={{ whiteSpace: 'nowrap' }}>{new Date(x.at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit', hour12: true })}</td>
              <td>{x.kind === 'made' ? <span className="label label-success">baked</span> : <span className="label label-danger">waste</span>} {x.name}{x.reason && <span style={{ color: '#6B7280' }}> · {x.reason}</span>}</td>
              <td className="num"><b>{money(x.qty)}</b></td><td style={{ color: '#6B7280', fontSize: 12 }}>{x.by}</td>
              <td>{x.canUndo && <button className="mx-btn ghost sm" onClick={async () => { if (!confirm('Undo this entry?')) return; const r = await undoBatch(x.batch_id); if (r.success) load(); else toast.error(r.message) }}>Undo</button>}</td></tr>
          ))}</tbody></table>
        </div>
      )}
      <KitchenStockCard place="bakery" />

      {add && b && (
        <Modal title="Add baking" onClose={() => setAdd(null)}>
          <form onSubmit={(e) => { e.preventDefault(); saveBatch() }} data-testid="batch-form">
            <label>Item</label>
            <SearchableSelect value={add.product_id} onChange={(v) => { setAdd({ ...add, product_id: v, check: null }); runCheck(v, add.qty) }} className="form-control" placeholder="Choose what you baked" options={b.products.map(p => ({ value: String(p.id), label: `${p.name} (${p.unit})` }))} />
            <label style={{ marginTop: 10 }} htmlFor="bk-qty">How many came out?</label>
            <input id="bk-qty" type="number" min="0" step="any" className="form-control" required value={add.qty} onChange={e => { setAdd({ ...add, qty: e.target.value }); runCheck(add.product_id, e.target.value) }} data-testid="batch-qty" autoFocus />
            {add.check && add.check.lines.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <b style={{ fontSize: 13 }}>Ingredients {b.ingredientStock ? 'taken from stock' : '(for cost only)'}</b>
                <table className="mx-table" style={{ fontSize: 13 }} data-testid="batch-ings"><tbody>{add.check.lines.map(l => (
                  <tr key={l.name}><td>{l.name}</td><td className="num">{money(l.need)} {l.unit}</td>{b.ingredientStock && <td className="num" style={{ color: l.short ? '#B91C1C' : '#6B7280' }}>{l.short ? `only ${money(l.have)}` : `have ${money(l.have)}`}</td>}</tr>
                ))}</tbody></table>
                <p style={{ fontSize: 13, margin: '8px 2px 0' }}>Cost of this batch: <b>{currency} {money(add.check.unit_cost * Number(add.qty || 0))}</b> ({currency} {money(add.check.unit_cost)} each)</p>
              </div>
            )}
            {add.check && add.check.lines.length === 0 && add.product_id && <p style={{ fontSize: 12.5, color: '#B45309', marginTop: 8 }}>This item has no recipe — only its shelf stock goes up.</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setAdd(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy || !add.product_id} data-testid="batch-save">Save batch</button></div>
          </form>
        </Modal>
      )}
      {waste && (
        <Modal title={`Leftover / waste · ${waste.item.name}`} onClose={() => setWaste(null)}>
          <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await wasteBatch({ product_id: waste.item.product_id, qty: Number(waste.qty), reason: waste.reason }); setBusy(false); if (r.success) { toast.success('Saved'); setWaste(null); load() } else toast.error(r.message) }} data-testid="waste-form">
            <p style={{ fontSize: 13, color: '#4B5563' }}>On the shelf: <b>{money(waste.item.onShelf)}</b>. Items still good to sell tomorrow stay on the shelf — only enter what is thrown away or given free.</p>
            <label htmlFor="ws-qty">How many?</label>
            <input id="ws-qty" type="number" min="0" step="any" max={waste.item.onShelf} className="form-control" required autoFocus value={waste.qty} onChange={e => setWaste({ ...waste, qty: e.target.value })} data-testid="waste-qty" />
            <div className="mx-chips">{['Stale / leftover', 'Broken / burnt', 'Expired', 'Given free', 'Staff meal'].map(r => <button key={r} type="button" className={`mx-chip ${waste.reason === r ? 'on' : ''}`} onClick={() => setWaste({ ...waste, reason: r })}>{r}</button>)}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setWaste(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="waste-save">Save</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}

/* ═══════════════ Cake orders ═══════════════ */
type CakeForm = { cake_id?: number | null; customer_name: string; customer_phone: string; product_id: string; item: string; weight_kg: string; qty: string; flavour: string; message: string; design: string; due_at: string; delivery: boolean; address: string; total: string; advance: string; advance_method: string }
const STATUS: Record<string, string> = { booked: 'Booked', baking: 'Baking', ready: 'Ready', delivered: 'Delivered', cancelled: 'Cancelled' }
const dueText = (iso: string) => {
  const d = new Date(iso), t0 = new Date(`${pk(new Date())}T00:00:00+05:00`).getTime()
  const day = d.getTime() < t0 ? null : d.getTime() < t0 + 864e5 ? 'Today' : d.getTime() < t0 + 2 * 864e5 ? 'Tomorrow' : null
  const time = d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit', hour12: true })
  return `${day || d.toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: 'numeric', month: 'short' })} · ${time}`
}

function printSlip(c: CakeOrder, shop: string, currency: string) {
  const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!))
  const part = (title: string, money_: boolean) => `<div style="padding:2px 0;margin-bottom:6px"><b>${esc(title)}</b><div style="font-size:1.6em;font-weight:800">#${c.order_no}</div>
    <div>${esc(c.customer_name)} · ${esc(c.customer_phone)}</div><div><b>${esc(c.item)}</b>${c.weight_kg ? ` · ${c.weight_kg} kg` : ''}${c.qty > 1 ? ` × ${c.qty}` : ''}</div>
    ${c.flavour ? `<div>Flavour: ${esc(c.flavour)}</div>` : ''}${c.message ? `<div>Write: “${esc(c.message)}”</div>` : ''}${c.design ? `<div>Design: ${esc(c.design)}</div>` : ''}
    <div><b>Due: ${esc(dueText(c.due_at))}</b>${c.delivery ? ` · Deliver to: ${esc(c.address)}` : ' · Pickup'}</div>
    ${money_ ? `<div style="margin-top:6px">Total ${currency} ${money(c.total)} · Advance ${money(c.advance)} · <b>Balance ${currency} ${money(c.balance)}</b></div>` : ''}</div>`
  // printer for "Bakery / cake order" in Settings → Printer; the kitchen copy is cut off below the customer copy
  void shop
  void printHtml('bakery', `Order #${c.order_no}`, `${part('Customer copy', true)}<div style="border-top:1px dashed #000;margin:8px 0"></div>${part('Kitchen copy', false)}`)
}

export function CakeOrders() {
  const [view, setView] = useState<'open' | 'done'>('open')
  const [q, setQ] = useState('')
  const [d, setD] = useState<{ orders: CakeOrder[]; products: { id: number; name: string; price: number; unit: string }[]; counts: { today: number; tomorrow: number; ready: number; advances: number } } | null>(null)
  const [form, setForm] = useState<CakeForm | null>(null)
  const [deliver, setDeliver] = useState<{ c: CakeOrder; method: 'cash' | 'card' | 'easypaisa' | 'cheque'; discount: string } | null>(null)
  const [receipt, setReceipt] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const currency = useCurrency()
  const { data: session } = useSession()
  const shopName = String((session?.user as any)?.tenant_name || '')
  const load = useCallback(async () => { const r = await listCakeOrders(view, q); if (r.success) setD(r.data); else toast.error(r.message) }, [view, q])
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])

  const blank = (): CakeForm => { const t = new Date(Date.now() + 864e5); return { customer_name: '', customer_phone: '', product_id: '', item: '', weight_kg: '', qty: '1', flavour: '', message: '', design: '', due_at: `${pk(t)}T17:00`, delivery: false, address: '', total: '', advance: '', advance_method: 'cash' } }
  const edit = (c: CakeOrder) => setForm({ cake_id: c.cake_id, customer_name: c.customer_name, customer_phone: c.customer_phone, product_id: c.product_id ? String(c.product_id) : '', item: c.item, weight_kg: c.weight_kg ? String(c.weight_kg) : '', qty: String(c.qty), flavour: c.flavour, message: c.message, design: c.design, due_at: new Date(new Date(c.due_at).getTime() + 5 * 3600e3).toISOString().slice(0, 16), delivery: c.delivery, address: c.address, total: String(c.total), advance: String(c.advance), advance_method: 'cash' })
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!form) return; setBusy(true)
    const r = await saveCakeOrder({ ...form, product_id: form.product_id ? Number(form.product_id) : null, weight_kg: Number(form.weight_kg || 0), qty: Number(form.qty || 1), total: Number(form.total), advance: Number(form.advance || 0) })
    setBusy(false)
    if (!r.success) { toast.error(r.message); return }
    toast.success(form.cake_id ? 'Order updated' : `Order #${r.data.order_no} booked`)
    if (!form.cake_id && confirm('Print the order slip (customer + kitchen copy)?')) printSlip(r.data, shopName, currency)
    setForm(null); load()
  }
  const pickProduct = (v: string) => {
    if (!form) return
    const p = d?.products.find(x => String(x.id) === v)
    const kg = Number(form.weight_kg || 0), n = Number(form.qty || 1)
    setForm({ ...form, product_id: v, item: form.item || p?.name || '', total: form.total || (p ? String(p.price * (kg > 0 && p.unit === 'kg' ? kg : n)) : '') })
  }
  const step = async (c: CakeOrder, s: 'booked' | 'baking' | 'ready') => { const r = await setCakeStatus(c.cake_id, s); if (r.success) load(); else toast.error(r.message) }

  return (
    <div className="mx" data-testid="cake-page">
      <style>{MONEY_CSS + BAKE_CSS}</style>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <div><h2>Cake &amp; Bulk Orders</h2><p className="mx-sub">Birthday cakes, mithai boxes, party orders — booked with an advance, delivered on the day.</p></div>
        <button className="mx-btn" style={{ marginLeft: 'auto', marginBottom: 14 }} onClick={() => setForm(blank())} data-testid="new-cake"><i className="fa fa-plus" /> New order</button>
      </div>
      <div className="mx-cards">
        <div className="mx-card hl"><div className="k">Due today</div><div className="v" data-testid="cake-today">{d?.counts.today ?? 0}</div></div>
        <div className="mx-card"><div className="k">Due tomorrow</div><div className="v">{d?.counts.tomorrow ?? 0}</div></div>
        <div className="mx-card"><div className="k">Ready for pickup</div><div className="v">{d?.counts.ready ?? 0}</div></div>
        <div className="mx-card"><div className="k">Advance held</div><div className="v" data-testid="cake-adv">{currency} {money(d?.counts.advances || 0)}</div></div>
      </div>
      <div className="bk-tabs">
        <button className={`mx-chip ${view === 'open' ? 'on' : ''}`} onClick={() => setView('open')} data-testid="cake-open-tab">Open orders</button>
        <button className={`mx-chip ${view === 'done' ? 'on' : ''}`} onClick={() => setView('done')} data-testid="cake-done-tab">Delivered &amp; cancelled</button>
        <input className="form-control" style={{ width: 230, height: 32, marginLeft: 'auto' }} placeholder="Search name, phone, order no" value={q} onChange={e => setQ(e.target.value)} aria-label="Search orders" />
      </div>
      {d && d.orders.length === 0 && <div className="mx-panel" style={{ textAlign: 'center', color: '#6B7280' }}>{view === 'open' ? 'No open orders. Press “New order” when a customer books a cake.' : 'Nothing here yet.'}</div>}
      <div className="bk-cards">
        {(d?.orders || []).map(c => (
          <div key={c.cake_id} className={`bk-order ${c.late ? 'late' : ''} ${c.status === 'ready' ? 'ready' : ''}`} data-testid={`cake-${c.order_no}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <b style={{ fontSize: 18 }}>#{c.order_no}</b>
              <span className="bk-due" style={{ color: c.late ? '#B91C1C' : '#111827' }}>{c.late ? '⚠ Late · ' : ''}{dueText(c.due_at)}</span>
              <span style={{ marginLeft: 'auto', fontSize: 12, color: '#6B7280' }}>{c.delivery ? '🛵 Delivery' : '🏪 Pickup'}</span>
            </div>
            <div><b>{c.item}</b>{c.weight_kg ? ` · ${c.weight_kg} kg` : ''}{c.qty > 1 ? ` × ${c.qty}` : ''}{c.flavour ? ` · ${c.flavour}` : ''}</div>
            {c.message && <div className="bk-msg">✍ “{c.message}”</div>}
            {c.design && <div style={{ fontSize: 13, color: '#4B5563' }}>{c.design}</div>}
            <div style={{ fontSize: 13 }}><i className="fa fa-user" /> {c.customer_name} · {c.customer_phone}{c.delivery && c.address ? <div style={{ color: '#4B5563' }}><i className="fa fa-map-marker" /> {c.address}</div> : null}</div>
            <div className="bk-money"><span>Total <b>{money(c.total)}</b></span><span>Advance <b>{money(c.advance)}</b></span><span>Balance <b data-testid={`bal-${c.order_no}`}>{money(c.balance)}</b></span></div>
            {['booked', 'baking', 'ready'].includes(c.status) ? (<>
              <div className="bk-st">{(['booked', 'baking', 'ready'] as const).map(s => <button key={s} type="button" className={c.status === s ? 'on' : ''} onClick={() => step(c, s)} data-testid={`st-${c.order_no}-${s}`}>{STATUS[s]}</button>)}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button className="mx-btn sm" onClick={() => setDeliver({ c, method: 'cash', discount: '' })} data-testid={`deliver-${c.order_no}`}><i className="fa fa-check" /> Deliver &amp; take {money(c.balance)}</button>
                {c.whatsapp && <a className="mx-btn ghost sm" href={c.whatsapp} target="_blank" rel="noreferrer"><i className="fa fa-whatsapp" /> WhatsApp</a>}
                <button className="mx-btn ghost sm" onClick={() => printSlip(c, shopName, currency)}><i className="fa fa-print" /> Slip</button>
                <button className="mx-btn ghost sm" onClick={() => edit(c)} data-testid={`edit-${c.order_no}`}>Edit</button>
                <button className="mx-btn ghost sm" onClick={async () => { const why = prompt('Why is the order cancelled?'); if (!why) return; const refunded = c.advance > 0 ? confirm(`Did you give back the advance of ${currency} ${money(c.advance)}?\nOK = returned, Cancel = kept`) : false; const r = await cancelCake(c.cake_id, why, refunded); if (r.success) load(); else toast.error(r.message) }} data-testid={`cancel-${c.order_no}`}>Cancel</button>
              </div>
            </>) : (
              <div style={{ fontSize: 13 }}><span className={`label ${c.status === 'delivered' ? 'label-success' : 'label-default'}`}>{STATUS[c.status] || c.status}</span></div>
            )}
          </div>
        ))}
      </div>

      {form && (
        <Modal title={form.cake_id ? 'Edit order' : 'New cake / bulk order'} onClose={() => setForm(null)} wide>
          <form onSubmit={save} data-testid="cake-form">
            <div className="mx-grid">
              <div><label htmlFor="ck-n">Customer name</label><input id="ck-n" className="form-control" required value={form.customer_name} onChange={e => setForm({ ...form, customer_name: e.target.value })} data-testid="ck-name" /></div>
              <div><label htmlFor="ck-p">Mobile</label><input id="ck-p" className="form-control" required inputMode="tel" placeholder="03xx xxxxxxx" value={form.customer_phone} onChange={e => setForm({ ...form, customer_phone: e.target.value })} data-testid="ck-phone" /></div>
              <div><label htmlFor="ck-due">Ready by</label><input id="ck-due" type="datetime-local" className="form-control" required value={form.due_at} onChange={e => setForm({ ...form, due_at: e.target.value })} data-testid="ck-due" /></div>
            </div>
            <div style={{ marginTop: 10 }}><label>From your items (optional)</label><SearchableSelect value={form.product_id} onChange={pickProduct} className="form-control" placeholder="e.g. Chocolate cake (per kg)" options={(d?.products || []).map(p => ({ value: String(p.id), label: `${p.name} — ${money(p.price)}/${p.unit}` }))} /></div>
            <div className="mx-grid" style={{ marginTop: 10 }}>
              <div style={{ gridColumn: 'span 2' }}><label htmlFor="ck-i">Order</label><input id="ck-i" className="form-control" required placeholder="Chocolate fudge cake, 2 tier" value={form.item} onChange={e => setForm({ ...form, item: e.target.value })} data-testid="ck-item" /></div>
              <div><label htmlFor="ck-w">Weight (kg)</label><input id="ck-w" type="number" min="0" step="any" className="form-control" value={form.weight_kg} onChange={e => setForm({ ...form, weight_kg: e.target.value })} data-testid="ck-weight" /></div>
              <div><label htmlFor="ck-q">Quantity</label><input id="ck-q" type="number" min="1" step="any" className="form-control" value={form.qty} onChange={e => setForm({ ...form, qty: e.target.value })} /></div>
              <div><label htmlFor="ck-f">Flavour</label><input id="ck-f" className="form-control" list="ck-flv" value={form.flavour} onChange={e => setForm({ ...form, flavour: e.target.value })} /><datalist id="ck-flv">{['Chocolate', 'Vanilla', 'Pineapple', 'Black Forest', 'Red Velvet', 'Coffee', 'Strawberry', 'Lotus'].map(f => <option key={f} value={f} />)}</datalist></div>
              <div style={{ gridColumn: 'span 2' }}><label htmlFor="ck-m">Write on cake</label><input id="ck-m" className="form-control" maxLength={120} placeholder="Happy Birthday Ayesha" value={form.message} onChange={e => setForm({ ...form, message: e.target.value })} data-testid="ck-msg" /></div>
            </div>
            <div style={{ marginTop: 10 }}><label htmlFor="ck-d">Design / notes</label><input id="ck-d" className="form-control" maxLength={300} placeholder="Pink, 2 candles, photo on WhatsApp" value={form.design} onChange={e => setForm({ ...form, design: e.target.value })} /></div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}><input type="checkbox" checked={form.delivery} onChange={e => setForm({ ...form, delivery: e.target.checked })} /> Deliver to the customer</label>
            {form.delivery && <input className="form-control" placeholder="Delivery address" value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} />}
            <div className="mx-grid" style={{ marginTop: 10 }}>
              <div><label htmlFor="ck-t">Total price</label><input id="ck-t" type="number" min="0" step="any" className="form-control" required value={form.total} onChange={e => setForm({ ...form, total: e.target.value })} data-testid="ck-total" /></div>
              <div><label htmlFor="ck-a">Advance received</label><input id="ck-a" type="number" min="0" step="any" className="form-control" value={form.advance} onChange={e => setForm({ ...form, advance: e.target.value })} data-testid="ck-adv" /></div>
              <div><label htmlFor="ck-am">Advance by</label><select id="ck-am" className="form-control" value={form.advance_method} onChange={e => setForm({ ...form, advance_method: e.target.value })}><option value="cash">Cash</option><option value="wallet">JazzCash / Easypaisa</option><option value="bank">Bank</option><option value="card">Card</option></select></div>
              <div><label>Balance on delivery</label><div className="form-control" style={{ background: '#F9FAFB', fontWeight: 800 }} data-testid="ck-balance">{money(Math.max(0, Number(form.total || 0) - Number(form.advance || 0)))}</div></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setForm(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="ck-save">{form.cake_id ? 'Save changes' : 'Book order'}</button></div>
          </form>
        </Modal>
      )}

      {deliver && (
        <Modal title={`Deliver order #${deliver.c.order_no}`} onClose={() => setDeliver(null)}>
          <form onSubmit={async (e) => {
            e.preventDefault(); setBusy(true)
            const r = await deliverCake(deliver.c.cake_id, { payment_method: deliver.method, discount: Number(deliver.discount || 0) })
            setBusy(false)
            if (!r.success) { toast.error(r.message); return }
            toast.success(`Delivered — sale ${r.data.order.order_number ?? r.data.order.order_no}`)
            const o = r.data.order
            setReceipt({ cart: [{ product_name: deliver.c.item, qty: 1, price: deliver.c.total, taxAmount: 0 }], subtotal: Number(o.sub_total), discount: Number(o.discount_amount), grandTotal: Number(o.grand_total), paidAmount: Number(o.grand_total), changeAmount: 0, orderNo: o.order_number ?? o.order_no, orderDate: o.order_date })
            setDeliver(null); load()
          }} data-testid="deliver-form">
            <div style={{ background: '#F9FAFB', borderRadius: 12, padding: '10px 12px', fontSize: 14 }}>
              <div>{deliver.c.item} · {deliver.c.customer_name}</div>
              <div>Total {currency} {money(deliver.c.total)} − advance {money(deliver.c.advance)}{Number(deliver.discount) > 0 ? ` − discount ${money(Number(deliver.discount))}` : ''}</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>Take {currency} <span data-testid="deliver-take">{money(Math.max(0, deliver.c.balance - Number(deliver.discount || 0)))}</span></div>
            </div>
            <div className="mx-grid" style={{ marginTop: 12 }}>
              <div><label htmlFor="dl-m">Paid by</label><select id="dl-m" className="form-control" value={deliver.method} onChange={e => setDeliver({ ...deliver, method: e.target.value as any })}><option value="cash">Cash</option><option value="easypaisa">JazzCash / Easypaisa</option><option value="card">Card</option><option value="cheque">Cheque</option></select></div>
              <div><label htmlFor="dl-d">Discount</label><input id="dl-d" type="number" min="0" step="any" className="form-control" value={deliver.discount} onChange={e => setDeliver({ ...deliver, discount: e.target.value })} /></div>
            </div>
            <p style={{ fontSize: 12, color: '#6B7280', margin: '10px 2px 0' }}>The whole order is saved as one sale today, with a bill. The advance is shown on the bill note.</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setDeliver(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="deliver-save">Delivered</button></div>
          </form>
        </Modal>
      )}
      {receipt && <PrintReceipt key={receipt.orderNo} customer={{ customer_name: 'Walking Client' }} {...receipt} />}
    </div>
  )
}
