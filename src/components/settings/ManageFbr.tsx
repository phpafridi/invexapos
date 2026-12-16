'use client'
import React, { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

type Shop = { shop_id: number; shop_name: string }
type Settings = {
  shop_id: number; shops: Shop[]; active: boolean; environment: 'sandbox' | 'production'; pos_id: string; seller_ntn: string; seller_name: string
  endpoint_url: string; default_pct_code: string; token_hint: string; has_token: boolean; effective_url: string
  protocol: 'di' | 'ims' | 'pra'; seller_province: string; seller_address: string; scenario_id: string; sale_type: string; default_uom: string
  provinces: string[]; scenarios: Record<string, string>
}
type Row = { fbr_invoice_id: number; shop_id: number; kind: string; usin: string; ref_usin: string | null; status: string; attempts: number; next_attempt_at: string | null; fbr_invoice_number: string | null; response_code: string | null; last_error: string | null; submitted_at: string | null; created_at: string }

const KIND: Record<string, string> = { sale: 'Sale', return: 'Return (credit note)', exchange: 'Exchange (new sale)' }

export default function ManageFbr() {
  const [s, setS] = useState<Settings | null>(null)
  const [shopId, setShopId] = useState<number | null>(null)
  const [token, setToken] = useState('')
  const [confirmProd, setConfirmProd] = useState(false)
  const [saving, setSaving] = useState(false)
  const [rows, setRows] = useState<Row[]>([])
  const [summary, setSummary] = useState<Record<string, number>>({ pending: 0, failed: 0, submitted: 0 })
  const [filter, setFilter] = useState<'all' | 'pending' | 'failed' | 'submitted'>('all')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [check, setCheck] = useState<{ ok: boolean; message: string } | null>(null)

  const loadSettings = useCallback(async (id?: number | null) => {
    const res = await fetch('/api/fbr/settings' + (id ? `?shop_id=${id}` : ''))
    const j = await res.json()
    if (!j.success) { setError(j.error || 'Could not load FBR settings'); return }
    setS(j.data); setShopId(j.data.shop_id); setToken(''); setConfirmProd(false); setError('')
  }, [])

  const loadQueue = useCallback(async () => {
    const q = new URLSearchParams()
    if (filter !== 'all') q.set('status', filter)
    const res = await fetch('/api/fbr/invoices?' + q.toString())
    const j = await res.json()
    if (j.success) { setRows(j.data); setSummary(j.summary) }
  }, [filter])

  useEffect(() => { loadSettings() }, [loadSettings])
  useEffect(() => { loadQueue() }, [loadQueue])

  const save = async () => {
    if (!s) return
    setSaving(true)
    try {
      const res = await fetch(`/api/fbr/settings?shop_id=${s.shop_id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...s, token, confirm_production: confirmProd }),
      })
      const j = await res.json()
      if (j.success) { toast.success('FBR settings saved'); loadSettings(s.shop_id) } else toast.error(j.error || 'Could not save')
    } finally { setSaving(false) }
  }

  const checkConnection = async () => {
    if (!s) return
    setChecking(true); setCheck(null)
    try {
      const res = await fetch(`/api/fbr/settings?shop_id=${s.shop_id}`, { method: 'POST' })
      const j = await res.json()
      setCheck(j.success ? j.data : { ok: false, message: j.error || 'Could not check' })
    } finally { setChecking(false) }
  }

  const retry = async (id: number) => {
    setBusyId(id)
    try {
      const res = await fetch('/api/fbr/invoices', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) })
      const j = await res.json()
      if (!j.success) toast.error(j.error || 'Could not retry')
      else if (j.data.status === 'submitted') toast.success(`Accepted by FBR — ${j.data.invoiceNumber}`)
      else toast.error(j.data.message || 'FBR did not accept it yet')
      loadQueue()
    } finally { setBusyId(null) }
  }

  const set = (patch: Partial<Settings>) => s && setS({ ...s, ...patch })

  if (error) return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}><br />
      <div className="container-fluid"><div className="alert alert-warning">{error}</div></div>
    </div>
  )

  return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
      <section className="content-header text-center">
        <ol className="breadcrumb"><li><a href="#">FBR (Tax POS)</a></li><li><a href="#">Settings</a></li></ol>
      </section>
      <br />
      <div className="container-fluid"><section className="content"><div className="row"><div className="col-md-10 col-md-offset-1">

        <div className="box box-primary">
          <div className="box-header box-header-background with-border text-center"><h3 className="box-title">FBR connection</h3></div>
          <div className="box-background" style={{ padding: 20 }}>
            {!s ? <p className="text-center">Loading...</p> : (
              <>
                <div className="alert alert-info" style={{ fontSize: 13 }}>
                  Each completed sale (and each return) is reported to FBR in the background. If FBR cannot be reached, the sale still completes and is
                  re-sent automatically. Start with <strong>Sandbox</strong> and check a few test sales with FBR before going live.
                </div>

                {s.shops.length > 1 && (
                  <div className="form-group">
                    <label>Shop</label>
                    <select className="form-control" value={shopId ?? ''} onChange={(e) => loadSettings(Number(e.target.value))}>
                      {s.shops.map((x) => <option key={x.shop_id} value={x.shop_id}>{x.shop_name}</option>)}
                    </select>
                    <p className="help-block">Every outlet has its own POS ID from FBR, so each shop is set up separately.</p>
                  </div>
                )}

                <div className="form-group"><label>FBR system</label>
                  <select className="form-control" value={s.protocol} onChange={(e) => set({ protocol: e.target.value as any })}>
                    <option value="di">Digital Invoicing (DI API) — sales-tax registered businesses</option>
                    <option value="ims">FBR POS (IMS) — Tier-1 retailers with an FBR POS ID</option>
                    <option value="pra">PRA (Punjab Revenue Authority) e-IMS — restaurants &amp; services in Punjab</option>
                  </select>
                  <p className="help-block">Use the one FBR / PRAL registered you for. Digital Invoicing follows PRAL&apos;s DI API specification v1.12.</p></div>

                <div className="row">
                  {s.protocol === 'pra' && <div className="col-sm-12"><p className="alert alert-info" style={{ padding: 8 }}>PRA: register the POS on e.pra.punjab.gov.pk, copy the POS ID and token from the POS Details tab, and email eims@pra.punjab.gov.pk to whitelist your server IP before using production. Sandbox token: 24d8fab3-f2e9-398f-ae17-b387125ec4a2</p></div>}
                  {s.protocol !== 'di' && (
                    <div className="col-sm-6 form-group"><label>POS ID (from {s.protocol === 'pra' ? 'PRA' : 'FBR'})</label>
                      <input className="form-control" value={s.pos_id} onChange={(e) => set({ pos_id: e.target.value })} autoComplete="off" /></div>
                  )}
                  <div className="col-sm-6 form-group"><label>Security token {s.has_token && <span className="text-muted">— saved ({s.token_hint})</span>}</label>
                    <input className="form-control" type="password" value={token} placeholder={s.has_token ? 'Leave blank to keep the saved token' : 'Paste the token PRAL / FBR gave you'} onChange={(e) => setToken(e.target.value)} autoComplete="new-password" />
                    {s.protocol === 'di' && <p className="help-block">Sandbox and production tokens are different — use the one that matches the environment below.</p>}</div>
                </div>
                <div className="row">
                  <div className="col-sm-6 form-group"><label>Business name (as registered with FBR)</label>
                    <input className="form-control" value={s.seller_name} onChange={(e) => set({ seller_name: e.target.value })} /></div>
                  <div className="col-sm-6 form-group"><label>NTN (7 digits) or CNIC (13 digits)</label>
                    <input className="form-control" value={s.seller_ntn} onChange={(e) => set({ seller_ntn: e.target.value })} /></div>
                </div>
                {s.protocol === 'di' && (
                  <div className="row">
                    <div className="col-sm-6 form-group"><label>Province</label>
                      <select className="form-control" value={s.seller_province} onChange={(e) => set({ seller_province: e.target.value })}>
                        <option value="">Choose…</option>
                        {s.provinces.map((p) => <option key={p} value={p}>{p}</option>)}
                      </select></div>
                    <div className="col-sm-6 form-group"><label>Business address</label>
                      <input className="form-control" value={s.seller_address} onChange={(e) => set({ seller_address: e.target.value })} /></div>
                  </div>
                )}
                <div className="row">
                  <div className="col-sm-6 form-group"><label>Environment</label>
                    <select className="form-control" value={s.environment} onChange={(e) => set({ environment: e.target.value as any })}>
                      <option value="sandbox">Sandbox (testing — nothing is real)</option>
                      <option value="production">Production (live — real tax reporting)</option>
                    </select></div>
                  <div className="col-sm-6 form-group"><label>Default HS code</label>
                    <input className="form-control" value={s.default_pct_code} onChange={(e) => set({ default_pct_code: e.target.value })} />
                    <p className="help-block">Sent for items that have no code of their own, e.g. 6109.1000.</p></div>
                </div>
                {s.protocol === 'di' && (
                  <div className="row">
                    <div className="col-sm-4 form-group"><label>Sale type</label>
                      <input className="form-control" value={s.sale_type} onChange={(e) => set({ sale_type: e.target.value })} /></div>
                    <div className="col-sm-4 form-group"><label>Unit of measure</label>
                      <input className="form-control" value={s.default_uom} onChange={(e) => set({ default_uom: e.target.value })} /></div>
                    {s.environment === 'sandbox' && (
                      <div className="col-sm-4 form-group"><label>Sandbox scenario</label>
                        <select className="form-control" value={s.scenario_id} onChange={(e) => set({ scenario_id: e.target.value })}>
                          {Object.entries(s.scenarios).map(([k, v]) => <option key={k} value={k}>{k} — {v}</option>)}
                        </select>
                        <p className="help-block">SN026–SN028 only if you are registered as a retailer.</p></div>
                    )}
                  </div>
                )}
                <div className="form-group"><label>FBR address (optional)</label>
                  <input className="form-control" value={s.endpoint_url} placeholder={s.effective_url} onChange={(e) => set({ endpoint_url: e.target.value })} />
                  <p className="help-block">Leave empty to use the standard address for the environment. Only change it if FBR gave you a different one.</p></div>

                {s.environment === 'production' && (
                  <div className="checkbox"><label><input type="checkbox" checked={confirmProd} onChange={(e) => setConfirmProd(e.target.checked)} /> I understand live mode reports real invoices to FBR (needed when switching to live)</label></div>
                )}
                <div className="checkbox"><label><input type="checkbox" checked={s.active} onChange={(e) => set({ active: e.target.checked })} /> <strong>Report this shop's sales to FBR</strong></label></div>

                <button className="btn btn-primary btn-flat" onClick={save} disabled={saving}>{saving ? 'Saving...' : 'Save settings'}</button>
                {s.protocol === 'di' && (
                  <button className="btn btn-default btn-flat" style={{ marginLeft: 8 }} onClick={checkConnection} disabled={checking}>{checking ? 'Checking...' : 'Check with FBR (nothing is recorded)'}</button>
                )}
                {check && <div className={`alert ${check.ok ? 'alert-success' : 'alert-danger'}`} style={{ marginTop: 12, fontSize: 13 }}>{check.message}</div>}
              </>
            )}
          </div>
        </div>

        <div className="box box-primary" style={{ marginTop: 20 }}>
          <div className="box-header box-header-background with-border text-center"><h3 className="box-title">FBR invoices</h3></div>
          <div className="box-background" style={{ padding: 20 }}>
            <div style={{ marginBottom: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {(['all', 'pending', 'failed', 'submitted'] as const).map((f) => (
                <button key={f} className={`btn btn-flat btn-sm ${filter === f ? 'btn-primary' : 'btn-default'}`} onClick={() => setFilter(f)}>
                  {f === 'all' ? 'All' : f === 'pending' ? `Waiting (${summary.pending})` : f === 'failed' ? `Needs attention (${summary.failed})` : `Accepted (${summary.submitted})`}
                </button>
              ))}
              <button className="btn btn-default btn-flat btn-sm" onClick={loadQueue}><i className="fa fa-refresh" /> Refresh</button>
            </div>
            {summary.failed > 0 && <div className="alert alert-danger" style={{ fontSize: 13 }}>{summary.failed} invoice(s) were refused by FBR or could not be sent. Read the message, fix the cause (usually a setting), then press <strong>Try again</strong>.</div>}
            <div className="table-responsive">
              <table className="table table-bordered">
                <thead><tr><th>Sale / return no.</th><th>Type</th><th>Status</th><th>FBR invoice no.</th><th>Message</th><th /></tr></thead>
                <tbody>
                  {rows.length === 0 && <tr><td colSpan={6} className="text-center text-muted">Nothing here yet.</td></tr>}
                  {rows.map((r) => (
                    <tr key={r.fbr_invoice_id}>
                      <td>{r.usin}{r.ref_usin && <div className="text-muted" style={{ fontSize: 11 }}>for {r.ref_usin}</div>}<div className="text-muted" style={{ fontSize: 11 }}>{new Date(r.created_at).toLocaleString()}</div></td>
                      <td>{KIND[r.kind] || r.kind}</td>
                      <td>{r.status === 'submitted' ? <span className="label label-success">Accepted</span> : r.status === 'failed' ? <span className="label label-danger">Needs attention</span> : <span className="label label-warning">Waiting{r.attempts > 0 ? ` (try ${r.attempts})` : ''}</span>}</td>
                      <td style={{ wordBreak: 'break-all' }}>{r.fbr_invoice_number || '—'}</td>
                      <td style={{ fontSize: 12 }}>{r.last_error || (r.response_code ? `FBR code ${r.response_code}` : '')}</td>
                      <td>{r.status !== 'submitted' && <button className="btn btn-xs btn-warning btn-flat" disabled={busyId === r.fbr_invoice_id} onClick={() => retry(r.fbr_invoice_id)}>{busyId === r.fbr_invoice_id ? 'Sending...' : 'Try again'}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

      </div></div></section></div>
    </div>
  )
}
