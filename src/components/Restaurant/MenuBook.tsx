'use client'
// Menu (restaurant and bakery): add a dish with its price and what goes into it — on one form.
// Pizza → Beef 250 g + Tomato 100 g + Pizza base 1 pc. When the kitchen marks it Ready (restaurant) or a batch is
// baked (bakery), those ingredients come off Kitchen Stock automatically.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { MONEY_CSS } from '../Money/MoneyPages'
import { BASE_CHOICES, BUY_UNITS, showQty, type BaseUnit } from '@/lib/restaurant/kitchenUnits'
import { getMenuBook, saveDish, hideDish, type MenuBook as Book, type MenuDish } from './menuActions'
import { addIngredient } from './kitchenStockActions'
import PhotoCropInput from '../shared/PhotoCropInput'

const money = (n: number) => (Math.round(n * 100) / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 })
/** units for typing a recipe amount: small unit first (g / ml / pcs), then the big one */
const unitsFor = (b: BaseUnit) => [...BUY_UNITS[b]].sort((a, c) => a.f - c.f)

type Row = { ingredient_id: string; qty: string; f: number }
type Form = { id?: number; name: string; price: string; category_id: string; new_category: string; made_here: boolean; ready: boolean; buy: string; opening: string; rows: Row[]; photo?: string; preview: string | null }

const CSS = `
.mb-top{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap;margin-bottom:12px}
.mb-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px}
.mb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}
.mb-card{background:#fff;border:1px solid #E5E7EB;border-radius:16px;padding:14px 16px;display:flex;flex-direction:column;gap:6px;overflow:hidden}
.mb-pic{margin:-14px -16px 6px;height:150px;background:#F3F4F6 center/cover no-repeat;display:flex;align-items:center;justify-content:center;color:#9CA3AF;font-size:34px}
.mb-photo{display:flex;gap:12px;align-items:center}
.mb-photo .pv{width:96px;height:96px;border-radius:12px;background:#F3F4F6 center/cover no-repeat;flex:none;display:flex;align-items:center;justify-content:center;color:#9CA3AF;font-size:28px}
.mb-card .nm{font-weight:800;font-size:16px}
.mb-card .cat{font-size:11.5px;color:#6B7280;text-transform:uppercase;letter-spacing:.4px}
.mb-card .pr{font-size:20px;font-weight:800}
.mb-card .ing{font-size:13px;color:#374151;line-height:1.5}
.mb-card .warn{font-size:12.5px;color:#B45309;background:#FEF3C7;border-radius:8px;padding:4px 8px}
.mb-card .ft{display:flex;gap:6px;margin-top:auto;padding-top:6px;align-items:center}
.mb-card .pf{font-size:12.5px;color:#6B7280}
.mb-rows{border:1px solid #E5E7EB;border-radius:12px;overflow:hidden}
.mb-row{display:grid;grid-template-columns:minmax(0,1.8fr) 90px 92px 90px 32px;gap:6px;align-items:center;padding:8px;border-bottom:1px solid #F1F2F6}
.mb-row.h{background:#F9FAFB;font-size:11.5px;font-weight:700;color:#6B7280;text-transform:uppercase}
.mb-row select,.mb-row input{height:36px}
.mb-x{border:0;background:none;font-size:20px;color:#9CA3AF;cursor:pointer}
.mb-sum{display:flex;gap:16px;flex-wrap:wrap;background:#F9FAFB;border-radius:12px;padding:10px 12px;margin-top:10px;font-size:14px}
.mb-new{background:#F5F3FF;border:1px dashed #C4B5FD;border-radius:12px;padding:10px;margin-top:8px}
@media(max-width:640px){.mb-row{grid-template-columns:1fr 70px 80px 28px}.mb-row .c{display:none}}
`

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="mx-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div style={wide ? { maxWidth: 720, width: '96vw' } : undefined}><div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}><b style={{ fontSize: 18 }}>{title}</b><button type="button" onClick={onClose} aria-label="Close" style={{ marginLeft: 'auto', border: 'none', background: 'none', fontSize: 22, cursor: 'pointer' }}>×</button></div>{children}</div>
    </div>
  )
}

export default function MenuBook({ place = 'restaurant' }: { place?: 'restaurant' | 'bakery' }) {
  const bakery = place === 'bakery'
  const W = bakery
    ? { item: 'item', Item: 'Item', one: 'ONE piece', eg: 'e.g. Naan, Chicken Patty, Chocolate Cake (1 kg)', used: 'When you bake a batch (Today’s Baking), or sell an item made to order,' }
    : { item: 'dish', Item: 'Dish', one: 'ONE serving', eg: 'e.g. Chicken Pizza (large), Zinger Burger', used: 'When the kitchen marks it Ready,' }
  const [b, setB] = useState<Book | null>(null)
  const [cat, setCat] = useState<number | 0>(0)
  const [q, setQ] = useState('')
  const [f, setF] = useState<Form | null>(null)
  const [ni, setNi] = useState<{ name: string; base: BaseUnit; cost: string; row: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => { const r = await getMenuBook(); if (r.success) setB(r.data); else toast.error(r.message) }, [])
  useEffect(() => { load() }, [load])
  // from Stock → "+ Ready-made item": open the form ready for a drink / packed item
  useEffect(() => { if (b && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('new') === 'ready') { window.history.replaceState(null, '', window.location.pathname); setF(x => x || { ...blank(), ready: true, made_here: false }) } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b])

  const ing = useMemo(() => new Map((b?.ingredients || []).map(i => [i.id, i])), [b])
  const dishes = useMemo(() => (b?.dishes || []).filter(d => (!cat || d.category_id === cat) && (!q || d.name.toLowerCase().includes(q.toLowerCase()))), [b, cat, q])
  const usedCats = useMemo(() => (b?.categories || []).filter(c => (b?.dishes || []).some(d => d.category_id === c.id)), [b])

  const blank = (): Form => ({ name: '', price: '', category_id: cat ? String(cat) : '', new_category: '', made_here: bakery, ready: false, buy: '', opening: '', rows: [{ ingredient_id: '', qty: '', f: 1 }], preview: null })
  const open = (d?: MenuDish) => setF(d ? {
    id: d.id, name: d.name, price: String(d.price), category_id: String(d.category_id), new_category: '', made_here: d.made_here, ready: !d.lines.length && !d.made_here && (d.stock > 0 || d.buyCost > 0), buy: d.buyCost ? String(d.buyCost) : '', opening: '', preview: d.image,
    rows: d.lines.length ? d.lines.map(l => { const big = BUY_UNITS[l.base][0]; const useBig = l.base !== 'pcs' && l.qty >= big.f && l.qty % (big.f / 10) === 0; return { ingredient_id: String(l.ingredient_id), qty: String(useBig ? l.qty / big.f : l.qty), f: useBig ? big.f : 1 } }) : [{ ingredient_id: '', qty: '', f: 1 }],
  } : blank())

  const rowCost = (r: Row) => { const i = ing.get(Number(r.ingredient_id)); return i ? Number(r.qty || 0) * r.f * i.cost : 0 }
  const cost = f ? (f.ready ? Number(f.buy || 0) : f.rows.reduce((s, r) => s + rowCost(r), 0)) : 0
  // the name is already an item in Kitchen Stock (e.g. Pepsi bought earlier) → it will be sold from that stock
  const sameInStock = f && !f.id ? b?.ingredients.find(x => x.name.trim().toLowerCase() === f.name.trim().toLowerCase() && f.name.trim().length > 1) : undefined
  const price = Number(f?.price || 0)
  const setRow = (k: number, patch: Partial<Row>) => setF(x => x && { ...x, rows: x.rows.map((r, i) => i === k ? { ...r, ...patch } : r) })

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); if (!f) return
    const bad = !f.ready && f.rows.find(r => r.ingredient_id && !(Number(r.qty) > 0))
    if (bad) { toast.error('Enter how much of each ingredient goes in'); return }
    setBusy(true)
    const r = await saveDish({
      id: f.id, name: f.name, price: Number(f.price), category_id: f.category_id && f.category_id !== 'new' ? Number(f.category_id) : null, new_category: f.category_id === 'new' ? f.new_category : '',
      made_here: bakery ? f.made_here : undefined,
      photo: f.photo,
      ready: f.ready || undefined, buy_price: f.ready ? Number(f.buy || 0) : undefined, opening: f.ready ? Number(f.opening || 0) : undefined,
      lines: f.rows.filter(r => r.ingredient_id).map(r => ({ ingredient_id: Number(r.ingredient_id), qty: Number(r.qty) * r.f })),
    })
    setBusy(false)
    if (!r.success) { toast.error(r.message); return }
    toast.success(f.id ? 'Saved' : r.data.converted ? `${f.name} was already in stock — it is now on the menu and sold from that stock` : `${f.name} added to the menu`); setF(null); load()
  }

  const addNewIngredient = async () => {
    if (!ni) return
    setBusy(true)
    const r = await addIngredient({ name: ni.name, base: ni.base, costPerBig: Number(ni.cost || 0), opening: 0, lowBig: 0 })
    setBusy(false)
    if (!r.success) { toast.error(r.message); return }
    toast.success(`${ni.name} added to Kitchen Stock`)
    const fresh = await getMenuBook(); if (fresh.success) setB(fresh.data)
    setRow(ni.row, { ingredient_id: String(r.data), f: 1 }); setNi(null)
  }

  return (
    <div className="mx" data-testid="menu-book">
      <style>{MONEY_CSS + CSS}</style>
      <div className="mb-top">
        <div>
          <h2>Menu</h2>
          <p className="mx-sub" style={{ marginBottom: 0 }}>Every {W.item} with its price and what goes into it. {W.used} its ingredients come off <a href={bakery ? '/dashboard/bakery/ingredients' : '/dashboard/restaurant/ingredients'}>Stock</a> by themselves.</p>
        </div>
        <button className="mx-btn" style={{ marginLeft: 'auto' }} onClick={() => open()} data-testid="mb-new"><i className="fa fa-plus" /> New {W.item}</button>
      </div>

      {b && b.dishes.length > 0 && (
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <div className="mb-chips" style={{ marginBottom: 0 }}>
            <button className={`mx-chip ${cat === 0 ? 'on' : ''}`} onClick={() => setCat(0)}>All ({b.dishes.length})</button>
            {usedCats.map(c => <button key={c.id} className={`mx-chip ${cat === c.id ? 'on' : ''}`} onClick={() => setCat(c.id)}>{c.name}</button>)}
          </div>
          <input className="form-control" style={{ width: 200, height: 34, marginLeft: 'auto' }} placeholder="Search menu" value={q} onChange={e => setQ(e.target.value)} aria-label="Search menu" />
        </div>
      )}

      {!b ? <p>Loading…</p> : b.dishes.length === 0 ? (
        <div className="mx-panel" style={{ textAlign: 'center', padding: 30 }}>
          <p style={{ fontSize: 16, marginBottom: 6 }}><b>Your menu is empty.</b></p>
          <p style={{ color: '#6B7280', marginBottom: 14 }}>Add your first {W.item}: its name, price, and what goes into {W.one} — {bakery ? 'Naan = 120 g flour + 2 g salt' : 'Pizza = 250 g beef + 100 g tomato'}.</p>
          <button className="mx-btn" onClick={() => open()}><i className="fa fa-plus" /> Add the first {W.item}</button>
        </div>
      ) : (
        <div className="mb-grid" data-testid="mb-list">
          {dishes.map(d => (
            <div className="mb-card" key={d.id} data-testid={`mb-dish-${d.id}`}>
              <div className="mb-pic" style={d.image ? { backgroundImage: `url(${JSON.stringify(d.image)})` } : undefined} data-testid={`mb-pic-${d.id}`}>{!d.image && <i className={bakery ? 'fa fa-birthday-cake' : 'fa fa-cutlery'} />}</div>
              <div className="cat">{d.category}{bakery && <> · {d.made_here ? 'baked in batches' : 'made to order'}</>}</div>
              <div className="nm">{d.name}</div>
              <div className="pr">Rs {money(d.price)}</div>
              {d.lines.length ? (
                <div className="ing" data-testid={`mb-ing-${d.id}`}><b>Made from:</b> {d.lines.map(l => `${l.name} ${showQty(l.qty, l.base)}`).join(' · ')}</div>
              ) : d.stock > 0 || d.buyCost > 0 ? (
                <div className="ing" data-testid={`mb-ready-${d.id}`}><b>Ready-made:</b> sold from its own stock ({showQty(d.stock, 'pcs')} left){d.buyCost > 0 && <> · cost Rs {money(d.buyCost)}</>}</div>
              ) : <div className="warn" data-testid={`mb-noing-${d.id}`}>No ingredients yet — stock will not change when it is sold. <a href="#" onClick={e => { e.preventDefault(); open(d) }}>Add them</a></div>}
              {d.lines.length > 0 && <div className="pf">Cost Rs {money(d.cost)} · Profit <b style={{ color: d.price - d.cost >= 0 ? '#166534' : '#B91C1C' }}>Rs {money(d.price - d.cost)}</b> per {bakery ? 'piece' : 'serving'}</div>}
              <div className="ft">
                <button className="mx-btn sm" onClick={() => open(d)} data-testid={`mb-edit-${d.id}`}><i className="fa fa-pencil" /> Edit</button>
                <button className="mx-btn ghost sm" style={{ marginLeft: 'auto' }} onClick={async () => { if (!confirm(`Take ${d.name} off the menu? Old bills keep it.`)) return; const r = await hideDish(d.id); if (r.success) { toast.success('Removed from the menu'); load() } else toast.error(r.message) }} data-testid={`mb-hide-${d.id}`}>Remove</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {f && b && (
        <Modal title={f.id ? `Edit ${f.name}` : `New ${W.item}`} onClose={() => setF(null)} wide>
          <form onSubmit={save} data-testid="mb-form">
            <div className="mx-grid">
              <div style={{ gridColumn: 'span 2' }}><label htmlFor="mb-n">Name</label><input id="mb-n" className="form-control" required autoFocus placeholder={W.eg} value={f.name} onChange={e => setF({ ...f, name: e.target.value })} data-testid="mb-name" /></div>
              <div><label htmlFor="mb-p">Selling price (Rs)</label><input id="mb-p" type="number" min="0" step="any" className="form-control" required value={f.price} onChange={e => setF({ ...f, price: e.target.value })} data-testid="mb-price" /></div>
              <div>
                <label htmlFor="mb-c">Category</label>
                <select id="mb-c" className="form-control" value={f.category_id} onChange={e => setF({ ...f, category_id: e.target.value })} data-testid="mb-cat">
                  <option value="">Choose…</option>
                  {b.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  <option value="new">+ New category…</option>
                </select>
                {f.category_id === 'new' && <input className="form-control" style={{ marginTop: 6 }} placeholder={bakery ? 'e.g. Breads' : 'e.g. Pizza'} value={f.new_category} onChange={e => setF({ ...f, new_category: e.target.value })} data-testid="mb-newcat" />}
              </div>
            </div>
            <div className="mb-photo" style={{ marginTop: 12 }}>
              <div className="pv" style={f.preview ? { backgroundImage: `url(${JSON.stringify(f.preview)})` } : undefined} data-testid="mb-preview">{!f.preview && <i className="fa fa-camera" />}</div>
              <div>
                <label style={{ display: 'block' }}>Photo <span style={{ fontWeight: 400, color: '#6B7280' }}>(shown on the menu and the order screen)</span></label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <PhotoCropInput label={f.preview ? 'Change photo' : 'Add photo'} size={600} testId="mb-photo" onPick={(file, url) => { const r = new FileReader(); r.onload = () => setF(x => x && { ...x, photo: String(r.result), preview: url }); r.readAsDataURL(file) }} />
                  {f.preview && <button type="button" className="mx-btn ghost sm" onClick={() => setF({ ...f, photo: '', preview: null })} data-testid="mb-photo-remove">Remove photo</button>}
                </div>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <label>What is it?</label>
              <div className="mx-chips" style={{ marginTop: 0 }}>
                {bakery ? <>
                  <button type="button" className={`mx-chip ${!f.ready && f.made_here ? 'on' : ''}`} onClick={() => setF({ ...f, ready: false, made_here: true })} data-testid="mb-batch">Baked here in batches</button>
                  <button type="button" className={`mx-chip ${!f.ready && !f.made_here ? 'on' : ''}`} onClick={() => setF({ ...f, ready: false, made_here: false })} data-testid="mb-order">Made to order</button>
                </> : <button type="button" className={`mx-chip ${!f.ready ? 'on' : ''}`} onClick={() => setF({ ...f, ready: false })} data-testid="mb-cooked">Cooked in our kitchen (has ingredients)</button>}
                <button type="button" className={`mx-chip ${f.ready ? 'on' : ''}`} onClick={() => setF({ ...f, ready: true, made_here: false })} data-testid="mb-ready">Ready-made — bought and sold as it is (Pepsi, water, chips)</button>
              </div>
            </div>
            {sameInStock && (
              <div className="mx-panel" style={{ borderLeft: '4px solid #2563EB', margin: '10px 0 0', padding: '8px 12px', fontSize: 13 }} data-testid="mb-same">
                <b>“{sameInStock.name}” is already in your stock</b> ({showQty(sameInStock.stock, sameInStock.base)}). Saving puts that same item on the menu, so selling it takes it from that stock — no second item.
              </div>
            )}

            {f.ready ? (
              <div className="mx-grid" style={{ marginTop: 12 }} data-testid="mb-ready-fields">
                <div><label htmlFor="mb-buy">Buying price for 1 piece (Rs)</label><input id="mb-buy" type="number" min="0" step="any" className="form-control" placeholder={sameInStock && sameInStock.cost ? String(sameInStock.cost) : 'e.g. 80'} value={f.buy} onChange={e => setF({ ...f, buy: e.target.value })} data-testid="mb-buyprice" /></div>
                {!f.id && !sameInStock && <div><label htmlFor="mb-open">You have now (pieces)</label><input id="mb-open" type="number" min="0" step="1" className="form-control" placeholder="0" value={f.opening} onChange={e => setF({ ...f, opening: e.target.value })} data-testid="mb-opening" /></div>}
                <div style={{ gridColumn: '1/-1', fontSize: 12.5, color: '#6B7280' }}>When you buy more, press <b>Bought</b> on it in Stock &amp; Purchases → Ready-made items. Each one sold takes 1 off its stock.</div>
              </div>
            ) : <>
            <label style={{ marginTop: 14, display: 'block' }}>What goes into {W.one}?</label>
            <div className="mb-rows" data-testid="mb-rows">
              <div className="mb-row h"><span>Ingredient (from Kitchen Stock)</span><span>Amount</span><span>Unit</span><span className="c">Cost</span><span /></div>
              {f.rows.map((r, k) => {
                const i = ing.get(Number(r.ingredient_id))
                return (
                  <div className="mb-row" key={k}>
                    <select className="form-control" value={r.ingredient_id} onChange={e => { if (e.target.value === 'new') { setNi({ name: '', base: 'g', cost: '', row: k }); return } const ni2 = ing.get(Number(e.target.value)); setRow(k, { ingredient_id: e.target.value, f: ni2 ? unitsFor(ni2.base)[0].f : 1 }) }} data-testid={`mb-ing-sel-${k}`} aria-label="Ingredient">
                      <option value="">Choose ingredient…</option>
                      {b.ingredients.filter(x => x.id !== f.id && (String(x.id) === r.ingredient_id || !f.rows.some(o => o.ingredient_id === String(x.id)))).map(x => <option key={x.id} value={x.id}>{x.name}{b.trackStock ? (x.stock > 0 ? ` (${showQty(x.stock, x.base)} in stock)` : ' (finished)') : ''}</option>)}
                      <option value="new">+ New ingredient…</option>
                    </select>
                    <input type="number" min="0" step="any" className="form-control" placeholder="0" value={r.qty} onChange={e => setRow(k, { qty: e.target.value })} data-testid={`mb-qty-${k}`} aria-label="Amount" />
                    <select className="form-control" value={r.f} onChange={e => setRow(k, { f: Number(e.target.value) })} disabled={!i} data-testid={`mb-unit-${k}`} aria-label="Unit">
                      {(i ? unitsFor(i.base) : [{ u: '—', f: 1 }]).map(u => <option key={u.u} value={u.f}>{u.u}</option>)}
                    </select>
                    <span className="c" style={{ fontSize: 13 }}>{i ? `Rs ${money(rowCost(r))}` : ''}</span>
                    <button type="button" className="mb-x" aria-label="Remove ingredient" onClick={() => setF({ ...f, rows: f.rows.length > 1 ? f.rows.filter((_, x) => x !== k) : [{ ingredient_id: '', qty: '', f: 1 }] })}>×</button>
                  </div>
                )
              })}
              <div style={{ padding: 8 }}><button type="button" className="mx-btn ghost sm" onClick={() => setF({ ...f, rows: [...f.rows, { ingredient_id: '', qty: '', f: 1 }] })} data-testid="mb-addrow"><i className="fa fa-plus" /> Add another ingredient</button></div>
            </div>

            {ni && (
              <div className="mb-new" data-testid="mb-newing">
                <b>New ingredient</b> <span style={{ fontSize: 12, color: '#6B7280' }}>— it is added to Kitchen Stock with 0 in stock; press “Bought” there when you buy it.</span>
                <div className="mx-grid" style={{ marginTop: 8 }}>
                  <div><label htmlFor="mb-ni-n">Name</label><input id="mb-ni-n" className="form-control" value={ni.name} onChange={e => setNi({ ...ni, name: e.target.value })} placeholder="e.g. Beef" data-testid="mb-ni-name" /></div>
                  <div><label htmlFor="mb-ni-b">You buy it</label><select id="mb-ni-b" className="form-control" value={ni.base} onChange={e => setNi({ ...ni, base: e.target.value as BaseUnit })} data-testid="mb-ni-base">{BASE_CHOICES.map(c => <option key={c.base} value={c.base}>{c.label}</option>)}</select></div>
                  <div><label htmlFor="mb-ni-c">Price for 1 {BUY_UNITS[ni.base][0].u} (Rs)</label><input id="mb-ni-c" type="number" min="0" step="any" className="form-control" value={ni.cost} onChange={e => setNi({ ...ni, cost: e.target.value })} data-testid="mb-ni-cost" /></div>
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><button type="button" className="mx-btn ghost sm" onClick={() => setNi(null)}>Cancel</button><button type="button" className="mx-btn sm" disabled={busy || ni.name.trim().length < 2} onClick={addNewIngredient} data-testid="mb-ni-save">Add ingredient</button></div>
              </div>
            )}
            </>}

            <div className="mb-sum" data-testid="mb-sum">
              <span>Cost <b>Rs {money(cost)}</b></span>
              <span>Price <b>Rs {money(price)}</b></span>
              <span>Profit <b style={{ color: price - cost >= 0 ? '#166534' : '#B91C1C' }}>Rs {money(price - cost)}</b>{price > 0 && ` (${Math.round(((price - cost) / price) * 100)}%)`}</span>
            </div>
            <p style={{ fontSize: 12.5, color: '#6B7280', marginTop: 8 }}>
              {f.ready ? 'Sold from its own stock.' : bakery
                ? f.made_here ? 'Each batch you bake takes these amounts × the number baked, and adds the pieces to the shelf.' : 'Each one sold takes these amounts out of Kitchen Stock.'
                : 'Each one the kitchen marks Ready takes these amounts out of Kitchen Stock (2 ordered → twice the amounts).'}
              {!b.trackStock && ' Stock counting is off in Kitchen Stock, so only the cost is used.'}
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
              <button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setF(null)}>Cancel</button>
              <button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="mb-save">{busy ? 'Saving…' : f.id ? 'Save changes' : `Add to menu`}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
