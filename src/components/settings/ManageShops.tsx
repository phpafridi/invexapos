'use client'
import BusinessTypePicker from '../shared/BusinessTypePicker'
import DemoSecondShop from './DemoSecondShop'
import { businessType } from '@/lib/businessTypes'
import React, { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useSession } from 'next-auth/react'
import { Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'

type Shop = {
  shop_id: number
  shop_code: string
  shop_name: string
  login_slug: string | null
  address: string | null
  phone: string | null
  email: string | null
  is_head_office: boolean
  is_warehouse: boolean
  business_type?: string
  is_active: boolean
}

export default function ManageShops() {
  const { data: session } = useSession()
  const isSuperAdmin = Boolean((session?.user as any)?.is_super_admin)

  const [shops, setShops] = useState<Shop[]>([])
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [address, setAddress] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [btype, setBtype] = useState<string>('')
  const [saving, setSaving] = useState(false)
  const [newLoginCreds, setNewLoginCreds] = useState<{ email: string; password: string } | null>(null)

  const getShops = async () => {
    try {
      const res = await fetch('/api/shops?type=franchise')
      const json = await res.json()
      if (json.success) setShops(json.data)
    } catch (err) {
      console.error(err)
      toast.error('Failed to load franchises')
    }
  }

  useEffect(() => { getShops() }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !code.trim()) { toast.error('Shop name and code are required'); return }
    if (!btype) { toast.error('Choose what kind of business this branch is'); return }

    setSaving(true)
    try {
      const res = await fetch('/api/shops', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shop_name: name, shop_code: code, address, phone, email, business_type: btype || 'general' }),
      })
      const json = await res.json()
      if (json.success) {
        setName(''); setCode(''); setAddress(''); setPhone(''); setEmail('')
        getShops()
        if (json.owner_login) {
          setNewLoginCreds(json.owner_login)
        } else {
          toast.success(`${name} registered! Existing products are already available to them at zero stock.`)
        }
      } else {
        toast.error(json.error || 'Failed to register franchise')
      }
    } catch (err) {
      console.error(err)
      toast.error('Failed to register franchise')
    } finally {
      setSaving(false)
    }
  }

  const [pendingToggle, setPendingToggle] = useState<Shop | null>(null)

  const toggleActive = async (shop: Shop) => {
    try {
      const res = await fetch(`/api/shops/${shop.shop_id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: !shop.is_active }),
      })
      const json = await res.json()
      if (json.success) { toast.success('Updated'); getShops() }
    } catch (err) {
      console.error(err)
      toast.error('Failed to update')
    } finally {
      setPendingToggle(null)
    }
  }

  const copyLoginUrl = (slug: string | null) => {
    if (!slug) return
    const url = `${window.location.origin}/login/${slug}`
    navigator.clipboard.writeText(url)
    toast.success('Login URL copied')
  }

  const isDemo = (session?.user as any)?.tenant_is_demo === true
  const firstBranchOwner = !isSuperAdmin && (session?.user as any)?.flag === '1' && (isDemo || (session?.user as any)?.tenant_multi === true)
  if (firstBranchOwner) {
    return (
      <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
        <div className="container-fluid" style={{ paddingTop: 20 }}><DemoSecondShop paid={!isDemo} /></div>
      </div>
    )
  }
  // owner on a one-shop plan: say how to get a second restaurant / shop instead of an error
  if (!isSuperAdmin && (session?.user as any)?.flag === '1') {
    return (
      <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
        <div className="container-fluid" style={{ paddingTop: 20 }}><MorePlaces /></div>
      </div>
    )
  }
  if (!isSuperAdmin) {
    return (
      <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
        <div className="container-fluid" style={{ paddingTop: 40 }}>
          <div className="alert alert-warning text-center">
            Franchise management is only available to the CEO / head-office account.
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="right-side" suppressHydrationWarning style={{ minHeight: '945px' }}>
      <section className="content-header text-center">
        <ol className="breadcrumb">
          <li><a href="#">Manage Franchises</a></li>
          <li><a href="#">Head Office</a></li>
        </ol>
      </section>

      <br />
      <div className="container-fluid">
        <section className="content">
          <div className="row">
            <div className="col-md-12">
              <div className="box box-primary">
                <div className="box-header box-header-background with-border text-center">
                  <h3 className="box-title">Register New Franchise</h3>
                </div>

                <div className="box-background text-center">
                  <form onSubmit={handleSubmit}>
                    <div className="row">
                      <div className="col-md-8 col-sm-12 col-xs-12 col-md-offset-2">
                        <div className="row">
                          <div className="col-md-6">
                            <div className="form-group text-center">
                              <label>Shop Name <span className="required">*</span></label>
                              <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="form-control text-center" placeholder="e.g. Downtown Branch" />
                            </div>
                          </div>
                          <div className="col-md-6">
                            <div className="form-group text-center">
                              <label>Shop Code <span className="required">*</span></label>
                              <input type="text" required value={code} onChange={(e) => setCode(e.target.value)} className="form-control text-center" placeholder="e.g. DT-01" />
                            </div>
                          </div>
                        </div>
                        <div className="form-group text-center">
                          <label>What kind of business is this branch? <span className="required">*</span></label>
                          <BusinessTypePicker compact value={btype} onChange={setBtype} />
                        </div>
                        <div className="form-group">
                          <label>Address</label>
                          <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="form-control text-center" />
                        </div>
                        <div className="row">
                          <div className="col-md-6">
                            <div className="form-group text-center">
                              <label>Phone</label>
                              <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className="form-control text-center" />
                            </div>
                          </div>
                          <div className="col-md-6">
                            <div className="form-group text-center">
                              <label>Email</label>
                              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="form-control text-center" />
                            </div>
                          </div>
                        </div>
                        <br />
                        <button type="submit" className="btn bg-navy btn-flat" disabled={saving}>
                          {saving ? 'Registering...' : 'Register Franchise'}
                        </button>
                        <br /><br />
                      </div>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </div>

          <div className="box-footer text-center">
            <div className="row">
              <div className="col-md-10 col-md-offset-1">
                <table className="table table-bordered table-striped text-center">
                  <thead>
                    <tr>
                      <th className="active text-center">Code</th>
                      <th className="active text-center">Name</th>
                      <th className="active text-center">Login URL</th>
                      <th className="active text-center">Phone</th>
                      <th className="active text-center">Status</th>
                      <th className="col-sm-2 active text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shops.length > 0 ? (
                      shops.map((s) => (
                        <tr key={s.shop_id} className="text-center">
                          <td>{s.shop_code}{s.is_head_office && ' (HQ)'}</td>
                          <td>{s.shop_name}{!s.is_head_office && s.business_type && <div><small className="label label-default">{businessType(s.business_type).label}</small></div>}</td>
                          <td>
                            {s.login_slug ? (
                              <button className="btn btn-xs btn-default" onClick={() => copyLoginUrl(s.login_slug)} title={`/login/${s.login_slug}`}>
                                <i className="fa fa-copy"></i> /login/{s.login_slug}
                              </button>
                            ) : '—'}
                          </td>
                          <td>{s.phone || '—'}</td>
                          <td>{s.is_active ? <span className="label label-success">Active</span> : <span className="label label-default">Inactive</span>}</td>
                          <td>
                            {!s.is_head_office && (
                              <button
                                className={`btn btn-xs btn-flat ${s.is_active ? 'btn-danger' : 'btn-primary'}`}
                                onClick={() => s.is_active ? setPendingToggle(s) : toggleActive(s)}
                              >
                                {s.is_active ? 'Deactivate' : 'Activate'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr><td colSpan={6} className="text-center"><strong>No franchises registered yet.</strong></td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      </div>

      {newLoginCreds && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(20,20,43,0.5)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setNewLoginCreds(null)}>
          <div style={{ background: '#fff', borderRadius: 10, padding: 24, maxWidth: 440, width: '90%' }} onClick={(e) => e.stopPropagation()}>
            <h4 style={{ marginTop: 0 }}>✅ Franchise registered — save this login</h4>
            <p className="text-muted" style={{ fontSize: 13 }}>
              This password is shown once. The owner should log in and change it right away — Employee Management → Edit.
            </p>
            <div className="form-group">
              <label>Email</label>
              <input readOnly className="form-control" value={newLoginCreds.email} onClick={(e) => (e.target as HTMLInputElement).select()} />
            </div>
            <div className="form-group">
              <label>Password</label>
              <input readOnly className="form-control" value={newLoginCreds.password} onClick={(e) => (e.target as HTMLInputElement).select()} />
            </div>
            <button className="btn bg-navy btn-flat btn-block" onClick={() => setNewLoginCreds(null)}>Got it</button>
          </div>
        </div>
      )}

      <Dialog open={!!pendingToggle} onOpenChange={(open) => { if (!open) setPendingToggle(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deactivate {pendingToggle?.is_warehouse ? 'Warehouse' : 'Franchise'}</DialogTitle>
            <DialogDescription>
              Are you sure you want to deactivate "{pendingToggle?.shop_name}"? Every employee at this {pendingToggle?.is_warehouse ? 'warehouse' : 'franchise'} will be immediately unable to log in, including anyone already logged in right now — this can be reversed anytime by activating it again.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setPendingToggle(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => pendingToggle && toggleActive(pendingToggle)}>Deactivate</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}


/** One-shop plan: explains how to add a second restaurant / shop / business and lists the plans that allow it. */
function MorePlaces() {
  const [plans, setPlans] = useState<{ plan_code: string; name: string; max_shops: number; price_monthly: number }[] | null>(null)
  useEffect(() => { fetch('/api/public/plans').then(r => r.json()).then(j => setPlans(j.success ? j.data.filter((p: any) => p.max_shops !== 1) : [])).catch(() => setPlans([])) }, [])
  const card: React.CSSProperties = { background: '#fff', border: '1px solid #E5E7EB', borderRadius: 16, padding: 20 }
  return (
    <div data-testid="more-places" style={{ maxWidth: 820, margin: '0 auto', fontFamily: 'system-ui,-apple-system,"Segoe UI",sans-serif', color: '#111827' }}>
      <h2 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 4px' }}><i className="fa fa-building" /> Add another restaurant, shop or business</h2>
      <p style={{ color: '#6B7280', margin: '0 0 16px', fontSize: 14 }}>Your plan is for <b>one place</b>. To open a second branch — or a different business, like a bakery next to your restaurant — move to a plan with more places. Everything you have now stays as it is.</p>
      <div style={{ ...card, marginBottom: 14 }}>
        <b style={{ display: 'block', marginBottom: 8 }}>After upgrading</b>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 10, fontSize: 13.5, color: '#374151' }}>
          <div><i className="fa fa-cutlery" style={{ color: '#7C3AED' }} /> Each place has its own type, menu or products, stock and staff</div>
          <div><i className="fa fa-sitemap" style={{ color: '#7C3AED' }} /> A Head Office login sees every place and combined reports</div>
          <div><i className="fa fa-plus-circle" style={{ color: '#7C3AED' }} /> Add the place here: Settings → Add a restaurant / business</div>
        </div>
      </div>
      {plans === null ? <p style={{ color: '#6B7280' }}>Loading plans…</p> : plans.length === 0 ? <p style={{ color: '#6B7280' }}>No multi-place plan is offered right now — please contact support.</p> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 12, marginBottom: 16 }}>
          {plans.map(p => (
            <div key={p.plan_code} style={card} data-testid={`more-plan-${p.plan_code}`}>
              <div style={{ fontWeight: 800, fontSize: 17 }}>{p.name}</div>
              <div style={{ color: '#6B7280', fontSize: 13, margin: '2px 0 10px' }}>{p.max_shops === 0 ? 'Unlimited places' : `Up to ${p.max_shops} places`}</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>Rs {Number(p.price_monthly).toLocaleString()}<span style={{ fontSize: 13, color: '#6B7280', fontWeight: 500 }}> / month</span></div>
            </div>
          ))}
        </div>
      )}
      <a href="/account/billing" data-testid="more-places-upgrade" style={{ display: 'inline-block', background: 'linear-gradient(135deg,var(--ix-a,#7C3AED),var(--ix-b,#DB2777))', color: '#fff', fontWeight: 800, padding: '11px 20px', borderRadius: 12, textDecoration: 'none' }}><i className="fa fa-arrow-up" /> Choose a plan with more places</a>
    </div>
  )
}
