'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { toast } from 'sonner'
import { CreateInstalmentSale, FetchSaleProducts, FetchInstalmentSettings, PreviewPlan } from './actions'
import { FetchCustomerData } from '../Customer/actions/FetchCustomerData'
import { Page, pkr, dmy, FREQ } from './ui'

type Prod = { product_id: number; product_code: string; product_name: string; price: number; stock: number; tax_rate: number; tax_type: number; warranty: string }
type Line = Prod & { qty: number; sell: number; serial: string }
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date())
const addMonth = (ymd: string) => { const d = new Date(ymd + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10) }

export default function NewInstalmentSale() {
  const router = useRouter()
  const { data: session } = useSession()
  const serialsOn = String((session?.user as any)?.tenant_features || '').split(',').includes('serials')
  const [products, setProducts] = useState<Prod[]>([])
  const [customers, setCustomers] = useState<any[]>([])
  const [search, setSearch] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [discount, setDiscount] = useState(0)
  const [customerId, setCustomerId] = useState<number | ''>('')
  const [buyer, setBuyer] = useState({ name: '', phone: '', cnic: '', email: '', address: '' })
  const [gua, setGua] = useState({ name: '', phone: '', cnic: '', address: '' })
  const [terms, setTerms] = useState({ down: 0, downMethod: 'cash', markupType: 'percent' as 'percent' | 'fixed', markup: 0, count: 6, frequency: 'monthly' as 'monthly' | 'biweekly' | 'weekly', firstDue: addMonth(today()), lateFee: 0, lateAfter: 3, notes: '' })
  const [preview, setPreview] = useState<any>(null)
  const [pErr, setPErr] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    FetchSaleProducts().then(setProducts).catch((e) => setErr(String(e?.message || e)))
    FetchCustomerData().then((r: any) => setCustomers(Array.isArray(r) ? r : r?.data || [])).catch(() => {})
    FetchInstalmentSettings().then((r) => { if (r.success) setTerms((t) => ({ ...t, markup: r.data.default_markup, lateFee: r.data.default_late_fee })) })
  }, [])

  const results = useMemo(() => {
    const q = search.trim().toLowerCase(); if (!q) return []
    return products.filter((p) => p.product_name.toLowerCase().includes(q) || p.product_code.toLowerCase().includes(q)).slice(0, 8)
  }, [search, products])

  const lineTax = (l: Line) => (l.tax_type === 1 ? (l.sell * l.qty * l.tax_rate) / 100 : l.tax_rate * l.qty)
  const cashPrice = Math.round((lines.reduce((a, l) => a + l.sell * l.qty + lineTax(l), 0) - discount) * 100) / 100

  useEffect(() => {
    if (!(cashPrice > 0)) { setPreview(null); setPErr(''); return }
    const t = setTimeout(async () => {
      const r = await PreviewPlan({ cashPrice, downPayment: Number(terms.down), markupType: terms.markupType, markupValue: Number(terms.markup), count: Number(terms.count), frequency: terms.frequency, firstDue: terms.firstDue })
      if (r.success) { setPreview(r.data); setPErr('') } else { setPreview(null); setPErr(r.message) }
    }, 250)
    return () => clearTimeout(t)
  }, [cashPrice, terms.down, terms.markupType, terms.markup, terms.count, terms.frequency, terms.firstDue])

  const pickCustomer = (id: string) => {
    setCustomerId(id ? Number(id) : '')
    const c = customers.find((x) => String(x.customer_id) === id)
    if (c) setBuyer((b) => ({ ...b, name: c.customer_name || b.name, phone: c.phone && c.phone !== '00' ? c.phone : b.phone, email: c.email && c.email !== 'null' ? c.email : b.email, address: c.address && c.address !== 'null' ? c.address : b.address }))
  }
  const add = (p: Prod) => { setLines((ls) => ls.some((l) => l.product_id === p.product_id) ? ls.map((l) => l.product_id === p.product_id ? { ...l, qty: l.qty + 1 } : l) : [...ls, { ...p, qty: 1, sell: p.price, serial: '' }]); setSearch('') }
  const T = (k: keyof typeof terms) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setTerms({ ...terms, [k]: e.target.value } as any)

  const save = async () => {
    setBusy(true); setErr('')
    const r = await CreateInstalmentSale({
      cart: lines.map((l) => ({ product_id: l.product_id, qty: l.qty, price: l.sell, serial: l.serial.trim() || undefined })), discount, customer_id: customerId || null,
      buyer, guarantor: gua, down_payment: Number(terms.down), down_method: terms.downMethod, markup_type: terms.markupType, markup_value: Number(terms.markup),
      count: Number(terms.count), frequency: terms.frequency, first_due: terms.firstDue, late_fee: Number(terms.lateFee), late_fee_after_days: Number(terms.lateAfter), notes: terms.notes,
    })
    setBusy(false)
    if (r.success) { toast.success(`Instalment sale ${r.data.plan_no} saved`); router.push(`/dashboard/instalments/${r.data.plan_id}?new=1`) } else { setErr(r.message); window.scrollTo({ top: 0, behavior: 'smooth' }) }
  }

  return (
    <Page title="New instalment sale" crumb="Sales → Instalments">
      {err && <div className="ins-err" role="alert">{err}</div>}
      <div className="ins-card">
        <h3>1. Products</h3>
        <div className="ins-f" style={{ position: 'relative', marginBottom: 10 }}>
          <input placeholder="Type product name or code…" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="ins-product-search" />
          {results.length > 0 && <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, background: '#fff', border: '1px solid #d1d5db', borderRadius: 6, marginTop: 2, maxHeight: 260, overflow: 'auto' }}>
            {results.map((p) => <div key={p.product_id} data-testid="ins-product-option" onClick={() => add(p)} style={{ padding: '7px 10px', cursor: 'pointer', borderBottom: '1px solid #f3f4f6', display: 'flex', justifyContent: 'space-between' }}>
              <span><b>{p.product_name}</b> <span className="ins-muted">{p.product_code}</span>{p.warranty && <span style={{ color: '#166534', fontSize: 12 }}> · {p.warranty}</span>}</span><span>{pkr(p.price)} <span className="ins-muted">· stock {p.stock}</span></span></div>)}
          </div>}
        </div>
        <table className="ins-table">
          <thead><tr><th>Product</th><th style={{ width: 90 }}>Qty</th><th style={{ width: 130 }}>Price</th><th>Tax</th><th>Total</th><th /></tr></thead>
          <tbody>
            {lines.length === 0 && <tr><td colSpan={6} className="ins-muted" style={{ textAlign: 'center', padding: 14 }}>Search above to add products.</td></tr>}
            {lines.map((l) => <tr key={l.product_id}>
              <td><b>{l.product_name}</b>{l.qty > l.stock && <div style={{ color: '#b45309', fontSize: 12 }}>Only {l.stock} in stock</div>}
                {l.warranty && <div style={{ fontSize: 12, color: '#166534', fontWeight: 600 }} data-testid="ins-line-warranty"><i className="fa fa-shield" /> {l.warranty}</div>}
                {(serialsOn || l.warranty) && <input className="ins-serial" data-testid="ins-serial" placeholder={serialsOn ? (l.qty > 1 ? 'IMEI / serial numbers, comma separated' : 'IMEI / serial number') : 'Serial no. (optional)'} value={l.serial}
                  onChange={(e) => setLines(lines.map((x) => x.product_id === l.product_id ? { ...x, serial: e.target.value } : x))}
                  style={{ display: 'block', width: '100%', marginTop: 4, fontSize: 12.5, padding: '4px 8px', border: '1px solid #cbd5e1', borderRadius: 6 }} />}
              </td>
              <td className="ins-f"><input type="number" min={1} value={l.qty} onChange={(e) => setLines(lines.map((x) => x.product_id === l.product_id ? { ...x, qty: Math.max(1, Number(e.target.value)) } : x))} /></td>
              <td className="ins-f"><input type="number" min={0} value={l.sell} onChange={(e) => setLines(lines.map((x) => x.product_id === l.product_id ? { ...x, sell: Math.max(0, Number(e.target.value)) } : x))} /></td>
              <td>{pkr(lineTax(l))}</td><td><b>{pkr(l.sell * l.qty + lineTax(l))}</b></td>
              <td><button className="ins-btn sm danger" onClick={() => setLines(lines.filter((x) => x.product_id !== l.product_id))}>✕</button></td>
            </tr>)}
          </tbody>
        </table>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 16, alignItems: 'center', marginTop: 10 }}>
          <div className="ins-f" style={{ width: 140 }}><label>Discount</label><input type="number" min={0} value={discount} onChange={(e) => setDiscount(Math.max(0, Number(e.target.value)))} /></div>
          <div style={{ fontSize: 16 }}>Cash price: <b data-testid="cash-price">{pkr(cashPrice)}</b></div>
        </div>
      </div>

      <div className="ins-card">
        <h3>2. Buyer</h3>
        <div className="ins-grid">
          <div className="ins-f"><label>Existing customer (optional)</label><select value={customerId} onChange={(e) => pickCustomer(e.target.value)}><option value="">— new / walk-in —</option>{customers.filter((c) => c.customer_name && !/walking|walk-?in/i.test(c.customer_name)).map((c) => <option key={c.customer_id} value={c.customer_id}>{c.customer_name} {c.phone && c.phone !== '00' ? `· ${c.phone}` : ''}</option>)}</select></div>
          <div className="ins-f"><label>Full name *</label><input id="b-name" value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} /></div>
          <div className="ins-f"><label>Mobile *</label><input id="b-phone" value={buyer.phone} placeholder="0300 1234567" onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} /></div>
          <div className="ins-f"><label>CNIC</label><input id="b-cnic" value={buyer.cnic} placeholder="35202-1234567-1" onChange={(e) => setBuyer({ ...buyer, cnic: e.target.value })} /></div>
          <div className="ins-f"><label>Email (for reminders)</label><input id="b-email" value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} /></div>
          <div className="ins-f"><label>Address</label><input id="b-address" value={buyer.address} onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} /></div>
        </div>
        <h3 style={{ marginTop: 16 }}>Guarantor (zamin) <span className="ins-muted" style={{ fontWeight: 400 }}>— optional</span></h3>
        <div className="ins-grid">
          <div className="ins-f"><label>Name</label><input id="g-name" value={gua.name} onChange={(e) => setGua({ ...gua, name: e.target.value })} /></div>
          <div className="ins-f"><label>Mobile</label><input id="g-phone" value={gua.phone} onChange={(e) => setGua({ ...gua, phone: e.target.value })} /></div>
          <div className="ins-f"><label>CNIC</label><input id="g-cnic" value={gua.cnic} onChange={(e) => setGua({ ...gua, cnic: e.target.value })} /></div>
          <div className="ins-f"><label>Address</label><input id="g-address" value={gua.address} onChange={(e) => setGua({ ...gua, address: e.target.value })} /></div>
        </div>
      </div>

      <div className="ins-card">
        <h3>3. Instalment plan</h3>
        <div className="ins-grid">
          <div className="ins-f"><label>Down payment (advance)</label><input id="t-down" type="number" min={0} value={terms.down} onChange={T('down')} /></div>
          <div className="ins-f"><label>Down payment received by</label><select value={terms.downMethod} onChange={T('downMethod')}><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="easypaisa">Easypaisa</option><option value="jazzcash">JazzCash</option><option value="card">Card</option></select></div>
          <div className="ins-f"><label>Markup (profit)</label>
            <div style={{ display: 'flex', gap: 6 }}><input id="t-markup" type="number" min={0} value={terms.markup} onChange={T('markup')} /><select value={terms.markupType} onChange={T('markupType')} style={{ width: 120 }}><option value="percent">% of balance</option><option value="fixed">PKR fixed</option></select></div></div>
          <div className="ins-f"><label>Number of instalments</label><input id="t-count" type="number" min={1} max={120} value={terms.count} onChange={T('count')} /></div>
          <div className="ins-f"><label>How often</label><select id="t-freq" value={terms.frequency} onChange={T('frequency')}><option value="monthly">Monthly</option><option value="biweekly">Every 2 weeks</option><option value="weekly">Weekly</option></select></div>
          <div className="ins-f"><label>First instalment date</label><input id="t-first" type="date" min={today()} value={terms.firstDue} onChange={T('firstDue')} /></div>
          <div className="ins-f"><label>Late fee (PKR, once per late instalment)</label><input id="t-late" type="number" min={0} value={terms.lateFee} onChange={T('lateFee')} /></div>
          <div className="ins-f"><label>…charged after this many days late</label><input type="number" min={0} value={terms.lateAfter} onChange={T('lateAfter')} /></div>
        </div>
        <div className="ins-f" style={{ marginTop: 10 }}><label>Notes</label><textarea rows={2} value={terms.notes} onChange={T('notes')} /></div>
      </div>

      <div className="ins-card" data-testid="ins-preview">
        <h3>4. Check and save</h3>
        {pErr && <div className="ins-err">{pErr}</div>}
        {!preview && !pErr && <div className="ins-muted">Add products to see the plan.</div>}
        {preview && <>
          <div className="ins-stats">
            <div className="ins-stat"><div className="l">Cash price</div><div className="n">{pkr(cashPrice)}</div></div>
            <div className="ins-stat"><div className="l">Down payment</div><div className="n">{pkr(Number(terms.down))}</div></div>
            <div className="ins-stat"><div className="l">Markup</div><div className="n">{pkr(preview.markupAmount)}</div></div>
            <div className="ins-stat"><div className="l">Total payable</div><div className="n" data-testid="total-payable">{pkr(preview.totalPayable)}</div></div>
            <div className="ins-stat"><div className="l">{FREQ[terms.frequency]} instalment</div><div className="n" data-testid="per-instalment">{pkr(preview.perInstalment)}</div></div>
          </div>
          <div style={{ maxHeight: 260, overflow: 'auto' }}>
            <table className="ins-table"><thead><tr><th>#</th><th>Due date</th><th>Amount</th></tr></thead>
              <tbody>{preview.schedule.map((s: any) => <tr key={s.seq}><td>{s.seq}</td><td>{dmy(s.due)}</td><td>{pkr(s.amount)}</td></tr>)}</tbody></table>
          </div>
        </>}
        <div style={{ marginTop: 14 }}>
          <button className="ins-btn primary" style={{ padding: '9px 18px', fontSize: 15 }} disabled={busy || !preview || !lines.length} onClick={save} data-testid="ins-save">{busy ? 'Saving…' : 'Save instalment sale'}</button>
          <span className="ins-muted" style={{ marginLeft: 10 }}>Stock goes out and the invoice is created now; the buyer pays over time.</span>
        </div>
      </div>
    </Page>
  )
}
