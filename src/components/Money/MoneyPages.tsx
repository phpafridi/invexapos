'use client'
// Money: Expenses, Staff Salaries, Profit & Loss — the same screens for every kind of business.
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useDeleteConfirm } from '../shared/useDeleteConfirm'
import { printElementAs } from '@/lib/print/thermal'
import { fetchCurrency } from '../settings/actions/fetchCurrency'
import { EXPENSE_CATEGORIES } from '@/lib/money/shared'
import { listExpenses, addExpense, deleteExpense, getSalarySheet, saveStaff, addSalaryEntry, deleteSalaryEntry, getProfitLoss, type Expense, type SalaryLine, type PnL } from './actions'

const pk = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(d)
const money = (n: number) => n.toLocaleString('en-PK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
function useCurrency() { const [c, setC] = useState('Rs'); useEffect(() => { fetchCurrency().then(d => { if (d?.currency) setC(d.currency) }).catch(() => {}) }, []); return c }
const monthName = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleString('en-GB', { month: 'long', year: 'numeric' })
const shiftMonth = (m: string, by: number) => { const d = new Date(`${m}-01T12:00:00`); d.setMonth(d.getMonth() + by); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }

export const MONEY_CSS = `
.mx{max-width:1180px;margin:0 auto;padding:4px 2px 30px}
.mx h2{font-size:22px;font-weight:800;margin:6px 0 2px;color:#111827}
.mx .mx-sub{color:#6B7280;margin:0 0 14px}
.mx-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:14px}
.mx-card{background:#fff;border:1px solid #E7E9F2;border-radius:16px;padding:14px 16px;box-shadow:0 4px 16px rgba(15,23,42,.04)}
.mx-card .k{font-size:12px;font-weight:700;color:#6B7280;text-transform:uppercase;letter-spacing:.4px}
.mx-card .v{font-size:22px;font-weight:800;color:#111827;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mx-card.hl{background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));border:none;color:#fff}
.mx-card.hl .k,.mx-card.hl .v{color:#fff}
.mx-panel{background:#fff;border:1px solid #E7E9F2;border-radius:16px;padding:16px;margin-bottom:14px;box-shadow:0 4px 16px rgba(15,23,42,.04)}
.mx-panel h3{font-size:16px;font-weight:800;margin:0 0 12px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mx-panel h3 .r{margin-left:auto;display:flex;gap:6px;flex-wrap:wrap;font-weight:500}
.mx-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.mx label{font-size:12.5px;font-weight:700;color:#374151;margin-bottom:4px;display:block}
.mx .form-control{border-radius:10px;height:40px}
.mx-chips{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 2px}
.mx-chip{border:1px solid #E5E7EB;background:#F9FAFB;border-radius:999px;padding:5px 11px;font-size:12.5px;font-weight:600;cursor:pointer;color:#374151}
.mx-chip.on{background:var(--ix-soft,rgba(124,58,237,.12));border-color:var(--ix-a,#7C3AED);color:#111827}
.mx-btn{border:none;border-radius:11px;padding:9px 16px;font-weight:700;background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777));color:#fff;cursor:pointer}
.mx-btn:disabled{opacity:.55;cursor:not-allowed}
.mx-btn.ghost{background:#F3F4F8;color:#1F2937;border:1px solid #E7E9F2}
.mx-btn.sm{padding:5px 10px;font-size:12.5px;border-radius:9px}
.mx-table{width:100%;border-collapse:separate;border-spacing:0}
.mx-table th{font-size:12px;text-transform:uppercase;letter-spacing:.4px;color:#6B7280;font-weight:700;padding:8px 10px;border-bottom:1px solid #E7E9F2;text-align:left;white-space:nowrap}
.mx-table td{padding:10px;border-bottom:1px solid #F1F2F6;vertical-align:middle;text-align:left}
.mx-table .num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.mx-ava{width:38px;height:38px;border-radius:50%;object-fit:cover;flex:none;display:inline-flex;align-items:center;justify-content:center;font-weight:800;color:#fff;background:linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777))}
.mx-due{font-weight:800;color:#B91C1C}.mx-ok{font-weight:800;color:#047857}
.mx-bar{height:8px;border-radius:99px;background:#F1F2F6;overflow:hidden}.mx-bar>span{display:block;height:100%;background:linear-gradient(90deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777))}
.mx-modal{position:fixed;inset:0;z-index:2000;background:rgba(15,23,42,.5);display:flex;align-items:center;justify-content:center;padding:16px}
.mx-modal>div{background:#fff;border-radius:18px;padding:18px;width:460px;max-width:100%;max-height:92vh;overflow:auto;box-shadow:0 24px 60px rgba(15,23,42,.35)}
.mx-scroll{overflow-x:auto}
@media print{.mx-noprint,.main-header,.main-sidebar,.dock,.dock-mini,.dock-handle{display:none !important}.mx-panel,.mx-card{box-shadow:none}}
`

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [onClose])
  return (
    <div className="mx-modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 12 }}><b style={{ fontSize: 17 }}>{title}</b><button type="button" onClick={onClose} aria-label="Close" style={{ marginLeft: 'auto', border: 'none', background: 'none', fontSize: 22, cursor: 'pointer' }}>×</button></div>
        {children}
      </div>
    </div>
  )
}

function Range({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }) {
  const today = pk(new Date())
  const m = today.slice(0, 7)
  const last = shiftMonth(m, -1)
  const lastEnd = pk(new Date(new Date(`${m}-01T12:00:00+05:00`).getTime() - 86_400_000))
  const presets: [string, string, string][] = [['Today', today, today], ['This month', `${m}-01`, today], ['Last month', `${last}-01`, lastEnd], ['This year', `${today.slice(0, 4)}-01-01`, today]]
  return (
    <span className="r mx-noprint">
      {presets.map(([l, a, b]) => <button key={l} type="button" className={`mx-chip ${from === a && to === b ? 'on' : ''}`} onClick={() => { setFrom(a); setTo(b) }}>{l}</button>)}
      <input type="date" className="form-control input-sm" style={{ width: 140, height: 32 }} value={from} onChange={e => setFrom(e.target.value)} aria-label="From" />
      <input type="date" className="form-control input-sm" style={{ width: 140, height: 32 }} value={to} onChange={e => setTo(e.target.value)} aria-label="To" />
    </span>
  )
}

/* ═══════════════════════ Expenses ═══════════════════════ */
const QUICK = ['Rent', 'Salaries', 'Electricity', 'Gas', 'Ingredients', 'Transport / Fuel', 'Tea & refreshments', 'Repairs', 'Other']

export function ExpensesPage() {
  const today = pk(new Date())
  const [from, setFrom] = useState(today.slice(0, 8) + '01'); const [to, setTo] = useState(today)
  const [data, setData] = useState<{ rows: Expense[]; byCategory: { category: string; amount: number }[]; total: number; multiShop: boolean } | null>(null)
  const [f, setF] = useState({ expense_date: today, category: 'Rent', amount: '', method: 'cash', note: '' })
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const currency = useCurrency()
  const load = useCallback(async () => { const r = await listExpenses(from, to); if (r.success) setData(r.data); else toast.error(r.message) }, [from, to])
  useEffect(() => { load() }, [load])
  const rows = useMemo(() => (data?.rows || []).filter(r => !q || `${r.category} ${r.note} ${r.created_by}`.toLowerCase().includes(q.toLowerCase())), [data, q])
  const top = data?.byCategory[0]?.amount || 1
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    const r = await addExpense({ ...f, amount: Number(f.amount) })
    setBusy(false)
    if (r.success) { toast.success('Expense saved'); setF({ ...f, amount: '', note: '' }); load() } else toast.error(r.message)
  }
  const del = useDeleteConfirm()
  return (
    <div className="mx" data-testid="expenses-page">
      {del.dialog}
      <style>{MONEY_CSS}</style>
      <h2>Expenses</h2>
      <p className="mx-sub">Rent, bills, tea, fuel, ingredients — everything the business spends. Salaries paid from the Salaries screen show here too.</p>
      <div className="mx-cards">
        <div className="mx-card hl"><div className="k">Spent in this period</div><div className="v" data-testid="exp-total">{currency} {money(data?.total || 0)}</div></div>
        {(data?.byCategory || []).slice(0, 3).map(c => <div key={c.category} className="mx-card"><div className="k">{c.category}</div><div className="v">{currency} {money(c.amount)}</div></div>)}
      </div>
      <form className="mx-panel mx-noprint" onSubmit={save}>
        <h3><i className="fa fa-plus-circle" /> Add expense</h3>
        <div className="mx-grid">
          <div><label htmlFor="ex-amount">Amount</label><input id="ex-amount" type="number" inputMode="decimal" min="0" step="any" className="form-control" required value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} data-testid="exp-amount" placeholder="0" /></div>
          <div><label htmlFor="ex-cat">Category</label><input id="ex-cat" className="form-control" list="exp-cats" value={f.category} onChange={e => setF({ ...f, category: e.target.value })} data-testid="exp-cat" /><datalist id="exp-cats">{EXPENSE_CATEGORIES.map(c => <option key={c} value={c} />)}</datalist></div>
          <div><label htmlFor="ex-date">Date</label><input id="ex-date" type="date" className="form-control" value={f.expense_date} max={today} onChange={e => setF({ ...f, expense_date: e.target.value })} /></div>
          <div><label htmlFor="ex-m">Paid by</label><select id="ex-m" className="form-control" value={f.method} onChange={e => setF({ ...f, method: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank</option><option value="wallet">JazzCash / Easypaisa</option><option value="card">Card</option><option value="cheque">Cheque</option></select></div>
          <div style={{ gridColumn: 'span 2' }}><label htmlFor="ex-note">Note</label><input id="ex-note" className="form-control" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="e.g. November bill" /></div>
        </div>
        <div className="mx-chips">{QUICK.map(c => <button key={c} type="button" className={`mx-chip ${f.category === c ? 'on' : ''}`} onClick={() => setF({ ...f, category: c })}>{c}</button>)}</div>
        <button className="mx-btn" style={{ marginTop: 10 }} disabled={busy} data-testid="add-expense">{busy ? 'Saving…' : 'Save expense'}</button>
      </form>
      <div className="mx-panel">
        <h3>All expenses <Range from={from} to={to} setFrom={setFrom} setTo={setTo} /></h3>
        {(data?.byCategory.length || 0) > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: '6px 18px', marginBottom: 14 }}>
            {data!.byCategory.map(c => <div key={c.category}><div style={{ display: 'flex', fontSize: 13, marginBottom: 3 }}><span>{c.category}</span><b style={{ marginLeft: 'auto' }}>{money(c.amount)}</b></div><div className="mx-bar"><span style={{ width: `${Math.max(3, (c.amount / top) * 100)}%` }} /></div></div>)}
          </div>
        )}
        <input className="form-control mx-noprint" placeholder="Search note, category…" value={q} onChange={e => setQ(e.target.value)} style={{ maxWidth: 280, marginBottom: 8 }} aria-label="Search expenses" />
        <div className="mx-scroll">
          <table className="mx-table" data-testid="exp-table">
            <thead><tr><th>Date</th><th>Category</th>{data?.multiShop && <th>Shop</th>}<th className="num">Amount</th><th>Paid by</th><th>Note</th><th>By</th><th className="mx-noprint" /></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.expense_id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{r.expense_date}</td><td>{r.category}{r.salary && <span className="label label-info" style={{ marginLeft: 6 }}>salary</span>}</td>{data?.multiShop && <td>{r.shop}</td>}
                  <td className="num"><b>{money(r.amount)}</b></td><td>{r.method}</td><td>{r.note}</td><td>{r.created_by}</td>
                  <td className="mx-noprint">{!r.salary && <button className="mx-btn ghost sm" data-testid="exp-del" onClick={() => del.ask({ title: 'Delete expense', description: `${r.category} — ${currency} ${Number(r.amount).toLocaleString()}`, run: async (why) => { const x = await deleteExpense(r.expense_id, why); if (x.success) { toast.success('Expense deleted'); load(); return true } toast.error(x.message); return false } })} aria-label="Delete expense"><i className="fa fa-trash" /></button>}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8} style={{ color: '#6B7280', padding: 20, textAlign: 'center' }}>No expenses in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ═══════════════════════ Staff salaries ═══════════════════════ */
type StaffForm = { staff_id?: number | null; name: string; phone: string; job: string; monthly_salary: string; joined_on: string; user_id: string; is_active: boolean }
const KIND_LABEL: Record<string, string> = { salary: 'Salary paid', advance: 'Advance', bonus: 'Bonus', deduction: 'Deduction' }

export function SalariesPage() {
  const [month, setMonth] = useState(pk(new Date()).slice(0, 7))
  const [sheet, setSheet] = useState<{ lines: SalaryLine[]; logins: { id: string; name: string; email: string }[]; totals: { salary: number; paid: number; advance: number; due: number }; multiShop: boolean } | null>(null)
  const [edit, setEdit] = useState<StaffForm | null>(null)
  const [pay, setPay] = useState<{ line: SalaryLine; kind: 'salary' | 'advance' | 'bonus' | 'deduction'; amount: string; method: string; paid_on: string; note: string } | null>(null)
  const [hist, setHist] = useState<SalaryLine | null>(null)
  const [slip, setSlip] = useState<SalaryLine | null>(null)
  const [showOld, setShowOld] = useState(false)
  const [busy, setBusy] = useState(false)
  const currency = useCurrency()
  const load = useCallback(async () => { const r = await getSalarySheet(month); if (r.success) { setSheet(r.data); setHist(h => h ? r.data.lines.find(l => l.staff_id === h.staff_id) || null : null) } else toast.error(r.message) }, [month])
  useEffect(() => { load() }, [load])
  const lines = (sheet?.lines || []).filter(l => showOld || l.is_active)
  const ini = (n: string) => n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase()
  const blank: StaffForm = { name: '', phone: '', job: '', monthly_salary: '', joined_on: '', user_id: '', is_active: true }

  const saveForm = async (e: React.FormEvent) => {
    e.preventDefault(); if (!edit) return; setBusy(true)
    const r = await saveStaff({ ...edit, monthly_salary: Number(edit.monthly_salary || 0), joined_on: edit.joined_on || null, user_id: edit.user_id || null })
    setBusy(false)
    if (r.success) { toast.success('Saved'); setEdit(null); load() } else toast.error(r.message)
  }
  const savePay = async (e: React.FormEvent) => {
    e.preventDefault(); if (!pay) return; setBusy(true)
    const r = await addSalaryEntry({ staff_id: pay.line.staff_id, month, kind: pay.kind, amount: Number(pay.amount), method: pay.method, paid_on: pay.paid_on, note: pay.note })
    setBusy(false)
    if (r.success) { toast.success(pay.kind === 'deduction' ? 'Deduction noted' : 'Saved — added to expenses'); setPay(null); load() } else toast.error(r.message)
  }
  const openPay = (line: SalaryLine, kind: 'salary' | 'advance' | 'bonus' | 'deduction') => setPay({ line, kind, amount: kind === 'salary' && line.due > 0 ? String(line.due) : '', method: 'cash', paid_on: pk(new Date()), note: '' })

  const del = useDeleteConfirm()
  return (
    <div className="mx" data-testid="salaries-page">
      {del.dialog}
      <style>{MONEY_CSS}</style>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
        <div><h2>Staff Salaries</h2><p className="mx-sub">Monthly salary, advances, bonuses and deductions. Every payment is added to Expenses automatically.</p></div>
        <div className="mx-noprint" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14 }}>
          <button className="mx-btn ghost sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month"><i className="fa fa-chevron-left" /></button>
          <b style={{ minWidth: 130, textAlign: 'center' }} data-testid="sal-month">{monthName(month)}</b>
          <button className="mx-btn ghost sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month"><i className="fa fa-chevron-right" /></button>
          <button className="mx-btn" onClick={() => setEdit(blank)} data-testid="add-staff"><i className="fa fa-user-plus" /> Add staff</button>
        </div>
      </div>
      <div className="mx-cards">
        <div className="mx-card"><div className="k">Salaries this month</div><div className="v">{currency} {money(sheet?.totals.salary || 0)}</div></div>
        <div className="mx-card"><div className="k">Advances given</div><div className="v">{currency} {money(sheet?.totals.advance || 0)}</div></div>
        <div className="mx-card"><div className="k">Salary paid</div><div className="v">{currency} {money(sheet?.totals.paid || 0)}</div></div>
        <div className="mx-card hl"><div className="k">Still to pay</div><div className="v" data-testid="sal-due-total">{currency} {money(sheet?.totals.due || 0)}</div></div>
      </div>
      <div className="mx-panel" id="mx-salary-sheet">
        <h3>Salary sheet · {monthName(month)} <span className="r mx-noprint"><label style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0, fontWeight: 600 }}><input type="checkbox" checked={showOld} onChange={e => setShowOld(e.target.checked)} /> Show staff who left</label><button className="mx-btn ghost sm" onClick={() => printElementAs('payslip', 'mx-salary-sheet', `Salary sheet ${monthName(month)}`)}><i className="fa fa-print" /> Print sheet</button></span></h3>
        {sheet && sheet.lines.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '26px 10px', color: '#6B7280' }}>
            <i className="fa fa-users" style={{ fontSize: 32, opacity: .5 }} /><p style={{ margin: '8px 0 12px' }}>No staff on the payroll yet.</p>
            <button className="mx-btn" onClick={() => setEdit(blank)}>Add your first staff member</button>
          </div>
        ) : (
          <div className="mx-scroll">
            <table className="mx-table" data-testid="sal-table">
              <thead><tr><th>Staff</th>{sheet?.multiShop && <th>Shop</th>}<th className="num">Salary</th><th className="num">Bonus</th><th className="num">Deduction</th><th className="num">Advance</th><th className="num">Paid</th><th className="num">Still to pay</th><th className="mx-noprint" /></tr></thead>
              <tbody>
                {lines.map(l => (
                  <tr key={l.staff_id} data-testid={`sal-row-${l.staff_id}`} style={l.is_active ? undefined : { opacity: .55 }}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {l.image ? <img src={l.image} alt="" className="mx-ava" /> : <span className="mx-ava">{ini(l.name)}</span>}
                        <div style={{ minWidth: 0 }}><b>{l.name}</b>{!l.is_active && <span className="label label-default" style={{ marginLeft: 6 }}>left</span>}<div style={{ fontSize: 12, color: '#6B7280' }}>{[l.job, l.phone].filter(Boolean).join(' · ') || (l.login ? 'Login: ' + l.login : '')}</div></div>
                      </div>
                    </td>
                    {sheet?.multiShop && <td>{l.shop}</td>}
                    <td className="num">{money(l.salary)}</td><td className="num">{l.bonus ? money(l.bonus) : '—'}</td><td className="num">{l.deduction ? money(l.deduction) : '—'}</td><td className="num">{l.advance ? money(l.advance) : '—'}</td><td className="num">{l.paid ? money(l.paid) : '—'}</td>
                    <td className="num" data-testid={`sal-due-${l.staff_id}`}>{l.due > 0 ? <span className="mx-due">{money(l.due)}</span> : l.due < 0 ? <span className="mx-due" title="Paid more than earned — carry it to next month as a deduction">{money(l.due)} over</span> : <span className="mx-ok">✓ Paid</span>}</td>
                    <td className="mx-noprint" style={{ whiteSpace: 'nowrap' }}>
                      <button className="mx-btn sm" onClick={() => openPay(l, 'salary')} data-testid={`pay-${l.staff_id}`} disabled={!l.is_active && l.due <= 0}>Pay</button>{' '}
                      <div className="btn-group">
                        <button type="button" className="mx-btn ghost sm dropdown-toggle" aria-haspopup="true" onClick={(e) => { const m = (e.currentTarget.nextSibling as HTMLElement); m.style.display = m.style.display === 'block' ? 'none' : 'block' }} data-testid={`more-${l.staff_id}`}>More <span className="caret" /></button>
                        <ul className="dropdown-menu dropdown-menu-right" onClick={(e) => { (e.currentTarget as HTMLElement).style.display = 'none' }}>
                          <li><a href="#" onClick={(e) => { e.preventDefault(); openPay(l, 'advance') }} data-testid={`adv-${l.staff_id}`}>Give advance</a></li>
                          <li><a href="#" onClick={(e) => { e.preventDefault(); openPay(l, 'bonus') }}>Add bonus</a></li>
                          <li><a href="#" onClick={(e) => { e.preventDefault(); openPay(l, 'deduction') }} data-testid={`ded-${l.staff_id}`}>Deduction (absent, loss…)</a></li>
                          <li role="separator" className="divider" />
                          <li><a href="#" onClick={(e) => { e.preventDefault(); setHist(l) }}>History this month</a></li>
                          <li><a href="#" onClick={(e) => { e.preventDefault(); setSlip(l) }} data-testid={`slip-${l.staff_id}`}>Payslip</a></li>
                          <li><a href="#" onClick={(e) => { e.preventDefault(); setEdit({ staff_id: l.staff_id, name: l.name, phone: l.phone, job: l.job, monthly_salary: String(l.monthly_salary), joined_on: l.joined_on || '', user_id: l.user_id || '', is_active: l.is_active }) }} data-testid={`edit-${l.staff_id}`}>Edit</a></li>
                        </ul>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {edit && (
        <Modal title={edit.staff_id ? 'Edit staff' : 'Add staff'} onClose={() => setEdit(null)}>
          <form onSubmit={saveForm} data-testid="staff-form">
            {!edit.staff_id && (sheet?.logins.length || 0) > 0 && (
              <div style={{ marginBottom: 10 }}><label htmlFor="sf-login">Has a login? (optional)</label>
                <select id="sf-login" className="form-control" value={edit.user_id} onChange={e => { const u = sheet!.logins.find(x => x.id === e.target.value); setEdit({ ...edit, user_id: e.target.value, name: edit.name || u?.name || '' }) }}>
                  <option value="">— No login (helper, baker, guard…) —</option>
                  {sheet!.logins.map(u => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
                </select></div>
            )}
            <div className="mx-grid">
              <div><label htmlFor="sf-name">Name</label><input id="sf-name" className="form-control" required value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} data-testid="sf-name" /></div>
              <div><label htmlFor="sf-job">Job</label><input id="sf-job" className="form-control" list="sf-jobs" value={edit.job} onChange={e => setEdit({ ...edit, job: e.target.value })} placeholder="Salesman" /><datalist id="sf-jobs">{['Salesman', 'Cashier', 'Manager', 'Helper', 'Cook', 'Baker', 'Waiter', 'Rider', 'Tailor', 'Guard', 'Cleaner'].map(j => <option key={j} value={j} />)}</datalist></div>
              <div><label htmlFor="sf-sal">Monthly salary</label><input id="sf-sal" type="number" min="0" step="any" className="form-control" required value={edit.monthly_salary} onChange={e => setEdit({ ...edit, monthly_salary: e.target.value })} data-testid="sf-salary" /></div>
              <div><label htmlFor="sf-ph">Phone</label><input id="sf-ph" className="form-control" inputMode="tel" value={edit.phone} onChange={e => setEdit({ ...edit, phone: e.target.value })} placeholder="03xx xxxxxxx" /></div>
              <div><label htmlFor="sf-j">Joined on</label><input id="sf-j" type="date" className="form-control" value={edit.joined_on} onChange={e => setEdit({ ...edit, joined_on: e.target.value })} /></div>
            </div>
            {edit.staff_id && <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12 }}><input type="checkbox" checked={!edit.is_active} onChange={e => setEdit({ ...edit, is_active: !e.target.checked })} /> Has left the job (keeps their history)</label>}
            <div style={{ display: 'flex', gap: 8, marginTop: 16 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setEdit(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="sf-save">Save</button></div>
          </form>
        </Modal>
      )}

      {pay && (
        <Modal title={`${pay.kind === 'salary' ? 'Pay salary' : pay.kind === 'advance' ? 'Give advance' : pay.kind === 'bonus' ? 'Add bonus' : 'Deduction'} · ${pay.line.name}`} onClose={() => setPay(null)}>
          <form onSubmit={savePay} data-testid="pay-form">
            <div style={{ background: '#F9FAFB', borderRadius: 12, padding: '10px 12px', fontSize: 13, marginBottom: 12 }}>
              {monthName(month)}: salary {currency} {money(pay.line.salary)}{pay.line.advance ? ` · advance ${money(pay.line.advance)}` : ''}{pay.line.paid ? ` · paid ${money(pay.line.paid)}` : ''} · <b>still to pay {currency} {money(pay.line.due)}</b>
            </div>
            <div className="mx-grid">
              <div><label htmlFor="pf-amt">Amount</label><input id="pf-amt" type="number" min="0" step="any" className="form-control" required autoFocus value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} data-testid="pf-amount" /></div>
              <div><label htmlFor="pf-date">Date</label><input id="pf-date" type="date" className="form-control" value={pay.paid_on} onChange={e => setPay({ ...pay, paid_on: e.target.value })} /></div>
              {pay.kind !== 'deduction' && <div><label htmlFor="pf-m">Paid by</label><select id="pf-m" className="form-control" value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })}><option value="cash">Cash</option><option value="bank">Bank</option><option value="wallet">JazzCash / Easypaisa</option><option value="cheque">Cheque</option></select></div>}
            </div>
            <div style={{ marginTop: 10 }}><label htmlFor="pf-note">Note</label><input id="pf-note" className="form-control" value={pay.note} onChange={e => setPay({ ...pay, note: e.target.value })} placeholder={pay.kind === 'deduction' ? 'e.g. 2 days absent' : pay.kind === 'advance' ? 'e.g. for school fees' : ''} /></div>
            <p style={{ fontSize: 12, color: '#6B7280', margin: '10px 2px 0' }}>{pay.kind === 'deduction' ? 'A deduction lowers what they are owed this month. No money moves.' : pay.kind === 'advance' ? 'An advance is taken off this month’s salary.' : 'Added to Expenses under “Salaries”.'}</p>
            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}><button type="button" className="mx-btn ghost" style={{ flex: 1 }} onClick={() => setPay(null)}>Cancel</button><button className="mx-btn" style={{ flex: 2 }} disabled={busy} data-testid="pf-save">Save</button></div>
          </form>
        </Modal>
      )}

      {hist && (
        <Modal title={`${hist.name} · ${monthName(month)}`} onClose={() => setHist(null)}>
          {hist.entries.length === 0 ? <p style={{ color: '#6B7280' }}>Nothing recorded this month yet.</p> : (
            <table className="mx-table"><tbody>{hist.entries.map(e => (
              <tr key={e.entry_id}><td>{e.paid_on}</td><td>{KIND_LABEL[e.kind]}{e.note && <div style={{ fontSize: 12, color: '#6B7280' }}>{e.note}</div>}</td><td className="num"><b>{money(e.amount)}</b></td>
                <td><button className="mx-btn ghost sm" aria-label="Remove" data-testid="sal-del" onClick={() => del.ask({ title: 'Remove salary entry', description: 'Its expense is removed too.', confirmLabel: 'Remove', run: async (why) => { const r = await deleteSalaryEntry(e.entry_id, why); if (r.success) { load(); return true } toast.error(r.message); return false } })}><i className="fa fa-trash" /></button></td></tr>
            ))}</tbody></table>
          )}
        </Modal>
      )}

      {slip && (
        <Modal title="Payslip" onClose={() => setSlip(null)}>
          <div id="mx-slip" data-testid="payslip" style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 14, fontSize: 13.5 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>{slip.image ? <img src={slip.image} alt="" className="mx-ava" /> : <span className="mx-ava">{ini(slip.name)}</span>}<div><b style={{ fontSize: 15 }}>{slip.name}</b><div style={{ color: '#6B7280' }}>{[slip.job, slip.shop].filter(Boolean).join(' · ')}</div></div><b style={{ marginLeft: 'auto' }}>{monthName(month)}</b></div>
            <table className="mx-table"><tbody>
              <tr><td>Monthly salary</td><td className="num">{money(slip.salary)}</td></tr>
              {slip.bonus > 0 && <tr><td>+ Bonus</td><td className="num">{money(slip.bonus)}</td></tr>}
              {slip.deduction > 0 && <tr><td>− Deductions</td><td className="num">{money(slip.deduction)}</td></tr>}
              <tr><td><b>Earned</b></td><td className="num"><b>{money(slip.earned)}</b></td></tr>
              {slip.advance > 0 && <tr><td>− Advance taken</td><td className="num">{money(slip.advance)}</td></tr>}
              {slip.paid > 0 && <tr><td>− Salary paid</td><td className="num">{money(slip.paid)}</td></tr>}
              <tr><td><b>Still to pay</b></td><td className="num"><b>{currency} {money(slip.due)}</b></td></tr>
            </tbody></table>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 34, fontSize: 12, color: '#6B7280' }}><span>Received by ________________</span><span>Signature ________________</span></div>
          </div>
          <button className="mx-btn" style={{ width: '100%', marginTop: 12 }} onClick={() => printElementAs('payslip', 'mx-slip', 'Payslip')}><i className="fa fa-print" /> Print payslip</button>
        </Modal>
      )}
    </div>
  )
}

/* ═══════════════════════ Profit & loss ═══════════════════════ */
const TYPE: Record<string, string> = { dine_in: 'Dine-in', takeaway: 'Takeaway', delivery: 'Delivery', counter: 'Counter sales' }

export function ProfitLossPage() {
  const today = pk(new Date())
  const [from, setFrom] = useState(today.slice(0, 8) + '01'); const [to, setTo] = useState(today)
  const [p, setP] = useState<PnL | null>(null)
  const currency = useCurrency()
  const load = useCallback(async () => { const r = await getProfitLoss(from, to); if (r.success) setP(r.data); else toast.error(r.message) }, [from, to])
  useEffect(() => { load() }, [load])
  const line = (label: React.ReactNode, v: number, o: { bold?: boolean; neg?: boolean; id?: string; sub?: boolean } = {}) => (
    <tr style={o.bold ? { fontWeight: 800, background: '#F9FAFB' } : undefined}><td style={o.sub ? { paddingLeft: 26, color: '#4B5563' } : undefined}>{label}</td><td className="num" data-testid={o.id} style={{ color: o.neg || v < 0 ? '#B91C1C' : undefined }}>{o.neg ? '− ' : ''}{currency} {money(Math.abs(v))}{v < 0 && !o.neg ? ' loss' : ''}</td></tr>
  )
  return (
    <div className="mx" data-testid="pl-page">
      <style>{MONEY_CSS}</style>
      <h2>Profit &amp; Loss</h2>
      <p className="mx-sub">What you sold, what it cost you, what you spent — and what is left.</p>
      {p && (
        <div className="mx-cards">
          <div className="mx-card"><div className="k">Sales</div><div className="v">{currency} {money(p.sales)}</div></div>
          <div className="mx-card"><div className="k">Gross profit</div><div className="v">{currency} {money(p.gross)}</div></div>
          <div className="mx-card"><div className="k">Purchases (stock bought)</div><div className="v" data-testid="pl-pur-card">{currency} {money(p.purchases.total)}</div></div>
          <div className="mx-card"><div className="k">Expenses</div><div className="v">{currency} {money(p.expenses)}</div></div>
          <div className={`mx-card ${p.net >= 0 ? 'hl' : ''}`}><div className="k">{p.net >= 0 ? 'Net profit' : 'Net loss'}</div><div className="v" data-testid="pl-net-card" style={p.net < 0 ? { color: '#B91C1C' } : undefined}>{currency} {money(Math.abs(p.net))}</div></div>
        </div>
      )}
      <div className="mx-panel" id="mx-statement">
        <h3>Statement <Range from={from} to={to} setFrom={setFrom} setTo={setTo} /><span className="r mx-noprint"><button className="mx-btn ghost sm" onClick={() => printElementAs('report', 'mx-statement', 'Statement')}><i className="fa fa-print" /> Print</button></span></h3>
        {!p ? 'Loading…' : (
          <div className="row">
            <div className="col-md-7">
              <table className="mx-table" style={{ fontSize: 15 }}>
                <tbody>
                  {line(<>Sales <span style={{ color: '#6B7280', fontSize: 12 }}>({p.orders} bills, after refunds{p.refunds ? ` of ${money(p.refunds)}` : ''} and discounts)</span></>, p.sales, { id: 'pl-sales' })}
                  {line(<>Cost of sales <span style={{ color: '#6B7280', fontSize: 12 }}>(food used for dishes sold, and the buying price of items sold)</span></>, p.cogs, { neg: true, id: 'pl-cogs', sub: true })}
                  {p.ingredientsBought > 0 && line('Ingredients bought (kitchens that do not count stock)', p.ingredientsBought, { neg: true, id: 'pl-ing', sub: true })}
                  {p.wastage > 0 && line('Wastage (baked items thrown away)', p.wastage, { neg: true, id: 'pl-waste', sub: true })}
                  {line(<>Gross profit <span style={{ color: '#6B7280' }}>({p.grossPct}%)</span></>, p.gross, { bold: true, id: 'pl-gross' })}
                  {p.expenseByCat.map(e => <React.Fragment key={e.category}>{line(e.category, e.amount, { neg: true, sub: true })}</React.Fragment>)}
                  {line('Total expenses', p.expenses, { neg: true, id: 'pl-exp' })}
                  {line(<>Net profit <span style={{ color: '#6B7280' }}>({p.netPct}%)</span></>, p.net, { bold: true, id: 'pl-net' })}
                </tbody>
              </table>
            </div>
            <div className="col-md-5" style={{ fontSize: 13, color: '#4B5563' }}>
              <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, padding: '10px 12px', marginBottom: 12, background: '#fff' }} data-testid="pl-purchases">
                <h4 style={{ fontWeight: 800, margin: '0 0 6px' }}>Purchases in this period</h4>
                <table className="mx-table" style={{ marginBottom: 6 }}><tbody>
                  <tr><td>Ingredients (beef, flour, oil…)</td><td className="num" data-testid="pl-pur-ing">{currency} {money(p.purchases.ingredients)}</td></tr>
                  <tr><td>Ready-made &amp; other items (drinks…)</td><td className="num" data-testid="pl-pur-other">{currency} {money(p.purchases.other)}</td></tr>
                  {p.purchases.old > 0 && <tr><td>Kitchen bills (before purchases)</td><td className="num">{currency} {money(p.purchases.old)}</td></tr>}
                  <tr style={{ fontWeight: 800 }}><td>Total bought{p.purchases.count ? ` (${p.purchases.count} purchase${p.purchases.count > 1 ? 's' : ''})` : ''}</td><td className="num" data-testid="pl-pur-total">{currency} {money(p.purchases.total)}</td></tr>
                  <tr><td>Stock value now</td><td className="num" data-testid="pl-stock-value">{currency} {money(p.stockValue)}</td></tr>
                  <tr><td>Still owed to suppliers (all bills)</td><td className="num" data-testid="pl-owed" style={{ color: p.purchases.owed > 0 ? '#B91C1C' : undefined }}>{currency} {money(p.purchases.owed)}</td></tr>
                </tbody></table>
                <div style={{ fontSize: 12 }}>What you buy goes into stock first. It becomes a cost in the statement when it is used or sold (“Cost of sales”), so profit is not reduced twice{p.simpleIngredients ? ' — except kitchens that do not count stock, where ingredients bought are the cost straight away' : ''}.</div>
              </div>
              {p.byType.length > 0 && <><h4 style={{ fontWeight: 800 }}>Sales by order type</h4><table className="mx-table" style={{ marginBottom: 12 }}><tbody>{p.byType.map(b => <tr key={b.type}><td>{TYPE[b.type] || b.type}</td><td>{b.orders} bills</td><td className="num">{money(b.sales)}</td></tr>)}</tbody></table></>}
              {p.cakeAdvances > 0 && <p data-testid="pl-advances">Advances held for cake orders not yet delivered: <b>{currency} {money(p.cakeAdvances)}</b> (counted as a sale when the order is delivered).</p>}
              <p>Salaries are the payments made in this period from the Salaries screen.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
