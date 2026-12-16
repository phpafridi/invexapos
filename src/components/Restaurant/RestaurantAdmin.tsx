'use client'
// Tables setup, recipes & food cost (expenses and profit & loss are in src/components/Money).
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useDeleteConfirm } from '../shared/useDeleteConfirm'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import SearchableSelect from '../shared/SearchableSelect'
import { getKitchenTimes, saveKitchenTimes } from './kitchenActions'
import {
  getRestSettings, saveRestSettings, getFloor, saveArea, deleteArea, addTables, updateTable, removeTable,
  getRecipes, saveRecipe,
  type Floor, type RecipeRow,
} from './actions'

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const pk = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d)
const TYPE: Record<string, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery', counter: 'Counter sales' }
function useCurrency() { const [c, setC] = useState('Rs'); useEffect(() => { fetchCurrency().then(d => { if (d?.currency) setC(d.currency) }) }, []); return c }

function Box({ title, children, tools }: { title: React.ReactNode; children: React.ReactNode; tools?: React.ReactNode }) {
  return (
    <div className="box box-primary">
      <div className="box-header with-border" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><h3 className="box-title" style={{ color: '#111827', fontWeight: 700 }}>{title}</h3><span style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>{tools}</span></div>
      <div className="box-body">{children}</div>
    </div>
  )
}

/* ═══════════════════════ Tables setup ═══════════════════════ */
function RestSettingsBox() {
  const [s, setS] = useState<{ service_pct: number; service_takeaway: boolean; delivery_charge: number } | null>(null)
  useEffect(() => { getRestSettings().then(r => { if (r.success) setS(r.data) }) }, [])
  if (!s) return null
  return (
    <Box title="Charges">
      <div className="row">
        <div className="col-sm-3"><label>Service charge %</label><input type="number" className="form-control" value={s.service_pct} onChange={e => setS({ ...s, service_pct: Number(e.target.value) })} data-testid="service-pct" /></div>
        <div className="col-sm-3"><label>&nbsp;</label><div className="checkbox"><label><input type="checkbox" checked={s.service_takeaway} onChange={e => setS({ ...s, service_takeaway: e.target.checked })} /> Also on takeaway &amp; delivery</label></div></div>
        <div className="col-sm-3"><label>Default delivery charge</label><input type="number" className="form-control" value={s.delivery_charge} onChange={e => setS({ ...s, delivery_charge: Number(e.target.value) })} /></div>
        <div className="col-sm-3"><label>&nbsp;</label><button className="btn btn-primary btn-block" data-testid="save-charges" onClick={async () => { const r = await saveRestSettings(s); r.success ? toast.success('Saved — applies to new orders') : toast.error(r.message) }}>Save</button></div>
      </div>
      <p className="help-block">Service charge is added to dine-in bills (the cashier can remove it for a customer at payment).</p>
    </Box>
  )
}

function KitchenTimesBox() {
  const [t, setT] = useState<{ warn: number; late: number; deliveryLate: number } | null>(null)
  useEffect(() => { getKitchenTimes().then(r => { if (r.success) setT(r.data) }) }, [])
  if (!t) return null
  return (
    <Box title="Kitchen screen &amp; delivery timing">
      <div className="row">
        <div className="col-sm-3"><label>Ticket turns amber after (min)</label><input type="number" className="form-control" value={t.warn} onChange={e => setT({ ...t, warn: Number(e.target.value) })} data-testid="kds-warn" /></div>
        <div className="col-sm-3"><label>Ticket is late (red) after (min)</label><input type="number" className="form-control" value={t.late} onChange={e => setT({ ...t, late: Number(e.target.value) })} data-testid="kds-late" /></div>
        <div className="col-sm-3"><label>Delivery is late after (min)</label><input type="number" className="form-control" value={t.deliveryLate} onChange={e => setT({ ...t, deliveryLate: Number(e.target.value) })} /></div>
        <div className="col-sm-3"><label>&nbsp;</label><button className="btn btn-primary btn-block" data-testid="save-times" onClick={async () => { const r = await saveKitchenTimes(t); r.success ? toast.success('Saved') : toast.error(r.message) }}>Save</button></div>
      </div>
    </Box>
  )
}

export function TablesSetup() {
  const [floor, setFloor] = useState<Floor | null>(null)
  const [areaName, setAreaName] = useState('')
  const [f, setF] = useState({ area_id: '' as string, prefix: 'T', from: 1, count: 10, seats: 4 })
  const load = useCallback(async () => { const r = await getFloor(); if (r.success) setFloor(r.data); else toast.error(r.message) }, [])
  useEffect(() => { load() }, [load])
  const go = async (p: Promise<any>, msg?: string) => { const r = await p; if (r.success) { if (msg) toast.success(msg); load() } else toast.error(r.message); return !!r.success }
  const del = useDeleteConfirm()
  if (!floor) return <p>Loading…</p>
  return (
    <>
      {del.dialog}
      <RestSettingsBox />
      <KitchenTimesBox />
      <Box title="Areas (Hall, Family, Roof…)">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
          {floor.areas.map(a => <span key={a.area_id} className="label label-primary" style={{ fontSize: 13, padding: '6px 10px' }}>{a.name} <a style={{ color: '#fff', marginLeft: 6, cursor: 'pointer' }} data-testid="area-del" onClick={() => del.ask({ title: `Delete area ${a.name}`, description: 'Its tables stay (without an area).', run: (why) => go(deleteArea(a.area_id, why), 'Area deleted') })}>×</a></span>)}
          {floor.areas.length === 0 && <span className="text-muted">No areas — optional.</span>}
        </div>
        <div className="input-group" style={{ maxWidth: 360 }}>
          <input className="form-control" placeholder="New area name" value={areaName} onChange={e => setAreaName(e.target.value)} data-testid="area-name" />
          <span className="input-group-btn"><button className="btn btn-primary" data-testid="add-area" onClick={() => go(saveArea(null, areaName), 'Area added').then(() => setAreaName(''))}>Add</button></span>
        </div>
      </Box>
      <Box title="Add tables">
        <div className="row">
          <div className="col-sm-3"><label>Area</label><select className="form-control" value={f.area_id} onChange={e => setF({ ...f, area_id: e.target.value })}><option value="">— none —</option>{floor.areas.map(a => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}</select></div>
          <div className="col-sm-2"><label>Name prefix</label><input className="form-control" value={f.prefix} onChange={e => setF({ ...f, prefix: e.target.value })} data-testid="tbl-prefix" /></div>
          <div className="col-sm-2"><label>Start number</label><input type="number" className="form-control" value={f.from} onChange={e => setF({ ...f, from: Number(e.target.value) })} /></div>
          <div className="col-sm-2"><label>How many</label><input type="number" className="form-control" value={f.count} onChange={e => setF({ ...f, count: Number(e.target.value) })} data-testid="tbl-count" /></div>
          <div className="col-sm-1"><label>Seats</label><input type="number" className="form-control" value={f.seats} onChange={e => setF({ ...f, seats: Number(e.target.value) })} /></div>
          <div className="col-sm-2"><label>&nbsp;</label><button className="btn btn-primary btn-block" data-testid="add-tables" onClick={() => go(addTables({ area_id: f.area_id ? Number(f.area_id) : null, prefix: f.prefix, from: f.from, count: f.count, seats: f.seats }), 'Tables added')}>Add tables</button></div>
        </div>
        <p className="help-block">Example: prefix “T”, start 1, 10 tables → T1 … T10.</p>
      </Box>
      <Box title={`Tables (${floor.tables.length})`}>
        <table className="table table-condensed">
          <thead><tr><th>Name</th><th>Area</th><th>Seats</th><th>Status</th><th></th></tr></thead>
          <tbody>{floor.tables.map(t => (
            <tr key={t.table_id}>
              <td><input className="form-control input-sm" defaultValue={t.name} onBlur={e => e.target.value !== t.name && go(updateTable(t.table_id, { name: e.target.value }))} style={{ maxWidth: 120 }} /></td>
              <td><select className="form-control input-sm" value={t.area_id ?? ''} onChange={e => go(updateTable(t.table_id, { area_id: e.target.value ? Number(e.target.value) : null }))}><option value="">—</option>{floor.areas.map(a => <option key={a.area_id} value={a.area_id}>{a.name}</option>)}</select></td>
              <td><input type="number" className="form-control input-sm" defaultValue={t.seats} onBlur={e => Number(e.target.value) !== t.seats && go(updateTable(t.table_id, { seats: Number(e.target.value) }))} style={{ maxWidth: 80 }} /></td>
              <td>{t.ticket ? <span className="label label-warning">In use</span> : <span className="label label-success">Free</span>}</td>
              <td><button className="btn btn-xs btn-danger" onClick={() => del.ask({ title: `Remove table ${t.name}`, description: 'The table is hidden from the floor; its past orders stay.', confirmLabel: 'Remove', askReason: false, run: () => go(removeTable(t.table_id), 'Removed') })}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table>
      </Box>
    </>
  )
}

/* ═══════════════════════ Recipes & food cost ═══════════════════════ */
export function Recipes({ bakery = false }: { bakery?: boolean } = {}) {
  const W = bakery ? { dish: 'Item', dishes: 'item', pick: 'an item', serving: 'one piece (or 1 kg)', sold: 'baked', title: 'Cost by item', cost: 'Cost' } : { dish: 'Dish', dishes: 'dish', serving: 'ONE serving', sold: 'sent to the kitchen', title: 'Food cost by dish', cost: 'Food cost', pick: 'a dish' }
  const [data, setData] = useState<{ dishes: RecipeRow[]; products: { id: number; name: string; unit: string; price: number; cost: number; category: string | null }[] } | null>(null)
  const [dish, setDish] = useState<string>('')
  const [lines, setLines] = useState<{ ingredient_id: number; qty: number }[]>([])
  const [ing, setIng] = useState(''); const [qty, setQty] = useState('')
  const currency = useCurrency()
  const load = useCallback(async () => { const r = await getRecipes(); if (r.success) setData(r.data); else toast.error(r.message) }, [])
  useEffect(() => { load() }, [load])
  const pm = useMemo(() => new Map((data?.products || []).map(p => [p.id, p])), [data])
  const edit = (id: number) => { setDish(String(id)); setLines((data?.dishes.find(d => d.dish_id === id)?.lines || []).map(l => ({ ingredient_id: l.ingredient_id, qty: l.qty }))); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  if (!data) return <p>Loading…</p>
  const d = pm.get(Number(dish))
  const cost = lines.reduce((s, l) => s + l.qty * (pm.get(l.ingredient_id)?.cost || 0), 0)
  const opts = data.products.map(p => ({ value: String(p.id), label: `${p.name} (${p.unit})` }))
  return (
    <>
      <Box title="Recipe editor">
        <p className="help-block">Pick {W.pick}, then add what goes into {W.serving}. Ingredient stock goes down automatically each time it is {W.sold} (when ingredients are kept as stock), and its cost is used for profit. Ingredients are added and bought in <a href={bakery ? '/dashboard/bakery/ingredients' : '/dashboard/restaurant/ingredients'}>Kitchen Stock</a>; here enter grams, ml or pieces.</p>
        <div className="row">
          <div className="col-sm-5"><label>{W.dish}</label><SearchableSelect value={dish} onChange={(v) => { setDish(v); setLines((data.dishes.find(x => x.dish_id === Number(v))?.lines || []).map(l => ({ ingredient_id: l.ingredient_id, qty: l.qty }))) }} className="form-control" placeholder={`Choose ${W.pick}`} options={opts} /></div>
        </div>
        {d && (
          <>
            <table className="table table-condensed" style={{ marginTop: 12 }} data-testid="recipe-lines">
              <thead><tr><th>Ingredient</th><th>Qty per {bakery ? 'piece' : 'serving'}</th><th>Unit cost</th><th>Cost</th><th></th></tr></thead>
              <tbody>
                {lines.map((l, i) => { const p = pm.get(l.ingredient_id); return (
                  <tr key={l.ingredient_id}><td>{p?.name}</td>
                    <td><input type="number" step="0.001" className="form-control input-sm" style={{ maxWidth: 110, display: 'inline-block' }} value={l.qty} onChange={e => setLines(lines.map((x, k) => k === i ? { ...x, qty: Number(e.target.value) } : x))} /> {p?.unit}</td>
                    <td>{money(p?.cost || 0)}</td><td>{money(l.qty * (p?.cost || 0))}</td>
                    <td><button className="btn btn-xs btn-default" onClick={() => setLines(lines.filter((_, k) => k !== i))}>×</button></td></tr>) })}
                <tr>
                  <td><SearchableSelect value={ing} onChange={setIng} className="form-control" placeholder="Add ingredient" options={opts.filter(o => o.value !== dish && !lines.some(l => String(l.ingredient_id) === o.value))} /></td>
                  <td><input type="number" step="0.001" className="form-control input-sm" placeholder="qty" value={qty} onChange={e => setQty(e.target.value)} data-testid="ing-qty" /></td>
                  <td colSpan={3}><button className="btn btn-sm btn-default" data-testid="add-ing" onClick={() => { if (!ing || !(Number(qty) > 0)) return toast.error('Pick an ingredient and quantity'); setLines([...lines, { ingredient_id: Number(ing), qty: Number(qty) }]); setIng(''); setQty('') }}>+ Add</button></td>
                </tr>
              </tbody>
            </table>
            <p style={{ fontSize: 15 }}>Selling price <strong>{currency} {money(d.price)}</strong> · {W.cost} <strong data-testid="recipe-cost">{currency} {money(cost)}</strong> ({d.price > 0 ? ((cost / d.price) * 100).toFixed(1) : 0}%) · Profit per {bakery ? 'piece' : 'serving'} <strong>{currency} {money(d.price - cost)}</strong></p>
            <button className="btn btn-primary" data-testid="save-recipe" onClick={async () => { const r = await saveRecipe(Number(dish), lines); if (r.success) { toast.success('Recipe saved'); load() } else toast.error(r.message) }}>Save recipe</button>
          </>
        )}
      </Box>
      <Box title={W.title}>
        {data.dishes.length === 0 ? <p className="text-muted">No recipes yet.</p> : (
          <table className="table table-striped" data-testid="food-cost-table">
            <thead><tr><th>{W.dish}</th><th>Price</th><th>{W.cost}</th><th>Cost %</th><th>Profit</th><th>Margin</th><th>Ingredients</th><th></th></tr></thead>
            <tbody>{data.dishes.map(x => (
              <tr key={x.dish_id}>
                <td><strong>{x.dish}</strong></td><td>{money(x.price)}</td><td>{money(x.cost)}</td>
                <td><span className={`label ${x.costPct > 40 ? 'label-danger' : x.costPct > 30 ? 'label-warning' : 'label-success'}`}>{x.costPct}%</span></td>
                <td>{money(x.profit)}</td><td>{x.marginPct}%</td>
                <td style={{ fontSize: 12 }}>{x.lines.map(l => `${l.name} ${l.qty}${l.unit}${l.stock < l.qty * 5 ? ' ⚠' : ''}`).join(', ')}</td>
                <td><button className="btn btn-xs btn-default" onClick={() => edit(x.dish_id)}>Edit</button></td>
              </tr>
            ))}</tbody>
          </table>
        )}
        <p className="help-block">{bakery ? 'Cost % above 40–45% is usually high for a bakery.' : 'Cost % above 30–35% is usually high for a restaurant.'} ⚠ = ingredient running low (less than 5 {bakery ? 'pieces' : 'servings'}).</p>
      </Box>
    </>
  )
}
