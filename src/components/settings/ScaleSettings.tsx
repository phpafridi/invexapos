'use client'
// Settings → Shop Details → Weighing Scale. Tell the app how your scale writes its barcodes, link each scale item
// code (PLU) to a product, and test by scanning a label. Then scanning a scale label on any sale screen adds the
// product with the right weight and price.
import React, { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { decodeScaleBarcode, ean13Check, prefixList, scaleCodeMatches, scaleLine, type ScaleSettings } from '@/lib/scaleBarcode'
import { getScaleSetup, saveScaleSettings, setScaleCode, type ScaleProduct } from './actions/scaleSettings'

const card: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 14, padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12 }
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, fontWeight: 600, color: '#374151', margin: 0 }
const input: React.CSSProperties = { height: 42, border: '1px solid #D1D5DB', borderRadius: 9, padding: '0 12px', fontSize: 14, width: '100%', boxSizing: 'border-box', background: '#fff' }
const weighed = (u: string) => /^(kg|kgs|kilo|kilogram|g|gm|gms|gram|grams)$/i.test((u || '').trim())
const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })

export default function ScaleSettingsTab() {
  const [s, setS] = useState<ScaleSettings | null>(null)
  const [products, setProducts] = useState<ScaleProduct[]>([])
  const [codes, setCodes] = useState<Record<number, string>>({})
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState('')
  const [q, setQ] = useState('')
  const [onlyWeighed, setOnlyWeighed] = useState(true)
  const [err, setErr] = useState('')

  useEffect(() => {
    getScaleSetup().then(r => {
      if (!r.success) { setErr(r.message); return }
      setS(r.data.settings); setProducts(r.data.products)
      setCodes(Object.fromEntries(r.data.products.map(p => [p.product_id, p.scale_code])))
    })
  }, [])

  const list = useMemo(() => {
    const t = q.trim().toLowerCase()
    return products.filter(p => (!onlyWeighed || weighed(p.unit) || p.scale_code) && (!t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t) || p.scale_code.includes(t))).slice(0, 300)
  }, [products, q, onlyWeighed])

  if (err) return <section className="content" style={{ paddingTop: 0 }}><div className="alert alert-warning">{err}</div></section>
  if (!s) return <section className="content" style={{ paddingTop: 0 }}><p>Loading…</p></section>
  const set = (p: Partial<ScaleSettings>) => setS({ ...s, ...p })

  // the layout drawn as coloured boxes, with a sample
  const pre = prefixList(s.prefixes)[0] || '00'
  const valueLen = 12 - pre.length - s.codeLength
  const sampleCode = '13005'.padStart(s.codeLength, '0').slice(-s.codeLength)
  const sampleVal = s.value === 'weight' ? String(200).padStart(valueLen, '0') : String(100 * Math.pow(10, s.priceDecimals)).padStart(valueLen, '0')
  const sample12 = (pre + sampleCode + sampleVal).slice(0, 12)
  const sample = sample12 + ean13Check(sample12)

  // test a scanned label: what it reads, and which product
  const t = test.trim()
  let result: React.ReactNode = null
  if (t) {
    const scan = decodeScaleBarcode(t, { ...s, enabled: true })
    if (!/^\d{13}$/.test(t)) result = <span style={{ color: '#B45309' }}>Scale labels have 13 digits — this has {t.replace(/\D/g, '').length}.</span>
    else if (ean13Check(t.slice(0, 12)) !== Number(t[12])) result = <span style={{ color: '#B91C1C' }}>The last digit (check digit) does not match — scan it again.</span>
    else if (!scan) result = <span style={{ color: '#B45309' }}>It does not start with your prefix ({s.prefixes}). It starts with <b>{t.slice(0, 2)}</b> — add that to the prefix box.</span>
    else {
      const prod = products.find(p => scaleCodeMatches(codes[p.product_id] ?? p.scale_code, scan.itemCode))
      const line = prod ? scaleLine(scan, prod.price, prod.unit) : null
      result = (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="scale-test-result">
          <div>Item code <b data-testid="scale-test-code">{scan.itemCode}</b> · {scan.value === 'price' ? <>price <b>Rs {money(scan.amount)}</b></> : <>weight <b>{scan.amount.toFixed(3)} kg</b></>}</div>
          {prod ? (
            line ? <div style={{ color: '#047857', fontWeight: 600 }} data-testid="scale-test-line">✓ {prod.name}: {line.qty} {prod.unit || 'kg'} × Rs {money(prod.price)} = Rs {money(line.total)}</div>
              : <div style={{ color: '#B45309' }}>{prod.name} has no selling price at this shop — set its price first.</div>
          ) : <div style={{ color: '#B45309' }} data-testid="scale-test-nolink">No product has scale code {scan.itemCode.replace(/^0+/, '')} yet — link it in the list below.</div>}
        </div>
      )
    }
  }

  const save = async () => {
    setBusy(true); const r = await saveScaleSettings(s); setBusy(false)
    if (r.success) { setS(r.data); toast.success(r.data.enabled ? 'Scale settings saved — scale labels can now be scanned' : 'Saved (scale labels are off)') }
    else toast.error(r.message)
  }
  const saveCode = async (p: ScaleProduct) => {
    const c = (codes[p.product_id] || '').trim()
    if (c === p.scale_code) return
    const r = await setScaleCode(p.product_id, c)
    if (r.success) { setProducts(ps => ps.map(x => x.product_id === p.product_id ? { ...x, scale_code: r.data.scale_code } : x)); toast.success(c ? `${p.name} = scale code ${c}` : `${p.name}: scale code removed`) }
    else { toast.error(r.message); setCodes(cs => ({ ...cs, [p.product_id]: p.scale_code })) }
  }
  const seg = (txt: string, bg: string, fg: string, cap: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
      <span style={{ background: bg, color: fg, fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontWeight: 700, fontSize: 18, padding: '6px 10px', borderRadius: 8, letterSpacing: 2 }}>{txt}</span>
      <span style={{ fontSize: 11, color: '#4B5563', fontWeight: 600 }}>{cap}</span>
    </div>
  )

  return (
    <section className="content" style={{ paddingTop: 0 }}>
      <div style={{ maxWidth: 1060, display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="scale-settings">
        <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', background: '#EEF2FF', border: '1px solid #C7D2FE', borderRadius: 12, padding: '12px 14px', fontSize: 13, color: '#312E81', lineHeight: 1.5 }}>
          <i className="fa fa-balance-scale" style={{ fontSize: 16, marginTop: 2 }} aria-hidden="true" />
          <div>Your weighing scale prints a label with a barcode on each packet. Scan it on the sale screen and the app adds the right product with its <b>weight</b> and <b>price</b> — like a bakery or supermarket. Set it up once here: how your scale writes the barcode, and which product each scale item code is.</div>
        </div>

        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, flex: '1 1 200px' }}>Scale labels</h2>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14, margin: 0, cursor: 'pointer' }}>
              <input type="checkbox" checked={s.enabled} onChange={e => set({ enabled: e.target.checked })} style={{ width: 22, height: 22 }} data-testid="scale-enabled" />
              Read scale labels when scanned
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <label style={label}>Barcode starts with (prefix)
              <input style={input} value={s.prefixes} onChange={e => set({ prefixes: e.target.value })} placeholder="00, 20-29" data-testid="scale-prefixes" />
              <span style={{ fontWeight: 400, color: '#4B5563' }}>The first digits of your scale's labels. Several: 00, 21 · a range: 20-29</span>
            </label>
            <label style={label}>Item code (PLU) digits
              <select style={input} value={s.codeLength} onChange={e => set({ codeLength: Number(e.target.value) })} data-testid="scale-codelen">
                {[4, 5, 6].map(n => <option key={n} value={n}>{n} digits</option>)}
              </select>
            </label>
            <label style={label}>The barcode holds the
              <select style={input} value={s.value} onChange={e => set({ value: e.target.value as ScaleSettings['value'] })} data-testid="scale-value">
                <option value="price">Price (weight is worked out)</option>
                <option value="weight">Weight in grams (price is worked out)</option>
              </select>
            </label>
            {s.value === 'price' && (
              <label style={label}>Price decimals
                <select style={input} value={s.priceDecimals} onChange={e => set({ priceDecimals: Number(e.target.value) })} data-testid="scale-decimals">
                  <option value={0}>None — 00100 = Rs 100</option>
                  <option value={1}>1 — 01000 = Rs 100.0</option>
                  <option value={2}>2 — 10000 = Rs 100.00</option>
                </select>
              </label>
            )}
          </div>

          <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#374151' }}>How a label is read — example {sample}</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }} data-testid="scale-layout">
              {seg(pre, '#E5E7EB', '#111827', 'prefix')}
              {seg(sampleCode, '#DBEAFE', '#1E3A8A', 'item code')}
              {seg(sampleVal, '#DCFCE7', '#14532D', s.value === 'price' ? `price = Rs ${money(100)}` : 'weight = 0.200 kg')}
              {seg(sample.slice(12), '#F3F4F6', '#4B5563', 'check')}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" onClick={save} disabled={busy} style={{ height: 44, border: 0, background: '#4F46E5', color: '#FFFFFF', borderRadius: 9, padding: '0 20px', fontWeight: 700, fontSize: 14, cursor: 'pointer' }} data-testid="scale-save">{busy ? 'Saving…' : 'Save scale settings'}</button>
          </div>
        </div>

        <div style={card}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Test a label</h2>
          <label style={label}>Scan a label from your scale (or type its number)
            <input style={{ ...input, height: 48, fontSize: 18, fontFamily: 'ui-monospace, Menlo, Consolas, monospace', letterSpacing: 1 }} value={test} onChange={e => setTest(e.target.value.replace(/\s/g, ''))} placeholder="e.g. 0013005001002" inputMode="numeric" data-testid="scale-test" />
          </label>
          {result && <div style={{ fontSize: 14 }}>{result}</div>}
        </div>

        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800, flex: '1 1 200px' }}>Scale item codes</h2>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, margin: 0, cursor: 'pointer' }}>
              <input type="checkbox" checked={onlyWeighed} onChange={e => setOnlyWeighed(e.target.checked)} /> Only items sold by kg / gram
            </label>
          </div>
          <div style={{ fontSize: 13, color: '#4B5563' }}>Type the same item number (PLU) you gave the product on the scale. Saved when you leave the box or press Enter.</div>
          <input style={input} value={q} onChange={e => setQ(e.target.value)} placeholder="Search products…" data-testid="scale-search" />
          <div style={{ overflowX: 'auto' }}>
            <table className="table table-condensed" style={{ marginBottom: 0, minWidth: 560 }}>
              <thead><tr><th>Product</th><th>Unit</th><th style={{ textAlign: 'right' }}>Price</th><th style={{ width: 160 }}>Scale code</th></tr></thead>
              <tbody>
                {list.map(p => (
                  <tr key={p.product_id} data-testid="scale-row">
                    <td><b>{p.name}</b><div style={{ fontSize: 11, color: '#4B5563' }}>{p.category}{p.code ? ` · ${p.code}` : ''}</div></td>
                    <td>{p.unit || '—'}</td>
                    <td style={{ textAlign: 'right' }}>{p.price > 0 ? `Rs ${money(p.price)}${p.unit ? ` / ${p.unit}` : ''}` : '—'}</td>
                    <td>
                      <input style={{ ...input, height: 38, fontFamily: 'ui-monospace, Menlo, Consolas, monospace' }} value={codes[p.product_id] ?? ''} inputMode="numeric" maxLength={6}
                        onChange={e => setCodes(cs => ({ ...cs, [p.product_id]: e.target.value.replace(/\D/g, '') }))}
                        onBlur={() => saveCode(p)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
                        placeholder="e.g. 13005" aria-label={`Scale code for ${p.name}`} data-testid="scale-code" />
                    </td>
                  </tr>
                ))}
                {list.length === 0 && <tr><td colSpan={4} style={{ color: '#4B5563' }}>{onlyWeighed ? 'No items sold by kg or gram — untick "Only items sold by kg / gram" to see all products.' : 'No products found.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  )
}
