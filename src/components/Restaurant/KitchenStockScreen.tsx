'use client'
// Kitchen Stock: every ingredient on one screen. "Bought" (5 kg for Rs 600), "Count" (there is really 3.5 kg),
// "+ Ingredient" in one line. Stock is kept in grams / ml / pieces so recipes are exact; shown in kg / litre / dozen.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { MONEY_CSS } from '../Money/MoneyPages'
import { KitchenStockCard } from '../Bakery/BakeryPages'
import { BASE_CHOICES, BUY_UNITS, showCost, showQty, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { getKitchenStock, addIngredient, buyIngredient, countIngredient, getPurchases, getSupplierNames, type Ingredient, type KitchenStock as KS, type PurchaseRow } from './kitchenStockActions'

const money = (n: number) => n.toLocaleString('en-PK', { maximumFractionDigits: 2 })
const CSS = `
.ks-top{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.ks-how{background:#fff;border:1px solid #E5E7EB;border-radius:14px;padding:10px 14px;margin-bottom:14px;font-size:13px;color:#374151;display:flex;gap:18px;flex-wrap:wrap;align-items:center}
.ks-how span{display:inline-flex;align-items:center;gap:6px}
.ks-how .n{display:inline-flex;width:20px;height:20px;border-radius:50%;align-items:center;justify-content:center;background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));color:#fff;font-weight:800;font-size:11px}
.ks-how .arrow{color:#9CA3AF}
.ks-tbl{width:100%;border-collapse:collapse;background:#fff}
.mx .ks-tbl tr,.mx .ks-tbl tbody tr,.mx .ks-tbl tbody tr:nth-child(odd),.mx .ks-tbl tbody tr:nth-child(even){background:#fff!important}
.mx .ks-tbl th,.mx .ks-tbl td{text-align:left;background:transparent!important}
.mx .ks-tbl tbody tr:hover{background:#FAFAFB!important}
.ks-tbl th{font-size:11.5px;text-transform:uppercase;letter-spacing:.4px;color:#6B7280;font-weight:700;text-align:left;padding:0 8px 8px;border-bottom:1px solid #E5E7EB}
.ks-tbl td{padding:12px 8px;border-bottom:1px solid #F1F2F6;vertical-align:middle}
.mx .ks-tbl .num{text-align:right;white-space:nowrap}
.ks-name{font-weight:800;font-size:15px}
.ks-sub{font-size:12px;color:#6B7280;margin-top:2px}
.ks-stock{font-size:17px;font-weight:800}
.ks-st{display:inline-block;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:800;margin-top:3px}
.ks-st.ok{background:#DCFCE7;color:#166534}.ks-st.low{background:#FEF3C7;color:#92400E}.ks-st.out{background:#FEE2E2;color:#991B1B}
.ks-act{display:flex;gap:6px;justify-content:flex-end}
@media(max-width:760px){
  .ks-tbl thead{display:none}
  .ks-tbl tr{display:grid;grid-template-columns:1fr 1fr;border-bottom:1px solid #E5E7EB;padding:8px 0}
  .ks-tbl td{border:0;padding:4px 6px}
  .ks-tbl td.c-name,.ks-tbl td.c-act{grid-column:1/-1}
  .ks-tbl td[data-l]::before{content:attr(data-l);display:block;font-size:11px;color:#6B7280;text-transform:uppercase}
  .ks-tbl .num{text-align:left}.ks-act{justify-content:flex-start}
}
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
  const [add, setAdd] = useState<{ name: string; base: BaseUnit; cost: string; opening: string; low: string; unit: number } | null>(null)
  const [buy, setBuy] = useState<{ i: Ingredient; qty: string; unit: number; paid: string; method: string; supplier: string } | null>(null)
  const [tab, setTab] = useState<'ingredient' | 'ready' | 'purchases'>('ingredient')
  const pkToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())
  const [range, setRange] = useState({ from: pkToday.slice(0, 8) + '01', to: pkToday })
  const [pur, setPur] = useState<{ rows: PurchaseRow[]; total: number } | null>(null)
  const [suppliers, setSuppliers] = useState<string[]>([])
  const [count, setCount] = useState<{ i: Ingredient; qty: string; unit: number; low: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => { const r = await getKitchenStock(); if (r.success) setD(r.data); else toast.error(r.message) }, [])
  useEffect(() => { load(); getSupplierNames().then(r => { if (r.success) setSuppliers(r.data) }) }, [load])
  const loadPur = useCallback(async () => { const r = await getPurchases(range.from, range.to); if (r.success) setPur(r.data); else toast.error(r.message) }, [range])
  useEffect(() => { if (tab === 'purchases') loadPur() }, [tab, loadPur])
  const items = useMemo(() => (d?.items || []).filter(i => i.kind === (tab === 'ready' ? 'ready' : 'ingredient')).filter(i => !q || i.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => ({ out: 0, low: 1, ok: 2 }[a.status] - { out: 0, low: 1, ok: 2 }[b.status]) || a.name.localeCompare(b.name)), [d, q, tab])
  const recipesHref = place === 'bakery' ? '/dashboard/bakery/menu' : '/dashboard/restaurant/menu'
  const purchasesHref = place === 'bakery' ? '/dashboard/bakery/purchases' : '/dashboard/restaurant/purchases'
  const big = (b: BaseUnit) => BUY_UNITS[b][0]

  const newIng = () => setAdd({ name: '', base: 'g', cost: '', opening: '', low: '', unit: 1000 })
  const stLabel = (st: Ingredient['status']) => (st === 'ok' ? 'Enough' : st === 'low' ? 'Running low' : 'Finished')

  return (
    <div className="mx" data-testid="kitchen-stock">
      <style>{MONEY_CSS + CSS}</style>
      <div className="ks-top">
        <div>
          <h2>Stock &amp; Purchases</h2>
          <p className="mx-sub" style={{ marginBottom: 0 }}>Everything you buy: ingredients you cook with (beef, flour, oil) and ready-made items you sell as they are (Pepsi, water). What goes into each dish is set in the <a href={recipesHref}>Menu</a>.</p>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <a className="mx-btn ghost" href={`${purchasesHref}?new=`} data-testid="ks-new-purchase"><i className="fa fa-file-text-o" /> New purchase invoice</a>
          <a className="mx-btn ghost" href={`${recipesHref}?new=ready`} data-testid="ks-add-ready"><i className="fa fa-plus" /> Ready-made item</a>
          <button className="mx-btn" onClick={newIng} data-testid="ks-add"><i className="fa fa-plus" /> New ingredient</button>
        </div>
      </div>

      <div className="ks-how" data-testid="ks-how">
        <b>How it works:</b>
        <span><span className="n">1</span> Add each ingredient once</span><span className="arrow">→</span>
        <span><span className="n">2</span> <a href={recipesHref}>In the Menu</a>, say what goes into each dish (pizza = 250 g beef + 100 g tomato)</span><span className="arrow">→</span>
        <span><span className="n">3</span> Enter each supplier bill in <a href={purchasesHref}>Purchases</a> (or press <b>Bought</b>)</span><span className="arrow">→</span>
        <span><span className="n">4</span> {place === 'bakery' ? 'Each batch you bake' : 'Each dish the kitchen marks Ready'} takes its ingredients out by itself</span>
      </div>

      {d && !d.trackStock && <div className="mx-panel" style={{ borderLeft: '4px solid #F59E0B' }} data-testid="ks-simple-note"><b>Stock counting is off.</b> Ingredients you buy count as cost straight away; their stock is not kept. Turn on <b>Count my ingredient stock</b> at the bottom to see stock go down when you cook.</div>}

      <div className="mx-cards">
        <div className="mx-card hl"><div className="k">Worth in stock</div><div className="v">Rs {money(d?.totals.value || 0)}</div></div>
        <div className="mx-card"><div className="k">Running low</div><div className="v" style={{ color: (d?.totals.low || 0) ? '#B45309' : undefined }}>{d?.totals.low ?? 0}</div></div>
        <div className="mx-card"><div className="k">Finished</div><div className="v" style={{ color: (d?.totals.out || 0) ? '#B91C1C' : undefined }}>{d?.totals.out ?? 0}</div></div>
        <div className="mx-card"><div className="k">Bought today</div><div className="v">Rs {money(d?.totals.boughtToday || 0)}</div></div>
      </div>

      <div className="mx-chips" style={{ marginBottom: 10 }} role="tablist">
        <button className={`mx-chip ${tab === 'ingredient' ? 'on' : ''}`} onClick={() => setTab('ingredient')} data-testid="ks-tab-ing">Ingredients ({(d?.items || []).filter(i => i.kind === 'ingredient').length})</button>
        <button className={`mx-chip ${tab === 'ready' ? 'on' : ''}`} onClick={() => setTab('ready')} data-testid="ks-tab-ready">Ready-made items ({(d?.items || []).filter(i => i.kind === 'ready').length})</button>
        <a className="mx-chip" href={purchasesHref} data-testid="ks-tab-pur" style={{ textDecoration: 'none' }}><i className="fa fa-file-text-o" /> Purchases &amp; Suppliers →</a>
      </div>
      {tab === 'purchases' ? (
        <div className="mx-panel" data-testid="ks-purchases">
          <h3>Purchases <span className="r" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="date" className="form-control" style={{ height: 32, width: 150 }} value={range.from} onChange={e => setRange({ ...range, from: e.target.value })} aria-label="From" />
            <span>to</span>
            <input type="date" className="form-control" style={{ height: 32, width: 150 }} value={range.to} onChange={e => setRange({ ...range, to: e.target.value })} aria-label="To" />
          </span></h3>
          {!pur ? <p>Loading…</p> : pur.rows.length === 0 ? <p style={{ color: '#6B7280', padding: 16, textAlign: 'center' }}>No purchases in these dates. Press <b>Bought</b> on an ingredient or ready-made item when you buy it.</p> : (
            <table className="ks-tbl" data-testid="ks-pur-table">
              <thead><tr><th>Date</th><th>Bought from</th><th>Items</th><th>Paid by</th><th className="num">Amount</th></tr></thead>
              <tbody>
                {pur.rows.map(r => (
                  <tr key={r.id}>
                    <td data-l="Date" style={{ whiteSpace: 'nowrap' }}>{new Date(r.date).toLocaleDateString('en-PK', { day: 'numeric', month: 'short' })}<div className="ks-sub">{r.number}</div></td>
                    <td data-l="Bought from">{r.supplier}</td>
                    <td data-l="Items">{r.items}</td>
                    <td data-l="Paid by" style={{ textTransform: 'capitalize' }}>{r.method === 'wallet' ? 'JazzCash / Easypaisa' : r.method}</td>
                    <td data-l="Amount" className="num"><b>Rs {money(r.total)}</b></td>
                  </tr>
                ))}
                <tr><td colSpan={4} style={{ fontWeight: 800 }}>Total bought</td><td className="num" style={{ fontWeight: 800 }} data-testid="ks-pur-total">Rs {money(pur.total)}</td></tr>
              </tbody>
            </table>
          )}
        </div>
      ) : (
      <div className="mx-panel">
        <h3>{tab === 'ready' ? 'Ready-made items' : 'Your ingredients'} <span className="r"><input className="form-control" style={{ width: 200, height: 32 }} placeholder="Search" value={q} onChange={e => setQ(e.target.value)} aria-label="Search ingredients" /></span></h3>
        {d && items.length === 0 && !q ? (
          tab === 'ready' ? (
            <div style={{ textAlign: 'center', padding: 28, color: '#6B7280' }}>
              <p style={{ fontSize: 15, marginBottom: 10 }}>No ready-made items yet. Drinks, water, chips… anything you buy and sell as it is.</p>
              <a className="mx-btn" href={`${recipesHref}?new=ready`}><i className="fa fa-plus" /> Add a ready-made item</a>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: 28, color: '#6B7280' }}>
              <p style={{ fontSize: 15, marginBottom: 10 }}>No ingredients yet. Start with the things you buy most — potato, chicken, oil, buns.</p>
              <button className="mx-btn" onClick={newIng}><i className="fa fa-plus" /> Add the first ingredient</button>
            </div>
          )
        ) : (
          <table className="ks-tbl" data-testid={tab === 'ready' ? 'ks-ready-table' : 'ks-table'}>
            <thead>{tab === 'ready'
              ? <tr><th>Item</th><th>In stock</th><th className="num">Buying price</th><th className="num">Selling price</th><th className="num">Worth</th><th /></tr>
              : <tr><th>Ingredient</th><th>In stock</th><th>Used today</th><th className="num">Buying price</th><th className="num">Worth</th><th /></tr>}</thead>
            <tbody>
              {items.map(i => { const c = showCost(i.cost, i.base); const ready = i.kind === 'ready'; const tracked = ready || d?.trackStock; return (
                <tr key={i.product_id} data-testid={`ks-row-${i.product_id}`}>
                  <td className="c-name">
                    <div className="ks-name">{i.name}</div>
                    {ready
                      ? <div className="ks-sub">{i.cost > 0 && i.price > 0 ? <>Profit Rs {money(i.price - i.cost)} on each</> : 'Set the buying price by pressing Bought'}</div>
                      : <div className="ks-sub">{i.dishNames.length ? <>Used in: {i.dishNames.slice(0, 4).join(', ')}{i.dishNames.length > 4 ? ` +${i.dishNames.length - 4} more` : ''}</> : <a href={recipesHref}>Not used in any dish yet — add it in the Menu</a>}</div>}
                  </td>
                  <td data-l="In stock">
                    <div className="ks-stock" data-testid={`ks-stock-${i.product_id}`}>{tracked ? showQty(i.stock, i.base) : '—'}</div>
                    {tracked && <span className={`ks-st ${i.status}`}>{stLabel(i.status)}</span>}
                    {tracked && i.low > 0 && <div className="ks-sub">warn below {showQty(i.low, i.base)}</div>}
                  </td>
                  {!ready && <td data-l="Used today" data-testid={`ks-used-${i.product_id}`}>{i.usedToday ? showQty(i.usedToday, i.base) : '—'}</td>}
                  <td data-l="Buying price" className="num">{i.cost > 0 ? `Rs ${money(c.amount)} / ${c.per}` : <span className="ks-sub">not set</span>}</td>
                  {ready && <td data-l="Selling price" className="num">Rs {money(i.price)}</td>}
                  <td data-l="Worth" className="num">{tracked ? `Rs ${money(i.value)}` : '—'}</td>
                  <td className="c-act"><div className="ks-act">
                    <a className="mx-btn sm" href={`${purchasesHref}?new=${i.product_id}`} data-testid={`ks-buy-${i.product_id}`} title="Enter the supplier bill for this item"><i className="fa fa-shopping-basket" /> Bought</a>
                    {tracked && <button className="mx-btn ghost sm" onClick={() => setCount({ i, qty: '', unit: big(i.base).f, low: i.low ? String(i.low / big(i.base).f) : '' })} data-testid={`ks-count-${i.product_id}`} title="Count what is really there and correct the stock">Count</button>}
                  </div></td>
                </tr>) })}
            </tbody>
          </table>
        )}
      </div>
      )}
      <KitchenStockCard place={place} />

      {add && (
        <Modal title="New ingredient" onClose={() => setAdd(null)}>
          <form data-testid="ks-add-form" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true)
            const per = add.unit / big(add.base).f // amounts typed in the chosen unit → the big unit (kg / litre / pcs)
            const r = await addIngredient({ name: add.name, base: add.base, costPerBig: Number(add.cost || 0), opening: Number(add.opening || 0) * per, lowBig: Number(add.low || 0) * per })
            setBusy(false); if (r.success) { toast.success('Ingredient added'); setAdd(null); load() } else toast.error(r.message)
          }}>
            <label htmlFor="ks-n">Name</label><input id="ks-n" className="form-control" required autoFocus placeholder="e.g. Potato, Beef, Flour" value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} data-testid="ks-name" />
            <label style={{ marginTop: 12 }}>You buy it…</label>
            <div className="mx-chips" style={{ marginTop: 0 }}>{BASE_CHOICES.map(b => <button type="button" key={b.base} className={`mx-chip ${add.base === b.base ? 'on' : ''}`} onClick={() => setAdd({ ...add, base: b.base, unit: big(b.base).f })} data-testid={`ks-base-${b.base}`}>{b.label}</button>)}</div>
            <div className="mx-grid" style={{ marginTop: 12 }}>
              <div><label htmlFor="ks-c">Price for 1 {big(add.base).u} (Rs)</label><input id="ks-c" type="number" min="0" step="any" className="form-control" placeholder={add.base === 'pcs' ? '25' : '120'} value={add.cost} onChange={e => setAdd({ ...add, cost: e.target.value })} data-testid="ks-cost" /></div>
              <div><label htmlFor="ks-u">Count it in</label><select id="ks-u" className="form-control" value={add.unit} onChange={e => setAdd({ ...add, unit: Number(e.target.value) })} data-testid="ks-unit">{BUY_UNITS[add.base].map(u => <option key={u.u} value={u.f}>{u.u}</option>)}</select></div>
              <div><label htmlFor="ks-o">You have now ({BUY_UNITS[add.base].find(u => u.f === add.unit)?.u})</label><input id="ks-o" type="number" min="0" step="any" className="form-control" placeholder="0" value={add.opening} onChange={e => setAdd({ ...add, opening: e.target.value })} data-testid="ks-opening" /></div>
              <div><label htmlFor="ks-l">Warn me below ({BUY_UNITS[add.base].find(u => u.f === add.unit)?.u})</label><input id="ks-l" type="number" min="0" step="any" className="form-control" placeholder="optional" value={add.low} onChange={e => setAdd({ ...add, low: e.target.value })} /></div>
            </div>
            {Number(add.cost) > 0 && Number(add.opening) > 0 && <p style={{ fontSize: 13, marginTop: 10, color: '#374151' }} data-testid="ks-add-sum">{add.opening} {BUY_UNITS[add.base].find(u => u.f === add.unit)?.u} worth <b>Rs {money(Number(add.opening) * add.unit / big(add.base).f * Number(add.cost))}</b></p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setAdd(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="ks-add-save">Add ingredient</button></div>
          </form>
        </Modal>
      )}
      {buy && (
        <Modal title={`Bought ${buy.i.name}`} onClose={() => setBuy(null)}>
          <form data-testid="ks-buy-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await buyIngredient({ product_id: buy.i.product_id, qty: Number(buy.qty), factor: buy.unit, paid: Number(buy.paid || 0), method: buy.method, supplier: buy.supplier }); setBusy(false); if (r.success) { toast.success(`Purchase saved (${r.data.number}) — stock and buying price updated`); setBuy(null); load(); getSupplierNames().then(x => { if (x.success) setSuppliers(x.data) }); if (tab === 'purchases') loadPur() } else toast.error(r.message) }}>
            <div className="mx-grid">
              <div><label htmlFor="kb-q">How much did you buy?</label><input id="kb-q" type="number" min="0" step="any" className="form-control" required autoFocus value={buy.qty} onChange={e => setBuy({ ...buy, qty: e.target.value })} data-testid="ks-buy-qty" /></div>
              <div><label htmlFor="kb-u">Unit</label><select id="kb-u" className="form-control" value={buy.unit} onChange={e => setBuy({ ...buy, unit: Number(e.target.value) })} data-testid="ks-buy-unit">{BUY_UNITS[buy.i.base].map(u => <option key={u.u} value={u.f}>{u.u}</option>)}</select></div>
              <div><label htmlFor="kb-p">Total you paid (Rs)</label><input id="kb-p" type="number" min="0" step="any" className="form-control" value={buy.paid} onChange={e => setBuy({ ...buy, paid: e.target.value })} data-testid="ks-buy-paid" /></div>
              <div><label htmlFor="kb-m">Paid by</label><select id="kb-m" className="form-control" value={buy.method} onChange={e => setBuy({ ...buy, method: e.target.value })}><option value="cash">Cash</option><option value="wallet">JazzCash / Easypaisa</option><option value="bank">Bank</option><option value="card">Card</option><option value="credit">On credit (pay later)</option></select></div>
              <div style={{ gridColumn: '1/-1' }}><label htmlFor="kb-s">Bought from <span style={{ fontWeight: 400, color: '#6B7280' }}>(optional — leave empty for market / cash)</span></label><input id="kb-s" className="form-control" list="ks-suppliers" placeholder="e.g. Ali Meat Shop" value={buy.supplier} onChange={e => setBuy({ ...buy, supplier: e.target.value })} data-testid="ks-buy-supplier" /><datalist id="ks-suppliers">{suppliers.map(n => <option key={n} value={n} />)}</datalist></div>
            </div>
            {Number(buy.qty) > 0 && Number(buy.paid) > 0 && <p style={{ fontSize: 13, marginTop: 10 }}>= Rs {money(Number(buy.paid) / (Number(buy.qty) * buy.unit) * (buy.i.base === 'pcs' ? 1 : 1000))} per {showCost(1, buy.i.base).per}</p>}
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setBuy(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="ks-buy-save">Save</button></div>
          </form>
        </Modal>
      )}
      {count && (
        <Modal title={`Count ${count.i.name}`} onClose={() => setCount(null)}>
          <form data-testid="ks-count-form" onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await countIngredient({ product_id: count.i.product_id, counted: Number(count.qty), factor: count.unit, lowBig: count.low === '' ? undefined : Number(count.low) }); setBusy(false); if (r.success) { toast.success('Stock corrected'); setCount(null); load() } else toast.error(r.message) }}>
            <p style={{ fontSize: 13, color: '#4B5563' }}>Weigh or count it. The app thinks you have <b>{showQty(count.i.stock, count.i.base)}</b> — enter what is really there and the stock is corrected.</p>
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
