'use client'
// Kitchen Display (KDS): what the cooks look at. New → Cooking → Ready columns, live timers, tap a dish when it is done,
// add-on and void flags, cancelled-order warning, sound on new tickets, station filter and "all day" counts.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { getKds, kdsAction, kdsItemDone, type Kds, type KdsKot } from './kitchenActions'
import { kotStage, timerLevel } from '@/lib/restaurant/kitchen'
import { useRestaurantLive, liveLabel } from '@/lib/realtime/useRestaurantLive'

const store = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* blocked */ } } }
const TYPE_COLOR: Record<string, string> = { dine_in: '#2563eb', takeaway: '#7c3aed', delivery: '#ea580c' }
const LEVEL_COLOR = { ok: '#16a34a', warn: '#d97706', late: '#dc2626' }
const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const m = Math.floor(s / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}:${String(s % 60).padStart(2, '0')}` }

function beep() {
  try {
    const Ctx = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext
    const ctx = new Ctx(); const t = ctx.currentTime
    ;[0, 0.18].forEach((d, i) => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = i ? 1320 : 880; o.type = 'sine'; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.4, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16); o.connect(g); g.connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.18) })
    setTimeout(() => ctx.close(), 600)
  } catch { /* no audio */ }
}

export default function KitchenDisplay() {
  const [d, setD] = useState<Kds | null>(null)
  const [skew, setSkew] = useState(0)
  const [now, setNow] = useState(Date.now())
  const [station, setStation] = useState<string>('')
  const [sound, setSound] = useState(true)
  const [showAllDay, setShowAllDay] = useState(true)
  const [tab, setTab] = useState<'new' | 'cooking' | 'ready'>('new')
  const [busy, setBusy] = useState<number | null>(null)
  const known = useRef<Set<number> | null>(null)
  const [fresh, setFresh] = useState<Set<number>>(new Set())
  const soundRef = useRef(sound); soundRef.current = sound

  useEffect(() => { setStation(store.get('invexa:kds:station') || ''); setSound(store.get('invexa:kds:sound') !== '0'); setShowAllDay(store.get('invexa:kds:allday') !== '0') }, [])

  const load = useCallback(async () => {
    const r = await getKds()
    if (!r.success) { toast.error(r.message); return }
    setSkew(new Date(r.data.now).getTime() - Date.now())
    const ids = new Set(r.data.kots.map(k => k.kot_id))
    if (known.current) {
      const added = r.data.kots.filter(k => !known.current!.has(k.kot_id) && !k.ready_at).map(k => k.kot_id)
      if (added.length) { if (soundRef.current) beep(); setFresh(new Set(added)); setTimeout(() => setFresh(new Set()), 8000) }
    }
    known.current = ids
    setD(r.data)
  }, [])
  useEffect(() => { load() }, [load])
  const live = useRestaurantLive(['kitchen'], load)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const act = async (k: KdsKot, a: 'start' | 'ready' | 'recall' | 'served') => {
    setBusy(k.kot_id)
    const r = await kdsAction(k.kot_id, a)
    setBusy(null)
    if (r.success) load(); else toast.error(r.message)
  }
  const tick = async (item_id: number, done: boolean) => {
    const r = await kdsItemDone(item_id, done)
    if (r.success) { if (r.data.ready) toast.success('All done — ticket is Ready'); load() } else toast.error(r.message)
  }
  const pickStation = (s: string) => { setStation(s); store.set('invexa:kds:station', s) }

  const view = useMemo(() => {
    if (!d) return null
    const kots = d.kots
      .map(k => ({ ...k, items: station ? k.items.filter(i => i.category === station) : k.items }))
      .filter(k => k.items.length > 0)
    const col = { new: [] as KdsKot[], cooking: [] as KdsKot[], ready: [] as KdsKot[] }
    for (const k of kots) { const s = k.cancelled ? 'new' : kotStage(k); if (s === 'new') col.new.push(k); else if (s === 'cooking') col.cooking.push(k); else if (s === 'ready') col.ready.push(k) }
    return col
  }, [d, station])

  if (!d || !view) return <div className="kds-wrap" style={{ padding: 30, color: '#fff' }}>Loading kitchen…</div>
  const t = now + skew
  const allDay = station ? (() => { const m = new Map<string, number>(); d.kots.filter(k => !k.ready_at && !k.cancelled).forEach(k => k.items.filter(i => i.category === station && !i.void && !i.done).forEach(i => m.set(i.name, (m.get(i.name) || 0) + i.qty))); return Array.from(m, ([name, qty]) => ({ name, qty })).sort((a, b) => b.qty - a.qty) })() : d.allDay

  const card = (k: KdsKot) => {
    const stage = kotStage(k)
    const allVoid = k.items.every(i => i.void)
    const since = new Date(k.created_at).getTime()
    const elapsed = (k.ready_at ? new Date(k.ready_at).getTime() : t) - since
    const level = timerLevel(Math.floor(elapsed / 60000), d.warn, d.late)
    const head = k.order_type === 'dine_in' ? (k.table ? `Table ${k.table}` : 'Dine-in') : k.order_type === 'takeaway' ? 'Takeaway' : 'Delivery'
    return (
      <div key={k.kot_id} className={`kds-card ${fresh.has(k.kot_id) ? 'kds-fresh' : ''} ${k.cancelled ? 'kds-cancel' : ''} lvl-${stage === 'ready' ? 'done' : level}`} data-testid="kds-card" data-kot={k.kot_no} data-stage={k.cancelled ? 'cancelled' : stage}>
        <div className="kds-head" style={{ background: k.cancelled ? '#7f1d1d' : TYPE_COLOR[k.order_type] || '#334155' }}>
          <div style={{ minWidth: 0 }}>
            <div className="kds-title">{head}{k.customer_name && k.order_type !== 'dine_in' ? <span style={{ fontWeight: 500, opacity: .9 }}> · {k.customer_name}</span> : null}</div>
            <div className="kds-sub">Order #{k.ticket_no} · KOT {k.kot_no} · {k.waiter}</div>
          </div>
          <div className="kds-timer" style={{ background: stage === 'ready' ? '#14532d' : LEVEL_COLOR[level] }} data-testid="kds-timer" title={stage === 'ready' ? 'Time it took' : 'Time since the order was sent'}>{clock(elapsed)}</div>
        </div>
        {(k.addon || k.cancelled || (k.order_type !== 'dine_in' && k.paid)) && (
          <div className="kds-flags">
            {k.cancelled && <span className="kds-flag" style={{ background: '#dc2626' }}>❌ ORDER CANCELLED — STOP{k.note ? `: ${k.note}` : ''}</span>}
            {k.addon && !k.cancelled && <span className="kds-flag" style={{ background: '#0891b2' }} data-testid="kds-addon">➕ ADD-ON to this order</span>}
            {k.paid && !k.cancelled && <span className="kds-flag" style={{ background: '#15803d' }}>PAID</span>}
          </div>
        )}
        <div className="kds-items">
          {k.items.map(i => (
            <button type="button" key={i.item_id} className={`kds-item ${i.done ? 'done' : ''} ${i.void ? 'void' : ''}`} data-testid="kds-item" disabled={i.void || k.cancelled || busy === k.kot_id}
              onClick={() => tick(i.item_id, !i.done)} title={i.void ? 'Voided — do not make' : i.done ? 'Tap to undo' : 'Tap when this dish is done'}>
              <span className="kds-qty">{i.qty}×</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span className="kds-name">{i.name}</span>
                {i.void && <span className="kds-void" data-testid="kds-void">VOID — DON&apos;T MAKE</span>}
                {i.note && !i.void && <span className="kds-note">⚠ {i.note}</span>}
              </span>
              <span className="kds-check">{i.done ? '✔' : ''}</span>
            </button>
          ))}
        </div>
        <div className="kds-actions">
          {k.cancelled || allVoid ? (
            <button className="kds-btn" style={{ background: '#475569' }} data-testid="kds-clear" onClick={() => act(k, 'served')}>Clear{allVoid && !k.cancelled ? ' (all voided)' : ''}</button>
          ) : stage === 'new' ? (<>
            <button className="kds-btn" style={{ background: '#334155' }} data-testid="kds-start" disabled={busy === k.kot_id} onClick={() => act(k, 'start')}>▶ Start</button>
            <button className="kds-btn" style={{ background: '#16a34a' }} data-testid="kot-ready" disabled={busy === k.kot_id} onClick={() => act(k, 'ready')}>✓ Ready</button>
          </>) : stage === 'cooking' ? (
            <button className="kds-btn" style={{ background: '#16a34a', flex: 1 }} data-testid="kot-ready" disabled={busy === k.kot_id} onClick={() => act(k, 'ready')}>✓ Ready — bump</button>
          ) : (<>
            <button className="kds-btn" style={{ background: '#334155' }} data-testid="kds-recall" disabled={busy === k.kot_id} onClick={() => act(k, 'recall')}>↺ Recall</button>
            <button className="kds-btn" style={{ background: '#0f766e' }} data-testid="kds-served" disabled={busy === k.kot_id} onClick={() => act(k, 'served')}>{k.order_type === 'delivery' ? '🛵 Given to rider' : k.order_type === 'takeaway' ? '🛍 Handed over' : '🍽 Served'}</button>
          </>)}
        </div>
      </div>
    )
  }

  const column = (key: 'new' | 'cooking' | 'ready', title: string, color: string, list: KdsKot[]) => (
    <div className={`kds-col ${tab === key ? 'on' : ''}`} data-testid={`kds-col-${key}`}>
      <div className="kds-colhead" style={{ borderColor: color }}>{title} <span className="kds-count" style={{ background: color }}>{list.length}</span></div>
      <div className="kds-colbody">{list.length ? list.map(card) : <div className="kds-empty">{key === 'new' ? 'No new orders 👍' : key === 'cooking' ? 'Nothing cooking' : 'Nothing waiting'}</div>}</div>
    </div>
  )

  return (
    <div className="kds-wrap" data-testid="kds">
      <style>{CSS}</style>
      <div className="kds-bar">
        <div className="kds-brand">🍳 Kitchen <span data-testid="live-badge" data-live={live ? '1' : '0'} title={liveLabel(live).title} style={{ fontSize: 12, color: liveLabel(live).color, marginLeft: 6 }}>{liveLabel(live).text}</span> <span className="kds-clock">{new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span></div>
        <div className="kds-stats">
          <span>Avg today <b data-testid="kds-avg">{d.avgMins} min</b></span><span>Done today <b>{d.doneToday}</b></span>
          <span style={{ color: LEVEL_COLOR.warn }}>● {d.warn}m</span><span style={{ color: LEVEL_COLOR.late }}>● {d.late}m late</span>
        </div>
        <div className="kds-tools">
          <button className={`kds-tool ${showAllDay ? 'on' : ''}`} onClick={() => { setShowAllDay(!showAllDay); store.set('invexa:kds:allday', showAllDay ? '0' : '1') }} title="Totals of each dish still to cook">Σ All day</button>
          <button className={`kds-tool ${sound ? 'on' : ''}`} data-testid="kds-sound" onClick={() => { setSound(!sound); store.set('invexa:kds:sound', sound ? '0' : '1'); if (!sound) beep() }} title="Beep when a new order arrives">{sound ? '🔔 Sound on' : '🔕 Sound off'}</button>
          <button className="kds-tool" onClick={() => { const el = document.documentElement; if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen?.().catch(() => {}) }} title="Full screen (for the kitchen TV / tablet)">⛶ Full screen</button>
          <button className="kds-tool" onClick={load} title="Updates arrive live; press to reload now"><i className="fa fa-refresh" /></button>
        </div>
      </div>
      {d.stations.length > 1 && (
        <div className="kds-stations">
          <span style={{ opacity: .7, fontSize: 12 }}>Station:</span>
          {['', ...d.stations].map(s => <button key={s || 'all'} className={`kds-chip ${station === s ? 'on' : ''}`} data-testid="kds-station" onClick={() => pickStation(s)}>{s || 'All'}</button>)}
        </div>
      )}
      <div className="kds-tabs">
        {(['new', 'cooking', 'ready'] as const).map(k => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{k === 'new' ? 'New' : k === 'cooking' ? 'Cooking' : 'Ready'} ({view[k].length})</button>)}
      </div>
      <div className="kds-main">
        {column('new', 'New', '#3b82f6', view.new)}
        {column('cooking', 'Cooking', '#f59e0b', view.cooking)}
        {column('ready', 'Ready — to serve', '#22c55e', view.ready)}
        {showAllDay && (
          <div className="kds-allday" data-testid="kds-allday">
            <div className="kds-colhead" style={{ borderColor: '#94a3b8' }}>Σ All day</div>
            {allDay.length ? allDay.map(a => <div key={a.name} className="kds-ad"><b>{a.qty}</b><span>{a.name}</span></div>) : <div className="kds-empty">—</div>}
          </div>
        )}
      </div>
      <div className="kds-help">Tap a dish when it is done — when every dish is done the ticket moves to <b>Ready</b> by itself. Waiters see 🔔 on the table. <b>Recall</b> brings a ticket back.</div>
    </div>
  )
}

const CSS = `
.kds-wrap{background:#0f172a;color:#e2e8f0;min-height:calc(100vh - 60px);margin:-12px;padding:10px 12px;display:flex;flex-direction:column;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
:fullscreen .kds-wrap{margin:0;min-height:100vh}
.kds-bar{display:flex;align-items:center;gap:14px;flex-wrap:wrap;padding:4px 2px 10px}
.kds-brand{font-size:22px;font-weight:800;color:#fff}.kds-clock{font-size:15px;font-weight:600;color:#94a3b8;margin-left:8px}
.kds-stats{display:flex;gap:14px;font-size:13px;color:#cbd5e1;flex-wrap:wrap}.kds-stats b{color:#fff}
.kds-tools{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap}
.kds-tool{background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:8px;padding:7px 11px;font-weight:600;font-size:13px}.kds-tool.on{background:#334155;color:#fff}
.kds-stations{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:10px}
.kds-chip{background:#1e293b;color:#cbd5e1;border:1px solid #334155;border-radius:999px;padding:5px 14px;font-weight:600}.kds-chip.on{background:#f8fafc;color:#0f172a}
.kds-tabs{display:none;gap:6px;margin-bottom:8px}.kds-tabs button{flex:1;background:#1e293b;color:#cbd5e1;border:none;border-radius:8px;padding:10px;font-weight:700}.kds-tabs button.on{background:#f8fafc;color:#0f172a}
.kds-main{display:flex;gap:10px;flex:1;min-height:0;align-items:stretch}
.kds-col{flex:1;min-width:0;display:flex;flex-direction:column;background:#111c33;border-radius:12px;padding:8px}
.kds-colhead{font-weight:800;font-size:15px;letter-spacing:.3px;padding:2px 4px 8px;border-bottom:3px solid;margin-bottom:8px;display:flex;align-items:center;gap:8px;color:#fff}
.kds-count{color:#fff;border-radius:999px;padding:1px 9px;font-size:13px}
.kds-colbody{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;align-content:start;overflow:auto;max-height:calc(100vh - 210px)}
.kds-empty{color:#64748b;padding:20px;text-align:center}
.kds-card{background:#f8fafc;color:#0f172a;border-radius:12px;overflow:hidden;display:flex;flex-direction:column;border:3px solid transparent;box-shadow:0 2px 10px rgba(0,0,0,.35)}
.kds-card.lvl-warn{border-color:#d97706}.kds-card.lvl-late{border-color:#dc2626;animation:kdsPulse 1.6s infinite}.kds-card.lvl-done{border-color:#16a34a;opacity:.95}
.kds-card.kds-fresh{animation:kdsFlash 1s 4}.kds-card.kds-cancel{border-color:#dc2626;background:#fee2e2}
@keyframes kdsPulse{50%{box-shadow:0 0 0 4px rgba(220,38,38,.45)}}@keyframes kdsFlash{50%{box-shadow:0 0 0 6px rgba(250,204,21,.9)}}
.kds-head{color:#fff;padding:8px 10px;display:flex;justify-content:space-between;align-items:flex-start;gap:8px}
.kds-title{font-size:18px;font-weight:800;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.kds-sub{font-size:11.5px;opacity:.9}
.kds-timer{font-weight:800;font-size:17px;padding:3px 9px;border-radius:8px;font-variant-numeric:tabular-nums;white-space:nowrap}
.kds-flags{display:flex;flex-direction:column;gap:3px;padding:6px 8px 0}.kds-flag{color:#fff;font-weight:800;font-size:12px;padding:3px 8px;border-radius:6px}
.kds-items{padding:4px 6px;display:flex;flex-direction:column}
.kds-item{display:flex;gap:8px;align-items:flex-start;text-align:left;background:none;border:none;border-bottom:1px dashed #cbd5e1;padding:8px 4px;width:100%;color:inherit;cursor:pointer;border-radius:6px}
.kds-item:hover:not(:disabled){background:#e2e8f0}.kds-item:last-child{border-bottom:none}
.kds-qty{font-size:20px;font-weight:900;min-width:38px}.kds-name{font-size:17px;font-weight:700;display:block;line-height:1.25}
.kds-note{display:block;background:#fef08a;color:#713f12;font-weight:700;font-size:13.5px;padding:2px 6px;border-radius:4px;margin-top:3px}
.kds-void{display:block;background:#dc2626;color:#fff;font-weight:800;font-size:12px;padding:1px 6px;border-radius:4px;margin-top:3px;width:max-content}
.kds-item.void .kds-name,.kds-item.void .kds-qty{text-decoration:line-through;color:#94a3b8}
.kds-item.done .kds-name,.kds-item.done .kds-qty{text-decoration:line-through;color:#16a34a}
.kds-check{font-size:20px;color:#16a34a;font-weight:900;min-width:20px}
.kds-actions{display:flex;gap:6px;padding:8px;margin-top:auto;border-top:1px solid #e2e8f0}
.kds-btn{flex:1;border:none;color:#fff;font-weight:800;font-size:15px;border-radius:9px;padding:12px 8px;min-height:48px}.kds-btn:disabled{opacity:.6}
.kds-allday{width:210px;flex:none;background:#111c33;border-radius:12px;padding:8px;overflow:auto;max-height:calc(100vh - 160px)}
.kds-ad{display:flex;gap:10px;align-items:baseline;padding:6px 4px;border-bottom:1px solid #1e293b;font-size:15px}.kds-ad b{font-size:20px;min-width:30px;color:#facc15}
.kds-help{font-size:12px;color:#64748b;padding:8px 2px 0}
@media (max-width: 900px){.kds-tabs{display:flex}.kds-col{display:none}.kds-col.on{display:flex}.kds-allday{display:none}.kds-colbody{max-height:none}}
`
