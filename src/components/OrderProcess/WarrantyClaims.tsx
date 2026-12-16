'use client'
// Warranty Claims: faulty items brought back by customers. Received → Sent to company → Ready → Given back (or Refused).
// Print a claim slip for the customer, WhatsApp them when it is ready, replacement can come out of stock.
import React, { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { CreateClaim, ListClaims, UpdateClaim, GetClaim, GetWarrantyLine, type Claim, type WarrantyHit } from './actions/warranty'
import { CLAIM_STATUS_LABEL, CLAIM_ACTION_LABEL, type ClaimAction, type ClaimStatus } from '@/lib/warranty'
import { printElement } from '@/lib/printElement'

const dmy = (s: string | null) => (s ? new Date(s).toLocaleDateString('en-GB') : '')
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
const STATUS_COLOR: Record<ClaimStatus, string> = { received: '#2563eb', sent: '#7c3aed', ready: '#16a34a', returned: '#64748b', rejected: '#dc2626' }
const NEXT_LABEL: Record<ClaimStatus, string> = { received: '', sent: 'Sent to company', ready: 'Ready — tell customer', returned: 'Given back to customer', rejected: 'Refuse claim' }

function Overlay({ children, onClose, title }: { children: React.ReactNode; onClose: () => void; title: string }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.5)', zIndex: 2000, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '6vh 12px', overflow: 'auto' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 12, width: '100%', maxWidth: 560, padding: 18, boxShadow: '0 20px 50px rgba(0,0,0,.3)' }} onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
        <h4 style={{ marginTop: 0, fontWeight: 800 }}>{title}</h4>
        {children}
      </div>
    </div>
  )
}

/** Register a claim for a sold line (or by hand when the item is not in the system). */
export function ClaimForm({ line, onClose, onDone }: { line: WarrantyHit | null; onClose: () => void; onDone: (c: Claim) => void }) {
  const [f, setF] = useState({ problem: '', item_condition: '', action: 'repair' as ClaimAction, product_name: '', serial_no: '', customer_name: '', customer_phone: '' })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const r = await CreateClaim({ order_details_id: line?.order_details_id ?? null, ...f })
    setBusy(false)
    if (r.success) onDone(r.data); else toast.error(r.message)
  }
  return (
    <Overlay title="Register warranty claim" onClose={onClose}>
      {line ? (
        <div style={{ background: '#f8fafc', borderRadius: 8, padding: '8px 10px', marginBottom: 10, fontSize: 13 }}>
          <b>{line.product_name}</b>{line.serial_no && <> · SN <b>{line.serial_no}</b></>}<br />
          {line.customer_name} {line.customer_phone} · sale {line.order_number} on {dmy(line.order_date)}<br />
          {line.in_warranty ? <span style={{ color: '#166534', fontWeight: 700 }}>In {line.warranty_label || 'warranty'} — {line.days_left} days left</span>
            : <span style={{ color: '#b91c1c', fontWeight: 700 }}>{line.warranty_until ? `Out of ${line.warranty_label || 'warranty'} (ended ${dmy(line.warranty_until)}) — repair can be charged` : 'No warranty on this item — repair can be charged'}</span>}
        </div>
      ) : (
        <div className="row">
          <div className="col-sm-6 form-group"><label>Product *</label><input className="form-control" value={f.product_name} onChange={e => setF({ ...f, product_name: e.target.value })} data-testid="claim-product" /></div>
          <div className="col-sm-6 form-group"><label>IMEI / serial</label><input className="form-control" value={f.serial_no} onChange={e => setF({ ...f, serial_no: e.target.value })} /></div>
          <div className="col-sm-6 form-group"><label>Customer</label><input className="form-control" value={f.customer_name} onChange={e => setF({ ...f, customer_name: e.target.value })} /></div>
          <div className="col-sm-6 form-group"><label>Phone</label><input className="form-control" value={f.customer_phone} onChange={e => setF({ ...f, customer_phone: e.target.value })} /></div>
        </div>
      )}
      <div className="form-group"><label>What is wrong? *</label><textarea className="form-control" rows={2} value={f.problem} onChange={e => setF({ ...f, problem: e.target.value })} placeholder="e.g. Screen not working, battery drains fast" data-testid="claim-problem" /></div>
      <div className="form-group"><label>Received with / condition</label><input className="form-control" value={f.item_condition} onChange={e => setF({ ...f, item_condition: e.target.value })} placeholder="e.g. Box + charger, small scratch on back" data-testid="claim-condition" /></div>
      <div className="form-group"><label>What will you do?</label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(Object.keys(CLAIM_ACTION_LABEL) as ClaimAction[]).map(a => <button type="button" key={a} className={`btn btn-sm ${f.action === a ? 'btn-primary' : 'btn-default'}`} onClick={() => setF({ ...f, action: a })} data-testid={`claim-action-${a}`}>{CLAIM_ACTION_LABEL[a]}</button>)}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button className="btn btn-default" onClick={onClose}>Cancel</button>
        <button className="btn btn-success" disabled={busy} onClick={save} data-testid="claim-save">{busy ? 'Saving…' : 'Save & print slip'}</button>
      </div>
    </Overlay>
  )
}

function MoveForm({ c, to, onClose, onDone }: { c: Claim; to: ClaimStatus; onClose: () => void; onDone: (c: Claim) => void }) {
  const [f, setF] = useState({ sent_to: '', resolution: c.resolution, replacement_serial: '', from_stock: false, charges: c.charges })
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    const r = await UpdateClaim(c.claim_id, { status: to, sent_to: f.sent_to, resolution: f.resolution, replacement_serial: f.replacement_serial, from_stock: f.from_stock, charges: Number(f.charges) || 0 })
    setBusy(false)
    if (r.success) onDone(r.data); else toast.error(r.message)
  }
  return (
    <Overlay title={`${c.claim_no}: ${NEXT_LABEL[to]}`} onClose={onClose}>
      {to === 'sent' && <div className="form-group"><label>Sent to (company / service centre) *</label><input className="form-control" value={f.sent_to} onChange={e => setF({ ...f, sent_to: e.target.value })} placeholder="e.g. Samsung service centre, Hall Road" data-testid="claim-sent-to" /></div>}
      {(to === 'ready' || to === 'returned' || to === 'rejected') && <div className="form-group"><label>{to === 'rejected' ? 'Why refused? *' : 'What was done'}</label><input className="form-control" value={f.resolution} onChange={e => setF({ ...f, resolution: e.target.value })} placeholder={to === 'rejected' ? 'e.g. Water damage — not covered' : 'e.g. Screen replaced by company'} data-testid="claim-resolution" /></div>}
      {(to === 'ready' || to === 'returned') && !c.in_warranty && <div className="form-group" style={{ maxWidth: 220 }}><label>Charges to customer</label><input type="number" min={0} className="form-control" value={f.charges} onChange={e => setF({ ...f, charges: Number(e.target.value) })} /></div>}
      {to === 'returned' && c.action === 'replace' && (<>
        <div className="form-group"><label>New item IMEI / serial</label><input className="form-control" value={f.replacement_serial} onChange={e => setF({ ...f, replacement_serial: e.target.value })} data-testid="claim-new-serial" /></div>
        {!c.from_stock && <div className="checkbox"><label><input type="checkbox" checked={f.from_stock} onChange={e => setF({ ...f, from_stock: e.target.checked })} data-testid="claim-from-stock" /> Replacement given from my shop stock (take 1 out of stock)</label></div>}
      </>)}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button className="btn btn-default" onClick={onClose}>Cancel</button>
        <button className={`btn ${to === 'rejected' ? 'btn-danger' : 'btn-success'}`} disabled={busy} onClick={save} data-testid="claim-move-save">Save</button>
      </div>
    </Overlay>
  )
}

function Slip({ c }: { c: Claim & { business: { name: string; address: string; phone: string } } }) {
  const row = (k: string, v: React.ReactNode) => <tr><td style={{ padding: '4px 8px', color: '#555', width: '34%' }}>{k}</td><td style={{ padding: '4px 8px' }}>{v}</td></tr>
  return (
    <div id="claim-slip" style={{ fontFamily: 'Arial, sans-serif', fontSize: 13, color: '#111', padding: 20, maxWidth: 620 }}>
      <div style={{ textAlign: 'center', borderBottom: '2px solid #111', paddingBottom: 8, marginBottom: 10 }}>
        <div style={{ fontSize: 20, fontWeight: 700 }}>{c.business.name}</div>
        <div style={{ fontSize: 12 }}>{[c.business.address, c.business.phone].filter(x => x && x !== 'Update your address in Settings').join(' · ')}</div>
      </div>
      <h2 style={{ textAlign: 'center', fontSize: 16, margin: '4px 0 10px' }}>WARRANTY CLAIM SLIP — {c.claim_no}</h2>
      <table style={{ width: '100%', borderCollapse: 'collapse' }} border={1}><tbody>
        {row('Date received', new Date(c.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}
        {row('Customer', `${c.customer_name} ${c.customer_phone}`)}
        {row('Item', <b>{c.product_name}</b>)}
        {c.serial_no && row('IMEI / serial', c.serial_no)}
        {c.order_number && row('Sale no.', c.order_number)}
        {row('Warranty / guarantee', c.warranty_until ? `${cap(c.warranty_label || 'warranty')} till ${dmy(c.warranty_until)} — ${c.in_warranty ? 'COVERED' : 'NOT covered (charges may apply)'}` : 'None — charges may apply')}
        {row('Problem', c.problem)}
        {c.item_condition && row('Received with / condition', c.item_condition)}
        {row('We will', CLAIM_ACTION_LABEL[c.action])}
        {row('Status', CLAIM_STATUS_LABEL[c.status])}
        {c.sent_to && row('Sent to', c.sent_to)}
        {c.resolution && row('Result', c.resolution)}
        {c.replacement_serial && row('New IMEI / serial', c.replacement_serial)}
        {c.charges > 0 && row('Charges', `Rs ${c.charges.toLocaleString()}`)}
      </tbody></table>
      <p style={{ fontSize: 11.5, marginTop: 10 }}>Keep this slip and bring it when you collect the item. Warranty does not cover physical, water or electrical damage unless the terms say so. Items not collected within 60 days of being ready are the customer’s responsibility.</p>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 40 }}>
        <span style={{ borderTop: '1px solid #999', paddingTop: 2, minWidth: 180, textAlign: 'center' }}>Customer</span>
        <span style={{ borderTop: '1px solid #999', paddingTop: 2, minWidth: 180, textAlign: 'center' }}>Received by {c.received_by}</span>
      </div>
    </div>
  )
}

export default function WarrantyClaims() {
  const params = useSearchParams()
  const [tab, setTab] = useState<'open' | 'ready' | 'returned' | 'rejected' | 'all'>('open')
  const [q, setQ] = useState(params.get('q') || '')
  const [data, setData] = useState<{ claims: Claim[]; counts: Record<string, number> } | null>(null)
  const [move, setMove] = useState<{ c: Claim; to: ClaimStatus } | null>(null)
  const [newFor, setNewFor] = useState<WarrantyHit | null | 'manual'>(null)
  const [slip, setSlip] = useState<any>(null)

  const load = useCallback(async () => {
    const r = await ListClaims(params.get('q') && tab === 'open' && q ? 'all' : tab, q)
    if (r.success) setData(r.data); else toast.error(r.message)
  }, [tab, q, params])
  useEffect(() => { load() }, [load])
  const printSlip = useCallback(async (id: number) => {
    const r = await GetClaim(id); if (!r.success) return toast.error(r.message)
    setSlip(r.data); setTimeout(() => { printElement('claim-slip', `Claim ${r.data.claim_no}`, 'warranty'); }, 200)
  }, [])
  // opened from an instalment plan / invoice line (?line=) or right after saving (?print=)
  useEffect(() => {
    const line = Number(params.get('line')); if (line) GetWarrantyLine(line).then(r => { if (r.success) setNewFor(r.data); else toast.error(r.message) })
    const pr = Number(params.get('print')); if (pr) printSlip(pr)
  }, [params, printSlip])

  const tabs: { k: typeof tab; label: string; n?: number }[] = [
    { k: 'open', label: 'Open', n: data ? data.counts.received + data.counts.sent + data.counts.ready : undefined },
    { k: 'ready', label: 'Ready to collect', n: data?.counts.ready },
    { k: 'returned', label: 'Given back', n: data?.counts.returned },
    { k: 'rejected', label: 'Refused', n: data?.counts.rejected },
    { k: 'all', label: 'All' },
  ]
  return (
    <div className="right-side" suppressHydrationWarning style={{ padding: 12, minHeight: 700 }}>
      <div className="box box-primary">
        <div className="box-header with-border" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <h3 className="box-title"><i className="fa fa-wrench" /> Warranty Claims</h3>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <Link href="/dashboard/order-process/warranty" className="btn btn-primary btn-sm" data-testid="claims-new"><i className="fa fa-search" /> Find sold item &amp; new claim</Link>
            <button className="btn btn-default btn-sm" onClick={() => setNewFor('manual')} title="Item sold before you used this system">Claim by hand</button>
          </span>
        </div>
        <div className="box-body">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
            {tabs.map(t => <button key={t.k} className={`btn btn-sm ${tab === t.k ? 'btn-primary' : 'btn-default'}`} onClick={() => setTab(t.k)} data-testid={`claims-tab-${t.k}`}>{t.label}{t.n !== undefined ? ` (${t.n})` : ''}</button>)}
            <input className="form-control input-sm" style={{ maxWidth: 260, marginLeft: 'auto' }} placeholder="Search claim no., serial, phone, name" value={q} onChange={e => setQ(e.target.value)} data-testid="claims-search" />
          </div>
          {!data ? <p className="text-muted">Loading…</p> : data.claims.length === 0 ? <p className="text-muted" style={{ padding: 20, textAlign: 'center' }}>No claims here.</p> : (
            <div className="table-responsive">
              <table className="table table-striped" data-testid="claims-table">
                <thead><tr><th>Claim</th><th>Item</th><th>Customer</th><th>Problem</th><th>Warranty</th><th>Status</th><th /></tr></thead>
                <tbody>{data.claims.map(c => (
                  <tr key={c.claim_id} data-testid="claim-row" data-status={c.status}>
                    <td><b>{c.claim_no}</b><div className="text-muted" style={{ fontSize: 11.5 }}>{dmy(c.created_at)}</div></td>
                    <td><b>{c.product_name}</b>{c.serial_no && <div style={{ fontSize: 12 }}>SN {c.serial_no}</div>}{c.order_number && <div className="text-muted" style={{ fontSize: 11.5 }}>{c.order_number}</div>}</td>
                    <td>{c.customer_name}<div style={{ fontSize: 12 }}>{c.customer_phone}</div></td>
                    <td style={{ maxWidth: 240 }}>{c.problem}<div className="text-muted" style={{ fontSize: 11.5 }}>{CLAIM_ACTION_LABEL[c.action]}{c.sent_to ? ` · at ${c.sent_to}` : ''}{c.resolution ? ` · ${c.resolution}` : ''}</div></td>
                    <td>{c.warranty_until ? <span className={`label ${c.in_warranty ? 'label-success' : 'label-danger'}`}>{c.in_warranty ? 'covered' : 'not covered'}</span> : <span className="text-muted">none</span>}</td>
                    <td><span className="label" style={{ background: STATUS_COLOR[c.status] }} data-testid="claim-status">{CLAIM_STATUS_LABEL[c.status]}</span></td>
                    <td style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
                      {c.next.filter(s => s !== 'rejected').map(s => <button key={s} className="btn btn-xs btn-success" style={{ marginRight: 4 }} onClick={() => setMove({ c, to: s })} data-testid={`claim-to-${s}`}>{NEXT_LABEL[s]}</button>)}
                      {c.next.includes('rejected') && <button className="btn btn-xs btn-default" style={{ marginRight: 4 }} onClick={() => setMove({ c, to: 'rejected' })} data-testid="claim-to-rejected">Refuse</button>}
                      {c.whatsapp && c.status !== 'returned' && <a className="btn btn-xs btn-default" style={{ marginRight: 4, color: '#16a34a' }} href={c.whatsapp} target="_blank" rel="noreferrer" title="Tell the customer on WhatsApp" data-testid="claim-wa"><i className="fa fa-whatsapp" /></a>}
                      <button className="btn btn-xs btn-default" onClick={() => printSlip(c.claim_id)} title="Print claim slip" data-testid="claim-print"><i className="fa fa-print" /></button>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </div>
      </div>
      {move && <MoveForm c={move.c} to={move.to} onClose={() => setMove(null)} onDone={c => { setMove(null); toast.success(`${c.claim_no}: ${CLAIM_STATUS_LABEL[c.status]}`); load(); if (c.status === 'ready' && c.whatsapp && confirm('Tell the customer on WhatsApp that it is ready?')) window.open(c.whatsapp, '_blank') }} />}
      {newFor && <ClaimForm line={newFor === 'manual' ? null : newFor} onClose={() => setNewFor(null)} onDone={c => { setNewFor(null); toast.success(`Claim ${c.claim_no} registered`); setTab('open'); setQ(c.claim_no); printSlip(c.claim_id) }} />}
      <div style={{ position: 'absolute', left: -10000, top: 0 }} aria-hidden>{slip && <Slip c={slip} />}</div>
    </div>
  )
}
