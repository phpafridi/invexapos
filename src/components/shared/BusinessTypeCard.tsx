'use client'
import { useEffect, useState } from 'react'
import BusinessTypePicker from './BusinessTypePicker'
import { businessType } from '@/lib/businessTypes'

type Shop = { shop_id: number; shop_name: string; business_type: string }

/** "Your type of business" — shown on Billing and in Settings → Shop Details. Changing it adds the right screens and
 *  starter categories; nothing is deleted. */
export default function BusinessTypeCard({ variant = 'app' }: { variant?: 'app' | 'saas' }) {
  const [shops, setShops] = useState<Shop[]>([])
  const [edit, setEdit] = useState<Shop | null>(null)
  const [val, setVal] = useState('')
  const [msg, setMsg] = useState('')
  const load = () => fetch('/api/account/business-type').then(r => r.json()).then(j => { if (j.success) setShops(j.data.shops) }).catch(() => {})
  useEffect(() => { load() }, [])
  if (!shops.length) return null
  const card = variant === 'saas' ? 'sx-card' : 'box box-primary'
  return (
    <div className={card} style={{ marginBottom: 16, padding: variant === 'app' ? 15 : undefined }} data-testid="business-type-card">
      <h4 style={{ marginTop: 0 }}>Type of business</h4>
      {msg && <p style={{ color: '#16a34a' }} role="status">{msg}</p>}
      {shops.map(s => (
        <div key={s.shop_id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          {shops.length > 1 && <b style={{ minWidth: 140 }}>{s.shop_name}</b>}
          <span style={{ fontSize: 15 }}>{businessType(s.business_type).emoji} {businessType(s.business_type).label}</span>
          <button type="button" className={variant === 'saas' ? 'sx-btn sm' : 'btn btn-default btn-xs'} onClick={() => { setEdit(s); setVal(s.business_type); setMsg('') }} data-testid="change-btype">Change</button>
        </div>
      ))}
      {edit && (
        <div style={{ marginTop: 10 }}>
          <BusinessTypePicker compact value={val} onChange={setVal} />
          <div style={{ marginTop: 10, display: 'flex', gap: 8 }}>
            <button type="button" className={variant === 'saas' ? 'sx-btn primary sm' : 'btn btn-primary btn-sm'} data-testid="save-btype" onClick={async () => {
              const j = await (await fetch('/api/account/business-type', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ shop_id: edit.shop_id, business_type: val }) })).json()
              if (j.success) { setEdit(null); setMsg(`Saved: ${j.data.label}. New screens and categories appear within a minute (or log in again).`); load() } else setMsg(j.error)
            }}>Save</button>
            <button type="button" className={variant === 'saas' ? 'sx-btn sm' : 'btn btn-default btn-sm'} onClick={() => setEdit(null)}>Cancel</button>
          </div>
          <p style={{ fontSize: 12, color: '#6b7280', marginTop: 6 }}>Changing adds the screens and starter categories for the new type. Nothing you entered is removed.</p>
        </div>
      )}
    </div>
  )
}
