'use client'
// Delivery dispatch board: every delivery from kitchen to door in four columns, plus the riders panel
// (on duty / free / on the road, last seen location, cash in hand → "Cash received").
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import { assignRider, locationLink, settleRider } from './actions'
import { getDispatch, dispatchMove, type Dispatch, type DispatchOrder, type RiderStatus } from './kitchenActions'
import { useRestaurantLive, liveLabel } from '@/lib/realtime/useRestaurantLive'

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '')
const ago = (iso: string | null, now: number) => { if (!iso) return 'never'; const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago` }
const mapsPin = (l: { lat: number; lng: number }) => `https://www.google.com/maps?q=${l.lat},${l.lng}`

function riderLabel(r: RiderStatus) {
  const state = !r.on_duty ? 'off duty' : r.onRoad ? `on the road (${r.onRoad})` : r.assigned ? `${r.assigned} waiting` : 'free'
  return `${r.name} — ${state}`
}

export default function DeliveryDispatch() {
  const [d, setD] = useState<Dispatch | null>(null)
  const [currency, setCurrency] = useState('Rs')
  const [now, setNow] = useState(Date.now())
  const [skew, setSkew] = useState(0)
  const load = useCallback(async () => {
    const r = await getDispatch()
    if (r.success) { setD(r.data); setSkew(new Date(r.data.now).getTime() - Date.now()) } else toast.error(r.message)
  }, [])
  useEffect(() => { fetchCurrency().then(c => { if (c?.currency) setCurrency(c.currency) }) }, [])
  useEffect(() => { load() }, [load])
  const live = useRestaurantLive(['dispatch'], load)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t) }, [])
  const go = async <T,>(p: Promise<{ success: true; data: T } | { success: false; message: string }>, ok?: string) => { const r = await p; if (r.success) { if (ok) toast.success(ok); load() } else toast.error(r.message); return r.success }

  if (!d) return <p style={{ padding: 20 }}>Loading deliveries…</p>
  const t = now + skew
  const by = (s: DispatchOrder['stage'][]) => d.orders.filter(o => s.includes(o.stage))
  const kitchen = by(['unsent', 'kitchen']), ready = [...by(['returned']), ...by(['ready'])], road = by(['out']), done = by(['delivered']).sort((a, b) => (b.delivered_at || '').localeCompare(a.delivered_at || ''))
  const onDuty = d.riders.filter(r => r.on_duty)

  const card = (o: DispatchOrder) => {
    const mins = Math.max(0, Math.round(((o.delivered_at ? new Date(o.delivered_at).getTime() : t) - new Date(o.created_at).getTime()) / 60000))
    const late = o.stage !== 'delivered' && mins >= d.late
    return (
      <div key={o.ticket_id} className={`dd-card ${late ? 'late' : ''} st-${o.stage}`} data-testid="disp-card" data-ticket={o.ticket_no} data-stage={o.stage}>
        <div className="dd-top">
          <b>#{o.ticket_no}</b>
          <span className={`dd-mins ${late ? 'late' : ''}`} title="Minutes since the order was taken">{late ? '⏰ ' : ''}{mins} min</span>
        </div>
        {o.stage === 'returned' && <div className="dd-issue" data-testid="disp-issue">↩ Came back: {o.issue || 'no reason'}</div>}
        <div className="dd-cust">{o.customer_name || 'Customer'} {o.customer_phone && <a href={`tel:${o.customer_phone}`} className="dd-phone">{o.customer_phone}</a>}</div>
        <div className="dd-addr">{o.delivery_address || <i style={{ color: '#9ca3af' }}>no address</i>}</div>
        <div style={{ margin: '4px 0' }}>
          {o.location
            ? <a href={mapsPin(o.location)} target="_blank" rel="noreferrer" className="dd-pill ok" data-testid="loc-ok">📍 exact location</a>
            : o.stage !== 'delivered' && <button className="dd-pill ask" data-testid="ask-loc" onClick={async () => { const x = await locationLink(o.ticket_id); if (!x.success) return toast.error(x.message); if (x.data.whatsapp) window.open(x.data.whatsapp, '_blank'); else { navigator.clipboard?.writeText(x.data.message).catch(() => {}); toast.info('No WhatsApp number — the message was copied') } }}><i className="fa fa-whatsapp" /> Ask location</button>}
          {o.stage === 'kitchen' && <span className="dd-pill">🍳 {o.kitchen.ready}/{o.kitchen.sent} ready</span>}
          {o.stage === 'unsent' && <span className="dd-pill warn">not sent to kitchen</span>}
        </div>
        <div className="dd-items" title={o.items}>{o.items}</div>
        <div className="dd-money">
          <b>{currency} {money(o.total)}</b>
          {o.stage === 'delivered' ? (o.cash_collected > 0 ? <span className="dd-pill ok">Cash collected {currency} {money(o.cash_collected)}</span> : o.door ? <span className="dd-pill ok" data-testid="disp-door" title="Check this transaction in your account">{({ easypaisa: 'Easypaisa', jazzcash: 'JazzCash', bank: 'Bank / Raast', card: 'Card', other: 'Online' } as Record<string, string>)[o.door.method] || o.door.method} {currency} {money(o.door.amount)} · TID {o.door.ref}</span> : <span className="dd-pill ok">Paid · {o.payment}</span>)
            : o.to_collect > 0 ? <span className="dd-pill cod">Collect {currency} {money(o.to_collect)}</span> : <span className="dd-pill ok">Paid · {o.payment}</span>}
        </div>
        {o.stage !== 'delivered' ? (
          <select className="form-control input-sm" value={o.rider_user_id || ''} data-testid="disp-rider" disabled={o.stage === 'out'}
            onChange={e => go(assignRider(o.ticket_id, e.target.value || null), e.target.value ? 'Rider assigned' : undefined)}>
            <option value="">{o.rider && !o.rider_user_id ? o.rider : '— choose rider —'}</option>
            {d.riders.map(r => <option key={r.id} value={r.id}>{riderLabel(r)}</option>)}
          </select>
        ) : <div style={{ fontSize: 12, color: '#475569' }}>🛵 {o.rider || '—'}</div>}
        {o.stage === 'out' && <div className="dd-time">Left {hm(o.picked_at)} · {ago(o.picked_at, t)}</div>}
        {o.stage === 'delivered' && <div className="dd-time">Left {hm(o.picked_at)} → delivered {hm(o.delivered_at)}</div>}
        <div className="dd-actions">
          {o.stage === 'ready' && <button className="btn btn-primary btn-sm" data-testid="disp-out" disabled={!o.rider_user_id && !o.rider} title={!o.rider_user_id && !o.rider ? 'Choose a rider first' : ''} onClick={() => go(dispatchMove(o.ticket_id, 'out'), 'Out for delivery 🛵')}>🛵 Send out</button>}
          {o.stage === 'out' && <button className="btn btn-success btn-sm" data-testid="disp-delivered" onClick={() => go(dispatchMove(o.ticket_id, 'delivered'), 'Delivered ✅')}>✓ Delivered</button>}
          {o.stage === 'returned' && <button className="btn btn-warning btn-sm" data-testid="disp-retry" onClick={() => go(dispatchMove(o.ticket_id, 'retry'), 'Ready to send again')}>↻ Send again</button>}
        </div>
      </div>
    )
  }
  const col = (title: string, color: string, list: DispatchOrder[], id: string, hint: string) => (
    <div className="dd-col" data-testid={`disp-col-${id}`}>
      <div className="dd-colhead" style={{ borderColor: color }}>{title} <span className="dd-count" style={{ background: color }}>{list.length}</span></div>
      <div className="dd-colbody">{list.length ? list.map(card) : <div className="dd-empty">{hint}</div>}</div>
    </div>
  )

  return (
    <div className="dd-wrap" data-testid="dispatch">
      <style>{CSS}</style>
      <div className="dd-bar">
        <h3 style={{ margin: 0, fontWeight: 800 }}>🛵 Delivery <span data-testid="live-badge" data-live={live ? '1' : '0'} title={liveLabel(live).title} style={{ fontSize: 12, color: liveLabel(live).color }}>{liveLabel(live).text}</span></h3>
        <div className="dd-kpi"><span>Active</span><b data-testid="disp-active">{d.stats.active}</b></div>
        <div className="dd-kpi"><span>Delivered today</span><b data-testid="disp-done">{d.stats.deliveredToday}</b></div>
        <div className="dd-kpi"><span>Avg order → door</span><b>{d.stats.avgMins} min</b></div>
        <div className="dd-kpi"><span>Riders on duty</span><b>{onDuty.length}/{d.riders.length}</b></div>
        <div className="dd-kpi"><span>Cash with riders</span><b>{currency} {money(d.stats.cashWithRiders)}</b></div>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <Link href="/dashboard/restaurant" className="btn btn-success btn-sm"><i className="fa fa-plus" /> New delivery order</Link>
          <button className="btn btn-default btn-sm" onClick={load} title="Updates arrive live; press to reload now"><i className="fa fa-refresh" /></button>
        </span>
      </div>
      <div className="dd-main">
        <div className="dd-cols">
          {col('In the kitchen', '#f59e0b', kitchen, 'kitchen', 'Nothing cooking')}
          {col('Ready — send out', '#2563eb', ready, 'ready', 'Nothing waiting for a rider')}
          {col('On the road', '#7c3aed', road, 'out', 'No rider out')}
          {col('Delivered today', '#16a34a', done, 'delivered', 'None yet today')}
        </div>
        <aside className="dd-riders" data-testid="rider-panel">
          <div className="dd-colhead" style={{ borderColor: '#0f766e' }}>Riders</div>
          {d.riders.length === 0 && <p className="text-muted" style={{ fontSize: 12.5 }}>No riders yet. Add a staff login (Settings → Staff) and tick <b>Restaurant → Rider App</b>. They open the Rider App on their phone.</p>}
          {d.riders.map(r => (
            <div key={r.id} className="dd-rider" data-testid="rider-row">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="dd-dot" style={{ background: r.on_duty ? '#22c55e' : '#94a3b8' }} />
                <b style={{ flex: 1 }}>{r.name}</b>
                <span className={`dd-state ${!r.on_duty ? 'off' : r.onRoad ? 'road' : 'free'}`} data-testid="rider-state">{!r.on_duty ? 'Off duty' : r.onRoad ? 'On the road' : r.assigned ? 'Assigned' : 'Free'}</span>
              </div>
              <div className="dd-rmeta">
                Today: {r.deliveredToday} delivered{r.avgMins ? ` · avg ${r.avgMins} min` : ''}<br />
                {r.location ? <a href={mapsPin(r.location)} target="_blank" rel="noreferrer">📍 last seen {ago(r.seen_at, t)}</a> : r.seen_at ? `seen ${ago(r.seen_at, t)}` : 'not opened the Rider App yet'}
              </div>
              {r.cashInHand > 0 && (
                <div className="dd-cash">
                  <span>💵 {currency} <b data-testid="rider-cash-amount">{money(r.cashInHand)}</b></span>
                  <button className="btn btn-xs btn-success" data-testid="settle-rider" onClick={async () => { if (!confirm(`Received ${currency} ${money(r.cashInHand)} from ${r.name}?`)) return; await go(settleRider(r.id), 'Cash received') }}>Cash received</button>
                </div>
              )}
            </div>
          ))}
        </aside>
      </div>
      <p className="help-block" style={{ fontSize: 12 }}>Late after {d.late} minutes from the order (change in Tables Setup). Riders mark <b>Picked up</b> and <b>Delivered</b> from their phone; you can also do it here.</p>
    </div>
  )
}

const CSS = `
.dd-wrap{display:flex;flex-direction:column;gap:10px}
.dd-bar{display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:#fff;border-radius:12px;padding:10px 14px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
.dd-kpi{background:#f1f5f9;border-radius:10px;padding:5px 12px;display:flex;flex-direction:column;line-height:1.15}.dd-kpi span{font-size:11px;color:#64748b}.dd-kpi b{font-size:17px;color:#0f172a}
.dd-main{display:flex;gap:10px;align-items:flex-start}
.dd-cols{flex:1;min-width:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.dd-col{background:#f1f5f9;border-radius:12px;padding:8px;min-height:300px}
.dd-colhead{font-weight:800;font-size:14px;padding:2px 4px 7px;border-bottom:3px solid;margin-bottom:8px;display:flex;align-items:center;gap:8px;color:#0f172a}
.dd-count{color:#fff;border-radius:999px;padding:0 8px;font-size:12px}
.dd-colbody{display:flex;flex-direction:column;gap:8px}
.dd-empty{color:#94a3b8;text-align:center;padding:18px 4px;font-size:13px}
.dd-card{background:#fff;border-radius:10px;padding:9px 10px;box-shadow:0 1px 3px rgba(0,0,0,.08);border-left:5px solid #cbd5e1;font-size:13px}
.dd-card.st-ready{border-left-color:#2563eb}.dd-card.st-out{border-left-color:#7c3aed}.dd-card.st-delivered{border-left-color:#16a34a;opacity:.85}.dd-card.st-returned{border-left-color:#dc2626;background:#fff7f7}.dd-card.st-kitchen,.dd-card.st-unsent{border-left-color:#f59e0b}
.dd-card.late{box-shadow:0 0 0 2px #fca5a5}
.dd-top{display:flex;justify-content:space-between;align-items:center;font-size:15px}
.dd-mins{font-size:12px;font-weight:700;color:#475569;background:#f1f5f9;border-radius:6px;padding:1px 7px}.dd-mins.late{background:#dc2626;color:#fff}
.dd-issue{background:#fee2e2;color:#991b1b;font-weight:700;border-radius:6px;padding:3px 7px;margin:4px 0;font-size:12px}
.dd-cust{font-weight:700;margin-top:3px}.dd-phone{font-weight:500;margin-left:4px}
.dd-addr{color:#334155;font-size:12.5px;line-height:1.3}
.dd-pill{display:inline-block;border:none;border-radius:999px;padding:2px 9px;font-size:11.5px;font-weight:700;background:#e2e8f0;color:#334155;margin:2px 4px 2px 0;text-decoration:none}
.dd-pill.ok{background:#dcfce7;color:#166534}.dd-pill.ask{background:#16a34a;color:#fff;cursor:pointer}.dd-pill.cod{background:#fef3c7;color:#92400e}.dd-pill.warn{background:#fee2e2;color:#991b1b}
.dd-items{color:#64748b;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin:2px 0}
.dd-money{display:flex;align-items:center;gap:6px;justify-content:space-between;margin:4px 0 6px;flex-wrap:wrap}
.dd-time{font-size:11.5px;color:#64748b;margin-top:4px}
.dd-actions{display:flex;gap:6px;margin-top:6px}.dd-actions .btn{flex:1;font-weight:700}
.dd-riders{width:250px;flex:none;background:#fff;border-radius:12px;padding:10px;box-shadow:0 1px 3px rgba(0,0,0,.06)}
.dd-rider{border-bottom:1px solid #f1f5f9;padding:8px 2px}
.dd-dot{width:10px;height:10px;border-radius:50%;display:inline-block}
.dd-state{font-size:11px;font-weight:700;border-radius:999px;padding:1px 8px}.dd-state.free{background:#dcfce7;color:#166534}.dd-state.road{background:#ede9fe;color:#5b21b6}.dd-state.off{background:#f1f5f9;color:#64748b}
.dd-rmeta{font-size:11.5px;color:#64748b;margin:3px 0 0 16px}
.dd-cash{display:flex;justify-content:space-between;align-items:center;background:#fef3c7;border-radius:8px;padding:4px 8px;margin:6px 0 0 16px;font-size:12.5px}
@media (max-width:1200px){.dd-cols{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:767px){.dd-main{flex-direction:column}.dd-riders{width:100%}.dd-cols{grid-template-columns:1fr}}
`
