'use client'
// Kitchen Stock: every ingredient on one screen. "Bought" (5 kg for Rs 600), "Count" (there is really 3.5 kg),
// "+ Ingredient" in one line. Stock is kept in grams / ml / pieces so recipes are exact; shown in kg / litre / dozen.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { MONEY_CSS } from '../Money/MoneyPages'
import { KitchenStockCard } from '../Bakery/BakeryPages'
import { BASE_CHOICES, BUY_UNITS, showCost, showQty, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { getKitchenStock, addIngredient, buyIngredient, countIngredient, type Ingredient, type KitchenStock as KS } from './kitchenStockActions'

const money = (n: number) => n.toLocaleString('en-PK', { maximumFractionDigits: 2 })
const CSS = `
.ks-row{display:grid;grid-template-columns:minmax(0,2.2fr) 1.2fr 1fr 1fr auto;gap:10px;align-items:center;padding:12px 6px;border-bottom:1px solid #F1F2F6}
.ks-row.head{font-size:12px;text-transform:uppercase;letter-spacing:.4px;color:#6B7280;font-weight:700;padding-top:0}
.ks-pill{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:800}
.ks-pill.ok{background:#DCFCE7;color:#166534}.ks-pill.low{background:#FEF3C7;color:#92400E}.ks-pill.out{background:#FEE2E2;color:#991B1B}
.ks-stock{font-size:17px;font-weight:800}
.ks-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin-bottom:14px}
.ks-step{background:#fff;border:1px dashed #D1D5DB;border-radius:14px;padding:12px 14px;font-size:13px;color:#4B5563}
.ks-step b{display:block;color:#111827;font-size:14px;margin-bottom:2px}
.ks-step .n{display:inline-flex;width:22px;height:22px;border-radius:50%;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));color:#fff;font-weight:800;font-size:12px;margin-right:6px}
@media(max-width:700px){.ks-row{grid-template-columns:1fr 1fr;}.ks-row.head{display:none}.ks-row>.ks-act{grid-column:1/-1}}
`

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="mx-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div><div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}><b style={{ fontSize: 17 }}>{title}</b><button type="button" onClick={onClose} aria-label="Close" style={{ marginLeft: 'auto', border: 'none', background: 'none', fontSize: 22, cursor: 'pointer' }}>×</button></div>{children}</div>
    </div>
  )
}

export default function KitchenStock({ place = 'restaurant' }: { place?: 'restaurant' | 'bakery' }) {
  const [d, setD] = useState<KS | null>(null)
  const [q, setQ] = useState('')
  const [add, setAdd] = useState<{ name: string; base: BaseUnit; cost: string; opening: string; low: string } | null>(null)
  const [buy, setBuy] = useState<{ i: Ingredient; qty: string; unit: number; paid: string; method: string } | null>(null)
  const [count, setCount] = useState<{ i: Ingredient; qty: string; unit: number; low: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => { const r = await getKitchenStock(); if (r.success) setD(r.data); else toast.error(r.message) }, [])
  useEffect(() => { load() }, [load])
  const items = useMemo(() => (d?.items || []).filter(i => !q || i.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => ({ out: 0, low: 1, ok: 2 }[a.status] - { out: 0, low: 1, ok: 2 }[b.status]) || a.name.localeCompare(b.name)), [d, q])
  const recipesHref = place === 'bakery' ? '/dashboard/bakery/recipes' : '/dashboard/restaurant/recipes'
  const big = (b: BaseUnit) => BUY_UNITS[b][0]

  return (
    <div className="mx" data-testid="kitchen-stock">
      <style>{MONEY_CSS + CSS}</style>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <div><h2>Kitchen Stock</h2><p className="mx-sub">Potatoes, buns, beef, oil… what you have, what you bought, what the kitchen used.</p></div>
        <button className="mx-btn" style={{ marginLeft: 'auto', marginBottom: 14 }} onClick={() => setAdd({ name: '', base: 'g', cost: '', opening: '', low: '' })} data-testid="ks-add"><i className="fa fa-plus" /> Ingredient</button>
      </div>
      <div className="ks-steps">
        <div className="ks-step"><span className="n">1</span><b>Add ingredients</b>Name, how you buy it (kg, litre, piece) and today&apos;s price.</div>
        <div className="ks-step"><span className="n">2</span><b>Give each dish a recipe</b>Zinger = 1 bun + 150 g chicken + 100 g potato. <a href={recipesHref}>Open recipes →</a></div>
        <div className="ks-step"><span className="n">3</span><b>Press “Bought” when you shop</b>5 kg for Rs 600 — stock goes up, cost is updated, the money goes to Expenses.</div>
        <div className="ks-step"><span className="n">4</span><b>Cooking uses it up</b>{place === 'bakery' ? 'Each batch you bake' : 'When the kitchen presses Ready (or the bill is paid), each dish'} takes its recipe's ingredients out — e.g. pizza with 250 g beef takes 250 g off. Count once a week and correct. Count once a week and correct.</div>
      </div>
      {d && !d.trackStock && <div className="mx-panel" style={{ borderLeft: '4px solid #F59E0B' }} data-testid="ks-simple-note"><b>Ingredients are kept as expenses only.</b> “Bought” records the money, but stock is not counted. Switch to <b>Full</b> below to see stock go down when you cook.</div>}
      <div className="mx-cards">
        <div className="mx-card hl"><div className="k">Stock value</div><div className="v">Rs {money(d?.totals.value || 0)}</div></div>
        <div className="mx-card"><div className="k">Running low</div><div className="v" style={{ color: (d?.totals.low || 0) ? '#B45309' : undefined }}>{d?.totals.low ?? 0}</div></div>
        <div className="mx-card"><div className="k">Finished</div><div className="v" style={{ color: (d?.totals.out || 0) ? '#B91C1C' : undefined }}>{d?.totals.out ?? 0}</div></div>
        <div className="mx-card"><div className="k">Bought today</div><div className="v">Rs {money(d?.totals.boughtToday || 0)}</div></div>
      </div>
      <div className="mx-panel">
        <h3>Ingredients <span className="r"><input className="form-control" style={{ width: 200, height: 32 }} placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search ingredients" /></span></h3>
        {d && d.items.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 24, color: '#6B7280' }}>No ingredients yet. <button className="mx-btn sm" onClick={() => setAdd({ name: '', base: 'g', cost: '', opening: '', low: '' })}>Add the first one</button></div>
        ) : (
          <div data-testid="ks-table">
            <div className="ks-row head"><span>Ingredient</span><span>In stock</span><span>Used today</span><span>Cost</span><span /></div>
            {items.map(i => { const c = showCost(i.cost, i.base); return (
              <div className="ks-row" key={i.product_id} data-testid={`ks-row-${i.product_id}`}>
                <div style={{ minWidth: 0 }}><b>{i.name}</b> <span className={`ks-pill ${i.status}`}>{i.status === 'ok' ? 'OK' : i.status === 'low' ? 'Low' : 'Finished'}</span>
                  <div style={{ fontSize: 12, color: '#6B7280' }}>{i.dishes ? `in ${i.dishes} recipe${i.dishes > 1 ? 's' : ''}` : <a href={recipesHref}>not in any recipe yet</a>}{i.low > 0 && ` · warn below ${showQty(i.low, i.base)}`}</div></div>
                <div className="ks-stock" data-testid={`ks-stock-${i.product_id}`}>{d?.trackStock ? showQty(i.stock, i.base) : '—'}</div>
                <div data-testid={`ks-used-${i.product_id}`}>{i.usedToday ? showQty(i.usedToday, i.base) : '—'}</div>
                <div style={{ fontSize: 13 }}>Rs {money(c.amount)} / {c.per}</div>
                <div className="ks-act" style={{ display: 'flex', gap: 6 }}>
                  <button className="mx-btn sm" onClick={() => setBuy({ i, qty: '', unit: big(i.base).f, paid: '', method: 'cash' })} data-testid={`ks-buy-${i.product_id}`}>Bought</button>
                  {d?.trackStock && <button className="mx-btn ghost sm" onClick={() => setCount({ i, qty: '', unit: big(i.base).f, low: i.low ? String(i.low / big(i.base).f) : '' })} data-testid={`ks-count-${i.product_id}`}>Count</button>}
                </div>
              </div>) })}
          </div>
        )}
      </div>
      <KitchenStockCard place={place} />

      {add && (
        <Modal title="New ingredient" onClose={() => setAdd(null)}>
          <form data-testid="ks-add-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await addIngredient({ name: add.name, base: add.base, costPerBig: Number(add.cost || 0), opening: Number(add.opening || 0), lowBig: Number(add.low || 0) }); setBusy(false); if (r.success) { toast.success('Ingredient added'); setAdd(null); load() } else toast.error(r.message) }}>
            <label htmlFor="ks-n">Name</label><input id="ks-n" className="form-control" required autoFocus placeholder="Potato" value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} data-testid="ks-name" />
            <label style={{ marginTop: 10 }}>How do you buy it?</label>
            <div className="mx-chips" style={{ marginTop: 0 }}>{BASE_CHOICES.map(b => <button type="button" key={b.base} className={`mx-chip ${add.base === b.base ? 'on' : ''}`} onClick={() => setAdd({ ...add, base: b.base })} data-testid={`ks-base-${b.base}`}>{b.label}</button>)}</div>
            <div className="mx-grid" style={{ marginTop: 10 }}>
              <div><label htmlFor="ks-c">Price per {big(add.base).u}</label><input id="ks-c" type="number" min="0" step="any" className="form-control" placeholder="120" value={add.cost} onChange={e => setAdd({ ...add, cost: e.target.value })} data-testid="ks-cost" /></div>
              <div><label htmlFor="ks-o">You have now ({big(add.base).u})</label><input id="ks-o" type="number" min="0" step="any" className="form-control" placeholder="0" value={add.opening} onChange={e => setAdd({ ...add, opening: e.target.value })} data-testid="ks-opening" /></div>
              <div><label htmlFor="ks-l">Warn below ({big(add.base).u})</label><input id="ks-l" type="number" min="0" step="any" className="form-control" placeholder="2" value={add.low} onChange={e => setAdd({ ...add, low: e.target.value })} /></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setAdd(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="ks-add-save">Add</button></div>
          </form>
        </Modal>
      )}
      {buy && (
        <Modal title={`Bought ${buy.i.name}`} onClose={() => setBuy(null)}>
          <form data-testid="ks-buy-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await buyIngredient({ product_id: buy.i.product_id, qty: Number(buy.qty), factor: buy.unit, paid: Number(buy.paid || 0), method: buy.method }); setBusy(false); if (r.success) { toast.success('Saved — stock added and the money is in Expenses'); setBuy(null); load() } else toast.error(r.message) }}>
            <div className="mx-grid">
              <div><label htmlFor="kb-q">How much</label><input id="kb-q" type="number" min="0" step="any" className="form-control" required autoFocus value={buy.qty} onChange={e => setBuy({ ...buy, qty: e.target.value })} data-testid="ks-buy-qty" /></div>
              <div><label htmlFor="kb-u">Unit</label><select id="kb-u" className="form-control" value={buy.unit} onChange={e => setBuy({ ...buy, unit: Number(e.target.value) })} data-testid="ks-buy-unit">{BUY_UNITS[buy.i.base].map(u => <option key={u.u} value={u.f}>{u.u}</option>)}</select></div>
              <div><label htmlFor="kb-p">Total paid (Rs)</label><input id="kb-p" type="number" min="0" step="any" className="form-control" value={buy.paid} onChange={e => setBuy({ ...buy, paid: e.target.value })} data-testid="ks-buy-paid" /></div>
              <div><label htmlFor="kb-m">Paid by</label><select id="kb-m" className="form-control" value={buy.method} onChange={e => setBuy({ ...buy, method: e.target.value })}><option value="cash">Cash</option><option value="wallet">JazzCash / Easypaisa</option><option value="bank">Bank</option><option value="card">Card</option></select></div>
            </div>
            {Number(buy.qty) > 0 && Number(buy.paid) > 0 && <p style={{ fontSize: 13, marginTop: 10 }}>= Rs {money(Number(buy.paid) / (Number(buy.qty) * buy.unit) * (buy.i.base === 'pcs' ? 1 : 1000))} per {showCost(1, buy.i.base).per}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setBuy(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="ks-buy-save">Save</button></div>
          </form>
        </Modal>
      )}
      {count && (
        <Modal title={`Count ${count.i.name}`} onClose={() => setCount(null)}>
          <form data-testid="ks-count-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await countIngredient({ product_id: count.i.product_id, counted: Number(count.qty), factor: count.unit, lowBig: count.low === '' ? undefined : Number(count.low) }); setBusy(false); if (r.success) { toast.success('Stock corrected'); setCount(null); load() } else toast.error(r.message) }}>
            <p style={{ fontSize: 13, color: '#4B5563' }}>The system says <b>{showQty(count.i.stock, count.i.base)}</b>. Enter what is really there.</p>
            <div className="mx-grid">
              <div><label htmlFor="kc-q">Really there</label><input id="kc-q" type="number" min="0" step="any" className="form-control" required autoFocus value={count.qty} onChange={e => setCount({ ...count, qty: e.target.value })} data-testid="ks-count-qty" /></div>
              <div><label htmlFor="kc-u">Unit</label><select id="kc-u" className="form-control" value={count.unit} onChange={e => setCount({ ...count, unit: Number(e.target.value) })}>{BUY_UNITS[count.i.base].map(u => <option key={u.u} value={u.f}>{u.u}</option>)}</select></div>
              <div><label htmlFor="kc-l">Warn below ({big(count.i.base).u})</label><input id="kc-l" type="number" min="0" step="any" className="form-control" value={count.low} onChange={e => setCount({ ...count, low: e.target.value })} /></div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setCount(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="ks-count-save">Save</button></div>
          </form>
        </Modal>
      )}
    </div>
  )
}
