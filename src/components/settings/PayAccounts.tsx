'use client'
// Settings → Shop Details → Payment Settings: the accounts customers pay into, as cards — Easypaisa, Bank & Raast,
// JazzCash. The account marked Default is picked automatically on the sale screen (Easypaisa / Bank). Riders show
// these at the door and on WhatsApp. Every change saves at once.
import React, { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { saleGroup, kindLabel, type PayAccount } from '@/lib/payAccounts'
import { getPayAccounts, savePayAccounts } from './actions/payAccounts'
import { useDeleteConfirm } from '../shared/useDeleteConfirm'

type Kind = PayAccount['kind']
type Card = { id: string; title: string; sub: string; icon: string; bg: string; fg: string; kinds: Kind[]; adds: { kind: Kind; label: string }[] }
const CARDS: Card[] = [
  { id: 'easypaisa', title: 'Easypaisa', sub: 'Used when a sale is paid by Easypaisa', icon: 'fa-mobile', bg: '#DCFCE7', fg: '#15803D', kinds: ['easypaisa'], adds: [{ kind: 'easypaisa', label: 'Add Easypaisa account' }] },
  { id: 'bank', title: 'Bank accounts & Raast', sub: 'Used when a sale is paid by Bank', icon: 'fa-university', bg: '#DBEAFE', fg: '#1D4ED8', kinds: ['bank', 'raast'], adds: [{ kind: 'bank', label: 'Add bank account' }, { kind: 'raast', label: 'Add Raast ID' }] },
  { id: 'jazzcash', title: 'JazzCash', sub: 'Shown to riders and on WhatsApp', icon: 'fa-mobile', bg: '#FEE2E2', fg: '#B91C1C', kinds: ['jazzcash'], adds: [{ kind: 'jazzcash', label: 'Add JazzCash account' }] },
]
const MAX = 8
type Form = { index: number | null; kind: Kind; bank: string; title: string; number: string; isDefault: boolean }

const btn: React.CSSProperties = { height: 40, border: '1px solid #D1D5DB', background: '#FFFFFF', borderRadius: 9, padding: '0 14px', fontSize: 13, fontWeight: 600, color: '#111827', cursor: 'pointer' }
const iconBtn: React.CSSProperties = { width: 40, height: 40, border: '1px solid #D1D5DB', background: '#FFFFFF', borderRadius: 9, cursor: 'pointer', color: '#374151' }
const input: React.CSSProperties = { height: 42, border: '1px solid #D1D5DB', borderRadius: 9, padding: '0 12px', fontSize: 14, width: '100%', boxSizing: 'border-box' }
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600, color: '#374151', margin: 0 }

export default function PayAccounts() {
  const [list, setList] = useState<PayAccount[] | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [busy, setBusy] = useState(false)
  const del = useDeleteConfirm()
  useEffect(() => { getPayAccounts().then(r => setList(r.success ? r.data : [])) }, [])
  if (!list) return <section className="content" style={{ paddingTop: 0 }}><p>Loading…</p></section>

  // the default of a sale method is the one marked, else the first of that method
  const isDefault = (i: number) => {
    const g = saleGroup(list[i].kind); if (!g) return false
    const grp = list.map((a, n) => ({ a, n })).filter(x => saleGroup(x.a.kind) === g)
    return (grp.find(x => x.a.isDefault) || grp[0])?.n === i
  }
  const withDefault = (l: PayAccount[], i: number) => { const g = saleGroup(l[i].kind); return l.map((a, n) => (n === i ? { ...a, isDefault: true } : g && saleGroup(a.kind) === g ? { ...a, isDefault: false } : a)) }

  const persist = async (next: PayAccount[], msg: string): Promise<boolean> => {
    setBusy(true); const r = await savePayAccounts(next); setBusy(false)
    if (!r.success) { toast.error(r.message); return false }
    if (r.data.length < next.length) { toast.error('Check the number (at least 4 digits) and the account title.'); return false }
    setList(r.data); toast.success(msg); return true
  }

  const openAdd = (kind: Kind) => setForm({ index: null, kind, bank: '', title: '', number: '', isDefault: false })
  const openEdit = (i: number) => { const a = list[i]; setForm({ index: i, kind: a.kind, bank: a.bank, title: a.title, number: a.number, isDefault: isDefault(i) }) }
  const saveForm = async () => {
    if (!form) return
    const f = { ...form, title: form.title.trim(), number: form.number.trim(), bank: form.bank.trim() }
    if (f.kind === 'bank' && !f.bank) { toast.error('Write the bank name (e.g. Meezan).'); return }
    if (f.title.length < 2) { toast.error('Write the account title (the name on the account).'); return }
    if (f.number.replace(/\D/g, '').length < 4) { toast.error(f.kind === 'bank' ? 'Write the account number or IBAN.' : f.kind === 'raast' ? 'Write the Raast ID (mobile number).' : 'Write the mobile number.'); return }
    const acc: PayAccount = { kind: f.kind, bank: f.kind === 'bank' ? f.bank : '', title: f.title, number: f.number, isDefault: false }
    let next = f.index === null ? [...list, acc] : list.map((a, n) => (n === f.index ? { ...acc, isDefault: a.isDefault } : a))
    const at = f.index === null ? next.length - 1 : f.index
    if (f.isDefault && saleGroup(acc.kind)) next = withDefault(next, at)
    if (await persist(next, f.index === null ? `${kindLabel(acc.kind)} added` : 'Account updated')) setForm(null)
  }
  const makeDefault = (i: number) => persist(withDefault(list, i), `${list[i].title} is now the default`)
  const remove = (i: number) => del.ask({
    title: 'Remove account',
    description: `${kindLabel(list[i].kind)}: ${list[i].number} — ${list[i].title}. Old sales keep showing it; it is just no longer offered.`,
    confirmLabel: 'Remove', askReason: false,
    run: async () => persist(list.filter((_, n) => n !== i), 'Account removed'),
  })

  const formBox = (f: Form) => (
    <div style={{ border: '1px dashed #A5B4FC', background: '#FAFAFF', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="pay-form">
      <div style={{ fontWeight: 700, fontSize: 14 }}>{f.index === null ? 'New' : 'Edit'} {kindLabel(f.kind).toLowerCase()}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        {f.kind === 'bank' && (
          <label style={label}>Bank name
            <input style={input} value={f.bank} onChange={e => setForm({ ...f, bank: e.target.value })} placeholder="e.g. Meezan, HBL" data-testid="pay-f-bank" autoFocus />
          </label>
        )}
        <label style={label}>Account title (name on the account)
          <input style={input} value={f.title} onChange={e => setForm({ ...f, title: e.target.value })} placeholder="e.g. Pay Shop Pvt" data-testid="pay-f-title" autoFocus={f.kind !== 'bank'} />
        </label>
        <label style={label}>{f.kind === 'bank' ? 'Account number or IBAN' : f.kind === 'raast' ? 'Raast ID (mobile number)' : 'Mobile number'}
          <input style={input} value={f.number} onChange={e => setForm({ ...f, number: e.target.value })} placeholder={f.kind === 'bank' ? 'PK00 XXXX 0000 0000 0000 0000' : '03xx xxxxxxx'} data-testid="pay-f-number" inputMode={f.kind === 'bank' ? 'text' : 'tel'} />
        </label>
        {saleGroup(f.kind) && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, margin: 0, paddingTop: 18, cursor: 'pointer' }}>
            <input type="checkbox" checked={f.isDefault} onChange={e => setForm({ ...f, isDefault: e.target.checked })} style={{ width: 20, height: 20 }} data-testid="pay-f-default" />
            Make this the default {saleGroup(f.kind) === 'bank' ? 'bank' : 'Easypaisa'} account
          </label>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={saveForm} disabled={busy} style={{ ...btn, height: 42, border: 0, background: '#4F46E5', color: '#FFFFFF', fontWeight: 700, padding: '0 18px' }} data-testid="pay-f-save">{busy ? 'Saving…' : 'Save account'}</button>
        <button type="button" onClick={() => setForm(null)} disabled={busy} style={{ ...btn, height: 42, padding: '0 18px' }}>Cancel</button>
      </div>
    </div>
  )

  return (
    <section className="content" style={{ paddingTop: 0 }}>
      {del.dialog}
      <div style={{ maxWidth: 1060, display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="pay-accounts">
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: '#EEF2FF', border: '1px solid #C7D2FE', borderRadius: 12, padding: '12px 14px', fontSize: 13, color: '#312E81', lineHeight: 1.5 }}>
          <i className="fa fa-info-circle" style={{ fontSize: 16, marginTop: 2 }} aria-hidden="true" />
          <div>On the sale screen, <b>Easypaisa</b> and <b>Bank</b> pick the account marked <b>Default</b> automatically (the cashier can change it). The account and payment notes show on the order and invoice screen, and are <b>never printed</b>. Riders also see these accounts and can send them to the customer on WhatsApp.</div>
        </div>

        {CARDS.map(card => {
          const rows = list.map((a, i) => ({ a, i })).filter(x => card.kinds.includes(x.a.kind))
          const editingHere = form && card.kinds.includes(form.kind)
          return (
            <section key={card.id} aria-labelledby={`pc-${card.id}`} style={{ background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 14, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }} data-testid={`pay-card-${card.id}`}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ display: 'inline-flex', width: 36, height: 36, borderRadius: 10, background: card.bg, color: card.fg, alignItems: 'center', justifyContent: 'center', fontSize: 18 }}><i className={`fa ${card.icon}`} aria-hidden="true" /></span>
                <div style={{ flex: '1 1 200px' }}>
                  <h2 id={`pc-${card.id}`} style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>{card.title}</h2>
                  <div style={{ fontSize: 12, color: '#4B5563' }}>{card.sub}</div>
                </div>
                {list.length < MAX && card.adds.map(ad => (
                  <button key={ad.kind} type="button" style={btn} onClick={() => openAdd(ad.kind)} disabled={busy} data-testid={`pay-add-${ad.kind}`}>+ {ad.label}</button>
                ))}
              </div>

              {rows.length === 0 && !editingHere && (
                <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 16, textAlign: 'center', fontSize: 13, color: '#4B5563' }}>No {card.title === 'Bank accounts & Raast' ? 'bank account or Raast ID' : `${card.title} account`} yet.</div>
              )}

              {rows.map(({ a, i }) => {
                const def = isDefault(i)
                if (form && form.index === i) return <React.Fragment key={i}>{formBox(form)}</React.Fragment>
                return (
                  <div key={i} data-testid="pay-row" data-kind={a.kind} style={{ display: 'flex', alignItems: 'center', gap: 14, border: def ? '2px solid #4F46E5' : '1px solid #E5E7EB', background: def ? '#F5F3FF' : '#FFFFFF', borderRadius: 12, padding: '12px 14px', flexWrap: 'wrap' }}>
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, fontSize: 15 }}>{a.kind === 'bank' ? a.bank : a.title}</span>
                        {a.kind === 'raast' && <span style={{ fontSize: 11, fontWeight: 700, color: '#1D4ED8', background: '#DBEAFE', padding: '2px 7px', borderRadius: 999 }}>RAAST</span>}
                        {def && <span style={{ background: '#4F46E5', color: '#FFFFFF', fontSize: 11, fontWeight: 700, padding: '3px 8px', borderRadius: 999 }} data-testid="pay-default-badge">★ DEFAULT</span>}
                      </div>
                      <div style={{ fontSize: 14, color: '#374151', marginTop: 3, letterSpacing: 0.3 }}>{a.number}{a.kind === 'bank' ? ` · ${a.title}` : ''}</div>
                    </div>
                    {saleGroup(a.kind) && !def && (
                      <button type="button" onClick={() => makeDefault(i)} disabled={busy} style={{ ...btn, border: '1px solid #C7D2FE', background: '#EEF2FF', color: '#4338CA' }} data-testid="pay-make-default">Make default</button>
                    )}
                    <button type="button" aria-label={`Edit ${a.title}`} onClick={() => openEdit(i)} disabled={busy} style={iconBtn} data-testid="pay-edit"><i className="fa fa-pencil" aria-hidden="true" /></button>
                    <button type="button" aria-label={`Remove ${a.title}`} onClick={() => remove(i)} disabled={busy} style={{ ...iconBtn, color: '#B91C1C' }} data-testid="pay-del"><i className="fa fa-trash" aria-hidden="true" /></button>
                  </div>
                )
              })}

              {form && form.index === null && card.kinds.includes(form.kind) && formBox(form)}
            </section>
          )
        })}
        {list.length >= MAX && <p className="help-block">Up to {MAX} accounts. Remove one to add another.</p>}
      </div>
    </section>
  )
}
