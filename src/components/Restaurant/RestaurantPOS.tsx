'use client'
// Tables & orders screen (counter) and Waiter app (phone). Same screens; the waiter version can't take payment.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import PrintReceipt from '../Print/PrintReceipt'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import { TileGrid, KeypadPopup, quickCash } from '../shared/TouchMode'
import {
  getRiders, assignRider, locationLink, type Rider,
  mergeTickets, markServed, getFloor, getMenu, getTicket, openTicket, addItem, addScaleItem, scaleLabelsOn, setItem, voidItem, updateTicket, sendKot, billTicket, cancelTicket,
  type Floor, type MenuItem, type Ticket,
} from './actions'
import { printKot, printPreBill } from './print'
import { useSession } from 'next-auth/react'
import { hasPermission } from '@/lib/clientPermissions'
import { useRestaurantLive, liveLabel } from '@/lib/realtime/useRestaurantLive'

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const mins = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
const TYPE: Record<string, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery' }

const CSS = `
.rp{font-family:'Segoe UI',system-ui,sans-serif}
.rp-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px}
.rp-btn{border:none;border-radius:12px;padding:12px 18px;font-size:15px;font-weight:700;min-height:48px;touch-action:manipulation}
.rp-btn:disabled{opacity:.5}
.rp-pri{background:#4f46e5;color:#fff}.rp-ok{background:#16a34a;color:#fff}.rp-warn{background:#f59e0b;color:#fff}.rp-red{background:#dc2626;color:#fff}.rp-light{background:#eef2ff;color:#3730a3}.rp-grey{background:#f3f4f6;color:#374151}
.rp-areas{display:flex;gap:6px;overflow-x:auto;margin-bottom:10px}
.rp-tables{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:12px}
.rp-table{border-radius:16px;min-height:110px;border:2px solid #d1d5db;background:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-weight:700;touch-action:manipulation;padding:8px}
.rp-table .nm{font-size:22px}.rp-table .sub{font-size:12px;font-weight:600;color:#6b7280}
.rp-table.busy{background:#fef3c7;border-color:#f59e0b}.rp-table.busy .amt{font-size:16px;color:#92400e}
.rp-table.pending{box-shadow:0 0 0 3px #ef4444 inset}
.rp-others{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;margin-top:6px}
.rp-card{border-radius:12px;border:1px solid #e5e7eb;background:#fff;padding:10px 12px;text-align:left;touch-action:manipulation}
.rp-tk{display:flex;gap:12px;height:calc(100vh - 150px);min-height:520px}
.rp-menu{flex:1.3;min-width:0;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.rp-side{flex:1;min-width:300px;display:flex;flex-direction:column;border:1px solid #e5e7eb;border-radius:12px;background:#fff;overflow:hidden}
.rp-head{padding:10px 12px;border-bottom:1px solid #e5e7eb;background:#f8fafc}
.rp-items{flex:1;overflow-y:auto}
.rp-it{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid #f1f5f9}
.rp-it .q{display:flex;align-items:center;gap:4px}
.rp-it .q button{width:40px;height:40px;border-radius:10px;border:1px solid #d1d5db;background:#fff;font-size:20px;font-weight:700}
.rp-it.sent{background:#f0fdf4}.rp-it.void{opacity:.45;text-decoration:line-through}
.rp-foot{border-top:1px solid #e5e7eb;padding:10px;display:grid;grid-template-columns:1fr 1fr;gap:8px}
.rp-total{display:flex;justify-content:space-between;font-size:22px;font-weight:800;padding:8px 12px;border-top:2px solid #e5e7eb}
.rp-amount{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:52px;border:2px solid #d1d5db;background:#fff;border-radius:10px;padding:0 12px;font-size:20px;font-weight:800;cursor:pointer;touch-action:manipulation}.rp-amount i{font-size:14px;color:#4b5563}
.rp-modal{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:2000;display:flex;align-items:center;justify-content:center;padding:12px}
.rp-dialog{background:#fff;border-radius:16px;width:100%;max-width:440px;max-height:95vh;overflow:auto;padding:16px}
.rp-dialog input,.rp-dialog select,.rp-dialog textarea{width:100%;height:46px;font-size:16px;border:1px solid #d1d5db;border-radius:10px;padding:0 10px;margin-bottom:8px}
.rp-dialog textarea{height:70px;padding:8px}
.rp-pm{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-bottom:8px}
.rp-pm button{height:48px;border-radius:10px;border:2px solid #e5e7eb;background:#fff;font-weight:700}
.rp-pm button.on{border-color:#4f46e5;background:#eef2ff}
.rp-tabs{display:none}
@media (max-width: 820px){
  .rp-tk{flex-direction:column;height:auto}
  .rp-menu{height:60vh;flex:none}
  .rp-side{min-width:0}
  .rp-tk.show-menu .rp-side,.rp-tk.show-order .rp-menu{display:none}
  .rp-tabs{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:8px}
  .rp-tables{grid-template-columns:repeat(3,1fr)}
  .rp-bar{gap:6px}
  .rp-bar .rp-btn{min-height:40px;padding:8px 10px;font-size:13px}
  .rp-bar > span{margin-left:0 !important;width:100%}
}
`

export default function RestaurantPOS({ mode = 'counter' }: { mode?: 'counter' | 'waiter' }) {
  const waiter = mode === 'waiter'
  const { data: session } = useSession()
  const canPay = !waiter && hasPermission(session, 'action:restaurant-pay', 'admin')
  const canVoid = hasPermission(session, 'action:restaurant-void', 'admin')
  const [floor, setFloor] = useState<Floor | null>(null)
  const [menu, setMenu] = useState<MenuItem[]>([])
  const [area, setArea] = useState<number | 'all'>('all')
  const [ticket, setTicket] = useState<Ticket | null>(null)
  const [currency, setCurrency] = useState('Rs')
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<null | 'takeaway' | 'delivery' | 'pay' | 'info' | 'cancel' | 'move' | 'merge' | { note: number }>(null)
  const [pane, setPane] = useState<'menu' | 'order'>('menu')
  const [receipt, setReceipt] = useState<any>(null)
  // weighing-scale labels (sweets / meat sold by weight): a scan box over the menu when switched on in Settings
  const [scaleOn, setScaleOn] = useState(false)
  const [scanCode, setScanCode] = useState('')
  useEffect(() => { scaleLabelsOn().then(setScaleOn) }, [])

  const loadFloor = useCallback(async () => {
    const r = await getFloor(); if (r.success) setFloor(r.data); else toast.error(r.message)
  }, [])
  useEffect(() => {
    loadFloor()
    getMenu().then(r => { if (r.success) setMenu(r.data) })
    fetchCurrency().then(d => { if (d?.currency) setCurrency(d.currency) })
  }, [loadFloor])
  // live: tables and the open order update when the kitchen, another waiter or the counter changes them
  const ticketRef = useRef<Ticket | null>(null); ticketRef.current = ticket
  const busyRef = useRef(false); busyRef.current = busy
  const refresh = useCallback(async () => {
    loadFloor()
    const cur = ticketRef.current
    if (cur && !busyRef.current) { const r = await getTicket(cur.ticket_id); if (r.success && ticketRef.current?.ticket_id === cur.ticket_id && !busyRef.current) setTicket(r.data) }
  }, [loadFloor])
  const isLive = useRestaurantLive(['floor'], refresh, undefined, ticket?.ticket_id)

  const run = async <T,>(p: Promise<{ success: true; data: T } | { success: false; message: string }>, ok?: (d: T) => void) => {
    setBusy(true)
    try { const r = await p; if (r.success) { ok?.(r.data); return r.data } toast.error(r.message); return null } finally { setBusy(false) }
  }
  const openT = async (id: number) => { await run(getTicket(id), setTicket); setPane('menu') }
  const closeT = () => { setTicket(null); loadFloor() }

  const onTable = async (table_id: number) => {
    await run(openTicket({ order_type: 'dine_in', table_id }), id => openT(id))
  }

  // ── payment ──
  useEffect(() => { if (receipt) { const t = setTimeout(() => document.getElementById('hiddenPrintBtn')?.click(), 100); return () => clearTimeout(t) } }, [receipt])

  const receiptEl = receipt ? <PrintReceipt key={receipt.orderNo} customer={{ customer_name: 'Walking Client' }} {...receipt} /> : null

  if (!floor) return <div className="rp" style={{ padding: 30, textAlign: 'center' }}><style>{CSS}</style><i className="fa fa-spinner fa-spin" /> Loading…</div>

  /* ═══════════════ floor ═══════════════ */
  if (!ticket) {
    const tables = floor.tables.filter(t => area === 'all' || t.area_id === area)
    return (
      <div className="rp" data-testid="rest-floor">
        <style>{CSS}</style>
        <div className="rp-bar">
          <span data-testid="live-badge" data-live={isLive ? '1' : '0'} title={liveLabel(isLive).title} style={{ fontSize: 12, fontWeight: 700, color: liveLabel(isLive).color, alignSelf: 'center' }}>{liveLabel(isLive).text}</span>
          <button className="rp-btn rp-pri" data-testid="new-takeaway" onClick={() => setDialog('takeaway')}><i className="fa fa-shopping-cart" /> Takeaway</button>
          <button className="rp-btn rp-warn" data-testid="new-delivery" onClick={() => setDialog('delivery')}><i className="fa fa-motorcycle" /> Delivery</button>
          <button className="rp-btn rp-grey" onClick={loadFloor}><i className="fa fa-refresh" /></button>
          <span style={{ marginLeft: 'auto', color: '#6b7280', fontSize: 13 }}>
            {floor.tables.filter(t => t.ticket).length}/{floor.tables.length} tables busy
          </span>
        </div>

        {floor.areas.length > 0 && (
          <div className="rp-areas">
            {[{ area_id: 'all' as const, name: 'All' }, ...floor.areas].map(a => (
              <button key={String(a.area_id)} className={`rp-btn ${area === a.area_id ? 'rp-pri' : 'rp-light'}`} onClick={() => setArea(a.area_id as any)}>{a.name}</button>
            ))}
          </div>
        )}

        {floor.tables.length === 0 ? (
          <div className="alert alert-info">No tables yet. {waiter ? 'Ask the manager to add tables.' : <>Add them in <a href="/dashboard/restaurant/setup">Restaurant → Tables Setup</a>.</>} You can still take Takeaway and Delivery orders.</div>
        ) : (
          <div className="rp-tables">
            {tables.map(t => (
              <button key={t.table_id} data-testid="rest-table" className={`rp-table ${t.ticket ? 'busy' : ''} ${t.ticket?.unsent ? 'pending' : ''}`} onClick={() => onTable(t.table_id)} disabled={busy}>
                <span className="nm">{t.name}</span>
                {t.ticket ? (
                  <>
                    <span className="amt">{currency} {money(t.ticket.total)}</span>
                    <span className="sub">{mins(t.ticket.since)} min · {t.ticket.waiter}</span>
                    {t.ticket.unsent > 0 && <span className="sub" style={{ color: '#dc2626' }}>{t.ticket.unsent} not sent</span>}
                    {t.ticket.ready > 0 && <span className="sub" style={{ color: '#16a34a' }} data-testid="table-ready">🔔 food ready</span>}
                  </>
                ) : <span className="sub">{t.seats} seats · free</span>}
              </button>
            ))}
          </div>
        )}

        {floor.others.length > 0 && (
          <>
            <h4 style={{ marginTop: 22 }}>Takeaway & delivery (open)</h4>
            <div className="rp-others">
              {floor.others.map(o => (
                <button key={o.ticket_id} className="rp-card" data-testid="open-ticket" onClick={() => openT(o.ticket_id)}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><strong>#{o.ticket_no} {TYPE[o.order_type]}</strong><strong>{currency} {money(o.total)}</strong></div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>{o.customer_name || 'Walk-in'} {o.customer_phone} · {o.items} items · {mins(o.since)} min</div>
                </button>
              ))}
            </div>
          </>
        )}

        {receiptEl}
        {(dialog === 'takeaway' || dialog === 'delivery') && (
          <NewOrderDialog type={dialog} onClose={() => setDialog(null)} onCreate={async (d) => {
            await run(openTicket({ order_type: dialog, ...d }), id => { setDialog(null); openT(id) })
          }} />
        )}
      </div>
    )
  }

  /* ═══════════════ ticket ═══════════════ */
  const t = ticket
  const live = t.items.filter(i => !i.void)
  const pending = live.filter(i => !i.kot_id).length
  const send = async () => {
    const r = await run(sendKot(t.ticket_id))
    if (r) { setTicket(r.ticket); toast.success(`KOT #${r.kot.kot_no} sent to the kitchen`); printKot(r.kot) }
  }

  return (
    <div className="rp" data-testid="rest-ticket">
      <style>{CSS}</style>
      <div className="rp-bar">
        <button className="rp-btn rp-grey" onClick={closeT} data-testid="back-to-floor"><i className="fa fa-arrow-left" /> Tables</button>
        <strong style={{ fontSize: 18 }}>#{t.ticket_no} · {TYPE[t.order_type]}{t.table ? ` · Table ${t.table}` : ''}</strong>
        {t.order_type !== 'dine_in' && <span style={{ color: '#6b7280' }}>{t.customer_name} {t.customer_phone}</span>}
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {t.order_type === 'dine_in' && <button className="rp-btn rp-light" onClick={() => setDialog('move')}><i className="fa fa-exchange" /> Move</button>}
          <button className="rp-btn rp-light" data-testid="merge-btn" onClick={() => setDialog('merge')}><i className="fa fa-compress" /> Merge</button>
          <button className="rp-btn rp-light" onClick={() => setDialog('info')}><i className="fa fa-user" /> {t.order_type === 'delivery' ? 'Delivery' : 'Details'}</button>
          <button className="rp-btn rp-light" style={{ color: '#dc2626' }} onClick={() => setDialog('cancel')}><i className="fa fa-times" /> Cancel</button>
        </span>
      </div>

      <div className="rp-tabs">
        <button className={`rp-btn ${pane === 'menu' ? 'rp-pri' : 'rp-light'}`} onClick={() => setPane('menu')}>Menu</button>
        <button className={`rp-btn ${pane === 'order' ? 'rp-pri' : 'rp-light'}`} onClick={() => setPane('order')} data-testid="order-pane">Order ({live.length}) · {currency} {money(t.total)}</button>
      </div>

      <div className={`rp-tk show-${pane}`}>
        <div className="rp-menu">
          {scaleOn && (
            <form onSubmit={async e => {
              e.preventDefault()
              const code = scanCode.trim(); if (!code) return
              setScanCode('')
              const r = await addScaleItem(t.ticket_id, code)
              if (r.success) { setTicket(r.data.ticket); toast.success(r.data.added) } else toast.error(r.message)
            }} style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
              <input value={scanCode} onChange={e => setScanCode(e.target.value.replace(/\s/g, ''))} placeholder="Scan a scale label (weighed items)…" inputMode="numeric"
                aria-label="Scan a scale label" data-testid="rp-scale-scan" style={{ flex: 1, height: 44, border: '1px solid #d1d5db', borderRadius: 10, padding: '0 12px', fontSize: 15 }} />
              <button type="submit" className="rp-btn rp-light"><i className="fa fa-balance-scale" /> Add</button>
            </form>
          )}
          <TileGrid items={menu.map(m => ({ id: m.id, name: m.name, price: m.price, category: m.category, code: m.code, image: m.image }))} currency={currency} showStock={false} height="100%"
            onPick={async (id) => { const d = await run(addItem(t.ticket_id, id)); if (d) setTicket(d) }} />
        </div>

        <div className="rp-side">
          <div className="rp-head" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: '#6b7280' }}>
            <span>{t.waiter} · {mins(t.created_at)} min{t.guests ? ` · ${t.guests} guests` : ''}</span>
            <span>{t.kots.length ? <>KOT {t.kots.map(k => <span key={k.kot_id} style={{ marginLeft: 4, color: k.served_at ? '#6b7280' : k.ready_at ? '#16a34a' : undefined, fontWeight: k.ready_at && !k.served_at ? 700 : 400 }}>#{k.kot_no}{k.served_at ? ' served' : k.ready_at ? ' ✓ready' : ' cooking'}</span>)}</> : 'Nothing sent yet'}</span>
          </div>
          {t.order_type !== 'delivery' && t.kots.some(k => k.ready_at && !k.served_at) && (
            <div style={{ background: '#dcfce7', color: '#166534', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }} data-testid="food-ready-bar">
              🔔 Food is ready in the kitchen
              <button className="btn btn-success btn-sm" style={{ marginLeft: 'auto' }} data-testid="mark-served" onClick={async () => { const d = await run(markServed(t.ticket_id)); if (d) { setTicket(d); toast.success('Marked as served') } }}>✓ Served</button>
            </div>
          )}
          <div className="rp-items" data-testid="ticket-items">
            {t.items.length === 0 && <div style={{ padding: 30, textAlign: 'center', color: '#9ca3af' }}>Tap items on the menu to add them</div>}
            {t.items.map(i => (
              <div key={i.item_id} className={`rp-it ${i.kot_id ? 'sent' : ''} ${i.void ? 'void' : ''}`}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>{i.product_name}</div>
                  <div style={{ fontSize: 12, color: '#6b7280' }}>
                    {currency} {money(i.price)} {i.kot_id ? <span style={{ color: '#16a34a' }}>· sent</span> : <span style={{ color: '#dc2626' }}>· new</span>}
                    {i.note && <span style={{ color: '#7c3aed' }}> · {i.note}</span>}
                  </div>
                </div>
                {!i.kot_id && !i.void ? (
                  <div className="q">
                    <button onClick={async () => { const d = await run(setItem(i.item_id, { qty: i.qty - 1 })); if (d) setTicket(d) }}>−</button>
                    <strong style={{ minWidth: 26, textAlign: 'center' }}>{i.qty}</strong>
                    <button onClick={async () => { const d = await run(setItem(i.item_id, { qty: i.qty + 1 })); if (d) setTicket(d) }}>+</button>
                    <button title="Note for the kitchen" onClick={() => setDialog({ note: i.item_id })} style={{ fontSize: 14 }}><i className="fa fa-comment" /></button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <strong>{i.qty}×</strong>
                    {!i.void && canVoid && !t.kots.find(k => k.kot_id === i.kot_id)?.ready_at && !['out', 'delivered'].includes(t.delivery_status) && <button className="btn btn-xs btn-default" onClick={async () => { if (!confirm(`Void ${i.qty} × ${i.product_name}? It was already sent to the kitchen.`)) return; const d = await run(voidItem(i.item_id)); if (d) setTicket(d) }}>Void</button>}
                  </div>
                )}
                <strong style={{ minWidth: 70, textAlign: 'right' }}>{money(i.qty * i.price)}</strong>
              </div>
            ))}
          </div>
          {t.service > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 12px' }} data-testid="service-line"><span>Service charge {t.service_pct}%</span><span>{money(t.service)}</span></div>}
          {t.delivery_charge > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 12px' }}><span>Delivery charge</span><span>{money(t.delivery_charge)}</span></div>}
          <div className="rp-total"><span>Total</span><span data-testid="ticket-total">{currency} {money(t.total)}</span></div>
          <div className="rp-foot" style={!canPay ? { gridTemplateColumns: '1fr' } : undefined}>
            <button className="rp-btn rp-warn" data-testid="send-kot" disabled={busy || !pending} onClick={send}><i className="fa fa-fire" /> Send to kitchen{pending ? ` (${pending})` : ''}</button>
            {!waiter && <button className="rp-btn rp-light" disabled={!live.length} onClick={() => printPreBill(t, currency)}><i className="fa fa-file-text-o" /> Print bill</button>}
            {canPay && <button className="rp-btn rp-ok" data-testid="pay" style={{ gridColumn: '1 / -1', fontSize: 20 }} disabled={busy || !live.length} onClick={() => { if (pending && !confirm(`${pending} item(s) were not sent to the kitchen. Take payment anyway?`)) return; setDialog('pay') }}><i className="fa fa-money" /> Pay {currency} {money(t.total)}</button>}
          </div>
        </div>
      </div>

      {dialog === 'pay' && <PayDialog total={t.total} service={t.service} currency={currency} onClose={() => setDialog(null)} onPay={async (p) => {
        const r = await run(billTicket(t.ticket_id, p))
        if (!r) return
        setDialog(null)
        toast.success(`Paid — sale ${r.order.order_number ?? r.order.order_no}`)
        setReceipt({
          cart: r.ticket.items.filter(i => !i.void).map(i => ({ product_name: i.product_name, qty: i.qty, price: i.price, taxAmount: 0 })),
          subtotal: Number(r.order.sub_total), discount: Number(r.order.discount_amount), grandTotal: Number(r.order.grand_total),
          paidAmount: p.paid, changeAmount: Math.max(0, p.paid - Number(r.order.grand_total)), orderNo: r.order.order_number ?? r.order.order_no, orderDate: r.order.order_date,
          fiscalNumber: r.fbr?.invoice_number ?? null, fiscalPending: Boolean(r.fbr && !r.fbr.invoice_number), fiscalAuthority: r.fbr?.authority ?? 'FBR',
        })
        setTicket(null); loadFloor()
      }} />}

      {dialog === 'info' && <InfoDialog t={t} onClose={() => setDialog(null)} onSave={async (d) => {
        const { rider_user_id, ...rest } = d
        const x = await run(updateTicket(t.ticket_id, rest)); if (!x) return
        if (t.order_type === 'delivery' && (rider_user_id || null) !== (t.rider_user_id || null)) { const r = await assignRider(t.ticket_id, rider_user_id || null); if (!r.success) { toast.error(r.message); return } }
        const y = await getTicket(t.ticket_id); if (y.success) setTicket(y.data); setDialog(null)
      }} />}

      {dialog === 'merge' && floor && (
        <Modal title="Merge another order into this one" onClose={() => setDialog(null)}>
          <p className="text-muted">Its items (and kitchen tickets) move here; that order closes.</p>
          <div className="rp-others">
            {[...floor.tables.filter(x => x.ticket && x.ticket.ticket_id !== t.ticket_id).map(x => ({ id: x.ticket!.ticket_id, label: `Table ${x.name}`, total: x.ticket!.total })),
              ...floor.others.filter(o => o.ticket_id !== t.ticket_id).map(o => ({ id: o.ticket_id, label: `#${o.ticket_no} ${TYPE[o.order_type]} ${o.customer_name}`, total: o.total }))].map(o => (
              <button key={o.id} className="rp-card" data-testid="merge-option" onClick={async () => { if (!confirm(`Merge ${o.label} into this order?`)) return; const d = await run(mergeTickets(t.ticket_id, o.id)); if (d) { setTicket(d); setDialog(null); loadFloor(); toast.success('Orders merged') } }}>
                <strong>{o.label}</strong><div>{currency} {money(o.total)}</div>
              </button>
            ))}
          </div>
        </Modal>
      )}

      {dialog === 'move' && floor && (
        <Modal title="Move to table" onClose={() => setDialog(null)}>
          <div className="rp-tables" style={{ gridTemplateColumns: 'repeat(3,1fr)' }}>
            {floor.tables.filter(x => !x.ticket).map(x => (
              <button key={x.table_id} className="rp-table" onClick={async () => { const d = await run(updateTicket(t.ticket_id, { table_id: x.table_id })); if (d) { setTicket(d); setDialog(null); loadFloor() } }}><span className="nm">{x.name}</span></button>
            ))}
          </div>
        </Modal>
      )}

      {dialog === 'cancel' && (
        <CancelDialog onClose={() => setDialog(null)} onConfirm={async (reason) => { const ok = await run(cancelTicket(t.ticket_id, reason)); if (ok) { setDialog(null); closeT(); toast.success('Order cancelled') } }} />
      )}

      {dialog && typeof dialog === 'object' && 'note' in dialog && (() => {
        const it = t.items.find(x => x.item_id === dialog.note)
        return it ? <NoteDialog name={it.product_name} value={it.note} onClose={() => setDialog(null)} onSave={async (note) => { const d = await run(setItem(it.item_id, { note })); if (d) { setTicket(d); setDialog(null) } }} /> : null
      })()}

    </div>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="rp-modal" onClick={onClose}>
      <div className="rp-dialog" onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h4 style={{ margin: 0 }}>{title}</h4>
          <button className="rp-btn rp-grey" style={{ minHeight: 40, padding: '6px 12px' }} onClick={onClose}>✕</button>
        </div>
        {children}
      </div>
    </div>
  )
}

function NewOrderDialog({ type, onClose, onCreate }: { type: 'takeaway' | 'delivery'; onClose: () => void; onCreate: (d: { customer_name: string; customer_phone: string; delivery_address: string }) => void }) {
  const [d, setD] = useState({ customer_name: '', customer_phone: '', delivery_address: '' })
  return (
    <Modal title={type === 'delivery' ? 'New delivery order' : 'New takeaway order'} onClose={onClose}>
      <input placeholder="Customer name" value={d.customer_name} onChange={e => setD({ ...d, customer_name: e.target.value })} data-testid="cust-name" />
      <input placeholder="Phone" inputMode="tel" value={d.customer_phone} onChange={e => setD({ ...d, customer_phone: e.target.value })} data-testid="cust-phone" />
      {type === 'delivery' && <textarea placeholder="Delivery address" value={d.delivery_address} onChange={e => setD({ ...d, delivery_address: e.target.value })} data-testid="cust-address" />}
      <button className="rp-btn rp-pri" style={{ width: '100%' }} data-testid="create-order"
        onClick={() => { if (type === 'delivery' && (!d.customer_phone.trim() || !d.delivery_address.trim())) { toast.error('Phone and address are needed for delivery.'); return } onCreate(d) }}>Start order</button>
    </Modal>
  )
}

function InfoDialog({ t, onClose, onSave }: { t: Ticket; onClose: () => void; onSave: (d: any) => void }) {
  const [d, setD] = useState({ guests: t.guests, customer_name: t.customer_name, customer_phone: t.customer_phone, delivery_address: t.delivery_address, rider_user_id: t.rider_user_id || '', delivery_charge: t.delivery_charge, note: t.note })
  const [riders, setRiders] = useState<Rider[]>([])
  useEffect(() => { if (t.order_type === 'delivery') getRiders().then(r => r.success && setRiders(r.data)) }, [t.order_type])
  const askLocation = async () => { const r = await locationLink(t.ticket_id); if (!r.success) return toast.error(r.message); if (r.data.whatsapp) window.open(r.data.whatsapp, '_blank'); else { navigator.clipboard?.writeText(r.data.message).catch(() => {}); toast.info('No phone number — the message was copied, send it yourself.') } }
  return (
    <Modal title="Order details" onClose={onClose}>
      {t.order_type === 'dine_in' && <><label>Guests</label><input type="number" inputMode="numeric" value={d.guests} onChange={e => setD({ ...d, guests: Number(e.target.value) })} /></>}
      <label>Customer name</label><input value={d.customer_name} onChange={e => setD({ ...d, customer_name: e.target.value })} />
      <label>Phone</label><input inputMode="tel" value={d.customer_phone} onChange={e => setD({ ...d, customer_phone: e.target.value })} />
      {t.order_type === 'delivery' && <>
        <label>Address</label><textarea value={d.delivery_address} onChange={e => setD({ ...d, delivery_address: e.target.value })} />
        <div style={{ background: '#f0fdf4', borderRadius: 10, padding: 10, marginBottom: 8, fontSize: 14 }} data-testid="location-box">
          {t.location ? <>📍 <b>Exact location received</b> <a href={`https://www.google.com/maps?q=${t.location.lat},${t.location.lng}`} target="_blank" rel="noreferrer">open map</a></> : <>📍 No exact location yet.</>}
          <button type="button" className="rp-btn rp-ok" style={{ width: '100%', marginTop: 6, minHeight: 42 }} onClick={askLocation} data-testid="ask-location">Ask for location on WhatsApp</button>
        </div>
        <label>Rider</label>
        <select value={d.rider_user_id} onChange={e => setD({ ...d, rider_user_id: e.target.value })} data-testid="rider-select">
          <option value="">— not assigned —</option>
          {riders.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        {riders.length === 0 && <p style={{ fontSize: 12, color: '#6b7280', marginTop: -4 }}>No riders yet: add a staff login in Settings → Staff and tick <b>Rider App</b>.</p>}
        <label>Delivery charge</label><input type="number" inputMode="decimal" value={d.delivery_charge} onChange={e => setD({ ...d, delivery_charge: Number(e.target.value) })} data-testid="delivery-charge" />
      </>}
      <label>Note</label><input value={d.note} onChange={e => setD({ ...d, note: e.target.value })} />
      <button className="rp-btn rp-pri" style={{ width: '100%' }} onClick={() => onSave(d)} data-testid="save-info">Save</button>
    </Modal>
  )
}

function NoteDialog({ name, value, onClose, onSave }: { name: string; value: string; onClose: () => void; onSave: (n: string) => void }) {
  const [n, setN] = useState(value)
  const quick = ['Less spicy', 'Extra spicy', 'No onion', 'Well done', 'Pack separately', 'Extra sauce']
  return (
    <Modal title={`Note: ${name}`} onClose={onClose}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>{quick.map(q => <button key={q} className="rp-btn rp-light" style={{ minHeight: 40, padding: '6px 10px', fontSize: 13 }} onClick={() => setN(n ? `${n}, ${q}` : q)}>{q}</button>)}</div>
      <input value={n} onChange={e => setN(e.target.value)} placeholder="e.g. less spicy" />
      <button className="rp-btn rp-pri" style={{ width: '100%' }} onClick={() => onSave(n)}>Save note</button>
    </Modal>
  )
}

function CancelDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (r: string) => void }) {
  const [r, setR] = useState('')
  return (
    <Modal title="Cancel this order?" onClose={onClose}>
      <input placeholder="Reason (e.g. customer left)" value={r} onChange={e => setR(e.target.value)} />
      <button className="rp-btn rp-red" style={{ width: '100%' }} onClick={() => onConfirm(r)} data-testid="confirm-cancel">Cancel order</button>
    </Modal>
  )
}

function PayDialog({ total, service, currency, onClose, onPay }: { total: number; service: number; currency: string; onClose: () => void; onPay: (p: { payment_method: 'cash' | 'card' | 'easypaisa' | 'cheque'; discount: number; paid: number; waive_service?: boolean }) => void }) {
  const [waive, setWaive] = useState(false)
  const [method, setMethod] = useState<'cash' | 'card' | 'easypaisa' | 'cheque'>('cash')
  const [discount, setDiscount] = useState('')
  const [paid, setPaid] = useState('')
  // Discount and Cash received are tap-to-open: the keypad pops up beside the box (a keyboard types into it too)
  const [pad, setPad] = useState<'paid' | 'discount' | null>(null)
  const discRef = useRef<HTMLButtonElement>(null), cashRef = useRef<HTMLButtonElement>(null)
  const due = Math.max(0, Math.round((total - (waive ? service : 0) - Number(discount || 0)) * 100) / 100)
  const quick = useMemo(() => quickCash(due), [due])
  const paidNum = method === 'cash' ? Number(paid || 0) : due
  return (
    <Modal title={`Payment — ${currency} ${money(due)}`} onClose={onClose}>
      {service > 0 && <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}><input type="checkbox" style={{ width: 22, height: 22, margin: 0 }} checked={waive} onChange={e => setWaive(e.target.checked)} data-testid="waive-service" /> Remove service charge ({currency} {money(service)})</label>}
      <div className="rp-pm">
        {(['cash', 'card', 'easypaisa', 'cheque'] as const).map(m => <button key={m} className={method === m ? 'on' : ''} onClick={() => setMethod(m)}>{m === 'easypaisa' ? 'Wallet' : m[0].toUpperCase() + m.slice(1)}</button>)}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <div style={{ flex: 1 }}><label>Discount</label>
          <button type="button" ref={discRef} className="rp-amount" onClick={() => setPad('discount')} data-testid="pay-discount" aria-label="Discount — tap for keypad"
            style={{ borderColor: pad === 'discount' ? '#4f46e5' : undefined }}>
            <span>{discount ? `${currency} ${money(Number(discount))}` : '0'}</span><i className="fa fa-th" aria-hidden="true" />
          </button>
        </div>
        {method === 'cash' && <div style={{ flex: 1 }}><label>Cash received</label>
          <button type="button" ref={cashRef} className="rp-amount" onClick={() => setPad('paid')} data-testid="pay-cash" aria-label="Cash received — tap for keypad"
            style={{ borderColor: pad === 'paid' ? '#4f46e5' : undefined }}>
            <span style={{ color: paid ? undefined : '#6b7280' }}>{paid ? `${currency} ${money(Number(paid))}` : 'Tap to enter'}</span><i className="fa fa-th" aria-hidden="true" />
          </button>
        </div>}
      </div>
      {method === 'cash' && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          {quick.map(q => <button type="button" key={q} className="rp-btn rp-light" style={{ minHeight: 44, flex: '1 1 80px' }} onClick={() => setPaid(String(q))} data-testid="pay-quick">{q === Math.ceil(due) ? 'Exact' : money(q)}</button>)}
        </div>
      )}
      <KeypadPopup open={pad === 'paid'} title="Cash received" value={paid} onChange={setPaid} onClose={() => setPad(null)} total={due} currency={currency} quick={quick} anchor={cashRef} />
      <KeypadPopup open={pad === 'discount'} title="Discount" value={discount} onChange={setDiscount} onClose={() => setPad(null)} currency={currency} anchor={discRef} />
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 18, margin: '10px 0' }}>
        <span>Change</span><strong data-testid="pay-change">{currency} {money(Math.max(0, paidNum - due))}</strong>
      </div>
      <button className="rp-btn rp-ok" style={{ width: '100%', fontSize: 20 }} data-testid="confirm-pay"
        disabled={method === 'cash' && paidNum < due}
        onClick={() => onPay({ payment_method: method, discount: Number(discount || 0), paid: paidNum, waive_service: waive })}>Complete payment</button>
    </Modal>
  )
}
