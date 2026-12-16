'use client'
// Rider App (phone): on/off duty, new-delivery alert, each job with progress, navigation, call / WhatsApp,
// "Picked up" → "Delivered" with change calculation, or "Couldn't deliver" with a reason. Today's totals and cash to hand in.
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { locationLink } from './actions'
import { riderHome, riderDuty, riderPing, riderStep, type RiderHome, type RiderJob2 } from './kitchenActions'
import { kindLabel, payMessage } from '@/lib/payAccounts'
const waNumber = (p: string) => { const d = p.replace(/\D/g, ''); return d.startsWith('0') ? '92' + d.slice(1) : d }
import { changeDue, quickNotes } from '@/lib/restaurant/kitchen'
import { useRestaurantLive, liveLabel } from '@/lib/realtime/useRestaurantLive'
import type { DoorPay } from './kitchenActions'

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '')
const mapUrl = (j: RiderJob2) => j.location
  ? `https://www.google.com/maps/dir/?api=1&destination=${j.location.lat},${j.location.lng}&travelmode=driving`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(j.delivery_address)}`
const REASONS = ['Customer not answering the phone', 'Wrong / incomplete address', 'Customer refused the order', 'Customer cancelled', 'Bike problem / accident']

function alertNew() {
  try { navigator.vibrate?.([300, 150, 300]) } catch { /* not supported */ }
  try {
    const Ctx = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext
    const ctx = new Ctx(); const t = ctx.currentTime
    ;[0, 0.22, 0.44].forEach(d => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.frequency.value = 988; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.5, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18); o.connect(g); g.connect(ctx.destination); o.start(t + d); o.stop(t + d + 0.2) })
    setTimeout(() => ctx.close(), 900)
  } catch { /* no audio */ }
}

export default function RiderApp() {
  const [d, setD] = useState<RiderHome | null>(null)
  const [tab, setTab] = useState<'active' | 'today'>('active')
  const [given, setGiven] = useState<Record<number, string>>({})
  const [paidBy, setPaidBy] = useState<Record<number, DoorPay>>({})
  const [tid, setTid] = useState<Record<number, string>>({})
  const [onlineAmt, setOnlineAmt] = useState<Record<number, string>>({})
  const [returning, setReturning] = useState<RiderJob2 | null>(null)
  const [gps, setGps] = useState<'off' | 'on' | 'denied' | 'none'>('off')
  const [busy, setBusy] = useState(false)
  const [fresh, setFresh] = useState<Set<number>>(new Set())
  const known = useRef<Set<number> | null>(null)
  const lastPing = useRef(0)

  const load = useCallback(async () => {
    const r = await riderHome()
    if (!r.success) { toast.error(r.message); return }
    const ids = new Set(r.data.jobs.map(j => j.ticket_id))
    if (known.current) {
      const added = r.data.jobs.filter(j => !known.current!.has(j.ticket_id)).map(j => j.ticket_id)
      if (added.length) { alertNew(); toast.success(`New delivery assigned 🛵 (#${r.data.jobs.find(j => j.ticket_id === added[0])?.ticket_no})`); setFresh(new Set(added)); setTimeout(() => setFresh(new Set()), 10000); setTab('active') }
    }
    known.current = ids
    setD(r.data)
  }, [])
  useEffect(() => { load() }, [load])
  const live = useRestaurantLive(['rider'], load)

  // share the phone's position while on duty (about once a minute)
  const onDuty = Boolean(d?.me.on_duty)
  useEffect(() => {
    if (!onDuty) { setGps('off'); return }
    if (!('geolocation' in navigator)) { setGps('none'); return }
    const id = navigator.geolocation.watchPosition(
      p => { setGps('on'); if (Date.now() - lastPing.current > 55_000) { lastPing.current = Date.now(); riderPing(p.coords.latitude, p.coords.longitude) } },
      () => setGps('denied'), { enableHighAccuracy: true, maximumAge: 30_000, timeout: 30_000 })
    return () => navigator.geolocation.clearWatch(id)
  }, [onDuty])

  const duty = async (on: boolean) => { setBusy(true); const r = await riderDuty(on); setBusy(false); if (r.success) { toast.success(on ? 'You are on duty — deliveries will come here' : 'Off duty. Thank you!'); load() } else toast.error(r.message) }
  const step = async (j: RiderJob2, s: 'picked' | 'delivered' | 'returned', opts: { given?: number; reason?: string; method?: DoorPay; ref?: string; amount?: number } = {}) => {
    setBusy(true)
    const r = await riderStep(j.ticket_id, s, opts)
    setBusy(false)
    if (!r.success) return toast.error(r.message)
    if (s === 'picked') toast.success('On the way 🛵 — drive safe')
    else if (s === 'returned') { toast.info('Marked as not delivered. Bring the order back to the shop.'); setReturning(null) }
    else toast.success(r.data.change > 0 ? `Delivered ✅ — give back ${money(r.data.change)}` : r.data.short > 0 ? `Delivered — short by ${money(r.data.short)} (shop is told)` : 'Delivered ✅')
    load()
  }

  if (!d) return <p style={{ padding: 20 }}>Loading…</p>

  const jobCard = (j: RiderJob2) => {
    const ready = j.stage === 'ready'
    const steps = [
      { k: 'assigned', label: 'Assigned', done: true },
      { k: 'ready', label: 'Food ready', done: ready || j.stage === 'out' },
      { k: 'out', label: 'Picked up', done: j.stage === 'out' },
      { k: 'done', label: 'Delivered', done: false },
    ]
    const g = given[j.ticket_id]
    const c = changeDue(j.to_collect, g === undefined || g === '' ? j.to_collect : Number(g))
    return (
      <div key={j.ticket_id} className={`ra-job ${fresh.has(j.ticket_id) ? 'fresh' : ''}`} data-testid="rider-job" data-stage={j.stage}>
        <div className="ra-jhead">
          <div><b style={{ fontSize: 19 }}>#{j.ticket_no}</b> <span className="ra-name">{j.customer_name || 'Customer'}</span></div>
          <span className="ra-ago">ordered {hm(j.created_at)}</span>
        </div>
        <div className="ra-steps">{steps.map((s, i) => <div key={s.k} className={`ra-step ${s.done ? 'on' : ''}`}><span>{s.done ? '✓' : i + 1}</span>{s.label}</div>)}</div>
        <div className={`ra-pay ${j.to_collect > 0 ? 'cod' : 'paid'}`} data-testid="rider-pay">
          {j.to_collect > 0 ? ((paidBy[j.ticket_id] || 'cash') === 'cash' ? <>💵 COLLECT <b>Rs {money(j.to_collect)}</b> CASH</> : <>📱 Rs <b>{money(j.to_collect)}</b> — {paidBy[j.ticket_id] === 'card' ? 'CARD' : 'PAID ONLINE'}</>) : <>✓ PAID ({j.payment}) — collect nothing</>}
        </div>
        {j.to_collect > 0 && d && d.payAccounts.length > 0 && (
          <details className="ra-items" data-testid="rider-accounts"><summary>📱 Customer wants to pay online? Show the shop’s accounts</summary>
            {d.payAccounts.map((a, n) => (
              <div key={n} className="ra-item" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ flex: 1 }}><b>{kindLabel(a.kind)}{a.bank ? ` · ${a.bank}` : ''}</b><div style={{ fontSize: 15, fontWeight: 800, letterSpacing: .3 }}>{a.number}</div><div style={{ fontSize: 12, color: '#475569' }}>{a.title}</div></div>
                <button type="button" className="ra-note" onClick={() => { navigator.clipboard?.writeText(a.number).then(() => toast.success('Number copied')).catch(() => {}) }}>Copy</button>
              </div>
            ))}
            {j.customer_phone && <a className="ra-btn" style={{ background: '#16a34a', marginTop: 8, display: 'block', textAlign: 'center' }} target="_blank" rel="noreferrer" data-testid="rider-send-accounts"
              href={`https://wa.me/${waNumber(j.customer_phone)}?text=${encodeURIComponent(payMessage(d.payAccounts, d.shopName || 'the restaurant', j.to_collect, j.ticket_no))}`}>💬 Send accounts to the customer on WhatsApp</a>}
          </details>
        )}
        <div className="ra-addr">📍 {j.delivery_address || 'No address — call the customer'}
          <div style={{ marginTop: 3 }}>{j.location ? <span className="ra-tag ok">exact location ✓</span> : <span className="ra-tag warn">no pin yet</span>}
            {!j.location && <button className="ra-link" onClick={async () => { const r = await locationLink(j.ticket_id); if (r.success && r.data.whatsapp) window.open(r.data.whatsapp, '_blank'); else toast.error(r.success ? 'No phone number on this order' : r.message) }}>ask on WhatsApp</button>}</div>
        </div>
        <div className="ra-btns">
          <a href={mapUrl(j)} target="_blank" rel="noreferrer" className="ra-btn" style={{ background: '#2563eb' }} data-testid="rider-map">🗺️ Navigate</a>
          <a href={`tel:${j.customer_phone}`} className="ra-btn" style={{ background: '#475569' }}>📞 Call</a>
          {j.whatsapp && <a href={j.stage === 'out' && j.arrived ? j.arrived : j.whatsapp} target="_blank" rel="noreferrer" className="ra-btn" style={{ background: '#16a34a' }}>{j.stage === 'out' ? '💬 I’ve arrived' : '💬 WhatsApp'}</a>}
        </div>
        <details className="ra-items"><summary>{j.items.reduce((a, i) => a + i.qty, 0)} items — tap to check the bag</summary>
          {j.items.map((i, n) => <div key={n} className="ra-item"><b>{i.qty}×</b> {i.name}{i.note && <em> — {i.note}</em>}</div>)}
        </details>
        {j.stage !== 'out' ? (
          <>
            <div className={`ra-kitchen ${ready ? 'ok' : ''}`}>{ready ? '✅ Food is ready — collect it from the counter' : j.stage === 'unsent' ? '📝 Order still being taken at the counter' : '⏳ Kitchen is still preparing'}</div>
            <button className="ra-big" style={{ background: ready ? '#f59e0b' : '#94a3b8' }} disabled={busy} data-testid="rider-picked"
              onClick={() => { if (!ready && !confirm('The kitchen has not marked this ready yet. Did you really pick it up?')) return; step(j, 'picked') }}>🛵 I picked it up — on my way</button>
          </>
        ) : (
          <div className="ra-deliver">
            {j.to_collect > 0 && (
              <div className="ra-how" role="radiogroup" aria-label="How did the customer pay?">
                {([['cash', '💵 Cash'], ['easypaisa', '📱 Easypaisa'], ['jazzcash', '📱 JazzCash'], ['bank', '🏦 Bank / Raast'], ['card', '💳 Card'], ['other', '📲 Other app']] as const).map(([k, l]) => (
                  <button key={k} type="button" role="radio" aria-checked={(paidBy[j.ticket_id] || 'cash') === k} className={`ra-note ${(paidBy[j.ticket_id] || 'cash') === k ? 'on' : ''}`} data-testid={`rider-paid-${k}`} onClick={() => setPaidBy({ ...paidBy, [j.ticket_id]: k })}>{l}</button>
                ))}
              </div>
            )}
            {j.to_collect > 0 && (paidBy[j.ticket_id] || 'cash') !== 'cash' && (
              <div data-testid="rider-online">
                <div className="ra-change" style={{ background: '#ecfdf5', color: '#065f46' }} data-testid="rider-online-note">
                  {paidBy[j.ticket_id] === 'card' ? 'Card payment' : 'Paid to the shop’s account'} — check the customer’s {paidBy[j.ticket_id] === 'card' ? 'card slip' : 'payment message / screenshot'} and write it below. Nothing to hand in.
                </div>
                <label style={{ fontWeight: 700, fontSize: 13 }} htmlFor={`tid-${j.ticket_id}`}>{paidBy[j.ticket_id] === 'card' ? 'Slip / approval number' : 'Transaction ID (TID)'}</label>
                <input id={`tid-${j.ticket_id}`} className="form-control input-lg" autoComplete="off" placeholder={paidBy[j.ticket_id] === 'card' ? 'e.g. 004512' : 'e.g. 41850032761'} value={tid[j.ticket_id] ?? ''} onChange={e => setTid({ ...tid, [j.ticket_id]: e.target.value })} data-testid="rider-tid" />
                <label style={{ fontWeight: 700, fontSize: 13, marginTop: 6 }} htmlFor={`amt-${j.ticket_id}`}>Amount paid (Rs)</label>
                <input id={`amt-${j.ticket_id}`} type="number" inputMode="decimal" className="form-control input-lg" placeholder={String(j.to_collect)} value={onlineAmt[j.ticket_id] ?? ''} onChange={e => setOnlineAmt({ ...onlineAmt, [j.ticket_id]: e.target.value })} data-testid="rider-online-amount" />
                {onlineAmt[j.ticket_id] && Number(onlineAmt[j.ticket_id]) < j.to_collect && <div className="ra-change short">Short by Rs {money(j.to_collect - Number(onlineAmt[j.ticket_id]))} — the shop will see this</div>}
              </div>
            )}
            {j.to_collect > 0 && (paidBy[j.ticket_id] || 'cash') === 'cash' && (
              <>
                <label style={{ fontWeight: 700, fontSize: 13 }}>Customer gave (Rs)</label>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '4px 0' }}>
                  {quickNotes(j.to_collect).map(v => <button key={v} className={`ra-note ${Number(g) === v ? 'on' : ''}`} data-testid="rider-note-btn" onClick={() => setGiven({ ...given, [j.ticket_id]: String(v) })}>{money(v)}</button>)}
                </div>
                <input type="number" inputMode="decimal" className="form-control input-lg" placeholder={String(j.to_collect)} value={g ?? ''} onChange={e => setGiven({ ...given, [j.ticket_id]: e.target.value })} aria-label="Cash the customer gave" data-testid="rider-cash-input" />
                {c.change > 0 && <div className="ra-change" data-testid="rider-change">Give back <b>Rs {money(c.change)}</b></div>}
                {c.short > 0 && <div className="ra-change short">Short by Rs {money(c.short)} — the shop will see this</div>}
              </>
            )}
            <button className="ra-big" style={{ background: '#16a34a' }} disabled={busy} data-testid="rider-delivered"
              onClick={() => {
                const m = paidBy[j.ticket_id] || 'cash'
                if (j.to_collect > 0 && m !== 'cash' && (tid[j.ticket_id] || '').trim().length < 4) { toast.error(m === 'card' ? 'Write the card slip / approval number' : 'Write the transaction ID from the customer’s payment message'); return }
                step(j, 'delivered', j.to_collect > 0 && m !== 'cash' ? { method: m, ref: tid[j.ticket_id], amount: onlineAmt[j.ticket_id] ? Number(onlineAmt[j.ticket_id]) : j.to_collect } : { method: 'cash', given: j.to_collect > 0 ? (g === undefined || g === '' ? j.to_collect : Number(g)) : 0 })
              }}>
              ✓ Delivered{j.to_collect > 0 ? ((paidBy[j.ticket_id] || 'cash') === 'cash' ? ` — got Rs ${money(c.collected)}` : ` — ${paidBy[j.ticket_id] === 'card' ? 'card' : 'paid online'}`) : ''}
            </button>
            <button className="ra-link" style={{ display: 'block', margin: '8px auto 0', color: '#b91c1c' }} data-testid="rider-return" onClick={() => setReturning(j)}>Couldn’t deliver?</button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="ra-wrap" data-testid="rider-app">
      <style>{CSS}</style>
      <div className="ra-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1 }}><div style={{ fontSize: 12, opacity: .8 }}>Rider <span data-testid="live-badge" data-live={live ? '1' : '0'} style={{ color: live ? '#86efac' : '#cbd5e1' }}>{liveLabel(live).text}</span></div><div style={{ fontSize: 19, fontWeight: 800 }}>🛵 {d.me.name}</div></div>
          <button className={`ra-duty ${onDuty ? 'on' : ''}`} disabled={busy} onClick={() => duty(!onDuty)} data-testid="rider-duty" aria-pressed={onDuty}>
            <span className="ra-knob" />{onDuty ? 'ON DUTY' : 'OFF DUTY'}
          </button>
        </div>
        <div className="ra-stats">
          <div><b data-testid="rider-today">{d.today.delivered}</b><span>delivered today</span></div>
          <div><b>{d.today.avgMins ? `${d.today.avgMins}m` : '—'}</b><span>avg trip</span></div>
          <div className={d.cashToHandIn > 0 ? 'cash' : ''}><b data-testid="rider-cash">Rs {money(d.cashToHandIn)}</b><span>cash to hand in</span></div>
        </div>
        {onDuty && <div className="ra-gps">{gps === 'on' ? '📍 Sharing your location with the shop' : gps === 'denied' ? '⚠ Location is blocked — allow location for this site so the shop can see you' : gps === 'none' ? 'This phone cannot share location' : '📍 Getting your location…'}</div>}
      </div>
      {!onDuty && <div className="ra-off">You are <b>off duty</b>. Turn <b>ON DUTY</b> when you start your shift so the shop can give you deliveries.</div>}
      <div className="ra-tabs">
        <button className={tab === 'active' ? 'on' : ''} onClick={() => setTab('active')}>My deliveries ({d.jobs.length})</button>
        <button className={tab === 'today' ? 'on' : ''} onClick={() => setTab('today')}>Today ({d.history.length})</button>
      </div>
      {tab === 'active' ? (
        d.jobs.length ? d.jobs.map(jobCard) : <div className="ra-empty">No deliveries right now.<br /><small>New ones appear here with a sound. Keep this page open.</small></div>
      ) : (
        <div className="ra-hist">
          {d.history.length === 0 && <div className="ra-empty">Nothing yet today.</div>}
          {d.history.map(j => (
            <div key={j.ticket_id} className="ra-hrow">
              <div><b>#{j.ticket_no}</b> {j.customer_name}<div style={{ fontSize: 12, color: '#64748b' }}>{j.stage === 'returned' ? `↩ came back: ${j.issue}` : `${hm(j.picked_at)} → ${hm(j.delivered_at)}`}</div></div>
              <span style={{ fontWeight: 700, color: j.stage === 'returned' ? '#b91c1c' : undefined }}>{j.stage === 'returned' ? 'Returned' : j.cash_collected > 0 ? `Rs ${money(j.cash_collected)}` : (j as any).door ? `${(j as any).door.method === 'card' ? 'Card' : 'Online'} Rs ${money((j as any).door.amount)} · TID ${(j as any).door.ref}` : 'paid'}</span>
            </div>
          ))}
        </div>
      )}
      {d.shopPhone && <a href={`tel:${d.shopPhone}`} className="ra-shop">📞 Call the shop</a>}

      {returning && (
        <div className="ra-modal" onClick={() => setReturning(null)}>
          <div className="ra-sheet" onClick={e => e.stopPropagation()} data-testid="rider-return-sheet">
            <h4 style={{ marginTop: 0 }}>Why couldn’t you deliver #{returning.ticket_no}?</h4>
            {REASONS.map(r => <button key={r} className="ra-reason" disabled={busy} data-testid="rider-reason" onClick={() => step(returning, 'returned', { reason: r })}>{r}</button>)}
            <button className="ra-link" style={{ display: 'block', margin: '10px auto 0' }} onClick={() => setReturning(null)}>Cancel — I will deliver it</button>
          </div>
        </div>
      )}
    </div>
  )
}

const CSS = `
.ra-wrap{max-width:560px;margin:0 auto;padding-bottom:30px}
.ra-top{background:linear-gradient(135deg,#0f172a,#1e3a8a);color:#fff;border-radius:16px;padding:14px;margin-bottom:12px}
.ra-duty{border:none;border-radius:999px;background:#475569;color:#fff;font-weight:800;padding:8px 14px 8px 8px;display:flex;align-items:center;gap:8px;font-size:13px;min-height:44px}
.ra-duty.on{background:#16a34a}.ra-knob{width:26px;height:26px;border-radius:50%;background:#fff;display:inline-block}
.ra-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}
.ra-stats div{background:rgba(255,255,255,.1);border-radius:10px;padding:8px;text-align:center;display:flex;flex-direction:column}.ra-stats b{font-size:18px}.ra-stats span{font-size:11px;opacity:.85}
.ra-stats .cash{background:#facc15;color:#422006}
.ra-gps{font-size:12px;opacity:.9;margin-top:8px}
.ra-off{background:#f1f5f9;border-radius:12px;padding:12px;margin-bottom:12px;font-size:14px}
.ra-tabs{display:flex;gap:6px;margin-bottom:10px}.ra-tabs button{flex:1;border:none;background:#e2e8f0;border-radius:10px;padding:10px;font-weight:700}.ra-tabs button.on{background:#0f172a;color:#fff}
.ra-empty{text-align:center;color:#64748b;padding:34px 10px}
.ra-job{background:#fff;border-radius:16px;padding:14px;margin-bottom:14px;box-shadow:0 2px 10px rgba(0,0,0,.08)}
.ra-job.fresh{animation:raFlash 1s 5}@keyframes raFlash{50%{box-shadow:0 0 0 5px #facc15}}
.ra-jhead{display:flex;justify-content:space-between;align-items:baseline}.ra-name{font-size:16px;font-weight:600}.ra-ago{font-size:12px;color:#64748b}
.ra-steps{display:flex;gap:4px;margin:10px 0}
.ra-step{flex:1;font-size:11px;text-align:center;color:#94a3b8;display:flex;flex-direction:column;align-items:center;gap:3px}
.ra-step span{width:24px;height:24px;border-radius:50%;background:#e2e8f0;display:flex;align-items:center;justify-content:center;font-weight:800;color:#64748b}
.ra-step.on{color:#15803d;font-weight:700}.ra-step.on span{background:#16a34a;color:#fff}
.ra-pay{border-radius:12px;padding:10px 12px;font-size:16px;font-weight:700;text-align:center;margin-bottom:8px}.ra-pay.cod{background:#fef3c7;color:#78350f}.ra-pay.paid{background:#dcfce7;color:#166534}.ra-pay b{font-size:20px}
.ra-addr{font-size:15px;color:#1e293b;margin-bottom:10px}
.ra-tag{font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 8px}.ra-tag.ok{background:#dcfce7;color:#166534}.ra-tag.warn{background:#fef3c7;color:#92400e}
.ra-link{background:none;border:none;color:#2563eb;font-weight:600;font-size:13px;text-decoration:underline;padding:4px}
.ra-btns{display:flex;gap:8px;margin-bottom:10px}
.ra-btn{flex:1;min-height:48px;border-radius:12px;color:#fff !important;font-weight:800;font-size:15px;display:flex;align-items:center;justify-content:center;text-decoration:none !important}
.ra-items{background:#f8fafc;border-radius:10px;padding:8px 10px;margin-bottom:10px;font-size:14px}.ra-items summary{font-weight:700;cursor:pointer}.ra-item{padding:3px 0}.ra-item em{color:#7c3aed}
.ra-kitchen{border-radius:10px;padding:8px 10px;margin-bottom:8px;background:#fff7ed;color:#9a3412;font-weight:700;font-size:14px}.ra-kitchen.ok{background:#dcfce7;color:#166534}
.ra-big{width:100%;min-height:56px;border:none;border-radius:14px;color:#fff;font-weight:800;font-size:17px}
.ra-big:disabled{opacity:.6}
.ra-note{border:2px solid #cbd5e1;background:#fff;border-radius:10px;padding:8px 12px;font-weight:800;font-size:15px}.ra-note.on{border-color:#16a34a;background:#dcfce7}.ra-how{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px}
.ra-change{background:#dbeafe;color:#1e3a8a;border-radius:10px;padding:8px 10px;margin:8px 0;font-size:16px;text-align:center}.ra-change.short{background:#fee2e2;color:#991b1b}
.ra-deliver .ra-big{margin-top:8px}
.ra-hist{background:#fff;border-radius:14px;padding:6px 12px}.ra-hrow{display:flex;justify-content:space-between;align-items:center;padding:10px 0;border-bottom:1px solid #f1f5f9;font-size:14px}
.ra-shop{display:block;text-align:center;margin-top:16px;font-weight:700}
.ra-modal{position:fixed;inset:0;background:rgba(15,23,42,.5);z-index:2000;display:flex;align-items:flex-end;justify-content:center}
.ra-sheet{background:#fff;border-radius:18px 18px 0 0;padding:18px;width:100%;max-width:560px}
.ra-reason{display:block;width:100%;text-align:left;border:1px solid #e2e8f0;background:#fff;border-radius:12px;padding:14px;margin-bottom:8px;font-weight:600;font-size:15px}
`
