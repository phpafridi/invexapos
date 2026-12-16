'use client'
// Free demo: try running two shops. Adds a Head Office above the shop (exactly what a multi-shop plan does) and a
// second shop with the same products and prices, then shows the login for each shop.
import React, { useState } from 'react'
import { useSession } from 'next-auth/react'
import { toast } from 'sonner'
import BusinessTypePicker from '../shared/BusinessTypePicker'

type Login = { shop_name: string; login_slug: string; email: string; password: string }

export default function DemoSecondShop({ maxShops = 2, paid = false }: { maxShops?: number; paid?: boolean }) {
  const { update } = useSession()
  const [name, setName] = useState('')
  const [btype, setBtype] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ head_office: { login_slug: string }; shops: Login[] } | null>(null)
  const origin = typeof window !== 'undefined' ? window.location.origin : ''

  const add = async () => {
    setBusy(true)
    try {
      const r = await fetch('/api/account/demo/second-shop', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shop_name: name, business_type: btype || undefined }) })
      const j = await r.json()
      if (!j.success) { toast.error(j.error || 'Could not add the shop'); return }
      setDone(j) // the session is refreshed on Continue, so these logins stay on screen until then
    } finally { setBusy(false) }
  }
  const copy = (t: string) => { navigator.clipboard?.writeText(t).then(() => toast.success('Copied')).catch(() => {}) }

  if (done) return (
    <div className="box box-success" data-testid="demo-shop-done">
      <div className="box-header with-border"><h3 className="box-title">🎉 You now have 2 shops and a Head Office</h3></div>
      <div className="box-body">
        <p>You are the <b>Head Office</b> now: you see both shops’ sales, stock and reports, send stock between them (<b>Stock Transfer</b>) and add staff to each. Each shop sells with <b>its own login</b> — save these now, the passwords are shown only once:</p>
        <div className="row">
          {done.shops.map(s => (
            <div className="col-md-6" key={s.login_slug}>
              <div style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: 12, marginBottom: 10 }} data-testid="demo-shop-login">
                <div style={{ fontWeight: 800, fontSize: 15 }}>{s.shop_name}</div>
                <div style={{ fontSize: 13, marginTop: 6 }}>Login page: <a href={`/login/${s.login_slug}`} target="_blank" rel="noreferrer">{origin}/login/{s.login_slug}</a></div>
                <div style={{ fontSize: 13 }}>Email: <code>{s.email}</code> <button className="btn btn-xs btn-default" onClick={() => copy(s.email)}>copy</button></div>
                <div style={{ fontSize: 13 }}>Password: <code data-testid="demo-shop-password">{s.password}</code> <button className="btn btn-xs btn-default" onClick={() => copy(s.password)}>copy</button></div>
              </div>
            </div>
          ))}
        </div>
        <p className="help-block">Tip: open a shop’s login in a private window to sell there while you stay logged in here as Head Office. Your own login and password do not change.</p>
        <button className="btn btn-primary" data-testid="demo-shop-continue" onClick={async () => { await update({ refresh: true }); window.location.href = '/dashboard/settings/shops' }}>I saved them — continue as Head Office</button>
      </div>
    </div>
  )

  return (
    <div className="box box-primary" data-testid="demo-second-shop">
      <div className="box-header with-border"><h3 className="box-title"><i className="fa fa-building" /> {paid ? 'Add a branch' : `Try running ${maxShops} shops (free demo)`}</h3></div>
      <div className="box-body">
        <p style={{ fontSize: 14 }}>Have more than one shop or branch? Add a second shop to see how it works:</p>
        <ul style={{ fontSize: 13.5, lineHeight: 1.7 }}>
          <li>You become the <b>Head Office</b>: both shops’ sales, stock and profit in one place.</li>
          <li>The new shop gets <b>your products and prices</b> (stock starts at 0 — send some with <b>Stock Transfer</b>).</li>
          <li>Each shop gets its own login for its staff. Your own login stays the same.</li>
        </ul>
        <div className="form-group" style={{ maxWidth: 420 }}>
          <label>Name of the second shop</label>
          <input className="form-control" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Saddar branch" data-testid="demo-shop-name" />
        </div>
        <div className="form-group">
          <label>What kind of business is it? <small className="text-muted">(leave as is for the same kind)</small></label>
          <BusinessTypePicker compact value={btype} onChange={setBtype} />
        </div>
        <button className="btn btn-success" disabled={busy || name.trim().length < 2} onClick={add} data-testid="demo-shop-add">{busy ? 'Setting up…' : 'Add second shop'}</button>
      </div>
    </div>
  )
}
